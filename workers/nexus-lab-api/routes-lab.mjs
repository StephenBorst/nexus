// ── /profile/:address and /lab/:address — a wallet's profile, calls and journal ──────────────
// Only the wallet can change its record. Every write carries `labAuth` in the JSON body (the
// wallet's signature over app/lib/labAuth.mjs labSaveMessage) and is checked BEFORE any side
// effect: no write, no copy count, no challenge fan-out, no autocopy stamp. The signature is
// never stored. (These routes used to trust the URL, so anyone who knew an address could replace,
// delete or read that wallet's record.)
//
//   GET    /lab/:address              → the PUBLIC view: public calls only, no notes
//   POST   /lab/:address/read         → the full record (private calls + notes), owner only
//   POST   /lab/:address/stats        → closed-trade count, win rate and total P&L for the Lab header, owner only
//                                       (its OWN signature, body.statsAuth: labStats.mjs; not labAuth)
//   PUT    /lab/:address              → replace the record, owner only
//   DELETE /lab/:address/thesis/:id   → remove one call, owner only
//   PUT    /profile/:address          → display name + pfp, owner only (GET stays public)
//
// Published calls are permanent (callLock.mjs): a save can't change, delete or hide one, and the
// first save that publishes a call stamps it with the server's clock. PUT answers with the
// published calls as stored (`published`) so the Lab can show exactly what the server kept.
import { json, normalizeAddress, appendNotification, checkLabAuth } from "./shared.mjs";
import { normalizeSymbol } from "./logic.mjs";
import { publicLabView } from "../../app/lib/labAuth.mjs";
import { prepareSeal, claimLegacyOwners, readLabRecord, readCallRegistry, withLabRecord, editLabRecord, labRefusal } from "./labWrite.mjs";
import { cleanCall, cleanLabRecord, cleanProfile } from "./callFields.mjs";
import { putAgain } from "./strictRead.mjs";
import { readPublishMark } from "./publishMark.mjs";
import { notifyFollowersOfCalls } from "./followAlerts.mjs";
import { REGISTRY_KEY, bootstrapRegistry, isPublished } from "./callLock.mjs";
import { listAllKeys } from "./kvList.mjs"; // every lab:* record, past KV's 1000-key page (2026-11-27)
import { handleLabStats } from "./labStats.mjs";
import { stampFeedChanged } from "./feedCache.mjs"; // /feed shows names, pictures and copy counts

// 401 and nothing else happens. `error` tells the client which action to re-sign for.
const unsigned = (request, error, v) =>
  json({ error, reason: v.reason, hint: "Sign the Nexus Lab message with this wallet and send it as body.labAuth." }, request, 401);

async function bodyOrNull(request) {
  try { return await request.json(); } catch { return null; }
}

export async function handleProfile(parts, request, env, { now = Date.now } = {}) {
  if (!parts[1]) return json({ error: "not found" }, request, 404);
  const address = normalizeAddress(parts[1]);
  const profileKey = `profile:${address}`;

  if (request.method === "GET") {
    const raw = await env.LAB_STORE.get(profileKey);
    if (!raw) return json({ pfp: null, displayName: null }, request);
    return json(cleanProfile(JSON.parse(raw)), request);
  }

  if (request.method === "PUT") {
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "invalid json" }, request, 400);
    }
    const auth = checkLabAuth(address, body?.labAuth, now());
    if (!auth.ok) return unsigned(request, "sign_to_save", auth);
    // Only allow pfp (URL string) and displayName
    const profile = {
      pfp: typeof body.pfp === "string" ? body.pfp.trim().slice(0, 500) : null,
      displayName:
        typeof body.displayName === "string" ? body.displayName.trim().slice(0, 40) : null,
    };
    await env.LAB_STORE.put(profileKey, JSON.stringify(profile));
    await stampFeedChanged(env.LAB_STORE);
    return json({ ok: true }, request);
  }

  return json({ error: "method not allowed" }, request, 405);
}

export async function handleLab(parts, request, env, { now = Date.now, readMark = readPublishMark, fetchImpl = fetch } = {}) {
  // ── /lab/:address ──────────────────────────────────────
  if (parts[0] !== "lab" || !parts[1]) {
    return json({ error: "not found" }, request, 404);
  }

  const address = normalizeAddress(parts[1]);
  const kvKey = `lab:${address}`;

  // ── GET /lab/:address — public view (public calls only, no notes) ─
  if (request.method === "GET") {
    const raw = await env.LAB_STORE.get(kvKey);
    if (!raw) {
      return json({ theses: [], notes: {} }, request);
    }
    return json(publicLabView(cleanLabRecord(JSON.parse(raw))), request);
  }

  // ── POST /lab/:address/read — the full record, owner only ─
  if (request.method === "POST" && parts[2] === "read") {
    const body = await bodyOrNull(request);
    const auth = checkLabAuth(address, body?.labAuth, now());
    if (!auth.ok) return unsigned(request, "sign_to_read", auth);
    const raw = await env.LAB_STORE.get(kvKey);
    return json(cleanLabRecord(raw ? JSON.parse(raw) : null), request);
  }

  // ── POST /lab/:address/stats — the header's closed-trade numbers, owner only (labStats.mjs) ─
  // Its own narrow signature (body.statsAuth), checked before the key lookup. Not the Lab signature: that message
  // says what it lets the worker do, and this read isn't in it.
  if (request.method === "POST" && parts[2] === "stats") {
    const out = await handleLabStats(env, address, await bodyOrNull(request), { now: now(), fetchImpl });
    return json(out.body, request, out.status);
  }

  // ── PUT /lab/:address ──────────────────────────────────
  if (request.method === "PUT") {
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "invalid json" }, request, 400);
    }

    // Owner check FIRST: everything below (copy count, notifications, autocopy stamp, write) is a
    // side effect on someone's record.
    const auth = checkLabAuth(address, body?.labAuth, now());
    if (!auth.ok) return unsigned(request, "sign_to_save", auth);

    if (!Array.isArray(body.theses) || typeof body.notes !== "object") {
      return json({ error: "expected { theses: [], notes: {} }" }, request, 400);
    }

    // Seal the save BEFORE any side effect: which calls it publishes (and whether it may) decides
    // the challenge fan-out and the autocopy stamp below.
    // A record or registry that can't be read refuses the save (503): it never passes for an empty one.
    let prep;
    try { prep = await prepareSeal(env, address, (await readLabRecord(env.LAB_STORE, address))?.theses || [], body.theses, now(), { readMark }); }
    catch (e) { const no = labRefusal(e); if (!no) throw e; console.error("[lab] save refused", address, String(e?.message || e)); return json(no.body, request, no.status); }
    if (prep.error) return json({ error: prep.error, hint: "Publish fewer calls in one save." }, request, 400);
    const { sealed, commit } = prep;

    // The save itself, before anyone is told (2026-12-27): the copy count, the alerts and the autocopy stamp used to go out first, so
    // a save that then failed left followers' agents copying a call nobody had.
    // Only the calls (sealed) and the journal are ever stored: commit writes nothing else the body carried, so not the signature
    // (a stored one is replayable), the copy details or a key someone sent along.
    const dataToSave = { notes: body.notes };
    try { await commit(dataToSave); }
    catch (e) { const no = labRefusal(e); if (!no) throw e; console.error("[lab] save refused", address, String(e?.message || e)); return json(no.body, request, no.status); }

    // Ph27/28: notify original author and increment copyCount when a thesis is copied
    // The call is saved: from here a failure is logged, never the answer to the save.
    if (body.copiedFromWallet && typeof body.copiedFromWallet === "string") try {
      const originalWallet = normalizeAddress(body.copiedFromWallet);
      if (originalWallet !== address) {
        const symbol = typeof body.copiedThesisSymbol === "string"
          ? body.copiedThesisSymbol.replace("PERP_", "").replace("_USDC", "")
          : "unknown";
        const direction = typeof body.copiedThesisDirection === "string" ? ` ${body.copiedThesisDirection}` : "";

        // Ph28: increment copyCount on the original thesis
        if (body.copiedThesisId && typeof body.copiedThesisId === "string") {
          try {
            const counted = await editLabRecord(env, originalWallet, (theses) => {
              const orig = theses.find((t) => t?.id === body.copiedThesisId);
              if (!orig) return 0;
              orig.copyCount = (orig.copyCount || 0) + 1;
              return 1;
            });
            if (counted) await stampFeedChanged(env.LAB_STORE);
          } catch (e) { console.error("[copy] count not saved", String(e?.message || e)); }
        }

        await appendNotification(env, originalWallet, {
          id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          type: "copy",
          message: `Someone copied your ${symbol}${direction} thesis`,
          fromWallet: address,
          createdAt: Date.now(),
        });
      }
    } catch (e) { console.error("[copy] note failed", String(e?.message || e)); }

    // Challenge fan-out: when a thesis goes PUBLIC, tell active opposing callers on
    // the same symbol that a counter-view just landed — turning disagreement into a
    // thread. Fires ONLY on the public transition (compared against the stored copy),
    // never on ordinary edits, so the caller scan stays off the hot path. Capped both
    // ways to bound work + spam. (An aggregate symbol→callers index would remove the
    // scan if publish volume ever grows.)
    try {
      // The calls this save published for the first time, as the server stamped them.
      const newlyPublic = sealed.newlyPublished.filter((t) => t.symbol && t.direction);
      // Autocopy fan-out: stamp the caller's NEWEST just-published call into the
      // agent namespace so followers' agents can mirror it (exec reads
      // caller:latest:{addr}). Self-expiring; the exec gates on stampedAt freshness
      // so a stale call never fires late. Symbol → canonical PERP_ id the exec trades.
      if (newlyPublic.length && env.NEXUS_AGENT) {
        const nt = newlyPublic.reduce((a, b) => ((b.createdAt || 0) > (a.createdAt || 0) ? b : a));
        const sym = normalizeSymbol(nt.symbol);
        if (sym) {
          await env.NEXUS_AGENT.put(`caller:latest:${address}`, JSON.stringify({
            symbol: sym, direction: String(nt.direction).toUpperCase(), id: nt.id,
            createdAt: nt.createdAt || Date.now(), stampedAt: Date.now(),
          }), { expirationTtl: 6 * 3600 });
        }
      }
      if (newlyPublic.length) {
        const listed = { keys: await listAllKeys(env.LAB_STORE, "lab:") };
        for (const nt of newlyPublic.slice(0, 3)) {
          const sym = String(nt.symbol);
          const bareSym = sym.replace("PERP_", "").replace("_USDC", "");
          const dir = String(nt.direction).toUpperCase();
          const opp = dir === "LONG" ? "SHORT" : "LONG";
          let notified = 0;
          for (const k of listed.keys) {
            if (notified >= 10) break;
            const w = k.name.replace("lab:", "");
            if (w === address) continue;
            const raw2 = await env.LAB_STORE.get(k.name);
            if (!raw2) continue;
            let d2; try { d2 = JSON.parse(raw2); } catch { continue; }
            const opposes = (d2.theses || []).some(
              (t) => t.isPublic && !t.duplicateOf && t.symbol === sym && String(t.direction).toUpperCase() === opp
                && (t.status === "ACTIVE" || !t.status)
                && t.gradedOutcome !== "WIN" && t.gradedOutcome !== "LOSS"
            );
            if (!opposes) continue;
            await appendNotification(env, w, {
              id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              type: "challenge",
              message: `Someone posted an opposing ${bareSym} ${dir} call`,
              fromWallet: address,
              thesisId: nt.id,
              thesisWallet: address,
              createdAt: Date.now(),
            });
            notified++;
          }
        }
      }
    } catch (e) { console.error("[challenge] fan-out failed", e && e.message); }

    // Followers hear about the calls this save published for the first time (after the write: a failed
    // save tells nobody). Best-effort, bounded (followAlerts.mjs).
    await notifyFollowersOfCalls(env, address, sealed.newlyPublished);
    return json({
      ok: true,
      published: sealed.theses.filter((t) => isPublished(sealed.registry, t.id)),
      ...(sealed.refused.length ? { refused: sealed.refused } : {}),
    }, request);
  }

  // ── DELETE /lab/:address/thesis/:id ────────────────────
  if (request.method === "DELETE" && parts[2] === "thesis" && parts[3]) {
    const auth = checkLabAuth(address, (await bodyOrNull(request))?.labAuth, now());
    if (!auth.ok) return unsigned(request, "sign_to_save", auth);
    const thesisId = parts[3];
    try {
      return await withLabRecord(env, address, async () => {
        const data = await readLabRecord(env.LAB_STORE, address);
        if (!data) return json({ ok: true }, request);
        // A published call is permanent. A wallet without a registry yet gets one from what it has
        // stored (its public calls, frozen as they are), so its first delete can't remove one either.
        let reg = await readCallRegistry(env.LAB_STORE, address);
        if (!reg) {
          reg = bootstrapRegistry((data.theses || []).map(cleanCall));
          await putAgain(env.LAB_STORE, REGISTRY_KEY(address), JSON.stringify(reg));
          await claimLegacyOwners(env.LAB_STORE, reg.order, address);
        }
        if (reg.calls[thesisId]) {
          return json({ error: "published_permanent", hint: "A published call is permanent. It can't be deleted or hidden." }, request, 409);
        }
        const kept = cleanLabRecord({ ...data, theses: (data.theses || []).filter((t) => t?.id !== thesisId) });
        await putAgain(env.LAB_STORE, kvKey, JSON.stringify(kept));
        return json({ ok: true }, request);
      });
    } catch (e) { const no = labRefusal(e); if (!no) throw e; return json(no.body, request, no.status); }
  }

  // Say which method arrived and what this path takes (2026-11-20: an engine's PUT arrived as another method and the
  // bare 405 didn't say so).
  return json({ error: "method not allowed", received: request.method, allowed: ["GET", "PUT", "POST /lab/:address/read", "POST /lab/:address/stats", "DELETE /lab/:address/thesis/:id"] }, request, 405);
}

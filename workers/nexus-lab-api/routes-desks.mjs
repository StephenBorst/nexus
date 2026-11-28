// ── /desks — teams ranked by their members' combined graded record ─────────────────────────────────────────────────
// A desk groups wallets; its order = the members' graded calls combined (computeCallerStats, the same grade as the
// caller board). One desk per wallet. Moved out of index.js 2026-11-28.
//
// AUTH (borst 2026-11-28): create / join / leave take the LAB signature (`labAuth` in the body, app/lib/labAuth.mjs,
// whose message names "desk membership"), checked by provenWallet BEFORE any read or write. They used to take the
// TRADING signature ('nexus-trading-key-v1', `walletSig`), the one that seeds agent trading keys: a fixed message, so
// a copy can never be rotated, and the page cached it and sent it to a social endpoint. A body carrying `walletSig` is
// refused (`trading_signature_refused`) and the field is never read, so an old client can't keep sending it here.
// Only the current Lab text is accepted (`legacyOk: false`): the older text didn't name desks.
//
// Every mutation runs under one NexusLock lease (LOCK_KEYS.desks): each reads and rewrites a desk record and the
// member's pointer, and two at once could drop a member or seat one wallet in two desks.
import { json } from "./shared.mjs";
import { provenWallet, unsignedSocial } from "./socialAuth.mjs";
import { withLock, LockBusy, LOCK_KEYS } from "./lock.mjs";

const slugify = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);
const MIN_CALLS = 5, FULL_CONF = 30;

/** The order the board uses (members' hit rate + average R, pulled toward zero under 30 calls). */
export function deskOrderScore({ calls, wins, rSum }) {
  const hitRate = calls ? wins / calls : 0, avgR = calls ? rSum / calls : 0;
  const rScore = Math.max(0, Math.min(avgR, 3)) / 3, conf = Math.min(1, calls / FULL_CONF);
  return calls >= MIN_CALLS && avgR > 0 ? Math.round((0.5 * hitRate + 0.5 * rScore) * conf * 1000) / 10 : 0;
}

/** Who is acting, proven by the Lab signature over the CURRENT text. Never reads `walletSig`. */
export function deskActor(body, now = Date.now()) {
  if (body && Object.prototype.hasOwnProperty.call(body, "walletSig")) return { ok: false, reason: "trading_signature_refused" };
  return provenWallet(body?.walletAddress, body?.labAuth, now, { legacyOk: false });
}

/**
 * @param {string[]} parts  the path split ("desks", id?, action?)
 * @param {{ computeCallerStats: (env: any) => Promise<Record<string, { calls: number, wins: number, rSum: number }>>, now?: () => number }} deps
 */
export async function handleDesks(parts, request, env, { computeCallerStats, now = Date.now } = {}) {
  const KV = env.LAB_STORE;
  const refused = (v) => (v.reason === "trading_signature_refused"
    ? json({ error: "trading_signature_refused", hint: "Desks take the Nexus Lab signature (labAuth), never the trading signature. Nothing was changed." }, request, 400)
    : unsignedSocial(request, v));
  const locked = async (fn) => {
    try { return await withLock(env, LOCK_KEYS.desks(), fn); }
    catch (e) {
      if (e instanceof LockBusy) return json({ error: "busy", hint: "Another desk change is in flight. Try again." }, request, 409);
      return json({ error: "lock_unavailable", hint: "Nothing was changed. Try again." }, request, 503);
    }
  };

  // POST /desks — create (creator = first member)
  if (request.method === "POST" && !parts[1]) {
    let body; try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
    const v = deskActor(body, now());
    if (!v.ok) return refused(v);
    const name = String(body?.name || "").trim();
    if (!name) return json({ error: "name_required" }, request, 400);
    const addr = v.wallet;
    return locked(async () => {
      const existing = await KV.get(`desk:mem:${addr}`);
      if (existing) return json({ error: "already_in_desk", deskId: existing, hint: "Leave your current desk first." }, request, 409);
      const base = slugify(name) || `desk-${now().toString(36)}`;
      let id = base, n = 1;
      while (await KV.get(`desk:rec:${id}`)) id = `${base}-${++n}`;
      const desk = { id, name: name.slice(0, 40), owner: addr, members: [addr], createdAt: now() };
      await KV.put(`desk:rec:${id}`, JSON.stringify(desk));
      await KV.put(`desk:mem:${addr}`, id);
      return json({ ok: true, desk }, request);
    });
  }

  // POST /desks/:id/join | /leave
  if (request.method === "POST" && parts[1] && (parts[2] === "join" || parts[2] === "leave")) {
    const id = parts[1];
    let body; try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
    const v = deskActor(body, now());
    if (!v.ok) return refused(v);
    const addr = v.wallet;
    return locked(async () => {
      const raw = await KV.get(`desk:rec:${id}`);
      if (!raw) return json({ error: "desk_not_found" }, request, 404);
      const desk = JSON.parse(raw);
      if (parts[2] === "join") {
        const existing = await KV.get(`desk:mem:${addr}`);
        if (existing) return json({ error: "already_in_desk", deskId: existing }, request, 409);
        if (!desk.members.includes(addr)) desk.members.push(addr);
        await KV.put(`desk:rec:${id}`, JSON.stringify(desk));
        await KV.put(`desk:mem:${addr}`, id);
        return json({ ok: true, desk }, request);
      }
      // leave — only a member can leave; disband if empty; hand ownership on if the owner leaves
      if (!desk.members.includes(addr)) return json({ error: "not_a_member" }, request, 409);
      desk.members = desk.members.filter((m) => m !== addr);
      await KV.delete(`desk:mem:${addr}`);
      if (desk.members.length === 0) { await KV.delete(`desk:rec:${id}`); return json({ ok: true, disbanded: true }, request); }
      if (desk.owner === addr) desk.owner = desk.members[0];
      await KV.put(`desk:rec:${id}`, JSON.stringify(desk));
      return json({ ok: true, desk }, request);
    });
  }

  // GET /desks/:id — detail (members + per-member graded stats)
  if (request.method === "GET" && parts[1]) {
    const raw = await KV.get(`desk:rec:${parts[1]}`);
    if (!raw) return json({ error: "desk_not_found" }, request, 404);
    const d = JSON.parse(raw);
    const stats = await computeCallerStats(env);
    const memberStats = await Promise.all(d.members.map(async (m) => {
      const a = stats[m] || { calls: 0, wins: 0, rSum: 0 };
      const profileRaw = await KV.get(`profile:${m}`);
      const p = profileRaw ? JSON.parse(profileRaw) : {};
      return { wallet: m, displayName: p.displayName || null, pfp: p.pfp || null, calls: a.calls, hitRate: a.calls ? Math.round((a.wins / a.calls) * 1000) / 10 : 0, totalR: Math.round(a.rSum * 100) / 100 };
    }));
    return json({ desk: { ...d, memberStats } }, request);
  }

  // GET /desks — the board
  if (request.method === "GET" && !parts[1]) {
    const stats = await computeCallerStats(env);
    const listed = await KV.list({ prefix: "desk:rec:" });
    const desks = [];
    for (const k of listed.keys) {
      const raw = await KV.get(k.name);
      if (!raw) continue;
      const d = JSON.parse(raw);
      let calls = 0, wins = 0, rSum = 0;
      for (const m of d.members) { const a = stats[m]; if (a) { calls += a.calls; wins += a.wins; rSum += a.rSum; } }
      const hitRate = calls ? wins / calls : 0, avgR = calls ? rSum / calls : 0;
      desks.push({ id: d.id, name: d.name, members: d.members.length, owner: d.owner, calls, hitRate: Math.round(hitRate * 1000) / 10, avgR: Math.round(avgR * 100) / 100, totalR: Math.round(rSum * 100) / 100, score: deskOrderScore({ calls, wins, rSum }) });
    }
    desks.sort((a, b) => b.score - a.score || b.totalR - a.totalR || b.members - a.members);
    desks.forEach((d, i) => { d.rank = i + 1; });
    return json({ desks }, request);
  }

  return json({ error: "not found" }, request, 404);
}

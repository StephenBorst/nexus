// ── /alerts/price/:wallet — price alerts you set (rules app/lib/priceAlerts.mjs, runner priceWatch.mjs) ──────────
//   POST /alerts/price/:wallet            { labAuth }                             → { alerts, max }   your list (private)
//   POST /alerts/price/:wallet/add        { labAuth, coin, level, channels? }     → { alert, alerts }
//   POST /alerts/price/:wallet/remove     { labAuth, id }                         → { alerts }
//   POST /alerts/price/:wallet/channels   { labAuth, id, channels }               → { alerts }
// Every route needs the wallet's Lab signature (labAuth.mjs: "…notifications, phone alerts…"): your levels say where
// your positions are, so even the list is private. The list key is written ONLY here (under a NexusLock lease per
// wallet), the fired stamps ONLY by the runner. The mark for a new alert is read by the server, never the browser.
import { json } from "./shared.mjs";
import { provenWallet, unsignedSocial } from "./socialAuth.mjs";
import { newAlert, mergeFired, isArmed, normChannels, PRICE_ALERTS_MAX, PRICE_ALERTS_FIRED_KEEP } from "../../app/lib/priceAlerts.mjs";
import { PRICE_INDEX_KEY, PRICE_WATCH_WALLETS_MAX, priceListKey, readPriceIndex, readPriceList, readPriceFired } from "./priceWatch.mjs";
import { readMark, goneMarkets } from "./alertBars.mjs";
import { marketCoin } from "../../app/lib/marketRead.mjs";
import { withLock, LockBusy } from "./lock.mjs";
import { SeriesUnread } from "./strictRead.mjs";

async function body(request) {
  try { return await request.json(); } catch { return null; }
}

/** Your alerts, waiting and fired. One that ended because Orderly removed its market is left out (its owner was told).
 *  Throws when either half can't be read: a list built on a failed read would be saved over the real one. */
async function view(kv, w) {
  const [list, fired] = await Promise.all([readPriceList(kv, w), readPriceFired(kv, w)]);
  return mergeFired(list, fired).filter((a) => !a.endedAt);
}

/** Keep every armed alert + the newest fired ones. */
function trimmed(merged) {
  const armed = merged.filter(isArmed);
  const fired = merged.filter((a) => !isArmed(a)).sort((a, b) => b.firedAt - a.firedAt).slice(0, PRICE_ALERTS_FIRED_KEEP);
  const keep = new Set([...armed, ...fired].map((a) => a.id));
  return merged.filter((a) => keep.has(a.id));
}
/** Saved without the fired stamps: those live in the runner's own key. */
const saveList = (kv, w, alerts) => kv.put(priceListKey(w), JSON.stringify(alerts.map(({ firedAt, firedPx, ...rest }) => rest)));

/** On or off the list of wallets the runner checks. false = that list is full, so an alert here would never be looked at. */
async function indexWallet(env, w, on) {
  const kv = env.LAB_STORE;
  return withLock(env, "palert:index", async () => {
    const idx = await readPriceIndex(kv);
    const has = idx.includes(w);
    if (on && !has) {
      let base = idx;
      // Full: drop wallets with nothing armed (their alerts all fired), oldest first, before refusing a new one.
      if (base.length >= PRICE_WATCH_WALLETS_MAX) {
        const keep = [];
        for (const x of base) if ((await view(kv, x)).some(isArmed)) keep.push(x);
        base = keep;
      }
      if (base.length >= PRICE_WATCH_WALLETS_MAX) return false;
      await kv.put(PRICE_INDEX_KEY, JSON.stringify([...base, w]));
    }
    if (!on && has) await kv.put(PRICE_INDEX_KEY, JSON.stringify(idx.filter((x) => x !== w)));
    return true;
  });
}

export async function handlePriceAlerts(parts, request, env, deps = {}) {
  if (parts[0] !== "alerts" || parts[1] !== "price" || !parts[2]) return null;
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, request, 405);
  const now = deps.now ?? Date.now();
  const b = await body(request);
  const who = provenWallet(parts[2], b?.labAuth); // the signature's age: always the real clock (deps.now only stamps setAt)
  if (!who.ok) return unsignedSocial(request, who);
  const w = who.wallet, kv = env.LAB_STORE;
  const action = parts[3] || "";

  try {
    if (!action) return json({ alerts: await view(kv, w), max: PRICE_ALERTS_MAX }, request);

    if (action === "add") {
      const mark = await (deps.readMark || readMark)(b?.coin);
      const made = newAlert({ coin: b?.coin, level: b?.level, mark, channels: b?.channels, now });
      if (made.error === "no_mark") {
        const coin = marketCoin(b?.coin);
        if ((await (deps.goneMarkets || goneMarkets)([coin])).has(coin)) return json({ error: "not_listed", hint: `Orderly doesn’t list a ${coin} market, so an alert can’t be set on it.` }, request, 400);
      }
      if (made.error) return json(made, request, 400);
      let out;
      await withLock(env, `palert:${w}`, async () => {
        const merged = await view(kv, w);
        if (merged.filter(isArmed).length >= PRICE_ALERTS_MAX) { out = { error: "too_many", hint: `You have ${PRICE_ALERTS_MAX} alerts waiting. Remove one first.` }; return; }
        // The runner's list first: an alert saved without it would read "Set" and never be checked.
        if (!(await indexWallet(env, w, true))) { out = { error: "full", hint: "Price alerts are full right now, so nothing was set. Try again later." }; return; }
        const next = trimmed([...merged, made.alert]);
        await saveList(kv, w, next);
        out = { alert: made.alert, alerts: next };
      });
      return json(out, request, out.error ? 409 : 200);
    }

    if (action === "remove" || action === "channels") {
      const id = String(b?.id || "");
      if (!id) return json({ error: "id_required" }, request, 400);
      let next = null;
      await withLock(env, `palert:${w}`, async () => {
        const merged = await view(kv, w);
        if (!merged.some((a) => a.id === id)) return;
        next = trimmed(action === "remove" ? merged.filter((a) => a.id !== id)
          : merged.map((a) => (a.id === id ? { ...a, channels: normChannels(b?.channels) } : a)));
        await saveList(kv, w, next);
        // Inside the same lease, so an alert added right after isn't left off the runner's list. Staying on it costs one read a run.
        if (action === "remove" && !next.some(isArmed)) { try { await indexWallet(env, w, false); } catch { /* the change itself is saved */ } }
      });
      if (!next) return json({ error: "not_found" }, request, 404);
      return json({ alerts: next }, request);
    }
  } catch (e) {
    if (e instanceof LockBusy) return json({ error: "busy", hint: "Another change to your alerts is in flight. Try again." }, request, 409);
    if (e instanceof SeriesUnread) return json({ error: "alerts_unread", hint: "Couldn’t read your alerts right now. Nothing changed. Try again." }, request, 503);
    return json({ error: "lock_unavailable", hint: "Couldn’t save right now. Nothing changed. Try again." }, request, 503);
  }
  return json({ error: "unknown_action" }, request, 404);
}

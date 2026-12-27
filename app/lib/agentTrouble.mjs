// ── When a live agent loses its grip on the account (borst 2026-12-27) ───────────────────────────────────────────────────────
// Three things can go wrong under an agent without the agent doing anything: its trading key stops working, Orderly stops answering
// about the position, or the account's margin runs down. Nothing used to be said until an exit failed. The rules and the words are
// here; exec (nexus-agent-exec) finds them out, lab-api's go-live check reads the same key rule, the Agent tab prints the same line.
//
// `state.account_trouble` = { kind: "key" | "reads", why, at, said? }: one for the agent, open trade or flat.
// `pos.margin_low` = { kind: "liq" | "free", … }: goes with the trade. `pos.margin_said` = when each was last said.
// Telling is all this does: no exit, stop or size changes because of it. Pure; tests: agentTrouble.test.mjs, liveExecution.test.mjs 1m.
import { coinLabel } from "./ticker.mjs";

const HOUR = 3600_000;
export const KEY_AGAIN_MS = HOUR;           // an open trade nobody can manage is said again this often
export const FLAT_KEY_AGAIN_MS = 24 * HOUR; // flat, there is nothing to rescue
export const KEY_SAY_MS = 2 * 60_000;       // a key just replaced reads as gone for a minute (KV hands out the old one)
export const READS_SAY_MS = 10 * 60_000;    // Orderly's own hiccups pass in minutes
export const LIQ_AGAIN_MS = 6 * HOUR;
export const FREE_CHECK_MS = 5 * 60_000;    // one extra read this often while a live trade is open

const num = (v) => (v === null || v === undefined || v === "" || typeof v === "boolean" ? NaN : Number(v));
const price = (v) => `$${num(v).toLocaleString("en-US", { maximumSignificantDigits: 6 })}`;
const sideOf = (pos) => (pos.direction === "SHORT" ? "SHORT" : "LONG");
const nameOf = (pos) => `${sideOf(pos)} ${coinLabel(pos.symbol)}`;

/**
 * What Orderly's public record says about a trading key (GET /v1/get_orderly_key: no signature, so a dead key can still be asked about).
 * @returns {{ state: "ok"|"unread"|"missing"|"scope_unread"|"extra"|"no_trading"|"expired", can?: string[] }}
 */
export function keyStanding(reply, now = Date.now()) {
  if (!reply || typeof reply !== "object" || typeof reply.success !== "boolean") return { state: "unread" };
  const d = reply.success ? reply.data : null;
  if (!d || (d.key_status && d.key_status !== "ACTIVE")) return { state: "missing" };
  const can = String(d.scope ?? "").toLowerCase().split(/[\s,]+/).filter(Boolean);
  if (!can.length) return { state: "scope_unread" };
  if (can.some((s) => s !== "read" && s !== "trading")) return { state: "extra", can };
  if (!can.includes("trading")) return { state: "no_trading", can };
  if (num(d.expiration) <= now) return { state: "expired", can };
  return { state: "ok", can };
}
const KEY_WHY = { missing: "Orderly no longer lists its trading key as active", expired: "its trading key has expired", no_trading: "its trading key can’t place orders" };

/** What a signed read that failed means: the key, when Orderly's own record says so, else "reads". `prev` = what it was a minute ago: a
 *  record that can't be read now doesn't clear a key already known to be dead. */
export function troubleOf(standing, prev = null) {
  if (standing?.state === "unread" && prev?.kind === "key") return { kind: "key", why: prev.why };
  const why = KEY_WHY[standing?.state];
  return why ? { kind: "key", why } : { kind: "reads", why: "Orderly hasn’t answered about its account" };
}
/** Why Orderly isn't giving an answer, when it isn't the key. `away` = nobody gets one. */
export const awayWhy = ({ maint, away, full } = {}) => (maint ? "Orderly is down for maintenance" : away ? "Orderly isn’t answering" : full ? "Orderly is limiting how often it can be asked" : null);
/** The record after one more failed read, and whether to say it now. Written only when `changed`. */
export function nextTrouble(prev, found, { now, open }) {
  const t = prev?.kind === found.kind ? { ...prev, why: found.why, away: found.away } : { ...found, at: now };
  const said = num(t.said) || 0, key = t.kind === "key";
  const after = key ? KEY_SAY_MS : READS_SAY_MS, again = key && !open ? FLAT_KEY_AGAIN_MS : KEY_AGAIN_MS;
  const say = (key || open) && now - t.at >= after && now - said >= again;
  if (say) t.said = now;
  return { trouble: t, say, changed: say || prev?.kind !== t.kind || prev?.why !== t.why || !!prev?.away !== !!t.away };
}

const plainQuote = (s) => String(s).replace(/’/g, "'");
const restingLine = (pos) => (pos.backstop?.id && pos.backstop.trigger ? `The stop at ${price(pos.backstop.trigger)} still rests on Orderly.` : "No stop is known to rest on Orderly.");
/** The Telegram text. `pos` null = flat. */
export function troubleText(t, pos) {
  if (t.kind === "key") {
    return pos
      ? `🚨 <b>The agent can't manage ${nameOf(pos)}</b>\nIt can't close the position or move its stop: ${t.why}. ${restingLine(pos)} Set up a trading key in Settings and the agent carries on with it, or close the trade yourself on the Trade page.`
      : `🔑 <b>The agent can't trade</b>\nIt opens nothing: ${t.why}. Set up a trading key in Settings and it carries on by itself.`;
  }
  if (t.away) return `🛠 <b>${plainQuote(t.why)}, with ${nameOf(pos)} open</b>\nUntil it is back the agent can't read the price, see the position or close it. ${restingLine(pos)} It carries on the minute Orderly answers, and closes at once if its exit is due by then.`;
  return `⚠️ <b>Orderly hasn't answered about ${nameOf(pos)} for ${Math.round(READS_SAY_MS / 60_000)} minutes</b>\nThe agent keeps watching the price and still closes at its own stop and target, but it can't see the position. ${restingLine(pos)} Check it on the Trade page.`;
}

// ── Something under way that doesn't finish ──────────────────────────────────────────────────────────────────────────────────
// `state.stuck` = { symbol, direction, at, said? }: an order to open that Orderly hasn't settled. `pos.close_progress` = { at, why, … }: a
// close under way. `pos.entry_open_at`: the unfilled rest of an entry that won't cancel.
export const STUCK_SAY_MS = 5 * 60_000;
export const STUCK_AGAIN_MS = HOUR;
/** Time to say it (again)? */
export const stuckDue = (at, said, now) => now - at >= STUCK_SAY_MS && now - (num(said) || 0) >= STUCK_AGAIN_MS;
const minutes = (ms) => { const m = Math.max(1, Math.round(ms / 60_000)); return m < 90 ? `${m} minute${m === 1 ? "" : "s"}` : `${Math.round(m / 60)} hours`; };
export const stuckEntryText = (s, now) => `🚨 <b>Orderly hasn't said what became of an order to open ${nameOf(s)}</b>\nThe agent sent it ${minutes(now - s.at)} ago and got no clear answer. It won't send it again, opens nothing else, and asks every minute. If it did fill, no stop is on it yet: check the Trade page.`;
export const stuckGoneText = (s) => `✅ <b>That order to open ${nameOf(s)} never reached Orderly</b>\nNothing was opened. The agent carries on.`;
export const restWontCancelText = (pos, now) => `⚠️ <b>The unfilled rest of ${nameOf(pos)} won't cancel</b>\nPart of the order filled and is managed as usual. The rest has been open for ${minutes(now - pos.entry_open_at)} and could still fill. The agent tries every minute. You can cancel it on the Trade page.`;
/** When to say a close still isn't through: at once, twice more ten minutes apart, then hourly. */
export const closeSayDue = (p, now) => now - (num(p.alertedAt) || 0) >= ((num(p.alerts) || 0) < 3 ? 10 * 60_000 : HOUR);
/** Why a close isn't through, as a clause. `refused` = Orderly's own words. */
export function closeWhy({ dead, maint, away, full, refused } = {}) {
  if (dead) return "its trading key no longer works";
  const words = String(refused ?? "").replace(/[<>&]/g, "").replace(/[._\s]+$/, "").slice(0, 100);
  return awayWhy({ maint, away, full }) ?? (words ? `Orderly refused it (${words})` : "Orderly hasn’t confirmed it");
}

/** Said once when it is over, and only if the trouble was said. */
export const troubleOverText = (t) => (t.kind === "key" ? "✅ <b>The agent's trading key works again</b>\nIt carries on where it was." : "✅ <b>Orderly answers again</b>\nThe agent sees its position.");

// ── Margin ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** The stop that would close this trade now: its own, moved up by break-even or a trail. In price. null = none known. */
export function nearestStop(pos) {
  const entry = num(pos.avg_entry ?? pos.entry_price), sl = num(pos.slPercent), resting = num(pos.backstop?.trigger), long = pos.direction !== "SHORT";
  // A DCA ladder's own stop only runs once every safety order is in: until then the one resting on Orderly is what protects it.
  const own = pos.dca ? [] : [sl > 0 ? -sl : NaN, pos.be_armed ? 0 : NaN, num(pos.trail_stop)].filter(Number.isFinite);
  const px = entry > 0 && own.length ? entry * (1 + ((long ? 1 : -1) * Math.max(...own)) / 100) : NaN;
  const all = [px, resting].filter((p) => p > 0);
  return all.length ? (long ? Math.max(...all) : Math.min(...all)) : null;
}
/** Would Orderly liquidate this trade before its stop closes it? `liq` = Orderly's own estimate. An unread or empty one says nothing. */
export function liquidationFirst(pos, liq, mark) {
  const l = num(liq), stop = nearestStop(pos), m = num(mark), long = pos.direction !== "SHORT";
  if (!(l > 0) || !(m > 0) || stop === null) return null;
  return (long ? l >= stop : l <= stop) ? { kind: "liq", liq: l, stop } : null;
}
/** Is it time to read the account's free collateral again? */
export const freeCheckDue = (pos, now) => now - (num(pos.free_at) || 0) >= FREE_CHECK_MS;

/** What to keep on the trade, and what to say now: { text, urgent } (urgent = our ops chat hears it too), or null. `free` = the last free collateral read (undefined = not read yet). Changes `pos`. */
export function noteMargin(pos, { liq, mark, free, now }) {
  const low = liquidationFirst(pos, liq, mark) ?? (Number.isFinite(num(free)) && num(free) <= 0 ? { kind: "free", free: num(free) } : null);
  if (!low) { delete pos.margin_low; return null; }
  pos.margin_low = { ...low, at: pos.margin_low?.kind === low.kind ? pos.margin_low.at : now };
  const said = num(pos.margin_said?.[low.kind]) || 0;
  if (low.kind === "free" ? said : now - said < LIQ_AGAIN_MS) return null; // no free margin is ordinary for a full-size trade: once a trade is enough
  pos.margin_said = { ...pos.margin_said, [low.kind]: now };
  const text = low.kind === "liq"
    ? `🚨 <b>Orderly would liquidate ${nameOf(pos)} before its stop</b>\nThe account's margin has run down: Orderly now estimates liquidation near ${price(low.liq)}, and the stop is at ${price(low.stop)}. Add funds, or make a position smaller on the Trade page.`
    : `⚠️ <b>You have no free margin left on Orderly</b>\n${nameOf(pos)} is still open and its stop still works, but the agent can't add to it or open anything else. Another loss on the account could bring liquidation closer. Add funds, or close something.`;
  return { text, urgent: low.kind === "liq" };
}

// ── The Agent tab ────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** What is wrong now, in one line, or null. */
export function troubleLine(state, now = Date.now()) {
  const pos = state?.current_position, live = pos && !pos.paper ? pos : null, t = state?.account_trouble;
  if (live?.key_gone && state.active === false) return `It is off and couldn’t close ${nameOf(live)}: its trading key is missing. Close it yourself on the Trade page.`;
  if (live?.key_gone) return "Its trading key is missing, so it can’t manage the open trade. Set one up in Settings → Trading key.";
  if (t?.kind === "key") return `${live ? "It can’t manage the open trade" : "It can’t trade"}: ${t.why}. Set one up in Settings → Trading key.`;
  const p = live?.close_progress;
  if (p?.reason && p.at) return `Closing ${nameOf(live)}, ${minutes(now - p.at)} so far: ${p.why ?? "Orderly hasn’t confirmed it"}. It tries again every minute.`;
  if (state?.stuck) return `It sent an order to open ${nameOf(state.stuck)} and Orderly hasn’t said what became of it. It asks every minute and opens nothing else.`;
  if (t?.kind === "reads" && (t.said || now - t.at >= 2 * 60_000)) return t.away || !live ? `${t.why}. ${live ? "It carries on with the open trade the minute it answers." : "It opens nothing until it can ask again."}` : "Orderly hasn’t answered about its position. It keeps watching the price.";
  if (live?.entry_open && !live.entry_unseen && live.entry_open_at && now - live.entry_open_at >= STUCK_SAY_MS) return "The unfilled rest of its entry order won’t cancel. It tries every minute.";
  const m = live?.margin_low;
  if (m?.kind === "liq") return `Margin is low: Orderly would liquidate near ${price(m.liq)}, before the stop at ${price(m.stop)}. Add funds or make the position smaller.`;
  if (m?.kind === "free") return "No free margin is left on Orderly. Its exits still work, but it can’t add to the trade.";
  return null;
}

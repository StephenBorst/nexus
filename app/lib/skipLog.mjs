// ── The skip log (borst 2026-12-26, Agent Tier 2 #1): why the agent didn't trade, in plain English ──────────────────────────
// "Skipped ETH: spread too wide (39 bps)". The last SKIP_LOG_MAX decisions, newest first, inside the agent's own record
// (`state.skip_log`), so exec stays its one writer and the log costs no key of its own. A dry run (dryRun.mjs) adds what it would
// have opened and closed.
//
// What is stored is a code and its numbers. The words are made here, once, for the server, the Agent tab and Ask Nexus: nothing
// stored under the hood (`regime-gated (RISK_OFF vs LONG)`, `daily_loss_usd`) can reach a screen. A code this file doesn't know
// falls back to its reason cleaned up, else to one honest sentence.
//
// The same reason on the same coin is written once an hour, not every minute. House paper runs never write here: exec doesn't call it for them.
// Pure. Tests: skipLog.test.mjs.
import { coinLabel } from "./ticker.mjs";
import { shortName } from "./strategyNames.mjs";
import { EXIT_WORDS } from "./exitWords.mjs";
import { slipWhy } from "./slippagePause.mjs";

export const SKIP_LOG_MAX = 50;
export const SKIP_REPEAT_MS = 3600_000;
const DAY_MS = 86_400_000, WHY_MAX = 200;

// ── Numbers ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const trim = (x, d = 2) => String(Number(x.toFixed(d)));
const usd = (v, d = 2) => { const x = num(v); return x === null ? null : `$${Math.abs(x).toLocaleString("en-US", Math.abs(x) >= 1000 || Number.isInteger(x) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: d, maximumFractionDigits: d })}`; };
const signed = (v) => { const x = num(v); return x === null ? null : `${x > 0 ? "+" : x < 0 ? "−" : ""}$${Math.abs(x).toFixed(2)}`; };
const pct = (v, d = 2) => { const x = num(v); return x === null ? null : `${trim(Math.abs(x), d)}%`; };
const price = (v) => { const x = num(v); return x === null || !(x > 0) ? null : `$${x >= 1000 ? x.toLocaleString("en-US", { maximumFractionDigits: 2 }) : x >= 1 ? trim(x, 4) : trim(x, Math.min(12, 3 - Math.floor(Math.log10(x))))}`; };
const bpsText = (v) => { const x = num(v); return x === null ? null : `${x > 0 && x < 1 ? "under 1" : Math.round(x)} bps`; };
const paren = (x) => (x ? ` (${x})` : "");
const sideWord = (d) => (d === "LONG" ? "long" : d === "SHORT" ? "short" : null);

// ── Free text ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
const SESSION = { ASIA: "Asia", EUROPE: "Europe", US: "US" };
const listed = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? "no session");
const WORDS = {
  regime: (n) => (n.label === "RISK_ON" ? "the wider market is rising, so this agent opens no shorts" : "the wider market is falling, so this agent opens no longs"),
  smart_money: (n) => `${n.count ? `${n.count} ` : ""}top traders are ${sideWord(n.side) ?? "on the other side"}, against this trade`,
  session: (n) => `outside its trading hours (${SESSION[n.now] ?? "this"} session; it trades ${listed((n.allowed ?? []).map((s) => SESSION[s] ?? coinLabel(s)))})`,
  vol_low: (n) => `price is too calm${paren(n.atr != null && `moving ${pct(n.atr)} an hour, it needs ${pct(n.need)}`)}`,
  vol_high: (n) => `price is too wild${paren(n.atr != null && `moving ${pct(n.atr)} an hour, its limit is ${pct(n.need)}`)}`,
  funding_calm: () => "funding isn’t extreme enough for this agent’s setting",
};
// The brain's own reasons, as it writes them (nexus-agent-brain logic.mjs), each with the code and numbers it stands for.
const GATES = [
  [/regime-gated \((RISK_ON|RISK_OFF) vs (?:LONG|SHORT)\)/g, (_, label) => WORDS.regime({ label })],
  [/smart-money-gated \((\d+) traders (LONG|SHORT)\)/g, (_, count, side) => WORDS.smart_money({ count, side })],
  [/session-gated \((\w+) not in \[([^\]]*)\]\)/g, (_, now, allowed) => WORDS.session({ now, allowed: allowed.split(",").map((s) => s.trim()).filter(Boolean) })],
  [/vol-gated \(atr ([\d.]+)% < min ([\d.]+)%\)/g, (_, atr, need) => WORDS.vol_low({ atr, need })],
  [/vol-gated \(atr ([\d.]+)% > max ([\d.]+)%\)/g, (_, atr, need) => WORDS.vol_high({ atr, need })],
  [/funding not extreme \([^)]*\)/g, () => WORDS.funding_calm()],
];

/** Any stored reason as a person would say it: known gates in words, a strategy's id as its name, no internal key left in it. */
export function plainReason(text) {
  let s = Array.from(String(text ?? ""), (ch) => (ch.charCodeAt(0) < 32 ? " " : ch)).join("");
  for (const [re, say] of GATES) s = s.replace(re, say);
  return s
    .replace(/\bPERP_[A-Za-z0-9]+_USDC(?:_[A-Za-z0-9]+)?\b/g, (m) => coinLabel(m))
    .replace(/[A-Za-z0-9]*_[A-Za-z0-9_]*/g, (m) => { const name = shortName(m.toLowerCase()); return name.includes("_") ? m.toLowerCase().replace(/_+/g, " ").trim() : name; })
    .replace(/(\w)-gated\b/g, "$1 filter")
    .replace(/\s+—\s+sat out\b/g, "")
    .replace(/\s+/g, " ").trim();
}

// ── Every code, in words ──────────────────────────────────────────────────────────────────────────────────────────────────
// Read after "Skipped ETH: ". `n` = the numbers stored with it, `why` = its reason cleaned up. All of them work with no numbers at all.
const REASONS = {
  // The market (nexus-agent-exec/entryQuality.mjs)
  spread: (n) => `spread too wide${paren(bpsText(n.bps))}`,
  depth: (n) => `order book too thin${n.usd ? ` for a ${usd(n.usd)} trade` : ""}`,
  volume: (n) => (n.usd ? `a ${usd(n.usd)} trade is too big for the ${usd(n.day)} traded in 24 hours` : `too little trading${paren(n.day != null && `${usd(n.day)} in 24 hours`)}`),
  price_check: (n) => `its price looked wrong${paren(n.pct != null && `${pct(n.pct)} away from its ${n.from === "book" ? "order book" : "index"}`)}`,
  price_unread: () => "its price couldn’t be read",
  book_unread: () => "its order book couldn’t be read",
  volume_unread: () => "its 24 hour volume couldn’t be read",
  price_doubt: () => "its price jumped or didn’t match, so nothing closed on it until it was checked again",
  liquidation: (n) => `Orderly would liquidate it before its stop${paren(n.liq && `near ${price(n.liq)}, stop ${price(n.stop)}`)}`,
  liq_unread: () => "its liquidation price couldn’t be worked out",
  market_closed: () => "it isn’t open for trading on Orderly",
  rules_unread: () => "its trading rules couldn’t be read",
  delisted: () => "Orderly delisted it",
  leverage: (n) => `Orderly didn’t take ${n.lev ? `${trim(num(n.lev))}×` : "the"} leverage`,
  // The agent's own rules
  market_list: () => "it isn’t in this agent’s markets",
  paper_only: () => "this strategy isn’t enabled for live yet",
  paper_exit: () => "these exits aren’t enabled for live yet",
  exit_setup: () => "its exit settings can’t all be on at once",
  size_setup: () => "its size setting doesn’t work with its other settings",
  live_plan: (_, why) => why || "it isn’t part of the signed live plan",
  order_over: (_, why) => `your direct order ended${paren(why)}`,
  direct_order: (n) => `your ${n.order ? `${n.order} ` : ""}order is still waiting, and it goes first`,
  daily_budget: (n) => (n.left != null && n.cap ? `only ${usd(n.left)} is left of the day’s ${usd(n.cap)} loss cap` : "too little is left of the day’s loss cap"),
  daily_trades: (n) => `daily trade cap reached${paren(n.cap && `${n.count ?? n.cap} of ${n.cap}`)}`,
  daily_loss_usd: (n) => `daily loss cap reached${paren(n.cap && `${signed(n.pnl)} of ${usd(n.cap)}`)}`,
  daily_loss_r: (n) => `daily loss cap reached${paren(n.cap && `−${trim(Math.abs(num(n.r) ?? 0), 1)}R of ${trim(num(n.cap), 1)}R`)}`,
  loss_streak: (n) => `paused after ${n.losses ? `${n.losses} losses` : "losses"} in a row`,
  limits_invalid: (_, why) => why || "its risk limits are missing or out of range",
  slippage_pause: (n) => slipWhy(n),
  exposure: (n) => `it would take your total position past ${n.cap ? `your ${usd(n.cap)} limit` : "your limit"}`,
  size: (n) => `the trade is below Orderly’s smallest order${paren(n.min && usd(n.min))}`,
  no_range: () => "its recent price range couldn’t be read, so its stop couldn’t be set",
  no_stop: () => "no usable stop could be worked out",
  trend_wait: () => "its stop was hit, so it waits for the daily trend to change",
  cooldown: () => "15 minute wait after the last trade",
  stale_signal: (n) => `the signal was old${paren(n.min != null && `${Math.round(n.min)} minutes`)}`,
  stale_webhook: () => "the webhook arrived too late",
  busy: () => "already in a trade",
  low_confidence: () => "the signal was too weak",
  no_id: () => "the signal had no time on it, so it couldn’t be protected from a double order",
  // The account
  exchange_check: (_, why) => why || "Orderly already shows a position or an order there",
  old_stop: () => "an old stop on Orderly isn’t cancelled yet",
  no_key: () => "no trading key is set up",
  key_expiring: () => "the trading key would expire before the trade could finish",
  live_paused: () => "live trading is paused on Nexus",
  order_refused: (_, why) => `Orderly refused the order${paren(why)}`,
  order_unsure: () => "Orderly hasn’t said what became of the order",
  not_filled: () => "the order went in and nothing filled",
  // The strategy's own filters (the brain)
  ...WORDS,
};
const GATE_CODES = new Set(Object.keys(WORDS));
export const SKIP_CODES = Object.freeze(Object.keys(REASONS));

// Stored numbers are never trusted to be numbers: one that isn't is left out, and every sentence reads without it.
const usable = (n) => Object.fromEntries(Object.entries(n && typeof n === "object" ? n : {}).filter(([, v]) => (typeof v === "number" ? Number.isFinite(v) : v !== null && v !== undefined && v !== "")));
const lowerFirst = (s) => (/^[A-Z][a-z]/.test(s) && !s.startsWith("Orderly") ? s[0].toLowerCase() + s.slice(1) : s);
/** Why, without the coin: "spread too wide (39 bps)". Never an internal key, whatever was stored. */
export function reasonText(entry) {
  const by = String(entry?.by ?? ""), why = lowerFirst(plainReason(entry?.why).replace(/\.$/, ""));
  const say = Object.hasOwn(REASONS, by) ? REASONS[by](usable(entry?.n), why) : why || "a safety check held it back";
  return say.length > WHY_MAX ? `${say.slice(0, WHY_MAX - 1)}…` : say;
}

const VERB = { open: "Would have opened", add: "Would have added to", trim: "Would have taken part profit on", close: "Would have closed" };
/** One decision as a sentence: "Skipped ETH: spread too wide (39 bps)" · "Would have closed ETH long at its stop". */
export function decisionText(entry) {
  const coin = coinLabel(entry?.symbol), side = sideWord(entry?.direction), kind = entry?.kind;
  if (kind === "trim" && entry.by === "HALF") return `Would have taken half off ${coin}${side ? ` ${side}` : ""}, as you asked`; // its owner's tap (tradeTaps.mjs)
  if (VERB[kind]) return `${VERB[kind]} ${coin}${side ? ` ${side}` : ""}${kind === "close" ? ` at ${EXIT_WORDS[entry.by] ?? "its exit"}` : ""}`;
  if (entry?.by === "price_doubt") return `Held ${coin}: ${reasonText(entry)}`;
  if (entry?.n?.add) return `Skipped a safety order on ${coin}: ${reasonText(entry)}`;
  if (entry?.by === "slippage_pause") return `New live trades paused${coin ? ` after ${coin}` : ""}: ${reasonText(entry)}`;
  return `${coin ? `Skipped ${coin}${entry?.n?.more > 0 ? ` and ${entry.n.more} more` : ""}` : "New trades on hold"}: ${reasonText(entry)}`;
}

const cost = (n) => (n.bps == null ? "book cost not read" : `book cost ${bpsText(n.bps)}${n.costUsd >= 0.01 ? ` (${usd(n.costUsd)})` : ""}`);
/** The numbers of a dry run's trade, in short pieces. */
function facts(entry) {
  const n = usable(entry?.n);
  if (entry?.kind === "open") return [
    n.usd && `${usd(n.usd)} at ${trim(num(n.lev) ?? 1)}×`, n.entry && `in at ${price(n.entry)}`,
    n.stop && `stop ${price(n.stop)}`, n.target && `target ${price(n.target)}${n.more ? ` + ${n.more} more` : ""}`, cost(n), n.cut && "made smaller to fit the day’s loss cap",
  ].filter(Boolean);
  if (entry?.kind === "add") return [n.usd && `${usd(n.usd)} more`, n.entry && `average ${price(n.entry)}`, cost(n)].filter(Boolean);
  if (entry?.kind === "close" || entry?.kind === "trim") return [n.exit && `out at ${price(n.exit)}`, cost(n), n.pnl != null && "before fees and funding"].filter(Boolean);
  return [];
}

// ── Writing ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
const push = (state, entry) => { state.skip_log = [entry, ...(Array.isArray(state.skip_log) ? state.skip_log : [])].slice(0, SKIP_LOG_MAX); };

/** Note one skip on the agent's record. False = this reason on this coin was noted in the last hour: nothing changed, nothing to save. */
export function logSkip(state, { by, symbol = null, direction = null, n = null, why = null }, now = Date.now()) {
  // A filter holds back every coin at once and comes as one line ("Skipped ETH and 3 more"), whichever coin leads it.
  const same = (e) => e?.kind === "skip" && e.by === by && (GATE_CODES.has(by) || (e.symbol ?? null) === (symbol ?? null)) && now - e.at < SKIP_REPEAT_MS;
  if ((Array.isArray(state.skip_log) ? state.skip_log : []).some(same)) return false;
  push(state, { at: now, kind: "skip", by, ...(symbol ? { symbol } : {}), ...(direction ? { direction } : {}), ...(n && Object.keys(n).length ? { n } : {}), ...(why ? { why: String(why).slice(0, WHY_MAX) } : {}) });
  return true;
}
/** Note what a dry run would have done: every one of them. `kind`: open · add · trim · close. */
export function logDryRun(state, { kind, by = null, symbol, direction, n = {} }, now = Date.now()) {
  push(state, { at: now, kind, ...(by ? { by } : {}), symbol, direction, n });
}

// ── Reading ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
const isRow = (e) => typeof e?.text === "string";
/** One entry → what a screen prints. Everything is finished text; `kind` only picks the mark beside it. */
const toRow = (e) => ({
  at: e.at, kind: VERB[e.kind] ? e.kind : "skip", coin: coinLabel(e.symbol) || null, side: sideWord(e.direction),
  text: decisionText(e), detail: facts(e).join(" · ") || null, pnl: num(e.kind === "close" || e.kind === "trim" ? e.n?.pnl : null),
});
/** The log as served: newest first, at most SKIP_LOG_MAX, all plain English. Rows already made into words pass through. */
export function skipLogView(log) {
  return (Array.isArray(log) ? log : []).filter((e) => e && num(e.at) > 0).slice(0, SKIP_LOG_MAX).map((e) => (isRow(e) ? e : toRow(e)));
}
const latest = (state, now, want) => { const r = skipLogView(state?.skip_log).find(want); return r && now - r.at < DAY_MS ? r : null; };
/** The last thing it skipped in the past day, or null. */
export const latestSkip = (state, now = Date.now()) => latest(state, now, (r) => r.kind === "skip");
/** The last thing a dry run would have done in the past day, or null. */
export const latestDecision = (state, now = Date.now()) => latest(state, now, (r) => r.kind !== "skip");

// ── The Agent tab's list (app/pages/lab/AgentSkipLog.tsx draws these and formats nothing) ───────────────────────────────────
const ago = (ms) => (ms < 60_000 ? "now" : ms < 3600_000 ? `${Math.floor(ms / 60_000)}m` : ms < DAY_MS ? `${Math.floor(ms / 3600_000)}h` : `${Math.floor(ms / DAY_MS)}d`);
const clock = (at) => `${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC`;
/** The log, finished: { title, rows: [{ id, when, at, kind, text, detail, pnl, tone }], line }. `line` stands in for the list when there is nothing to show. */
export function skipLogRows(log, { now = Date.now(), unread = false, loading = false, dry = false } = {}) {
  const rows = skipLogView(log).map((r, i) => ({
    id: `${r.at}-${i}`, when: ago(Math.max(0, now - r.at)), at: clock(r.at), kind: r.kind, text: r.text, detail: r.detail,
    pnl: signed(r.pnl), tone: r.pnl > 0 ? "pos" : r.pnl < 0 ? "neg" : null,
  }));
  const line = rows.length ? null
    : unread ? "Couldn’t read the log. It loads again with the page."
      : loading ? "Reading the log…"
        : dry ? "Nothing yet. What the agent would have opened, closed or skipped shows up here."
          : "Nothing skipped yet. When the agent passes on a trade, the reason shows up here.";
  return { title: dry ? "Dry run log" : "Skip log", note: `Last ${SKIP_LOG_MAX} decisions. A reason that keeps coming back is written once an hour.`, rows, line };
}

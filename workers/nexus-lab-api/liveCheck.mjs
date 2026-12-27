// ── Before an agent goes live: can it trade, and will Orderly let it? (borst 2026-12-27) ─────────────────────────────────────
//   POST /agent/:address/live-check { session | walletSig, config? }   the answer, any time. Reads only: it switches nothing on.
//   liveCheckRefusal                                                   the same check on every route that makes an agent live
//
// Four questions, each answered pass, warn or block, in plain words:
//   key     the trading key is on the Orderly account and can only read and trade (Orderly's own record of it, not ours)
//   funds   free collateral covers one trade's margin plus the day's loss limit
//   market  each coin is open and passes the checks exec makes before every live order (entryQuality.mjs: the same functions)
//   price   what a fill would cost against Orderly's price: 0.3% or more worse is what counts towards the slippage pause
// One bad coin is a warning while another is fine: exec asks the market again before every order and skips that coin. No coin left =
// block. A price gap only ever warns. Anything that couldn't be read is said, and a key or a balance that couldn't be read blocks.
//
// Asked only when an agent starts live or takes more risk (agentAuth.mjs configChallengeNeeded): lowering a limit, stepping down to
// Assisted, DEACTIVATE and KILL never wait for it. Paper, Dry run and house runs never reach it.
// The reply carries a balance, so it is for the wallet's owner only: never a public GET.
import bs58 from "bs58";
import { absentFromList } from "../nexus-agent-exec/delisted.mjs";
import { bookOf, fillsAgainstMark, marketRefusal, maxLeverage } from "../nexus-agent-exec/entryQuality.mjs";
import { isKeyPointer, keyHoldRefusal, resolveKeyRecord } from "../nexus-agent-exec/agentKey.mjs";
import { dcaUnitMargin, snapQty } from "../nexus-agent-exec/logic.mjs";
import { readQuotes } from "../nexus-carry-engine/carryQuotes.mjs";
import { compactBook, KEEP_USD } from "../../app/lib/orderBook.mjs";
import { SLIP_HIGH_BPS, SLIP_HITS, SLIP_OF } from "../../app/lib/slippagePause.mjs";
import { liveArmingRefusal, paperAndDryOnly } from "../../app/lib/liveArming.mjs";
import { keyStanding } from "../../app/lib/agentTrouble.mjs";
import { coinLabel } from "../../app/lib/ticker.mjs";
import { mapLimit, orderlyGet, whyFailed } from "./orderlyGet.mjs";
import { aesGcmDecrypt } from "./seedVault.mjs";
import { orderlyHeaders, orderlyKeyOf, readKeyRecord } from "./v2Keys.mjs";

const ORDERLY = "https://api-evm.orderly.org";
// The Lab waits 20 s for an answer: every read has a limit, and the slowest path through them stays under 15.
export const READ_MS = 4_000;
const BOOK_RETRIES = 6; // coins the public socket didn't answer for, asked once through the agent's own key

const num = (v) => (v === null || v === undefined || v === "" || typeof v === "boolean" ? NaN : Number(v));
const usd = (x) => `$${(Math.round(x * 100) / 100).toLocaleString("en-US", Number.isInteger(Math.round(x * 100) / 100) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (bps) => `${Math.round(Math.abs(bps)) / 100}%`;
const list = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : xs[0] ?? "");
const item = (id, status, line, more = {}) => ({ id, status, line, ...more });
const symbolsOf = (config) => [...new Set(Array.isArray(config?.symbols) ? config.symbols.map(String) : [])];

// ── The four answers (pure) ──────────────────────────────────────────────────────────────────────────────────────────────────
const NEW_KEY = "Set up a new one in Settings → Trading key.";
/** `reply` = Orderly's public record of this key (GET /v1/get_orderly_key). */
export function keyItem({ creds, reply, holdHours, now = Date.now() }) {
  const no = (line) => item("key", "block", line);
  if (!creds) return no("There is no trading key for this agent. Set one up in Settings → Trading key.");
  if (creds.unread) return no("Your trading key couldn’t be read. Try again in a minute.");
  if (!reply || typeof reply !== "object") return no("Orderly didn’t answer about your trading key. Try again in a minute.");
  const { state, can } = keyStanding(reply, now); // the rule exec asks a key that stopped working by (agentTrouble.mjs)
  if (state === "unread" || state === "missing") return no(`Orderly doesn’t list your trading key as active. ${NEW_KEY}`);
  if (state === "scope_unread") return no("Orderly didn’t say what your trading key may do. Try again in a minute.");
  if (state === "extra") return no(`Your trading key can do more than trade (${can.join(", ")}). An agent’s key must not be able to withdraw. ${NEW_KEY}`);
  if (state === "no_trading") return no(`Your trading key can’t place orders. ${NEW_KEY}`);
  if (state === "expired") return no(`Your trading key has expired. ${NEW_KEY}`);
  if (keyHoldRefusal({ keyData: { v: creds.v, expiresAt: creds.expiresAt }, now, maxHoldHours: holdHours })) {
    return item("key", "warn", `Your trading key runs out before a ${holdHours}h trade would have to close, so the agent opens nothing until you renew it in Settings → Trading key.`);
  }
  return item("key", "pass", "Your trading key is active on Orderly. It can trade and can’t withdraw.");
}

/** `reply` = Orderly's GET /v1/positions. `holding` = this agent already has a live trade open, so its margin is already paid. */
export function fundsItem({ creds, reply, config, holding = false }) {
  if (!creds || creds.unread) return item("funds", "warn", "Your balance wasn’t checked: it can only be read with a trading key.");
  const free = reply?.success === true ? num(reply.data?.free_collateral) : NaN;
  if (!Number.isFinite(free)) return item("funds", "block", "Your balance on Orderly couldn’t be read. Try again in a minute.");
  const margin = holding ? 0 : num(config.capitalPerTrade), limit = num(config.maxDailyLossUsdc), need = margin + limit;
  const n = { free: Math.round(free * 100) / 100, need, margin, dailyLoss: limit };
  const parts = margin ? `${usd(margin)} margin for a trade plus the ${usd(limit)} daily loss limit` : `the ${usd(limit)} daily loss limit`;
  if (!(free >= need)) {
    const line = `You have ${usd(Math.max(0, free))} free on Orderly. This needs ${usd(need)}: ${parts}. Add funds, or lower ${margin ? "one of them" : "it"}.`;
    return item("funds", holding ? "warn" : "block", line, { n });
  }
  if (margin && Number(config.volTargetPct) > 0 && free < margin * 2 + limit) {
    return item("funds", "warn", `You have ${usd(free)} free on Orderly. That covers a normal trade, but volatility sizing can double the margin to ${usd(margin * 2)}.`, { n });
  }
  return item("funds", "pass", `You have ${usd(free)} free on Orderly. That covers ${parts}.`, { n });
}

/** Why exec wouldn't open this coin right now, or null, and what its fills would cost. `info` / `futures` = Orderly's whole lists. */
export function coinCheck({ symbol, config, info, futures, book }) {
  const coin = coinLabel(symbol), rules = info?.data?.rows?.find?.((r) => r?.symbol === symbol), row = futures?.data?.rows?.find?.((r) => r?.symbol === symbol);
  const no = (why, unread = false) => ({ symbol, coin, why, unread });
  if (absentFromList(info, symbol)) return no(`${coin} isn’t listed on Orderly`);
  if (!rules) return no(`${coin}’s trading rules couldn’t be read`, true);
  if (rules.status !== undefined && rules.status !== "ACTIVE") return no(`${coin} isn’t open for trading on Orderly`);
  const top = maxLeverage(rules);
  if (!top) return no(`${coin}’s trading rules couldn’t be read`, true);
  const leverage = Math.min(num(config.leverage), top), dca = config.dcaEnabled ? config.dca : null, capital = num(config.capitalPerTrade);
  const first = (dca ? dcaUnitMargin(capital, dca) : capital) * leverage, mark = num(row?.mark_price);
  const bad = marketRefusal({ coin, mark, notional: first, dayUsd: capital * leverage, row, book });
  if (bad) return no(bad.why, /unread$/.test(bad.by));
  const min = num(rules.min_notional) || 0;
  if (!snapQty({ capitalPerTrade: first, leverage: 1, markPrice: mark, baseTick: rules.base_tick, baseMin: rules.base_min, minNotional: min }).ok) {
    return no(`${usd(first)} is under Orderly’s smallest ${coin} order${min ? ` (${usd(Math.max(min, (num(rules.base_min) || 0) * mark))})` : ""}`);
  }
  return { symbol, coin, why: null, notional: first, fills: fillsAgainstMark(book, mark, first) };
}

/** One item for the coins that are fine, one for each that isn't, and one for each whose fills would count towards the pause. */
export function marketItems(checks) {
  if (!checks.length) return [item("market", "block", "No markets are picked, so the agent would trade nothing.")];
  const good = checks.filter((c) => !c.why), out = [];
  if (good.length) out.push(item("market", "pass", `${list(good.map((c) => c.coin))} ${good.length > 1 ? "are" : "is"} open, with enough trading and a deep enough order book.`, { symbols: good.map((c) => c.symbol) }));
  for (const c of checks) if (c.why) out.push(item("market", good.length ? "warn" : "block", `${c.why[0].toUpperCase()}${c.why.slice(1)}.${good.length ? " The agent skips it until that changes." : c.unread ? " Try again in a minute." : ""}`, { symbols: [c.symbol] }));
  const costly = good.filter((c) => c.fills && Math.max(c.fills.buy, c.fills.sell) >= SLIP_HIGH_BPS); // one of the two is never under the gap itself
  for (const c of costly) out.push(item("price", "warn", priceLine(c), { symbols: [c.symbol], n: { gapBps: c.fills.gap, buyBps: c.fills.buy, sellBps: c.fills.sell } }));
  const near = good.filter((c) => c.fills && !costly.includes(c));
  if (near.length) out.push(item("price", "pass", `${list(near.map((c) => c.coin))}: a fill right now would be within ${pct(SLIP_HIGH_BPS)} of Orderly’s price.`, { symbols: near.map((c) => c.symbol) }));
  return out;
}
function priceLine({ coin, notional, fills: f }) {
  const buy = f.buy >= f.sell, off = Math.abs(f.gap) >= SLIP_HIGH_BPS;
  const where = off ? `${coin}’s order book sits ${pct(f.gap)} ${f.gap > 0 ? "above" : "below"} Orderly’s price` : `${coin}’s order book is thin right now`;
  return `${where}: ${buy ? "buying" : "selling"} ${usd(notional)} would fill about ${pct(buy ? f.buy : f.sell)} worse than ${off ? "that" : "Orderly’s"} price. ${SLIP_HITS} of ${SLIP_OF} fills ${pct(SLIP_HIGH_BPS)} or more worse pause the agent.`;
}

// ── Reading it ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** The key the agent would sign with, opened: { secret, accountId, v, expiresAt }. null = none stored, { unread } = it couldn't be read. */
export async function storedCreds(env, address, record) {
  try {
    const raw = record ?? JSON.parse((await env.NEXUS_AGENT.get(`agent:key:${address}`)) || "null");
    if (!raw || (isKeyPointer(raw) && !(await readKeyRecord(env.NEXUS_AGENT, address)))) return null;
    const k = await resolveKeyRecord(raw, { address, kv: env.NEXUS_AGENT, decrypt: (s) => (String(s).startsWith("v1:") ? aesGcmDecrypt(s, env.AGENT_ENC_KEY) : s) });
    return { secret: k.tradingKey, accountId: k.accountId, v: k.v, expiresAt: k.expiresAt };
  } catch { return { unread: true }; }
}

async function readAll(creds, symbols, need, { connect, readMs = READ_MS } = {}) {
  const get = (url, opts = {}) => orderlyGet(url, { tries: 2, ...opts, fetchImpl: (u, i) => fetch(u, { ...i, signal: AbortSignal.timeout(readMs) }) });
  const quiet = (what) => (e) => { console.error(`[live-check] ${what} unread: ${whyFailed(e)}`); return null; };
  const open = creds && !creds.unread ? { ...creds, secret: String(creds.secret).replace(/^ed25519:/, "") } : null;
  const orderlyKey = open ? await orderlyKeyOf(open.secret).catch(() => null) : null;
  // Signed again for each try: Orderly refuses an old timestamp. An answer it gave, a refusal too, is an answer.
  const signed = async (path, tries = 2) => {
    for (let i = 1; ; i++) {
      try { return await get(`${ORDERLY}${path}`, { tries: 1, httpErrors: "return", headers: await orderlyHeaders({ seed: bs58.decode(open.secret), orderlyKey, accountId: open.accountId, method: "GET", path }) }); }
      catch (e) { if (i >= tries) throw e; }
    }
  };
  const read = (d) => compactBook(d, Math.max(KEEP_USD, need * 2)), tickers = symbols.map((s) => /^PERP_(.+)_USDC$/.exec(s)?.[1]).filter(Boolean);
  const [key, positions, info, futures, quotes] = await Promise.all([
    orderlyKey ? get(`${ORDERLY}/v1/get_orderly_key?account_id=${open.accountId}&orderly_key=${encodeURIComponent(orderlyKey)}`, { httpErrors: "return" }).catch(quiet("key")) : null,
    orderlyKey ? signed("/v1/positions").catch(quiet("balance")) : null,
    get(`${ORDERLY}/v1/public/info`).catch(quiet("market list")), get(`${ORDERLY}/v1/public/futures`).catch(quiet("prices")),
    readQuotes(tickers, { read, timeoutMs: readMs, ...(connect ? { connect } : {}) }),
  ]);
  const books = Object.fromEntries(symbols.map((s) => [s, quotes[/^PERP_(.+)_USDC$/.exec(s)?.[1]] ?? null]));
  const missing = orderlyKey ? symbols.filter((s) => !books[s] && !absentFromList(info, s)).slice(0, BOOK_RETRIES) : [];
  await mapLimit(missing, BOOK_RETRIES, async (s) => { books[s] = await signed(`/v1/orderbook/${encodeURIComponent(s)}?max_level=100`, 1).then((r) => bookOf(r, need)).catch(quiet(`${s} book`)); }, { gapMs: 120 });
  return { creds: open && !orderlyKey ? { unread: true } : creds, key, positions, info, futures, books };
}

/**
 * The whole check. `creds` = storedCreds' answer for the key this agent would trade with. `arming` = liveArming.mjs's context (a kill, the
 * live pause, a TWAP): given by the read-only route; a route that goes live has asked it already.
 * @returns {Promise<{ ready: boolean, items: { id: string, status: "pass"|"warn"|"block", line: string, symbols?: string[], n?: object }[] }>}
 */
export async function runLiveCheck({ config, creds, holding = false, arming = null, lifted = false }, deps = {}) {
  const symbols = symbolsOf(config), now = deps.now ?? Date.now(), items = [];
  if (arming) {
    const live = { ...config, mode: "AUTONOMOUS" }, why = liveArmingRefusal(live, arming)?.line ?? (!lifted && paperAndDryOnly(live) ? "This setup runs on Paper and Dry run only. Live isn’t enabled for it yet." : null);
    items.push(item("settings", why ? "block" : "pass", why ?? "These settings can run live."));
  }
  const x = await readAll(creds, symbols, (num(config.capitalPerTrade) * num(config.leverage)) || 0, deps);
  items.push(keyItem({ creds: x.creds, reply: x.key, holdHours: config.maxHoldHours, now }), fundsItem({ creds: x.creds, reply: x.positions, config, holding }),
    ...marketItems(symbols.map((symbol) => coinCheck({ symbol, config, info: x.info, futures: x.futures, book: x.books[symbol] }))));
  return { ready: !items.some((i) => i.status === "block"), items };
}

/** Does this agent hold a live trade right now? Unread = no: the stricter answer. */
export async function holdsLive(kv, address) {
  try { const p = JSON.parse((await kv.get(`agent:state:${address}`)) || "null")?.current_position; return !!p && !p.paper; } catch { return false; }
}

/** Why this agent can't go live right now: { status, body }, or null = it can. Nothing is written either way. */
export async function liveCheckRefusal(kv, address, { config, creds }, deps) {
  const r = await runLiveCheck({ config, creds, holding: await holdsLive(kv, address) }, deps);
  if (r.ready) return null;
  const lines = r.items.filter((i) => i.status === "block").map((i) => i.line), more = lines.length - 2;
  return { status: 409, body: { error: "live_check_failed", hint: `Nothing was changed. ${lines.slice(0, 2).join(" ")}${more > 0 ? ` And ${more} more.` : ""}`, items: r.items } };
}

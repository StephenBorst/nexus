// ── Fork a strategy: what the sheet on /proof builds, says and links (borst 2026-12-26) ─────────────────────────────
// A fork starts as the original's own paper config (strategyShelf.mjs) and changes only what the user picks: its coins, its
// size, its exits (forkExit.mjs). Nothing picked = the original itself, not a fork. The original's rule, coins, exits and
// record are never touched: a fork runs in the user's own agent, on paper, and its trades carry the fork's name.
import { shelfConfig } from "./strategyShelf.mjs";
import { contractOfRead } from "./readExit.mjs";
import { coinsOfRead } from "./readCoins.mjs";
import { registrationFor } from "./readPipeline.mjs";
import { HOLDOUT_COINS } from "./recordedUniverse.mjs";
import { cleanForkExit, exitOfContract, forkExitProblem, isFork, exitWords } from "./forkExit.mjs";
import { BASIS_COINS, BASIS_EXIT_WORDS, BASIS_STRATEGIES, basisDayLimit, basisIdOf, isBasisId } from "./basisAgent.mjs";
import { DRY_RUN, isDryRunMode } from "./dryRun.mjs";
import { shortName } from "./strategyNames.mjs";

export { exitWords };

/** What a copy can be set up as (borst 2026-12-29). Assisted and Live only load the Agent tab: nothing starts without Activate there,
 *  and the server still decides what may go live (liveArming.mjs, forkExit.mjs). */
export const RUN_AS = Object.freeze([{ id: "PAPER", label: "Paper" }, { id: DRY_RUN, label: "Dry run" }, { id: "ASSISTED", label: "Assisted" }, { id: "AUTONOMOUS", label: "Live" }]);
const runAs = (mode) => (isDryRunMode(mode) ? DRY_RUN : RUN_AS.some((m) => m.id === mode) ? mode : "PAPER");
const LINK_AS = { [DRY_RUN]: DRY_RUN, ASSISTED: "assisted", AUTONOMOUS: "live" };
/** Strategies whose exits aren't a pick, only coins, size and the mode: Basis fade (not a registered strategy, basisAgent.mjs), and a
 *  strategy that closes when its own trend turns (rContract.mjs R_CONTRACT_TREND): that exit can't be written as a fork's numbers. */
export const fixedExits = (id) => isBasisId(id) || contractOfRead(id).turn === true;
export const strategyName = (id) => (isBasisId(id) ? BASIS_STRATEGIES[id].name : shortName(id));
/** The strategy's own config, on paper; null for one nobody can run. */
const baseConfig = (id) => (isBasisId(id) ? { ...BASIS_STRATEGIES[id].config } : shelfConfig({ kind: "read", id }));
/** Its exits in words, whichever kind it has. */
export const exitLine = (read, p) => (isBasisId(read) ? BASIS_EXIT_WORDS : fixedExits(read) ? trendExitWords(contractOfRead(read)) : exitWords(p.exit, p.hold));
const trendExitWords = (c) => `Stop at ${c.atrMult}× the 4h ATR (that is 1R). No target: it closes when the daily trend turns, or after ${c.maxHoldH}h and opens again if the trend still holds.`;

/** Coins a strategy's stored coin list still names that Orderly no longer lists: never offered in a fork. */
export const DELISTED = Object.freeze(["WLD"]);
export const FORK_SIZE_LIMITS = Object.freeze({ margin: Object.freeze([10, 1000]), leverage: Object.freeze([1, 10]), minNotional: 50 });
export const EXIT_STYLES = Object.freeze([
  { id: "original", label: "Original" }, { id: "scale", label: "Scale out" }, { id: "trail", label: "Trail" }, { id: "custom", label: "Custom" },
]);

const bare = (s) => String(s || "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");
const perp = (c) => `PERP_${c}_USDC`;
const n2 = (v) => Math.round(v * 100) / 100;
const plain = (v) => String(n2(Number(v)));
const sameSet = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
const list = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : xs[0] ?? "");
const inside = ([lo, hi], v) => Number.isFinite(v) && v >= lo && v <= hi;

/** The coins a fork of this strategy can pick: its own list, and the eight more it is already recorded on (none for a strategy
 *  with a coin list of its own). null for a strategy nobody can run. */
export function forkCoins(read) {
  if (isBasisId(read)) return { own: [...BASIS_COINS.own], more: [...BASIS_COINS.more] };
  const base = shelfConfig({ kind: "read", id: read });
  if (!base) return null;
  const own = base.symbols.map(bare).filter((c) => !DELISTED.includes(c));
  const more = coinsOfRead(read) || registrationFor(read)?.holdout === false ? [] : HOLDOUT_COINS.filter((c) => !own.includes(c));
  return { own, more };
}

/** The original's exit, written the way a fork's is. */
const originalExit = (read) => {
  return exitOfContract(contractOfRead(read));
};
export const originalHold = (read) => contractOfRead(read).maxHoldH;

/** The exits a style chip fills in, scaled to the strategy's own target: at a 1.5R target, half off at 1R and the rest to 2R,
 *  or half off at 1.5R and the rest trailing 1R behind. */
export function styleExit(read, style) {
  const c = contractOfRead(read), t = c.halfAtR || c.rMultiple; // a contract that already scales out is scaled from its first target
  if (style === "scale") return { stopAtr: c.atrMult, targetR: n2(t * 4 / 3), halfAtR: n2(t * 2 / 3), beAtR: n2(t * 2 / 3), trailR: 0 };
  if (style === "trail") return { stopAtr: c.atrMult, targetR: n2(t * 10 / 3), halfAtR: n2(t), beAtR: 0, trailR: n2(t * 2 / 3) };
  return originalExit(read);
}
const sameExit = (a, b) => JSON.stringify(cleanForkExit(a)) === JSON.stringify(cleanForkExit(b));
/** Which chip these exits are. */
export const styleOf = (read, exit, hold) =>
  (Number(hold) !== originalHold(read) ? "custom" : ["original", "scale", "trail"].find((s) => sameExit(exit, styleExit(read, s))) ?? "custom");

/** What the sheet opens on: the original, exactly. null for a strategy nobody can run. */
export function defaultPicks(read) {
  const base = baseConfig(read);
  if (base && fixedExits(read)) return { coins: forkCoins(read).own, margin: base.capitalPerTrade, leverage: base.leverage, exit: null, hold: base.maxHoldHours, mode: "PAPER" };
  return base ? { coins: forkCoins(read).own, margin: base.capitalPerTrade, leverage: base.leverage, exit: originalExit(read), hold: originalHold(read), mode: "PAPER" } : null;
}

/** Why these picks can't run, in plain words, or null. */
export function picksProblem(read, p) {
  const can = forkCoins(read), L = FORK_SIZE_LIMITS;
  if (!can || !p) return "This strategy can’t be run on paper.";
  if (!p.coins?.length) return "Pick at least one coin.";
  if (p.coins.some((c) => !can.own.includes(c) && !can.more.includes(c))) return "One of these coins isn’t recorded for this strategy.";
  if (!inside(L.margin, p.margin)) return `Margin has to be $${L.margin[0]} to $${L.margin[1]} a trade.`;
  if (!inside(L.leverage, p.leverage) || !Number.isInteger(p.leverage)) return `Leverage has to be a whole number, ${L.leverage[0]} to ${L.leverage[1]}.`;
  if (p.margin * p.leverage < L.minNotional) return `A trade has to be worth at least $${L.minNotional}.`;
  if (p.mode != null && !RUN_AS.some((m) => m.id === p.mode)) return "A copy runs on Paper, Dry run, Assisted or Live.";
  if (fixedExits(read)) return null; // its exits aren't a pick: forkAgentConfig always writes its own
  return forkExitProblem(p.exit, p.hold);
}

/** The agent config for these picks: { config, changed }, `mode` as picked. Unchanged picks give the original's exact config, with no fork on it.
 *  null when they can't run. The server stamps the fork's start (forkExit.mjs settleFork). */
export function forkAgentConfig(read, p) {
  if (picksProblem(read, p)) return null;
  const own = baseConfig(read), base = runAs(p.mode) === "PAPER" ? own : { ...own, mode: p.mode }, d = defaultPicks(read);
  const coins = !sameSet(p.coins, d.coins), size = p.margin !== d.margin || p.leverage !== d.leverage;
  if (isBasisId(read)) {
    return { config: { ...base, symbols: p.coins.map(perp), capitalPerTrade: p.margin, leverage: p.leverage, maxDailyLossUsdc: basisDayLimit(p.margin, p.leverage) }, changed: coins || size };
  }
  const exits = !fixedExits(read) && (!sameExit(p.exit, d.exit) || p.hold !== d.hold);
  if (!coins && !size && !exits) return { config: base, changed: false };
  const { exitContract, ...rest } = base;
  const config = { ...rest, ...(exits ? {} : { exitContract }), capitalPerTrade: p.margin, leverage: p.leverage, volTargetPct: 0, fork: { of: read, at: 0 } }; // the size picked is the size traded
  if (coins) config.symbols = p.coins.map(perp);
  if (exits) { config.forkExit = cleanForkExit(p.exit); config.maxHoldHours = p.hold; }
  return { config, changed: true };
}

/** What a stored fork changed from the original, one short line each. [] = not a fork. */
export function forkChanges(config) {
  if (!isFork(config)) return [];
  const read = config.fork.of, base = shelfConfig({ kind: "read", id: read }), can = forkCoins(read);
  if (!base || !can) return [];
  const out = [], mine = [...new Set((config.symbols || []).map(bare))];
  if (!sameSet(mine.filter((c) => !DELISTED.includes(c)), can.own)) out.push(`Coins: ${list(mine)} (the original trades ${can.own.length})`);
  if (config.capitalPerTrade !== base.capitalPerTrade || config.leverage !== base.leverage) {
    out.push(`Size: $${plain(config.capitalPerTrade * config.leverage)} a trade (the original $${plain(base.capitalPerTrade * base.leverage)})`);
  }
  if (config.forkExit) out.push(`Exits: ${exitWords(config.forkExit, config.maxHoldHours)}`);
  if (Number(config.maxConsecutiveLosses) > 0) out.push(`Pauses after ${plain(config.maxConsecutiveLosses)} losses in a row (your circuit breaker)`);
  return out;
}

// ── The picks as ONE link: /lab?tab=agent&fork=<strategy>&coins=…&m=…&lev=…&x=… ──────────────────────────────────────
// So they survive connecting a wallet, a reload and the back button. A link only ever LOADS: starting by itself needs the tap
// that made it, on this device (forkAgent.ts).
const AXIS_RE = /^[a-z0-9_]{2,60}$/;
const EXIT_KEYS = ["stopAtr", "targetR", "halfAtR", "beAtR", "trailR"];

export function forkHref(read, p) {
  if (!AXIS_RE.test(String(read || "")) || picksProblem(read, p)) return null;
  const e = fixedExits(read) ? null : cleanForkExit(p.exit);
  const q = { tab: "agent", fork: read, coins: p.coins.join("."), m: plain(p.margin), lev: plain(p.leverage), ...(e ? { x: [...EXIT_KEYS.map((k) => e[k]), p.hold].join("_") } : {}), ...(LINK_AS[p.mode] ? { as: LINK_AS[p.mode] } : {}) };
  return `/lab?${new URLSearchParams(q).toString()}`;
}

/** The strategy and picks a link carries, or null when it has none or they can't run. */
export function parseForkLink(search) {
  const q = search instanceof URLSearchParams ? search : new URLSearchParams(String(search || ""));
  const read = q.get("fork") || "", d = AXIS_RE.test(read) ? defaultPicks(read) : null;
  if (!d) return null;
  const x = (q.get("x") || "").split("_").map(Number), own = q.has("x") && !fixedExits(read);
  const picks = {
    coins: q.has("coins") ? [...new Set(q.get("coins").split(".").map(bare).filter(Boolean))] : d.coins,
    margin: q.has("m") ? Number(q.get("m")) : d.margin,
    leverage: q.has("lev") ? Number(q.get("lev")) : d.leverage,
    exit: own ? Object.fromEntries(EXIT_KEYS.map((k, i) => [k, x[i]])) : d.exit,
    hold: own ? x[EXIT_KEYS.length] : d.hold,
    mode: isDryRunMode(q.get("as")) ? DRY_RUN : q.get("as") === "assisted" ? "ASSISTED" : q.get("as") === "live" ? "AUTONOMOUS" : "PAPER", // a link only loads a live mode, never starts it
  };
  return picksProblem(read, picks) ? null : { read, picks };
}

/** The picks behind a fork (or the plain original) an agent already runs, so the sheet can open on them. null = not one. */
export function picksOf(config) {
  const read = config?.signalMode === "REGISTERED_READ" ? config.read : basisIdOf(config), d = read ? defaultPicks(read) : null;
  if (!d) return null;
  const coins = [...new Set((config.symbols || []).map(bare))].filter((c) => !DELISTED.includes(c));
  return { coins, margin: Number(config.capitalPerTrade), leverage: Number(config.leverage), exit: config.forkExit ? cleanForkExit(config.forkExit) : d.exit, hold: Number(config.maxHoldHours), mode: runAs(config.mode) };
}

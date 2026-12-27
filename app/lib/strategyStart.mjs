// ── Start a strategy by its name (borst 2026-12-27) ──────────────────────────────────────────────────────────────────────────
// A chat or an API says "Quiet reclaim, dry run, $50 at 3x, on ETH" and gets the agent the fork sheet on /proof would have made: the
// same picks, rules and config (forkConfig.mjs), laid over the agent's saved settings the same way. Only the strategy, the mode, the
// margin, the leverage and the coins can be said; a field it doesn't know is refused, never dropped in silence.
// Paper or Dry run, nothing else. Asking for live is refused, never turned into something near it.
// Pure; the route is lab-api's routes-start.mjs. Tests: strategyStart.test.mjs, nexus-lab-api/liveStart.test.mjs.
import { STRATEGIES, strategiesIn } from "./agentSentence.mjs";
import { DELISTED, defaultPicks, exitLine, forkAgentConfig, forkCoins, picksProblem, strategyName } from "./forkConfig.mjs";
import { DRY_RUN, PAPER_AND_DRY_NOTE, isDryRunMode, modeLabel } from "./dryRun.mjs";

export const START_FIELDS = Object.freeze(["strategy", "mode", "margin", "leverage", "coins"]);
const NAME_MAX = 80;

const no = (status, error, hint, more = {}) => ({ ok: false, status, body: { error, hint, ...more } });
const options = (ids) => ids.map((id) => ({ strategy: id, name: strategyName(id) }));
const RUNNING = STRATEGIES.filter((s) => !s.stopped).map((s) => s.id);
const STOPPED = new Set(STRATEGIES.filter((s) => s.stopped).map((s) => s.id));
const words = (s) => String(s).toLowerCase().replace(/[^a-z0-9.+]+/g, " ").trim();
const list = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : xs[0] ?? "");
const bare = (c) => String(c).trim().toUpperCase().replace(/^\$/, "").replace(/^PERP_/, "").replace(/_USDC$/, "");

/** A name or a slug → { ok: true, id }, or why not. The whole name has to be one strategy's: a word several share is asked back. */
export function strategyByName(name) {
  const said = typeof name === "string" ? name.trim() : "";
  if (!said || said.length > NAME_MAX) return no(400, "strategy_required", "Say which strategy to start, by its name on /proof.", { options: options(RUNNING) });
  const { ids, maybe, word, rest } = strategiesIn(said), all = ids.length ? ids : maybe;
  // Only the strategy's own name may be there: "Quiet reclaim on SOL, live" isn't a name, and the rest of it would be lost.
  const whole = ids.length === 1 ? STRATEGIES.find((s) => s.id === ids[0]) : null;
  if (whole && (words(said) === words(whole.name) || words(said) === words(whole.id) || rest === "")) {
    return STOPPED.has(whole.id) ? no(409, "strategy_stopped", `${whole.name} is stopped, so it can’t be started.`, { options: options(RUNNING) }) : { ok: true, id: whole.id };
  }
  const fits = all.filter((id) => !STOPPED.has(id));
  if (fits.length) return no(400, "which_strategy", fits.length > 1 ? `More than one strategy fits${word ? ` “${word}”` : ""}. Say which one.` : `Send only the strategy’s name. Did you mean ${strategyName(fits[0])}?`, { options: options(fits) });
  return no(404, "unknown_strategy", "No strategy on /proof has that name.", { options: options(RUNNING) });
}

/** "paper" / "dry run" in any spelling → the stored mode. null = something else. */
const modeOf = (m) => (m === undefined || m === null || m === "" || /^\s*paper\s*$/i.test(String(m)) ? "PAPER" : isDryRunMode(m) ? DRY_RUN : null);
/** A number, or text that is only a number. Anything else is NaN, which the sheet's own rules refuse. */
const numberOf = (v, own) => (v === undefined || v === null ? own : typeof v === "number" ? v : typeof v === "string" && /^\s*\d+(\.\d+)?\s*$/.test(v) ? Number(v) : NaN);
function coinsOf(v, own) {
  if (v === undefined || v === null) return own;
  const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[\s,]+/) : [null];
  return raw.every((c) => typeof c === "string") ? [...new Set(raw.map(bare).filter(Boolean))] : null;
}

/**
 * What to start: { ok: true, id, picks, config, changed, about } with the fork sheet's config, or { ok: false, status, body }.
 * `about` = the settings in words, for the reply. `body` = START_FIELDS only: the route has taken the owner's proof out.
 */
export function planStart(body) {
  const extra = Object.keys(body || {}).filter((k) => !START_FIELDS.includes(k));
  if (extra.length) return no(400, "unknown_field", `Nothing was started. This takes ${list([...START_FIELDS])}, not ${list(extra.slice(0, 3).map((k) => `“${k.replace(/[^\w -]/g, "").slice(0, 30)}”`))}.`);
  const mode = modeOf(body?.mode);
  if (!mode) return no(409, "paper_and_dry_only", `Nothing was started. Mode can be “paper” or “dry run”. ${PAPER_AND_DRY_NOTE}`);
  const s = strategyByName(body?.strategy);
  if (!s.ok) return s;
  const d = defaultPicks(s.id), can = d && forkCoins(s.id), coins = d && coinsOf(body.coins, d.coins);
  if (!d) return no(409, "strategy_stopped", `${strategyName(s.id)} can’t be started right now.`);
  if (!coins) return no(400, "bad_coins", "Coins are names like BTC or ETH.");
  const name = strategyName(s.id), wrong = coins.filter((c) => !can.own.includes(c) && !can.more.includes(c));
  if (wrong.length) {
    const gone = wrong.filter((c) => DELISTED.includes(c)), shown = list(wrong.slice(0, 5).map((c) => c.replace(/[^A-Z0-9]/g, "").slice(0, 12)));
    return no(400, "coin_not_offered", `${name} can’t trade ${shown}${gone.length === wrong.length ? " (delisted from Orderly)" : ""}. Nothing was started.`, { coins: [...can.own, ...can.more] });
  }
  const picks = { ...d, coins, margin: numberOf(body.margin, d.margin), leverage: numberOf(body.leverage, d.leverage), mode };
  const problem = picksProblem(s.id, picks), built = problem ? null : forkAgentConfig(s.id, picks);
  if (!built) return no(400, "cant_run", `${problem ?? "These settings can’t run."} Nothing was started.`);
  const about = {
    strategy: s.id, name, runsAs: modeLabel(mode), coins, margin: picks.margin, leverage: picks.leverage, positionUsd: Math.round(picks.margin * picks.leverage * 100) / 100,
    exits: exitLine(s.id, picks), fork: !!built.config.fork, changed: built.changed,
  };
  return { ok: true, id: s.id, picks, config: built.config, changed: built.changed, about };
}

/** Every filter a whole strategy replaces: agentPrefill.ts's EXPERIMENTAL_FILTERS_OFF (pinned equal by strategyStart.test.mjs). */
export const FILTERS_OFF = Object.freeze({
  invertSignal: false, respectRegime: false, respectSmartMoney: false, volScaledStops: false,
  tradeSessions: undefined, minVolAtrPct: undefined, maxVolAtrPct: undefined, breakevenTriggerPct: undefined,
  basisConfirm: undefined, basisAnchor: undefined, exitContract: undefined, riskPerTradeUsd: undefined, fork: undefined, forkExit: undefined,
});
/** The strategy laid over what the agent had saved, as the Agent tab does it (AgentView.tsx `onto`, pinned): its own settings win, and a
 *  daily stop in R with no fixed risk, or copying others beside a fork, doesn't come along. */
export function onto(saved, config) {
  const merged = { ...(saved || {}), ...FILTERS_OFF, ...config }, next = !merged.riskPerTradeUsd ? { ...merged, maxDailyLossR: undefined } : merged;
  return config.fork ? { ...next, maxDailyLossR: undefined, ...(next.autocopy?.enabled ? { autocopy: { ...next.autocopy, enabled: false } } : {}) } : next;
}

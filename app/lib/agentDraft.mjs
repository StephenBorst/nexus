// ── Ask Nexus builds an agent: from a sentence to the fork sheet, filled in (borst 2026-12-27) ───────────────────────────
// Two readers, one builder. The sentence is read by code (agentSentence.mjs); with a key or PRO an AI may read it too, through the
// `draft_agent` tool. Neither is trusted: this file builds the picks, the fork sheet's own rules (forkConfig.mjs) and the server's
// own refusals judge them, and the person still has to tap in the sheet. What it guarantees, whoever read the sentence:
//   - only a strategy, a coin, a size and an exit the sheet itself offers; Paper or Dry run, never a live mode;
//   - a number the person never said is never used (an AI's guess falls back to the strategy's own setting);
//   - everything asked for that isn't in the draft is listed, with why. That list comes from the person's words.
// Pure: no request, no storage. Tests: agentDraft.test.mjs.
import { DELISTED, FORK_SIZE_LIMITS, defaultPicks, exitLine, fixedExits, forkAgentConfig, forkCoins, originalHold, picksProblem, strategyName, styleExit } from "./forkConfig.mjs";
import { FORK_EXIT_LIMITS, forkExitProblem, forkExitRefusal } from "./forkExit.mjs";
import { gradedExitRefusal } from "./gradedExit.mjs";
import { riskSizingRefusal } from "./riskSizing.mjs";
import { capsRefusal, paperOnlyRefusal } from "./liveArming.mjs";
import { DRY_RUN, PAPER_AND_DRY_NOTE } from "./dryRun.mjs";
import { KNOWN_COINS, STRATEGIES, numbersIn, outLine, readSentence } from "./agentSentence.mjs";

export { asksForAgent } from "./agentSentence.mjs";

const IDS = STRATEGIES.map((s) => s.id);
const STOPPED = new Set(STRATEGIES.filter((s) => s.stopped).map((s) => s.id));
/** Our starting point when nobody named a strategy: Quiet reclaim on its three coins, the same rule on more coins otherwise. */
const STARTER = "quiet_reclaim", STARTER_WIDE = "level_reclaim_tight";
const STOPPED_LINE = "is stopped: it needs all 11 of its coins, and Orderly delisted WLD on Dec 23, 2026.";

const list = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : xs[0] ?? "");
const usd = (n) => `$${(Math.round(n * 100) / 100).toLocaleString("en-US")}`;
const n2 = (v) => Math.round(v * 100) / 100;
/** Someone's words, printed back: plain characters, short. */
const quote = (s) => { const t = String(s).replace(/[^\p{L}\p{N} .,%$×'’/+-]/gu, " ").replace(/\s+/g, " ").trim(); return t.length > 60 ? `${t.slice(0, 59).trim()}…` : t; };

/** What the AI may hand over: a small typed form, and nothing else is read from it. Coins are free text on purpose: a list of allowed
 *  coins would make it drop WLD without a word, and the point is to say so. */
export const DRAFT_SCHEMA = {
  type: "object",
  properties: {
    strategy: { type: "string", enum: IDS, description: `Leave out if the user named none. ${STRATEGIES.map((s) => `${s.id} = ${s.name}`).join("; ")}.` },
    coins: { type: "array", items: { type: "string" }, description: "Tickers exactly as the user named them, including ones you think can't be traded." },
    mode: { type: "string", enum: ["paper", "dry_run", "assisted", "live"], description: "Only if the user said it." },
    margin_usd: { type: "number", description: "Margin per trade in dollars. Only a number the user said." },
    leverage: { type: "number", description: "Only a number the user said." },
    exit_style: { type: "string", enum: ["original", "scale_out", "trail"] },
    exits: {
      type: "object",
      description: "Exit numbers the user said, in R (1R = the stop distance). Leave out the rest.",
      properties: { stop_atr: { type: "number" }, target_r: { type: "number" }, half_at_r: { type: "number" }, breakeven_at_r: { type: "number" }, trail_r: { type: "number" }, max_hold_h: { type: "number" } },
    },
    also_asked: { type: "array", items: { type: "string" }, description: "Anything else the user asked for that has no field here, a few words each." },
  },
};
const EXIT_ARGS = { stopAtr: "stop_atr", targetR: "target_r", halfAtR: "half_at_r", beAtR: "breakeven_at_r", trailR: "trail_r" };

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const text = (v) => (typeof v === "string" ? v : "");
const own = (o, k) => (o && typeof o === "object" && Object.hasOwn(o, k) ? o[k] : undefined);

/** Where the exits start from, and the numbers asked for on top. A target nobody gave moves out of the way of a half or a trail,
 *  in the same proportion the sheet's own styles use. */
function exitsFrom(read, style, asked, hold) {
  const base = styleExit(read, style), first = styleExit(read, "original");
  const e = { ...base }, given = (k) => asked[k] != null;
  for (const k of Object.keys(EXIT_ARGS)) if (given(k)) e[k] = n2(asked[k]);
  if (style === "scale" && given("halfAtR") && !given("beAtR") && base.beAtR > 0) e.beAtR = e.halfAtR;
  if (!given("targetR")) {
    const far = Math.max(0, e.halfAtR, e.beAtR, e.trailR);
    if (far > 0 && (given("halfAtR") || given("beAtR") || given("trailR"))) {
      const reach = style === "trail" || e.trailR > 0 ? 10 / 3 : style === "scale" ? 2 : 1;
      e.targetR = n2(Math.min(FORK_EXIT_LIMITS.targetR[1], Math.max(base.targetR, first.targetR, far * reach)));
    }
  }
  const held = hold ?? originalHold(read);
  const problem = forkExitProblem(e, held);
  return problem ? { exit: first, hold: originalHold(read), problem } : { exit: e, hold: held, problem: null };
}

/** The server's own answer for this config, asked before anyone taps (lab-api asks again, then exec). null = it would be stored. */
export function draftRefusal(config) {
  return gradedExitRefusal(config, true) ?? riskSizingRefusal(config, true) ?? forkExitRefusal(config, true) ?? paperOnlyRefusal(config) ?? capsRefusal(config);
}

/**
 * A draft from a sentence, an AI's reading of it, or both.
 * @param {{ said?: string, earlier?: string[], args?: object|null, pick?: string|null }} p
 *   said = the person's last message · earlier = their messages before it · args = what the AI handed over · pick = a strategy they
 *   tapped when more than one fitted.
 * Ready:   { ok: true, read, name, picks, summary, rows, assumed, leftOut, notes, ask }
 * Not yet: { ok: false, line, options: [{ id, name }], leftOut, ask }
 */
export function draftAgent({ said = "", earlier = [], args = null, pick = null } = {}) {
  const s = readSentence(said), a = args && typeof args === "object" && !Array.isArray(args) ? args : null;
  const before = earlier.map(text), all = [...before, text(said)].join(" . ");
  const ask = { said: text(said).slice(0, 600), earlier: before.slice(-6).map((m) => m.slice(0, 600)), args: a };
  const assumed = [], leftOut = s.out.map(outLine), notes = [];
  const drop = (line) => { if (line && !leftOut.includes(line)) leftOut.push(line); };
  // An AI's number counts only if the person said it, in this message or an earlier one.
  const saidNumbers = numbersIn(all);
  const theirs = (v) => (num(v) != null && saidNumbers.some((n) => Math.abs(n - v) < 1e-9) ? v : null);

  // ── Which strategy ──
  const named = s.ids, guess = a && IDS.includes(own(a, "strategy")) ? a.strategy : null;
  const onlyOne = (ids) => ids.map((id) => ({ id, name: strategyName(id) }));
  const stop = (line, ids) => ({ ok: false, line, options: onlyOne(ids.filter((id) => !STOPPED.has(id))), leftOut, ask });
  let read = pick && IDS.includes(pick) ? pick : null;
  if (!read && named.length > 1) return stop("An agent runs one strategy at a time. Which one?", named);
  read ??= named[0] ?? guess;
  if (!read && s.maybe.length) {
    const gone = s.maybe.filter((id) => STOPPED.has(id)), dead = s.coins.filter((c) => DELISTED.includes(c));
    for (const c of dead) drop(`${c}: Orderly delisted it.`);
    return stop(`${gone.length ? `${strategyName(gone[0])} ${STOPPED_LINE} ` : ""}${s.maybe.length - gone.length > 1 ? `More than one strategy fits “${s.word}”. Which one?` : "This one fits and is running:"}`, s.maybe);
  }
  if (read && STOPPED.has(read)) {
    for (const c of s.coins.filter((x) => DELISTED.includes(x))) drop(`${c}: Orderly delisted it.`);
    return stop(`${strategyName(read)} ${STOPPED_LINE} The closest one still running:`, ["bb_rsi_momentum"]);
  }

  // ── Coins ── the sentence's own first; the AI's only when every one was said or it is following on from an earlier message
  const saidCoins = new Set([...before.flatMap((m) => readSentence(m).coins), ...s.coins]);
  const inWords = (c) => saidCoins.has(c) || new RegExp(`\\b${c}\\b`).test(all);
  const aiCoins = Array.isArray(own(a, "coins")) ? a.coins.map((c) => text(c).toUpperCase().replace(/^\$|^PERP_|_USDC$|-USDC?$|-PERP$/g, "")).filter((c) => /^[A-Z0-9]{2,10}$/.test(c) && inWords(c)) : [];
  const asked = [...new Set(aiCoins.length ? [...aiCoins, ...s.coins.filter((c) => DELISTED.includes(c) || !KNOWN_COINS.includes(c))] : s.coins)].filter((c) => !s.except.includes(c));
  if (!read) {
    const live = asked.filter((c) => KNOWN_COINS.includes(c) && !DELISTED.includes(c));
    read = live.length && !live.every((c) => forkCoins(STARTER).own.includes(c)) ? STARTER_WIDE : STARTER;
    assumed.push(`Strategy: ${strategyName(read)}. You didn’t name one, so this is a starting point, not a ranking.`);
  } else if (!pick && !named.length) assumed.push(`Strategy: ${strategyName(read)}, going by your words. Check it is the one you mean.`);
  const can = forkCoins(read), d = defaultPicks(read), name = strategyName(read), offered = [...can.own, ...can.more];
  let coins = asked.filter((c) => offered.includes(c));
  for (const c of asked.filter((x) => !offered.includes(x))) {
    drop(DELISTED.includes(c) ? `${c}: Orderly delisted it.` : KNOWN_COINS.includes(c) ? `${c}: ${name} ${can.more.length ? "isn’t recorded on it" : `trades ${can.own.length === 3 ? list(can.own) : "its own coins"} only`}.` : `${quote(c)}: not a coin our strategies are recorded on.`);
  }
  if (!asked.length) {
    coins = can.own.filter((c) => !s.except.includes(c));
    if (!s.allCoins && !s.except.length) assumed.push(`Coins: ${coins.length > 4 ? `all ${coins.length} it trades` : list(coins)}.`);
  }

  // ── Size ──
  const L = FORK_SIZE_LIMITS;
  let leverage = s.leverage ?? theirs(own(a, "leverage")), margin = s.margin ?? theirs(own(a, "margin_usd"));
  const sized = leverage != null || margin != null || s.value != null;
  if (leverage == null) leverage = s.careful ? 1 : d.leverage;
  else {
    const to = Math.max(L.leverage[0], Math.min(L.leverage[1], Math.floor(leverage)));
    if (to !== leverage) { drop(`${n2(leverage)}× leverage: a copy takes whole numbers from ${L.leverage[0]} to ${L.leverage[1]}, so it is set to ${to}×.`); leverage = to; }
  }
  if (margin == null) margin = s.value != null ? n2(s.value / leverage) : d.margin;
  { const to = Math.max(L.margin[0], L.minNotional / leverage, Math.min(L.margin[1], margin));
    if (to !== margin) { if (sized) drop(`${usd(margin)} a trade: a copy takes ${usd(L.margin[0])} to ${usd(L.margin[1])} of margin, and trades of ${usd(L.minNotional)} or more, so it is set to ${usd(to)}.`); margin = n2(to); } }
  if (!sized) assumed.push(`Size: ${usd(margin)} margin at ${leverage}×${s.careful ? ", kept small" : ""}.`);

  // ── Exits ──
  const aiExit = own(a, "exits"), nums = {};
  for (const [k, arg] of Object.entries(EXIT_ARGS)) nums[k] = s.exit[k] ?? theirs(own(aiExit, arg));
  const hold = s.hold ?? theirs(own(aiExit, "max_hold_h"));
  const aiStyle = { original: "original", scale_out: "scale", trail: "trail" }[own(a, "exit_style")] ?? null;
  const style = s.style ?? (nums.trailR != null ? "trail" : nums.halfAtR != null ? "scale" : null) ?? aiStyle ?? (s.careful ? "scale" : "original");
  const wantsExit = style !== "original" || hold != null || s.breakeven || Object.values(nums).some((v) => v != null);
  let exit = d.exit, held = d.hold;
  if (fixedExits(read)) {
    if (wantsExit && !(s.careful && !s.style && !Object.values(nums).some((v) => v != null) && hold == null)) drop(`Other exits: ${name} keeps its own. ${exitLine(read, d)}`);
  } else if (wantsExit) {
    if (s.breakeven && nums.beAtR == null) nums.beAtR = nums.halfAtR ?? (style === "scale" ? null : 1);
    if (style === "trail" && !s.half && nums.halfAtR == null) nums.halfAtR = 0;
    const made = exitsFrom(read, style, nums, hold);
    exit = made.exit; held = made.hold;
    if (made.problem) drop(`Your exits: ${made.problem} The original’s are kept.`);
    else if (nums.targetR == null && exit.targetR !== styleExit(read, style).targetR) assumed.push(`Last target: ${exit.targetR}R, moved out to leave room for your other exits.`);
    if (!made.problem && style === "scale" && nums.halfAtR != null && nums.beAtR == null && !s.breakeven && exit.beAtR > 0) assumed.push("Break-even: the stop moves there when half comes off.");
    if (s.careful && !s.style && !aiStyle && Object.values(nums).every((v) => v == null)) assumed.push("Exits: half off early, then the stop at break-even.");
  }

  // ── Mode ── Paper unless they said otherwise. A live ask is a dry run: the same checks, nothing sent.
  const aiMode = own(a, "mode"), mode = s.mode ?? (["paper", "dry_run", "assisted", "live"].includes(aiMode) ? aiMode : null);
  const wantsLive = mode === "live" || mode === "assisted", runAs = mode === "dry_run" || wantsLive ? DRY_RUN : "PAPER";
  if (wantsLive) notes.push(PAPER_AND_DRY_NOTE);
  if (!mode) assumed.push("Paper. Say “dry run” to run it through every live check instead.");
  if (s.promise) notes.push("No strategy here is safe or sure to make money. On Paper and Dry run nothing of yours is at risk.");

  // ── What nobody has a setting for ── the AI's list when it read the sentence, the leftover words when only code did
  const extra = a ? (Array.isArray(own(a, "also_asked")) ? a.also_asked.map(text).filter((x) => x.trim() && !readSentence(x).out.length) : []) : s.unread;
  for (const x of extra.slice(0, 4)) { const q = quote(x); if (q) drop(`“${q}”: there is no setting for that here.`); }

  const picks = { coins, margin, leverage, exit, hold: held, mode: runAs };
  const problem = coins.length ? picksProblem(read, picks) : null, built = coins.length && !problem ? forkAgentConfig(read, picks) : null;
  const refused = built ? draftRefusal(built.config) : null;
  if (problem || refused) return { ok: false, line: `This can’t run as asked. ${problem ?? refused}`, options: [], leftOut, ask };
  const what = runAs === DRY_RUN ? "Dry run" : "Paper";
  const rows = [
    ["Strategy", name],
    ["Coins", coins.length ? (coins.length > 5 ? `${coins.length} coins: ${coins.join(", ")}` : coins.join(", ")) : "Pick at least one"],
    ["Size", `${usd(margin * leverage)} a trade (${usd(margin)} margin at ${leverage}×)`],
    ["Exits", exitLine(read, picks)],
    ["Runs as", what],
  ];
  return {
    ok: true, read, name, picks, rows, assumed, leftOut, notes, ask,
    summary: `${name} on ${coins.length > 4 ? `${coins.length} coins` : list(coins) || "no coin yet"}, ${usd(margin * leverage)} a trade, ${what}.`,
  };
}

/** The line over the card when code answered by itself. */
export const draftLine = (d) => (!d.ok ? d.line : d.picks.coins.length ? "Here’s your agent. Nothing has started: review it, then launch." : "None of those coins can be traded here. Pick from the ones that can.");

/** What the AI is told. The card under its answer already shows all of it, so it is asked for very little. */
export function draftForCopilot(d) {
  if (!d.ok) return { drafted: false, line: d.line, options: d.options.map((o) => o.name), left_out: d.leftOut, note: "The choices are shown as buttons under your answer. Ask in one short sentence. Nothing was drafted or started." };
  return {
    drafted: true, summary: d.summary, settings: Object.fromEntries(d.rows), assumed: d.assumed, left_out: d.leftOut, notes: d.notes,
    note: "A card with every setting, what was assumed and what was left out is shown under your answer, with a Review button. Reply in one or two short sentences and don't repeat the card. Nothing has started and you can't start it: the user reviews and launches it. Never say a left-out request was applied.",
  };
}

/** A draft read back from this device's saved chat: only one that still has its shape. */
export const isDraft = (d) => !!d && typeof d === "object" && Array.isArray(d.leftOut) && (d.ok === true
  ? IDS.includes(d.read) && Array.isArray(d.rows) && Array.isArray(d.assumed) && Array.isArray(d.notes) && Array.isArray(d.picks?.coins)
  : typeof d.line === "string" && Array.isArray(d.options));

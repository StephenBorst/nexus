// ── A recorded 30-trade paper verdict, as a receipt (borst 2026-12-11, FAIL day #2) ────────────────────────────
// The first verdict on record is a FAIL (funding_basis_split, 2026-12-11). This is the card that says so in public:
// one picture (GET /og/verdict/:read.png, routes-verdictshare.mjs), one link X unfurls (GET /share/verdict/:read →
// the paper run page), one post. Built ONLY from the stored judgment (`pjudge:{read}`, the bytes
// /signals/paper-judge/:read serves), so the card can't say anything the record doesn't.
//
// What it prints: the read's public name, the verdict, the average a trade after fees and funding, how the 30 ended
// (target / stop / time stop), the fill checks, parity, the date it was judged and the rules page's date, and how to
// re-derive it yourself (public/verify/paper-run.mjs re-computes the verdict from the judged prices). What it never
// prints: a dollar figure, a sum of R, "proven", "edge", blame or spin. A PASS card states its random-entry check as
// a number and never says CLEARED (CLEARED also needs the board's stage and no lock: /proof says that, not a card).
// Ink only: no green/red on the card (brand: money only; a verdict is not P&L).
import { paperExitsText } from "./paperRun.mjs";
import { PAPER_MIN_TRADES } from "./readPipeline.mjs";
import { BADGE_BAR } from "./badgeBar.mjs";

const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const signed = (x, d = 1) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(d)}`;
const day = (iso) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : null;
};
const OUTCOME = Object.freeze({ TP: "target", SL: "stop", TIMEOUT: "time" });

/** How the judged trades ended, as paperRun's `exits` shape. */
export function judgedExits(trades) {
  const ex = { target: 0, stop: 0, time: 0, other: 0 };
  for (const t of Array.isArray(trades) ? trades : []) ex[OUTCOME[t?.reason] || "other"]++;
  return ex;
}

/** "56 on the tape · 4 near · 0 off" (+ unchecked when any). null when the record carries no fill counts. */
export function fillsText(f) {
  if (!f || !num(f.total)) return null;
  const parts = [`${f.onTape ?? 0} on tape`, `${f.near ?? 0} near`, `${f.off ?? 0} off`];
  if (num(f.unchecked)) parts.push(`${f.unchecked} with no bar to check`);
  return parts.join(" · ");
}

/**
 * The card's data from the stored judgment. `j` = the /signals/paper-judge/:read reply (or the stored record);
 * `read` = its id, `name` = its public name (the board's label). Unread = `{ state: "unread" }` (an honest card that
 * claims nothing); a read with no recorded verdict = `{ state: "none" }`.
 */
export function verdictCard(j, { read, name }) {
  const title = name || read;
  if (j == null) return { state: "unread", read, name: title };
  if (!j.recorded || !["PASS", "FAIL", "RESET"].includes(j.verdict)) return { state: "none", read, name: title, target: num(j?.target) ?? PAPER_MIN_TRADES };
  const target = num(j.target) ?? PAPER_MIN_TRADES;
  const base = { state: "recorded", read, name: title, verdict: j.verdict, target, judgedOn: day(j.judgedAt), rulesOn: day(j.signedAt), judgedAt: j.judgedAt ?? null };
  if (j.verdict === "RESET") return { ...base, cols: [], lines: ["The paper record was reset after the rules were signed.", "This run can’t be judged. A new run needs a new dated page."] };
  const trades = Array.isArray(j.trades) ? j.trades : [];
  const mean = num(j.meanNetBps), move = num(j.meanMoveBps);
  const avg = (k) => (trades.length ? trades.reduce((a, t) => a + (num(t[k]) ?? 0), 0) / trades.length : null);
  const fees = avg("feesBps"), funding = avg("fundingBps");
  const ex = judgedExits(trades);
  const fills = fillsText(j.fills);
  const cols = [
    { label: "AFTER FEES + FUNDING", value: mean != null ? `${signed(mean)} bps` : "—", sub: `a trade, the first ${target}` },
    { label: `HOW THE ${target} ENDED`, value: `${ex.target} · ${ex.stop} · ${ex.time}${ex.other ? ` · ${ex.other}` : ""}`, sub: `target · stop · time stop${ex.other ? " · other" : ""}` },
    { label: "CHECKS", value: j.parity === "CLEAN" ? "Parity clean" : `Parity ${String(j.parity || "unread").toLowerCase()}`, sub: fills ? `fills: ${fills}` : "" },
  ];
  // Each part signed the way it hits the net (fees always cost; funding paid costs, funding received adds), so the
  // line adds up: move − fees − funding = the average. Rounded for print; the verdict is on the unrounded mean.
  const breakdown = mean != null && move != null && fees != null
    ? `Average a trade: move ${signed(move)} · fees ${signed(-fees)} · funding ${signed(-(funding ?? 0))} = ${signed(mean)} bps`
    : null;
  const lines = [];
  if (j.verdict === "FAIL") lines.push("Nothing goes live. The run keeps trading as data.", "The misses stay up.");
  else {
    const rc = j.randomCheck || null, pct = num(rc?.pctBeaten), usable = num(rc?.usable);
    lines.push(pct != null && rc?.verdict !== "UNREAD"
      ? `The same ${target} trades beat ${Math.round(pct)}% of ${BADGE_BAR.runs} random entries on the same coins and side. The badge bar is ${BADGE_BAR.beatPct}%.`
      : `The random-entry check is unread (${usable ?? 0} of ${BADGE_BAR.runs} replays usable).`);
    lines.push("Nothing goes live on a card. /proof says whether it cleared.");
  }
  return { ...base, meanNetBps: mean, cols, breakdown, exits: ex, lines };
}

/** X counts every link as 23 characters; a post is at most 280. */
export const X_LIMIT = 280;
export const X_LINK_CHARS = 23;
const xLen = (text) => [...text].length + 1 + X_LINK_CHARS;

/** The X post (the card link rides beside it). null when there is nothing recorded to say. Always fits X with the link:
 *  optional lines drop first (the misses line, then the checks), the verdict, the average and the verify line never. */
export function verdictShareText(card) {
  if (card?.state !== "recorded") return null;
  const head = [`Paper verdict: ${card.verdict}.`, `${card.name} · ${card.target} paper trades${card.judgedOn ? `, judged ${card.judgedOn}` : ""}.`];
  const verify = `Re-derive it: node paper-run.mjs ${card.read}`;
  if (card.verdict === "RESET") return [...head, "", card.lines[1], verify].join("\n");
  const [avg, , checks] = card.cols;
  const ex = card.exits ? paperExitsText(card.exits) : "";
  const facts = `${avg.value} a trade after fees and funding.${ex ? ` ${ex}.` : ""}`;
  const tries = card.verdict === "FAIL"
    ? [[facts, `${checks.value}.`, "", "Nothing goes live. The misses stay up."], [facts, `${checks.value}.`, "", "Nothing goes live."], [facts, "", "Nothing goes live."]]
    : [[facts, `${checks.value}.`, "", card.lines[0]], [facts, "", card.lines[0]], [facts]];
  for (const body of tries) {
    const text = [...head, "", ...body, verify].join("\n");
    if (xLen(text) <= X_LIMIT) return text;
  }
  return [...head, "", facts, verify].join("\n");
}

/** A version for the image URL: changes when anything on the card changes (X caches by URL). */
export function verdictCardVersion(card) {
  const s = JSON.stringify([card?.state, card?.verdict, card?.judgedAt, card?.cols, card?.lines, card?.name]);
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

export const VERDICT_CARD_PAGE = "https://og.nexustradinglabs.com/share/verdict/";
/** The link a post carries: X unfurls it into the card, a person lands on the paper run page. A recorded verdict is
 *  never rewritten, so the day it was judged versions the link (the image URL inside carries the full card hash). */
export const verdictShareLink = (read, judgedAt) =>
  `${VERDICT_CARD_PAGE}${encodeURIComponent(read)}${judgedAt ? `?v=${encodeURIComponent(String(judgedAt).replace(/[^0-9]/g, "").slice(0, 14))}` : ""}`;
/** An X post: the text + the card link. */
export const verdictTweetHref = (text, link) => `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(link)}`;
export const VERIFY_SCRIPT_URL = "https://trade.nexustradinglabs.com/verify/paper-run.mjs";

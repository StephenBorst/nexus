// The week's record as a post for X (/proof "Share this week's record"). Built only from GET /calls/pulse:
// people and our engines counted apart (never blended, borst 2026-11-05), any read switched live with its paper COUNT
// (never a paper P&L), and the method line. Counts only: no money number, no "proven", no hype. An unreadable
// pulse = null (no post), never zeros.
import { gradedText, showPeople } from "./callPulse.mjs";
import { liveSignals, paperLine } from "./signalProgress.mjs";
import { readTitle } from "./agentShowcase.mjs";
import { xShareHref } from "./xShare.mjs";

// A live read's public name: its board label's main part when the pulse carries one
// (signalProgress.readName), else its short name (strategyNames.mjs: "level_reclaim"
// → "Level reclaim"). A raw snake_case id never prints on the card or the post.
const signalName = (sg) => sg.name || readTitle(sg.axis);

const validBlock = (b) => !!b && Number.isFinite(b.open) && Number.isFinite(b.gradedWeek);
const day = (ms) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** @returns {string|null} */
export function recordShareText(pulse, now = Date.now()) {
  if (!pulse || pulse.ok === false || !validBlock(pulse)) return null;
  const lines = [`The record · ${day(now)}.`, ""];
  if (showPeople(pulse)) lines.push(`People: ${pulse.open} open · ${gradedText(pulse, now)}.`);
  if (validBlock(pulse.engines)) lines.push(`Our engines: ${pulse.engines.open} open · ${gradedText(pulse.engines, now)}.`);
  const sg = liveSignals(pulse)[0] || null;
  if (sg) {
    lines.push("");
    const paper = sg.paper && Number.isFinite(sg.paper.trades) ? ` ${paperLine(sg)}` : "";
    lines.push(`Live now: ${signalName(sg)}.${paper}`);
  }
  lines.push("", "Every call settled from public price. Losses stay up.");
  return lines.join("\n");
}

export const RECORD_SHARE_URL = "https://trade.nexustradinglabs.com/proof";
/** X post with the text; `url` defaults to /proof, the record page passes recordShareLink (the picture card). */
export const recordShareHref = (text, url = RECORD_SHARE_URL) =>
  xShareHref(text, url);

// ── The record as a picture (GET /og/record.png, routes-recordshare.mjs) ─────────────────────────────
// Same source and words as the post: pulse counts, people and engines apart, a live read's paper COUNT.
// Counts only, so no green/red on the card (brand: green/red = money only). An unreadable pulse = an honest
// "counts unavailable" card, never zeros.
export function recordCard(pulse, now = Date.now()) {
  const ok = !!pulse && pulse.ok !== false && validBlock(pulse);
  const stamp = new Date(now).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  if (!ok) return { ok: false, stamp, cols: [], signal: null };
  const col = (label, b) => ({ label, value: `${b.open} open`, sub: gradedText(b, now) });
  const cols = showPeople(pulse) ? [col("PEOPLE", pulse)] : []; // a quiet people count is left out, never "0 open" beside ours
  if (validBlock(pulse.engines)) cols.push(col("OUR ENGINES", pulse.engines));
  const sg = liveSignals(pulse)[0] || null;
  const signal = sg ? { title: `Live now: ${signalName(sg)}`, sub: paperLine(sg) } : null;
  return { ok: true, stamp, cols, signal };
}

/** A version for the card's URLs: changes when the day or any number on the card changes (X caches by URL). */
export function recordCardVersion(pulse, now = Date.now()) {
  const c = recordCard(pulse, now);
  const s = JSON.stringify([c.stamp, c.cols, c.signal]);
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return `${new Date(now).toISOString().slice(0, 10)}-${h.toString(36)}`;
}

export const RECORD_CARD_PAGE = "https://og.nexustradinglabs.com/share/record";
/** The share link X unfurls into the card; `v` keeps a new week's numbers from showing last week's image. */
export const recordShareLink = (pulse, now = Date.now()) => `${RECORD_CARD_PAGE}?v=${encodeURIComponent(recordCardVersion(pulse, now))}`;

// ── What a perp costs to hold, in one line (borst 2026-12-23): "Funding: you pay about $0.40 a day" ──
// Simple's ticket and position card. The rate is Orderly's current estimate from the 5 s public read, never the SDK's store:
// that one is read once a page load and turns null after a payout, and Number(null) is a free position. The period is the
// market's own (8, 4 or 1 hour). Either one unread = "Funding —": never $0, never a guessed 8 hours. Pure, tested.
import { fundingADay, usd } from "./riskDesk.mjs";

const num = (v) => (v === null || v === undefined || v === "" || typeof v === "boolean" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/** A row still showing a payout this long past is a feed that stopped. */
export const PAYOUT_GRACE_MS = 5 * 60_000;
export const FUNDING_UNREAD = "Funding —";

/**
 * One market's rate and how often it pays; null = not read. `row` = its /v1/public/futures row, `info` = its rules.
 * @returns {{ rate: number, periodH: number }|null}
 */
export function liveFunding(row, info, now) {
  const rate = num(row?.est_funding_rate), periodH = num(info?.funding_period), next = num(row?.next_funding_time);
  if (rate == null || periodH == null || periodH <= 0 || (next > 0 && now - next > PAYOUT_GRACE_MS)) return null;
  return { rate, periodH };
}

/** @param {{ side: string, notional: number|null, funding: { rate: number, periodH: number }|null|undefined }} o */
export function fundingLine({ side, notional, funding }) {
  const size = num(notional);
  if (!funding || !(size > 0)) return FUNDING_UNREAD;
  const day = fundingADay(side, size, funding.rate, funding.periodH);
  if (day === 0) return "Funding: nothing at the current rate";
  const a = Math.abs(day);
  return `Funding: you ${day < 0 ? "pay" : "earn"} ${a < 0.01 ? "under $0.01" : `about ${usd(a)}`} a day`;
}

/** Before a wallet connects: the market's rate a day, with the dollars once there is a size. */
export function fundingPreview({ side, notional, funding }) {
  if (!funding) return FUNDING_UNREAD;
  const day = (funding.rate * 100 * 24) / funding.periodH, a = Math.abs(day), size = num(notional) > 0;
  const rate = a < 0.001 ? "under 0.001%/d" : `${Number(a.toFixed(3))}%/d`;
  if (day === 0) return "Funding: nothing at the current rate";
  return size ? `${fundingLine({ side, notional, funding })} (${rate})` : `Funding: ${day > 0 === (side === "LONG") ? "you pay" : "you earn"} ${rate} right now`;
}

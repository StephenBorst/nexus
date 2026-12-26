// ── Is this price real? Asked before a LIVE position is closed on it (borst 2026-12-26, Tier 1 PR D) ─────────────────────
// exec used to act on one number from one reply: a single bad read, half the real price, closed a healthy position at market.
// Now there are two separate answers from Orderly: the market's public price, and the price it gives our own signed position.
//   · They agree and nothing jumped                → used at once.
//   · They agree on a jump (more than JUMP)        → both are read again a moment later. Still there = real, acted on in the same minute.
//   · They disagree                                → read again; still apart = no exit on price this minute. Still apart on the third minute
//                                                    in a row = the price on our own position decides: a real crash is never waited out for long.
//   · Only one answered, and it jumped             → it has to say the same again a minute later.
// The time limit, KILL and the stop resting on Orderly never wait for any of this.
// LIVE only: a paper position closes on the public price exactly as before. Pure; tests: priceCheck.test.mjs, liveExecution.test.mjs 1j.

export const AGREE = 0.015;               // two answers this close are the same price
export const JUMP = 0.05;                 // a bigger move than this since the last look is looked at twice
export const FRESH_MS = 5 * 60_000;       // an older last price says nothing about a jump
export const DOUBT_MS = 100_000;          // doubted on this many ms of earlier ticks (the third look in a row) = our own position's price decides
export const LOOK_AGAIN_MS = 1500;

const px = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
const within = (a, b, d) => Math.abs(a / b - 1) <= d;
/** Same price, give or take a big minute. */
export const nearPrice = (a, b) => px(a) !== null && px(b) !== null && within(px(a), px(b), JUMP);

/**
 * @param {{ mark: number|null, own: number|null, last: number|null, lastAt?: number|null, doubt?: { at: number, p: number|null }|null, now: number, again?: boolean }} p
 *   mark = the public price · own = the price on our position · last = the last one acted on · again = this is the second look
 * @returns {{ price: number|null, look: boolean, doubt: { at: number, p: number|null }|null }}
 *   look = read both again first · price null = no exit on price this tick · doubt = keep it on the position (null = clear it)
 */
export function judgePrice({ mark, own, last, lastAt, doubt = null, now, again = false }) {
  const m = px(mark), o = px(own), p = m ?? o;
  if (p === null) return { price: null, look: false, doubt };
  const calm = nearPrice(p, last) && now - (Number(lastAt) || 0) <= FRESH_MS;
  const both = m !== null && o !== null, same = both && within(m, o, AGREE);
  if (same && (calm || again)) return { price: m, look: false, doubt: null };
  if (!both && calm) return { price: p, look: false, doubt: null };
  if (!again) return { price: null, look: true, doubt };
  const since = Number(doubt?.at) || now;
  // The doubt stays on record until the two agree again, so a standing disagreement isn't waited out twice.
  if (both) return { price: now - since >= DOUBT_MS ? o : null, look: false, doubt: { at: since, p: o } };
  if (doubt && now > since && nearPrice(p, doubt.p)) return { price: p, look: false, doubt: null };
  return { price: null, look: false, doubt: { at: since, p } };
}

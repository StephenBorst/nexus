// The stop that protects a position on Orderly itself, whatever the agent does (pure, tested). What the agent's stop buttons
// say lives in agentStop.mjs.
/** The stop resting on Orderly: { price, own } or null (none known). `own` = one the owner set. */
export function restingStop(position) {
  const bs = position?.backstop;
  const px = Number(bs?.trigger);
  if (!bs?.id || bs.unconfirmed || !(px > 0)) return null;
  return { price: px, own: bs.foreign === true };
}

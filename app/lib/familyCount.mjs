// How many independent families hold a position: the ONE count, used by the board (marketStory.mjs) and by the
// family-agreement bot (yardstickBots.mjs). A family counts once however many of its bots are in, and two bots that are a
// recorded overlap pair (overlapPairs.mjs) are one bet, so they never count as two families.

/** Of these open bots, the families that can each put forward one bot with no two of them a recorded pair (one bet). */
export function independentFamilies(open, pairs) {
  const paired = new Set(pairs.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]));
  const fams = [...new Set(open.map((o) => o.family))];
  let best = [];
  const walk = (i, picked) => {
    if (picked.length + fams.length - i <= best.length) return;
    if (i === fams.length) { best = picked; return; }
    for (const o of open) if (o.family === fams[i] && picked.every((p) => !paired.has(`${p.axis}|${o.axis}`))) walk(i + 1, [...picked, o]);
    walk(i + 1, picked);
  };
  walk(0, []);
  return best.map((o) => o.family);
}

// Rules for the layout-shift gate (clsGate.mjs) and the probe (cls.mjs). Pure, no browser, no network: clsRules.test.mjs.
import { createHash } from "node:crypto";

/** CLS a gated page may reach. Google calls ≤ 0.1 good; ours read 0.000 to 0.004, so 0.05 is a real jump, not noise. */
export const CLS_BUDGET = 0.05;
/** The verdict is the median of 3 loads: one bad load on a busy runner never fails a PR, two do. */
export const RUNS = 3;
/** What the gate loads. `size` absent = Pixel 5. `simple` = a device that picked Simple on Trade; without it, Pro. */
export const TARGETS = [
  { name: "/perp phone", route: "/perp/PERP_ETH_USDC" },
  { name: "/perp tablet", route: "/perp/PERP_ETH_USDC", size: "820x1180" },
  { name: "/perp desktop", route: "/perp/PERP_ETH_USDC", size: "1440x900" },
  { name: "/perp simple phone", route: "/perp/PERP_ETH_USDC", simple: true },
  { name: "/perp simple tablet", route: "/perp/PERP_ETH_USDC", size: "820x1180", simple: true },
  { name: "/perp simple desktop", route: "/perp/PERP_ETH_USDC", size: "1440x900", simple: true },
  { name: "/proof phone", route: "/proof" },
  { name: "/proof desktop", route: "/proof", size: "1440x900" },
  { name: "/lab phone", route: "/lab" },
  { name: "/lab tablet", route: "/lab", size: "820x1180" },
  { name: "/lab desktop", route: "/lab", size: "1440x900" },
];

/** Orderly draws its desktop Trade page from 1024 px (useScreen); a tablet gets the phone one. No size = a Pixel 5. */
export const isDesktop = (size) => Number(String(size || "").split("x")[0]) >= 1024;

/** A blank, failed or still-reading page never shifts, so it would score a perfect 0. ALL of these must be drawn first.
 *  Trade is two different pages: DESKTOP_CONTENT names what only the wide one has. */
export const CONTENT = {
  "/perp": [".oui-orderEntry", ".oui-trading-topTab .oui-tab-trigger", ".oui-orderBook"],
  "/proof": ["#proof-reads-table [role=row][tabindex]"],
  "/lab": ['section[aria-label="Every market"] [role=button][aria-label^="Open "]'],
};
/** Simple Trade: the candles are drawn (not "Reading candles…"), the price is in, the ticket and the positions line are up. */
export const SIMPLE_CONTENT = [".nx-candles svg path[d^=M]", ".nx-candles svg rect", ".nx-ticket input", '.nx-simple section[aria-label="Your positions"] [role=status]'];
const DESKTOP_CONTENT = { "/perp": [".oui-orderEntry", ".oui-orderBook", ".oui-riskRate", ".oui-assetView"] };
export function contentFor(route, size, simple = false) {
  if (simple) return SIMPLE_CONTENT;
  const k = Object.keys(CONTENT).find((x) => route.startsWith(x));
  return (isDesktop(size) && DESKTOP_CONTENT[k]) || CONTENT[k] || [];
}

/** Public board data the pages read. Every other host is aborted. */
export const DATA_HOSTS = new Set(["og.nexustradinglabs.com", "api-evm.orderly.org"]);

/** A recording's name. Time parameters change every load, so they are not part of it. */
export function keyOf(url) {
  const x = new URL(url);
  for (const k of ["from", "to", "t", "_t", "v", "have"]) x.searchParams.delete(k);
  return createHash("sha1").update(x.href).digest("hex").slice(0, 16);
}

/** web-vitals CLS: the worst session window (≤ 1 s between shifts, ≤ 5 s long). Shifts right after a tap don't count. */
export function clsOf(shifts) {
  let best = 0, sum = 0, start = 0, prev = -Infinity;
  for (const s of shifts) {
    if (s.hadRecentInput) continue;
    if (s.at - prev > 1000 || s.at - start > 5000) { sum = 0; start = s.at; }
    sum += s.value; prev = s.at; best = Math.max(best, sum);
  }
  return best;
}

export const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

/** Two loads on the same side of the budget already decide a median of 3: the third is skipped. */
export const decided = (scores, budget = CLS_BUDGET, runs = RUNS) => {
  const over = scores.filter((s) => !(s < budget)).length, need = Math.floor(runs / 2) + 1;
  return over >= need || scores.length - over >= need;
};

/** `results` = [{ cls } | { error }] for one target. A load that errored counts as over budget, never as a 0. */
export function verdict(results, budget = CLS_BUDGET, runs = RUNS) {
  const scores = results.map((r) => (r.error || !Number.isFinite(r.cls) ? Infinity : r.cls));
  const over = scores.filter((s) => !(s < budget)).length;
  const need = Math.floor(runs / 2) + 1;
  return { pass: scores.length - over >= need, scores, errors: results.filter((r) => r.error).map((r) => r.error) };
}

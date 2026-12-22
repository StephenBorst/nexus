// ── The Lab's three modes (borst 2026-12-06, the Lab synthesis pass) ──────────────────────────────────────────────────
// Runs  = the Hero Table + the live Wire (the home; the old "intel" tab id, so every ?tab=intel link lands here).
// Flow  = the Flow Map (borst 2026-12-11): every market by 4h price vs 4h open interest, one tap from anywhere.
// Proof = /proof's own page inside the Lab (borst 2026-12-11; it replaced the Shelf tab): every read, sortable, filterable by
//         direction, `Paper →` on each row. /proof stays the public URL.
// Tools = one switcher for the working tabs, in the trader's workflow order (borst 2026-12-11, "Plan it. Run it. Prove it."):
//         Market boards · Smart Money · Thesis Engine · Auto trader · Copy Trades · Trading Log · Analytics · Holders Room.
//         Three sit on the bar (Market boards, Smart Money, Thesis Engine); the rest, Auto trader first, are under More.
//         Tools opens on Market boards (borst 2026-12-11). Quick Trade is retired (borst 2026-12-11, PR C): the Bracket
//         Ticket (Hero Table row / coin panel / Thesis Engine) is the Lab's one order path; old ?tab=quicktrade links land
//         on Runs, where the Hero Table's Bracket is.
// The tab ids stay (deep links, the `nexus:lab-tab` event, the copilot's navigation); a mode is derived from the tab, so
// no old link breaks. Pure and tested (labModes.test.mjs).

export const LAB_MODES = Object.freeze([
  Object.freeze({ id: "runs", label: "Runs", tab: "intel", hint: "Open paper runs and the live Wire" }),
  Object.freeze({ id: "flow", label: "Flow", tab: "flow", hint: "Every market by 4h price vs 4h open interest" }),
  Object.freeze({ id: "proof", label: "Proof", tab: "proof", hint: "Every read, its record and its stage, run one on paper" }),
  Object.freeze({ id: "tools", label: "Tools", tab: "boards", hint: "Market boards, Smart Money, Thesis Engine, Auto trader" }),
]);

/** The Tools switcher: the three on the bar, the rest behind More. Labels are the tabs' own words. */
/** @type {ReadonlyArray<{ id: string, label: string, short: string, more?: boolean }>} */
export const TOOL_TABS = Object.freeze([
  Object.freeze({ id: "boards", label: "Market boards", short: "Boards" }),
  Object.freeze({ id: "smart", label: "Smart Money", short: "Smart" }),
  Object.freeze({ id: "thesis", label: "Thesis Engine", short: "Thesis" }),
  Object.freeze({ id: "agent", label: "Auto trader", short: "Auto", more: true }),
  Object.freeze({ id: "copies", label: "Copy Trades", short: "Copy", more: true }),
  Object.freeze({ id: "tradelog", label: "Trading Log", short: "Log", more: true }),
  Object.freeze({ id: "analytics", label: "Analytics", short: "Stats", more: true }),
  Object.freeze({ id: "holders", label: "Holders Room", short: "Holders", more: true }),
]);

const KNOWN = new Set(["intel", "flow", "proof", ...TOOL_TABS.map((t) => t.id)]);
// Older names that still arrive by link: the folded MISPRICED / GAPS tab, the mode words themselves.
// "shelf" = the old Shelf tab (replaced by Proof 2026-12-11): its links keep landing, on the Proof tab.
const ALIAS = Object.freeze({ mispriced: "smart", gaps: "smart", runs: "intel", home: "intel", tools: "boards", shelf: "proof", quicktrade: "intel" });

/** A tab id from any value a link or an event carries; null = not one of ours. */
export function normTab(t) {
  if (!t || typeof t !== "string") return null;
  const v = ALIAS[t] || t;
  return KNOWN.has(v) ? v : null;
}

/** The mode a tab belongs to. */
export function modeOfTab(tab) {
  if (tab === "intel") return "runs";
  if (tab === "proof") return "proof";
  if (tab === "flow") return "flow";
  return "tools";
}

/**
 * The tab a Lab URL opens on (every link that worked before still lands where it did):
 * ?tab= wins (aliases folded), then ?mode=, then ?lens= (a deep board → Tools · Market boards), else Runs.
 * ?paper= / ?deploy= are read by their own handlers and arrive with ?tab=agent; ?market= opens the drawer on Runs.
 * @param {{ get(k: string): string | null }} params
 */
export function tabFromParams(params) {
  const t = normTab(params?.get?.("tab"));
  if (t) return t;
  const m = params?.get?.("mode");
  const mode = LAB_MODES.find((x) => x.id === (m === "shelf" ? "proof" : m));
  if (mode) return mode.tab;
  if (params?.get?.("lens")) return "boards";
  if (params?.get?.("paper")) return "agent";
  return "intel";
}

/** The Tools bar: the three primary tools, plus the More ones when asked or when one of them is open. */
export function toolTabs(activeTab, showMore) {
  const inMore = TOOL_TABS.some((t) => t.more && t.id === activeTab);
  return TOOL_TABS.filter((t) => !t.more || showMore || inMore);
}

/** True when a Lab URL opens the Proof tab (?tab=proof|shelf, or ?mode=proof|shelf with no ?tab=). Phones send these to /proof. */
export function opensProofTab(params) {
  return tabFromParams(params) === "proof";
}

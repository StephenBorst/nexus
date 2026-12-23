// ── The Lab in one row (borst 2026-12-22: clean as possible, minimalism but intelligence) ─────────────────────────
// Boards · Flow · Smart · Call · Auto, one row, More for the rest (Copy · Log · Stats · Holders).
// Runs folded into Proof: ?tab=intel / runs / home land on the Proof tab (phone: /proof), where the runs board
// and the Wire sit above the record. The tab ids stay, so every deep link still lands. Pure and tested.

export const LAB_MODES = Object.freeze([
  Object.freeze({ id: "boards", label: "Boards", tab: "boards", hint: "Market boards" }),
  Object.freeze({ id: "flow", label: "Flow", tab: "flow", hint: "Every market by 4h price vs 4h open interest" }),
  Object.freeze({ id: "smart", label: "Smart", tab: "smart", hint: "Smart Money" }),
  Object.freeze({ id: "call", label: "Call", tab: "thesis", hint: "Post a call" }),
  Object.freeze({ id: "auto", label: "Auto", tab: "agent", hint: "Auto trader" }),
]);

/** The one row: the five primary tabs, the rest behind More. Short = the row's word. */
/** @type {ReadonlyArray<{ id: string, label: string, short: string, more?: boolean }>} */
export const TOOL_TABS = Object.freeze([
  Object.freeze({ id: "boards", label: "Boards", short: "Boards" }),
  Object.freeze({ id: "flow", label: "Flow", short: "Flow" }),
  Object.freeze({ id: "smart", label: "Smart", short: "Smart" }),
  Object.freeze({ id: "thesis", label: "Call", short: "Call" }),
  Object.freeze({ id: "agent", label: "Auto", short: "Auto" }),
  Object.freeze({ id: "copies", label: "Copy Trades", short: "Copy", more: true }),
  Object.freeze({ id: "tradelog", label: "Trading Log", short: "Log", more: true }),
  Object.freeze({ id: "analytics", label: "Analytics", short: "Stats", more: true }),
  Object.freeze({ id: "holders", label: "Holders Room", short: "Holders", more: true }),
]);

const KNOWN = new Set(["proof", ...TOOL_TABS.map((t) => t.id)]);
// Older names that still arrive by link. Runs folded into Proof (2026-12-22); Shelf was Proof before that.
const ALIAS = Object.freeze({ mispriced: "smart", gaps: "smart", runs: "proof", home: "proof", intel: "proof", tools: "boards", shelf: "proof", quicktrade: "boards" });

/** The names Runs went by. */
const RUNS_NAMES = new Set(["intel", "runs", "home"]);

/** A tab id from any value a link or an event carries; null = not one of ours. */
export function normTab(t) {
  if (!t || typeof t !== "string") return null;
  const v = ALIAS[t] || t;
  return KNOWN.has(v) ? v : null;
}

/** The mode a tab belongs to: its own row word, Proof for the folded Runs, Tools for the More tabs. */
export function modeOfTab(tab) {
  if (tab === "proof" || tab === "intel") return "proof";
  const m = LAB_MODES.find((x) => x.tab === tab);
  return m ? m.id : "tools";
}

/**
 * The tab a Lab URL opens on: ?tab= wins (aliases folded), then ?mode=, then ?lens= (a deep board → Boards),
 * else Boards. An old Runs link that names a coin stays on Boards. ?paper= arrives with ?tab=agent.
 * @param {{ get(k: string): string | null }} params
 */
export function tabFromParams(params) {
  const raw = params?.get?.("tab");
  // An alert or a shared board link names a coin on the old Runs tab (/lab?tab=intel&market=ETH, &play=ETH): it stays in the
  // Lab, on Boards, where the coin's panel opens. On Proof a phone would leave the Lab and drop the coin.
  if (raw && normTab(raw) === "proof" && RUNS_NAMES.has(raw.toLowerCase()) && (params.get("market") || params.get("play"))) return "boards";
  const t = normTab(raw);
  if (t) return t;
  const m = params?.get?.("mode");
  if (m === "proof" || m === "shelf" || m === "runs") return "proof";
  const mode = LAB_MODES.find((x) => x.id === m);
  if (mode) return mode.tab;
  if (params?.get?.("lens")) return "boards";
  if (params?.get?.("paper")) return "agent";
  return "boards";
}

/** The one row: the five primary tabs, plus the More ones when asked or when one of them is open. */
export function toolTabs(activeTab, showMore) {
  const inMore = TOOL_TABS.some((t) => t.more && t.id === activeTab);
  return TOOL_TABS.filter((t) => !t.more || showMore || inMore);
}

/** True when a Lab URL opens the Proof tab (Runs folded in). Phones send these to /proof. */
export function opensProofTab(params) {
  return tabFromParams(params) === "proof";
}

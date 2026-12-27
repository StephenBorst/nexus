// Ask Nexus's one-tap starters (borst 2026-12-05, Lab upgrade Phase 3): 3–4 prompts that fit the screen the trader is
// on, including the Lab TAB (?tab=). Each one routes to a grounded tool (get_regime, get_paper_run, get_wire,
// get_smart_money, get_agent_status, …). Questions about the data, never "should I buy". Pure, tested
// (copilotLive.test.mjs).
import { coinLabel } from "./ticker.mjs";

const LAB = {
  intel: ["What moved after the last macro print?", "Explain the current regime", "What changed today?", "Where is funding most stretched?"],
  smart: ["Where do sharp wallets disagree with funding?", "Which coins have a 2× smart-money consensus?", "What did tracked wallets just open?"],
  thesis: ["What are my open calls doing?", "Which of my closed calls lost, and how?", "Explain the current regime"],
  agent: ["Run Quiet reclaim on ETH, half off at 1.5R, trail the rest, dry run", "What's my agent doing right now?", "How close is my agent to its daily caps?", "Which paper run is furthest along?"],
};

/**
 * Starters for a path + query string.
 * @returns {string[]}
 */
export function startersFor(pathname = "/", search = "") {
  const p = String(pathname || "/");
  const q = new URLSearchParams(String(search || ""));
  const trader = p.match(/\/feed\/trader\/(0x[0-9a-fA-F]{40})/);
  if (trader) return ["Analyze this trader's track record", "How do they compare to the top callers?", "What's their best setup?"];
  const perp = p.match(/\/perp\/(PERP_[A-Za-z0-9]+_USDC(?:_[A-Za-z0-9]+)?)/i);
  if (perp) { const s = coinLabel(perp[1]); return [`Why is ${s} moving right now?`, `Read ${s} for me`, `What's ${s}'s funding & OI right now?`]; }
  const paper = p.match(/^\/proof\/paper\/([a-z0-9_]+)/);
  if (paper) return [`How is ${paper[1]}'s paper run doing?`, `Why did ${paper[1]} take its last trade?`, "Explain the current regime"];
  if (p.startsWith("/proof")) return ["Which paper run is furthest along?", "Which reads trail a random entry?", "What does a read need to clear?"];
  if (p.startsWith("/lab")) return LAB[q.get("tab") || "intel"] || LAB.intel;
  if (p.startsWith("/intel")) return LAB.intel;
  return ["What changed today?", "Explain the current regime", "Why is BTC moving right now?"];
}

/** Three agents to describe, for someone with no key: code reads these itself (agentSentence.mjs), so each one works. The page's own
 *  agent starter leads when it has one. */
const AGENTS = ["Run Quiet reclaim on ETH, half off at 1.5R, trail the rest, dry run", "Run Range fade on SOL and AVAX with $100 at 3x", "Make me a careful BTC agent"];
export const agentStarters = (page = []) => [...new Set([...page.filter((s) => AGENTS.includes(s)), ...AGENTS])];

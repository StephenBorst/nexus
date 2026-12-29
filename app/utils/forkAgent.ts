// A fork from the sheet to the Agent tab (rules + the link: app/lib/forkConfig.mjs). The picks travel as ONE link, so they
// survive connecting a wallet. The tap that made the link is remembered on this device, once: only then does it start by
// itself. The same link opened from anywhere else only loads, and Save stays the owner's step.
import { canRunOnPaper, deployToAgent, openPaperLink } from "@/utils/agentPrefill";
import { forkAgentConfig, forkHref, parseForkLink, strategyName } from "@/lib/forkConfig.mjs";
import { DRY_RUN, modeLabel, placesNoOrders } from "@/lib/dryRun.mjs";
import type { AgentConfig } from "@/pages/lab/types";

const TAPPED = "nx_fork_tapped";

/** The sheet's button. Unchanged picks on paper open the original's own "Run on paper" link (a dry run, and Basis fade, have only
 *  this one). false = nothing opened. */
export function openForkLink(read: string, picks: { mode?: string }, navigate: (to: string) => void): boolean {
  const built = forkAgentConfig(read, picks) as { changed: boolean } | null;
  if (!built) return false;
  if (!built.changed && (picks.mode ?? "PAPER") === "PAPER" && canRunOnPaper(read)) return openPaperLink(read, navigate);
  const href = forkHref(read, picks);
  if (!href) return false;
  try { window.sessionStorage.setItem(TAPPED, href); } catch { /* it loads, and waits for Save */ }
  navigate(href);
  try { window.dispatchEvent(new CustomEvent("nexus:lab-tab", { detail: { tab: "agent" } })); } catch { /* non-browser */ }
  return true;
}

/** What a ?fork= link would run, for the "connect a wallet" line. null = nothing it can run. */
export function forkLinkName(search: string): string | null {
  const link = parseForkLink(search) as { read: string } | null;
  return link ? strategyName(link.read) : null;
}

/** The Lab's side of the link, once a wallet is connected. */
export function loadForkLink(search: string, navigate: (to: string) => void): boolean {
  const link = parseForkLink(search) as { read: string; picks: object } | null;
  const built = link ? (forkAgentConfig(link.read, link.picks) as { config: Partial<AgentConfig>; changed: boolean } | null) : null;
  if (!link || !built) return false;
  let tapped = false;
  try { tapped = window.sessionStorage.getItem(TAPPED) === forkHref(link.read, link.picks); window.sessionStorage.removeItem(TAPPED); } catch { /* loads only */ }
  const name = strategyName(link.read), dry = built.config.mode === DRY_RUN, fork = !!built.config.fork;
  const real = !placesNoOrders(built.config.mode), label = modeLabel(built.config.mode) === "Autonomous" ? "Live" : modeLabel(built.config.mode);
  deployToAgent(built.config, fork ? `your fork of ${name}` : `${name} (${real ? `${label} setup` : `your own ${dry ? "dry" : "paper"} run`})`,
    real ? `${fork ? `A fork of ${name}` : name} is loaded as ${label} and not started. It uses real money: read it below, then Activate it.` : tapped ? undefined : `${fork ? `A fork of ${name}` : name} is loaded from a link and not started. Read it below, then Activate it, or Save if your agent already runs.`,
    navigate, { replaceFilters: true, start: tapped && !real }); // real money never starts by itself
  return true;
}

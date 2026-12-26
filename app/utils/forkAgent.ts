// A fork from the sheet to the Agent tab (rules + the link: app/lib/forkConfig.mjs). The picks travel as ONE link, so they
// survive connecting a wallet. The tap that made the link is remembered on this device, once: only then does it start by
// itself. The same link opened from anywhere else only loads, and Save stays the owner's step.
import { deployToAgent, openPaperLink } from "@/utils/agentPrefill";
import { forkAgentConfig, forkHref, parseForkLink } from "@/lib/forkConfig.mjs";
import { shortName } from "@/lib/strategyNames.mjs";
import type { AgentConfig } from "@/pages/lab/types";

const TAPPED = "nx_fork_tapped";

/** The sheet's button. Unchanged picks open the original's own "Run on paper" link. false = nothing opened. */
export function openForkLink(read: string, picks: object, navigate: (to: string) => void): boolean {
  const built = forkAgentConfig(read, picks) as { changed: boolean } | null;
  if (!built) return false;
  if (!built.changed) return openPaperLink(read, navigate);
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
  return link ? shortName(link.read) : null;
}

/** The Lab's side of the link, once a wallet is connected. */
export function loadForkLink(search: string, navigate: (to: string) => void): boolean {
  const link = parseForkLink(search) as { read: string; picks: object } | null;
  const built = link ? (forkAgentConfig(link.read, link.picks) as { config: Partial<AgentConfig>; changed: boolean } | null) : null;
  if (!link || !built) return false;
  let tapped = false;
  try { tapped = window.sessionStorage.getItem(TAPPED) === forkHref(link.read, link.picks); window.sessionStorage.removeItem(TAPPED); } catch { /* loads only */ }
  const name = shortName(link.read);
  deployToAgent(built.config, built.changed ? `your fork of ${name}` : `${name} (your own paper run)`,
    tapped ? undefined : `${built.changed ? `A fork of ${name}` : name} is loaded from a link and not started. Read it below, then Activate it, or Save if your agent already runs.`,
    navigate, { replaceFilters: true, start: tapped });
  return true;
}

import type { ButtonHTMLAttributes } from "react";

// The ONE way Ask Nexus looks wherever it is launched (the Lab header, /markets, the Feed, Spot, the floating button):
// a silver-rimmed obsidian pill, "Ask ◆" (.nx-ask in index.css). Where it shows is still launcherRules.mjs's call.
function openAssistant() {
  window.dispatchEvent(new CustomEvent("nexus:assistant-open"));
}

export function AskNexusButton({ className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" aria-label="Ask Nexus" title="Ask Nexus" onClick={openAssistant} {...rest} className={`nx-ask nx-hit ${className}`.trim()}>
      Ask <span aria-hidden="true">◆</span>
    </button>
  );
}

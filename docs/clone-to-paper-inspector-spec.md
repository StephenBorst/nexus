# Clone to Paper in the Inspector drawer (spec)

Status: draft spec, docs only. No code changes in this PR.

## Spec

Clone to Paper in the Inspector drawer puts the existing Strategy Shelf action on the market drawer (app/components/MarketDrawer.tsx, MarketPanel: a bottom sheet on phone, a right-hand panel on desktop), opened by tapping a Hero Table row, where InspectorSections.tsx pins the tapped read at the top in the "the row you tapped" card. Today Clone to Paper lives only on the Strategy Shelf and the Agent tab (app/pages/lab/AgentView.tsx, app/lib/strategyShelf.mjs): one tap loads a strategy's exact paper config and starts it on paper. A user already looking at a pinned read on a coin has no such action in the drawer and has to close it and find the same read on the Agent tab. The drawer adds that action in place. Trigger and placement: when a read is pinned and that read has a paper config (canRunOnPaper(axis) in app/utils/agentPrefill.ts is true), the pinned-read card in InspectorSections.tsx gets one full-width button labelled "Clone to Paper", directly under the card's Rule line, at least 44px tall to match the PRO preset buttons. With no pinned read, or a read with no paper config, no button renders (no dead button). The button is the same on the phone sheet and the desktop panel, and in the docked MarketDock. On tap it does what every other "Run this on paper" does: it calls openPaperLink(axis, navigate), which opens /lab?tab=agent&paper=<read>. The Lab then loads the Shelf's exact config for that read (shelfConfig: readPaperConfig plus SHELF_FORCED, so mode PAPER and never inverted, with the experimental filters reset) and starts it on paper through the existing runReadOnPaper and AgentView startPaper path. That path asks for the owner's single signature and does not start over an open position. If no wallet is connected, the link stays in the URL and the load happens on connect. The drawer then closes through the existing onLeave, as the PRO presets do. What it does NOT do: it never starts anything live and never accepts or sets a mode other than PAPER; it never inverts or edits the read's rule, sizing or caps; it adds no start, signing or position-check logic of its own, and it reuses the existing path as is; it moves no stage, grade or CLEARED badge, and the user's paper run is never judged (the read's record is its own registered run); it adds no new endpoint and no new stored state; it changes nothing on the Strategy Shelf, the Agent tab or the PRO presets; and it is an action on an input the user is already reading, never a verdict or a recommendation (house rule).

## Files

Touched by the implementation:
- app/components/InspectorSections.tsx: add the button to PinnedRead (it needs useNavigate and the existing onLeave passed down from InspectorSections).
- One source-pinned test next to the existing Inspector tests: button present only with a pinned, cloneable read; calls openPaperLink; no live mode path.

Read only, reused unchanged:
- app/utils/agentPrefill.ts (canRunOnPaper, openPaperLink, runReadOnPaper)
- app/lib/strategyShelf.mjs (shelfConfig, SHELF_FORCED, shelfButtonLabel copy)
- app/pages/lab/AgentView.tsx (startPaper: one signature, never over an open position)
- app/components/MarketDrawer.tsx (already passes the pinned read and onLeave into InspectorSections; no change expected)

This PR touches only: docs/clone-to-paper-inspector-spec.md.

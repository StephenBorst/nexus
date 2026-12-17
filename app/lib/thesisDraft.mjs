// The localStorage key a board / the copilot / Trade's position button writes a draft call under, and the Thesis Engine
// reads on arrival. Its own module (Phase 3a, borst 2026-12-17): ThesisView and PositionCallButton imported it from
// config/assistantTools.ts, which pulled the whole copilot tool config (~24 KB gzip) into /lab, /perp and "/" for one string.
// assistantTools.ts re-exports it, so every existing import keeps working.
export const THESIS_DRAFT_KEY = "nexus_thesis_draft";

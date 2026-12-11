// Every recorded 30-trade paper verdict, in ONE request (GET /signals/paper-verdicts; FAIL-day drill, borst
// 2026-12-05). It used to read one /signals/paper-judge/:axis per Tradeable / Paper read, so a FAIL on a read that had
// fallen back (level_reclaim, served Registered under a lock) or on a house run never reached /proof's table. A verdict
// still only CLEARS through isCleared (stage, lock, label, PASS that beat random), so the badge is unchanged. Shared
// through the Lab feed (Spine S2, 2026-12-11), so /proof's header, table and board share the one read, nothing is read in
// a hidden tab and a new verdict shows on return. Unread = {} = nothing cleared, never a guess.
import { useMemo } from "react";
import { useFeed } from "@/hooks/useLabFeed";
import { API, PROOF_EVERY_MS } from "@/lib/feedSources.mjs";
import { slimJudgment } from "@/lib/wirePipeline.mjs";

export type Judgment = { recorded: boolean; verdict?: string; random?: string; randomPct?: number | null; randomUsable?: number | null; target?: number; judgedAt?: string | null; meanNetBps?: number | null };
type ReadRow = { axis: string; stage: string; paperWallet?: string | null };

// What the badge needs from a served verdict: recorded, verdict and the v2 random check (app/lib/badgeBar.mjs).
// ONE copy (app/lib/wirePipeline.mjs), so the Lab's pipeline bar reads a verdict exactly as /proof does.
const slim = (j: Record<string, unknown>): Judgment => slimJudgment(j) as Judgment;

// `reads` only gates the request: nothing to show until the scoreboard is in. Every recorded verdict comes back.
const verdictsOk = (b: { verdicts?: unknown }) => !!b?.verdicts && typeof b.verdicts === "object";
const NONE: Record<string, Judgment> = {};

export function usePaperJudgments(reads: ReadRow[] | null | undefined): Record<string, Judgment> {
  const ready = Array.isArray(reads) && reads.length > 0;
  const body = useFeed<{ verdicts?: Record<string, Record<string, unknown>> }>(ready ? `${API}/signals/paper-verdicts` : null,
    { everyMs: PROOF_EVERY_MS, valid: verdictsOk }).data;
  return useMemo(() => {
    const v = ready ? body?.verdicts : null;
    return v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([ax, j]) => [ax, slim(j)])) : NONE;
  }, [ready, body]);
}

// Every recorded 30-trade paper verdict, in ONE request (GET /signals/paper-verdicts; FAIL-day drill, borst
// 2026-12-05). It used to read one /signals/paper-judge/:axis per Tradeable / Paper read, so a FAIL on a read that had
// fallen back (level_reclaim, served Registered under a lock) or on a house run never reached /proof's table. A verdict
// still only CLEARS through isCleared (stage, lock, label, PASS that beat random), so the badge is unchanged. Shared
// through sharedJson, so /proof's header, table and board share the one read. Unread = {} = nothing cleared, never a guess.
import { useEffect, useState } from "react";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { slimJudgment } from "@/lib/wirePipeline.mjs";

const API = "https://og.nexustradinglabs.com";
export type Judgment = { recorded: boolean; verdict?: string; random?: string; randomPct?: number | null; randomUsable?: number | null; target?: number; judgedAt?: string | null; meanNetBps?: number | null };
type ReadRow = { axis: string; stage: string; paperWallet?: string | null };

// What the badge needs from a served verdict: recorded, verdict and the v2 random check (app/lib/badgeBar.mjs).
// ONE copy (app/lib/wirePipeline.mjs), so the Lab's pipeline bar reads a verdict exactly as /proof does.
const slim = (j: Record<string, unknown>): Judgment => slimJudgment(j) as Judgment;

// `reads` only gates the request: nothing to show until the scoreboard is in. Every recorded verdict comes back.
export function usePaperJudgments(reads: ReadRow[] | null | undefined): Record<string, Judgment> {
  const [judgments, setJudgments] = useState<Record<string, Judgment>>({});
  const ready = Array.isArray(reads) && reads.length > 0;
  useEffect(() => {
    if (!ready) { setJudgments({}); return; }
    let live = true;
    sharedJson(`${API}/signals/paper-verdicts`).catch(() => null).then((body) => {
      if (!live) return;
      const v = (body as { ok?: boolean; verdicts?: Record<string, Record<string, unknown>> } | null)?.verdicts;
      setJudgments(v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([ax, j]) => [ax, slim(j)])) : {});
    });
    return () => { live = false; };
  }, [ready]);
  return judgments;
}

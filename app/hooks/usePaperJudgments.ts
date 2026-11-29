// The recorded 30-trade paper verdicts the CLEARED badge needs (pipeline-if-then.md § "Board layout and the CLEARED
// badge"), read only for reads that could clear: served Tradeable or Paper, with a paper wallet or a house paper run. One request per read
// through sharedJson, so /proof's header and its board share them. Unread = absent = not cleared, never a guess.
import { useEffect, useState } from "react";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { slimJudgment, judgmentAxes } from "@/lib/wirePipeline.mjs";

const API = "https://og.nexustradinglabs.com";
export type Judgment = { recorded: boolean; verdict?: string; random?: string; randomPct?: number | null; randomUsable?: number | null; target?: number };
type ReadRow = { axis: string; stage: string; paperWallet?: string | null };

// What the badge needs from a served judgment: recorded, verdict and the v2 random check (app/lib/badgeBar.mjs).
// ONE copy (app/lib/wirePipeline.mjs), so the Lab's pipeline bar reads a verdict exactly as /proof does.
const slim = (j: Record<string, unknown>): Judgment => slimJudgment(j) as Judgment;

// `anyStage`: every read with a paper run, whatever its served stage (the graveyard lists a recorded FAIL on a read
// that has since fallen back). The badge callers keep the default.
export function usePaperJudgments(reads: ReadRow[] | null | undefined, { anyStage = false }: { anyStage?: boolean } = {}): Record<string, Judgment> {
  const [judgments, setJudgments] = useState<Record<string, Judgment>>({});
  const key = (judgmentAxes(reads, { anyStage }) as string[]).sort().join(",");
  useEffect(() => {
    if (!key) { setJudgments({}); return; }
    let live = true;
    Promise.all(key.split(",").map((ax) => sharedJson(`${API}/signals/paper-judge/${encodeURIComponent(ax)}`).catch(() => null).then((j) => [ax, j] as const)))
      .then((pairs) => {
        if (!live) return;
        setJudgments(Object.fromEntries(pairs.filter(([, j]) => j && typeof j === "object").map(([ax, j]) => [ax, slim(j as Record<string, unknown>)])));
      });
    return () => { live = false; };
  }, [key]);
  return judgments;
}

// Every read's paper run as a trade COUNT (GET /signals/paper-counts, routes-paperrun.mjs), for the /proof board rows.
// One request through the Lab feed (Spine S2: shared, nothing read in a hidden tab, refreshed on return). Counts only: no
// R, no sums, no dollars. Unread = absent = no line, never a guess.
import { useFeed } from "@/hooks/useLabFeed";
import { API, PROOF_EVERY_MS } from "@/lib/feedSources.mjs";

export type PaperCount = { wallet: string; house?: boolean; count?: number; wins?: number | null; exits?: { target?: number; stop?: number; time?: number; other?: number } | null; target?: number; open?: boolean; openCoin?: string | null; openSide?: "LONG" | "SHORT" | null; unread?: boolean };

const countsOk = (b: { runs?: unknown }) => !!b?.runs && typeof b.runs === "object";
const NONE: Record<string, PaperCount> = {};

export function usePaperCounts(): Record<string, PaperCount> {
  const body = useFeed<{ runs?: Record<string, PaperCount> }>(`${API}/signals/paper-counts`, { everyMs: PROOF_EVERY_MS, valid: countsOk }).data;
  return body?.runs ?? NONE;
}

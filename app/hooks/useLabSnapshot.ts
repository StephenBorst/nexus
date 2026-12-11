// The Lab snapshot in React (Live Spine S3, rules app/lib/labSnapshot.mjs): ONE watched request for the Strategy Shelf,
// every read block and the logged-out agent preview, through the one feed (nothing read in a hidden tab, refreshed when
// the page shows again). Each poll sends the etags this device holds; nothing changed = a bodiless 304.
// `part(name)`: undefined = still reading, null = that part is unread (no data held), else its data.
import { useFeed } from "@/hooks/useLabFeed";
import { SNAPSHOT_URL, SNAPSHOT_EVERY_MS } from "@/lib/feedSources.mjs";
import { snapshotRequest, mergeSnapshot, snapshotOk, partData, partStale } from "@/lib/labSnapshot.mjs";

export type SnapPart = { etag?: string; data: unknown; unread?: boolean; reason?: string };
export type Snapshot = { etag?: string; parts: Record<string, SnapPart> };

const request = (held: Snapshot | null) => snapshotRequest(SNAPSHOT_URL, held);
const merge = (held: Snapshot | null, status: number, body: unknown) => mergeSnapshot(held, status, body) as Snapshot | null;
const valid = (s: Snapshot) => snapshotOk(s);

export function useLabSnapshot() {
  const { data, entry, everyMs } = useFeed<Snapshot>(SNAPSHOT_URL, { everyMs: SNAPSHOT_EVERY_MS, valid, request, merge });
  return {
    snap: data,
    entry,
    everyMs,
    part: <T,>(name: string) => partData(data, name) as T | null | undefined,
    stale: (name: string) => partStale(data, name),
  };
}

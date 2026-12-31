// One age line for a board read through the Lab feed (Spine S2): "updated 2m ago", "saved copy from 3h ago · couldn’t
// refresh", "updated 4m ago · couldn’t refresh, retrying", or, for a board that never read, `unreadText` (never an
// empty box, never 0). Words from feedAge (app/lib/labFeed.mjs); this only draws them, in ink (amber only when a live
// board has stopped refreshing, the caution colour's own job).
import { C, MONO, LAB_SIGNAL as SIGNAL } from "@/config/theme";
import type { FeedEntry } from "@/hooks/useLabFeed";
import { useFeedAge } from "@/hooks/useLabFeed";

export function FeedAgeLine({ entry, everyMs = 60_000, label, unreadText, style }: {
  entry: FeedEntry<unknown> | undefined; everyMs?: number; label?: string; unreadText?: string; style?: React.CSSProperties;
}) {
  const age = useFeedAge(entry, everyMs);
  if (age.state === "reading") return null;
  const text = age.state === "unread" ? (unreadText ?? "Couldn’t read this right now. It retries on its own and when you come back to this tab.") : `${label ? `${label} ` : ""}${age.text}`;
  const tone = age.state === "live" ? C.text.muted : age.state === "stale" ? SIGNAL.watch : C.text.fog;
  return <span role="status" style={{ fontFamily: MONO, fontSize: 11, color: tone, lineHeight: 1.5, ...style }}>{text}</span>;
}

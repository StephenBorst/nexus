// The Lab feed in React (Live Spine phase 1, rules app/lib/labFeed.mjs): one store for the page, one request per URL,
// nothing fetched in a hidden tab, every watched board refreshed the moment the page shows again (visibilitychange, the
// Android TWA `resume` event, `pageshow` from the back/forward cache, `online`, and the app's resume reconnect via
// wakeLabFeed()). Components read with useFeed(url, …) instead of their own setInterval.
import { useEffect, useState, useSyncExternalStore } from "react";
import { createLabFeed, feedAge } from "@/lib/labFeed.mjs";

type Feed = ReturnType<typeof createLabFeed>;
let feed: Feed | null = null;

/** The page's one feed, created on first use with its lifecycle listeners. */
export function labFeed(): Feed {
  if (!feed) {
    feed = createLabFeed();
    if (typeof window !== "undefined") {
      const wake = () => feed?.wake();
      document.addEventListener("visibilitychange", wake);
      document.addEventListener("resume" as keyof DocumentEventMap, wake as EventListener);
      window.addEventListener("pageshow", wake);
      window.addEventListener("online", wake);
    }
  }
  return feed;
}

/** The app came back (the Orderly socket's resume path calls this): refresh the Lab's boards too. */
export function wakeLabFeed(): void {
  feed?.wake();
}

export type FeedEntry<T> = { data: T | null; builtAt: number | null; receivedAt: number | null; source: "live" | "copy" | null; failedAt: number | null };
export type FeedOpts<T> = {
  everyMs?: number; copyKey?: string | null; valid?: ((b: T) => boolean) | null; stamp?: ((b: T) => number) | null;
  /** Spine S3: a conditional source (/lab/snapshot). Both module-level, so the watch stays put. */
  request?: ((held: T | null) => string) | null; merge?: ((held: T | null, status: number, body: unknown) => T | null) | null;
  /** The server answers with an old copy while it rebuilds: ask again in seconds, not a whole interval later. A number = how old (ms) is too old; true = two intervals. */
  chase?: boolean | number;
  /** Asked on every tick in a hidden tab: true = keep reading there. Module-level. Only for a source that reaches the person outside the page. */
  whileHidden?: (() => boolean) | null;
};
export type FeedAge = { state: "reading" | "unread" | "copy" | "live" | "retrying" | "stale"; text: string };

/**
 * Watch a URL while the component is mounted. `data`: undefined = still reading, null = unread (no good read yet),
 * else the last good body. `entry` carries its source + times for feedAge. Pass a STABLE `valid` (module-level).
 */
export function useFeed<T>(url: string | null, { everyMs = 60_000, copyKey = null, valid = null, stamp = null, request = null, merge = null, chase = false, whileHidden = null }: FeedOpts<T> = {}) {
  const f = labFeed();
  // re-render only when THIS url's entry changes (the store replaces an entry on each read, keeps it otherwise)
  const snap = () => (url ? f.get(url) : undefined);
  const entry = useSyncExternalStore(f.subscribe, snap, snap) as FeedEntry<T> | undefined;
  useEffect(() => {
    if (!url) return;
    return f.watch(url, {
      everyMs, copyKey, valid: valid as ((b: unknown) => boolean) | null, stamp: stamp as ((b: unknown) => number) | null,
      request: request as ((held: unknown) => string) | null, merge: merge as ((held: unknown, status: number, body: unknown) => unknown) | null, chase, whileHidden,
    });
  }, [f, url, everyMs, copyKey, valid, stamp, request, merge, chase, whileHidden]);
  const data: T | null | undefined = !entry ? undefined : entry.data == null ? (entry.failedAt != null ? null : undefined) : entry.data;
  return { data, entry, everyMs };
}

/** A clock for age words ("12s ago"), re-read every `everyMs` while the tab shows and at once when it shows again.
 *  It fetches nothing: data only moves through the feed. */
export function useNow(everyMs = 15_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => { if (document.visibilityState !== "hidden") setNow(Date.now()); };
    const id = setInterval(tick, everyMs);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", tick); };
  }, [everyMs]);
  return now;
}

/** The age line for a source, re-read every 15 s so it never sits frozen ("updated 12s ago"). */
export function useFeedAge(entry: FeedEntry<unknown> | undefined, everyMs = 60_000): FeedAge {
  const now = useNow(15_000);
  return feedAge(entry, { everyMs, now }) as FeedAge;
}

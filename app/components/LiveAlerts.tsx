// 🔔 Live Alerts — "X just opened LONG BTC" when a tracked trader/agent opens a
// position. Watches the public LIVE NOW feed (/agents/live, every 30 s through the page's one feed), diffs against what
// we've already seen, and surfaces genuinely-new opens as in-app toasts +
// (opt-in) OS notifications. Reuses existing data — no new backend, no push infra.
// Mounted globally so alerts fire wherever you are in the app.
//
// Follow-aware: if you follow callers (the Feed follow graph, /follows/:wallet), a
// followed caller's open gets a STARRED, prioritized toast that's never crowded out
// by the general market pulse — so following actually DELIVERS alpha instead of just
// filtering a tab. Follow no one and it's unchanged (all opens, pulse mode).
//
// Two event kinds reach you: a position OPEN (from /agents/live — starred if followed,
// everyone in pulse mode) and a NEW CALL, i.e. a followed caller posting a public thesis
// (from /feed — followed-only, since the feed is high-volume; non-followed calls stay in
// the Feed where they belong). A new call is the primary alpha event, so following someone
// now pings you the moment they call, not just when they take a position.
import { X as LxX } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useFeed } from "@/hooks/useLabFeed";
import { FEED_FIRST_URL } from "@/lib/feedFirst.mjs";
import { LIVE_EVERY_MS, LIVE_URL, liveOk } from "@/lib/feedSources.mjs";
import { pollWhileVisible } from "@/lib/visiblePoll.mjs";
import { useAccount } from "@orderly.network/hooks";
import { bareTicker } from "@/utils/utils";
import { C, SURFACE, sideColor } from "@/config/theme";

const API_BASE = "https://og.nexustradinglabs.com";
const star = C.text.bright; // someone you follow: silver-white, never gold
const NOTIF_KEY = "nexus_live_notif"; // "on" once the user enables OS notifications
const CALL_FRESH_MS = 15 * 60 * 1000; // only alert on a call posted within this window (guards feed reordering)

type LivePos = {
  wallet: string; agent: boolean; displayName: string | null;
  symbol: string; direction: "LONG" | "SHORT"; opened_at: number | null;
};
type FeedThesis = {
  id?: string; wallet?: string; displayName?: string | null;
  symbol?: string; direction?: string; createdAt?: number; created_at?: number; isPublic?: boolean;
};
// A toast is either a position OPEN (link to the perp) or a new CALL (link to the thesis).
type Toast = { id: string; who: string; symbol: string; direction: "LONG" | "SHORT"; followed: boolean; kind: "open" | "call"; href: string };

const tk = (s: string) => bareTicker(s);
const shortAddr = (w: string) => `${w.slice(0, 6)}…${w.slice(-4)}`;
const keyOf = (p: LivePos) => `${p.wallet}|${p.symbol}|${p.opened_at ?? ""}`;
const perpHref = (symbol: string) => `/perp/${symbol.startsWith("PERP_") ? symbol : `PERP_${symbol}_USDC`}`;

export default function LiveAlerts() {
  const { state: accountState } = useAccount();
  const walletAddress = (accountState as { address?: string })?.address ?? null;
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [notif, setNotif] = useState(() => typeof window !== "undefined" && window.localStorage.getItem(NOTIF_KEY) === "on");
  const [showEnable, setShowEnable] = useState(false);
  const seen = useRef<Set<string> | null>(null); // null until first load (don't alert the existing backlog)
  const seenTheses = useRef<Set<string> | null>(null); // same prime-then-diff for followed callers' calls
  const tick = useRef(0); // the calls check wakes every 20s and reads /feed on every 3rd (~60s)
  // One read of /agents/live for the page: whoever else watches LIVE_URL shares it. Nothing is fetched in a hidden tab.
  const live = useFeed<{ positions?: LivePos[] }>(LIVE_URL, { everyMs: LIVE_EVERY_MS, valid: liveOk }).data;
  // Who this wallet follows (lowercased). A ref so the position poll reads it without
  // re-subscribing; refreshed on connect + every 90s so follows made this session count.
  const followRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!walletAddress) { followRef.current = new Set(); return; }
    let alive = true;
    const load = () => fetch(`${API_BASE}/follows/${walletAddress}`)
      .then((r) => r.json())
      .then((d: { following?: string[] }) => { if (alive) followRef.current = new Set((d.following ?? []).map((w) => w.toLowerCase())); })
      .catch(() => { /* fail-soft — no follow graph = pulse mode */ });
    load();
    const stop = pollWhileVisible(load, 90000);
    return () => { alive = false; stop(); };
  }, [walletAddress]);

  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  // Shared surface for both event kinds: prepend the toast, auto-dismiss, optional OS notif.
  const emit = useCallback((t: Toast, verb: string) => {
    setToasts((cur) => [t, ...cur].slice(0, 4));
    setTimeout(() => { if (mounted.current) setToasts((cur) => cur.filter((x) => x.id !== t.id)); }, t.followed ? 12000 : 9000);
    if (notif && typeof Notification !== "undefined" && Notification.permission === "granted") {
      try {
        new Notification(`${t.followed ? "★ " : ""}${t.who} ${verb} ${t.direction} ${tk(t.symbol)}`,
          { body: t.followed ? "A caller you follow — tap to view" : "Tap to view on Nexus", icon: "/icon-1024.png" });
      } catch { /* ignore */ }
    }
  }, [notif]);

  // ── position OPENS (everyone in pulse mode; followed get starred + prioritized) ──
  // A failed read leaves `live` as it was, so it can't prime an empty list and then alert the whole backlog.
  useEffect(() => {
    if (!live?.positions) return;
    const keys = live.positions.map(keyOf);
    if (seen.current === null) { seen.current = new Set(keys); return; } // prime, no alerts
    const fresh = live.positions.filter((p) => !seen.current!.has(keyOf(p)));
    for (const k of keys) seen.current.add(k);
    if (!fresh.length) return;
    if (!window.localStorage.getItem(NOTIF_KEY)) setShowEnable(true); // nudge once there's activity
    // Callers you follow lead and are never crowded out of the 3-per-tick budget.
    const tagged = fresh
      .map((p) => ({ p, followed: followRef.current.has(p.wallet.toLowerCase()) }))
      .sort((a, b) => Number(b.followed) - Number(a.followed));
    for (const { p, followed } of tagged.slice(0, 3)) {
      const who = p.agent ? "Nexus Agent" : (p.displayName || shortAddr(p.wallet));
      emit({ id: `${keyOf(p)}-${Date.now()}`, who, symbol: p.symbol, direction: p.direction, followed, kind: "open", href: perpHref(p.symbol) }, "opened");
    }
  }, [live, emit]);

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      const follows = followRef.current;
      // ── NEW CALLS from callers you follow (followed-only; skip the fetch if you follow no one) ──
      // Prime immediately when you have follows, then ride every 3rd tick (~60s) so /feed isn't
      // read more often than it changes — a call reaching you in ≤60s is plenty.
      tick.current += 1;
      if (!alive || follows.size === 0) return;
      if (seenTheses.current !== null && tick.current % 3 !== 0) return;
      try {
        const raw = await (await fetch(FEED_FIRST_URL)).json(); // the newest calls are enough: only one posted minutes ago alerts
        const rows: FeedThesis[] = Array.isArray(raw) ? raw : (raw?.feed ?? raw?.items ?? []);
        if (!alive) return;
        const now = Date.now();
        const mine = rows.filter((t) => t.id && t.wallet && follows.has(String(t.wallet).toLowerCase()));
        if (seenTheses.current === null) { seenTheses.current = new Set(mine.map((t) => t.id!)); return; } // prime
        const freshCalls = mine.filter((t) => !seenTheses.current!.has(t.id!) && (now - Number(t.createdAt ?? t.created_at ?? 0)) < CALL_FRESH_MS);
        for (const t of mine) seenTheses.current.add(t.id!);
        if (!window.localStorage.getItem(NOTIF_KEY) && freshCalls.length) setShowEnable(true);
        for (const t of freshCalls.slice(0, 3)) {
          const who = t.displayName || shortAddr(String(t.wallet));
          const dir = String(t.direction).toUpperCase() === "SHORT" ? "SHORT" : "LONG";
          emit({ id: `call-${t.id}-${Date.now()}`, who, symbol: String(t.symbol || ""), direction: dir, followed: true, kind: "call", href: `/feed/thesis/${t.wallet}/${t.id}` }, "called");
        }
      } catch { /* fail-soft */ }
    };
    poll();
    const stop = pollWhileVisible(poll, 20000);
    return () => { alive = false; stop(); };
  }, [emit]);

  async function enableNotif() {
    setShowEnable(false);
    try {
      if (typeof Notification === "undefined") return;
      const perm = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
      if (perm === "granted") { window.localStorage.setItem(NOTIF_KEY, "on"); setNotif(true); }
    } catch { /* ignore */ }
  }

  if (!toasts.length && !showEnable) return null;

  return (
    <div style={{ position: "fixed", left: 16, bottom: "calc(16px + var(--nx-nav-offset, 0px))", zIndex: 9000, display: "flex", flexDirection: "column", gap: 8, maxWidth: 280 }}>
      {showEnable && (
        <div style={{ background: SURFACE.raised, border: `1px solid ${SURFACE.hairline}`, borderRadius: 14, padding: "8px 10px", fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#a1a1aa", display: "flex", alignItems: "center", gap: 8 }}>
          <span>Alerts when callers you follow open or call.</span>
          <button onClick={enableNotif} style={{ marginLeft: "auto", flexShrink: 0, background: SURFACE.recessed, color: "#ededf0", border: "1px solid #33333a", borderRadius: 9999, padding: "3px 10px", fontFamily: "var(--nx-font-ui)", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>ON</button>
          <button aria-label="Dismiss" onClick={() => { setShowEnable(false); window.localStorage.setItem(NOTIF_KEY, "off"); }} style={{ flexShrink: 0, background: "none", border: "none", color: "#a1a1aa", cursor: "pointer", fontSize: 12 }}><LxX size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /></button>
        </div>
      )}
      {toasts.map((t) => (
        <a
          key={t.id}
          href={t.href}
          style={{ textDecoration: "none", background: SURFACE.raised, border: `1px solid ${t.followed ? `${star}66` : "#33333a"}`, borderRadius: 14, padding: "9px 11px", fontFamily: "var(--nx-font-ui)", display: "flex", alignItems: "center", gap: 8, boxShadow: t.followed ? `0 4px 16px ${star}2e` : "0 4px 16px rgba(0,0,0,0.5)" }}
        >
          <span style={{ fontSize: 13 }}>{t.kind === "call" ? "◆" : t.followed ? "★" : "●"}</span>
          <span style={{ fontSize: 11, color: "#f4f4f5" }}>
            <b style={{ color: t.followed ? star : "#fff" }}>{t.who}</b>
            {t.followed && <span style={{ color: "#a1a1aa" }}> · following</span>} {t.kind === "call" ? "called" : "opened"}{" "}
            <b style={{ color: "#fff" }}><span style={{ color: sideColor(t.direction) }}>{t.direction === "LONG" ? "↑" : "↓"} {t.direction}</span> {tk(t.symbol)}</b>
          </span>
        </a>
      ))}
    </div>
  );
}

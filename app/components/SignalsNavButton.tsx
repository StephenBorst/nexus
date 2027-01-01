// ◆ SIGNALS — the global bell on top of every DEX page. One request, GET /intel/bell (lab-api routes-bell.mjs, rules
// app/lib/signals.mjs v2): registered reads that just acted on their paper wallets lead, then stretched funding,
// trend and tracked-wallet tier moves; EVERY row carries its grade line (the exact rule's grade, its nearest graded
// relative named as such, or "Not graded"). Badges only genuinely NEW rows (stable ids marked "seen" in
// localStorage). Public + fail-soft; no wallet, no key.
//
// YOURS (2026-11-23, borst: "a your-alerts inbox in the bell first"): the wallet's own notifications (price alerts,
// calls graded/filled, agent trades, follows…), which no screen read before. Private: POST /notifications/:w with the
// Lab signature. It loads by itself only while that signature is already held (no prompt from a bell); otherwise one
// tap signs. Opening the tab marks the rows read (PUT …/read). Rules: app/lib/inbox.mjs (tested).
//
// NOTICES (2027-01-01): Orderly's delistings, listings and maintenance, which Trade no longer floats over the order
// form. Same rows as the card (the scaffold's own list), seen per device. Rules: app/lib/notices.mjs (tested).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { useNavigate } from "react-router-dom";
import { useAccount, useConfig } from "@orderly.network/hooks";
import { useScaffoldContext } from "@orderly.network/ui-scaffold";
import { noticeRows, unseenNotices } from "@/lib/notices.mjs";
import NoticeList from "@/components/NoticeList";
import { countUnseen } from "@/lib/signals.mjs";
import { C, SIGNAL } from "@/config/theme";
import PushAlertsPanel from "@/components/PushAlertsPanel";
import { cachedLabAuth, sendSigned, useLabWallet } from "@/hooks/useLabAuth";
import { bellTone, inboxRows, unreadCount, ago, INBOX_PREVIEW } from "@/lib/inbox.mjs";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { xShareHref } from "@/lib/xShare.mjs";
import { useEscapeKey } from "@/utils/a11y";
import { SideWords } from "@/components/SideWords";

type InboxRow = ReturnType<typeof inboxRows>[number];

const AGENT_API = "https://og.nexustradinglabs.com";
const SEEN_KEY = "nexus_signals_seen";
const NOTICES_KEY = "nexus_notices_seen"; // its own key: the signals list prunes by age, a standing notice must not relight
const TAB_NAMES = { yours: "Yours", signals: "Signals", notices: "Notices" } as const;
type Tab = keyof typeof TAB_NAMES;
const PRUNE_MS = 14 * 86400 * 1000;

interface Signal { id: string; kind: string; priority: number; ts: number; tab: string; title: string; detail: string; graded?: string; path?: string; }

const loadSeen = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(SEEN_KEY) || "{}"); } catch { return {}; } };
const saveSeen = (m: Record<string, number>) => { try { localStorage.setItem(SEEN_KEY, JSON.stringify(m)); } catch { /* private mode */ } };
const loadNoticesSeen = (): string[] => { try { const v = JSON.parse(localStorage.getItem(NOTICES_KEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
const saveNoticesSeen = (v: string[]) => { try { localStorage.setItem(NOTICES_KEY, JSON.stringify(v)); } catch { /* private mode */ } };

const KIND_LABEL: Record<string, string> = {
  READ: "Paper read",
  FADE_ALIGN: "Funding · Callers",
  DIVERGENCE: "Divergence",
  MOMENTUM: "Momentum",
  FUNDING: "Funding",
  TIER: "Wallet tier",
};

const REALIZED_TYPES = new Set(["call_resolved", "thesis_closed", "agent_trade"]);
const R_TOKEN_RE = /([+\u2212-]\d+(?:\.\d+)?R)\b/g;

function renderRealizedR(text: string) {
  const parts = text.split(R_TOKEN_RE);
  if (parts.length === 1) return <SideWords text={text} />;
  return parts.map((part, i) => {
    if (i % 2 === 1) {
      const pos = part.startsWith("+");
      return (
        <span key={i} style={{ color: pos ? C.pos : C.neg, fontWeight: 600, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
          {part}
        </span>
      );
    }
    return <SideWords key={i} text={part} />;
  });
}

export default function SignalsNavButton() {
  const [list, setList] = useState<Signal[]>([]);
  const [unseen, setUnseen] = useState(0);
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  // Phone alerts are per wallet (PushAlertsPanel); the signals list itself needs no wallet.
  const { state: accountState } = useAccount();
  const walletAddress = (accountState as { address?: string })?.address ?? null;
  const labWallet = useLabWallet();
  const labWalletRef = useRef(labWallet);
  labWalletRef.current = labWallet;
  const [tab, setTab] = useState<Tab>("signals");
  const announcements = useScaffoldContext()?.announcementState;
  const notices = useMemo(() => noticeRows(announcements?.tips), [announcements?.tips]);
  const [seenNotices, setSeenNotices] = useState(loadNoticesSeen);
  const newNotices = unseenNotices(notices, seenNotices);
  const apiBaseUrl = useConfig("apiBaseUrl");
  const brokerId = useConfig("brokerId");
  const [yoursExpanded, setYoursExpanded] = useState(false);
  const [mine, setMine] = useState<InboxRow[] | null>(null); // null = not read yet (needs the Lab signature)
  const [mineNote, setMineNote] = useState("");
  const [copied, setCopied] = useState("");
  const phone = useIsMobile(); // a dot on phones, the count badge from 768px up
  // What was new when the panel opened: opening marks rows seen at once, and on a phone the tab is the only place the number shows.
  const [fresh, setFresh] = useState({ yours: 0, signals: 0, notices: 0 });

  // Your notifications: only while the wallet's Lab signature is already held (never a prompt from the bell itself).
  const readMine = useCallback(async (explicit = false) => {
    if (!walletAddress) { setMine(null); return; }
    if (!explicit && !cachedLabAuth(walletAddress)) return;
    if (typeof document !== "undefined" && document.hidden && !explicit) return;
    const r = await sendSigned(`${AGENT_API}/notifications/${walletAddress.toLowerCase()}`, "POST", walletAddress, labWalletRef.current, {});
    if (!r) { if (explicit) setMineNote("No signature, so nothing was read."); return; }
    if (!r.ok) { setMineNote("Couldn’t read your alerts right now."); return; }
    const j = await r.json().catch(() => null);
    setMineNote("");
    setMine(inboxRows(Array.isArray(j) ? j : [], walletAddress));
  }, [walletAddress]);

  useEffect(() => {
    setMine(null); setMineNote(""); setYoursExpanded(false);
    readMine();
    const id = setInterval(() => readMine(), 120_000);
    return () => clearInterval(id);
  }, [readMine]);

  const unreadMine = unreadCount(mine || []);
  // Opening the tab marks your rows read (signature already held: the rows were read with it).
  const markMineRead = useCallback(async () => {
    if (!walletAddress || !mine || !unreadCount(mine) || !cachedLabAuth(walletAddress)) return;
    setMine((m) => (m ? m.map((r) => ({ ...r, unread: false })) : m));
    await sendSigned(`${AGENT_API}/notifications/${walletAddress.toLowerCase()}/read`, "PUT", walletAddress, labWalletRef.current, {}).catch(() => null);
  }, [walletAddress, mine]);

  const refresh = useCallback(async () => {
    if (typeof document !== "undefined" && document.hidden) return;
    try {
      const bell = await sharedJson(`${AGENT_API}/intel/bell`).catch(() => null);
      if (!bell || !Array.isArray(bell.list)) return; // keep the last list
      const built = bell.list as Signal[];
      setList(built);
      setUnseen(countUnseen(built, loadSeen()));
    } catch { /* fail-soft — keep the last list */ }
  }, []);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 120_000); // gentle — public data, visibility-gated
    const onVis = () => refresh();
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", onVis); };
  }, [refresh]);

  // Mark everything currently shown as seen (clears the badge). Pruned on write.
  const markAllSeen = useCallback(() => {
    const now = Date.now();
    const seen = loadSeen();
    for (const s of list) seen[s.id] = now;
    for (const k of Object.keys(seen)) if (now - seen[k] > PRUNE_MS) delete seen[k];
    saveSeen(seen);
    setUnseen(0);
  }, [list]);

  const markNoticesSeen = useCallback(() => {
    const next = [...new Set([...notices.map((n) => n.key), ...loadNoticesSeen()])].slice(0, 50);
    saveNoticesSeen(next);
    setSeenNotices(next);
  }, [notices]);
  const markSeen = (t: Tab) => { if (t === "signals") markAllSeen(); else if (t === "notices") markNoticesSeen(); else markMineRead(); };

  const toggle = () => setOpen((o) => {
    const n = !o;
    if (n) {
      setYoursExpanded(false);
      // Open on Yours when something of yours is unread, else on a new notice; a list is marked seen only when it's shown.
      const t: Tab = unreadMine > 0 ? "yours" : newNotices > 0 ? "notices" : "signals";
      setTab(t);
      setFresh({ yours: unreadMine, signals: unseen, notices: newNotices });
      markSeen(t);
    }
    return n;
  });
  const pickTab = (t: Tab) => { setTab(t); markSeen(t); };
  const badge = unseen + unreadMine + newNotices;
  const tone = bellTone({ yours: unreadMine, signals: unseen + newNotices });

  // Reset the Yours expansion whenever the panel closes so reopening always shows the latest 10.
  useEffect(() => {
    if (!open) setYoursExpanded(false);
  }, [open]);

  // Close on Escape or outside click.
  useEscapeKey(() => setOpen(false), open);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (rootRef.current && !rootRef.current.contains(t) && (!panelRef.current || !panelRef.current.contains(t))) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const go = (s: Signal) => {
    setOpen(false);
    if (s.path) { navigate(s.path); return; }
    const tab = s.tab === "intel" ? "boards" : s.tab; // market rows (funding, movers): the board, not Proof
    try { window.dispatchEvent(new CustomEvent("nexus:lab-tab", { detail: { tab } })); } catch { /* ignore */ }
    navigate(`/lab?tab=${tab}`);
  };

  return (
    <div ref={rootRef} style={{ position: "relative", display: "inline-flex", flexShrink: 0 }}>
      <button
        type="button"
        className="nx-nav-bell"
        data-open={open ? "true" : undefined}
        onClick={toggle}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={badge > 0 ? `Alerts and signals, ${badge} new` : "Alerts and signals"}
        aria-label={badge > 0 ? `Alerts and signals, ${badge} new` : "Alerts and signals"}
        style={{ appearance: "none", WebkitAppearance: "none", position: "relative", zIndex: open ? 9501 : undefined, display: "inline-flex", alignItems: "center", justifyContent: "center", width: phone ? 44 : 32, height: phone ? 44 : 32, borderRadius: 9999, background: open ? "rgba(255,255,255,0.09)" : "none", border: "none", cursor: "pointer", color: open ? C.text.bright : "var(--oui-color-base-contrast-54, #d4d4d8)", padding: phone ? "0 0 0 18px" : 0 }}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.7 21a2 2 0 0 1-3.4 0" />
        </svg>
        {phone && tone && <span className="nx-nav-dot" data-tone={tone} aria-hidden="true" />}
        {!phone && badge > 0 && (
          <span style={{ position: "absolute", top: -2, right: -2, minWidth: 15, height: 15, padding: "0 4px", borderRadius: 8, background: C.accent, color: C.canvas, fontFamily: "var(--nx-font-mono)", fontSize: 9, fontWeight: "bold", lineHeight: "15px", textAlign: "center", boxSizing: "border-box", fontVariantNumeric: "tabular-nums" }}>
            {badge > 9 ? "9+" : badge}
          </span>
        )}
      </button>

      {open && createPortal(
        <>
          <div className="nx-bell-backdrop" aria-hidden="true" onClick={() => setOpen(false)} />
          {/* Portaled to body so the panel escapes the mobile header's z-10 stacking context and always covers the floating Ask button. */}
          <div ref={panelRef} data-nx-bell-panel="true" role="dialog" aria-label="Alerts and signals" className="nx-fade-in" style={{ position: "fixed" }}>
            <div className="nx-bell-head">
              <div role="tablist" aria-label="Alert categories" className="nx-seg nx-bell-seg">
                {(Object.keys(TAB_NAMES) as Tab[]).map((t) => {
                  const on = tab === t;
                  const n = Math.max(t === "yours" ? unreadMine : t === "notices" ? newNotices : unseen, phone ? fresh[t] : 0);
                  return (
                    <button key={t} type="button" role="tab" aria-selected={on} className="nx-seg-item" onClick={() => pickTab(t)}>
                      <span>{TAB_NAMES[t]}</span>
                      {n > 0 && <span className="nx-bell-count">{n > 99 ? "99+" : n}</span>}
                    </button>
                  );
                })}
              </div>
              <button type="button" className="nx-bell-close" aria-label="Close alerts" onClick={() => setOpen(false)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
            </div>
            <div className="nx-bell-scroll">
              {tab === "notices" ? (
                <NoticeList rows={notices} status={announcements?.status} apiBaseUrl={apiBaseUrl} brokerId={brokerId} />
              ) : tab === "yours" ? (
                !walletAddress ? (
                  <div className="nx-bell-empty">
                    Connect a wallet to see your alerts: price alerts you set, your calls when they fill or settle, your agent’s trades.
                  </div>
                ) : mine == null ? (
                  <div style={{ padding: "18px 15px" }}>
                    <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12.5, color: C.text.fog, lineHeight: 1.55, marginBottom: 12 }}>
                      Your alerts are private. Sign once with this wallet (valid a day, moves nothing) to read them here.
                    </div>
                    <button type="button" className="nx-pill-silver nx-bell-action" onClick={() => readMine(true)} style={{ appearance: "none", color: C.text.bright, cursor: "pointer", fontWeight: 600 }}>Show my alerts</button>
                    {mineNote && <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12, color: C.text.muted, marginTop: 10 }}>{mineNote}</div>}
                  </div>
                ) : mine.length === 0 ? (
                  <div className="nx-bell-empty">
                    Nothing yet. Set a price alert in any coin’s panel, or post a call: fills, results and alerts land here.
                  </div>
                ) : (
                  <>
                    {(yoursExpanded ? mine : mine.slice(0, INBOX_PREVIEW)).map((r) => {
                      const body = REALIZED_TYPES.has(r.type) ? renderRealizedR(r.message) : r.message;
                      return (
                        <div key={r.id} className="nx-bell-row" data-unread={r.unread ? "true" : undefined}>
                          <div className="nx-bell-meta">
                            <span className="nx-bell-kind" style={{ color: r.unread ? C.text.bright : C.text.muted }}>
                              {r.unread && <span className="nx-bell-dot" style={{ background: C.accent }} aria-hidden="true" />}
                              <SideWords text={r.label} />
                            </span>
                            <span className="nx-bell-time">{ago(r.at)}</span>
                          </div>
                          {r.href ? (
                            <button type="button" onClick={() => { setOpen(false); navigate(r.href as string); }}
                              style={{ appearance: "none", display: "block", width: "100%", textAlign: "left", background: "none", border: "none", padding: 0, minHeight: phone ? 44 : undefined, cursor: "pointer", fontFamily: "var(--nx-font-ui)", fontSize: 13, fontWeight: 500, color: C.text.bright, lineHeight: 1.45 }}><SideWords text={body} /></button>
                          ) : (
                            <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 13, fontWeight: 500, color: C.text.bright, lineHeight: 1.45 }}><SideWords text={body} /></div>
                          )}
                          {r.share && (
                            <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                              <button type="button" className="nx-pill-dark nx-bell-action" onClick={() => window.open(xShareHref(r.share!.text, r.share!.url), "_blank", "noopener")}>Share on 𝕏</button>
                              <button type="button" className="nx-pill-dark nx-bell-action" style={{ color: copied === r.id ? C.text.bright : C.text.fog }} onClick={async () => { try { await navigator.clipboard.writeText(r.share!.url); setCopied(r.id); } catch { /* clipboard blocked */ } }}>{copied === r.id ? "Copied" : "Copy link"}</button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {mine.length > INBOX_PREVIEW && (
                      <button
                        type="button"
                        className="nx-bell-more"
                        aria-expanded={yoursExpanded}
                        onClick={() => setYoursExpanded((v) => !v)}
                      >
                        {yoursExpanded ? "Show less" : `Show older alerts (${mine.length - INBOX_PREVIEW})`}
                      </button>
                    )}
                  </>
                )
              ) : list.length === 0 ? (
                <div className="nx-bell-empty" style={{ textAlign: "center", color: C.text.muted }}>
                  Quiet tape. No strategy acted, no stretched funding and no tier moves right now.
                </div>
              ) : (
                list.map((s) => (
                  <button key={s.id} type="button" className="nx-bell-row" onClick={() => go(s)}>
                    <div className="nx-bell-meta">
                      <span className="nx-bell-kind" style={{ color: s.kind === "READ" ? C.text.bright : s.kind === "DIVERGENCE" ? SIGNAL.watch : C.text.muted }}>
                        {s.kind === "READ" && <span className="nx-bell-dot" style={{ background: C.accent }} aria-hidden="true" />}
                        {s.kind === "DIVERGENCE" && <span className="nx-bell-dot" style={{ background: SIGNAL.watch }} aria-hidden="true" />}
                        {KIND_LABEL[s.kind] ?? s.kind}
                      </span>
                      {s.ts > 0 && <span className="nx-bell-time">{ago(s.ts)}</span>}
                    </div>
                    <div className="nx-bell-title"><SideWords text={s.kind === "READ" ? renderRealizedR(s.title) : s.title} /></div>
                    {s.detail && <div className="nx-bell-body"><SideWords text={s.detail} /></div>}
                    {s.graded && <div className="nx-bell-grade"><SideWords text={s.graded} /></div>}
                  </button>
                ))
              )}
              {tab === "signals" && <div className="nx-bell-footer">Strategies first. The rest are inputs. Every strategy’s whole record is on Proof.</div>}
              <PushAlertsPanel wallet={walletAddress} />
            </div>
          </div>
        </>,
        document.body
      )}
    </div>
  );
}

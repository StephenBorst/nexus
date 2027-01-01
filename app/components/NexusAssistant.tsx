/**
 * NexusAssistant — floating AI copilot (v1).
 *
 * BYOK, client-side only: the user brings their own Anthropic/OpenAI key, stored
 * in localStorage; the browser calls the provider directly (key never hits a
 * Nexus server). Injects live session context (page, theses, agent, wallet) so
 * it's a Nexus-native copilot, not a generic chatbot. Free with BYOK; hosted
 * inference (pay in $NEXUS / USDC) is a later iteration.
 */

import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { assistantLive } from "@/lib/deferredMount.mjs";
import { useLocation, useNavigate } from "react-router-dom";
import { useAccount, usePrivateQuery, usePositionStream } from "@orderly.network/hooks";
import { useRiskDesk } from "@/hooks/useRiskDesk";
import { usageLine } from "@/lib/anthropicTurn.mjs";
import { useLabStorage } from "@/hooks/useLabStorage";
import { computeEdge } from "@/config/edge";
import { tiltRead, sessionEdge, overtradingRead, sizingRead } from "@/lib/behavioral.mjs";
import { bareTicker } from "@/utils/utils";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { useScreen } from "@orderly.network/ui";
import { useBannerHeight, useBannerReach } from "@/hooks/useBannerHeight";
import { useTypingFocus } from "@/hooks/useTypingFocus";
import { useOverlayLock } from "@/hooks/useOverlayLock";
import { useScrollDownHide } from "@/hooks/useScrollDownHide";
import { launcherPlacement } from "@/lib/launcherRules.mjs";
import { useTradeMode } from "@/hooks/useTradeMode";
import { useSubscription } from "@/hooks/useSubscription";
import { useLabWallet } from "@/hooks/useLabAuth";
import {
  PROVIDERS, LS_PROVIDER, LS_MODEL, LS_KEY, LS_HOSTED_MODEL, SYSTEM_PROMPT,
  HOSTED_TIERS, loadHostedModel,
  buildContextBlock, runChatStream, listModels, getHostedAccess, type ProviderId, type ChatMsg,
} from "@/config/assistant";
import { pressKey } from "@/utils/a11y";
import { teaserAllowed, TEASER_KEY, TEASER_MS } from "@/lib/teaser.mjs";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { regimeContextLine } from "@/lib/copilotLive.mjs";
import { agentStarters, startersFor } from "@/lib/copilotStarters.mjs";
import { asksForAgent, draftAgent, draftLine, isDraft } from "@/lib/agentDraft.mjs";
import { AgentDraftCard, type AgentDraft } from "./AgentDraftCard";
import { Settings as LxSettings, X as LxX } from "lucide-react";

const ForkSheet = lazy(() => import("./ForkSheet")); // the same sheet as /proof, opened on the draft

function pickDefaultModel(provider: ProviderId, ids: string[]): string {
  if (provider === "anthropic") return ids.find((i) => /sonnet/.test(i)) || ids.find((i) => /opus/.test(i)) || ids[0];
  return ids.find((i) => i === "gpt-4o") || ids.find((i) => /^gpt-4/.test(i)) || ids[0];
}

const AGENT_API = "https://og.nexustradinglabs.com";
const mono = "var(--nx-font-mono)";
const GREEN = "#ededf0";
// The floating Ask pill's box (.nx-ask-float in index.css), for the drag clamps.
const LAUNCHER_W = 76;
const LAUNCHER_H = 36;

type DisplayMsg = ChatMsg & { tools?: string[]; usage?: string | null; draft?: AgentDraft };

// Load the stored model for a provider. Reject dead "-latest" aliases (404) and
// cross-provider ids (e.g. a Claude model stored under OpenAI) → default.
function loadModel(p: ProviderId): string {
  const stored = typeof window !== "undefined" ? window.localStorage.getItem(LS_MODEL(p)) : null;
  if (!stored || /-latest$/.test(stored)) return PROVIDERS[p].defaultModel;
  const matchesFamily = p === "anthropic" ? /^claude/i.test(stored) : /^(gpt|o\d|chatgpt)/i.test(stored);
  return matchesFamily ? stored : PROVIDERS[p].defaultModel;
}

const CHAT_KEY = "nexus_ai_chat";
const CHAT_CAP = 40; // keep the last N messages
function loadChat(): DisplayMsg[] {
  try { const r = window.localStorage.getItem(CHAT_KEY); return r ? JSON.parse(r) : []; } catch { return []; }
}

// Minimal markdown renderer (no dep): **bold**, `code`, bullet lists, and
// #/##/### headers — enough polish for the narrow terminal panel.
function inline(text: string): React.ReactNode {
  // Order matters: match **bold** before *italic*.
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g).map((p, i) => {
    if (p.startsWith("**") && p.endsWith("**")) return <b key={i} style={{ color: "#fff" }}>{p.slice(2, -2)}</b>;
    if (p.startsWith("*") && p.endsWith("*")) return <i key={i} style={{ color: "#d4d4d8" }}>{p.slice(1, -1)}</i>;
    if (p.startsWith("`") && p.endsWith("`")) return <code key={i} style={{ color: "#ededf0", background: "#121417", padding: "0 3px", borderRadius: 2 }}>{p.slice(1, -1)}</code>;
    return p;
  });
}
const isTableSep = (l: string) => /\|/.test(l) && /^[\s:|-]+$/.test(l.trim()) && l.includes("-");
const splitRow = (l: string) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

function renderRich(text: string): React.ReactNode {
  const lines = text.split("\n");
  const out: React.ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trimEnd();

    // Table: header row + separator row + body rows.
    if (t.includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const header = splitRow(t);
      const rows: string[][] = [];
      let j = i + 2;
      while (j < lines.length && lines[j].includes("|")) { rows.push(splitRow(lines[j])); j++; }
      out.push(
        <table key={i} style={{ borderCollapse: "collapse", margin: "4px 0", fontSize: 10 }}>
          <thead><tr>{header.map((h, k) => (
            <th key={k} style={{ textAlign: "left", color: "#a1a1aa", borderBottom: "1px solid #232327", padding: "2px 8px 2px 0", fontWeight: "bold" }}>{inline(h)}</th>
          ))}</tr></thead>
          <tbody>{rows.map((r, ri) => (
            <tr key={ri}>{r.map((c, ci) => (
              <td key={ci} style={{ padding: "2px 8px 2px 0", color: "#d4d4d8", verticalAlign: "top" }}>{inline(c)}</td>
            ))}</tr>
          ))}</tbody>
        </table>
      );
      i = j - 1;
      continue;
    }

    if (t.trim() === "") { out.push(<div key={i} style={{ height: 5 }} />); continue; }
    const hdr = t.match(/^(#{1,3})\s+(.*)/);
    if (hdr) { out.push(<div key={i} style={{ color: "#fff", fontWeight: "bold", marginTop: 4 }}>{inline(hdr[2])}</div>); continue; }
    const bullet = t.match(/^\s*[-*•]\s+(.*)/);
    if (bullet) { out.push(
      <div key={i} style={{ display: "flex", gap: 6 }}>
        <span style={{ color: GREEN }}>•</span>
        <span>{inline(bullet[1])}</span>
      </div>
    ); continue; }
    out.push(<div key={i}>{inline(t)}</div>);
  }
  return out;
}

export default function NexusAssistant() {
  const { state: acct } = useAccount();
  const walletAddress = (acct as { address?: string })?.address ?? null;
  const { isPro } = useSubscription(walletAddress);
  const labWallet = useLabWallet(); // the connected wallet's provider (WalletConnect / the app / an extension)
  const [useHosted, setUseHosted] = useState(() => typeof window !== "undefined" && window.localStorage.getItem("nexus_ai_hosted") === "1");
  const setHosted = (v: boolean) => { setUseHosted(v); try { window.localStorage.setItem("nexus_ai_hosted", v ? "1" : "0"); } catch { /* ignore */ } };
  // Hosted (PRO) model tier — which model our proxy runs (each has its own daily cap).
  const [hostedModel, setHostedModel] = useState<string>(() => loadHostedModel());
  const chooseHostedModel = (m: string) => { setHostedModel(m); try { window.localStorage.setItem(LS_HOSTED_MODEL, m); } catch { /* ignore */ } };
  const { theses } = useLabStorage(walletAddress);
  // ⚠️ Do NOT use usePrivateQuery("/v1/positions") here — it shares the SWR key the
  // SDK's own account/collateral pipeline owns, and a competing config poisons it
  // (blanks Total value / buying power, stalls Enable Trading). Join the SDK's shared
  // position stream instead so we read the same managed data without conflict.
  const [posStream] = usePositionStream();
  const { desk: riskDeskRead } = useRiskDesk();
  const { data: histData } = usePrivateQuery("/v1/position_history?limit=500", { revalidateOnFocus: false });
  const location = useLocation();

  // Realized-performance summary from closed trades (same source as the Lab).
  const performance = useMemo(() => {
    const rows = Array.isArray(histData) ? histData : ((histData as { rows?: unknown[] })?.rows ?? []);
    const trades = (rows as Record<string, unknown>[])
      .filter((o) => o.position_status === "closed")
      .map((o) => ({ symbol: String(o.symbol ?? ""), pnl: parseFloat(String(o.realized_pnl ?? 0)), side: String(o.side ?? "") }));
    if (!trades.length) return null;
    const wins = trades.filter((t) => t.pnl > 0).length;
    const losses = trades.filter((t) => t.pnl < 0).length;
    const totalPnl = trades.reduce((s, t) => s + t.pnl, 0);
    const best = trades.reduce<{ symbol: string; pnl: number } | null>((a, t) => (!a || t.pnl > a.pnl ? t : a), null);
    const worst = trades.reduce<{ symbol: string; pnl: number } | null>((a, t) => (!a || t.pnl < a.pnl ? t : a), null);
    const bySym: Record<string, { trades: number; pnl: number }> = {};
    for (const t of trades) {
      const k = bareTicker(t.symbol);
      bySym[k] = bySym[k] || { trades: 0, pnl: 0 };
      bySym[k].trades += 1; bySym[k].pnl += t.pnl;
    }
    const clean = (s: string) => bareTicker(s);
    return {
      closed_trades: trades.length, wins, losses,
      win_rate_pct: wins + losses ? Math.round((wins / (wins + losses)) * 100) : null,
      total_pnl: +totalPnl.toFixed(2),
      best_trade: best ? { symbol: clean(best.symbol), pnl: +best.pnl.toFixed(2) } : null,
      worst_trade: worst ? { symbol: clean(worst.symbol), pnl: +worst.pnl.toFixed(2) } : null,
      by_symbol: Object.entries(bySym).map(([s, v]) => ({ symbol: s, trades: v.trades, pnl: +v.pnl.toFixed(2) })).sort((a, b) => b.trades - a.trades).slice(0, 8),
      // Personalized edge readout (per-symbol win rate + long/short) for get_my_edge.
      edge: computeEdge(trades),
    };
  }, [histData]);

  // The behavioral half — tilt/session/overtrading/sizing from the user's own sequenced
  // fills, computed here (the assistant holds the history) so get_operator_profile can
  // hand the AI the SAME reads the Lab's Operator Profile + Briefing show. Field mapping
  // mirrors the Lab's processedTrades (close_timestamp, abs(closed_position_qty × avg_close_price)).
  const behavioral = useMemo(() => {
    const rows = Array.isArray(histData) ? histData : ((histData as { rows?: unknown[] })?.rows ?? []);
    const closed = (rows as Record<string, unknown>[]).filter((o) => o.position_status === "closed");
    if (!closed.length) return null;
    const seq = closed.map((o) => ({ pnl: parseFloat(String(o.realized_pnl ?? 0)), timestamp: Number(o.close_timestamp ?? 0) }));
    const sized = closed.map((o) => ({
      pnl: parseFloat(String(o.realized_pnl ?? 0)),
      timestamp: Number(o.close_timestamp ?? 0),
      size: Math.abs(parseFloat(String(o.closed_position_qty ?? 0))) * Math.abs(parseFloat(String(o.avg_close_price ?? 0))),
    }));
    return { tilt: tiltRead(seq), session: sessionEdge(seq), overtrading: overtradingRead(seq), sizing: sizingRead(sized) };
  }, [histData]);
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const { isMobile: phonePage } = useScreen(); // Orderly's phone Trade page also draws on tablets
  // Orderly's announcements card height (0 when hidden). On phones the card is a
  // fixed bottom banner; the launcher and the compact panel sit above it.
  const bannerH = useBannerHeight();
  const bannerReach = useBannerReach();

  const [open, setOpen] = useState(false);
  // A drafted agent under review: the fork sheet takes over from the panel, which stays one tap away with the chat kept.
  const [review, setReview] = useState<{ read: string; picks: Extract<AgentDraft, { ok: true }>["picks"] } | null>(null);
  const reviewSheet = review && <Suspense fallback={null}><ForkSheet read={review.read} initial={review.picks} onClose={() => setReview(null)} /></Suspense>;
  // Phones (borst 2026-12-06, revised 2026-12-07, 2026-12-21): the launcher is hidden outright on Trade and an open Spot token
  // (order book there), and a compact floating button inset from the edge everywhere else (launcherRules.mjs). Two things hide it
  // on a phone, and only on a phone: a focused text field (the keyboard lifts fixed controls onto the field being typed in) and a
  // downward scroll (it sat on Proof rows, Arena's Quickstart code, X-Ray content and Feed's Autocopy button). Any upward scroll,
  // or the top of the page, brings it straight back. The scroll rule is per scroll container (useScrollDownHide.ts), because the
  // first scroll-hide (2026-12-06) jittered on Orderly's nested scrollers. Desktop's orb never hides.
  const placement = launcherPlacement({ pathname: location.pathname, isMobile, phonePage, pro: useTradeMode() === "pro" });
  // A phone in "Desktop site" mode reports a desktop innerWidth, so useIsMobile()
  // is false and we'd render the fixed-height desktop panel — which overflows the
  // small visible viewport and hides the input. screen.width is the PHYSICAL device
  // width (unaffected by desktop-site zoom), so it detects a real phone regardless.
  // Lives up here (not beside the panel) because the panel-drag hooks below run
  // before the `if (!open)` early return and need `compact`.
  const isPhone = typeof window !== "undefined" && Math.min(window.screen?.width ?? 9999, window.screen?.height ?? 9999) < 768;
  const compact = isMobile || isPhone;
  const panelW = compact ? "100vw" : 400;
  const panelH = compact ? "80dvh" : 560;
  const typing = useTypingFocus(isMobile && !open);
  const scrollHidden = useScrollDownHide(isMobile && !open);
  useOverlayLock(open);
  const orbHidden = typing || scrollHidden;
  const reduceMotion = typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const [view, setView] = useState<"chat" | "settings">("chat");
  // First-run discovery: pulse + one-time tooltip until the panel is first opened.
  const [seen, setSeen] = useState(() => typeof window !== "undefined" && window.localStorage.getItem("nexus_ai_seen") === "1");
  const openPanel = () => {
    setOpen(true);
    if (!seen) { setSeen(true); try { window.localStorage.setItem("nexus_ai_seen", "1"); } catch { /* ignore */ } }
  };

  // Let other surfaces (e.g. the Market Intel "Why?" chip) open the copilot and
  // ask a question directly — dispatch `nexus:assistant-ask` with { prompt }.
  // send() is re-created each render, so route through a ref to always hit the
  // latest closure. (send is a hoisted function declaration below.)
  const sendRef = useRef<(t?: string) => void>(() => {});
  sendRef.current = (t?: string) => { void send(t); };
  const seedRef = useRef<(t?: string) => void>(() => {});
  seedRef.current = (t?: string) => { if (t) setInput(t); };
  useEffect(() => {
    const ask = (prompt: unknown) => {
      if (!prompt || typeof prompt !== "string") return;
      openPanel();
      setTimeout(() => sendRef.current(prompt), 60); // let the panel mount, then ask
    };
    const seed = (text: unknown) => {
      if (!text || typeof text !== "string") return;
      openPanel();
      setView("chat");
      setTimeout(() => seedRef.current(text), 40);
    };
    const onAsk = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (typeof d?.seed === "string" && d.seed) { seed(d.seed); return; }
      ask(d?.prompt);
    };
    // No prompt: just open the panel (the Lab header's "Ask ◆" button, where the floating launcher is hidden).
    const onOpen = () => openPanel();
    window.addEventListener("nexus:assistant-ask", onAsk as EventListener);
    window.addEventListener("nexus:assistant-open", onOpen);
    // An ask / open that landed before this panel mounted (App mounts it after first paint; deferredMount.mjs parked it).
    const parked = assistantLive(window, true);
    if (parked?.kind === "seed") seed(parked.seed);
    else if (parked?.kind === "ask") ask(parked.prompt);
    else if (parked?.kind === "open") onOpen();
    return () => {
      assistantLive(window, false);
      window.removeEventListener("nexus:assistant-ask", onAsk as EventListener);
      window.removeEventListener("nexus:assistant-open", onOpen);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── One shared anchor for the launcher dot and the open panel ──
  // The dot and the panel used to track separate positions (nexus_ai_pos for
  // the dot, nexus_ai_panel_pos for the panel) and drifted apart, so they
  // opened/closed in different spots. Now there is one anchor: the dot's
  // top-left px, persisted under nexus_ai_anchor. The panel opens anchored
  // to it (its bottom-right corner sits on the dot) and dragging the panel
  // writes it back, so closing leaves the dot where the panel was.
  // Migration: adopt the panel position if one was saved, else the dot's,
  // then never read the old keys again.
  const ANCHOR_KEY = "nexus_ai_anchor";
  const loadAnchor = (): { x: number; y: number } | null => {
    if (typeof window === "undefined") return null;
    try {
      const read = (key: string) => {
        const raw = window.localStorage.getItem(key);
        if (!raw) return null;
        const p = JSON.parse(raw);
        return typeof p?.x === "number" && typeof p?.y === "number" ? { x: p.x, y: p.y } : null;
      };
      const saved = read(ANCHOR_KEY) ?? read("nexus_ai_panel_pos") ?? read("nexus_ai_pos");
      if (saved) {
        // Clamp a position saved on a wider screen back into the current
        // viewport — otherwise a desktop-dragged dot loads off-screen on mobile.
        const w = LAUNCHER_W, h = LAUNCHER_H;
        return {
          x: Math.min(Math.max(0, saved.x), Math.max(0, window.innerWidth - w)),
          y: Math.min(Math.max(0, saved.y), Math.max(0, window.innerHeight - h)),
        };
      }
    } catch { /* ignore */ }
    return null;
  };
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(loadAnchor);
  const saveAnchor = (a: { x: number; y: number }) => {
    setAnchor(a);
    try { window.localStorage.setItem(ANCHOR_KEY, JSON.stringify(a)); } catch { /* ignore */ }
  };
  // Persist a migrated anchor once so the old keys are never read again.
  const anchorRef = useRef(anchor);
  useEffect(() => {
    try {
      if (!window.localStorage.getItem(ANCHOR_KEY) && anchorRef.current) {
        window.localStorage.setItem(ANCHOR_KEY, JSON.stringify(anchorRef.current));
      }
    } catch { /* ignore */ }
  }, []);
  // The viewport the anchor math derives from, kept fresh by the resize
  // effects below (a render alone cannot see a window shrink).
  const [viewport, setViewport] = useState(() => typeof window === "undefined" ? { w: 0, h: 0 } : { w: window.innerWidth, h: window.innerHeight });
  const setViewportFresh = () => setViewport((v) => {
    const w = window.innerWidth, h = window.innerHeight;
    return v.w === w && v.h === h ? v : { w, h };
  });
  // The "✦ Meet Nexus" teaser (borst 2026-12-05: it covered the bottom-right column on /proof, Intel, Smart Money and the
  // Feed on a phone). Never on a phone: the viewport check misses a phone in "Desktop site" mode (or a wide phone), so the
  // PHYSICAL screen decides too (`teaserAllowed`, app/lib/teaser.mjs). And once per device: it shows on one page load for
  // at most TEASER_MS, then never again, opened or not.
  const [teased] = useState(() => { try { return window.localStorage.getItem(TEASER_KEY) === "1"; } catch { return false; } });
  const [teaseOver, setTeaseOver] = useState(false);
  const showTeaser = teaserAllowed({ seen, teased, teaseOver, dragged: !!anchor, isMobile: isMobile || placement === "foot",
    screenW: typeof window !== "undefined" ? window.screen?.width : undefined, screenH: typeof window !== "undefined" ? window.screen?.height : undefined });
  useEffect(() => {
    if (!showTeaser) return;
    try { window.localStorage.setItem(TEASER_KEY, "1"); } catch { /* shown this load only */ }
    const t = setTimeout(() => setTeaseOver(true), TEASER_MS);
    return () => clearTimeout(t);
  }, [showTeaser]);
  const launcherRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef({ sx: 0, sy: 0, ox: 0, oy: 0, moved: false, active: false, lx: 0, ly: 0 });

  const onLauncherDown = (e: React.PointerEvent) => {
    const el = launcherRef.current; if (!el) return;
    const r = el.getBoundingClientRect();
    dragRef.current = { sx: e.clientX, sy: e.clientY, ox: r.left, oy: r.top, moved: false, active: true, lx: r.left, ly: r.top };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onLauncherMove = (e: React.PointerEvent) => {
    const d = dragRef.current; if (!d.active) return;
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 4) return; // tap threshold. Below this it's a click
    d.moved = true;
    const el = launcherRef.current;
    const w = el?.offsetWidth ?? LAUNCHER_W, h = el?.offsetHeight ?? LAUNCHER_H;
    const nx = Math.min(Math.max(0, d.ox + dx), window.innerWidth - w);
    const ny = Math.min(Math.max(0, d.oy + dy), window.innerHeight - h - (isMobile ? bannerH : 0));
    d.lx = nx; d.ly = ny;
    setAnchor({ x: nx, y: ny });
  };
  const onLauncherUp = (e: React.PointerEvent) => {
    const d = dragRef.current; if (!d.active) return;
    d.active = false;
    (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
    if (d.moved) { saveAnchor({ x: d.lx, y: d.ly }); }
    else { openPanel(); } // it was a tap, not a drag
  };
  // Keep the shared anchor on-screen if the window shrinks (the dot and the
  // panel both derive from it, so one clamp covers both). On phones the clamp
  // also keeps the dot above Orderly's announcements banner while it's visible.
  useEffect(() => {
    if (!anchor) return;
    const clamp = () => {
      setViewportFresh();
      const el = launcherRef.current;
      const w = el?.offsetWidth ?? LAUNCHER_W, h = el?.offsetHeight ?? LAUNCHER_H;
      setAnchor((p) => {
        if (!p) return p;
        const nx = Math.min(Math.max(0, p.x), window.innerWidth - w);
        const ny = Math.min(Math.max(0, p.y), window.innerHeight - h - (isMobile ? bannerH : 0));
        return nx === p.x && ny === p.y ? p : { x: nx, y: ny };
      });
    };
    clamp(); // clamp immediately too. Mount/orientation change fires no resize event
    window.addEventListener("resize", clamp);
    return () => window.removeEventListener("resize", clamp);
  }, [anchor, bannerH, isMobile]);

  // ── Draggable chat panel (desktop only) ──
  // The open panel drags by its header bar and shares the launcher's anchor:
  // it opens with its bottom-right corner sitting on the dot (clamped into
  // the viewport), and dragging it writes the anchor back, so closing leaves
  // the dot where the panel was. The dragged position is in-memory only —
  // the anchor is the single persisted position. Phones/narrow screens stay
  // docked as-is, so this never interferes with touch scrolling.
  const PANEL_W = 400, PANEL_H = 560, DOT = 52;
  // Panel top-left for a dot anchor: the panel grows up-left from the dot,
  // its bottom-right corner on the dot's bottom-right corner.
  const panelPosFromAnchor = (a: { x: number; y: number } | null): { x: number; y: number } | null => {
    if (!a || viewport.w === 0) return null;
    return {
      x: Math.min(Math.max(0, a.x + DOT - PANEL_W), Math.max(0, viewport.w - PANEL_W)),
      y: Math.min(Math.max(0, a.y + DOT - PANEL_H), Math.max(0, viewport.h - PANEL_H)),
    };
  };
  // Inverse: the dot lands on the panel's bottom-right corner, so reopening
  // puts the panel back exactly where it was dragged to.
  const anchorFromPanel = (p: { x: number; y: number }): { x: number; y: number } => ({
    x: Math.min(Math.max(0, p.x + PANEL_W - DOT), Math.max(0, viewport.w - DOT)),
    y: Math.min(Math.max(0, p.y + PANEL_H - DOT), Math.max(0, viewport.h - DOT)),
  });
  const [panelDragPos, setPanelDragPos] = useState<{ x: number; y: number } | null>(null);
  // The rendered panel position: a live drag wins, else the anchor-derived
  // spot. Memoized so the resize effect below only re-runs when it moves.
  const panelPos = useMemo(() => panelDragPos ?? panelPosFromAnchor(anchor), [panelDragPos, anchor, viewport]);
  // Cleared on close so the next open re-derives from the (possibly moved) anchor.
  useEffect(() => { if (!open) setPanelDragPos(null); }, [open]);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelDragRef = useRef({ sx: 0, sy: 0, ox: 0, oy: 0, moved: false, active: false, lx: 0, ly: 0 });

  const onPanelHeaderDown = (e: React.PointerEvent) => {
    if (compact) return;
    // Header buttons (settings, new chat, close) keep their clicks — a drag
    // only starts on the bare header bar.
    if ((e.target as HTMLElement).closest("button")) return;
    const el = panelRef.current; if (!el) return;
    const r = el.getBoundingClientRect();
    panelDragRef.current = { sx: e.clientX, sy: e.clientY, ox: r.left, oy: r.top, moved: false, active: true, lx: r.left, ly: r.top };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPanelHeaderMove = (e: React.PointerEvent) => {
    const d = panelDragRef.current; if (!d.active) return;
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 4) return; // below this it's a click, not a drag
    d.moved = true;
    const el = panelRef.current;
    const w = el?.offsetWidth ?? 400, h = el?.offsetHeight ?? 560;
    const nx = Math.min(Math.max(0, d.ox + dx), window.innerWidth - w);
    const ny = Math.min(Math.max(0, d.oy + dy), window.innerHeight - h);
    d.lx = nx; d.ly = ny;
    setPanelDragPos({ x: nx, y: ny });
  };
  const onPanelHeaderUp = (e: React.PointerEvent) => {
    const d = panelDragRef.current; if (!d.active) return;
    d.active = false;
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    // A drag writes the shared anchor back (dot lands on the panel's
    // bottom-right corner), so closing leaves the dot where the panel was.
    if (d.moved) { saveAnchor(anchorFromPanel({ x: d.lx, y: d.ly })); }
  };
  // Keep the open panel on-screen if the window shrinks: re-derive the
  // anchor position (fresh viewport) and clamp a live drag position.
  useEffect(() => {
    if (!open || !panelPos || compact) return;
    const clamp = () => {
      setViewportFresh();
      setPanelDragPos((p) => {
        if (!p) return p;
        const nx = Math.min(Math.max(0, p.x), Math.max(0, window.innerWidth - PANEL_W));
        const ny = Math.min(Math.max(0, p.y), Math.max(0, window.innerHeight - PANEL_H));
        return nx === p.x && ny === p.y ? p : { x: nx, y: ny };
      });
    };
    clamp(); // clamp immediately too. Mount fires no resize event
    window.addEventListener("resize", clamp);
    return () => window.removeEventListener("resize", clamp);
  }, [open, panelPos, compact]);

  // BYOK settings (persisted client-side).
  const [provider, setProvider] = useState<ProviderId>(
    () => (typeof window !== "undefined" && (window.localStorage.getItem(LS_PROVIDER) as ProviderId)) || "anthropic"
  );
  const [model, setModel] = useState<string>(() => loadModel(provider));
  const [apiKey, setApiKey] = useState<string>(
    () => (typeof window !== "undefined" && window.localStorage.getItem(LS_KEY(provider))) || ""
  );

  const [messages, setMessages] = useState<DisplayMsg[]>(loadChat);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [agent, setAgent] = useState<{ mode?: string; active?: boolean; hasPosition?: boolean } | null>(null);
  const [availableModels, setAvailableModels] = useState<string[]>([]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Fetch the models this key can actually access → avoids stale/retired model
  // ids (the 404 cause). Auto-correct the selected model if it's not in the list.
  useEffect(() => {
    if (!apiKey.trim()) { setAvailableModels([]); return; }
    let cancelled = false;
    listModels(provider, apiKey.trim()).then((ids) => {
      if (cancelled || !ids.length) return;
      setAvailableModels(ids);
      setModel((cur) => {
        const corrected = ids.includes(cur) ? cur : pickDefaultModel(provider, ids);
        if (corrected !== cur) window.localStorage.setItem(LS_MODEL(provider), corrected);
        return corrected;
      });
    });
    return () => { cancelled = true; };
  }, [provider, apiKey]);

  // Set + persist the model for the CURRENT provider. Used by explicit user
  // choices (and auto-correct) — NOT by the provider-switch loader, which would
  // otherwise write the previous provider's model into the new provider's slot
  // (an effect-ordering race).
  const chooseModel = (m: string) => {
    setModel(m);
    window.localStorage.setItem(LS_MODEL(provider), m);
  };

  // Persist provider.
  useEffect(() => { window.localStorage.setItem(LS_PROVIDER, provider); }, [provider]);
  // When provider changes, load that provider's own stored key + model (each
  // provider remembers its own — never carry a Claude model id onto OpenAI).
  useEffect(() => {
    setApiKey(window.localStorage.getItem(LS_KEY(provider)) || "");
    setModel(loadModel(provider));
  }, [provider]);

  // Pull agent state when the panel opens (best-effort).
  useEffect(() => {
    if (!open || !walletAddress) return;
    let cancelled = false;
    fetch(`${AGENT_API}/agent/${walletAddress}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        const s = d?.state || {};
        const c = d?.config || {};
        setAgent({ mode: c.mode, active: !!s.active, hasPosition: !!s.current_position });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [open, walletAddress]);

  useEffect(() => {
    // Instant (not smooth) — keeps pinned to bottom during rapid token streaming.
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages, loading]);

  // Persist the conversation (capped) so it survives close/reload.
  useEffect(() => {
    try { window.localStorage.setItem(CHAT_KEY, JSON.stringify(messages.slice(-CHAT_CAP))); } catch { /* ignore quota */ }
  }, [messages]);

  const saveKey = (k: string) => {
    setApiKey(k);
    window.localStorage.setItem(LS_KEY(provider), k);
  };

  const hasKey = apiKey.trim().length > 0;
  // Hosted PRO inference: PRO wallet → no key needed (we inject ours server-side).
  const hostedActive = useHosted && isPro && !!walletAddress;
  const ready = hostedActive || hasKey; // can the user chat?

  // Locally-computed (no API call) personalized hook — drives the first
  // conversation by surfacing a real leak the moment the panel opens.
  const personalInsight = (() => {
    const cta = (s: string) => (ready ? ` ${s}` : "");
    // Edge-derived insight is the strongest signal — lead with it when present.
    const edge = performance?.edge as { strengths: string[]; weaknesses: string[] } | null | undefined;
    if (edge?.weaknesses?.length) {
      return { text: `${edge.weaknesses[0]}${cta("Ask me how to fix it.")}`, prompt: "Use get_my_edge. Where am I losing money, and exactly how do I fix it?" };
    }
    if (edge?.strengths?.length) {
      return { text: `${edge.strengths[0]}${cta("Ask me how to lean into it.")}`, prompt: "Use get_my_edge. What am I best at, and how do I trade to my strengths?" };
    }
    const wr = performance?.win_rate_pct as number | null | undefined;
    const pnl = performance?.total_pnl as number | undefined;
    const worst = performance?.worst_trade as { symbol: string; pnl: number } | null | undefined;
    if (wr != null && wr >= 50 && typeof pnl === "number" && pnl < 0) {
      return {
        text: `You win ${wr}% of trades but you're down $${Math.abs(pnl).toFixed(0)} overall.${cta("Ask me why.")}`,
        prompt: "I win more often than I lose but I'm down overall. Analyze my closed trades and tell me exactly what to fix.",
      };
    }
    if (worst && typeof pnl === "number" && worst.pnl < 0 && Math.abs(worst.pnl) > Math.abs(pnl) && pnl < 0) {
      return {
        text: `One ${worst.symbol} trade (-$${Math.abs(worst.pnl).toFixed(0)}) is sinking your record.${cta("Ask me how to fix it.")}`,
        prompt: `My worst trade was ${worst.symbol}. Analyze my closed trades and tell me how to stop single positions from blowing up my account.`,
      };
    }
    return null;
  })();

  // Context-aware starter prompts based on the page the user is on.
  // Starters that fit the screen and the Lab tab (copilotStarters.mjs, borst 2026-12-05): each routes to a grounded tool.
  const pageSuggestions = startersFor(location.pathname, location.search);

  async function send(explicit?: string) {
    const text = (explicit ?? input).trim();
    if (!text || loading) return;
    // With no key and no PRO, a sentence that asks for an agent is still read, by code, in this browser (agentSentence.mjs).
    const byCode = (): DisplayMsg => {
      const draft = draftAgent({ said: text }) as AgentDraft;
      return { role: "assistant", content: draftLine(draft), draft };
    };
    if (!ready) {
      if (!asksForAgent(text)) { setView("settings"); return; }
      setMessages([...messages, { role: "user", content: text }, byCode()]);
      setInput(""); setError(null);
      return;
    }

    const next: DisplayMsg[] = [...messages, { role: "user", content: text }];
    // Add an empty assistant placeholder that streamed tokens append to.
    setMessages([...next, { role: "assistant", content: "" }]);
    setInput("");
    setError(null);
    setLoading(true);

    // The live regime line rides every question (copilotLive.mjs; one shared request, never more than 1.5 s of wait).
    const regimeReply = await Promise.race([
      sharedJson("https://og.nexustradinglabs.com/intel/regime").catch(() => null),
      new Promise((res) => setTimeout(() => res(null), 1500)),
    ]);
    const context = buildContextBlock({
      page: location.pathname,
      wallet: walletAddress,
      theses: theses.map((t) => ({ symbol: t.symbol, direction: t.direction, status: t.status, riskReward: t.riskReward })),
      agent,
      regime: regimeContextLine(regimeReply as never),
    });

    const appendToLast = (patch: (last: DisplayMsg) => DisplayMsg) =>
      setMessages((m) => {
        const copy = m.slice();
        const last = copy[copy.length - 1];
        if (last && last.role === "assistant") copy[copy.length - 1] = patch(last);
        return copy;
      });

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      // Hosted (PRO): sign a short-lived access challenge once, then route through
      // our proxy (no user key). Falls back to BYOK otherwise.
      const hosted = hostedActive && walletAddress ? await getHostedAccess(walletAddress, labWallet?.provider) : undefined;
      const { toolsUsed, usage } = await runChatStream({
        provider: hosted ? "anthropic" : provider,
        model: hosted ? hostedModel : model,
        apiKey: hosted ? "" : apiKey.trim(),
        hosted,
        signal: controller.signal,
        system: `${SYSTEM_PROMPT}\n\n${context}`,
        history: next.map(({ role, content }) => ({ role, content })),
        ctx: {
          wallet: walletAddress,
          navigate: (p: string) => navigate(p),
          openPositions: ((posStream?.rows as unknown as Record<string, unknown>[] | undefined) ?? [])
            .map((p) => ({
              symbol: String(p.symbol ?? ""),
              qty: Number(p.position_qty ?? 0),
              entry: Number(p.average_open_price ?? 0),
              mark: Number(p.mark_price ?? 0),
              pnl: Number(p.unrealized_pnl ?? p.unsettled_pnl ?? 0),
            }))
            .filter((p) => Math.abs(p.qty) > 0),
          performance,
          behavioral,
          riskDesk: riskDeskRead,
          said: next.filter((m) => m.role === "user").map((m) => m.content).slice(-6),
          onAgentDraft: (draft) => appendToLast((last) => ({ ...last, draft })),
        },
        onDelta: (chunk) => appendToLast((last) => ({ ...last, content: last.content + chunk })),
      });
      appendToLast((last) => ({ ...last, tools: toolsUsed, usage: usageLine(usage) }));
    } catch (e) {
      // User-initiated stop keeps whatever streamed so far.
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        setError(e instanceof Error ? e.message : "Request failed.");
        // The model didn't answer: an agent asked for in plain words is still drafted.
        if (asksForAgent(text)) { appendToLast((last) => (last.content || last.draft ? last : byCode())); return; }
        // Drop the empty placeholder if nothing streamed.
        setMessages((m) => {
          const last = m[m.length - 1];
          return last && last.role === "assistant" && !last.content ? m.slice(0, -1) : m;
        });
      }
    } finally {
      abortRef.current = null;
      setLoading(false);
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  // ── Floating launcher ──
  // placement (launcherRules.mjs): "orb" = desktop, in the corner; "foot" = desktop Pro Trade, docked in the footer bar; "tab" = phone,
  // inset from the edge. All are the Ask pill, draggable. "hidden" = the pages that carry their own Ask pill or must stay clear.
  if (!open) {
    if (review) return reviewSheet;
    if (placement === "hidden") return null;
    const asTab = placement === "tab";
    const asFoot = placement === "foot" && !anchor; // a spot the reader dragged it to wins
    return (
      <div
        ref={launcherRef}
        data-ask-launcher
        style={{
          position: "fixed", zIndex: 750, display: "flex", alignItems: "center", gap: 10,
          // The shared anchor wins on phone and desktop alike (borst 2026-12-07: the phone button
          // was draggable before the edge tab, and he dragged it). Otherwise the phone button sits inset
          // from the edge and the desktop orb keeps its tight corner. On phones the default
          // bottom also clears Orderly's announcements banner while it's visible.
          // The desktop / tablet orb also steps above Orderly's card while it's open (it sat on "Close all"), a dragged one too;
          // display only, so it drops back when the card closes.
          ...(anchor ? { left: anchor.x, top: anchor.y } : asTab ? { right: "calc(var(--nx-safe-right, 0px) + 12px)", bottom: `calc(${12 + bannerH}px + var(--nx-nav-offset, var(--nx-safe-bottom, 0px)))` } : asFoot ? { right: "calc(var(--nx-safe-right, 0px) + 12px)", bottom: "calc(var(--nx-safe-bottom, 0px) + 4px)" } : { right: "calc(var(--nx-safe-right, 0px) + 16px)", bottom: "calc(var(--nx-nav-offset, var(--nx-safe-bottom, 0px)) + 16px)" }),
          ...(!anchor && !asTab && !asFoot && bannerReach ? { bottom: `max(calc(var(--nx-nav-offset, var(--nx-safe-bottom, 0px)) + 16px), ${bannerReach}px)` } : {}),
          ...(anchor && !asTab && bannerReach ? { top: `max(0px, min(${anchor.y}px, calc(100dvh - ${bannerReach + LAUNCHER_H}px)))` } : {}),
          // Hidden (a text field has focus, or a phone is scrolling down) = faded, untappable and out of the tab order (visibility flips
          // after the fade). Only opacity/transform animate; reduced motion = no animation.
          opacity: orbHidden ? 0 : 1,
          transform: orbHidden ? "translateY(12px)" : "none",
          visibility: orbHidden ? "hidden" : "visible",
          pointerEvents: orbHidden ? "none" : undefined,
          transition: reduceMotion ? "none" : `opacity .18s ease, transform .18s ease, visibility 0s linear ${orbHidden ? ".18s" : "0s"}`,
        }}
      >
        {/* First-run teaser is the "second overlay" — a wide Ask/AI card beside the orb. On a
            phone it spans the bottom-right and covers the primary CTA, so show it on desktop
            only; phones get the single static edge tab. */}
        {showTeaser && !asTab && (
          <>
            <div role="button" tabIndex={0}
              onClick={openPanel} onKeyDown={pressKey(openPanel)}
              style={{
                cursor: "pointer", background: "#121417", border: `1px solid ${GREEN}`, borderRadius: 14,
                padding: "8px 12px", maxWidth: 200, boxShadow: "0 0 16px rgba(0,0,0,0.5)",
              }}
            >
              <div style={{ fontFamily: mono, fontSize: 10, color: GREEN, fontWeight: "bold", letterSpacing: "0.06em" }}>✦ Meet Nexus</div>
              <div style={{ fontFamily: mono, fontSize: 9, color: "#a1a1aa", lineHeight: 1.5, marginTop: 2 }}>
                Ask Nexus anything. The market, a token, your positions, your track record.
              </div>
            </div>
          </>
        )}
        {/* One button for both placements: the same Ask pill as the Lab header and /markets (.nx-ask), floating and draggable. */}
        <button
          type="button"
          className={`nx-ask nx-ask-float${asFoot ? " nx-ask-foot" : " nx-hit"}${!asTab && !seen ? " nx-ask-new" : ""}`}
          onPointerDown={onLauncherDown}
          onPointerMove={onLauncherMove}
          onPointerUp={onLauncherUp}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openPanel(); } }}
          aria-label="Ask Nexus (drag to move, tap to open)"
          title="Ask Nexus. Tap to open, hold & drag to move"
        >
          Ask Nexus
        </button>
      </div>
    );
  }

  return (
    <div
      ref={panelRef}
      data-ask-panel
      style={{
        position: "fixed",
        // The shared anchor (or a live drag) positions the panel on desktop;
        // otherwise the panel keeps its bottom-right corner. Compact stays docked as-is.
        ...(compact || !panelPos ? { right: compact ? 0 : "calc(var(--nx-safe-right, 0px) + 16px)", bottom: compact ? `calc(${bannerH}px + var(--nx-safe-bottom, 0px))` : "calc(var(--nx-safe-bottom, 0px) + 16px)" } : { left: panelPos.x, top: panelPos.y }),
        zIndex: 99999,
        // Never taller than the viewport, so the footer/input is always reachable and
        // the message list (flex:1, overflowY:auto) scrolls within the panel.
        width: panelW, height: panelH, maxWidth: "100vw", maxHeight: "calc(100dvh - 32px)",
        background: "#050608", border: "1px solid #33333a",
        borderRadius: compact ? "16px 16px 0 0" : 16, overflow: "hidden", overflowX: "clip",
        display: "flex", flexDirection: "column",
        boxShadow: "0 0 24px rgba(0,0,0,0.6)",
      }}
    >
      {/* Header — the drag handle on desktop */}
      <div
        onPointerDown={onPanelHeaderDown}
        onPointerMove={onPanelHeaderMove}
        onPointerUp={onPanelHeaderUp}
        title={compact ? undefined : "Drag to move"}
        style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", borderBottom: "1px solid #232327", background: "#121417", cursor: compact ? "default" : "grab", touchAction: compact ? undefined : "none", userSelect: compact ? undefined : "none" }}>
        <span style={{ fontFamily: mono, fontSize: 12, fontWeight: "bold", letterSpacing: "0.18em" }}>
          <span style={{ color: "#fff" }}>NEXUS</span>
        </span>
        <span style={{ fontFamily: mono, fontSize: 9.5, fontWeight: 500, color: "#a1a1aa", minWidth: 0, flex: "0 1 auto", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{!ready ? "" : hostedActive ? `Hosted · ${HOSTED_TIERS.find((t) => t.id === hostedModel)?.label ?? hostedModel}` : `${PROVIDERS[provider].label.split(" ")[0]} · ${model}`}</span>
        <div style={{ marginLeft: "auto", display: "flex", gap: 6, flexShrink: 0 }}>
          <button onClick={() => { setMessages([]); setError(null); }} title="New chat" aria-label="New chat"
            style={{ ...btn(false), width: "auto", padding: "0 9px", minHeight: 32, fontFamily: "var(--nx-font-ui)", fontSize: 12, fontWeight: 600, gap: 4, flexShrink: 0 }}>+ New Chat</button>
          <button onClick={() => setView(view === "settings" ? "chat" : "settings")} title="Settings" aria-label="Settings"
            style={btn(view === "settings")}><LxSettings size={13} strokeWidth={2} aria-hidden /></button>
          <button onClick={() => setOpen(false)} title="Close" aria-label="Close" style={btn(false)}><LxX size={13} strokeWidth={2} aria-hidden /></button>
        </div>
      </div>

      {view === "settings" ? (
        <SettingsView
          provider={provider} setProvider={setProvider}
          model={model} setModel={chooseModel}
          apiKey={apiKey} saveKey={saveKey}
          availableModels={availableModels}
          isPro={isPro} useHosted={useHosted} setHosted={setHosted}
          hostedModel={hostedModel} setHostedModel={chooseHostedModel}
          onDone={() => setView("chat")}
        />
      ) : (
        <>
          {/* Messages */}
          <div ref={scrollRef} style={{ flex: 1, overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
            {messages.length === 0 && (
              <div style={{ fontFamily: mono, fontSize: 10, color: "#a1a1aa", lineHeight: 1.7 }}>
                {ready
                  ? "Ask about your theses, agent, the market, or a trade idea. I can see your live session context."
                  : "Describe an agent in one sentence and Nexus drafts it, free, no key. For anything else, turn on Nexus Hosted (PRO) or add your own key in Settings."}
                {personalInsight && (
                  <div
                    role={ready ? "button" : undefined}
                    tabIndex={ready ? 0 : undefined}
                    onClick={ready ? () => setInput(personalInsight.prompt) : undefined}
                    onKeyDown={ready ? pressKey(() => setInput(personalInsight.prompt)) : undefined}
                    style={{
                      marginTop: 12, padding: "10px 12px", borderRadius: 10,
                      background: "linear-gradient(180deg, rgba(255,255,255,0.035), rgba(255,255,255,0) 42%), var(--nx-canvas)",
                      border: "1px solid rgba(255,255,255,0.10)",
                      boxShadow: "inset 0 1px 0 rgba(255,255,255,0.06)",
                      cursor: ready ? "pointer" : "default",
                    }}
                  >
                    <div style={{ fontFamily: mono, fontSize: 9.5, color: "#ededf0", fontWeight: 600, letterSpacing: "0.08em", marginBottom: 3 }}>
                      <span aria-hidden style={{ color: "#ededf0", marginRight: 5 }}>⚠</span>TRADING INSIGHT
                    </div>
                    <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12, color: "#a1a1aa", lineHeight: 1.5 }}>{personalInsight.text}</div>
                  </div>
                )}
                <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
                  {(ready ? pageSuggestions : agentStarters(pageSuggestions)).map((s) => (
                    <button key={s} onClick={() => setInput(s)}
                      style={{ textAlign: "left", background: "#121417", border: "1px solid #33333a", borderRadius: 12, color: "#ededf0", fontFamily: "var(--nx-font-ui)", fontSize: 12.5, padding: "8px 10px", minHeight: 44, cursor: "pointer", overflowWrap: "anywhere" }}>
                      → {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} style={{ alignSelf: m.role === "user" ? "flex-end" : "flex-start", maxWidth: isDraft(m.draft) ? "100%" : "88%", width: isDraft(m.draft) ? "100%" : undefined, display: "flex", flexDirection: "column", gap: 4 }}>
                {m.tools && m.tools.length > 0 && (
                  <div style={{ fontFamily: mono, fontSize: 9, color: "#a1a1aa", letterSpacing: "0.04em" }}>
                    ⚡ {[...new Set(m.tools)].join(" · ")}
                  </div>
                )}
                {m.role === "assistant" && m.usage && (
                  // What this answer cost in tokens, cached share included (anthropicTurn.mjs usageLine). Display only.
                  <div style={{ fontFamily: mono, fontSize: 9, color: "#a1a1aa", letterSpacing: "0.04em" }} title="Tokens across this answer's rounds. Cached tokens bill at about a tenth.">
                    {m.usage}
                  </div>
                )}
                {m.role === "assistant" && isDraft(m.draft) && !m.content ? null : <div style={{
                  background: "#121417",
                  border: `1px solid ${m.role === "user" ? "#33333a" : "#232327"}`,
                  borderRadius: 14, padding: "8px 11px",
                  fontFamily: mono, fontSize: 11, lineHeight: 1.55,
                  color: m.role === "user" ? GREEN : "#d4d4d8", whiteSpace: "pre-wrap", wordBreak: "break-word", overflowWrap: "anywhere",
                }}>
                  {m.role === "assistant" ? renderRich(m.content) : m.content}
                </div>}
                {m.role === "assistant" && isDraft(m.draft) && (
                  <AgentDraftCard draft={m.draft!}
                    onReview={() => { if (m.draft?.ok) { setReview({ read: m.draft.read, picks: m.draft.picks }); setOpen(false); } }}
                    onPick={(id) => { const d = draftAgent({ ...m.draft!.ask, pick: id }) as AgentDraft; setMessages((all) => all.map((x, j) => (j === i ? { ...x, content: draftLine(d), draft: d } : x))); }} />
                )}
                {m.role === "assistant" && m.content && <CopyBtn text={m.content} />}
              </div>
            ))}
            {loading && !messages[messages.length - 1]?.content && (
              <div style={{ fontFamily: mono, fontSize: 10, color: "#a1a1aa" }}>thinking…</div>
            )}
            {error && <div style={{ fontFamily: mono, fontSize: 10, color: "#ededf0", lineHeight: 1.5 }}>⚠ {error}</div>}
          </div>

          {/* Composer */}
          <div style={{ borderTop: "1px solid #232327", padding: 10, display: "flex", gap: 8, alignItems: "flex-end", background: "#050608" }}>
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
              placeholder={ready ? "Ask Nexus…" : "Describe an agent…"}
              rows={input.includes("\n") || input.length > 34 ? Math.min(4, Math.max(2, input.split("\n").reduce((s, l) => s + Math.max(1, Math.ceil(l.length / 34)), 0))) : 1}
              style={{
                flex: 1, background: "#121417", border: "1px solid #33333a", borderRadius: 12,
                color: GREEN, fontFamily: mono, fontSize: 11, lineHeight: 1.45, padding: "8px 10px", outline: "none",
                resize: "none", maxHeight: 108, minHeight: 36,
              }}
            />
            {loading ? (
              <button onClick={stop} title="Stop"
                style={{ background: "transparent", border: "1px solid #33333a", borderRadius: 999, color: "#ededf0", fontFamily: "var(--nx-font-ui)", fontSize: 13, padding: "8px 14px", minHeight: 44, minWidth: 44, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}>■</button>
            ) : (
              <button onClick={() => send()} disabled={!input.trim()}
                style={{
                  background: input.trim() ? "#181b20" : "#121417",
                  border: `1px solid ${input.trim() ? GREEN : "#232327"}`,
                  borderRadius: 999, color: input.trim() ? GREEN : "#a1a1aa",
                  fontFamily: "var(--nx-font-ui)", fontSize: 14, padding: "8px 14px", minHeight: 44, minWidth: 44, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: input.trim() ? "pointer" : "default", flexShrink: 0,
                }}>↑</button>
            )}
          </div>
          <div style={{ fontFamily: mono, fontSize: 9, color: "#a1a1aa", textAlign: "center", padding: "0 8px 6px" }}>
            Analysis & education only. Not financial advice. Key stays on your device.
          </div>
        </>
      )}
    </div>
  );
}

function CopyBtn({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => { navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); }}
      style={{ alignSelf: "flex-start", background: "none", border: "none", color: copied ? GREEN : "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 12, cursor: "pointer", padding: "4px 0", minHeight: 32, display: "inline-flex", alignItems: "center" }}
    >
      {copied ? "✓ copied" : "⧉ copy"}
    </button>
  );
}

function btn(active: boolean): React.CSSProperties {
  return {
    background: active ? "#121417" : "none", border: `1px solid ${active ? "#ededf0" : "#33333a"}`,
    borderRadius: 999, color: active ? "#ededf0" : "#a1a1aa", fontFamily: mono, fontSize: 11,
    minWidth: 32, minHeight: 32, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
  };
}

function SettingsView({
  provider, setProvider, model, setModel, apiKey, saveKey, availableModels, isPro, useHosted, setHosted,
  hostedModel, setHostedModel, onDone,
}: {
  provider: ProviderId; setProvider: (p: ProviderId) => void;
  model: string; setModel: (m: string) => void;
  apiKey: string; saveKey: (k: string) => void;
  availableModels: string[];
  isPro: boolean; useHosted: boolean; setHosted: (v: boolean) => void;
  hostedModel: string; setHostedModel: (m: string) => void;
  onDone: () => void;
}) {
  const def = PROVIDERS[provider];
  const modelChoices = availableModels.length ? availableModels : def.models;
  return (
    <div style={{ flex: 1, overflowY: "auto", padding: 14, display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Hosted (PRO) — no key needed; we inject ours server-side for PRO wallets. */}
      <div style={{ border: `1px solid ${useHosted && isPro ? GREEN : "#33333a"}`, borderRadius: 14, padding: 12, background: "#121417" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <div>
            <div style={{ fontFamily: mono, fontSize: 11, color: GREEN, fontWeight: "bold" }}>◆ NEXUS HOSTED <span style={{ color: "#a1a1aa", fontWeight: "normal" }}>· PRO</span></div>
            <div style={{ fontFamily: mono, fontSize: 9, color: "#a1a1aa", lineHeight: 1.5, marginTop: 3 }}>
              {isPro ? "Run Nexus with no API key. We host it. One wallet signature per session." : "Hosted AI is a PRO benefit. Subscribe or hold ARCHITECT $NEXUS to enable."}
            </div>
          </div>
          <button
            onClick={() => { if (isPro) setHosted(!useHosted); }}
            disabled={!isPro}
            title={isPro ? "Toggle hosted inference" : "PRO required"}
            style={{
              flexShrink: 0, fontFamily: "var(--nx-font-ui)", fontSize: 12, fontWeight: 600, borderRadius: 999, padding: "6px 14px", minHeight: 32,
              cursor: isPro ? "pointer" : "default",
              background: useHosted && isPro ? "#ededf015" : "#121417",
              border: `1px solid ${useHosted && isPro ? GREEN : "#33333a"}`,
              color: !isPro ? "#a1a1aa" : useHosted ? GREEN : "#a1a1aa",
            }}>
            {useHosted && isPro ? "ON" : "Off"}
          </button>
        </div>

        {/* Model tier — stronger model = lower daily cap, cheaper = higher cap. */}
        {useHosted && isPro && (
          <div style={{ marginTop: 12, borderTop: "1px solid #232327", paddingTop: 10 }}>
            <div style={{ fontFamily: mono, fontSize: 9, color: "#a1a1aa", letterSpacing: "0.12em", marginBottom: 6 }}>MODEL TIER · QUESTIONS A DAY</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              {HOSTED_TIERS.map((t) => {
                const on = hostedModel === t.id;
                return (
                  <button key={t.id} onClick={() => setHostedModel(t.id)}
                    style={{
                      display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, textAlign: "left",
                      background: "#121417", border: `1px solid ${on ? GREEN : "#232327"}`,
                      borderRadius: 12, padding: "7px 10px", cursor: "pointer",
                    }}>
                    <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                      <span style={{ fontFamily: mono, fontSize: 10, color: on ? GREEN : "#a1a1aa", fontWeight: "bold" }}>{t.label}</span>
                      <span style={{ fontFamily: mono, fontSize: 9, color: "#a1a1aa" }}>{t.note}</span>
                    </span>
                    <span style={{ fontFamily: mono, fontSize: 10, color: on ? GREEN : "#a1a1aa", fontWeight: "bold", flexShrink: 0 }}>{t.cap}/day</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div style={{ fontFamily: mono, fontSize: 10, color: "#a1a1aa", lineHeight: 1.6 }}>
        {useHosted && isPro
          ? "Hosted is ON. No key needed. Or bring your own key below to use a different provider/model."
          : <>Bring your own model key. It’s stored only in this browser (localStorage) and sent <b style={{ color: GREEN }}>directly</b> to the provider. Never to Nexus servers.</>}
      </div>

      <Field label="PROVIDER">
        <div style={{ display: "flex", gap: 6 }}>
          {(Object.keys(PROVIDERS) as ProviderId[]).map((p) => (
            <button key={p} onClick={() => setProvider(p)}
              style={{
                flex: 1, background: "#121417",
                border: `1px solid ${provider === p ? GREEN : "#33333a"}`, borderRadius: 999,
                color: provider === p ? GREEN : "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 12, padding: "7px 6px", cursor: "pointer",
              }}>
              {PROVIDERS[p].label}
            </button>
          ))}
        </div>
      </Field>

      <Field label={availableModels.length ? "MODEL (from your key)" : "MODEL"}>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", maxHeight: 120, overflowY: "auto" }}>
          {modelChoices.map((mdl) => (
            <button key={mdl} onClick={() => setModel(mdl)}
              style={{
                background: "#121417",
                border: `1px solid ${model === mdl ? GREEN : "#33333a"}`, borderRadius: 999,
                color: model === mdl ? GREEN : "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 12, padding: "5px 9px", cursor: "pointer",
              }}>
              {mdl}
            </button>
          ))}
        </div>
        {!availableModels.length && (
          <div style={{ fontFamily: mono, fontSize: 9, color: "#a1a1aa" }}>
            Enter your key below to load your account’s exact model list.
          </div>
        )}
        <input
          value={model} onChange={(e) => setModel(e.target.value)}
          placeholder="or type a model id"
          style={inputStyle}
        />
      </Field>

      <Field label={`API KEY (${def.label})`}>
        <input
          type="password" value={apiKey} onChange={(e) => saveKey(e.target.value)}
          placeholder={def.keyHint} autoComplete="off" spellCheck={false}
          style={inputStyle}
        />
      </Field>

      <button onClick={onDone}
        style={{ background: "#121417", border: `1px solid ${GREEN}`, borderRadius: 999, color: GREEN, fontFamily: "var(--nx-font-ui)", fontSize: 12.5, fontWeight: 600, padding: "10px 14px", minHeight: 44, cursor: "pointer", flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
        {apiKey.trim() ? "Done →" : "Save key to continue"}
      </button>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ fontFamily: mono, fontSize: 9, color: "#a1a1aa", letterSpacing: "0.1em", fontWeight: "bold" }}>{label}</div>
      {children}
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  background: "#121417", border: "1px solid #33333a", borderRadius: 12,
  color: "#ededf0", fontFamily: mono, fontSize: 11, padding: "8px 10px", outline: "none", width: "100%", boxSizing: "border-box",
};

// The Inspector's own sections (borst 2026-12-06, the Lab synthesis pass), under the coin panel in the drawer:
//   Raw numbers → PRO presets → Advanced (collapsed) → Recent fills.
// Every line is served (GET /intel/table v2 `inspect[COIN]`, app/lib/heroTable.mjs): the raw inputs as label / value pairs,
// the reads on this coin, the newest fills each with its own R (never a sum). Read through the Lab feed (Spine S2,
// 2026-12-11), so it shares the Hero Table's request and saved copy, reads nothing in a hidden tab and says its age. A `pinned` read (the Hero Table row that was tapped) sits first in Advanced and Recent fills and
// is opened by default there; nothing else changes order here.
// PRO presets: a non-PRO wallet's tap shows the PRO note (ProLockNote), never a dead button. A PRO wallet's tap hands
// the preset to the Auto trader on PAPER (deployToAgent, filters replaced), to review and save there.
// Advanced: registered reads are frozen by fingerprint, so their rule and graded exit are shown read-only; tuning means
// the agent's own sizing and caps, one tap away in the Auto trader.
// Clone to Paper (docs/clone-to-paper-inspector-spec.md, borst 2026-12-07): the pinned read's card carries one button, under
// its Rule line, only when that read has a paper config (canRunOnPaper). A tap is the same link every "Run this on paper"
// opens (openPaperLink: /lab?tab=agent&paper=<read>), then the drawer closes. No start, signing or position logic here:
// the Lab's own paper path does that (paper only, never inverted, never over an open position).
import { ArrowRight as LxArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { useFeed, type FeedEntry } from "@/hooks/useLabFeed";
import { TABLE_URL, TABLE_COPY, tableOk } from "@/lib/feedSources.mjs";
import { FeedAgeLine } from "@/components/FeedAgeLine";
import { useNavigate } from "react-router-dom";
import { useAccount } from "@orderly.network/hooks";
import { C, MONO, UI, SIGNAL } from "@/config/theme";
import { STRATEGY_PRESETS } from "@/config/strategyPresets";
import { useSubscription } from "@/hooks/useSubscription";
import { ProLockNote } from "@/pages/lab/ProLockNote";
import { deployToAgent, EXPERIMENTAL_FILTERS_OFF, canRunOnPaper, openPaperLink } from "@/utils/agentPrefill";
import { SideWords } from "@/components/SideWords";


type Raw = { label: string; value: string; past: boolean };
type Run = { axis: string; name: string; style: string; line: string; open: boolean; rule: string | null };
type Fill = { axis: string; name: string; kind: "open" | "close"; at: string; line: string; path: string | null; tape: string | null; wrap?: string };
type Inspect = { price: number | null; raw: Raw[]; runs: Run[]; runsUnread: boolean; fills: Fill[]; fillsTotal: number; contract: string };

const head: React.CSSProperties = { fontFamily: MONO, fontSize: 10, letterSpacing: "0.14em", textTransform: "uppercase", color: C.text.muted, marginBottom: 6 };
const block: React.CSSProperties = { padding: "12px 0", borderBottom: `1px solid ${C.border}` };

/** Pinned first, the rest in the server's order (a stable move of one item; no ranking). */
function pinFirst<T extends { axis: string }>(list: T[], pinned: string | null): T[] {
  if (!pinned) return list;
  return [...list.filter((x) => x.axis === pinned), ...list.filter((x) => x.axis !== pinned)];
}

/** This coin's Inspector block from the shared table read. undefined = reading, null = the table is unread or the coin
 *  isn't on it (the line under Raw numbers says which). */
export function useInspect(coin: string): { data: Inspect | null | undefined; entry: FeedEntry<unknown> | undefined; tableRead: boolean } {
  const feed = useFeed<{ inspect?: Record<string, Inspect> }>(TABLE_URL, { everyMs: 60_000, copyKey: TABLE_COPY, valid: tableOk });
  const body = feed.data;
  const data = body === undefined ? undefined : body === null ? null : (body.inspect?.[coin] ?? null);
  return { data, entry: feed.entry as FeedEntry<unknown> | undefined, tableRead: !!body };
}

export function InspectorSections({ coin, pinned = null, onLeave }: { coin: string; pinned?: string | null; onLeave?: () => void }) {
  const { data, entry, tableRead } = useInspect(coin);
  const [advancedOpen, setAdvancedOpen] = useState(false); // Advanced starts collapsed (borst 2026-12-06, test-pinned)
  return (
    <>
      <PinnedRead data={data} pinned={pinned} onLeave={onLeave} />
      <RawNumbers coin={coin} data={data} entry={entry} tableRead={tableRead} />
      <ProPresets onLeave={onLeave} />
      <section style={block}>
        <button type="button" aria-expanded={advancedOpen} onClick={() => setAdvancedOpen((v) => !v)}
          style={{ ...head, marginBottom: 0, display: "flex", width: "100%", justifyContent: "space-between", alignItems: "center", minHeight: 36, background: "none", border: "none", padding: 0, cursor: "pointer" }}>
          <span>Advanced · rules and tuning</span><span aria-hidden="true">{advancedOpen ? "−" : "+"}</span>
        </button>
        {advancedOpen && <Advanced data={data} pinned={pinned} onLeave={onLeave} />}
      </section>
      <RecentFills coin={coin} data={data} pinned={pinned} />
    </>
  );
}

/** The Hero Table row that was tapped, pinned at the top of the drawer so the reader sees their read on open, not after a scroll. Nothing when no read was tapped. */
function PinnedRead({ data, pinned, onLeave }: { data: Inspect | null | undefined; pinned: string | null; onLeave?: () => void }) {
  const navigate = useNavigate();
  if (!pinned || !data) return null;
  const r = data.runs.find((x) => x.axis === pinned);
  if (!r) return null;
  return (
    <section style={{ ...block, borderLeft: `2px solid ${C.accent}`, paddingLeft: 10 }} aria-label="The row you tapped">
      <div style={{ fontFamily: UI, fontSize: 13.5, fontWeight: 600, color: C.text.bright }}><SideWords text={r.name} /> · the row you tapped</div>
      <div style={{ fontFamily: MONO, fontSize: 12, color: C.text.fog, marginTop: 3 }}><SideWords text={r.style} /> · <SideWords text={r.line} /></div>
      {r.rule && <div style={{ fontFamily: UI, fontSize: 12.5, color: C.text.fog, marginTop: 3, lineHeight: 1.45 }}>Rule: <SideWords text={r.rule} /></div>}
      {canRunOnPaper(r.axis) && (
        <button type="button"
          onClick={() => { if (openPaperLink(r.axis, navigate) && onLeave) onLeave(); }}
          style={{ display: "block", width: "100%", textAlign: "center", minHeight: 44, marginTop: 8, padding: "10px 12px", borderRadius: 8, cursor: "pointer", background: "transparent", border: `1px solid ${C.borderStrong}`, fontFamily: UI, fontSize: 13.5, fontWeight: 600, color: C.text.bright }}>
          Clone to Paper
        </button>
      )}
    </section>
  );
}

function RawNumbers({ coin, data, entry, tableRead }: { coin: string; data: Inspect | null | undefined; entry: FeedEntry<unknown> | undefined; tableRead: boolean }) {
  return (
    <section style={block} aria-label={`Raw numbers on ${coin}`}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <div style={head}>Raw numbers · {coin}</div>
        {tableRead && <FeedAgeLine entry={entry} style={{ fontSize: 10.5, marginBottom: 6 }} />}
      </div>
      {data === undefined && <div style={{ fontFamily: MONO, fontSize: 12, color: C.text.muted }}>Reading…</div>}
      {data === null && !tableRead && <div style={{ fontFamily: UI, fontSize: 13, color: C.text.fog }}>Couldn’t read the market table right now. It retries every minute and when you come back to this tab.</div>}
      {data === null && tableRead && <div style={{ fontFamily: UI, fontSize: 13, color: C.text.fog }}>{coin} isn’t on the table right now (too thin or not listed).</div>}
      {data && (
        <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", gap: "6px 12px" }}>
          {data.raw.map((x) => (
            <div key={x.label} style={{ display: "contents" }}>
              <dt style={{ fontFamily: UI, fontSize: 13, color: C.text.fog }}>{x.label}</dt>
              <dd style={{ margin: 0, fontFamily: MONO, fontSize: 12.5, color: x.past ? SIGNAL.watch : C.text.bright, textAlign: "right" }}><SideWords text={x.value} /></dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

function ProPresets({ onLeave }: { onLeave?: () => void }) {
  const navigate = useNavigate();
  const { state: acct } = useAccount();
  const wallet = (acct as { address?: string })?.address ?? null;
  const { isPro, isLoading } = useSubscription(wallet);
  const [lock, setLock] = useState<string | null>(null);
  const pro = STRATEGY_PRESETS.filter((p) => p.pro);
  if (!pro.length) return null;
  return (
    <section style={block} aria-label="PRO presets">
      <div style={head}>◆ PRO presets</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {pro.map((p) => (
          <button key={p.id} type="button"
            onClick={() => {
              if (!isPro) { setLock(p.name); return; }
              setLock(null);
              deployToAgent({ ...EXPERIMENTAL_FILTERS_OFF, ...p.config, mode: "PAPER" }, `the ${p.name} preset`,
                `${p.name} loaded on paper. Review it, then Save.`, navigate, { replaceFilters: true });
              if (onLeave) onLeave();
            }}
            style={{ textAlign: "left", minHeight: 44, padding: "10px 12px", borderRadius: 8, cursor: "pointer", background: "transparent", border: `1px solid ${C.borderStrong}` }}>
            <span style={{ display: "block", fontFamily: UI, fontSize: 13.5, fontWeight: 600, color: C.text.bright }}><SideWords text={p.name} />{isPro ? "" : " ◆"}</span>
            <span style={{ display: "block", fontFamily: UI, fontSize: 12, color: C.text.fog, marginTop: 2, lineHeight: 1.45 }}><SideWords text={p.blurb} /></span>
          </button>
        ))}
      </div>
      {lock && <ProLockNote name={lock} loading={isLoading} onClose={() => setLock(null)} />}
    </section>
  );
}

function Advanced({ data, pinned, onLeave }: { data: Inspect | null | undefined; pinned: string | null; onLeave?: () => void }) {
  const navigate = useNavigate();
  const runs = data ? pinFirst(data.runs, pinned) : [];
  return (
    <div style={{ marginTop: 8 }}>
      {data?.runsUnread && <div style={{ fontFamily: UI, fontSize: 13, color: C.text.fog }}>Paper runs unread right now.</div>}
      {runs.map((r) => (
        <div key={r.axis} style={{ padding: "8px 0", borderTop: `1px solid ${C.border}` }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
            <span style={{ fontFamily: UI, fontSize: 13.5, fontWeight: 600, color: C.text.bright }}><SideWords text={r.name} />{r.axis === pinned ? " · the row you tapped" : ""}</span>
            <span style={{ fontFamily: MONO, fontSize: 12, color: C.text.fog, flexShrink: 0 }}><SideWords text={r.style} /></span>
          </div>
          {r.rule && <div style={{ fontFamily: UI, fontSize: 12.5, color: C.text.fog, marginTop: 3, lineHeight: 1.45 }}>Rule: <SideWords text={r.rule} /></div>}
          <div style={{ fontFamily: MONO, fontSize: 12, color: C.text.fog, marginTop: 3 }}><SideWords text={r.line} /></div>
        </div>
      ))}
      {data && <div style={{ fontFamily: UI, fontSize: 12, color: C.text.muted, marginTop: 8, lineHeight: 1.5 }}><SideWords text={data.contract} /></div>}
      <button type="button" className="nx-text-action"
        onClick={() => { try { window.dispatchEvent(new CustomEvent("nexus:lab-tab", { detail: { tab: "agent" } })); } catch { /* non-browser */ } navigate("/lab?tab=agent"); if (onLeave) onLeave(); }}
        style={{ marginTop: 8, minHeight: 36, padding: 0, background: "none", border: "none", cursor: "pointer", fontFamily: UI, fontSize: 13, color: C.text.fog }}>
        Tune your own agent’s sizing and caps in the Auto trader <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} />
      </button>
    </div>
  );
}

function RecentFills({ coin, data, pinned }: { coin: string; data: Inspect | null | undefined; pinned: string | null }) {
  // When a read is pinned, only its fills show; the rest sit behind one toggle, so the sheet is not a wall of scroll.
  // No pin = today's behavior, all fills. The toggle resets on a new coin or a new tap.
  const [showAll, setShowAll] = useState(false);
  useEffect(() => { setShowAll(false); }, [coin, pinned]);
  if (!data) return null;
  const fills = pinFirst(data.fills, pinned);
  const otherCount = pinned ? fills.filter((f) => f.axis !== pinned).length : 0;
  const shown = pinned && !showAll ? fills.filter((f) => f.axis === pinned) : fills;
  return (
    <section style={block} aria-label={`Recent paper fills on ${coin}`}>
      <div style={{ ...head, position: "sticky", top: -6, zIndex: 1, background: C.surface, margin: "0 -18px", padding: "6px 18px" }}>Recent paper fills · {coin}{data.fillsTotal > data.fills.length ? ` · newest ${data.fills.length} of ${data.fillsTotal}` : ""}</div>
      {!fills.length && <div style={{ fontFamily: UI, fontSize: 13, color: C.text.fog }}>No paper fills on {coin} in the runs we keep.</div>}
      {shown.map((f, i) => (
        <div key={`${f.axis}-${f.kind}-${f.at}-${i}`} style={{ padding: "7px 0", borderTop: i ? `1px solid ${C.border}` : "none" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
            <span style={{ fontFamily: UI, fontSize: 13, color: C.text.bright }}><SideWords text={f.name} />{f.axis === pinned ? " · the row you tapped" : ""}</span>
            <span style={{ fontFamily: MONO, fontSize: 11.5, color: C.text.muted, flexShrink: 0 }}>{new Date(f.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })}</span>
          </div>
          <div style={{ fontFamily: MONO, fontSize: 12, color: C.text.fog, marginTop: 2 }}><SideWords text={f.line} /></div>
          {f.wrap && <div style={{ fontFamily: MONO, fontSize: 11.5, color: C.text.fog, marginTop: 2 }}><SideWords text={f.wrap} /></div>}
          {f.path && <div style={{ fontFamily: MONO, fontSize: 11.5, color: C.text.muted, marginTop: 2 }}><SideWords text={f.path} /></div>}
          {f.tape && <div style={{ fontFamily: MONO, fontSize: 11.5, color: C.text.muted, marginTop: 2 }}>Tape: {f.tape}</div>}
        </div>
      ))}
      {pinned && otherCount > 0 && (
        <button type="button" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}
          style={{ marginTop: 8, minHeight: 36, padding: 0, background: "none", border: "none", cursor: "pointer", fontFamily: UI, fontSize: 13, color: C.text.fog }}>
          {showAll ? "Show fewer fills" : `Show ${otherCount} more fill${otherCount === 1 ? "" : "s"} from other strategies`}
        </button>
      )}
      <div style={{ fontFamily: UI, fontSize: 12, color: C.text.muted, marginTop: 6, lineHeight: 1.5 }}>Each fill with its own R. Price move only, before costs. Totals after fees are on Proof.</div>
    </section>
  );
}

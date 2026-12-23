// The family radar (open observatory step 2, 2026-12-22): one row per style of bot, this week beside 30 days, best week first,
// then where two or more different families hold the same side. Everything is finished by GET /signals/story (rules
// app/lib/marketStory.mjs, families app/lib/engineFamilies.mjs). Each row and the agreement strip have a fixed height
// (labReserve.mjs), the same while reading, so nothing under them moves when the numbers land. Green / red on money only:
// the figure, and a faint wash of the week's result across the row.
import { C } from "@/config/theme";
import { useStory, toneInk, type Cell, type Tone } from "@/components/MarketStory";
import { FeedAgeLine } from "@/components/FeedAgeLine";
import { STORY_EVERY_MS } from "@/lib/feedSources.mjs";
import { RADAR_NOTE } from "@/lib/storyWords.mjs";
import { RADAR_ROW_H, RADAR_ROWS, AGREE_H } from "@/lib/labReserve.mjs";

const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const { bright: BRIGHT, fog: FOG, muted: MUTED } = C.text;
const wash = (t: Tone) => (t === "flat" ? undefined : `linear-gradient(90deg, ${toneInk(t)}14, transparent 72%)`);

function WindowCell({ c, isMobile }: { c: Cell | null; isMobile: boolean }) {
  const small = { fontFamily: MONO, fontSize: 11, lineHeight: "16px", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" } as const;
  return (
    <div role="cell" style={isMobile ? { textAlign: "right" } : { display: "grid", gridTemplateColumns: "84px minmax(0, 1fr) 74px", columnGap: 12, alignItems: "baseline", textAlign: "right" }}>
      <div style={{ fontFamily: MONO, fontSize: 15, lineHeight: "20px", fontWeight: 600, color: c ? toneInk(c.tone) : MUTED, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{c ? c.usd : "—"}</div>
      <div style={{ ...small, color: FOG }}>{c?.rate}</div>
      <div style={{ ...small, color: MUTED }}>{c?.closedText}</div>
    </div>
  );
}

export default function FamilyRadar({ isMobile }: { isMobile: boolean }) {
  const { story, entry } = useStory();
  const grid = isMobile ? "minmax(0, 1fr) 84px 84px" : "minmax(0, 1fr) 290px 290px";
  const pad = isMobile ? "0 12px" : "0 16px";
  const rows = story ? story.families : Array.from({ length: RADAR_ROWS }, () => null);
  const h = isMobile ? RADAR_ROW_H.mobile : RADAR_ROW_H.desktop;
  const headCell = { fontFamily: UI, fontSize: 12, color: MUTED, textAlign: "right" } as const;
  return (
    <section aria-labelledby="family-radar" style={{ marginTop: isMobile ? 20 : 14 }}>
      <h2 id="family-radar" style={{ margin: 0, fontFamily: UI, fontSize: isMobile ? 20 : 22, fontWeight: 600, letterSpacing: "-0.02em", color: BRIGHT }}>What the market is paying</h2>
      <p style={{ margin: "4px 0 10px", fontFamily: UI, fontSize: 12.5, lineHeight: 1.5, color: FOG }}>{RADAR_NOTE}</p>

      <div role="table" aria-label="Paper strategies by family" className="nx-obsidian" style={{ overflow: "hidden" }}>
        <div role="row" style={{ display: "grid", gridTemplateColumns: grid, columnGap: isMobile ? 8 : 16, alignItems: "center", height: 32, padding: pad, borderBottom: `1px solid ${C.border}` }}>
          <span role="columnheader" style={{ ...headCell, textAlign: "left" }}>Family</span>
          <span role="columnheader" style={headCell}>This week</span>
          <span role="columnheader" style={headCell}>30 days</span>
        </div>
        {story === null ? (
          <div role="status" style={{ height: h * RADAR_ROWS, padding: isMobile ? 12 : 16, boxSizing: "border-box", fontFamily: UI, fontSize: 13, color: MUTED }}>Couldn’t read the paper strategies right now. It retries on its own.</div>
        ) : rows.map((f, i) => (
          <div role="row" key={f ? f.key : i} style={{ display: "grid", gridTemplateColumns: grid, columnGap: isMobile ? 8 : 16, alignItems: "center", height: h, boxSizing: "border-box", padding: pad, borderTop: i ? `1px solid ${C.border}` : undefined, background: f ? wash(f.d7.tone) : undefined }}>
            <div role="rowheader" style={{ minWidth: 0 }}>
              <div style={{ fontFamily: UI, fontSize: 14, lineHeight: "20px", fontWeight: 600, color: f ? BRIGHT : MUTED, whiteSpace: "nowrap" }}>{f ? f.name : i ? "" : "Reading…"}</div>
              {f && <div style={{ fontFamily: UI, fontSize: 12, lineHeight: "16px", color: MUTED }}>{f.bots.replace(/\bbots\b/g, "strategies").replace(/\bbot\b/g, "strategy")}</div>}
            </div>
            <WindowCell c={f ? f.d7 : null} isMobile={isMobile} />
            <WindowCell c={f ? f.d30 : null} isMobile={isMobile} />
          </div>
        ))}
      </div>

      {/* Agreement: distinct families only (siblings and recorded pairs count once). */}
      <div style={{ marginTop: 12, display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
        <h3 style={{ margin: 0, fontFamily: UI, fontSize: 14, fontWeight: 600, color: BRIGHT }}>Where families agree</h3>
        <span style={{ fontFamily: UI, fontSize: 12, color: MUTED }}>{story?.consensus.more}</span>
      </div>
      <div className={story?.consensus.items.length ? "nx-fade-edge" : undefined} style={{ height: AGREE_H, marginTop: 6, display: "flex", gap: 8, overflowX: "auto", overflowY: "hidden", alignItems: "stretch" }}>
        {(story?.consensus.items ?? []).map((a) => (
          <div key={a.head} className="nx-obsidian" style={{ flex: isMobile ? "0 0 272px" : "1 1 0", minWidth: 0, boxSizing: "border-box", padding: "9px 12px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontFamily: UI, fontSize: 14, lineHeight: "20px", fontWeight: 600, color: BRIGHT }}><span>{a.head}</span><span style={{ fontWeight: 400, fontSize: 12, color: FOG }}>{a.count}</span></div>
            <div style={{ fontFamily: UI, fontSize: 12, lineHeight: "17px", color: FOG }}>{a.detail}</div>
          </div>
        ))}
        {!story?.consensus.items.length && (
          <div style={{ flex: 1, display: "flex", alignItems: "center", boxSizing: "border-box", padding: "0 12px", border: `1px dashed ${C.border}`, borderRadius: 8, fontFamily: UI, fontSize: 13, color: MUTED }}>{story ? story.consensus.none : story === null ? "Unread right now." : "Reading…"}</div>
        )}
      </div>
      <p style={{ margin: "6px 0 0", fontFamily: UI, fontSize: 12, lineHeight: 1.5, color: MUTED }}>Two or more different families on the same side now. Bots built on one idea count once. A fact, not a signal.</p>

      <details style={{ marginTop: 8, fontFamily: UI, fontSize: 13, color: FOG }}>
        <summary style={{ cursor: "pointer", padding: "8px 0" }}>What each family trades</summary>
        <dl style={{ margin: "2px 0 0", display: "grid", gap: 6, lineHeight: 1.5 }}>
          {(story?.families ?? []).map((f) => <div key={f.key}><dt style={{ display: "inline", color: BRIGHT }}>{f.name}. </dt><dd style={{ display: "inline", margin: 0 }}>{f.what}</dd></div>)}
        </dl>
      </details>
      <div style={{ minHeight: 18 }}>
        <FeedAgeLine entry={entry} everyMs={STORY_EVERY_MS} label="Paper strategies" />
        {story?.gaps && <div style={{ fontFamily: UI, fontSize: 12, lineHeight: "18px", color: FOG }}>{story.gaps}</div>}
      </div>
    </section>
  );
}

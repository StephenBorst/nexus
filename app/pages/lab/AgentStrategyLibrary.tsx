// ── Agent STRATEGY LIBRARY + COMMUNITY board ──
// Extracted from AgentView.tsx (god-file split). Save/clone/share composed configs,
// and browse what others have published ranked by the author's GRADED record (not by
// backtest — discovery stays on the trustless moat).
//
// Not the money path: these mutate saved-strategy records, never orders or agent
// state. Mutations are still owner-authed server-side; the handlers stay in AgentView
// because they own the wallet signature.
//
// "Clone to Paper" is the one primary action on every strategy (same words as the Shelf).
// A clone always lands in PAPER, whatever mode the source was saved in: the mode is set
// here, in the config handed to the editor, so a clone can never arrive live.
import { X as LxX } from "lucide-react";
import { deriveStyle } from "@/config/agentStyles";
import { humanSignalMode } from "@/config/displayLabels";
import { modeLabel } from "@/lib/dryRun.mjs";
import type { SavedStrategy, CommunityStrategy } from "./agentTypes";
import { L as C } from "@/config/theme";
import { agentCardStyle, agentLabelStyle, agentInputStyle, btnPrimary, navBtnStyle } from "./styles";

const SHEEN: import("react").CSSProperties = { position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" };
const MERC_CARD: import("react").CSSProperties = { ...agentCardStyle, background: undefined, border: undefined, borderRadius: undefined, boxShadow: undefined };

const CLONE_LABEL = "CLONE TO PAPER";
const CLONE_TIP = "Copies this strategy into your editor in PAPER mode (simulated, no real money). Review it, then activate.";

export function AgentStrategyLibrary({
  stratName, setStratName, saving, strategies, saveStrategy, loadStrategy,
  deleteStrategy, togglePublish, community, communityStyle, loadCommunity, copyStrategy,
}: {
  stratName: string;
  setStratName: (v: string) => void;
  saving: boolean;
  strategies: SavedStrategy[];
  saveStrategy: () => void;
  loadStrategy: (s: SavedStrategy) => void;
  deleteStrategy: (id: string) => void;
  togglePublish: (s: SavedStrategy) => void;
  community: CommunityStrategy[] | null;
  communityStyle: string;
  loadCommunity: (style: string) => void;
  copyStrategy: (s: CommunityStrategy) => void;
}) {
  // ── STRATEGY LIBRARY — save / clone composed configs (free) ──
  return (
    <>
      <div className="nx-obsidian" style={MERC_CARD}><span aria-hidden className="nx-sheen-panel" style={SHEEN} />
        <div style={{ ...agentLabelStyle, color: C.text.fog }}>STRATEGY LIBRARY</div>
        <div style={{ color: C.text.fog, fontFamily: "var(--nx-font-ui)", fontSize: 10, marginTop: 6, marginBottom: 10, lineHeight: 1.5 }}>
          Save the config above as a named strategy, then clone it back to paper anytime. Build → test → save your best.
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input
            value={stratName}
            onChange={(e) => setStratName(e.target.value)}
            placeholder="name this strategy…"
            maxLength={40}
            style={{ ...agentInputStyle, flex: 1, minWidth: 160 }}
          />
          <button onClick={saveStrategy} disabled={saving || !stratName.trim()} className="nx-pill-dark" style={{ ...btnPrimary, fontSize: 12, padding: "6px 16px", opacity: (saving || !stratName.trim()) ? 0.5 : 1 }}>
            SAVE
          </button>
        </div>
        {strategies.length > 0 && (
          <div className="nx-strat-list" style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 6 }}>
            {strategies.map((s) => (
              <div key={s.id} className="nx-strat-row" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", padding: "8px 10px", background: "#050608", border: "1px solid #232327", borderRadius: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <div className="nx-strat-name" style={{ color: "#d4d4d8", fontFamily: "var(--nx-font-mono)", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.name}</div>
                  <div className="nx-strat-meta" style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 9, marginTop: 2 }}>
                    <span style={{ color: "#d4d4d8" }}>{deriveStyle(s.config)}</span> · {humanSignalMode(s.config.signalMode)} · {modeLabel(s.config.mode)} · {s.config.leverage}x · TP{s.config.tpPercent}/SL{s.config.slPercent}
                    {s.config.dcaEnabled ? " · DCA" : ""}
                    {s.stats ? <span style={{ color: s.stats.netUsd >= 0 ? "#3ecf8e" : "#f7525f" }}>{`  ·  60d ${s.stats.netUsd >= 0 ? "+" : ""}$${s.stats.netUsd}`}</span> : ""}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                  <button onClick={() => togglePublish(s)} title={s.public ? "Public — click to make private" : "Share to the community board"} className={s.public ? "nx-pill-silver" : undefined} aria-pressed={!!s.public} style={{ ...navBtnStyle, fontSize: 9, padding: "5px 10px", color: s.public ? C.accent : C.text.fog, ...(s.public ? { background: undefined, border: undefined } : { borderColor: "#232327" }) }}>{s.public ? "PUBLIC" : "SHARE"}</button>
                  <button onClick={() => loadStrategy({ ...s, config: { ...s.config, mode: "PAPER" } })} title={CLONE_TIP} className="nx-pill-dark" style={{ ...btnPrimary, fontSize: 12, padding: "5px 12px" }}>{CLONE_LABEL}</button>
                  <button onClick={() => deleteStrategy(s.id)} style={{ ...navBtnStyle, fontSize: 9, padding: "5px 10px", color: "#a1a1aa", borderColor: "#33333a" }}><LxX size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── COMMUNITY STRATEGIES — browse shared configs, ranked by author's graded record ── */}
      <div className="nx-obsidian" style={MERC_CARD}><span aria-hidden className="nx-sheen-panel" style={SHEEN} />
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <div style={{ ...agentLabelStyle, color: C.text.fog }}>COMMUNITY STRATEGIES</div>
          <div style={{ display: "flex", gap: 6 }}>
            {[{ k: "", l: "ALL" }, { k: "DAY", l: "DAY" }, { k: "SWING", l: "SWING" }].map(({ k, l }) => (
              <button key={l} onClick={() => loadCommunity(k)} className={community !== null && communityStyle === k ? "nx-pill-silver" : undefined} aria-pressed={community !== null && communityStyle === k} style={{ ...navBtnStyle, fontSize: 9, padding: "4px 10px", ...(community !== null && communityStyle === k ? { color: C.accent, background: undefined, border: undefined } : {}) }}>{l}</button>
            ))}
          </div>
        </div>
        <div style={{ color: C.text.fog, fontFamily: "var(--nx-font-ui)", fontSize: 10, marginTop: 6, lineHeight: 1.5 }}>
          Strategies shared by the community, ranked by the author’s <strong style={{ color: "#a1a1aa" }}>settled live/paper record</strong> — not backtest (shown only as a hypothesis). Clone one to paper and make it yours.
        </div>
        {community === null ? (
          <button onClick={() => loadCommunity("")} className="nx-pill-dark" style={{ ...btnPrimary, fontSize: 12, padding: "6px 16px", marginTop: 10 }}>▤ BROWSE STRATEGIES</button>
        ) : community.length === 0 ? (
          <div style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 11, marginTop: 10 }}>No public strategies{communityStyle ? ` for ${communityStyle}` : ""} yet — publish one from your library to seed the board.</div>
        ) : (
          <div className="nx-strat-list" style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 6 }}>
            {community.map((s) => (
              <div key={s.owner + s.id} className="nx-strat-row" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", padding: "8px 10px", background: "#050608", border: "1px solid #232327", borderRadius: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <div className="nx-strat-name" style={{ color: "#d4d4d8", fontFamily: "var(--nx-font-mono)", fontSize: 12, fontWeight: 600, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    {s.name} <span style={{ color: "#d4d4d8", fontSize: 9 }}>{s.style}</span>
                    {(() => {
                      const v = s.validation;
                      if (!v) return null;
                      if (v.status === "validating") return <span title="Walk-forward validation running" style={{ fontSize: 9, color: "#a1a1aa", border: "1px solid #232327", borderRadius: 999, padding: "1px 5px" }}>⏳ VALIDATING</span>;
                      if (v.status === "pending_oi") return <span title="Awaiting OI history to validate the confluence signal" style={{ fontSize: 9, color: "#d4d4d8", border: "1px solid #33333a", borderRadius: 999, padding: "1px 5px" }}>⏳ OI PENDING</span>;
                      if (v.status === "pending_basis") return <span title="Awaiting enough recorded basis history to walk-forward the basis stack" style={{ fontSize: 9, color: "#d4d4d8", border: "1px solid #33333a", borderRadius: 999, padding: "1px 5px" }}>⏳ BASIS PENDING</span>;
                      if (v.status !== "done") return null;
                      // The walk-forward's own numbers, no verdict word.
                      return <span title="Walk-forward replay: markets that ended net positive, and time slices (one market, one fold) that did" style={{ fontSize: 9, color: C.info, border: `1px solid ${C.border}`, borderRadius: 999, padding: "1px 5px" }}>{v.posSymbols}/{v.totalSymbols} markets+ · {v.foldConsistency}% folds+</span>;
                    })()}
                  </div>
                  <div className="nx-strat-meta" style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 9, marginTop: 2 }}>
                    by {s.owner.slice(0, 6)}…{s.owner.slice(-4)} · {humanSignalMode(s.config.signalMode)} · {s.config.leverage}x
                    {s.author && s.author.trades > 0
                      ? <span style={{ color: s.author.netPnl >= 0 ? "#3ecf8e" : "#f7525f" }}>{`  ·  record ${s.author.winRate}% win, ${s.author.netPnl >= 0 ? "+" : ""}$${s.author.netPnl} (${s.author.trades}t)`}</span>
                      : <span style={{ color: "#a1a1aa" }}>  ·  no live record yet</span>}
                    {s.backtest ? <span style={{ color: "#a1a1aa" }}>{`  ·  bt ${s.backtest.netUsd >= 0 ? "+" : ""}$${s.backtest.netUsd}*`}</span> : ""}
                  </div>
                </div>
                <button onClick={() => copyStrategy({ ...s, config: { ...s.config, mode: "PAPER" } })} title={CLONE_TIP} className="nx-pill-dark" style={{ ...btnPrimary, fontSize: 12, padding: "5px 14px", flexShrink: 0 }}>{CLONE_LABEL}</button>
              </div>
            ))}
            <div style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 9, marginTop: 4 }}>*bt = backtest hypothesis; ranking uses the author’s real closed record. Tag = our walk-forward replay: markets net positive · share of time folds positive.</div>
          </div>
        )}
      </div>
    </>
  );
}

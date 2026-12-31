// The Agent tab's fork card (borst 2026-12-26): whose strategy it was forked from, what you changed, and your fork's record beside the
// original's over the same time. Every number and sentence comes finished from GET /agent/:wallet/fork (lab-api routes-fork.mjs,
// rules app/lib/forkRecord.mjs); the original's record is only read. Green / red on the money only.
import { lazy, Suspense, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { C, MONO, UI } from "@/config/theme";
import { AGENT_API } from "@/pages/lab/agentTypes";
import { forkChanges, picksOf } from "@/lib/forkConfig.mjs";
import { shortName } from "@/lib/strategyNames.mjs";
import type { AgentConfig } from "@/pages/lab/types";
import type { ForkPicks } from "./ForkSheet";
import { SideWords } from "@/components/SideWords";

const ForkSheet = lazy(() => import("./ForkSheet"));
const { bright: BRIGHT, fog: FOG } = C.text;
const MUTED = FOG;
type Tone = "pos" | "neg" | "flat";
type Side = { trades: number; wonText: string; net: string; netTone: Tone; avg: string; avgTone: Tone; leftOut?: string; byHand?: string };
type Fork = { ok: true; of: string; changes: string[]; mine: Side; original: Side; open: number; line: string; basis: string };
const EVERY_MS = 2 * 60_000;
const ink = (t: Tone) => (t === "pos" ? C.pos : t === "neg" ? C.neg : BRIGHT);

/** undefined = reading, null = nothing running yet, "unread" = it couldn't be read. */
function useFork(wallet: string | null, refresh: string): Fork | null | "unread" | undefined {
  const [fork, setFork] = useState<Fork | null | "unread" | undefined>(undefined);
  useEffect(() => {
    if (!wallet) return;
    let live = true;
    const load = () => {
      if (document.visibilityState === "hidden") return;
      fetch(`${AGENT_API}/agent/${wallet}/fork`)
        .then(async (r) => { const d = (await r.json()) as Fork; if (live) setFork(r.ok && d?.ok ? d : r.status === 404 ? null : "unread"); })
        .catch(() => { if (live) setFork((held) => (held && held !== "unread" ? held : "unread")); });
    };
    load();
    const id = setInterval(load, EVERY_MS);
    document.addEventListener("visibilitychange", load);
    return () => { live = false; clearInterval(id); document.removeEventListener("visibilitychange", load); };
  }, [wallet, refresh]);
  return fork;
}

export default function ForkCard({ config, wallet, refresh }: { config: AgentConfig; wallet: string | null; refresh: string }) {
  const fork = useFork(wallet, refresh);
  const [editing, setEditing] = useState(false);
  const read = config.fork!.of, name = shortName(read);
  // what runs now, as saved; the form's own until there is one
  const changes = fork && fork !== "unread" ? fork.changes : (forkChanges(config) as string[]);
  const cell: React.CSSProperties = { fontFamily: MONO, fontSize: 14, fontWeight: 600, fontVariantNumeric: "tabular-nums", textAlign: "right", whiteSpace: "nowrap", color: BRIGHT };
  const label: React.CSSProperties = { fontFamily: UI, fontSize: 12.5, color: MUTED };
  const row = (what: string, pick: (s: Side) => string, tone?: (s: Side) => Tone) => fork && fork !== "unread" && (
    <>
      <span style={label}>{what}</span>
      {[fork.mine, fork.original].map((s, i) => <span key={i} style={{ ...cell, color: tone ? ink(tone(s)) : BRIGHT }}>{pick(s)}</span>)}
    </>
  );
  return (
    <section aria-label={`Your fork of ${name}`} className="nx-obsidian" style={{ marginBottom: 12, padding: "14px 16px", display: "grid", gap: 10, minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <h3 style={{ margin: 0, minWidth: 0, fontFamily: UI, fontSize: 15, fontWeight: 600, color: BRIGHT }}>
          Forked from <Link to={`/proof/paper/${encodeURIComponent(read)}`} style={{ color: BRIGHT, textDecorationColor: MUTED, textUnderlineOffset: 3 }}><SideWords text={name} /></Link>
        </h3>
        <button type="button" className="nx-pill-dark" onClick={() => setEditing(true)} style={{ flexShrink: 0, minHeight: 36, padding: "0 14px", fontFamily: UI, fontSize: 12.5, color: BRIGHT }}>Change</button>
      </div>
      <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 4, fontFamily: UI, fontSize: 13, lineHeight: 1.5, color: FOG }}>
        {changes.map((c) => <li key={c}><SideWords text={c} /></li>)}
      </ul>
      {fork === undefined || fork === null || fork === "unread" ? (
        <p role="status" style={{ margin: 0, fontFamily: UI, fontSize: 13, lineHeight: 1.5, color: MUTED }}>
          {fork === undefined ? "Reading its record…" : fork === null ? "Its record starts once you save it and it runs on paper." : "Its record couldn’t be read right now. Nothing is shown rather than a guess."}
        </p>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto auto", columnGap: 18, rowGap: 6, alignItems: "baseline", borderTop: `1px solid ${C.border}`, paddingTop: 10 }}>
            <span /><span style={{ ...label, textAlign: "right" }}>Yours</span><span style={{ ...label, textAlign: "right" }}>Original</span>
            {row("Net", (s) => s.net, (s) => s.netTone)}
            {row("Average trade", (s) => s.avg, (s) => s.avgTone)}
            {row("Won", (s) => s.wonText)}
          </div>
          <p style={{ margin: 0, fontFamily: UI, fontSize: 12, lineHeight: 1.5, color: MUTED }}>
            {fork.basis} {fork.line}{fork.open ? " Yours has a trade open now, not counted yet." : ""}{fork.mine.leftOut ? ` Yours: ${fork.mine.leftOut}.` : ""}{fork.mine.byHand ? ` Yours: ${fork.mine.byHand}.` : ""}{fork.original.leftOut ? ` The original: ${fork.original.leftOut}.` : ""}
          </p>
        </>
      )}
      {editing && <Suspense fallback={null}><ForkSheet read={read} initial={picksOf(config) as ForkPicks | null} onClose={() => setEditing(false)} /></Suspense>}
    </section>
  );
}

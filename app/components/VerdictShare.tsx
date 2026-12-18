// ── Share a recorded 30-trade paper verdict (borst 2026-12-11, FAIL day #2) ─────────────────────────────────────
// On the paper run's verdict block and the autopsy page. The post + the card link come from app/lib/verdictCard.mjs
// (the same words the card prints, GET /og/verdict/:read.png). The read's public name is the board's label (from the
// Lab snapshot the page already reads); nothing shows until a verdict is RECORDED. Sharing is a tap, never automatic.
import { useEffect, useState } from "react";
import { C } from "@/config/theme";
import { useLabSnapshot } from "@/hooks/useLabSnapshot";
import { readLabels, readTitle } from "@/lib/agentShowcase.mjs";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { errText } from "@/pages/lab/helpers";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { verdictCard, verdictShareText, verdictShareLink, verdictTweetHref, verdictCardVersion } from "@/lib/verdictCard.mjs";

const API = "https://og.nexustradinglabs.com";
const { bright: BRIGHT, fog: FOG, muted: MUTED } = C.text;

type Judgment = { recorded?: boolean; verdict?: string; judgedAt?: string | null } & Record<string, unknown>;
type Card = { state: string; verdict?: string };

/** `judgment` = the /signals/paper-judge/:read reply when the page already holds it; else this reads it once. */
export function VerdictShare({ axis, judgment }: { axis: string; judgment?: object | null }) {
  const isMobile = useIsMobile();
  const { part } = useLabSnapshot();
  const [own, setOwn] = useState<Judgment | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const given = judgment !== undefined;

  useEffect(() => {
    if (given) return;
    let alive = true;
    setOwn(null);
    sharedJson(`${API}/signals/paper-judge/${encodeURIComponent(axis)}`)
      .then((d: unknown) => { if (alive) setOwn((d as Judgment) ?? null); })
      .catch(() => { /* unread: nothing to share, the button stays hidden */ });
    return () => { alive = false; };
  }, [axis, given]);

  const j = (given ? judgment : own) as Judgment | null;
  if (!j?.recorded) return null;
  const labels = readLabels(part<{ axes?: unknown[] }>("board")) as Record<string, string>;
  const card = verdictCard(j, { read: axis, name: labels[axis] || readTitle(axis) }) as Card;
  if (card.state !== "recorded") return null;
  const text = verdictShareText(card) as string;
  const link = verdictShareLink(axis, j.judgedAt ?? null) as string;
  const image = `${API}/og/verdict/${encodeURIComponent(axis)}.png?v=${verdictCardVersion(card)}`;

  const copy = () => {
    navigator.clipboard?.writeText(`${text}\n${link}`)
      .then(() => { setCopied("Copied the post and its link."); setTimeout(() => setCopied(null), 2000); })
      .catch((e: unknown) => setCopied(`Couldn’t copy: ${errText(e)}`));
  };

  return (
    <div style={{ marginTop: 12, display: "flex", flexWrap: "wrap", alignItems: "center", gap: isMobile ? "8px 12px" : "8px 18px", fontSize: 13, overflowX: "clip" }}>
      <a href={verdictTweetHref(text, link)} target="_blank" rel="noopener noreferrer" style={{ color: BRIGHT, minHeight: 32, display: "inline-flex", alignItems: "center", flexShrink: 0 }}>𝕏 Post the verdict ({card.verdict})</a>
      <button type="button" onClick={copy}
        style={{ background: "none", border: `1px solid ${C.border}`, borderRadius: 6, color: FOG, fontSize: 13, padding: "6px 10px", minHeight: 32, cursor: "pointer", display: "inline-flex", alignItems: "center", flexShrink: 0 }}>
        Copy post + link
      </button>
      <a href={image} target="_blank" rel="noopener noreferrer" style={{ color: FOG, minHeight: 32, display: "inline-flex", alignItems: "center", flexShrink: 0 }}>See the card</a>
      {copied && <span role="status" style={{ color: MUTED, fontSize: 12.5, overflowWrap: "anywhere" }}>{copied}</span>}
    </div>
  );
}

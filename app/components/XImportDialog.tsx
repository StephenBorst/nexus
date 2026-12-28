// "Import from X" (borst 2026-12-18, MVP; rules app/lib/xCallImport.mjs, read route lab-api GET /x/post/:id).
// Paste a post's link → we read the post (server-side, so no third party sees the reader) and pre-fill the setup →
// the trader checks every field → "Post call" publishes through appendToLab, the Thesis Engine's own path. The call is
// graded by the same grader from the moment it is posted HERE; the post's time is shown as a fact, never graded.
// Nothing posts without the trader's tap. A bottom sheet on a phone, a centred dialog elsewhere. Ink only: a side is
// not money, so no green / red.

import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useEscapeKey } from "@/utils/a11y";
import { C } from "@/config/theme";
import { Button } from "@/components/ui";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { useLiveRows } from "@/hooks/useLivePrices";
import { useLabWallet, appendToLab } from "@/hooks/useLabAuth";
import { errText } from "@/pages/lab/helpers";
import {
  parseXUrl, extractXStatusUrl, parseCallText, draftFromParse, importProblems, entryVsMarkLine, postTimeLine, importedCall,
} from "@/lib/xCallImport.mjs";
import { lookupVerified, importBadge, postedRecordLine, SHARE_TIP } from "@/lib/xHandle.mjs";
import { SideWords } from "@/components/SideWords";

const SHEEN: import("react").CSSProperties = { position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" };

const API = "https://og.nexustradinglabs.com";
const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui)";

type Side = "LONG" | "SHORT" | null;
type Fields = { coin: string; side: Side; entry: string; stop: string; target: string };
type Source = { url: string; handle: string; id: string; postedAt: number };
const EMPTY: Fields = { coin: "", side: null, entry: "", stop: "", target: "" };

const READ_ERRORS: Record<string, string> = {
  not_found: "That post couldn’t be found. It may be deleted or from a private account. Paste its text below.",
  rate_limited: "Too many reads in a minute. Wait a moment, or paste the post’s text below.",
  bad_id: "That link doesn’t point to a post.",
};

export function XImportDialog({ walletAddress, onClose, initialLink }: {
  walletAddress: string | null;
  onClose: () => void;
  // A canonical post link from the share sheet (/feed?share_url=…, shareImport.mjs): seeded and read once on open.
  initialLink?: string;
}) {
  useEscapeKey(onClose);
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const labWallet = useLabWallet();
  const rows = useLiveRows();

  const [link, setLink] = useState(initialLink ?? "");
  const linkRef = useRef(link);
  linkRef.current = link;
  const [text, setText] = useState("");
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState("");
  const [fields, setFields] = useState<Fields>(EMPTY);
  const [read, setRead] = useState<{ notes: string[]; missing: string[]; targetDefaulted: boolean; extraTargets: number } | null>(null);
  const [posting, setPosting] = useState(false);
  const [postErr, setPostErr] = useState("");
  const [posted, setPosted] = useState<string | null>(null);

  // The source is the link as typed now: editing the link after a read can't leave an old post attached.
  const source = useMemo(() => parseXUrl(link) as Source | null, [link]);
  // Who holds the post's handle on Nexus, asked once per handle while the trader checks the fields. Slow or failed =
  // no badge, nothing blocked (xHandle.mjs lookupVerified / importBadge).
  const [lookup, setLookup] = useState<Awaited<ReturnType<typeof lookupVerified>> | null>(null);
  const handleNow = source?.handle ?? "";
  useEffect(() => {
    if (!handleNow) return;
    let live = true;
    void lookupVerified(handleNow, { api: API }).then((r) => { if (live) setLookup(r); });
    return () => { live = false; };
  }, [handleNow]);
  const badge = importBadge(lookup, handleNow, walletAddress);
  const recordLine = postedRecordLine(lookup, handleNow, walletAddress);
  const rowsRead = Object.keys(rows).length > 0;
  const coin = fields.coin.trim().toUpperCase();
  const mark = coin ? Number(rows[`PERP_${coin}_USDC`]?.mark_price) || null : null;
  const problems = useMemo(
    () => importProblems(fields, { source, listed: rowsRead ? (c: string) => !!rows[`PERP_${c}_USDC`] : null }),
    [fields, source, rowsRead, rows],
  );

  function fillFrom(postText: string) {
    const p = parseCallText(postText);
    const d = draftFromParse(p);
    setFields({ coin: d.coin, side: d.side as Side, entry: d.entry, stop: d.stop, target: d.target });
    setRead({ notes: p.notes, missing: p.missing, targetDefaulted: d.targetDefaulted, extraTargets: d.extraTargets });
  }

  async function readPost(l: string = link) {
    const p = parseXUrl(l);
    setReadNote("");
    // A typed-but-wrong link already has its hint under the input; only an empty field needs the note.
    if (!p) { if (!l.trim()) setReadNote("Paste a link to an X post, like x.com/handle/status/…"); return; }
    setReading(true);
    try {
      const res = await fetch(`${API}/x/post/${p.id}`);
      const body = (await res.json().catch(() => null)) as { text?: string; error?: string } | null;
      if (parseXUrl(linkRef.current)?.id !== p.id) return; // the link changed while X answered: that answer is for another post
      if (res.ok && typeof body?.text === "string") {
        setText(body.text);
        fillFrom(body.text);
      } else {
        setReadNote(READ_ERRORS[body?.error ?? ""] ?? "X didn’t answer. Paste the post’s text below and we’ll read the setup from it.");
      }
    } catch (e) {
      setReadNote(`Couldn’t reach the server (${errText(e)}). Paste the post’s text below.`);
    } finally {
      setReading(false);
    }
  }

  // Opened from the share sheet: read the shared post once, as if "Read post" was tapped. Nothing posts.
  const sharedRead = useRef(false);
  useEffect(() => {
    if (sharedRead.current || !initialLink) return;
    sharedRead.current = true;
    void readPost(initialLink);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialLink]);

  async function post() {
    if (!walletAddress || !source || problems.length || posting) return;
    setPosting(true);
    setPostErr("");
    try {
      const call = importedCall(fields, source);  // the server re-checks the link and the levels at publish
      const r = await appendToLab(walletAddress, labWallet, call);
      if (r.ok) setPosted(call.id);
      else setPostErr(r.error);
    } catch (e) {
      setPostErr(errText(e));
    } finally {
      setPosting(false);
    }
  }

  const set = (k: keyof Fields) => (v: string) => setFields((f) => ({ ...f, [k]: v }));
  const lines = [
    source ? postTimeLine(source.postedAt) : null,
    entryVsMarkLine(fields.entry, mark),
    read?.targetDefaulted ? "The post has no target: we set one at 1.5R (1.5× the stop distance). Change it if the post meant another." : null,
    read && read.extraTargets > 0 ? `The post lists ${read.extraTargets + 1} targets. A call is settled on one: we used the first. Change it if you like.` : null,
    ...(read?.notes ?? []),
    read && read.missing.length ? `Couldn’t read the ${read.missing.join(", ")} from the post. Fill ${read.missing.length > 1 ? "them" : "it"} in.` : null,
  ].filter(Boolean) as string[];

  const input = (label: string, value: string, onChange: (v: string) => void, opts: { decimal?: boolean; placeholder?: string } = {}) => (
    <label style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
      <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", color: C.text.muted }}>{label}</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} inputMode={opts.decimal ? "decimal" : "text"}
        placeholder={opts.placeholder} autoCapitalize={opts.decimal ? "off" : "characters"} autoCorrect="off" spellCheck={false}
        style={{ width: "100%", boxSizing: "border-box", minWidth: 0, background: C.inset, border: `1px solid ${C.borderStrong}`, borderRadius: 12,
          padding: "10px 10px", color: C.text.bright, fontFamily: MONO, fontSize: isMobile ? 16 : 13 }} />
    </label>
  );

  const sideBtn = (s: "LONG" | "SHORT") => {
    const on = fields.side === s;
    return (
      <button type="button" aria-pressed={on} onClick={() => setFields((f) => ({ ...f, side: s }))} className={on ? "nx-press nx-pill-silver" : "nx-press"}
        style={{ flex: 1, minHeight: 44, borderRadius: 9999, cursor: "pointer", fontFamily: UI, fontSize: 14, fontWeight: 600,
          ...(on ? { color: C.text.bright } : { background: "transparent", color: C.text.fog, border: `1px solid ${C.borderStrong}` }) }}>
        <SideWords text={s === "LONG" ? "↑ Long" : "↓ Short"} />
      </button>
    );
  };

  return (
    <div role="presentation" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,0.75)", display: "flex",
        alignItems: isMobile ? "flex-end" : "center", justifyContent: "center", padding: isMobile ? 0 : 16 }}>
      <div role="dialog" aria-modal="true" aria-label="Import a call from X"
        className="nx-obsidian" style={{ borderRadius: isMobile ? "18px 18px 0 0" : 18, padding: isMobile ? 16 : 20, paddingBottom: isMobile ? "calc(16px + var(--nx-safe-bottom, 0px))" : 20,
          width: "100%", maxWidth: isMobile ? "100%" : 460, maxHeight: isMobile ? "92vh" : "90vh", overflowY: "auto", boxSizing: "border-box" }}><span aria-hidden className="nx-sheen-panel" style={SHEEN} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontFamily: MONO, fontSize: 15, fontWeight: 600, color: C.text.bright }}>Import a call from X</div>
            <div style={{ fontFamily: UI, fontSize: 12.5, color: C.text.fog, marginTop: 4, lineHeight: 1.5 }}>
              Turn a setup you posted on X into a public call here.
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="nx-press"
            style={{ flexShrink: 0, width: 44, height: 44, background: "none", border: "none", color: C.text.fog, fontSize: 20, cursor: "pointer" }}>×</button>
        </div>

        {posted ? (
          <div style={{ fontFamily: UI, fontSize: 14, color: C.text.bright, lineHeight: 1.6 }}>
            <div style={{ marginBottom: 6 }}>Posted. Your {coin} <SideWords text={fields.side?.toLowerCase()} /> is live and counts from now.</div>
            <div style={{ fontSize: 12.5, color: C.text.muted, marginBottom: recordLine ? 6 : 14 }}>It shows on the feed with a “From X” link to the post.</div>
            {recordLine && source && (
              <div style={{ fontSize: 13, color: recordLine.verified ? C.text.bright : C.text.fog, marginBottom: 14 }}>
                {recordLine.line}{" "}
                <a href={`/feed/x/${encodeURIComponent(source.handle.toLowerCase())}`}
                  onClick={(e) => { e.preventDefault(); onClose(); navigate(`/feed/x/${encodeURIComponent(source.handle.toLowerCase())}`); }}
                  style={{ color: C.text.fog, textDecoration: "underline" }}>See @{source.handle}’s record</a>
              </div>
            )}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Button variant="primary" onClick={() => { onClose(); navigate(`/feed/thesis/${walletAddress}/${posted}`); }}>Open the call</Button>
              <Button onClick={onClose}>Done</Button>
            </div>
          </div>
        ) : (
          <>
            {/* 1. The post */}
            <label style={{ display: "block", fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", color: C.text.muted, marginBottom: 4 }} htmlFor="x-import-link">LINK TO YOUR POST</label>
            <div style={{ display: "flex", gap: 8, marginBottom: 6 }}>
              <input id="x-import-link" value={link}
                onChange={(e) => {
                  const val = e.target.value;
                  const extracted = extractXStatusUrl(val);
                  setLink(extracted ?? val);
                }}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData("text");
                  const extracted = extractXStatusUrl(pasted);
                  if (extracted) {
                    e.preventDefault();
                    setLink(extracted);
                  }
                }}
                placeholder="x.com/you/status/…"
                inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false}
                onKeyDown={(e) => { if (e.key === "Enter" && !reading && !e.nativeEvent.isComposing) void readPost(); }}
                style={{ flex: 1, minWidth: 0, width: "100%", boxSizing: "border-box", background: C.inset, border: `1px solid ${C.borderStrong}`, borderRadius: 12, padding: "10px 10px",
                  color: C.text.bright, fontFamily: MONO, fontSize: isMobile ? 16 : 13 }} />
              <Button onClick={() => void readPost()} disabled={reading || !link.trim() || !source} style={{ flexShrink: 0, minHeight: 44 }}>
                {reading ? "Reading…" : "Read post"}
              </Button>
            </div>
            {link.trim() && !source && (
              <div role="status" style={{ fontFamily: UI, fontSize: 12.5, color: C.text.fog, marginBottom: 8, lineHeight: 1.5 }}>
                Paste a link to an X post, like x.com/handle/status/…
              </div>
            )}
            {source && (
              <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "4px 8px", marginBottom: 8, minWidth: 0 }}>
                <span style={{ fontFamily: MONO, fontSize: 12, color: C.text.fog, overflowWrap: "anywhere" }}>Post by @{source.handle}</span>
                {badge && (
                  <span title={badge.line} style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.06em", color: C.text.bright, border: `1px solid ${C.borderStrong}`, borderRadius: 999, padding: "2px 8px", whiteSpace: "nowrap" }}>
                    ✓ {badge.badge}
                  </span>
                )}
                {badge && <span style={{ flexBasis: "100%", fontFamily: UI, fontSize: 12, color: C.text.muted, lineHeight: 1.45 }}>{badge.line}</span>}
              </div>
            )}
            {!initialLink && !source && (
              <div style={{ fontFamily: UI, fontSize: 12, color: C.text.muted, marginBottom: 8, lineHeight: 1.45 }}>{SHARE_TIP}</div>
            )}
            {readNote && <div role="status" style={{ fontFamily: UI, fontSize: 12.5, color: C.text.fog, marginBottom: 8, lineHeight: 1.5 }}>{readNote}</div>}

            <label style={{ display: "block", fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", color: C.text.muted, margin: "10px 0 4px" }} htmlFor="x-import-text">THE POST’S TEXT</label>
            <textarea id="x-import-text" value={text} onChange={(e) => setText(e.target.value)} rows={3}
              placeholder="Shorted $BTC here $45,060, Stops 45,510"
              style={{ width: "100%", boxSizing: "border-box", background: C.inset, border: `1px solid ${C.borderStrong}`, borderRadius: 12, padding: 10,
                color: C.text.fog, fontFamily: UI, fontSize: isMobile ? 16 : 13, lineHeight: 1.5, resize: "vertical" }} />
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
              <Button size="sm" onClick={() => fillFrom(text)} disabled={!text.trim()} style={{ minHeight: 44 }}>Read the setup</Button>
            </div>

            {/* 2. Check every field */}
            <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", color: C.text.muted, margin: "14px 0 8px" }}>CHECK EVERY FIELD</div>
            <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>{sideBtn("LONG")}{sideBtn("SHORT")}</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              {input("COIN", fields.coin, (v) => set("coin")(v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12)), { placeholder: "BTC" })}
              {input("ENTRY", fields.entry, set("entry"), { decimal: true })}
              {input("STOP", fields.stop, set("stop"), { decimal: true })}
              {input("TARGET", fields.target, set("target"), { decimal: true })}
            </div>

            {lines.length > 0 && (
              <ul style={{ margin: "12px 0 0", padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 6 }}>
                {lines.map((l) => <li key={l} style={{ fontFamily: UI, fontSize: 12.5, color: C.text.fog, lineHeight: 1.5 }}><SideWords text={l} /></li>)}
              </ul>
            )}

            {/* 3. What posting means */}
            <div style={{ marginTop: 14, padding: 12, border: `1px solid ${C.border}`, borderRadius: 12, background: C.surfaceAlt, fontFamily: UI, fontSize: 12.5, color: C.text.muted, lineHeight: 1.55 }}>
              Settled like every call here: from public price, the first touch of target or stop. The record starts when you post, not at the post’s time on X.
              Nexus can’t confirm who wrote the post, so the call goes on your record with a link back to it. A posted call can’t be edited or deleted.
            </div>

            {problems.length > 0 && (fields.coin || fields.entry || source) && (
              <ul style={{ margin: "12px 0 0", padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 4 }}>
                {problems.map((p) => <li key={p} style={{ fontFamily: UI, fontSize: 12.5, color: C.text.bright, lineHeight: 1.5 }}>· <SideWords text={p} /></li>)}
              </ul>
            )}
            {postErr && <div role="alert" style={{ fontFamily: UI, fontSize: 12.5, color: C.text.bright, marginTop: 10 }}>{postErr}</div>}

            <div style={{ marginTop: 14 }}>
              {walletAddress ? (
                <Button variant="primary" full size="lg" onClick={() => void post()} disabled={posting || problems.length > 0}>
                  {posting ? "Posting…" : "Post call"}
                </Button>
              ) : (
                <div style={{ fontFamily: UI, fontSize: 13, color: C.text.fog }}>Connect a wallet to post the call. It goes on that wallet’s record.</div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

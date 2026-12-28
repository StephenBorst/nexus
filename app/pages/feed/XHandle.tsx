// /feed/x/:handle — one X handle's record on Nexus (borst 2026-12-18; rules app/lib/xHandle.mjs, route lab-api
// GET /x/handle/:handle, claim POST /x/claim). Every public call imported from that handle's posts, by any wallet, one
// row per post, graded from when it was posted on Nexus. "Community-imported · unverified" until a wallet proves it
// holds the account (a code in the bio or a post), then the calls THAT wallet imported carry "Verified author".
// Hero = mono eyebrow → Manrope headline → one-line thesis (docs/design.md). Ink only, except a closed call's R.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAccount } from "@orderly.network/hooks";
import { L as C, TYPE } from "@/config/theme";
import { Button } from "@/components/ui";
import { readingShellClearLauncher } from "@/lib/pageShell.mjs";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { useLabWallet } from "@/hooks/useLabAuth";
import { errText } from "@/pages/lab/helpers";
import XHandleShareButton from "@/components/XHandleShareCard";
import { XImportDialog } from "@/components/XImportDialog";
import { bareTicker } from "@/utils/utils";
import { trackFunnel } from "@/lib/funnelClient.mjs";
import { xHandleView, xHandleTweetHref, xHandleShareLink, xHandleShareText, claimSharePrompt } from "@/lib/xHandleCard.mjs";
import {
  normalizeHandle, recordLines, claimCode, signXClaim, claimStoreKey, claimFresh, PICKED_LINE, VERIFY_LINE, UNVERIFIED_LABEL, XREAD_RETRY, claimNudgeLabel, earlierImportsLine, BIO_CODE_REMINDER,
} from "@/lib/xHandle.mjs";

const API = "https://og.nexustradinglabs.com";
const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui)";

type Stats = { total: number; closed: number; wins: number; losses: number; open: number; expired: number; winRate: number | null; netR: number | null };
type Row = {
  postId: string; sourcePost: string; wallet: string; id: string; symbol: string; direction: "LONG" | "SHORT";
  entry: number | null; stop: number | null; target: number | null; publishedAt: number | null;
  outcome: "WIN" | "LOSS" | "OPEN" | "EXPIRED"; r: number | null; byAuthor: boolean;
};
type Rec = {
  handle: string; display: string; stats: Stats; author: Stats | null; importers: number; label: string;
  verified: { wallet: string; at: number | null; via: string | null } | null; verifiedUnread: boolean; calls: Row[];
};

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const day = (t: number | null) => (t ? new Date(t).toISOString().slice(0, 10) : "—");
const price = (v: number | null) => (v == null ? "—" : v >= 1 ? String(Number(v.toPrecision(6))) : String(Number(v.toPrecision(4))));
const outcomeWord: Record<Row["outcome"], string> = { WIN: "Win", LOSS: "Loss", OPEN: "Open", EXPIRED: "Expired unfilled" };

export default function XHandlePage() {
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const { state } = useAccount();
  const walletAddress = ((state as { address?: string })?.address ?? null)?.toLowerCase() || null;
  const { handle: raw = "" } = useParams();
  const h = useMemo(() => normalizeHandle(raw), [raw]);
  const [rec, setRec] = useState<Rec | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [importOpen, setImportOpen] = useState(false);
  // The read number a claim happened at; the prompt waits for a read AFTER it (never judged on the pre-claim record).
  const [claimedAt, setClaimedAt] = useState<number | null>(null);
  const [loadedTick, setLoadedTick] = useState(-1);
  useEffect(() => { setClaimedAt(null); }, [h?.key, walletAddress]);

  useEffect(() => {
    if (!h) return;
    let live = true;
    setErr(null);
    fetch(`${API}/x/handle/${encodeURIComponent(h.key)}`)
      .then(async (r) => {
        const j = await r.json().catch(() => null);
        if (!live) return;
        if (!r.ok || !j) { setErr(j?.hint || "Couldn’t read this record right now. Try again in a minute."); return; }
        setRec(j as Rec);
        setLoadedTick(tick);
      })
      .catch(() => { if (live) setErr("Couldn’t read this record right now. Try again in a minute."); });
    return () => { live = false; };
  }, [h, tick]);

  const shell = { ...readingShellClearLauncher(isMobile, { top: isMobile ? 18 : 26 }), overflowX: "clip" as const, overflowWrap: "anywhere" as const };

  if (!h) {
    return (
      <div style={{ width: "100%", overflowX: "clip", minHeight: "60svh" }}>
        <div style={shell}>
          <button type="button" onClick={() => navigate("/feed")} style={{ display: "inline-flex", background: "none", border: "none", padding: "6px 0", marginBottom: 10, minHeight: 32, cursor: "pointer", fontFamily: UI, fontSize: 13, color: C.text.fog }}>← Feed</button>
          <div style={{ ...TYPE.micro, color: C.text.muted, marginBottom: 8 }}>X handle</div>
          <h1 style={{ ...TYPE.hero, color: C.text.bright, margin: 0 }}>That isn’t an X handle.</h1>
          <p style={{ ...TYPE.bodyLg, color: C.text.muted, margin: "10px 0 0" }}>Handles are 1 to 15 letters, numbers or underscores.</p>
        </div>
      </div>
    );
  }
  const shown = rec?.display || h.display;
  const lines = rec ? recordLines(rec) : null;

  return (
    <div style={{ width: "100%", overflowX: "clip", minHeight: "60svh" }}>
      <div style={shell}>
        <button type="button" onClick={() => navigate("/feed")} style={{ display: "inline-flex", background: "none", border: "none", padding: "6px 0", marginBottom: 10, minHeight: 32, cursor: "pointer", fontFamily: UI, fontSize: 13, color: C.text.fog }}>← Feed</button>
          <div style={{ ...TYPE.micro, color: C.text.muted, marginBottom: 8 }}>X handle · imported calls</div>
        <h1 style={{ ...TYPE.hero, color: C.text.bright, margin: 0 }}>@{shown}’s calls, settled on Nexus.</h1>
        <p style={{ ...TYPE.bodyLg, color: C.text.muted, margin: "10px 0 0", lineHeight: 1.5 }}>{PICKED_LINE}</p>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 16 }}>
          <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 600, color: rec?.verified ? C.text.bright : C.text.fog, border: `1px solid ${rec?.verified ? C.borderStrong : C.border}`, borderRadius: 999, padding: "4px 10px" }}>
            {rec?.verifiedUnread ? "Verification couldn’t be read" : lines?.label || UNVERIFIED_LABEL}
          </span>
          <a href={`https://x.com/${encodeURIComponent(h.key)}`} target="_blank" rel="noopener noreferrer nofollow" style={{ fontFamily: UI, fontSize: 13, color: C.text.fog, textDecoration: "none" }}>
            @{shown} on X ↗
          </a>
          {rec && <ShareOnX handleKey={h.key} rec={rec} />}
          {rec && <XHandleShareButton rec={rec} />}
        </div>

        {err && (
          <div role="status" style={{ marginTop: 18, fontFamily: UI, fontSize: 13, color: C.text.fog, lineHeight: 1.5 }}>
            {err} <button type="button" onClick={() => setTick((t) => t + 1)} style={{ background: "none", border: "none", color: C.text.bright, cursor: "pointer", fontFamily: UI, fontSize: 13, padding: 0, textDecoration: "underline" }}>Try again</button>
          </div>
        )}
        {!rec && !err && <div style={{ marginTop: 18, fontFamily: UI, fontSize: 13, color: C.text.muted }}>Reading the record…</div>}

        {rec && lines && (
          <>
            <div style={{ display: "grid", gridTemplateColumns: isMobile ? "repeat(2, minmax(0, 1fr))" : "repeat(4, minmax(0, 1fr))", gap: 1, background: C.border, border: `1px solid ${C.border}`, marginTop: 20 }}>
              <Tile label="Imported" value={String(rec.stats.total)} />
              <Tile label="Closed" value={String(rec.stats.closed)} />
              <Tile label="Win rate" value={lines.winRate} />
              <Tile label="Net R" value={lines.netR} money={rec.stats.netR} />
            </div>
            <div style={{ fontFamily: UI, fontSize: 12, color: C.text.muted, marginTop: 8, lineHeight: 1.5 }}>
              {lines.counts}. {lines.importers} Net R is the sum of each closed call’s own R; a win pays the R its levels set, a loss −1R.
            </div>
            {rec.verified && rec.author && (
              <div style={{ fontFamily: UI, fontSize: 13, color: C.text.fog, marginTop: 10, lineHeight: 1.5 }}>
                Posted by the verified wallet itself: {rec.author.total} call{rec.author.total === 1 ? "" : "s"}, {rec.author.closed} closed
                {rec.author.winRate != null ? `, ${Math.round(rec.author.winRate * 100)}% won` : ""}
                {rec.author.netR != null ? `, ${rec.author.netR > 0 ? "+" : ""}${rec.author.netR.toFixed(2)}R net` : ""}.
                {" "}Verified {day(rec.verified.at)} via {rec.verified.via === "post" ? "a post" : "the bio"}.
              </div>
            )}

            {claimedAt != null && loadedTick > claimedAt && (
              <ClaimSharePrompt handleKey={h.key} rec={rec} wallet={walletAddress}
                onImport={() => setImportOpen(true)} onRecheck={() => setTick((t) => t + 1)} onClose={() => setClaimedAt(null)} />
            )}
            <ClaimBox handleKey={h.key} display={shown} verifiedWallet={rec.verified?.wallet || null} onVerified={() => { setClaimedAt(tick); setTick((t) => t + 1); }}
              authorTotal={rec.verifiedUnread ? null : rec.author?.total ?? null} onImport={() => setImportOpen(true)} />

            <div style={{ ...TYPE.micro, color: C.text.muted, margin: "28px 0 10px" }}>Calls · newest first</div>
            {rec.calls.length === 0 ? (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "16px 14px", background: C.surface, border: `1px solid ${C.border}`, borderRadius: 18 }}>
                <div style={{ fontFamily: UI, fontSize: 13, color: C.text.muted, lineHeight: 1.5 }}>
                  No public calls imported from @{shown} yet.
                </div>
                <Button size="sm" onClick={() => setImportOpen(true)}>
                  Import a post from @{shown}
                </Button>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {rec.calls.map((c) => (
                  <div key={c.postId} style={{ border: `1px solid ${C.border}`, background: C.surface, padding: "10px 12px", minWidth: 0 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
                      <a href={`/feed/thesis/${c.wallet}/${c.id}`} onClick={(e) => { e.preventDefault(); navigate(`/feed/thesis/${c.wallet}/${c.id}`); }}
                        style={{ fontFamily: UI, fontSize: 13, fontWeight: 600, color: C.text.bright, textDecoration: "none" }}>
                        <span style={{ fontFamily: MONO }}>{bareTicker(c.symbol)}</span> {c.direction === "LONG" ? "↑ Long" : "↓ Short"}
                      </a>
                      <span style={{ fontFamily: MONO, fontSize: 13, fontWeight: 600, color: c.r == null ? C.text.fog : c.r > 0 ? C.pos : c.r < 0 ? C.neg : C.text.fog }}>
                        {outcomeWord[c.outcome]}{c.r != null ? ` ${c.r > 0 ? "+" : ""}${c.r.toFixed(2)}R` : ""}
                      </span>
                    </div>
                    <div style={{ fontFamily: MONO, fontSize: 12, color: C.text.fog, marginTop: 4 }}>
                      entry {price(c.entry)} · stop {price(c.stop)} · target {price(c.target)}
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 10px", fontFamily: UI, fontSize: 12, color: C.text.muted, marginTop: 4 }}>
                      <span>Posted on Nexus <span style={{ fontFamily: MONO }}>{day(c.publishedAt)}</span></span>
                      <span>{c.byAuthor ? "Verified author" : `Imported by ${short(c.wallet)}`}</span>
                      <a href={c.sourcePost} target="_blank" rel="noopener noreferrer nofollow" style={{ color: C.text.fog, textDecoration: "none" }}>Post on X ↗</a>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <p style={{ fontFamily: UI, fontSize: 12, color: C.text.faint, marginTop: 18, lineHeight: 1.5 }}>{VERIFY_LINE}</p>
          </>
        )}
      </div>
      {importOpen && (
        <XImportDialog
          walletAddress={walletAddress}
          onClose={() => setImportOpen(false)}
        />
      )}
    </div>
  );
}

/** "𝕏 Share on X": the post + the page link, which X unfurls into the handle's picture (rules xHandleCard.mjs). Hidden
 *  when the unfurl would have no picture (no calls on the shown slice). A tap, never automatic. */
function ShareOnX({ handleKey, rec }: { handleKey: string; rec: Rec }) {
  const view = useMemo(() => xHandleView(handleKey, rec), [handleKey, rec]);
  const href = xHandleTweetHref(view) as string | null;
  const link = xHandleShareLink(view) as string | null;
  const [msg, setMsg] = useState<string | null>(null);
  if (!href || !link) return null;
  const copy = () => {
    navigator.clipboard?.writeText(`${xHandleShareText(view)}\n${link}`)
      .then(() => { setMsg("Copied the post and its link."); setTimeout(() => setMsg(null), 2000); })
      .catch((e: unknown) => setMsg(`Couldn’t copy: ${errText(e)}`));
  };
  return (
    <>
      <a href={href} target="_blank" rel="noopener noreferrer" style={{ fontFamily: UI, fontSize: 13, fontWeight: 600, color: C.text.bright, textDecoration: "none", border: `1px solid ${C.borderStrong}`, borderRadius: 999, padding: "6px 10px", minHeight: 32, display: "inline-flex", alignItems: "center", flexShrink: 0 }}>
        𝕏 Share on X
      </a>
      <button type="button" onClick={copy} style={{ background: "none", border: `1px solid ${C.border}`, borderRadius: 999, color: C.text.fog, fontFamily: UI, fontSize: 13, padding: "6px 10px", minHeight: 32, cursor: "pointer", display: "inline-flex", alignItems: "center", flexShrink: 0 }}>
        Copy post + link
      </button>
      {msg && <span role="status" style={{ fontFamily: UI, fontSize: 12, color: C.text.muted, flexBasis: "100%" }}>{msg}</span>}
    </>
  );
}

/** Right after a successful claim: share the verified record (or import the first call, or check again while the
 *  store catches up). Rules: claimSharePrompt in xHandleCard.mjs, read from the RE-READ record only. */
function ClaimSharePrompt({ handleKey, rec, wallet, onImport, onRecheck, onClose }: {
  handleKey: string; rec: Rec; wallet: string | null; onImport: () => void; onRecheck: () => void; onClose: () => void;
}) {
  const view = useMemo(() => xHandleView(handleKey, rec), [handleKey, rec]);
  const p = claimSharePrompt(view, rec, wallet) as
    | { kind: "share"; title: string; line: string; href: string; link: string; text: string }
    | { kind: "import" | "pending"; line: string }
    | null;
  if (!p) return null;
  const link = { fontFamily: UI, fontSize: 13, fontWeight: 600, color: C.text.bright, textDecoration: "none", border: `1px solid ${C.borderStrong}`, borderRadius: 999, padding: "6px 10px", minHeight: 32, display: "inline-flex", alignItems: "center", flexShrink: 0 } as const;
  const quiet = { background: "none", border: "none", color: C.text.fog, fontFamily: UI, fontSize: 13, padding: "6px 4px", minHeight: 32, cursor: "pointer" } as const;
  return (
    <div role="status" style={{ marginTop: 22, border: `1px solid ${C.borderStrong}`, background: C.surface, padding: "14px 14px 12px", minWidth: 0 }}>
      <div style={{ fontFamily: UI, fontSize: 14, fontWeight: 600, color: C.text.bright }}>{p.kind === "share" ? p.title : p.kind === "import" ? "You’re verified." : "Linked."}</div>
      <div style={{ fontFamily: UI, fontSize: 13, color: C.text.muted, marginTop: 4, lineHeight: 1.5 }}>{p.line}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 10 }}>
        {p.kind === "share" && <a href={p.href} target="_blank" rel="noopener noreferrer" style={link} onClick={() => { trackFunnel("claim_share_click"); }}>𝕏 Share your verified record</a>}
        {p.kind === "import" && <Button size="sm" variant="primary" onClick={onImport}>Import your first call</Button>}
        {p.kind === "pending" && <Button size="sm" onClick={onRecheck}>Check again</Button>}
        <button type="button" onClick={onClose} style={quiet}>Not now</button>
      </div>
    </div>
  );
}

function Tile({ label, value, money }: { label: string; value: string; money?: number | null }) {
  const tone = money == null || money === 0 ? C.text.bright : money > 0 ? C.pos : C.neg;
  return (
    <div style={{ background: C.surface, padding: "12px 12px 10px", minWidth: 0 }}>
      <div style={{ ...TYPE.micro, color: C.text.muted }}>{label}</div>
      <div style={{ ...TYPE.valueLg, color: tone, marginTop: 4 }}>{value}</div>
    </div>
  );
}

const CHECK_ERRORS: Record<string, string> = {
  rate_limited: "Too many checks just now. Wait a minute and try again.",
  unread: XREAD_RETRY,
};

/** "Claim your handle": a code tied to this wallet → the bio or a post → one signature → the server reads X and binds. */
function ClaimBox({ handleKey, display, verifiedWallet, onVerified, authorTotal, onImport }: { authorTotal: number | null; onImport: () => void; handleKey: string; display: string; verifiedWallet: string | null; onVerified: () => void }) {
  const { state } = useAccount();
  const address = ((state as { address?: string })?.address ?? null)?.toLowerCase() || null;
  const labWallet = useLabWallet();
  const [open, setOpen] = useState(false);
  const [issuedAt, setIssuedAt] = useState<number | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [postUrl, setPostUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [justVerified, setJustVerified] = useState(false);

  const isEvm = !!address && /^0x[0-9a-f]{40}$/.test(address);
  const mine = !!address && verifiedWallet === address;

  const start = useCallback(async () => {
    if (!isEvm || !address) return;
    let t: number | null = null;
    try { t = Number(localStorage.getItem(claimStoreKey(address, handleKey))) || null; } catch { t = null; }
    if (!t || !claimFresh(t, Date.now())) {
      t = Date.now();
      try { localStorage.setItem(claimStoreKey(address, handleKey), String(t)); } catch { /* the code still works this visit */ }
    }
    setIssuedAt(t);
    setCode(await claimCode(address, handleKey, t));
    setOpen(true);
    setMsg(null);
  }, [address, handleKey, isEvm]);

  useEffect(() => { setOpen(false); setCode(null); setIssuedAt(null); }, [address, handleKey]);

  const check = async () => {
    if (!address || !code || issuedAt == null || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const sig = await signXClaim(handleKey, address, labWallet, code, issuedAt);
      const r = await fetch(`${API}/x/claim`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handle: handleKey, wallet: address, issuedAt, sig, ...(postUrl.trim() ? { postUrl: postUrl.trim() } : {}) }),
      });
      const j = await r.json().catch(() => null);
      if (r.ok && j?.ok) {
        try { localStorage.removeItem(claimStoreKey(address, handleKey)); } catch { /* fine */ }
        setMsg(`Verified. @${display} is linked to this wallet.`);
        setOpen(false);
        setJustVerified(true);
        onVerified();
      } else {
        setMsg(j?.hint || CHECK_ERRORS[j?.error] || XREAD_RETRY);
      }
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const copy = () => {
    if (!code) return;
    navigator.clipboard?.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {});
  };

  return (
    <div style={{ marginTop: 22, border: `1px solid ${C.border}`, background: C.surfaceAlt, padding: "14px 14px 12px", minWidth: 0 }}>
      <div style={{ fontFamily: UI, fontSize: 14, fontWeight: 600, color: C.text.bright }}>{mine ? "This handle is linked to your wallet." : "Is this your account?"}</div>
      <div style={{ fontFamily: UI, fontSize: 13, color: C.text.muted, marginTop: 4, lineHeight: 1.5 }}>
        {mine
          ? "Calls you import from its posts show “Verified author”. Calls other wallets imported stay community-imported."
          : `Prove you control @${display}: put a short code in its bio or in a post, then check. Calls you import from it will show “Verified author”.`}
      </div>
      {!mine && !open && (
        <div style={{ marginTop: 10 }}>
          {isEvm
            ? <Button size="sm" onClick={() => { void start(); }}>Claim @{display}</Button>
            : <div style={{ fontFamily: UI, fontSize: 12, color: C.text.fog }}>{address ? "Claiming a handle needs an EVM wallet for now." : "Connect a wallet to claim this handle."}</div>}
        </div>
      )}
      {!mine && open && code && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ fontFamily: UI, fontSize: 13, color: C.text.fog, lineHeight: 1.5 }}>
            1. Add this code to @{display}’s bio, or post it from @{display}. It works for 24 hours and only for this wallet.
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <code style={{ fontFamily: MONO, fontSize: 16, color: C.text.bright, border: `1px solid ${C.borderStrong}`, padding: "6px 10px", userSelect: "all" }}>{code}</code>
            <Button size="sm" variant="ghost" onClick={copy}>{copied ? "Copied" : "Copy"}</Button>
          </div>
          <label style={{ fontFamily: UI, fontSize: 13, color: C.text.fog, lineHeight: 1.5, display: "flex", flexDirection: "column", gap: 6 }}>
            2. Posted it instead? Paste the post’s link (leave empty to check the bio).
            <input value={postUrl} onChange={(e) => setPostUrl(e.target.value)} placeholder={`https://x.com/${display}/status/…`} inputMode="url"
              style={{ fontFamily: MONO, fontSize: 13, color: C.text.bright, background: C.surface, border: `1px solid ${C.border}`, padding: "8px 10px", width: "100%", boxSizing: "border-box", minWidth: 0 }} />
          </label>
          <div style={{ fontFamily: UI, fontSize: 13, color: C.text.fog }}>3. Sign once with your wallet. It moves no funds.</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><Button size="sm" variant="primary" onClick={() => { void check(); }} disabled={busy}>{busy ? "Checking…" : "Sign and check"}</Button><Button size="sm" variant="ghost" onClick={() => { setOpen(false); setMsg(null); }} disabled={busy}>Cancel</Button></div>
        </div>
      )}
      {msg && <div role="status" style={{ fontFamily: UI, fontSize: 13, color: C.text.fog, marginTop: 10, lineHeight: 1.5 }}>{msg}</div>}
      {mine && justVerified && (
        <div style={{ fontFamily: UI, fontSize: 13, color: C.text.fog, marginTop: 8, lineHeight: 1.5 }}>{BIO_CODE_REMINDER}</div>
      )}
      {mine && justVerified && earlierImportsLine(authorTotal, display) && (
        <div style={{ fontFamily: UI, fontSize: 13, color: C.text.bright, marginTop: 8, lineHeight: 1.5 }}>{earlierImportsLine(authorTotal, display)}</div>
      )}
      {mine && justVerified && (
        <div style={{ marginTop: 10 }}>
          <Button size="sm" variant="primary" onClick={onImport}>{claimNudgeLabel(authorTotal)}</Button>
        </div>
      )}
      {verifiedWallet && !mine && (
        <div style={{ fontFamily: UI, fontSize: 12, color: C.text.muted, marginTop: 10, lineHeight: 1.5 }}>
          Linked now to <span style={{ fontFamily: MONO }}>{short(verifiedWallet)}</span>. A newer check from the account moves it.
        </div>
      )}
    </div>
  );
}

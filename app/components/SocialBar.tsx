// SocialBar — the native, inline social layer for a call (thesis), used on the feed,
// trader profiles, and call permalinks so engagement looks/behaves identically. Real-
// feed behaviour (X / Instagram / Slack), no pop-ups:
//   • Like is a ONE-TAP optimistic toggle. Extra reactions live as inline word chips
//     (Moon, Up, Down, Hold, Called, Rekt) + an add-picker — one tap each, no panel.
//     Words and line marks only, no emoji (app/lib/socialReactions.mjs).
//   • Comments are INLINE — a "view N comments" expander + an "Add a comment…" line.
//     Your own comment appears INSTANTLY (optimistic) before the round-trip.
//   • A "· N new" nudge pulses on the Comment action when the count rises while you're
//     looking (live polling feeds it), so live actually feels live.
//   • Every action is LABELLED on every breakpoint — no hover-only meaning.
// Counts come from the feed's batched /comments/counts call (or a self-fetch when the
// host surface doesn't batch — `autoload`). Open threads poll for live updates.
import { X as LxX } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { fetchComments, fetchReactions, addComment, deleteComment, toggleReaction, type Comment } from "@/hooks/useComments";
import { useLabWallet } from "@/hooks/useLabAuth";
import { LIKE_REACTION, REACTION_PICKER, reactionLabel } from "@/lib/socialReactions.mjs";

function relTime(ts: number): string {
  const m = Math.floor((Date.now() - ts) / 60000);
  const h = Math.floor(m / 60), d = Math.floor(h / 24);
  if (d > 0) return `${d}d`;
  if (h > 0) return `${h}h`;
  if (m > 0) return `${m}m`;
  return "now";
}
const short = (w: string) => `${w.slice(0, 6)}…${w.slice(-4)}`;

// Line icons for the action bar (same stroke as the top-nav envelope). A reaction's stored
// key is never its artwork: every button and chip wears a line mark plus its word.
const ICON_PATHS: Record<string, React.ReactNode> = {
  like: <path d="M12 21c-4 0-7-2.7-7-6.6 0-3.4 2.6-5.4 3.7-8.4.3 1.8 1.4 2.9 2.3 3.4C11.3 6.3 12.8 4 15 3c-.3 2.6.8 4.5 2 6 1.2 1.5 2 3 2 5.3C19 18.3 16 21 12 21z" />,
  comment: <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z" />,
  share: <><path d="M7 17 17 7" /><path d="M8 7h9v9" /></>,
  trade: <><path d="M7 4v16" /><path d="M3 8l4-4 4 4" /><path d="M17 20V4" /><path d="M13 16l4 4 4-4" /></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>,
  message: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
  react: <><path d="M12 5v14" /><path d="M5 12h14" /></>,
};

// One flat silver line mark per reaction word (Smoky Obsidian Mercury: obsidian chip,
// white/silver stroke, no colour). Keyed by the word reactionLabel returns; an unknown
// stored key falls back to the plain diamond under the word "React".
const REACTION_MARKS: Record<string, React.ReactNode> = {
  Moon: <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z" />,
  Up: <><path d="M3 17l6-6 4 4 7-8" /><path d="M15 7h5v5" /></>,
  Down: <><path d="M3 7l6 6 4-4 7 8" /><path d="M15 17h5v-5" /></>,
  Hold: <><path d="M12 3l7 9-7 9-7-9z" /><path d="M5 12h14" /></>,
  Called: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" /></>,
  Rekt: <><path d="M7 21v-4a7 7 0 1 1 10 0v4" /><path d="M7 21h10" /><path d="M10 21v-3M14 21v-3" /><path d="M9.5 12h.01M14.5 12h.01" /></>,
  Hit: <path d="M4 12.5l5 5L20 6.5" />,
  Miss: <><path d="M6 6l12 12" /><path d="M18 6L6 18" /></>,
  React: <path d="M12 3l7 9-7 9-7-9z" />,
};

function ReactionMark({ label }: { label: string }) {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ flexShrink: 0 }}>
      {REACTION_MARKS[label] ?? REACTION_MARKS.React}
    </svg>
  );
}

function Action({ icon, label, onClick, active, href }: {
  icon: keyof typeof ICON_PATHS; label: string; onClick?: () => void; active?: boolean; href?: string;
}) {
  const style: React.CSSProperties = {
    display: "inline-flex", alignItems: "center", gap: 6, background: "none", border: "none",
    color: active ? "#ededf0" : "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 13, fontWeight: 500,
    cursor: "pointer", padding: "6px 5px", borderRadius: 6, textTransform: "none", letterSpacing: 0, minHeight: 32, flexShrink: 0,
    textDecoration: "none", whiteSpace: "nowrap",
  };
  const body = (
    <>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {ICON_PATHS[icon]}
      </svg>
      {label}
    </>
  );
  return href
    ? <a className="nx-btn" href={href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} style={style}>{body}</a>
    : <button className="nx-btn" onClick={(e) => { e.stopPropagation(); onClick?.(); }} style={style}>{body}</button>;
}

export function SocialBar({
  thesisId, walletAddress, authorWallet, take,
  initialReactions, initialYouReacted, initialCommentCount = 0,
  shareHref, onTrade, onCopy, canCopy, onMessage, canMessage, autoload = false, defaultOpen = false,
}: {
  thesisId: string;
  walletAddress: string | null;
  // Where the server finds the author to notify: a call's author wallet, or (for a spot take) the
  // take's token. The server reads author, market and side from storage; nothing else is sent.
  authorWallet?: string;
  take?: { chain: string; ca: string };
  initialReactions?: Record<string, number>;
  initialYouReacted?: string[];
  initialCommentCount?: number;
  shareHref?: string;
  /** Opens the trade page on this coin and side. Never gated on a wallet. */
  onTrade?: () => void;
  onCopy?: () => void;
  canCopy?: boolean;
  onMessage?: () => void;
  canMessage?: boolean;
  // Surfaces without a batched social fetch (trader profiles) set this so the bar fetches
  // its own reactions + comments on mount. The feed leaves it off and seeds from the
  // batched /comments/counts call instead (no per-card requests).
  autoload?: boolean;
  // Dedicated pages (a call's permalink) show the thread expanded from the start.
  defaultOpen?: boolean;
}) {
  const labWallet = useLabWallet(); // likes, comments and deletes are signed (Lab signature)
  const ref = take ? { take } : { authorWallet };
  const [reactions, setReactions] = useState<Record<string, number>>(initialReactions ?? {});
  const [youReacted, setYouReacted] = useState<string[]>(initialYouReacted ?? []);
  const [count, setCount] = useState(initialCommentCount);
  const [open, setOpen] = useState(defaultOpen);
  const [comments, setComments] = useState<Comment[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState(false);
  const [seen, setSeen] = useState(initialCommentCount);

  const walletLower = walletAddress?.toLowerCase() ?? "";

  // Once you tap a reaction, your local state is authoritative — a live poll landing
  // mid-flight must not stomp the optimistic toggle back. Comment count syncs live
  // regardless (it isn't affected by the reaction race).
  const interacted = useRef(false);
  useEffect(() => {
    if (!interacted.current) { setReactions(initialReactions ?? {}); setYouReacted(initialYouReacted ?? []); }
  }, [initialReactions, initialYouReacted]);
  useEffect(() => { setCount(initialCommentCount); }, [initialCommentCount]);

  // While the thread is open you've "seen" everything, so the nudge tracks the count;
  // once closed, new comments arriving (via polling) push count past `seen` → "· N new".
  useEffect(() => { if (open) setSeen(count); }, [open, count]);
  const newN = !open ? Math.max(0, count - seen) : 0;

  // Self-fetch reactions + comments when the host surface doesn't batch them.
  useEffect(() => {
    if (!autoload) return;
    let dead = false;
    Promise.all([fetchComments(thesisId), fetchReactions(thesisId)]).then(([c, r]) => {
      if (dead) return;
      setComments(c); setCount(c.length); setSeen(c.length); setLoaded(true);
      if (interacted.current) return;
      const counts: Record<string, number> = {}; const you: string[] = [];
      for (const [key, list] of Object.entries(r)) {
        const arr = Array.isArray(list) ? list : [];
        if (arr.length) counts[key] = arr.length;
        if (walletLower && arr.some((w) => String(w).toLowerCase() === walletLower)) you.push(key);
      }
      setReactions(counts); setYouReacted(you);
    }).catch(() => { /* ignore */ });
    return () => { dead = true; };
  }, [autoload, thesisId, walletLower]);

  // Live thread — while comments are open, poll for new ones so the discussion updates
  // in place with no manual refresh. Pauses while the tab is hidden.
  useEffect(() => {
    if (!open) return;
    const iv = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      fetchComments(thesisId).then((c) => { setComments(c); setCount(c.length); }).catch(() => { /* ignore */ });
    }, 12000);
    return () => clearInterval(iv);
  }, [open, thesisId]);

  async function react(key: string) {
    if (!walletAddress) return;
    interacted.current = true;
    setPicker(false);
    const has = youReacted.includes(key);
    setYouReacted((y) => (has ? y.filter((e) => e !== key) : [...y, key]));       // optimistic
    setReactions((r) => ({ ...r, [key]: Math.max(0, (r[key] || 0) + (has ? -1 : 1)) }));
    try { await toggleReaction(thesisId, key, walletAddress, labWallet, ref); }
    catch {
      setYouReacted((y) => (has ? [...y, key] : y.filter((e) => e !== key)));
      setReactions((r) => ({ ...r, [key]: Math.max(0, (r[key] || 0) + (has ? 1 : -1)) }));
    }
  }

  async function loadThread() {
    if (loaded) return;
    setLoading(true);
    try { const c = await fetchComments(thesisId); setComments(c); setCount(c.length); setLoaded(true); }
    catch { /* ignore */ } finally { setLoading(false); }
  }
  function toggleThread() { const next = !open; setOpen(next); if (next && !loaded) void loadThread(); }

  async function submit() {
    if (!walletAddress || !text.trim() || busy) return;
    const bodyText = text.trim();
    const temp: Comment = { id: `temp_${Date.now()}`, wallet: walletLower, text: bodyText, createdAt: Date.now() };
    setComments((cs) => [temp, ...cs]);   // optimistic — your comment appears instantly (newest-first)
    setCount((n) => n + 1);
    setText(""); setOpen(true); setLoaded(true); setBusy(true);
    try {
      await addComment(thesisId, walletAddress, labWallet, bodyText, ref);
      const c = await fetchComments(thesisId); setComments(c); setCount(c.length);   // reconcile
    } catch {
      setComments((cs) => cs.filter((x) => x.id !== temp.id)); setCount((n) => Math.max(0, n - 1)); setText(bodyText);
    } finally { setBusy(false); }
  }

  async function remove(id: string) {
    if (!walletAddress) return;
    try { await deleteComment(thesisId, id, walletAddress, labWallet); const c = comments.filter((x) => x.id !== id); setComments(c); setCount(c.length); }
    catch { /* ignore */ }
  }

  const likeCount = reactions[LIKE_REACTION] || 0;
  // Any stored reaction except Like renders as a word chip (legacy Hit / Miss included),
  // so no existing count is lost when the picker changes.
  const chips = Object.keys(reactions).filter((k) => k !== LIKE_REACTION && (reactions[k] || 0) > 0);

  return (
    <div style={{ borderTop: "1px solid #232327", marginTop: 8 }}>
      {/* Action bar — labelled, native, always visible */}
      <div style={{ display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap", padding: "6px 2px" }}>
        <Action icon="like" label={`Like${likeCount ? ` ${likeCount}` : ""}`} onClick={() => react(LIKE_REACTION)} active={youReacted.includes(LIKE_REACTION)} />
        <Action icon="comment" label={`Comment${count ? ` ${count}` : ""}${newN ? ` · ${newN} new` : ""}`} onClick={toggleThread} active={open || newN > 0} />
        {shareHref && <Action icon="share" label="Share" href={shareHref} />}
        {onTrade && <Action icon="trade" label="Trade" onClick={onTrade} active />}
        {canCopy && onCopy && <Action icon="copy" label="Copy" onClick={onCopy} />}
        {canMessage && onMessage && <Action icon="message" label="Message" onClick={onMessage} />}
        {walletAddress && <Action icon="react" label="React" onClick={() => setPicker((p) => !p)} active={picker} />}
      </div>

      {/* Reaction word chips + the add-a-reaction picker. Flat obsidian chips, silver
          line mark and word in the UI face, count in mono; the row wraps, so at 360px
          the six picker words simply take a second line instead of scrolling sideways. */}
      {(chips.length > 0 || picker) && (
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", padding: "0 4px 6px" }}>
          {chips.map((k) => {
            const mine = youReacted.includes(k);
            const label = reactionLabel(k);
            return (
              <button key={k} onClick={(ev) => { ev.stopPropagation(); react(k); }} title={mine ? `Remove ${label}` : label}
                aria-label={mine ? `Remove ${label} reaction` : `${label} reaction`} aria-pressed={mine}
                style={{ display: "inline-flex", alignItems: "center", gap: 5, maxWidth: "100%", background: mine ? "#181b20" : "#050608", border: `1px solid ${mine ? "#ededf0" : "#232327"}`, borderRadius: 20, color: mine ? "#ededf0" : "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 12, fontWeight: 500, lineHeight: 1, padding: "5px 9px", cursor: "pointer", whiteSpace: "nowrap" }}>
                <ReactionMark label={label} />{label}<span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10 }}>{reactions[k]}</span>
              </button>
            );
          })}
          {picker && REACTION_PICKER.map(({ key, label }) => {
            const mine = youReacted.includes(key);
            return (
              <button key={key} onClick={(ev) => { ev.stopPropagation(); react(key); }} title={label}
                aria-label={`${label} reaction`} aria-pressed={mine}
                style={{ display: "inline-flex", alignItems: "center", gap: 5, maxWidth: "100%", background: mine ? "#181b20" : "#050608", border: `1px dashed ${mine ? "#ededf0" : "#33333a"}`, borderRadius: 20, color: mine ? "#ededf0" : "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 12, fontWeight: 500, lineHeight: 1, padding: "5px 9px", cursor: "pointer", whiteSpace: "nowrap" }}>
                <ReactionMark label={label} />{label}
              </button>
            );
          })}
        </div>
      )}

      {/* Inline thread — loads in place when expanded, no pop-up */}
      {open && (
        <div style={{ padding: "2px 2px 8px", display: "flex", flexDirection: "column", gap: 6 }}>
          {loading && <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#a1a1aa" }}>loading…</div>}
          {!loading && comments.length === 0 && (
            <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#a1a1aa" }}>No comments yet — start the discussion.</div>
          )}
          {comments.map((c) => {
            const pending = c.id.startsWith("temp_");
            return (
              <div key={c.id} style={{ background: "#050608", border: "1px solid #232327", borderRadius: 12, padding: "7px 10px", opacity: pending ? 0.6 : 1 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 3 }}>
                  <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#a1a1aa" }}>
                    {short(c.wallet)}<span style={{ marginLeft: 8 }}>{pending ? "sending…" : relTime(c.createdAt)}</span>
                  </span>
                  {!pending && c.wallet === walletLower && (
                    <button onClick={() => remove(c.id)} title="Delete" style={{ background: "none", border: "none", color: "#a1a1aa", cursor: "pointer", fontFamily: "var(--nx-font-ui)", fontSize: 12, padding: 0 }}><LxX size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /></button>
                  )}
                </div>
                <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#a1a1aa", lineHeight: 1.5, wordBreak: "break-word" }}>{c.text}</div>
              </div>
            );
          })}
        </div>
      )}

      {/* Compose — inline when comments are open (keeps a dense feed clean), not a pop-up */}
      {walletAddress && open && (
        <div style={{ display: "flex", gap: 6, alignItems: "center", padding: "0 2px 8px" }}>
          <input
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, 280))}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void submit(); } }}
            placeholder="Add a comment…"
            style={{ flex: 1, minWidth: 0, background: "#050608", border: "1px solid #232327", borderRadius: 20, color: "#ededf0", fontFamily: "var(--nx-font-mono)", fontSize: 11, padding: "7px 12px", outline: "none" }}
          />
          {text.trim() && (
            <button onClick={submit} disabled={busy} style={{ flexShrink: 0, background: "#181b20", border: "1px solid #ededf0", color: "#ededf0", fontFamily: "var(--nx-font-ui)", fontSize: 12, padding: "6px 12px", borderRadius: 20, cursor: busy ? "wait" : "pointer" }}>{busy ? "…" : "Post"}</button>
          )}
        </div>
      )}
    </div>
  );
}

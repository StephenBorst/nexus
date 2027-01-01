import { useEffect, useState, useCallback, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import { useXMTP } from "@/hooks/useXMTP";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { getLastRead, nsToMs, UNREAD_EVENT } from "@/utils/xmtpUnread";

/**
 * Top-right envelope icon with an unread badge.
 *
 * Only computes unread when the XMTP client is already cached/ready — it never
 * triggers a wallet signature prompt just to render a badge. When ready, it
 * re-counts on every inbound message (live stream), every 2 min and on return, counting threads
 * whose latest inbound message is newer than the stored "last read" time.
 */
export default function MessagesNavButton() {
  const { ready, getConversations, lastMessage, streamAllMessages, myInboxId } = useXMTP();
  const [unread, setUnread] = useState(0);
  const { pathname } = useLocation();
  const phone = useIsMobile(); // a dot on phones, like the bell; the count badge from 768px up
  // One count at a time: a burst of messages / read marks runs at most one more after it.
  const running = useRef(false);
  const again = useRef(false);

  const compute = useCallback(async (): Promise<void> => {
    if (!ready || (typeof document !== "undefined" && document.hidden)) return;
    if (running.current) { again.current = true; return; }
    running.current = true;
    try {
      // One sync for every thread, then local reads: the newest INBOUND chat message per
      // thread (setup messages left out). It used to re-sync and read each thread's whole
      // history, up to 20 network syncs on every incoming message.
      const convos = await getConversations({ syncMessages: true });
      let count = 0;
      for (const c of convos.slice(0, 20)) {
        let last;
        try {
          last = await lastMessage(c, myInboxId);
        } catch {
          continue;
        }
        if (!last) continue;
        if (nsToMs(last.sentAtNs) > getLastRead(c.id)) count++;
      }
      setUnread(count);
    } catch {
      /* ignore — transient sync errors */
    } finally {
      running.current = false;
    }
    if (again.current) { again.current = false; await compute(); }
  }, [ready, getConversations, lastMessage, myInboxId]);

  useEffect(() => {
    if (!ready) {
      setUnread(0);
      return;
    }
    compute();
    // Slow safety-net poll — the live stream below drives instant updates.
    const interval = setInterval(compute, 120_000);
    const onChange = () => compute();
    window.addEventListener(UNREAD_EVENT, onChange);
    document.addEventListener("visibilitychange", onChange);

    // Live stream: recompute the badge the instant any DM lands app-wide.
    let cancelled = false;
    let closer: (() => void) | null = null;
    streamAllMessages((msg) => {
      // Ignore our own outbound messages — they don't make a thread unread
      if (msg && (msg as { senderInboxId?: string }).senderInboxId === myInboxId) return;
      compute();
    })
      .then((c) => { if (cancelled) c(); else closer = c; })
      .catch(() => { /* stream unavailable — poll covers it */ });

    return () => {
      cancelled = true;
      if (closer) closer();
      clearInterval(interval);
      window.removeEventListener(UNREAD_EVENT, onChange);
      document.removeEventListener("visibilitychange", onChange);
    };
  }, [ready, compute, streamAllMessages, myInboxId]);

  const here = pathname.startsWith("/messages");

  return (
    <Link
      to="/messages"
      className="nx-nav-msg"
      aria-current={here ? "page" : undefined}
      title="Messages"
      aria-label={unread > 0 ? `Messages, ${unread} unread` : "Messages"}
      style={{
        position: "relative",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: phone ? 28 : 26,
        height: phone ? 44 : 28,
        boxSizing: "border-box",
        paddingLeft: phone ? 2 : 0,
        paddingRight: phone ? 0 : 2,
        flexShrink: 0,
        color: here ? "#f4f4f5" : "var(--oui-color-base-contrast-54, #d4d4d8)",
        textDecoration: "none",
      }}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2.5" y="4.5" width="19" height="15" rx="2.5" />
        <path d="M3 6l9 7 9-7" />
      </svg>
      {phone && unread > 0 && <span className="nx-nav-dot" style={{ right: 2 }} aria-hidden="true" />}
      {!phone && unread > 0 && (
        <span
          style={{
            position: "absolute",
            top: -2,
            right: -2,
            minWidth: 15,
            height: 15,
            padding: "0 4px",
            borderRadius: 8,
            background: "#f7525f",
            boxShadow: "0 0 6px rgba(247,82,95,0.7)",
            color: "#fff",
            fontFamily: "var(--nx-font-mono)",
            fontSize: 9,
            fontWeight: "bold",
            lineHeight: "15px",
            textAlign: "center",
            boxSizing: "border-box",
          }}
        >
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </Link>
  );
}

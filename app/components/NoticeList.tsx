// The rows of the bell's "Notices" tab: Orderly's delistings, listings and maintenance (rules app/lib/notices.mjs).
// A titled article's text is read from Orderly on the tap. Their words are printed as written; only https links open.
import { useState } from "react";
import { ago } from "@/lib/inbox.mjs";
import { noticeBody, noticeDetailUrl, noticeParts, type NoticeRow } from "@/lib/notices.mjs";

const title: React.CSSProperties = { overflowWrap: "anywhere" };

function Notice({ r, apiBaseUrl, brokerId }: { r: NoticeRow; apiBaseUrl: string; brokerId?: string }) {
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState<string | null>(null); // null = not read yet, "" = couldn’t be read
  const toggle = async () => {
    setOpen(!open);
    if (open || body) return;
    setBody(null);
    const reply = await fetch(noticeDetailUrl(apiBaseUrl, r.id, brokerId)).then((x) => x.json()).catch(() => null);
    setBody(noticeBody(reply, navigator.language));
  };
  const head = (
    <>
      <div className="nx-bell-meta">
        <span className="nx-bell-kind">{r.label}</span>
        {r.at > 0 && <span className="nx-bell-time">{ago(r.at)}</span>}
      </div>
      <div className="nx-bell-title" style={title}>{r.title}</div>
    </>
  );
  return (
    <div style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.06)" }}>
      {r.fetchable ? (
        <button type="button" className="nx-bell-row" aria-expanded={open} onClick={toggle} style={{ borderBottom: "none" }}>{head}</button>
      ) : (
        <div className="nx-bell-row" style={{ borderBottom: "none" }}>{head}</div>
      )}
      {open && (
        <div className="nx-bell-body" style={{ margin: 0, padding: "0 15px 13px", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
          {body === null ? "Reading…" : body === "" ? "Couldn’t read the full notice right now." : noticeParts(body).map((p, i) => (
            p.href ? <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" style={{ color: "var(--nx-bright)", textDecoration: "underline" }}>{p.text}</a> : <span key={i}>{p.text}</span>
          ))}
        </div>
      )}
      {r.href && <a className="nx-bell-body" href={r.href} target="_blank" rel="noopener noreferrer" style={{ display: "inline-block", margin: "0 15px 13px", textDecoration: "underline" }}>Open the notice</a>}
    </div>
  );
}

export default function NoticeList({ rows, status, apiBaseUrl, brokerId }: { rows: NoticeRow[]; status?: string; apiBaseUrl: string; brokerId?: string }) {
  if (!rows.length) {
    return (
      <div className="nx-bell-empty" role="status">
        {status === "error" ? "Couldn’t read Orderly’s notices right now." : status === "loading" ? "Reading Orderly’s notices…" : "No notices from Orderly right now."}
      </div>
    );
  }
  return (
    <>
      {rows.map((r) => <Notice key={r.key} r={r} apiBaseUrl={apiBaseUrl} brokerId={brokerId} />)}
      <div className="nx-bell-footer">From Orderly, the exchange under Nexus: delistings, listings and maintenance.</div>
    </>
  );
}

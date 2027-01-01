// ── The bell's "Notices" tab: Orderly's delistings, listings and maintenance (borst 2027-01-01) ───────────────────────
// Trade no longer draws Orderly's floating announcements card (it sat over the order form), so the same rows are read
// in the top-nav bell. The rows come from the SDK's own list (useScaffoldContext().announcementState.tips): no second
// feed. Pure, tested (notices.test.mjs).

export const NOTICE_MAX = 5;

const LABELS = { delisting: "Delisting", listing: "Listing", maintenance: "System maintenance", campaign: "Campaign", vote: "Vote", update: "System update", legal: "Legal" };

const time = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
const isMaintenance = (t) => String(t?.announcement_id) === "-1" || String(t?.type || "").toLowerCase() === "maintenance";
const httpsUrl = (v) => (typeof v === "string" && /^https:\/\/[^\s]+$/i.test(v) ? v : null);

// The same window the floating card used: maintenance until it ends, the rest until their card deadline.
function isActive(t, now) {
  const end = time(isMaintenance(t) ? t.endTime : t.notification_card_end_time);
  return !end || now < end;
}

/** @typedef {{ id: string, key: string, label: string, title: string, at: number, active: boolean, href: string|null, fetchable: boolean }} NoticeRow */

/**
 * The newest notices; a maintenance window is never pushed off the list.
 * @returns {NoticeRow[]}
 */
export function noticeRows(tips, now = Date.now()) {
  const all = (Array.isArray(tips) ? tips : []).filter((t) => t && t.announcement_id != null && String(t.title || t.message || "").trim());
  const shown = all.slice(0, NOTICE_MAX);
  const upkeep = all.slice(NOTICE_MAX).find(isMaintenance);
  if (upkeep) shown[NOTICE_MAX - 1] = upkeep;
  return shown.map((t) => {
    const id = String(t.announcement_id);
    const title = String(t.title || "").trim();
    return {
      id,
      key: `${id}:${time(t.updated_time)}`,
      label: isMaintenance(t) ? LABELS.maintenance : LABELS[String(t.category || t.type || "").toLowerCase().replace(/s$/, "")] || "Notice",
      title: title || String(t.message).trim(),
      at: isMaintenance(t) ? 0 : time(t.published_time) || time(t.updated_time),
      active: isActive(t, now),
      href: httpsUrl(t.url),
      // A titled article's body is not in the list: it is read on the tap. A message-only row already says everything.
      fetchable: !!title && /^\d+$/.test(id),
    };
  });
}

/** Still-running notices this device hasn't opened. A finished one never lights the bell. */
export const unseenNotices = (rows, seen) => rows.filter((r) => r.active && !seen.includes(r.key)).length;

/** The address of one article's body (public, no key, no wallet). */
export const noticeDetailUrl = (apiBaseUrl, id, brokerId) =>
  `${apiBaseUrl}/v2/public/announcement/detail?announcement_id=${encodeURIComponent(id)}${brokerId ? `&broker_id=${encodeURIComponent(brokerId)}` : ""}`;

/** The article's text in the viewer's language, else English; "" when the reply has none. */
export function noticeBody(reply, lang = "en") {
  const tr = reply?.success ? reply?.data?.translations : null;
  const own = tr?.[String(lang).slice(0, 2)]?.content;
  return String(own || tr?.en?.content || "").trim();
}

const LINK = /\[([^\]]*)\]\(([^)\s]+)\)/g;
const plain = (s) => s.replace(/<[^>]*>/g, "").replace(/^#{1,6}\s+/gm, "").replace(/(\*\*|__|`)/g, "");

/**
 * Markdown as text and links. Only https links stay tappable; anything else is just its words.
 * @returns {{ text: string, href: string|null }[]}
 */
export function noticeParts(content) {
  const src = String(content || "");
  const out = [];
  let last = 0;
  for (const m of src.matchAll(LINK)) {
    if (m.index > last) out.push({ text: plain(src.slice(last, m.index)), href: null });
    out.push({ text: plain(m[1]) || m[2], href: httpsUrl(m[2]) });
    last = m.index + m[0].length;
  }
  if (last < src.length) out.push({ text: plain(src.slice(last)), href: null });
  return out.filter((p) => p.text);
}

// Share card for an X handle's record (/feed/x/:handle, borst 2026-12-18). Text + rules: handleShareCard in
// app/lib/xHandle.mjs (tested). Drawn in the browser from the record the page already read: no new request, no URL that
// claims it. Matte black, the Nexus mark, the handle in the serif, the numbers in mono; colour only on Net R.

import { useState } from "react";
import { C } from "@/config/theme";
import { Button } from "@/components/ui";
import { errText } from "@/pages/lab/helpers";
import { withBasePath } from "@/utils/base-path";
import { handleShareCard } from "@/lib/xHandle.mjs";

type Card = NonNullable<ReturnType<typeof handleShareCard>>;

const W = 1200, H = 630, PAD = 64;
const MONO = "\"IBM Plex Mono\", ui-monospace, monospace";
const SERIF = "\"Libre Baskerville\", Georgia, \"Times New Roman\", serif";

export function loadMark(): Promise<HTMLImageElement | null> {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => res(null); // no mark is better than no card
    img.src = withBasePath("/logo-mark.png");
  });
}

/** Draw `text` at `px`, shrinking until it fits `max` wide (a 15-letter handle, a long status line). */
export function fitText(g: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, font: (px: number) => string, px: number, min = 12) {
  let size = px;
  g.font = font(size);
  while (size > min && g.measureText(text).width > max) { size -= 2; g.font = font(size); }
  g.fillText(text, x, y);
  return size;
}

export async function drawHandleCard(card: Card): Promise<HTMLCanvasElement> {
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const g = cv.getContext("2d");
  if (!g) throw new Error("canvas unavailable");
  await Promise.all([
    document.fonts?.load(`400 88px ${SERIF}`).catch(() => null),
    document.fonts?.load(`600 52px ${MONO}`).catch(() => null),
  ]);
  const mark = await loadMark();
  const max = W - PAD * 2;

  g.fillStyle = C.canvas; g.fillRect(0, 0, W, H);
  g.fillStyle = C.accent; g.fillRect(0, 0, W, 4);

  // Mark + wordmark, date right
  if (mark) g.drawImage(mark, PAD, 46, 44, 44);
  g.textBaseline = "alphabetic";
  g.fillStyle = C.text.fog; g.font = `600 22px ${MONO}`; g.fillText(card.brand, mark ? PAD + 58 : PAD, 77);
  g.fillStyle = C.text.muted; g.font = `500 18px ${MONO}`; g.textAlign = "right"; g.fillText(`as of ${card.asOf}`, W - PAD, 77); g.textAlign = "left";

  // Handle in the serif
  g.fillStyle = C.text.bright;
  fitText(g, card.handle, PAD, 196, max, (px) => `400 ${px}px ${SERIF}`, 88, 40);

  // Badge: verified = bone on a strong edge; unverified = fog on the plain border
  g.font = `600 20px ${MONO}`;
  const label = card.verified ? `✓ ${card.badge}` : card.badge;
  const bw = Math.min(g.measureText(label).width + 36, max);
  const by = 226, bh = 40;
  g.strokeStyle = card.verified ? C.text.bright : C.borderStrong; g.lineWidth = 2;
  g.beginPath(); g.roundRect(PAD + 1, by + 1, bw - 2, bh - 2, 20); g.stroke();
  g.fillStyle = card.verified ? C.text.bright : C.text.fog;
  fitText(g, label, PAD + 18, by + 27, bw - 36, (px) => `600 ${px}px ${MONO}`, 20);

  // Which slice the numbers are
  g.fillStyle = C.text.muted; g.font = `500 17px ${MONO}`; g.fillText(card.slice, PAD, 322);

  // Stats row
  card.stats.forEach(([k, v]: string[], i: number) => {
    const x = PAD + i * 272;
    g.fillStyle = k === "Net R" ? (card.netTone === "pos" ? C.pos : card.netTone === "neg" ? C.neg : C.text.bright) : C.text.bright;
    g.font = `600 52px ${MONO}`; g.fillText(v, x, 388);
    g.fillStyle = C.text.muted; g.font = `500 17px ${MONO}`; g.fillText(k.toUpperCase(), x, 418);
  });

  g.fillStyle = C.text.fog;
  fitText(g, card.status, PAD, 466, max, (px) => `500 ${px}px ${MONO}`, 20);
  if (card.whole) { g.fillStyle = C.text.muted; fitText(g, card.whole, PAD, 500, max, (px) => `500 ${px}px ${MONO}`, 17); }

  // Footer
  g.fillStyle = C.border; g.fillRect(PAD, 530, max, 1);
  g.fillStyle = C.text.muted;
  card.footer.forEach((line: string, i: number) => fitText(g, line, PAD, 564 + i * 28, max, (px) => `500 ${px}px ${MONO}`, 17));
  return cv;
}

async function shareImage(card: Card): Promise<string> {
  const cv = await drawHandleCard(card);
  const blob: Blob | null = await new Promise((res) => cv.toBlob(res, "image/png"));
  if (!blob) throw new Error("image not made");
  const file = new File([blob], card.fileName, { type: "image/png" });
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare?.({ files: [file] }) && nav.share) {
    try { await nav.share({ files: [file], title: `${card.handle} on Nexus` }); return "Shared."; }
    catch (e) { if ((e as { name?: string })?.name === "AbortError") return "Share cancelled."; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = card.fileName; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return "Card saved as an image.";
}

/** "Share card" button + its one status line. Renders nothing when the record has no imported call. */
export default function XHandleShareButton({ rec }: { rec: Parameters<typeof handleShareCard>[0] }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const card = handleShareCard(rec);
  if (!card) return null;
  const go = async () => {
    if (busy) return;
    setBusy(true); setMsg(null);
    try { setMsg(await shareImage(card)); } catch (e) { setMsg(`Couldn’t make the card: ${errText(e)}`); } finally { setBusy(false); }
  };
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => { void go(); }} disabled={busy}>{busy ? "Drawing…" : "Share card"}</Button>
      {msg && <span role="status" style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12, color: C.text.muted, flexBasis: "100%" }}>{msg}</span>}
    </>
  );
}

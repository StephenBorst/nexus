// Share card for the paper record (Agent tab, borst 2026-12-20). Text + rules: paperRecordShare in app/lib/paperGraduation.mjs
// (tested). Drawn in the browser from numbers the paper record card already read: no new request, no URL that claims it.
// Same canvas path, mark and save/share flow as the X handle card (XHandleShareCard); colour only on the after-costs net.

import { useState } from "react";
import { C } from "@/config/theme";
import { Button } from "@/components/ui";
import { errText } from "@/pages/lab/helpers";
import { loadMark, fitText } from "@/components/XHandleShareCard";
import { paperRecordShare } from "@/lib/paperGraduation.mjs";

type Card = NonNullable<ReturnType<typeof paperRecordShare>>;

const W = 1200, H = 630, PAD = 64;
const MONO = "\"IBM Plex Mono\", ui-monospace, monospace";
const SERIF = "\"Libre Baskerville\", Georgia, \"Times New Roman\", serif";

export async function drawPaperCard(card: Card): Promise<HTMLCanvasElement> {
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const g = cv.getContext("2d");
  if (!g) throw new Error("canvas unavailable");
  await Promise.all([
    document.fonts?.load(`400 80px ${SERIF}`).catch(() => null),
    document.fonts?.load(`600 48px ${MONO}`).catch(() => null),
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

  // Title in the serif, then which slice this is
  g.fillStyle = C.text.bright;
  fitText(g, card.title, PAD, 192, max, (px) => `400 ${px}px ${SERIF}`, 80, 40);
  g.fillStyle = C.text.muted; g.font = `500 17px ${MONO}`; g.fillText(card.slice, PAD, 236);

  // Four stats
  const col = max / card.stats.length;
  card.stats.forEach(([k, v]: string[], i: number) => {
    const x = PAD + i * col;
    g.fillStyle = i === 1 ? (card.netTone === "pos" ? C.pos : C.text.bright) : C.text.bright;
    fitText(g, v, x, 330, col - 20, (px) => `600 ${px}px ${MONO}`, 48, 22);
    g.fillStyle = C.text.muted;
    fitText(g, k.toUpperCase(), x, 362, col - 20, (px) => `500 ${px}px ${MONO}`, 16, 11);
  });

  g.fillStyle = C.text.fog;
  fitText(g, card.status, PAD, 436, max, (px) => `500 ${px}px ${MONO}`, 22, 16);

  // Footer: the disclaimer lines
  g.fillStyle = C.border; g.fillRect(PAD, 490, max, 1);
  g.fillStyle = C.text.muted;
  card.footer.forEach((line: string, i: number) => fitText(g, line, PAD, 530 + i * 30, max, (px) => `500 ${px}px ${MONO}`, 17, 11));
  return cv;
}

async function shareImage(card: Card): Promise<string> {
  const cv = await drawPaperCard(card);
  const blob: Blob | null = await new Promise((res) => cv.toBlob(res, "image/png"));
  if (!blob) throw new Error("image not made");
  const file = new File([blob], card.fileName, { type: "image/png" });
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare?.({ files: [file] }) && nav.share) {
    try { await nav.share({ files: [file], title: "Paper record on Nexus" }); return "Shared."; }
    catch (e) { if ((e as { name?: string })?.name === "AbortError") return "Share cancelled."; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = card.fileName; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return "Card saved as an image.";
}

/** "Share record" button + its one status line. The caller renders it only when paperRecordShare returned a card. */
export default function PaperRecordShareButton({ card }: { card: Card }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const go = async () => {
    if (busy) return;
    setBusy(true); setMsg(null);
    try { setMsg(await shareImage(card)); } catch (e) { setMsg(`Couldn’t make the card: ${errText(e)}`); } finally { setBusy(false); }
  };
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => { void go(); }} disabled={busy}>{busy ? "Drawing…" : "Share record"}</Button>
      {msg && <span role="status" style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12, color: C.text.muted, marginLeft: 10 }}>{msg}</span>}
    </>
  );
}

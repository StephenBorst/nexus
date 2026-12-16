// ── A recorded 30-trade paper verdict, as a share card (borst 2026-12-11, FAIL day #2) ─────────────────────────
//   GET /share/verdict/:read        → crawler page: OG/Twitter meta + the card, forwards people to the paper run page
//   GET /og/verdict/:read(.png)     → the card (PNG; SVG without .png)
//
// Same pattern as /share/record. The card reads ONLY the stored judgment (`pjudge:{read}`, readRecordedJudgment: the
// record /signals/paper-judge/:read serves) through app/lib/verdictCard.mjs, so it says nothing the record doesn't.
// A read that isn't registered = 404. No recorded verdict = an honest "not judged yet" card; an unreadable store = a
// card that claims nothing. Ink only (no green/red: a verdict is not P&L). Public, read-only, writes nothing.
import { BRAND } from "../../app/lib/brand.mjs";
import { heroLight, heroBrandRow } from "./ogCards.mjs";
import { verdictCard, verdictCardVersion } from "../../app/lib/verdictCard.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { readTitle } from "../../app/lib/agentShowcase.mjs";
import { AXES } from "./axisbt.mjs";
import { PJUDGE_KEY } from "./paperJudge.mjs";
import { readJsonStrict } from "./strictRead.mjs";

const APP = "https://trade.nexustradinglabs.com";
const OG = "https://og.nexustradinglabs.com";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cut = (s, n) => { const a = [...String(s)]; return a.length > n ? `${a.slice(0, n - 1).join("")}…` : a.join(""); };

/** The read's public name: the board's label (axisbt AXES, the name /proof prints), else its id as a title. */
export function readName(read) {
  return AXES.find((a) => a.name === read)?.label || readTitle(read);
}
const isRegistered = (read) => REGISTERED_READS.some((r) => r.axis === read);

// 1200×630, the record card's grammar: bone on near-black, a bone top rule, mono type, the verdict as an outlined badge.
export function buildVerdictCardSvg(card, { fontFamily = "'JetBrains Mono'" } = {}) {
  const { bone: BONE, bright: BRIGHT, fog: FOG, muted: MUTED, faint: FAINT, border: BORDER, panel: PANEL, canvas: CANVAS, brand: MARK } = BRAND;
  const light = heroLight();
  const badge = card.state === "recorded" ? card.verdict : card.state === "none" ? "NOT JUDGED YET" : "UNREAD";
  const badgeW = badge.length * 13 + 40;
  const colX = [48, 420, 792];
  let body;
  if (card.state !== "recorded") {
    body = `
  <text x="48" y="282" fill="${BRIGHT}" font-size="40" font-weight="bold">${card.state === "none" ? `Judged at ${card.target} trades.` : "The verdict couldn’t be read."}</text>
  <text x="48" y="326" fill="${FOG}" font-size="20">${card.state === "none" ? "No verdict is recorded for this run yet." : "Nothing is claimed here. Open the paper run for the record."}</text>`;
  } else if (card.verdict === "RESET") {
    body = card.lines.map((l, i) => `
  <text x="48" y="${270 + i * 44}" fill="${i ? FOG : BRIGHT}" font-size="${i ? 20 : 28}"${i ? "" : ' font-weight="bold"'}>${esc(l)}</text>`).join("");
  } else {
    body = card.cols.map((c, i) => `
  <text x="${colX[i]}" y="246" fill="${FAINT}" font-size="15" letter-spacing="3">${esc(c.label)}</text>
  <text x="${colX[i]}" y="304" fill="${BRIGHT}" font-size="40" font-weight="bold">${esc(cut(c.value, 14))}</text>
  <text x="${colX[i]}" y="338" fill="${FOG}" font-size="15">${esc(cut(c.sub, 38))}</text>`).join("") + `
  <line x1="48" y1="378" x2="1152" y2="378" stroke="${BORDER}" stroke-width="1"/>
  ${card.breakdown ? `<text x="48" y="420" fill="${FOG}" font-size="19">${esc(card.breakdown)}</text>` : ""}
  ${card.lines.map((l, i) => `<text x="48" y="${468 + i * 34}" fill="${i ? FOG : BRIGHT}" font-size="${i ? 19 : 22}"${i ? "" : ' font-weight="bold"'}>${esc(l)}</text>`).join("\n  ")}`;
  }
  const foot = card.state === "recorded"
    ? `Judged ${card.judgedOn || "—"} on rules signed ${card.rulesOn || "—"} · recorded once`
    : "Every paper run is judged after fees at 30 trades.";
  return `<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
  <defs><style>text { font-family: ${fontFamily}; }</style>${light.defs}</defs>
  <rect width="1200" height="630" fill="${CANVAS}"/>
  <rect x="16" y="16" width="1168" height="598" fill="${PANEL}" stroke="${BORDER}" stroke-width="1" rx="10"/>
  ${light.body}
  <rect x="16" y="16" width="1168" height="3" fill="${MARK}" rx="1"/>

  ${heroBrandRow(48, 34)}
  <text x="48" y="108" fill="${BRIGHT}" font-size="24" font-weight="bold" letter-spacing="4">PAPER VERDICT</text>
  <text x="48" y="132" fill="${MUTED}" font-size="15" letter-spacing="2">${card.state === "recorded" ? `${card.target} TRADES · JUDGED AFTER FEES` : "JUDGED AFTER FEES"}</text>
  <rect x="${1152 - badgeW}" y="82" width="${badgeW}" height="40" fill="none" stroke="${BONE}" stroke-width="1.5" rx="6"/>
  <text x="${1152 - badgeW / 2}" y="108" fill="${BONE}" font-size="16" font-weight="bold" letter-spacing="1" text-anchor="middle">${esc(badge)}</text>
  <text x="48" y="176" fill="${BRIGHT}" font-size="30" font-weight="bold">${esc(cut(card.name, 58))}</text>

  <line x1="48" y1="204" x2="1152" y2="204" stroke="${BORDER}" stroke-width="1"/>
  ${body}

  <line x1="48" y1="556" x2="1152" y2="556" stroke="${BORDER}" stroke-width="1"/>
  <text x="48" y="590" fill="${MUTED}" font-size="15">${esc(foot)}</text>
  <text x="1152" y="590" fill="${FAINT}" font-size="14" text-anchor="end">verify → node paper-run.mjs ${esc(cut(card.read, 26))}</text>
</svg>`;
}

function shareHtml(card, read) {
  const appUrl = `${APP}/proof/paper/${encodeURIComponent(read)}`;
  const img = `${OG}/og/verdict/${encodeURIComponent(read)}.png?v=${encodeURIComponent(verdictCardVersion(card))}`;
  const title = esc(card.state === "recorded" ? `Paper verdict: ${card.verdict} · ${card.name}` : `Paper run · ${card.name}`);
  const desc = esc(card.state === "recorded"
    ? (card.verdict === "RESET" ? card.lines.join(" ") : `${card.cols[0].value} a trade after fees and funding, the first ${card.target} trades. ${card.cols[2].value}. ${card.lines[0]}`)
    : `Every paper run is judged after fees at ${card.target ?? 30} trades.`);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<meta name="description" content="${desc}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:image" content="${img}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:url" content="${OG}/share/verdict/${encodeURIComponent(read)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Nexus Trading Labs">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${desc}">
<meta name="twitter:image" content="${img}">
<meta http-equiv="refresh" content="0; url=${appUrl}">
<script>location.replace(${JSON.stringify(appUrl)})</script>
</head><body style="background:#0a0a0b;color:#a1a1aa;font-family:monospace;padding:40px">
Opening the paper run… <a style="color:#ededf0" href="${appUrl}">view on Nexus →</a>
</body></html>`;
}

// Strict: absent = not judged yet; a failed get (retried once) or a corrupt record = unread, never "not judged".
// The stored record is the judgment itself; being stored is what makes it recorded (as /signals/paper-judge says).
const readJudgment = async (env, read) => {
  const v = await readJsonStrict(env.LAB_STORE, PJUDGE_KEY(read), { empty: null, isShape: (x) => typeof x === "object" && !Array.isArray(x) });
  return v ? { ...v, recorded: true } : { recorded: false };
};

async function loadCard(env, read, deps) {
  let j = null;
  try { j = await (deps.readJudgment || readJudgment)(env, read); } catch { j = null; }
  return verdictCard(j, { read, name: readName(read) });
}

// deps.renderPng(svg) → Uint8Array (index.js supplies resvg + the mono font).
export async function handleVerdictShare(parts, request, env, deps = {}) {
  const isShare = parts[0] === "share" && parts[1] === "verdict" && parts.length === 3;
  const isOg = parts[0] === "og" && parts[1] === "verdict" && parts.length === 3;
  if (!isShare && !isOg) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("method not allowed", { status: 405 });
  const isPng = isOg && parts[2].endsWith(".png");
  const read = isPng ? parts[2].slice(0, -4) : parts[2];
  if (!isRegistered(read)) return new Response("not found", { status: 404 });

  if (isShare) {
    const card = await loadCard(env, read, deps);
    return new Response(shareHtml(card, read), {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=120", "Access-Control-Allow-Origin": "*" },
    });
  }

  const url = new URL(request.url);
  const versioned = url.searchParams.has("v");
  const cache = deps.cache ?? (typeof caches !== "undefined" ? caches.default : null);
  const cacheKey = new Request(url.toString(), { method: "GET" });
  if (isPng && versioned && cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }
  const card = await loadCard(env, read, deps);
  // Only a recorded verdict is final; anything else is kept briefly so the card turns over when the judge records one.
  const ttl = card.state === "recorded" && versioned ? 86400 : 300;
  if (isPng && deps.renderPng) {
    try {
      const png = await deps.renderPng(buildVerdictCardSvg(card));
      const res = new Response(png, { headers: { "Content-Type": "image/png", "Cache-Control": `public, max-age=${ttl}`, "Access-Control-Allow-Origin": "*" } });
      if (versioned && cache && card.state === "recorded") await cache.put(cacheKey, res.clone());
      return res;
    } catch (e) {
      console.error("[og verdict PNG] failed, falling back to SVG:", String(e));
    }
  }
  return new Response(buildVerdictCardSvg(card), {
    headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" },
  });
}

// Pure helpers for /proof avatars (ProofAvatar.tsx): URL safety, deterministic initials,
// and monochrome Obsidian Mercury sigil geometry derived from an agent/caller/desk identity.

const SAFE_URL_RE = /^(?:https?:\/\/|\/(?!\/))/i;
const WALLET_RE = /^0x[0-9a-fA-F]{6,}$/;

/** Return a clean image URL if it is http(s) or same-origin relative, else null. */
export function safeAvatarSrc(url) {
  if (typeof url !== "string") return null;
  const s = url.trim();
  if (!s || !SAFE_URL_RE.test(s)) return null;
  return s;
}

/** Break a display name into readable words (separators + camelCase boundaries). */
function nameWords(raw) {
  const s = String(raw ?? "").trim();
  if (!s || WALLET_RE.test(s)) return [];
  const spaced = s
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
  return spaced
    .split(/[\s\-_./:]+/)
    .map((w) => w.replace(/[^a-zA-Z0-9]/g, ""))
    .filter(Boolean);
}

/**
 * Derive crisp 1–2 char uppercase monochrome initials from a display name or wallet/id seed.
 * Examples: "borstxbt-agent" → "BA", "Ember" → "E", "Paper Pilot" → "PP", "ResearchProbe02" → "RP".
 */
export function avatarInitials(name, seed = "") {
  const words = nameWords(name);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  if (words.length === 1) {
    return words[0][0].toUpperCase();
  }
  const source = String(name || seed || "").trim();
  if (WALLET_RE.test(source)) {
    return source.slice(2, 4).toUpperCase();
  }
  const clean = source.replace(/^0x/i, "").replace(/[^a-zA-Z0-9]/g, "");
  if (clean.length > 0) return clean.slice(0, 2).toUpperCase();
  return "◆";
}

/** FNV-1a 32-bit hash for stable, zero-dependency deterministic sigils. */
function hashSeed(input) {
  const str = String(input ?? "").trim().toLowerCase();
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const MOTIFS = ["orbit", "diamond", "facets", "crosshair"];
const ANGLES = [120, 135, 150, 165, 195, 210];

/**
 * Deterministic monochrome Obsidian Mercury sigil parameters for an identity seed.
 * Returns only grayscale/geometry parameters — never hues or rainbow palettes.
 */
export function avatarSigil(seed) {
  const h = hashSeed(seed);
  const angle = ANGLES[h % ANGLES.length];
  const motif = MOTIFS[(h >>> 4) % MOTIFS.length];
  const lightX = 24 + ((h >>> 8) % 24); // 24–47%
  const lightY = 16 + ((h >>> 13) % 20); // 16–35%
  const rotate = ((h >>> 18) % 4) * 45; // 0, 45, 90, 135 deg
  const rimAlpha = Number((0.18 + (((h >>> 22) % 5) * 0.025)).toFixed(3)); // 0.18–0.28
  const highlightAlpha = Number((0.10 + (((h >>> 26) % 4) * 0.02)).toFixed(3)); // 0.10–0.16
  return { hash: h, angle, motif, lightX, lightY, rotate, rimAlpha, highlightAlpha };
}

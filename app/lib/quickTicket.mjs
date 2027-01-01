// Simple ticket shortcuts: % | $ sizing, per-market leverage, 1-tap submit, and the Lab -> Simple deep link.
// Device preferences only. Nothing here places an order; blocked or broken storage reads as the default.

export const USD_CLIPS = Object.freeze([25, 50, 100, 250]);
export const SIZE_MODE_KEY = "nx_simple_size_mode";
export const LEVERAGE_KEY = "nx_simple_leverage";
export const ONE_TAP_KEY = "nx_simple_one_tap";

const store = (s) => { try { return s ?? globalThis.localStorage ?? null; } catch { return null; } };
const read = (key, s) => { try { return store(s)?.getItem(key) ?? null; } catch { return null; } };
const write = (key, value, s) => { try { store(s)?.setItem(key, value); } catch { /* storage blocked: lasts for this visit */ } };

export const readSizeMode = (s) => (read(SIZE_MODE_KEY, s) === "usd" ? "usd" : "pct");
export const saveSizeMode = (mode, s) => write(SIZE_MODE_KEY, mode === "usd" ? "usd" : "pct", s);

/** Off unless they switched it on themselves. */
export const readOneTap = (s) => read(ONE_TAP_KEY, s) === "1";
export const saveOneTap = (on, s) => write(ONE_TAP_KEY, on ? "1" : "0", s);

const leverages = (s) => { try { const v = JSON.parse(read(LEVERAGE_KEY, s) ?? "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
/** The leverage last used on this market, as the box's text; null = none saved. */
export function readLeverage(symbol, s) {
  const n = Number(leverages(s)[symbol]);
  return Number.isInteger(n) && n >= 1 ? String(n) : null;
}
export function saveLeverage(symbol, leverage, s) {
  if (Number.isInteger(leverage) && leverage >= 1) write(LEVERAGE_KEY, JSON.stringify({ ...leverages(s), [symbol]: leverage }), s);
}

/** A clip over the buying power is off. null = not read (the preview): the ticket's own rules still judge the order. */
export const clipDisabled = (clip, maxUsd) => maxUsd != null && clip > maxUsd;

const params = (search) => new URLSearchParams(search ?? "");
/** ?side=long|short, else null. */
export function sideParam(search) {
  const v = (params(search).get("side") ?? "").trim().toLowerCase();
  return v === "long" ? "LONG" : v === "short" ? "SHORT" : null;
}
/** A link that asks for Simple: a Lab Trade button, a staged handoff, or a pre-picked side. */
export function wantsSimple(search) {
  const p = params(search);
  return p.get("view") === "simple" || p.has("src") || sideParam(p) != null;
}
/** The side the ticket opens on: the one a link names; none when a Trade link names none; Long only on a plain visit (borst 2027-01-01). @returns {"LONG" | "SHORT" | null} */
export function openingSide(search) {
  return sideParam(search) ?? (wantsSimple(search) ? null : "LONG");
}
/**
 * Where a "Trade" button goes. No side = the ticket opens with neither picked.
 * @param {string} symbol
 * @param {"LONG" | "SHORT" | null} [side]
 */
export function simpleHref(symbol, side = null) {
  const s = side === "LONG" || side === "SHORT" ? `&side=${side.toLowerCase()}` : "";
  return `/perp/${symbol}?view=simple${s}`;
}

// Pure handoff builder & sanitizer: Lab Boards / Flow Map → Simple Trade ticket (/perp/:symbol).
// Display + pre-fill framing only: NEVER auto-submits an order, NEVER sets or raises margin or leverage,
// and safely ignores invalid/unknown URL params.

import { trapKind } from "./flowTraps.mjs";
import { resolvePerpSymbol } from "./ticker.mjs";

/** Default stop/TP framing percentages (matching SimpleTicket's own TP_PCTS / SL_PCTS chips). */
export const DEFAULT_HANDOFF_TP_PCT = 5;
export const DEFAULT_HANDOFF_SL_PCT = 2;

const TP_MIN = 0.5;
const TP_MAX = 25;
const SL_MIN = 0.5;
const SL_MAX = 20;

const HANDOFF_PARAMS = Object.freeze(["src", "q", "side", "tp", "sl", "view"]);

const SOURCE_LABELS = Object.freeze({
  boards_all: "Boards · Every market",
  boards_watch: "Boards · Watchlist",
  boards_smart: "Boards · Smart wallets",
  boards_fee: "Boards · Stretched funding",
  boards_divergent: "Boards · Divergent",
  boards_oivol: "Boards · High OI/Vol",
  boards_macro: "Boards · Macro",
  flow_all: "Flow · Map",
  flow_watch: "Flow · Watchlist",
  flow_paper: "Flow · Strategies",
  flow_stretched: "Flow · Stretched funding",
  flow_traps: "Flow · Traps",
  flow_quad: "Flow · Map",
  feed_call: "Feed · Call",
});

const QUAD_META = Object.freeze({
  new_longs: Object.freeze({ label: "Flow · New longs", side: "LONG" }),
  new_shorts: Object.freeze({ label: "Flow · New shorts", side: "SHORT" }),
  short_covering: Object.freeze({ label: "Flow · Short covering", side: null }),
  long_liquidation: Object.freeze({ label: "Flow · Long liquidation", side: null }),
});

const BOARD_SRC = Object.freeze({
  all: "boards_all",
  watch: "boards_watch",
  smart: "boards_smart",
  fee: "boards_fee",
  divergent: "boards_divergent",
  oiVol: "boards_oivol",
});

const normalizeSide = (v) => {
  const s = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (s === "long") return "LONG";
  if (s === "short") return "SHORT";
  return null;
};

const clampPct = (raw, min, max, fallback) => {
  if (raw == null || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return fallback;
  return Math.round(n * 100) / 100;
};

const toParams = (search) => {
  if (!search) return new URLSearchParams();
  if (search instanceof URLSearchParams) return new URLSearchParams(search);
  const s = String(search);
  return new URLSearchParams(s.startsWith("?") ? s.slice(1) : s);
};

const buildHref = (symbol, { src, q = null, side = null, tpPct = DEFAULT_HANDOFF_TP_PCT, slPct = DEFAULT_HANDOFF_SL_PCT }) => {
  const params = new URLSearchParams();
  params.set("src", src);
  if (q && Object.hasOwn(QUAD_META, q)) params.set("q", q);
  if (side === "LONG" || side === "SHORT") params.set("side", side.toLowerCase());
  params.set("tp", String(clampPct(tpPct, TP_MIN, TP_MAX, DEFAULT_HANDOFF_TP_PCT)));
  params.set("sl", String(clampPct(slPct, SL_MIN, SL_MAX, DEFAULT_HANDOFF_SL_PCT)));
  return `/perp/${symbol}?${params.toString()}`;
};

/**
 * Resolve the implied side from a Lab Board filter chip + row.
 * Stays strictly neutral (null) on Every market ("all"), Watchlist, and High OI/Vol.
 * @param {string} chip
 * @param {{ fundingPast?: string | null, smart?: { side?: string | null } | null } | null} [row]
 * @returns {"LONG" | "SHORT" | null}
 */
export function boardHandoffSide(chip, row = null) {
  if (chip === "fee") {
    if (row?.fundingPast === "LONGS") return "SHORT";
    if (row?.fundingPast === "SHORTS") return "LONG";
    return null;
  }
  if (chip === "smart" || chip === "divergent") {
    const s = row?.smart?.side;
    return s === "LONG" || s === "SHORT" ? s : null;
  }
  return null;
}

/**
 * Build the safe /perp/:symbol URL from a Lab Boards CoinSheet.
 * @param {{ symbol: string, chip?: string, row?: { fundingPast?: string | null, smart?: { side?: string | null } | null } | null }} opts
 * @returns {string}
 */
export function boardTradeHref({ symbol, chip = "all", row = null }) {
  const src = Object.hasOwn(BOARD_SRC, chip) ? BOARD_SRC[chip] : "boards_all";
  const side = boardHandoffSide(chip, row);
  return buildHref(symbol, { src, side });
}

/** A market an event on the Macro board touches. Never a side: which way an event moves it isn't measured. */
export const macroTradeHref = (symbol) => buildHref(symbol, { src: "boards_macro", side: null });

/**
 * Build the safe /perp/:symbol URL from a Flow Map selected coin.
 * Uses Traps or Stretched funding fade when active and matched; neutral on Strategies/Watchlist/covering/liq.
 * @param {{ coin: string, point?: { coin?: string, quadrant?: string | null, funding?: { state?: string, sign?: number } | null } | null, filter?: string, traps?: boolean, listedSymbols?: string[] }} opts
 * @returns {string}
 */
export function flowTradeHref({ coin, point = null, filter = "all", traps = false, listedSymbols = [] }) {
  const symbol = resolvePerpSymbol(coin, listedSymbols);
  if (traps) {
    const tk = point ? trapKind(point) : null;
    if (tk === "LONGS_STUCK") return buildHref(symbol, { src: "flow_traps", side: "SHORT" });
    if (tk === "SHORTS_STUCK") return buildHref(symbol, { src: "flow_traps", side: "LONG" });
    return buildHref(symbol, { src: "flow_traps", side: null });
  }
  if (filter === "stretched") {
    const f = point?.funding;
    const side = f?.state === "past" ? (f.sign > 0 ? "SHORT" : f.sign < 0 ? "LONG" : null) : null;
    return buildHref(symbol, { src: "flow_stretched", side });
  }
  if (filter === "paper") return buildHref(symbol, { src: "flow_paper", side: null });
  if (filter === "watch") return buildHref(symbol, { src: "flow_watch", side: null });
  const qKey = typeof point?.quadrant === "string" ? point.quadrant.toLowerCase() : "";
  if (qKey && Object.hasOwn(QUAD_META, qKey)) {
    return buildHref(symbol, { src: "flow_quad", q: qKey, side: QUAD_META[qKey].side });
  }
  return buildHref(symbol, { src: "flow_all", side: null });
}

/**
 * A Feed call's "Trade" (shown with or without a wallet): its coin and side, nothing else. The caller's levels never ride:
 * they were set at another price, so the ticket opens on its own default exits.
 * @param {{ symbol: string, direction?: string }} call
 * @returns {string}
 */
export function callTradeHref({ symbol, direction }) {
  return buildHref(resolvePerpSymbol(symbol), { src: "feed_call", side: normalizeSide(direction) });
}

/**
 * Parse and sanitize staged handoff params from a URL query string or URLSearchParams.
 * Returns null if `src` is absent or unrecognized. Never returns margin, leverage, or auto-submit flags.
 * @returns {{ key: string, src: string, label: string, side: "LONG" | "SHORT" | null, tpPct: number, slPct: number } | null}
 */
export function parseTradeHandoff(search) {
  let params;
  try {
    params = toParams(search);
  } catch {
    return null;
  }
  const src = params.get("src")?.trim() || "";
  if (!src || !Object.hasOwn(SOURCE_LABELS, src)) return null;
  const q = params.get("q")?.trim().toLowerCase() || "";
  const label = src === "flow_quad" && q && Object.hasOwn(QUAD_META, q)
    ? QUAD_META[q].label
    : SOURCE_LABELS[src];
  const side = normalizeSide(params.get("side"));
  const tpPct = clampPct(params.get("tp"), TP_MIN, TP_MAX, DEFAULT_HANDOFF_TP_PCT);
  const slPct = clampPct(params.get("sl"), SL_MIN, SL_MAX, DEFAULT_HANDOFF_SL_PCT);
  const key = `${src}:${q}:${side ?? ""}:${tpPct}:${slPct}`;
  return { key, src, label, side, tpPct, slPct };
}

/** Remove only handoff query params while keeping unrelated params (e.g. ?guest=1). */
export function stripTradeHandoffParams(search) {
  const params = toParams(search);
  for (const k of HANDOFF_PARAMS) params.delete(k);
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

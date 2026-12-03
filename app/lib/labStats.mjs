// ── The Lab header's closed-trade numbers: the worker computes them, the browser only shows them ──────
// POST /lab/:address/stats (workers/nexus-lab-api/labStats.mjs) reads the wallet's closed trades from
// Orderly with the wallet's stored v2 trading key and returns { finished, winRate, totalPnl }. The Lab
// header (app/pages/lab/index.tsx) renders those three values and computes nothing from trades itself.
//
// Auth: ONE narrow signature that names this read (labStatsMessage), checked like the Lab signature
// (personal_sign, the signer must BE the :address). It is not the Lab signature and not the trading
// session: it says it can only read stats, so it never has to be reworded when a Lab route is added,
// and a leaked copy shows one wallet's win rate and P&L for at most 24 hours.
//
// ONE message builder for both sides (the browser signs it, the worker rebuilds it), like labAuth.mjs.
// Pure: the worker injects secp256k1 recover. EVM only (Nexus trading keys are EVM).

export const LAB_STATS_MAX_AGE_MS = 24 * 3600 * 1000;  // the worker accepts a signature this long
export const LAB_STATS_REUSE_MS = 23 * 3600 * 1000;    // the browser re-signs an hour early (clock drift)
export const LAB_STATS_SKEW_MS = 5 * 60 * 1000;        // "signed in the future" by more than this = refused
export const LAB_STATS_LIMIT = 500;                    // the same limit the page's own position_history read uses
export const LAB_STATS_PATH = `/v1/position_history?limit=${LAB_STATS_LIMIT}`;

// Where the "register a key" prompt links. null = no prompt link: /register-orderly-key serves the v1 page until
// AUTH_V1_REGISTER_OFF flips, and the v1 flow writes user:{addr}, never v2key:{addr}, so a link there would be dead.
// Set this to the v2 registration page's URL once that switch is on (labStats.test.mjs pins it to null until then).
export const LAB_REGISTER_KEY_URL = null;

export const isEvmAddress = (a) => typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a);

/** The exact text the wallet signs. ASCII only, so every wallet renders it the same way. */
export function labStatsMessage(address, ts) {
  return `Nexus Lab: read my stats for ${String(address).trim().toLowerCase()}\n`
    + "Lets Nexus read my closed trades at Orderly to work out my win rate and total P&L for the Lab header.\n"
    + `Timestamp: ${ts}\n`
    + "Read only. No funds move. No trades. Valid 24 hours.";
}

/**
 * Does `auth` ({ ts, sig }) prove the caller owns `address`?
 * @param {{ address: string, auth: unknown, now?: number, recoverEvm: (message: string, sigHex: string) => string|null }} p
 * @returns {{ ok: true, signer: string } | { ok: false, reason: string }}
 */
export function verifyLabStats({ address, auth, now = Date.now(), recoverEvm }) {
  const addr = String(address || "").trim().toLowerCase();
  if (!isEvmAddress(addr)) return { ok: false, reason: "evm_only" };
  if (!auth || typeof auth !== "object") return { ok: false, reason: "missing" };
  const ts = Number(auth.ts);
  const sig = auth.sig;
  if (!Number.isSafeInteger(ts) || typeof sig !== "string" || !/^0x[0-9a-fA-F]+$/.test(sig)) return { ok: false, reason: "malformed" };
  if (now - ts > LAB_STATS_MAX_AGE_MS) return { ok: false, reason: "expired" };
  if (ts - now > LAB_STATS_SKEW_MS) return { ok: false, reason: "future" };
  let rec = null;
  try { rec = recoverEvm(labStatsMessage(addr, ts), sig); } catch { rec = null; }
  if (rec && String(rec).toLowerCase() === addr) return { ok: true, signer: addr };
  return { ok: false, reason: "wrong_signer" };
}

/**
 * The header's numbers from Orderly's position_history rows. The same rules the page used to apply in the browser:
 * only rows with position_status "closed"; a trade's pnl is its realized_pnl; a win is pnl > 0; winRate is a percent
 * (0 to 100) and 0 when nothing finished; totalPnl is the plain sum in row order. A pnl that isn't a number counts as 0
 * (the browser showed NaN there; JSON can't carry NaN).
 * @param {unknown} rows
 * @returns {{ finished: number, winRate: number, totalPnl: number }}
 */
export function computeLabStats(rows) {
  const closed = (Array.isArray(rows) ? rows : []).filter((o) => o && o.position_status === "closed");
  let wins = 0;
  let totalPnl = 0;
  for (const o of closed) {
    let pnl = parseFloat(String(o.realized_pnl ?? 0));
    if (!Number.isFinite(pnl)) pnl = 0;
    totalPnl += pnl;
    if (pnl > 0) wins += 1;
  }
  const finished = closed.length;
  return { finished, winRate: finished ? (wins / finished) * 100 : 0, totalPnl };
}

/** The worker's 200 body as the header's stats, or null if it isn't one. */
export function parseLabStats(body) {
  if (!body || typeof body !== "object" || body.ok !== true) return null;
  const { finished, winRate, totalPnl } = body;
  if (!Number.isInteger(finished) || finished < 0 || !Number.isFinite(winRate) || !Number.isFinite(totalPnl)) return null;
  return { finished, winRate, totalPnl };
}

/**
 * What the header row shows for FINISHED TRADES, WIN RATE and LOCKED IN. null renders as a dash.
 * No stats from the worker means three dashes: the browser never fills them in from its own rows.
 */
export function labHeaderNumbers(stats) {
  if (!stats) return { finished: null, winRate: null, lockedIn: null };
  const any = stats.finished > 0;
  return { finished: stats.finished, winRate: any ? stats.winRate : null, lockedIn: any ? stats.totalPnl : null };
}

/**
 * The route's answer as the hook's next state.
 * @returns {{ state: "ok", stats: { finished: number, winRate: number, totalPnl: number } }
 *   | { state: "needs_sign", clearSig: true } | { state: "key_required" | "key_expired" | "unavailable" | "none" }}
 */
export function mapLabStatsResponse(status, body) {
  if (status === 200) {
    const stats = parseLabStats(body);
    return stats ? { state: "ok", stats } : { state: "unavailable" };
  }
  if (status === 401) return { state: "needs_sign", clearSig: true };
  if (status === 409 && body?.error === "key_required") return { state: "key_required" };
  if (status === 409 && body?.error === "key_expired") return { state: "key_expired" };
  if (status === 400 && body?.error === "evm_only") return { state: "none" };
  return { state: "unavailable" };
}

/**
 * The line under the header numbers while they are dashes. `action: "sign"` is the one-tap signature; `href` is the
 * registration page, present only once LAB_REGISTER_KEY_URL is set (a prompt with nowhere to go isn't shown as a link).
 * @returns {{ text: string, action: "sign" | null, href: string | null } | null}
 */
export function labStatsNote(state, registerUrl = LAB_REGISTER_KEY_URL) {
  switch (state) {
    case "needs_sign": return { text: "Sign once to show your win rate and P&L.", action: "sign", href: null };
    case "key_required": return { text: "Win rate and P&L need a Nexus trading key.", action: null, href: registerUrl };
    case "key_expired": return { text: "Your Nexus trading key expired. Win rate and P&L need a new one.", action: null, href: registerUrl };
    case "unavailable": return { text: "Couldn't load win rate and P&L right now.", action: null, href: null };
    default: return null;
  }
}

const toHex = (b) => "0x" + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/**
 * Sign the stats message with the CONNECTED wallet (the browser side of verifyLabStats): an EIP-1193 provider,
 * personal_sign over 0x-hex of the message's UTF-8 bytes, the wire the worker's recover expects.
 * Throws a user-readable Error when it can't sign. Pure (no React), so the wire is testable.
 * @param {string} addr the wallet's address (any case)
 * @param {{ provider?: any, address?: string|null } | null} wallet
 * @param {{ now?: number }} [opts]
 * @returns {Promise<{ ts: number, sig: string }>}
 */
export async function signLabStats(addr, wallet, { now = Date.now() } = {}) {
  const provider = wallet?.provider;
  if (!provider) throw new Error("Connect your wallet to show your stats.");
  if (!isEvmAddress(addr)) throw new Error("Stats need an EVM wallet.");
  if (typeof provider.request !== "function") throw new Error("This wallet can't sign messages here.");
  const lower = String(addr).toLowerCase();
  const accounts = (await provider.request({ method: "eth_accounts" }).catch(() => [])) || [];
  const account = accounts.find((a) => typeof a === "string" && a.toLowerCase() === lower)
    || (typeof wallet?.address === "string" && wallet.address.toLowerCase() === lower ? wallet.address : null);
  if (!account) throw new Error(`Switch your wallet to ${addr.slice(0, 6)}…${addr.slice(-4)} to show your stats.`);
  const ts = now;
  const sig = await provider.request({ method: "personal_sign", params: [toHex(new TextEncoder().encode(labStatsMessage(lower, ts))), account] });
  if (typeof sig !== "string" || !/^0x[0-9a-fA-F]+$/.test(sig)) throw new Error("The wallet returned no signature.");
  return { ts, sig };
}

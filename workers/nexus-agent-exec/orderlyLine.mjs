// ── Talking to Orderly when it is full or away (borst 2026-12-27) ────────────────────────────────────────────────────────────
// Every signed request passes through here (index.js orderlyRequest). Two different troubles:
//   FULL  a 429. Orderly counts requests per key and says no BEFORE it reads one, so nothing happened and the same request may be sent
//         again: after a wait with jitter, as long as Orderly asks for, a few times at most. While a key is full nothing that OPENS a
//         trade is sent with it; reads, stops and closes still are.
//   AWAY  a 5xx, a timeout, no connection. The request may have gone through, so an order is looked up, never repeated
//         (liveOrder.mjs). OUT_AFTER of them in a row from any key, or a whole pass with no answer, = Orderly is away: agents with
//         no trade open stop asking, the others ask once a minute, and one public request a minute sees whether it is back.
//   KILL  one was pressed while this key was at work (index.js watchKill). Nothing that opens a trade or sets a stop is sent any more, and
//         only what closes the trade waits for a full key; the KILL's own close waits longer than anything else may.
// Remembered between minutes in ONE key, written only while Orderly is away. Pure; tests: orderlyLine.test.mjs, liveExecution.test.mjs 1n.

export const LIMIT_WAIT_MS = 1000;       // Orderly counts by the second
export const LIMIT_WAIT_MAX_MS = 5000;   // asked to wait longer than this = not this minute
export const LIMIT_TRIES = 3;            // sends of one request, the first included
export const LIMIT_BUDGET_MS = 12_000;   // one key never waits longer than this in a minute, however many requests are refused
export const KILL_WAIT_MAX_MS = 20_000;  // the KILL's own orders: waiting this long still beats the next minute
export const KILL_BUDGET_MS = 30_000;
export const KILL_TRIES = 8;
export const OUT_AFTER = 4;
export const OUT_KEY = "ops:orderly:out";
export const OUT_SAY_MS = 5 * 60_000;

const num = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));

/** How long to wait after the `hit`th 429 in a row (1 = the first). Never less than Orderly asked for; null = too long for this minute. */
export function limitWaitMs(hit, retryAfter, random = Math.random, most = LIMIT_WAIT_MAX_MS) {
  const asked = num(retryAfter) * 1000;
  if (asked > most) return null;
  const base = asked > 0 ? asked : Math.min(LIMIT_WAIT_MS * 2 ** (hit - 1), LIMIT_WAIT_MAX_MS);
  return Math.round(base + random() * base * 0.5);
}

/** Does this request help open or add to a trade? Those are the ones that wait when a key is full. */
export const isOpening = (method, path, body) => (method === "POST" && ((path === "/v1/order" && !body?.reduce_only) || path === "/v1/client/leverage")) || path.startsWith("/v1/orderbook/");

/** Does this request place or move a resting stop? */
const setsStop = (method, path) => method !== "GET" && method !== "DELETE" && path.startsWith("/v1/algo/order");
/** Does this request close a trade, cancel something, or ask what became of an order of ours? */
export const isExit = (method, path, body) => method === "DELETE" || (method === "POST" && path === "/v1/order" && !!body?.reduce_only) || (method === "GET" && /^\/v1\/(client\/order\/|order\/|orders\?)/.test(path));

/** Orderly's documented "there is no such order": -1006, or -1000 sent as a 500, the code it also uses for its own faults. */
export const saysMissing = (body) => body?.success === false && (Number(body.code) === -1006 || (Number(body.code) === -1000 && /not (exist|found)/i.test(String(body.message ?? ""))));

/** What one pass knows about Orderly, shared by every key in it. */
export function newSky() {
  const lines = new Map();
  const sky = {
    oks: 0, fails: 0, row: 0, out: false, maint: false,
    /** A new pass. `away` = Orderly was away a minute ago and its status page doesn't say it is back. */
    begin({ away = false, maint = false } = {}) { Object.assign(sky, { oks: 0, fails: 0, row: 0, out: away, maint }); for (const l of lines.values()) l.waited = 0; },
    answered() { sky.oks++; sky.row = 0; sky.out = sky.maint = false; },
    failed() { sky.fails++; if (++sky.row >= OUT_AFTER) sky.out = true; },
    line(key) {
      if (!lines.has(key)) lines.set(key, newLine(sky));
      return lines.get(key);
    },
  };
  return sky;
}
function newLine(sky) {
  const line = {
    sky, hits: 0, waited: 0, until: 0,
    kill: null,  // "asked" = pressed while something else was going on; "on" = being carried out
    rush: false, // only what closes the trade waits now
    ask: null,   // was a KILL pressed since this run began? (index.js)
    /** Asked before every wait and before every order that opens something. */
    async killed() {
      if (!line.kill && line.ask && await line.ask()) { line.kill = "asked"; line.rush = true; }
      return !!line.kill;
    },
    /** The KILL begins: its own time to wait, whatever the work before it used up. */
    startKill() { line.kill = "on"; line.rush = false; line.hits = line.waited = 0; },
    watch(ask) { line.kill = null; line.rush = false; line.ask = ask; },
    /** May this be sent now? Only a request that opens something is ever held; with a KILL waiting, a new stop too. */
    open: (method, path, body, now) => (isOpening(method, path, body) ? !line.kill && !(line.hits > 0 || line.until > now) : !(line.kill && setsStop(method, path))),
    answered() { line.hits = 0; line.until = 0; sky.answered(); },
    failed: () => sky.failed(),
    /** A 429: how long to wait before sending the same request again, or null = not again this minute. */
    full({ retryAfter, sends, opening, exit, now, random }) {
      sky.answered(); // it did answer
      if (line.rush && !exit) return null;
      line.hits++;
      const last = line.kill === "on" && exit;
      const ms = limitWaitMs(line.hits, retryAfter, random, last ? KILL_WAIT_MAX_MS : undefined);
      if (ms === null) line.until = now + Math.min(num(retryAfter) * 1000, 5 * 60_000);
      if (ms === null || opening || sends >= (last ? KILL_TRIES : LIMIT_TRIES) || line.waited + ms > (last ? KILL_BUDGET_MS : LIMIT_BUDGET_MS)) return null;
      line.waited += ms;
      return ms;
    },
  };
  return line;
}

/** GET /v1/public/system_info → { up, maint }. Anything but a clear "working normally" is not up. */
export function readStatus(body) {
  const s = body?.success === true ? num(body.data?.status) : NaN;
  return { up: s === 0, maint: s === 2 };
}

/** Start this pass as if Orderly were still away? Only its own word (maintenance) is taken for that as long as it lasts. A status page
 *  that can't be read may be that page's trouble alone, so every RETRY_MIN minutes the agents ask Orderly itself again. */
export const RETRY_MIN = 5;
export const stillAway = (rec, status, now) => !!rec && !status?.up && (!!status?.maint || Math.round((now - rec.since) / 60_000) % RETRY_MIN !== 0);

/**
 * After a live pass: what to keep in OUT_KEY and what to tell the ops chat.
 * @param {null|{since:number,maint?:boolean,said?:number}} rec   what was stored
 * @param {{oks:number,fails:number,maint:boolean}} sky
 * @param {null|{up:boolean,maint:boolean}} status  the status page, read when `rec` exists
 * @returns {{ put?: object, del?: boolean, say?: string }}
 */
export function outAfterPass(rec, sky, status, now) {
  if (!rec) return sky.fails > 0 && sky.oks === 0 ? { put: { since: now } } : {};
  if (sky.oks > 0 || (sky.fails === 0 && status?.up)) {
    return { del: true, ...(rec.said ? { say: `✅ <b>Orderly answers again</b>\nIt was away for ${Math.max(1, Math.round((now - rec.since) / 60_000))} minutes. Live agents carry on.` } : {}) };
  }
  const maint = !!status?.maint, next = { ...rec, ...(maint ? { maint: true } : {}) };
  if (!rec.said && now - rec.since >= OUT_SAY_MS) {
    return { put: { ...next, said: now }, say: `🛠 <b>${maint ? "Orderly is down for maintenance" : "Orderly isn't answering"}</b>\nFor ${Math.round((now - rec.since) / 60_000)} minutes now. No live agent opens anything; open trades are asked about once a minute, and any close that is due goes out when it is back.` };
  }
  return maint !== !!rec.maint && maint ? { put: next } : {};
}

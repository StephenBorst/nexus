// ── nexus-carry-engine · WORKER SHELL (Phase 3, PAPER) ────────────────────────
// Cron worker that runs the sector-neutral funding-carry basket in PAPER and serves
// its live, verifiable track record. Every tick: fetch Orderly public futures → build
// the { funding, mark } snapshot → each paper book (carryBooks.mjs) → persist to KV. Read-only endpoints
// expose the books, their curves and their daily rows.
//
// PAPER ONLY. There is no key, no order, no money-path here. The live maker executor
// (Phase 3b) is a separate, security-reviewed switch that reuses the SAME engine — it
// is intentionally NOT in this file. Do not add order placement here.
import { summarize, PAPER_COST_BPS } from "./carryPaper.mjs";
import { snapshotFromFutures, coverage, fundingPeriods } from "./carryLive.mjs";
import { BOOKS, EPOCH, FIRST_EPOCH, START_KEY, REBALANCE_UTC_HOUR, archiveKey, bookById, loadBook, newState, startOnce, stepBook } from "./carryBooks.mjs";
import { readDays } from "./carryLedger.mjs";
import { liquidityFromFutures, readQuotes, stampFills } from "./carryQuotes.mjs";
import { runLive } from "./carryLiveExec.mjs";
import { carryAdminOk } from "./carryAuth.mjs";
import { orderlyGet } from "../nexus-lab-api/orderlyGet.mjs";
import { delistedNow } from "../nexus-agent-exec/delisted.mjs";

const ORDERLY = "https://api-evm.orderly.org";

/** What both books share. Paper only: the live path never reads makerFeeBps. */
function sharedConfig(env) {
  return {
    capital: num(env.CARRY_CAPITAL, 1000),
    perSide: num(env.CARRY_PERSIDE, 1),
    makerFeeBps: num(env.CARRY_MAKER_BPS, PAPER_COST_BPS),
    minFundingSpread: env.CARRY_MIN_SPREAD != null ? Number(env.CARRY_MIN_SPREAD) : 0,
  };
}
const num = (v, d) => (v != null && Number.isFinite(Number(v)) ? Number(v) : d);

const stateOf = async (env, book) => (await loadBook(env.CARRY, book)) || newState(book, sharedConfig(env));
const ruleOf = (book) => ({ minSwitchBps: book.minSwitchBps, minHoldDays: 0, rebalanceUtcHour: REBALANCE_UTC_HOUR });
const recordBody = (env, s, book) => ({ mode: env.CARRY_MODE || "paper", ...(book ? { book: book.id, rule: ruleOf(book), epoch: s.epoch } : {}), summary: summarize(s), equityCurve: s.equityCurve || [], delisted: s.delisted || [] });

const get = (path) => orderlyGet(`${ORDERLY}${path}`); // throws on anything but a good answer

async function fetchSnapshot(env) {
  const [d, periods] = await Promise.all([get("/v1/public/futures"), fundingPeriods(env.CARRY, get)]);
  const rows = d?.data?.rows || [];
  return { ...snapshotFromFutures(rows, periods), liq: liquidityFromFutures(rows) };
}

/** Held markets with no price this tick that Orderly itself says are gone (its own endpoint AND the whole market list). */
async function heldDelisted(state, snap) {
  const out = [];
  for (const l of state.book.legs) if (!(snap.mark[l.symbol] > 0) && await delistedNow(`PERP_${l.symbol}_USDC`, get)) out.push(l.symbol);
  return out;
}

/** Both paper books on one snapshot and one time. A book that fails keeps its stored record and never stops the other. */
async function runTick(env, snap) {
  snap = snap || await fetchSnapshot(env);
  const cov = coverage(snap);
  // guard: don't rebalance on a thin/broken data pull (would churn the book wrongly)
  if (cov.tradableSectors < 2) return { skipped: "thin_snapshot", coverage: cov };
  const { liq, ...prices } = snap, now = Date.now(), shared = sharedConfig(env), start = startOnce(env.CARRY, prices, now);
  const failed = (book, e) => { console.error(`carry book ${book.id} failed:`, e?.stack || e); return { error: String(e?.message || e) }; };

  const steps = [];
  for (const book of BOOKS) {
    try { steps.push({ book, ...await stepBook(env.CARRY, book, { shared, snap: prices, now, start, delistedOf: heldDelisted }) }); }
    catch (e) { steps.push({ book, ...failed(book, e) }); }
  }
  // One read of the real bid and ask for every coin either book filled. It never throws, and it changes no number in a book.
  const filled = steps.flatMap((s) => s.tick?.fills || []);
  const quotes = filled.length ? await readQuotes(new Set(filled.map((f) => f.symbol))) : {};

  const books = {};
  for (const { book, state, tick, error } of steps) {
    if (error) { books[book.id] = { error }; continue; }
    try {
      if (state.day?.from === now) stampFills(state.day.fills, quotes, liq);
      state.lastCoverage = cov;
      await env.CARRY.put(book.key, JSON.stringify(state));
      books[book.id] = { tick, summary: summarize(state) };
    } catch (e) { books[book.id] = failed(book, e); }
  }
  return { coverage: cov, ...books[BOOKS[0].id], books };
}

const json = (o, status = 200) => new Response(JSON.stringify(o), {
  status, headers: { "content-type": "application/json", "access-control-allow-origin": "*" },
});
// Fail closed: no CARRY_ADMIN_TOKEN = nobody (carryAuth.mjs). It used to let everybody in.
const authed = (req, env) => carryAdminOk(req.headers.get("x-carry-token"), env.CARRY_ADMIN_TOKEN);

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      try {
        const snap = await fetchSnapshot(env);
        const cov = coverage(snap);
        if (cov.tradableSectors < 2) { console.log("carry skip thin", JSON.stringify(cov)); return; }
        // Two crons, race-free: the hourly runs PAPER (the public record); the */5 runs the
        // LIVE re-quote (chase maker fills). At :00 both fire as separate events — paper on
        // the hour, live on the fives, never overlapping the live path.
        if (event.cron === "*/5 * * * *") {
          if (env.CARRY_LIVE === "true") {
            const live = await runLive(env, snap);
            if (live && !live.skipped) env.CARRY?.put("ops:carry:live:heartbeat", String(Date.now()));
            console.log("carry live", JSON.stringify(live));
          }
        } else { // "0 * * * *" (or any fallback) → paper record
          const { books } = await runTick(env, snap);
          // Each book's own lastTickTs is its heartbeat: nexus-ledger-anchor's monitor alerts when either one stops.
          for (const [id, b] of Object.entries(books)) console.log("carry paper", id, b.error || JSON.stringify({ equity: b.tick.equity, rebalanced: b.tick.rebalanced, fills: b.tick.fills.length }));
        }
      } catch (e) { console.error("carry tick error", e && e.stack || e); }
    })());
  },

  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      const book = bookById(url.searchParams.get("book"));
      if (!book) return json({ error: "unknown_book", books: BOOKS.map((b) => b.id) }, 404);
      if (url.pathname === "/carry/health") {
        const age = (s) => (s.lastTickTs ? Math.round((Date.now() - s.lastTickTs) / 1000) : null);
        const states = await Promise.all(BOOKS.map((b) => stateOf(env, b)));
        const books = Object.fromEntries(BOOKS.map((b, i) => [b.id, { legs: states[i].book.legs.length, rebalances: states[i].rebalances, lastTickAgeSec: age(states[i]) }]));
        return json({ ok: true, mode: env.CARRY_MODE || "paper", ...books[book.id], books });
      }
      if (url.pathname === "/carry/status") {
        const s = await stateOf(env, book);
        return json({ mode: env.CARRY_MODE || "paper", id: book.id, rule: ruleOf(book), config: s.config, book: s.book.legs, coverage: s.lastCoverage || null, summary: summarize(s) });
      }
      if (url.pathname === "/carry/record") return json(recordBody(env, await stateOf(env, book), book));
      if (url.pathname === "/carry/days") {
        const s = await stateOf(env, book);
        return json({ book: book.id, rule: ruleOf(book), startedTs: s.startedTs || null, days: await readDays(env.CARRY, book.id, s), open: s.day ? { n: s.day.n, from: s.day.from, fills: s.day.fills } : null });
      }
      if (url.pathname === "/carry/archive") {
        const raw = await env.CARRY.get(archiveKey(book, url.searchParams.get("epoch") || (book === BOOKS[0] ? FIRST_EPOCH : EPOCH)));
        return raw ? json(recordBody(env, JSON.parse(raw))) : json({ error: "not_found" }, 404);
      }
      if (url.pathname === "/carry/tick" && req.method === "POST") {
        if (!authed(req, env)) return json({ error: "unauthorized" }, 401);
        return json(await runTick(env));
      }
      if (url.pathname === "/carry/live/status") {
        const armed = env.CARRY_LIVE === "true";
        const hasKey = !!(env.CARRY_TRADING_KEY && env.CARRY_ACCOUNT_ID);
        const killed = !!(await env.CARRY.get("carry:kill"));
        const raw = await env.CARRY.get("carry:live:state");
        return json({ armed, hasKey, killed, liveCapital: Number(env.CARRY_LIVE_CAPITAL || env.CARRY_CAPITAL || 1000), lastLive: raw ? JSON.parse(raw) : null });
      }
      if (url.pathname === "/carry/live/tick" && req.method === "POST") {
        if (!authed(req, env)) return json({ error: "unauthorized" }, 401);
        return json(await runLive(env, await fetchSnapshot(env)));
      }
      if (url.pathname === "/carry/kill" && req.method === "POST") {
        if (!authed(req, env)) return json({ error: "unauthorized" }, 401);
        await env.CARRY.put("carry:kill", "1");
        return json({ ok: true, killed: true });
      }
      if (url.pathname === "/carry/unkill" && req.method === "POST") {
        if (!authed(req, env)) return json({ error: "unauthorized" }, 401);
        await env.CARRY.delete("carry:kill");
        return json({ ok: true, killed: false });
      }
      if (url.pathname === "/carry/reset" && req.method === "POST") {
        if (!authed(req, env)) return json({ error: "unauthorized" }, 401);
        // Both start again together: with the start snapshot gone, the next tick stores a new one and opens both on it.
        await env.CARRY.delete(START_KEY);
        for (const b of BOOKS) await env.CARRY.put(b.key, JSON.stringify(newState(b, sharedConfig(env))));
        return json({ ok: true, reset: true });
      }
      return json({ error: "not_found", routes: ["/carry/health", "/carry/status", "/carry/record", "/carry/days", "/carry/archive", "/carry/live/status", "POST /carry/tick", "POST /carry/reset", "POST /carry/live/tick", "POST /carry/kill", "POST /carry/unkill"] }, 404);
    } catch (e) {
      return json({ error: String((e && e.message) || e) }, 500);
    }
  },
};

// ── nexus-carry-engine · WORKER SHELL (Phase 3, PAPER) ────────────────────────
// Cron worker that runs the sector-neutral funding-carry basket in PAPER and serves
// its live, verifiable track record. Every tick: fetch Orderly public futures → build
// the { funding, mark } snapshot → stepPaper() → persist to KV. Read-only endpoints
// expose the book + equity curve so the sleeve proves itself in the open.
//
// PAPER ONLY. There is no key, no order, no money-path here. The live maker executor
// (Phase 3b) is a separate, security-reviewed switch that reuses the SAME engine — it
// is intentionally NOT in this file. Do not add order placement here.
import { freshState, stepPaper, summarize, PAPER_COST_BPS } from "./carryPaper.mjs";
import { snapshotFromFutures, coverage, fundingPeriods } from "./carryLive.mjs";
import { runLive } from "./carryLiveExec.mjs";
import { carryAdminOk } from "./carryAuth.mjs";
import { orderlyGet } from "../nexus-lab-api/orderlyGet.mjs";
import { delistedNow } from "../nexus-agent-exec/delisted.mjs";

const ORDERLY = "https://api-evm.orderly.org";
const STATE_KEY = "carry:state";
// The paper record's generation. A stored record from another one is copied to ARCHIVE_KEY, then started again from zero.
// The first (to 2026-12-24) was part measured with 4h markets counted at half: it is kept, never rewritten.
export const EPOCH = "2026-12-24";
export const ARCHIVE_KEY = `carry:archive:${EPOCH}`;

function defaultConfig(env) {
  return {
    capital: num(env.CARRY_CAPITAL, 1000),
    perSide: num(env.CARRY_PERSIDE, 1),
    rebalanceHours: num(env.CARRY_REBAL_H, 24),
    makerFeeBps: num(env.CARRY_MAKER_BPS, PAPER_COST_BPS), // paper only: the live path never reads it
    minFundingSpread: env.CARRY_MIN_SPREAD != null ? Number(env.CARRY_MIN_SPREAD) : 0,
  };
}
const num = (v, d) => (v != null && Number.isFinite(Number(v)) ? Number(v) : d);

const newState = (env) => ({ ...freshState(defaultConfig(env)), epoch: EPOCH });

async function loadState(env) {
  const raw = await env.CARRY.get(STATE_KEY);
  if (raw) { try { return JSON.parse(raw); } catch { /* fall through to fresh */ } }
  return newState(env);
}
/** The tick's state: an older generation is archived (once, never overwritten) before a new one starts. A failed write throws. */
async function tickState(env) {
  const s = await loadState(env);
  if (s.epoch === EPOCH) return s;
  if (!(await env.CARRY.get(ARCHIVE_KEY))) await env.CARRY.put(ARCHIVE_KEY, JSON.stringify(s));
  return newState(env);
}
const recordBody = (env, s) => ({ mode: env.CARRY_MODE || "paper", summary: summarize(s), equityCurve: s.equityCurve || [], delisted: s.delisted || [] });
async function saveState(env, s) { await env.CARRY.put(STATE_KEY, JSON.stringify(s)); }

const get = (path) => orderlyGet(`${ORDERLY}${path}`); // throws on anything but a good answer

async function fetchSnapshot(env) {
  const [d, periods] = await Promise.all([get("/v1/public/futures"), fundingPeriods(env.CARRY, get)]);
  return snapshotFromFutures(d?.data?.rows || [], periods);
}

/** Held markets with no price this tick that Orderly itself says are gone (its own endpoint AND the whole market list). */
async function heldDelisted(state, snap) {
  const out = [];
  for (const l of state.book.legs) if (!(snap.mark[l.symbol] > 0) && await delistedNow(`PERP_${l.symbol}_USDC`, get)) out.push(l.symbol);
  return out;
}

async function runTick(env, snap) {
  snap = snap || await fetchSnapshot(env);
  const cov = coverage(snap);
  // guard: don't rebalance on a thin/broken data pull (would churn the book wrongly)
  if (cov.tradableSectors < 2) return { skipped: "thin_snapshot", coverage: cov };
  const state = await tickState(env);
  const delisted = await heldDelisted(state, snap);
  const { state: next, tick } = stepPaper(state, { ...snap, delisted }, Date.now(), defaultConfig(env));
  next.lastCoverage = cov;
  await saveState(env, next);
  return { tick, coverage: cov, summary: summarize(next) };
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
          const paper = await runTick(env, snap);
          env.CARRY?.put("ops:carry:heartbeat", String(Date.now()));
          console.log("carry paper", JSON.stringify(paper.tick || paper.skipped));
        }
      } catch (e) { console.error("carry tick error", e && e.stack || e); }
    })());
  },

  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (url.pathname === "/carry/health") {
        const s = await loadState(env);
        const ageSec = s.lastTickTs ? Math.round((Date.now() - s.lastTickTs) / 1000) : null;
        return json({ ok: true, mode: env.CARRY_MODE || "paper", legs: s.book.legs.length, rebalances: s.rebalances, lastTickAgeSec: ageSec });
      }
      if (url.pathname === "/carry/status") {
        const s = await loadState(env);
        return json({ mode: env.CARRY_MODE || "paper", config: s.config, book: s.book.legs, coverage: s.lastCoverage || null, summary: summarize(s) });
      }
      if (url.pathname === "/carry/record") {
        const s = await loadState(env);
        return json(recordBody(env, s));
      }
      if (url.pathname === "/carry/archive") {
        const raw = await env.CARRY.get(ARCHIVE_KEY);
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
        await saveState(env, newState(env));
        return json({ ok: true, reset: true });
      }
      return json({ error: "not_found", routes: ["/carry/health", "/carry/status", "/carry/record", "/carry/archive", "/carry/live/status", "POST /carry/tick", "POST /carry/reset", "POST /carry/live/tick", "POST /carry/kill", "POST /carry/unkill"] }, 404);
    } catch (e) {
      return json({ error: String((e && e.message) || e) }, 500);
    }
  },
};

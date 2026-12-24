// ── Funnel counters in KV (rules: app/lib/funnel.mjs) ─────────────────────────────────────────────
// KV has no atomic increment, so a counter that every beacon read-modify-writes loses updates when two land
// together. Two things keep that small: each write picks one of SHARDS keys at random (concurrent writers rarely
// pick the same one; the read sums them), and an id's "seen" record is written BEFORE its counters, so a failure
// undercounts rather than double counts. It is still approximate under heavy concurrency; that is the price of
// no new binding (Workers Analytics Engine is the exact answer if it ever matters).
//
//   funnel:seen:v1:{id}              { f, v, s, c } what this id has done (60 days)
//   funnel:daily:v1:{date}:s{0..7}   { d, x, k } unique step events, unique details, cohort credits (90 days)
//
// Lives in NEXUS_AGENT (the namespace lab-api and the exec worker share) so the exec worker can report a live
// agent's first order without an HTTP hop; lab-api falls back to LAB_STORE if it isn't bound.
import { SHARDS, datesBack, dayOf, applyEvent, rollup, funnelLine } from "../../app/lib/funnel.mjs";

export const SEEN_TTL_S = 5184000;
export const DAY_TTL_S = 7776000;
export const SEEN_KEY = (id) => `funnel:seen:v1:${id}`;
export const DAY_KEY = (date, shard) => `funnel:daily:v1:${date}:s${shard}`;

const parse = (raw) => {
  try { const v = JSON.parse(raw); return v && typeof v === "object" ? v : null; } catch { return null; }
};
const addInto = (to, from) => { for (const [k, v] of Object.entries(from || {})) to[k] = (to[k] || 0) + v; };
const empty = (p) => !Object.keys(p.d).length && !Object.keys(p.x).length && !Object.keys(p.k).length;

async function bumpShard(kv, date, part, shard) {
  const key = DAY_KEY(date, shard);
  const cur = parse(await kv.get(key)) || {};
  const next = { d: cur.d || {}, x: cur.x || {}, k: cur.k || {} };
  addInto(next.d, part.d); addInto(next.x, part.x); addInto(next.k, part.k);
  await kv.put(key, JSON.stringify(next), { expirationTtl: DAY_TTL_S });
}

/** Book one validated event. Throws on a KV failure: callers wrap it (a beacon is never worth an error). */
export async function recordFunnelEvent(kv, ev, { now = Date.now, rand = Math.random } = {}) {
  const today = dayOf(now());
  const seenKey = SEEN_KEY(ev.id);
  const plan = applyEvent(parse(await kv.get(seenKey)), ev, today);
  if (!plan.changed) return { counted: false };
  await kv.put(seenKey, JSON.stringify(plan.record), { expirationTtl: SEEN_TTL_S });
  const parts = new Map();
  const part = (date) => { if (!parts.has(date)) parts.set(date, { d: {}, x: {}, k: {} }); return parts.get(date); };
  addInto(part(today).d, plan.inc.d); addInto(part(today).x, plan.inc.x);
  addInto(part(plan.record.f).k, plan.cinc.k);
  for (const [date, p] of parts) {
    if (empty(p)) continue;
    await bumpShard(kv, date, p, Math.floor(rand() * SHARDS) % SHARDS);
  }
  return { counted: true };
}

/** The last `days` days, oldest first: [{ date, d, x, k, unread }] with the shards summed. `unread` = shards that failed to read, so the sums are low. */
export async function readFunnel(kv, { days, now = Date.now() }) {
  const dates = datesBack(now, days).reverse();
  return Promise.all(dates.map(async (date) => {
    const rec = { date, d: {}, x: {}, k: {}, unread: 0 };
    const shards = await Promise.all(Array.from({ length: SHARDS }, async (_, s) => {
      try { return parse(await kv.get(DAY_KEY(date, s))); } catch { rec.unread++; return null; }
    }));
    for (const sh of shards) if (sh) { addInto(rec.d, sh.d); addInto(rec.x, sh.x); addInto(rec.k, sh.k); }
    return rec;
  }));
}

/** Yesterday's funnel line for the owner digest; null = nothing counted. A failed read says so: it is never shown as a quiet day. */
export async function funnelDigestLine(env, nowMs = Date.now()) {
  try {
    const kv = env.NEXUS_AGENT || env.LAB_STORE;
    if (!kv) return null;
    const [yesterday] = await readFunnel(kv, { days: 1, now: nowMs - 86400_000 });
    const line = funnelLine(rollup([yesterday]));
    if (!yesterday.unread) return line;
    return `${line ? `${line} · ` : ""}${yesterday.unread} of ${SHARDS} counters unread, so this is low`;
  } catch { return "unread right now"; }
}

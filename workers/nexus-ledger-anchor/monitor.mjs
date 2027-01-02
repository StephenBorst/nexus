// ── Ops monitor: the rules (tested in monitor.test.mjs; index.js runs them every 10 minutes) ─────────────────────
// Each check is OK, BAD (an alert), UNREAD (it couldn't be read, so nothing is claimed about it) or OFF (switched off on
// purpose). "All healthy" is only ever said when every check that is on was READ and is OK. Until 2026-12-24 a failed read
// was logged and skipped, so a run that could read nothing still said "all healthy. Anchoring live, gas OK" with anchoring off.
// No viem here: the gas check needs it, so index.js hands that one in (`extra`).

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const MONITOR_BEAT_KEY = "ops:monitor:heartbeat"; // read by lab-api's GET /health: says this monitor itself is alive
export const REALERT_MS = 3 * HOUR;      // an ongoing problem repeats at most this often
export const RECOVER_WITHIN_MS = 24 * HOUR; // an older stamp is a long-forgotten incident: cleared without a message
export const API_HEALTH_URL = "https://og.nexustradinglabs.com/health";
// The Pages host, not trade.nexustradinglabs.com: a check that runs inside Cloudflare can't vouch for our own domain or DNS.
// The outside uptime monitor does that (docs/runbooks/uptime.md).
export const APP_URL = "https://nexus-trading-lab.pages.dev/lab";

const ALERT_KEY = (id) => `ops:alert:${id}`;
const mins = (ms) => Math.max(0, Math.round(ms / MIN));

/** Written by the carry engine when both its books start (START_KEY in its carryBooks.mjs, test-pinned). */
export const CARRY_START_KEY = "carry:start:2026-12-25";

/** A field of a stored JSON document. A broken document is a stopped book, not an unread one: the engine refuses to run on it. */
const field = (pick) => (raw) => { try { return pick(JSON.parse(raw)); } catch { return NaN; } };

/** The heartbeats in KV: who stamps, how late is too late, and what stops when it stops. */
export const BEATS = Object.freeze([
  { id: "brain", store: "NEXUS_AGENT", key: "ops:brain:heartbeat", label: "brain", maxMin: 15,
    bad: (m) => `🧠 Brain down: last run was <b>${m} min</b> ago (it runs every 5 min). Agents get no new signals.` },
  { id: "exec", store: "NEXUS_AGENT", key: "ops:exec:heartbeat", label: "order worker", maxMin: 10,
    bad: (m) => `⚙️ Order worker down: last tick was <b>${m} min</b> ago (it runs every minute). Open agent positions aren't being managed; live ones have only the stop resting on Orderly.` },
  { id: "paper", store: "NEXUS_AGENT", key: "ops:exec:paper:heartbeat", label: "paper runs", maxMin: 10,
    bad: (m) => `📄 Paper runs stopped: their last pass was <b>${m} min</b> ago (it runs every minute). Their open trades aren't being checked. Live agents have their own line.` },
  { id: "paper_schedule", store: "NEXUS_AGENT", key: "ops:exec:paper:own:heartbeat", label: "paper runs' own schedule", maxMin: 60,
    bad: (m) => `📄 The paper runs' own schedule last did their pass <b>${m} min</b> ago. Nothing is lost while the live run covers for it ("paper" on /health), but live agents share its time again: redeploy nexus-agent-exec.` },
  { id: "labapi", store: "NEXUS_AGENT", key: "ops:labapi:beat:m1", label: "lab-api jobs", maxMin: 15,
    bad: (m) => `🕒 lab-api scheduler down: the minute call check last finished <b>${m} min</b> ago. Calls aren't being settled and the owner digest is silent.` },
  // The hourly owner alerts (lab-api opsDigest.mjs). They report every other late job and can't report themselves, so it is checked here.
  { id: "digest", store: "NEXUS_AGENT", key: "ops:labapi:beat:digest", label: "owner alerts", maxMin: 150,
    bad: (m) => `📭 Owner alerts stopped: their last full run was <b>${m} min</b> ago (they run every hour). A late job, a dead feed or paper parity drift can go unreported until they run again. Check the lab-api logs for "[digest]".` },
  // Read from the carry engine's own KV. It used to be fetched from its workers.dev address, which Cloudflare refuses
  // between two workers of one account, and a refused fetch was skipped without a word.
  // Two paper books, each its own check: one can stop while the other runs. `since` = when both were due to start, so a book
  // that never wrote anything is late too, not just "unread".
  ...[["carry", "carry:state", "carry record"], ["carry_low", "carry:state:low-turnover", "low-turnover carry record"]].map(([id, key, label]) => (
    { id, store: "CARRY", key, label, maxMin: 90, timeOf: field((s) => s?.lastTickTs), since: { key: CARRY_START_KEY, timeOf: field((s) => s?.t) },
      bad: (m) => `◈ Carry book stopped updating: no hourly tick of the ${label} in <b>${m} min</b>. It is paused; the other book is checked on its own.` })),
]);

/** One heartbeat → a check. Never stamped = unread, never "down" and never "healthy". */
export async function checkBeat(env, b, now) {
  let t;
  try {
    const raw = await env[b.store].get(b.key);
    t = Number(raw && b.timeOf ? b.timeOf(raw) : raw);
    if (!(t > 0) && b.since) t = Number(b.since.timeOf(await env[b.store].get(b.since.key)));
  } catch { return { id: b.id, label: b.label, state: "unread" }; }
  if (!Number.isFinite(t) || t <= 0) return { id: b.id, label: b.label, state: "unread" };
  const age = mins(now - t);
  return age > b.maxMin ? { id: b.id, label: b.label, state: "bad", msg: b.bad(age) } : { id: b.id, label: b.label, state: "ok" };
}

/** The live carry executor, only while it is really running: it writes carry:live:state on each live run, and runs only when armed. */
export async function checkCarryLive(env, now) {
  const off = { id: "carry_live", label: "carry live orders", state: "off" };
  try {
    const last = JSON.parse((await env.CARRY.get("carry:live:state")) || "null");
    if (!(last?.ts > 0) || now - last.ts > 24 * HOUR) return off;
    if (await env.CARRY.get("carry:kill")) return { ...off, state: "bad", msg: "◈ Carry LIVE kill switch is ON: the maker executor is halted." };
    const errs = (last.results || []).filter((r) => r && r.error);
    if (errs.length) return { ...off, state: "bad", msg: `◈ Carry live orders rejected (<b>${errs.length}</b>): <code>${escapeHtml(String(errs[0].error).slice(0, 80))}</code>` };
    return { ...off, state: "ok" };
  } catch { return { ...off, state: "unread" }; }
}

export const escapeHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** One page over HTTP: two tries, so a single dropped request never pages anyone. `good(status, text)` decides. */
export async function checkUrl({ id, label, url, good, bad }, { fetchImpl, wait }) {
  let why = "";
  for (let i = 0; i < 2; i++) {
    if (i) await wait(5000);
    try {
      const r = await fetchImpl(url, { headers: { "User-Agent": "nexus-ops-monitor" }, signal: AbortSignal.timeout(15_000) });
      if (good(r.status, await r.text())) return { id, label, state: "ok" };
      why = `answered ${r.status}`;
    } catch (e) { why = e?.name === "TimeoutError" ? "no answer in 15s" : "no answer"; }
  }
  return { id, label, state: "bad", msg: bad(why) };
}

export const URL_CHECKS = Object.freeze([
  // 503 still means "the API answered": which job is late is the heartbeats' alert, not this one's.
  { id: "api", label: "API", url: API_HEALTH_URL, good: (s, t) => (s === 200 || s === 503) && t.includes('"checks"'),
    bad: (why) => `🔌 lab-api isn't answering (${why}). Boards, calls and agent controls fail in the app.` },
  { id: "app", label: "app page", url: APP_URL, good: (s, t) => s === 200 && t.includes('id="root"'),
    bad: (why) => `🖥️ The app page isn't loading (${why}). Orders already on Orderly are unaffected.` },
]);

/** Every check of one run. `extra` = checks index.js makes itself (anchor gas and freshness). */
export async function runChecks(env, { now = Date.now(), fetchImpl = globalThis.fetch, wait = (ms) => new Promise((r) => setTimeout(r, ms)), extra = [] } = {}) {
  const [beats, live, urls, more] = await Promise.all([
    Promise.all(BEATS.map((b) => checkBeat(env, b, now))),
    checkCarryLive(env, now),
    Promise.all(URL_CHECKS.map((c) => checkUrl(c, { fetchImpl, wait }))),
    Promise.all(extra.map(async (c) => { try { return await c.run(); } catch { return { id: c.id, label: c.label, state: "unread" }; } })),
  ]);
  return [...beats, live, ...urls, ...more];
}

/** The daily line. It names what was checked, what is off, and what couldn't be read. */
export function healthyText(checks) {
  const names = (state) => checks.filter((c) => c.state === state).map((c) => c.label).join(", ");
  const unread = names("unread"), off = names("off");
  return [
    unread ? `⚠️ <b>Nexus ops</b>: nothing found down, but not everything could be read.\nCouldn't read: ${unread}.` : "✅ <b>Nexus ops</b>: every check passed.",
    names("ok") ? `Working: ${names("ok")}.` : "",
    off ? `Off on purpose: ${off}.` : "",
  ].filter(Boolean).join("\n");
}

/**
 * Turn one run's checks into messages. A stamp is written only once the message really went out (a refused send used to
 * silence that alert for 3 hours). `send(text)` → true when Telegram took it.
 */
export async function report(env, checks, { now = Date.now(), send }) {
  const kv = env.NEXUS_AGENT;
  const sent = [];
  // An unreadable stamp must not mean "alert on every run": then only the first run of each hour speaks.
  const readStamp = async (id) => { try { return { at: Number(await kv.get(ALERT_KEY(id))) || 0 }; } catch { return { at: 0, unread: true }; } };
  const stamp = async (id) => { try { await kv.put(ALERT_KEY(id), String(now)); } catch (e) { console.error("[monitor] stamp:", String(e?.message || e)); } };
  const topOfHour = new Date(now).getUTCMinutes() < 10;

  for (const c of checks) {
    if (c.state !== "bad" && c.state !== "ok") continue;
    const s = await readStamp(c.id);
    if (c.state === "bad") {
      if (s.unread ? !topOfHour : now - s.at < REALERT_MS) continue;
      if (await send(`🚨 <b>Nexus ops alert</b>\n\n${c.msg}`)) { await stamp(c.id); sent.push(c.id); }
    } else if (s.at > 0) {
      const fresh = now - s.at < RECOVER_WITHIN_MS;
      if (fresh && !(await send(`✅ <b>Nexus ops</b>: ${c.label} is back to normal.`))) continue; // kept, so the next run says it
      if (fresh) sent.push(`${c.id}:ok`);
      try { await kv.delete(ALERT_KEY(c.id)); } catch { /* the next run clears it */ }
    }
  }

  // Once a day with nothing down, so a dead monitor isn't mistaken for a quiet one.
  if (!checks.some((c) => c.state === "bad")) {
    const s = await readStamp("heartbeat");
    if (!s.unread && now - s.at >= 24 * HOUR && await send(healthyText(checks))) { await stamp("heartbeat"); sent.push("heartbeat"); }
  }
  return sent;
}

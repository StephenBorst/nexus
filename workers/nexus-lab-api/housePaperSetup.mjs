// ── House paper runs: the setup job (rules app/lib/housePaper.mjs) ──────────────────────────────────────────────────
// Hourly, behind worker var HOUSE_PAPER_RUNS = "true". For each house run: no config stored ⇒ write the house config, a
// fresh state (started_at now, the record's start) and add the id to agent:users; a stored config that matches ⇒
// nothing; one that differs ⇒ reported, never rewritten (a changed config would cut the record in two). Writes only
// those three keys, only for the house ids. Moves no stage, signs nothing, trades nothing itself: exec runs the paper
// trades like any paper agent, the brain computes the read (registeredReadLive.mjs).
// The wide-stop runs (exit-wide-stop-prereg.md Part 2, signed 2026-12-11) are set up by the same job, the same way: their
// own ids, the read's house config with exitContract R_CONTRACT_WIDE. So are the two yardstick bots (yardstickBots.mjs).
// A read the owner stopped (`status: "stopped"`, readPipeline.mjs) is never set up, and its runs come off agent:users once
// flat. One still holding a trade stays until exec has closed it by its own rules. Its config, state and ledger are never
// touched, so its record stays on /proof.
import { HOUSE_PAPER_IDS, HOUSE_PAPER_WIDE_IDS, YARDSTICK_IDS, housePaperPlan } from "../../app/lib/housePaper.mjs";
import { isStopped } from "../../app/lib/readPipeline.mjs";

export async function ensureHousePaper(env, { now = Date.now(), stopped = isStopped } = {}) {
  if (env.HOUSE_PAPER_RUNS !== "true") return { ok: true, off: true, created: [], issues: [] };
  const KV = env.NEXUS_AGENT;
  if (!KV) return { ok: false, error: "no NEXUS_AGENT binding", created: [], issues: [] };
  const created = [], issues = [], running = [], off = [];
  const runs = [
    ...Object.entries(HOUSE_PAPER_IDS).map(([read, id]) => ({ read, id, wide: false })),
    ...Object.entries(HOUSE_PAPER_WIDE_IDS).map(([read, id]) => ({ read, id, wide: true })),
    ...Object.entries(YARDSTICK_IDS).map(([read, id]) => ({ read, id, wide: false, yardstick: true })),
  ];
  for (const { read, id, wide, yardstick = false } of runs) {
    const name = wide ? `${read} (wide stop)` : read;
    if (!yardstick && stopped(read)) {
      try {
        const raw = await KV.get(`agent:state:${id}`);
        if (!raw || !JSON.parse(raw)?.current_position) off.push(id);
      } catch (e) { issues.push(`${name}: stopped, but its record is unread, so it stays listed (${String(e?.message || e).slice(0, 80)})`); }
      continue;
    }
    let stored;
    try { const raw = await KV.get(`agent:config:${id}`); stored = raw ? JSON.parse(raw) : null; }
    catch (e) { issues.push(`${name}: config unread (${String(e?.message || e).slice(0, 80)})`); continue; }
    const plan = housePaperPlan(read, stored, { wide, yardstick });
    if (plan.action === "mismatch") { issues.push(plan.why); continue; }
    if (plan.action === "create") {
      await KV.put(`agent:config:${id}`, JSON.stringify(plan.config));
      // only a FRESH record: an existing state (there should be none) is left as it is
      if (!(await KV.get(`agent:state:${id}`))) {
        await KV.put(`agent:state:${id}`, JSON.stringify({ active: true, daily_pnl: 0, trades_today: 0, last_reset: now, started_at: now, current_position: null, last_signal: null }));
      }
      created.push(name);
    }
    running.push(id);
  }
  // agent:users: re-read right before the write, and write only when a running id is missing or a stopped one is still there
  const removed = [];
  if (running.length || off.length) {
    const wrong = (users) => running.some((id) => !users.includes(id)) || off.some((id) => users.includes(id));
    if (wrong(JSON.parse((await KV.get("agent:users")) || "[]"))) {
      const fresh = JSON.parse((await KV.get("agent:users")) || "[]");
      removed.push(...off.filter((id) => fresh.includes(id)));
      const next = fresh.filter((id) => !off.includes(id));
      for (const id of running) if (!next.includes(id)) next.push(id);
      await KV.put("agent:users", JSON.stringify(next));
    }
  }
  return { ok: true, created, issues, running: running.length, removed };
}

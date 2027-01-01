// /proof strategies may run Assisted and Live (borst 2026-12-29); every other real-money rule still holds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { defaultPicks, forkAgentConfig } from "../../app/lib/forkConfig.mjs";
import { paperOnlyRefusal, paperAndDryOnly, liveArmingRefusal, liveConfirmRefusal, armingStamp } from "../../app/lib/liveArming.mjs";
import { gradedExitRefusal } from "../../app/lib/gradedExit.mjs";
import { forkExitRefusal } from "../../app/lib/forkExit.mjs";
import { registeredReadRefusal } from "./registeredReadLive.mjs";

const open = { killPending: false, halt: { on: false }, twapActive: false };
const ids = ["basis_fade", "basis_cvd", ...REGISTERED_READS.map((r) => r.axis)];
const configs = ids.flatMap((id) => { const p = defaultPicks(id); const b = p && forkAgentConfig(id, p); return b ? [[id, b.config]] : []; });
const refusals = (c) => registeredReadRefusal(c) ?? paperOnlyRefusal(c) ?? gradedExitRefusal(c, false) ?? forkExitRefusal(c, false);

// The runner exit (quiet-runner.md) and the trend exit (slow-trend.md, both 2027-01-01) are on paper only until borst opens it in its own PR.
const onPaper = configs.filter(([id]) => /^(quiet_runner|slow_trend)_/.test(id));

test("the runner and trend strategies are refused in Assisted and Live, and run on Paper and Dry run", () => {
  assert.equal(onPaper.length, 6);
  for (const [id, config] of onPaper) {
    for (const mode of ["ASSISTED", "AUTONOMOUS"]) assert.match(refusals({ ...config, mode }), /on paper only for now/, id);
    for (const mode of ["PAPER", "dry_run"]) assert.equal(gradedExitRefusal({ ...config, mode }, true), null, id);
    assert.equal(paperAndDryOnly(config), true, id);
  }
});

test("every other /proof strategy passes the strategy gates in Assisted and Live", () => {
  assert.ok(configs.length > 30);
  for (const [id, config] of configs.filter((c) => !onPaper.includes(c))) for (const mode of ["ASSISTED", "AUTONOMOUS"]) {
    const c = { ...config, mode };
    assert.equal(refusals(c), null, id + " " + mode);
    assert.equal(paperAndDryOnly(c), false, id);
    if (mode === "AUTONOMOUS") assert.equal(liveArmingRefusal(c, open), null, id);
  }
});

test("Live still needs the confirm, real caps, no kill, no halt", () => {
  const live = { ...configs.find(([id]) => id === "oi_coil_break")[1], mode: "AUTONOMOUS" };
  assert.equal(liveConfirmRefusal(null, live, {}, open).error, "confirm_required");
  assert.equal(liveConfirmRefusal(null, live, { confirm: "GO LIVE", armingStamp: armingStamp(live) }, open), null);
  assert.equal(liveArmingRefusal({ ...live, leverage: 50 }, open).code, "caps_invalid");
  assert.equal(liveArmingRefusal(live, { ...open, killPending: true }).code, "kill_pending");
  assert.equal(liveArmingRefusal(live, { ...open, halt: { on: true } }).code, "live_paused");
});

test("a non-paper activation without a key or v2 key is refused", () => {
  const api = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.ok(api.includes('if (!config || (!isPaper && !v2Live && !tradingKey)) return json({ error: "config and tradingKey required" }'));
  assert.ok(api.includes("if (!v2Link.ok) return json(v2Link.body, request, v2Link.status);"));
});

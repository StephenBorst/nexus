// Paper → live arming on lab-api's routes (app/lib/liveArming.mjs), pinned by source position: index.js isn't importable
// without the worker runtime. Every route that can store a live agent checks the limits + kill + live pause BEFORE it
// writes anything, and activation never deletes a pending kill.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
const route = (cond) => {
  const start = src.indexOf(cond);
  assert.ok(start > 0, `missing route: ${cond}`);
  return src.slice(start, src.indexOf("\n      // ", src.indexOf("\n      }\n", start)));
};
const before = (body, a, b, why) => { const i = body.indexOf(a), j = body.indexOf(b); assert.ok(i > 0, `missing ${a}`); assert.ok(j > 0, `missing ${b}`); assert.ok(i < j, why); };

test("PUT /agent: kill check for every mode, then the live confirmation, before the config or key is stored", () => {
  const r = route('if (request.method === "PUT" && !parts[2]) {');
  before(r, "killRefusal(armCtx)", "AGENT_KV.put(`agent:config:", "a pending kill is checked before anything is written");
  before(r, "killRefusal(armCtx)", "AGENT_KV.delete(`agent:kill:", "activation can't delete a kill that's still closing");
  before(r, "liveConfirmRefusal(", "AGENT_KV.put(`agent:config:", "a live config is confirmed before it's stored");
  before(r, "liveArmingRefusal(config, ctx)", "AGENT_KV.put(`agent:key:", "no key is stored for a refused live config");
  assert.match(r, /runningConfig\(AGENT_KV, address\)[^]*?liveConfirmRefusal\(running, config, body, ctx\)/, "a stopped agent confirms again");
});

test("PUT /agent/config: a live config is confirmed and its limits checked before it's stored", () => {
  const r = route('if (request.method === "PUT" && parts[2] === "config") {');
  before(r, "liveConfirmRefusal(await storedConfig(), config, body, await liveArmCtx())", "AGENT_KV.put(`agent:config:", "checked first");
});

test("Bankr chat routes: going live runs the same limits / kill / pause check before anything is stored", () => {
  const act = route('if (request.method === "POST" && parts[2] === "bankr" && parts[3] === "activate") {');
  before(act, "liveArmingRefusal(config, await liveArmCtx())", "AGENT_KV.put(`agent:config:", "activate");
  const mode = route('if (request.method === "POST" && parts[2] === "bankr" && parts[3] === "mode") {');
  before(mode, "capsRefusal(config)", "AGENT_KV.put(`agent:key:", "a stored config with no caps can't go live");
  before(mode, "liveArmingRefusal({ ...config, mode }, await liveArmCtx())", "AGENT_KV.put(`agent:key:", "mode");
});

test("an unread kill flag or pause flag reads as null, which the rules refuse (fail closed)", () => {
  assert.match(src, /catch \{ return \{ killPending: null, halt: null, twapActive: null \}; \}/);
});

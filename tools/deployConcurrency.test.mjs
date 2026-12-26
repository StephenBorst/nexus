// The deploy runs one at a time, in commit order (2026-12-04): two merges 2 s apart ran side by side and the older
// run finished last, so production went back to the older build until a re-run. Pinned so the queue stays.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("exec ships before lab-api: a stop request is never written for a worker that can't read it yet", () => {
  const y = readFileSync(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8");
  const exec = y.indexOf("- name: Deploy Worker (nexus-agent-exec)"), api = y.indexOf("- name: Deploy Worker (nexus-lab-api)");
  assert.ok(exec > 0 && api > exec);
  assert.equal(y.split("working-directory: workers/nexus-agent-exec").length - 1, 1, "deployed once");
});

test("deploy.yml queues runs (one group, never cancelled mid-deploy)", () => {
  const y = readFileSync(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8");
  const top = y.slice(0, y.indexOf("\njobs:"));
  assert.match(top, /\nconcurrency:\n\s+group: deploy-production\n\s+cancel-in-progress: false\n/, "workflow-level concurrency group, cancel-in-progress false");
});

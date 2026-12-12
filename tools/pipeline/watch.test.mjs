import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { pendingPostmortemTodos } from "./watch.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

test("pendingPostmortemTodos: skips reminder if post-mortem doc already exists on disk", () => {
  // funding_basis_split has docs/research/postmortem-funding_basis_split.md on main
  const changes = [
    { key: "verdict:funding_basis_split", name: "funding_basis_split paper verdict", kind: "verdict", from: "none recorded", to: "FAIL" },
  ];
  const todos = pendingPostmortemTodos(changes, ROOT);
  assert.deepEqual(todos, [], "completed post-mortem is skipped");
});

test("pendingPostmortemTodos: outputs reminder if post-mortem doc does not exist on disk", () => {
  const changes = [
    { key: "verdict:nonexistent_axis_run", name: "nonexistent_axis_run paper verdict", kind: "verdict", from: "none recorded", to: "FAIL" },
  ];
  const todos = pendingPostmortemTodos(changes, ROOT);
  assert.equal(todos.length, 1);
  assert.equal(todos[0], "nonexistent_axis_run FAIL: post-mortem `docs/research/postmortem-nonexistent_axis_run.md` (owner digest step).");
});

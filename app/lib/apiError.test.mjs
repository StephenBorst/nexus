import test from "node:test";
import assert from "node:assert/strict";
import { friendlyError, apiErrorText, INTERNAL_ERROR_COPY } from "./apiError.mjs";
import { INTERNAL_ERROR } from "../../workers/nexus-lab-api/safeError.mjs";

test("the exact copy is pinned", () => {
  assert.equal(INTERNAL_ERROR_COPY, "Something went wrong. Please try again.");
});

test("it maps the worker's own token, so the two cannot drift apart", () => {
  assert.equal(friendlyError(INTERNAL_ERROR), INTERNAL_ERROR_COPY);
  assert.equal(friendlyError("internal_error"), INTERNAL_ERROR_COPY);
  assert.equal(friendlyError("  internal_error "), INTERNAL_ERROR_COPY);
});

test("the wargame's prefixed form maps too", () => {
  assert.equal(friendlyError("simulation error: internal_error"), INTERNAL_ERROR_COPY);
});

test("every other string passes through untouched", () => {
  for (const s of ["daily_limit", "below_min", "verify failed", "Paste a valid transaction hash (0x…).", "simulation error: TypeError: x", "internal_errors", "my internal_error", "run rejected (402)"]) {
    assert.equal(friendlyError(s), s);
  }
});

test("a non-string or empty value takes the fallback, or comes back as it was", () => {
  assert.equal(friendlyError(undefined, "x failed"), "x failed");
  assert.equal(friendlyError(null, "x failed"), "x failed");
  assert.equal(friendlyError("", "x failed"), "x failed");
  assert.equal(friendlyError("   ", "x failed"), "x failed");
  assert.equal(friendlyError(42, "x failed"), "x failed");
  assert.equal(friendlyError({ a: 1 }, "x failed"), "x failed");
  assert.equal(friendlyError(undefined), undefined);
  assert.equal(friendlyError(null), null);
});

test("apiErrorText keeps error-then-hint order and maps the winner", () => {
  assert.equal(apiErrorText({ error: "daily_limit", hint: "Try tomorrow." }, "f"), "daily_limit");
  assert.equal(apiErrorText({ hint: "Try tomorrow." }, "f"), "Try tomorrow.");
  assert.equal(apiErrorText({ error: "internal_error" }, "f"), INTERNAL_ERROR_COPY);
  assert.equal(apiErrorText({}, "verification failed"), "verification failed");
  assert.equal(apiErrorText(null, "verification failed"), "verification failed");
  assert.equal(apiErrorText(undefined, "verification failed"), "verification failed");
});

test("internal_error with a plain-English hint: the hint wins", () => {
  assert.equal(apiErrorText({ error: "internal_error", hint: "Your credit was not used." }, "f"), "Your credit was not used.");
  assert.equal(apiErrorText({ error: "simulation error: internal_error", hint: "Try again in a minute." }, "f"), "Try again in a minute.");
});

test("hint-first routes keep hint first, and still map a bare internal_error", () => {
  assert.equal(apiErrorText({ error: "sweep failed", hint: "Pro needed." }, "Sweep failed", { hintFirst: true }), "Pro needed.");
  assert.equal(apiErrorText({ error: "sweep failed" }, "Sweep failed", { hintFirst: true }), "sweep failed");
  assert.equal(apiErrorText({ error: "internal_error" }, "Sweep failed", { hintFirst: true }), INTERNAL_ERROR_COPY);
  assert.equal(apiErrorText({}, "Sweep failed", { hintFirst: true }), "Sweep failed");
});

// tsc reads these annotations (allowJs, no .d.ts): without them the call sites in NexusPro, SimCreditsBadge, Simulate
// and AgentView see `unknown` and fail `yarn tsc --noEmit` (#814). The string-fallback overload and the string
// return are what keep setState(string) and new Error(string) honest without a cast.
test("the JSDoc types tsc reads stay: string fallback gives string", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("./apiError.mjs", import.meta.url), "utf8");
  assert.match(src, /@overload\n \* @param \{unknown\} raw[^\n]*\n \* @param \{string\} fallback[^\n]*\n \* @returns \{string\}/);
  assert.match(src, /@param \{string\} fallback shown when the body carries no usable error or hint\n[^\n]*\n \* @returns \{string\}\n \*\/\nexport function apiErrorText/);
});

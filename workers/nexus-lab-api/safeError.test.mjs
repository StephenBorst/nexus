// Run: node --test workers/nexus-lab-api/safeError.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { unhandledResponse } from "./safeError.mjs";

test("the last-resort 500 carries no error text and no stack; the log does", async () => {
  const logged = [];
  const orig = console.error;
  console.error = (...a) => logged.push(a.join(" "));
  try {
    const err = new Error("KV binding secret-name missing at /src/routes-x.mjs:42");
    const res = unhandledResponse(err, new Request("https://og.nexustradinglabs.com/x/verified/abc"));
    assert.equal(res.status, 500);
    const text = await res.text();
    assert.deepEqual(JSON.parse(text), { error: "internal_error" });
    assert.doesNotMatch(text, /stack|secret-name|routes-x|detail|at /);
    assert.match(logged.join("\n"), /secret-name/, "the detail is kept for the logs");
    assert.match(logged.join("\n"), /\/x\/verified\/abc/);
  } finally { console.error = orig; }
});

test("it never throws, whatever it is given", () => {
  const orig = console.error; console.error = () => {};
  try {
    for (const e of [null, undefined, "str", { stack: 1 }, Object.create(null)]) assert.equal(unhandledResponse(e, undefined).status, 500);
  } finally { console.error = orig; }
});

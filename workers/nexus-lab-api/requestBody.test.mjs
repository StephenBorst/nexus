// Request bodies are capped before the signature gates copy and parse them (requestBody.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { peekJson, bodyMax, BODY_MAX_DEFAULT, BODY_MAX_CHART, BODY_MAX_LAB } from "./requestBody.mjs";
import { HOSTED_BODY_MAX_BYTES } from "./logic.mjs";

const post = (body, headers = {}) => new Request("https://og.test/x", { method: "POST", body, headers });

test("a normal body is parsed, and the route can still read it", async () => {
  const r = post(JSON.stringify({ walletSig: "0x1", t: "’" }));
  assert.deepEqual(await peekJson(r, ["trade"]), { tooLarge: false, body: { walletSig: "0x1", t: "’" } });
  assert.deepEqual(await r.json(), { walletSig: "0x1", t: "’" });
});

test("no body, not JSON, GET = null and let through", async () => {
  for (const r of [post(undefined), post("{nope"), new Request("https://og.test/x")]) {
    assert.deepEqual(await peekJson(r, ["trade"]), { tooLarge: false, body: null });
  }
});

test("a declared size over the cap is refused without reading a byte", async () => {
  let pulled = 0;
  const fake = { method: "POST", headers: new Headers({ "content-length": String(BODY_MAX_DEFAULT + 1) }), clone() { pulled++; throw new Error("read"); } };
  assert.equal((await peekJson(fake, ["trade"])).tooLarge, true);
  assert.equal(pulled, 0);
});

test("a body that declares no size is stopped at the cap", async () => {
  let sent = 0;
  const chunk = new Uint8Array(256 * 1024).fill(32);
  const stream = new ReadableStream({ pull(c) { sent++; if (sent > 400) c.close(); else c.enqueue(chunk); } });
  const r = new Request("https://og.test/x", { method: "POST", body: stream, duplex: "half" });
  assert.equal((await peekJson(r, ["trade"])).tooLarge, true);
  assert.ok(sent < 12, `read ${sent} chunks of 400`);
});

test("the caps leave room for what the app sends", () => {
  assert.equal(bodyMax(["lab", "0x1"]), BODY_MAX_LAB);
  assert.equal(bodyMax(["upload", "chart"]), BODY_MAX_CHART);
  assert.ok(BODY_MAX_DEFAULT > HOSTED_BODY_MAX_BYTES, "hosted AI keeps its own, smaller answer");
});

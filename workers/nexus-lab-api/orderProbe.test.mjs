// The unknown-order probe: one signed read, its answer raw, and read exactly as the deployed exec reads it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import bs58 from "bs58";
import { PROBE_PATH, probeUnknownOrder, readProbe } from "./orderProbe.mjs";
import { sendOrder } from "../nexus-agent-exec/liveOrder.mjs";
import { saysMissing } from "../nexus-agent-exec/orderlyLine.mjs";

const creds = { secret: bs58.encode(new Uint8Array(32).fill(7)), accountId: "0xacc" }, J = JSON.stringify;
const ANSWERS = [
  [500, J({ success: false, code: -1000, message: "The data does not exist." }), "missing"], // Orderly's documentation
  [400, J({ success: false, code: -1006, message: "The data does not exist." }), "missing"],
  [200, J({ success: false, code: -1006, message: "" }), "missing"],
  [500, J({ success: false, code: -1000, message: "An unknown error occurred while processing the request" }), "unclear"],
  [401, J({ success: false, code: -1002, message: "orderly-account-id header is empty" }), "unclear"], // read live 2026-12-27, unsigned
  [404, "<html>nope</html>", "unclear"], [503, "<html>unavailable</html>", "unclear"], [200, "", "unclear"],
  [429, J({ success: false, code: -1003, message: "Rate limit exceed." }), "limited"], [200, J({ success: true, data: { order_id: 1 } }), "found"],
];

test("each answer is named, with its raw status, code and message", () => {
  for (const [status, text, known] of ANSWERS) assert.equal(readProbe(status, text).known, known, `${status} ${text}`);
  assert.deepEqual(readProbe(...ANSWERS[0]), { status: 500, code: -1000, message: "The data does not exist.", known: "missing" });
  assert.equal(readProbe(400, J({ success: false, message: "x\u001b[31m".repeat(90) })).message.length, 160); assert.equal(readProbe(400, "\u001b[31mred").message, " [31mred");
});
test("exec reads the same answers the same way", async () => {
  for (const [status, text, known] of ANSWERS) {
    let body = null; try { body = JSON.parse(text); } catch { /* a page */ }
    const find = async () => (status === 429 || (status >= 500 && !saysMissing(body)) || !body ? null : body.success === true ? { order: { ...body.data, status: "NEW" } } : saysMissing(body) ? { missing: true } : null);
    const r = await sendOrder({ cid: "nx1", lookOnly: true, io: { find, list: async () => ({ success: true, data: { rows: [] } }) } });
    assert.equal(r.state, "absent"); assert.equal(r.sure, known === "missing", `${status} ${text}`); // sure = Orderly said so itself; else exec waits minutes before it lets go
  }
});
test("one signed GET for an id nobody used; no key = not asked; no answer = said", async () => {
  const calls = [], got = await probeUnknownOrder(creds, { fetchImpl: async (u, i) => { calls.push([i.method, String(u), i.body, Object.keys(i.headers)]); return new Response(ANSWERS[0][1], { status: 500 }); } });
  assert.deepEqual(calls.map((c) => c.slice(0, 3)), [["GET", `https://api-evm.orderly.org${PROBE_PATH}`, undefined]]); assert.ok(calls[0][3].includes("orderly-signature")); assert.equal(got.known, "missing"); assert.equal(got.path, "/v1/client/order/nexus-probe-nonexistent-0");
  assert.ok(!J(got).includes(creds.secret) && !J(got).includes("0xacc"));
  for (const c of [null, { unread: true }]) assert.equal(await probeUnknownOrder(c, { fetchImpl: () => assert.fail("asked") }), null);
  assert.equal((await probeUnknownOrder(creds, { fetchImpl: async () => { throw new Error("no answer"); } })).known, "no_answer");
  assert.doesNotMatch(readFileSync(new URL("./orderProbe.mjs", import.meta.url), "utf8"), /method: "(POST|PUT|DELETE)"/);
});

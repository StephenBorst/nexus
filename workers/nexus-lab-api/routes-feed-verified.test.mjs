// Run: node --test workers/nexus-lab-api/routes-feed-verified.test.mjs
// /feed's sourceVerified flag: an imported X call keeps its rule, and a native call by a wallet with a verified handle
// is marked too. The bindings are read once per page. No network: the KV is an in-memory map.
import test from "node:test";
import assert from "node:assert/strict";
import { handleFeed } from "./routes-feed.mjs";
import { XHANDLES_KEY } from "../../app/lib/xHandle.mjs";

const V = "0x" + "a1".repeat(20); // verified for @traderjoe
const N = "0x" + "b2".repeat(20); // no verified handle
const M = "0x" + "c3".repeat(20); // verified for @other
const POST = "https://x.com/TraderJoe/status/1950000000000000000";

const binding = (handle, wallet) => ({ handle, display: handle, wallet, via: "bio", at: 1 });
const HANDLES = { handles: { traderjoe: binding("traderjoe", V), other: binding("other", M) }, log: [] };
const thesis = (o) => ({ isPublic: true, symbol: "BTC", direction: "LONG", entryPrice: 1, stopLoss: 1, takeProfit: 2, createdAt: 1, ...o });

function kv(init = {}, { failKey } = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  const reads = [];
  return {
    reads,
    get: async (k) => { reads.push(k); if (k === failKey) throw new Error("kv down"); return m.has(k) ? m.get(k) : null; },
    put: async (k, v) => { m.set(k, v); },
    list: async ({ prefix }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }),
  };
}
const feedOf = async (store) => {
  const r = await handleFeed(["feed"], new Request("https://og.nexustradinglabs.com/feed", { headers: { Origin: "https://trade.nexustradinglabs.com" } }), { LAB_STORE: store });
  assert.equal(r.status, 200);
  return (await r.json()).feed;
};
const flag = (items, id) => items.find((t) => t.id === id).sourceVerified;

const LAB = () => ({
  [XHANDLES_KEY]: HANDLES,
  [`lab:${V}`]: { theses: [
    thesis({ id: "v-native" }),
    thesis({ id: "v-import", sourcePost: POST }),
    thesis({ id: "v-import-other", sourcePost: "https://x.com/somebody/status/1950000000000000001" }),
    thesis({ id: "v-private", isPublic: false }),
    thesis({ id: "v-forged", sourceVerified: true, sourcePost: "https://x.com/somebody/status/1950000000000000002" }),
  ] },
  [`lab:${N}`]: { theses: [
    thesis({ id: "n-native" }),
    thesis({ id: "n-forged", sourceVerified: true }),
    thesis({ id: "n-import-of-joe", sourcePost: POST }),
  ] },
  [`lab:${M}`]: { theses: [thesis({ id: "m-native" })] },
});

test("(a) a native call by a wallet with a verified handle is marked", async () => {
  const items = await feedOf(kv(LAB()));
  assert.equal(flag(items, "v-native"), true);
  assert.equal(flag(items, "m-native"), true, "any verified handle counts, not one in particular");
});

test("(b) a native call without one is not: absent, never false; a client value never shows", async () => {
  const items = await feedOf(kv(LAB()));
  assert.equal(flag(items, "n-native"), undefined);
  assert.equal("sourceVerified" in items.find((t) => t.id === "n-native"), false);
  assert.equal(flag(items, "n-forged"), undefined, "a stored sourceVerified is dropped, then worked out");
});

test("(c) an imported X call keeps its rule: only the wallet bound to THAT post's handle wears it", async () => {
  const items = await feedOf(kv(LAB()));
  assert.equal(flag(items, "v-import"), true);
  assert.equal(flag(items, "n-import-of-joe"), undefined, "another wallet importing the handle's post");
  assert.equal(flag(items, "v-import-other"), undefined, "a verified wallet importing SOMEONE ELSE's post is not that post's author");
  assert.equal(flag(items, "v-forged"), undefined);
});

test("private calls stay out of the feed; agent and resolution rows are never marked", async () => {
  const store = kv({
    ...LAB(),
    [`agent:feed:${V}`]: [thesis({ id: "agent-1" })],
  });
  const items = await feedOf(store);
  assert.equal(items.find((t) => t.id === "v-private"), undefined);
  assert.equal(flag(items, "agent-1"), undefined, "the autonomous agent shares the wallet's address but is not the author");
});

test("(d) the bindings are read once per page, however many cards and wallets", async () => {
  const init = LAB();
  for (let i = 0; i < 40; i++) init[`lab:0x${String(i).padStart(2, "0").repeat(20)}`] = { theses: [thesis({ id: `w${i}-1` }), thesis({ id: `w${i}-2` })] };
  const store = kv(init);
  const items = await feedOf(store);
  assert.ok(items.length > 80);
  assert.equal(store.reads.filter((k) => k === XHANDLES_KEY).length, 1);
});

test("an unreadable bindings store fails open: the feed still loads, nothing is marked", async () => {
  const items = await feedOf(kv(LAB(), { failKey: XHANDLES_KEY }));
  assert.ok(items.length >= 8);
  assert.equal(items.filter((t) => t.sourceVerified !== undefined).length, 0);
});

test("a malformed bindings document marks nothing and does not break the feed", async () => {
  for (const doc of ["not json", "null", "[]", JSON.stringify({ handles: "x" })]) {
    const items = await feedOf(kv({ ...LAB(), [XHANDLES_KEY]: doc }));
    assert.equal(items.filter((t) => t.sourceVerified !== undefined).length, 0, doc);
  }
});

test("a handle that moved to another wallet stops marking the old wallet's native calls", async () => {
  const moved = { handles: { traderjoe: binding("traderjoe", N), other: binding("other", M) }, log: [] };
  const items = await feedOf(kv({ ...LAB(), [XHANDLES_KEY]: moved }));
  assert.equal(flag(items, "v-native"), undefined);
  assert.equal(flag(items, "n-native"), true);
});

test("the page makes no extra store read for the mark: one get per wallet record, one per profile, plus fixed keys", async () => {
  const store = kv(LAB());
  await feedOf(store);
  const perCard = store.reads.filter((k) => k !== XHANDLES_KEY && !k.startsWith("lab:") && !k.startsWith("profile:") && !k.startsWith("agent:feed:"));
  assert.deepEqual(perCard.sort(), ["feed:changed:v1", "feed:full:v1", "resolved:feed"], "the stored copy, its change stamp and the resolution events, once each; nothing per card");
});

// Run: node --test app/lib/xHandleWallets.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { verifiedWalletSet, bindHandle } from "./xHandle.mjs";

const A = "0x" + "a1".repeat(20);
const B = "0x" + "b2".repeat(20);

test("verifiedWalletSet: the wallets bound to a handle (bindings store lowercase EVM addresses)", () => {
  const handles = {
    traderjoe: { handle: "traderjoe", wallet: A },
    other: { handle: "other", wallet: B },
  };
  assert.deepEqual([...verifiedWalletSet(handles)].sort(), [A, B]);
});

test("verifiedWalletSet: same strictness as verifiedOf, so a mixed-case binding is not marked (bindings are written lowercase)", () => {
  const mixed = "0x" + "A1".repeat(20);
  assert.equal(verifiedWalletSet({ traderjoe: { handle: "traderjoe", wallet: mixed } }).size, 0);
});

test("verifiedWalletSet: one wallet holding two handles is one entry", () => {
  const set = verifiedWalletSet({ a: { handle: "a", wallet: A }, b: { handle: "b", wallet: A } });
  assert.equal(set.size, 1);
});

test("verifiedWalletSet: unread or malformed bindings give an empty set, never a throw", () => {
  for (const bad of [null, undefined, "x", 5, [], {}]) assert.equal(verifiedWalletSet(bad).size, 0);
  const junk = {
    nowallet: { handle: "nowallet" },
    notevm: { handle: "notevm", wallet: "0x123" },
    mismatch: { handle: "somebody-else", wallet: A },
    nul: null,
  };
  assert.equal(verifiedWalletSet(junk).size, 0, "a binding must name its own handle and an EVM wallet");
});

test("verifiedWalletSet: a handle that moved to another wallet no longer marks the old one", () => {
  let doc = bindHandle(null, { handleKey: "traderjoe", display: "TraderJoe", wallet: A, via: "bio", now: 1 });
  doc = bindHandle(doc, { handleKey: "traderjoe", display: "TraderJoe", wallet: B, via: "bio", now: 2 });
  assert.deepEqual([...verifiedWalletSet(doc.handles)], [B]);
});

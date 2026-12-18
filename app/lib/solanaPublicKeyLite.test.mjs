// core's Solana account id hashes `new PublicKey(address).toBytes()`. The lite PublicKey must give exactly the
// bytes (and the refusals) of the real @solana/web3.js class, or a Solana account would get the wrong Orderly id.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PublicKey as Real } from "@solana/web3.js";
import { PublicKey, base58Decode, base58Encode } from "./solanaPublicKeyLite.mjs";

// mulberry32: seeded, so a failure reproduces.
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("1000 seeded keys: same bytes and same base58 as web3.js (incl. leading zero bytes)", () => {
  const r = rng(20261218);
  for (let i = 0; i < 1000; i++) {
    const bytes = new Uint8Array(32).map(() => Math.floor(r() * 256));
    const lead = i % 10 === 0 ? Math.floor(r() * 4) : 0; // some keys start with zero bytes ("1…" in base58)
    bytes.fill(0, 0, lead);
    const address = new Real(bytes).toBase58();
    assert.equal(base58Encode(bytes), address);
    assert.deepEqual(new PublicKey(address).toBytes(), Uint8Array.from(new Real(address).toBytes()));
    assert.equal(new PublicKey(address).toBase58(), address);
  }
});

test("well-known addresses", () => {
  for (const a of [
    "11111111111111111111111111111111",
    "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    "6uB2ugTM4m7P1BpEG6pLAc2B327nb75JUqVE6svoMRWT",
  ]) {
    assert.deepEqual(new PublicKey(a).toBytes(), Uint8Array.from(new Real(a).toBytes()), a);
    assert.equal(String(new PublicKey(a)), a);
    assert.ok(new PublicKey(a).equals(new Real(a)));
  }
});

test("refuses what web3.js refuses", () => {
  for (const bad of ["", "0OIl", "abc", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1vEPjF", "0x34dF00000000000000000000000000000000B45c"]) {
    assert.throws(() => new Real(bad), `web3.js accepts ${bad}`);
    assert.throws(() => new PublicKey(bad), `lite accepts ${bad}`);
  }
  assert.throws(() => base58Decode("O"), /Non-base58/);
});

test("32 raw bytes round-trip", () => {
  const bytes = new Uint8Array(32).map((_, i) => i * 7);
  assert.deepEqual(new PublicKey(bytes).toBytes(), Uint8Array.from(new Real(bytes).toBytes()));
  assert.equal(new PublicKey(bytes).toBase58(), new Real(bytes).toBase58());
});

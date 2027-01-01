// The Thesis Read from one server answer (thesisRead.mjs). Run: node --test app/lib/thesisRead.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { composeThesisRead, fundingBreadth, readUnreadLine, READ_SOURCES, READ_SOURCE_WORDS } from "./thesisRead.mjs";

const MP = { markets: [
  { coin: "ETH", status: "MISPRICED", direction: "SHORT", fundingAnnualPct: 42 },
  ...Array.from({ length: 9 }, (_, i) => ({ coin: `C${i}`, fundingAnnualPct: 5 })),
] };
const SB = { makerRule: "under-15", traders: [{ address: "0xa", positions: [{ coin: "ETH", side: "SHORT", szUsd: 5e5 }] }, { address: "0xb", positions: [{ coin: "ETH", side: "SHORT", szUsd: 3e5 }] }] };

test("every board read: each part trimmed to what the panel shows, nothing unread", () => {
  const r = composeThesisRead({
    coin: "PERP_ETH_USDC", mispriced: MP, smartBoard: SB, callers: { consensus: { ETH: { side: "SHORT", participants: 3 } } },
    beta: { available: true, beta: 1.2, correlation: 0.7, drivenPct: 55, verdict: "MIXED", history: [1, 2, 3] },
    liqmap: { available: true, currentPrice: "1850", below: [1, 2, 3, 4].map((p) => ({ price: p })), above: [] },
    flow: { basis: { basisPct: 0.1 }, basisSignal: { side: "SHORT", basisPct: 0.1 }, obSignal: { side: "NONE" }, cvdSignal: { side: "LONG", kind: "absorption" }, basisHistory: [1] },
    liquidations: { flush: { side: "UP", ratio: 2 }, history: [1] },
    positioning: { reversion: { revertedPct: 40, samples: 10 }, edgeQuality: { tier: "TRAP" }, points: [1] },
    persistence: { available: true, state: "BUILDING", windowHours: 24, fundingChangePct: 12, oiChangePct: 5, headline: "Still building." },
  });
  assert.equal(r.coin, "ETH");
  assert.deepEqual(r.fused, { verdict: "CONFLUENCE", crowdFade: "SHORT", smartSide: "SHORT", fundingAnnualPct: 42, smartTraders: 2 });
  assert.deepEqual(r.callers, { side: "SHORT", participants: 3 });
  assert.equal(r.breadth.crowdLong, 10);
  assert.deepEqual(r.beta, { beta: 1.2, correlation: 0.7, drivenPct: 55, verdict: "MIXED" }, "no history rides along");
  assert.equal(r.magnets.below.length, 3);
  assert.equal(r.magnets.currentPrice, 1850);
  assert.deepEqual([r.basis, r.ob, r.cvd, r.rawBasis], [{ side: "SHORT", basisPct: 0.1 }, null, { side: "LONG", kind: "absorption" }, 0.1]);
  assert.deepEqual(r.flush, { side: "UP", ratio: 2 });
  assert.deepEqual(r.reversion, { revertedPct: 40, samples: 10, tier: "TRAP" });
  assert.equal(r.momentum.state, "BUILDING");
  assert.deepEqual(r.unread, []);
  assert.equal(readUnreadLine(r.unread), null);
});

test("an unread board is named in plain words, never read as 'nothing on it'; half of positioning is never shown", () => {
  const r = composeThesisRead({ coin: "ETH", mispriced: MP, smartBoard: null, callers: { consensus: {} } });
  assert.equal(r.fused, null, "the fade without the wallets would read as the whole positioning input");
  const noMakers = composeThesisRead({ coin: "ETH", mispriced: MP, smartBoard: { traders: SB.traders }, callers: { consensus: {} } });
  assert.deepEqual([noMakers.fused, noMakers.unread[0]], [null, "tracked wallets"], "nobody could say which are market makers: unread");
  const one = composeThesisRead({ coin: "ETH", mispriced: MP, smartBoard: { ...SB, traders: [SB.traders[0], { ...SB.traders[1], maker: 62 }] } });
  assert.deepEqual([one.fused.verdict, one.fused.smartTraders], ["CROWD", 0], "a market maker doesn't vote");
  assert.deepEqual(r.unread, ["tracked wallets", "BTC beta", "liquidation map", "spot and perp flow", "liquidation feed", "fade history", "setup momentum"]);
  assert.equal(readUnreadLine(["liquidation map", "BTC beta"]), "Couldn’t read: liquidation map, BTC beta.");
  for (const w of Object.values(READ_SOURCE_WORDS)) assert.doesNotMatch(w, /_|[A-Z]{3,}(?!\b)/, "plain words on screen");
});

test("BTC has no beta to itself; an 'available: false' answer is empty, not unread", () => {
  const r = composeThesisRead({ coin: "BTC", mispriced: { markets: [] }, smartBoard: { makerRule: "under-15", traders: [] }, callers: {}, beta: { available: false, self: true },
    liqmap: { available: false }, flow: {}, liquidations: {}, positioning: {}, persistence: { available: false } });
  assert.deepEqual([r.beta, r.magnets, r.flush, r.reversion, r.momentum, r.breadth], [null, null, null, null, null, null]);
  assert.deepEqual(r.unread, []);
});

test("fundingBreadth: near-flat funding is noise, < 8 markets is no backdrop, ≥ 65% one way leans the fade the other way", () => {
  assert.equal(fundingBreadth([{ fundingAnnualPct: 5 }]), null);
  const m = [...Array(7).fill({ fundingAnnualPct: 9 }), ...Array(3).fill({ fundingAnnualPct: -4 }), { fundingAnnualPct: 0.4 }];
  assert.deepEqual(fundingBreadth(m), { crowdLong: 7, crowdShort: 3, total: 10, lean: "SHORT", sharePct: 70 });
});

test("the panel reads ONE route for its inputs: no per-board fetch left in LiveRead", () => {
  const src = readFileSync(new URL("../pages/lab/LiveRead.tsx", import.meta.url), "utf8");
  assert.match(src, /\/intel\/market\/\$\{coin\}\?with=read/);
  for (const p of Object.values(READ_SOURCES("ETH")).map((u) => u.replace("/ETH", "/"))) assert.ok(!src.includes(p), `${p} is read by the server now`);
  assert.ok(!/\/intel\/mispriced|\/theses\/consensus/.test(src));
  assert.match(src, /readUnreadLine/);
  assert.match(src, /coinRegimeLine/, "the coin's own 48h, never 'regime'");
  assert.doesNotMatch(src, /TREND_WORD|VOL_WORD|is in \$\{/);
});

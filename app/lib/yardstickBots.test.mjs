// The coin flip and the family-agreement bot (yardstickBots.mjs): frozen picks, no late joins, paper only, counted nowhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { coinFlipAt, agreementAt, engineOpenTrades, yardstickSignal, COIN_FLIP_COINS, AGREE_MAX_AGE_MS } from "./yardstickBots.mjs";
import { YARDSTICK_IDS, YARDSTICK_TAG, yardstickConfig, housePaperConfig, housePaperPlan, isHousePaper, HOUSE_PAPER_IDS, HOUSE_PAPER_WIDE_IDS } from "./housePaper.mjs";
import { LEVEL_RECLAIM_MAIN_SYMBOLS } from "./levelReclaim.mjs";
import { OVERLAP_PAIRS } from "./overlapPairs.mjs";
import { FAMILIES, familyOf } from "./engineFamilies.mjs";
import { REGISTERED_READS } from "./readPipeline.mjs";
import { gradedExitRefusal } from "./gradedExit.mjs";
import { deriveSignal } from "../../workers/nexus-agent-brain/logic.mjs";
import { ledgerWallets } from "../../workers/nexus-lab-api/runLedger.mjs";
import { proofPaperWallets } from "../../workers/nexus-lab-api/paperTape.mjs";

const H = 3_600_000, T = Date.UTC(2026, 11, 23), sha = (s) => createHash("sha256").update(s).digest("hex");
const t = (axis, coin, side, minAgo) => ({ axis, family: familyOf(axis), coin, side, openedAt: T - minAgo * 60_000 });
const agree = (...open) => agreementAt(open, OVERLAP_PAIRS, T);

test("ids are hashes nobody holds a key for, unlike any other run's; both are kept and tape-checked", () => {
  const others = new Set([...Object.values(HOUSE_PAPER_IDS), ...Object.values(HOUSE_PAPER_WIDE_IDS)]);
  for (const [name, id] of Object.entries(YARDSTICK_IDS)) {
    assert.equal(id, "0x" + sha(YARDSTICK_TAG + name).slice(0, 40));
    assert.ok(!others.has(id) && isHousePaper(id));
    assert.ok(ledgerWallets().includes(id) && proofPaperWallets().includes(id));
    assert.ok(!REGISTERED_READS.some((r) => r.axis === name) && !FAMILIES.some((f) => f.reads.includes(name)), "not a read, not in a family");
  }
});

test("the config is a house run's in everything but its mode, and paper only", () => {
  for (const name of Object.keys(YARDSTICK_IDS)) {
    const { signalMode, bot, ...rest } = yardstickConfig(name);
    const { signalMode: _m, read: _r, ...house } = housePaperConfig("session_fade");
    assert.deepEqual([signalMode, bot, rest], ["YARDSTICK", name, house]);
    assert.ok(gradedExitRefusal(yardstickConfig(name), false), "a live copy is refused");
    assert.equal(housePaperPlan(name, yardstickConfig(name), { yardstick: true }).action, "keep");
  }
});

test("FROZEN: a year of coin flips hashes to the same thing, and it is fair", () => {
  assert.deepEqual([...COIN_FLIP_COINS].sort(), LEVEL_RECLAIM_MAIN_SYMBOLS.map((s) => s.slice(5, -5)).sort(), "the engines' own coins");
  const year = Array.from({ length: 8760 }, (_, i) => coinFlipAt(T + i * H));
  assert.equal(sha(year.map((p) => `${p.coin}${p.side}`).join()), "67aca10e03ba4d70f3659deb27aea082564cc0953b8fd5b4313d74515fe7951d", "a changed pick is a new bot, never an edit");
  const longs = year.filter((p) => p.side === "LONG").length;
  assert.ok(Math.abs(longs - 4380) < 190, `${longs} longs of 8760`);
  for (const c of COIN_FLIP_COINS) { const n = year.filter((p) => p.coin === c).length; assert.ok(Math.abs(n - 796) < 120, `${c}: ${n}`); }
  const repeat = year.filter((p, i) => i && p.side === year[i - 1].side).length;
  assert.ok(Math.abs(repeat - 4380) < 190, "one hour says nothing about the next");
  assert.deepEqual(coinFlipAt(T + 59 * 60_000), coinFlipAt(T), "one pick an hour");
});

test("agreement: two independent families, just formed, and not outnumbered", () => {
  const ok = agree(t("bb_rsi_momentum", "SOL", "SHORT", 300), t("session_momentum", "SOL", "SHORT", 20));
  assert.deepEqual([ok.coin, ok.side, ok.families, ok.against, ok.t], ["SOL", "SHORT", 2, 0, T - 20 * 60_000]);
  assert.equal(agree(t("bb_rsi_momentum", "SOL", "SHORT", 300), t("session_momentum", "SOL", "SHORT", AGREE_MAX_AGE_MS / 60_000)), null, "an hour old: never joined late");
  assert.equal(agree(t("oi_coil_break", "SOL", "LONG", 5), t("oi_coil_break_v2", "SOL", "LONG", 5)), null, "siblings are one family");
  assert.equal(agree(t("level_reclaim", "SOL", "LONG", 5), t("sfp_oi_trap", "SOL", "LONG", 5)), null, "a recorded pair is one bet");
  assert.equal(agree(t("bb_rsi_momentum", "SOL", "LONG", 5), t("session_momentum", "SOL", "LONG", 5), t("oi_coil_break", "SOL", "SHORT", 5), t("spot_lead_basis", "SOL", "SHORT", 5)), null, "2 against 2 is no agreement");
  const third = agree(t("bb_rsi_momentum", "SOL", "LONG", 300), t("session_momentum", "SOL", "LONG", 200), t("oi_coil_break", "SOL", "LONG", 5));
  assert.equal(third, null, "a third family joining an old agreement doesn't make it new");
});

test("two fresh agreements: more families first; the order bots are listed in never matters", () => {
  const open = [t("bb_rsi_momentum", "ETH", "LONG", 9), t("session_momentum", "ETH", "LONG", 8), t("bb_rsi_momentum", "WLD", "LONG", 7), t("session_fade", "WLD", "LONG", 6), t("spot_lead_basis", "WLD", "LONG", 5)];
  assert.equal(agree(...open).coin, "WLD");
  assert.deepEqual(agree(...open.reverse()), agree(...[...open].reverse()));
});

test("who is counted: each engine's own paper run only", () => {
  const pos = (over = {}) => ({ paper: true, symbol: "PERP_ETH_USDC", direction: "LONG", opened_at: T, ...over });
  const own = REGISTERED_READS.find((r) => r.paperWallet);
  const seen = engineOpenTrades({ [own.paperWallet.toLowerCase()]: pos(), [HOUSE_PAPER_IDS.session_fade]: pos({ opened_at: new Date(T).toISOString() }), [HOUSE_PAPER_IDS.spot_absorb]: pos({ paper: false }),
    [YARDSTICK_IDS.coin_flip]: pos(), [HOUSE_PAPER_WIDE_IDS.session_fade]: pos(), "0xuser": pos() }, REGISTERED_READS);
  assert.deepEqual(seen.map((o) => [o.axis, o.openedAt]).sort(), [[own.axis, T], ["session_fade", T]].sort());
});

test("only the two house ids get a signal, only on paper; the mode can't fall through to another strategy", () => {
  const ask = (address, config) => yardstickSignal({ address, config, open: [], pairs: OVERLAP_PAIRS, now: T });
  const cfg = yardstickConfig("coin_flip");
  assert.equal(ask(YARDSTICK_IDS.coin_flip, cfg).direction, coinFlipAt(T).side);
  assert.equal(ask(YARDSTICK_IDS.coin_flip, cfg).sourceT, T);
  for (const [a, c] of [["0x" + "1".repeat(40), cfg], [YARDSTICK_IDS.family_agreement, cfg], [YARDSTICK_IDS.coin_flip, { ...cfg, mode: "AUTONOMOUS" }]]) assert.equal(ask(a, c).direction, "NONE");
  assert.equal(ask(YARDSTICK_IDS.family_agreement, yardstickConfig("family_agreement")).direction, "NONE", "nothing open, nothing to agree with");
  assert.equal(deriveSignal({ price: 1, priceChange: 0.05, oiChange: 0.05, fundingRate: -0.01, hasPrev: true }, { ...cfg, fundingThreshold: 0.0001 }).direction, "NONE");
});

test("the page that starts them states both rules, ids and what they are left out of", () => {
  const page = readFileSync(new URL("../../docs/research/open-observatory.md", import.meta.url), "utf8");
  for (const id of Object.values(YARDSTICK_IDS)) assert.ok(page.includes(id));
  assert.match(page, /in no total and in no family/);
});

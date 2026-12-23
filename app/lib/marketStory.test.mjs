// The market story, the family radar and the agreement line (marketStory.mjs + engineFamilies.mjs + the screens).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { marketStory, tradeUsd, tally, usdText, sidesPhrase, headlineOf, independentFamilies, consensusOf, STORY_MIN_TRADES } from "./marketStory.mjs";
import { FAMILIES, familyOf } from "./engineFamilies.mjs";
import { REGISTERED_READS } from "./readPipeline.mjs";
import { judgeTrade } from "./paperJudge.mjs";
import { RADAR_ROWS } from "./labReserve.mjs";
import { STORY_TOTAL, STORY_NOTE, RADAR_NOTE } from "./storyWords.mjs";
import { OVERLAP_PAIRS } from "../../workers/nexus-lab-api/axisbt.mjs";

const H = 3_600_000, DAY = 24 * H, NOW = Date.UTC(2026, 11, 22, 12), SYM = "PERP_ETH_USDC";
const fmap = (rate = 0) => new Map(Array.from({ length: 24 * 45 }, (_, i) => [Math.round(NOW / H) - i, rate]));
const row = (side, won, daysAgo, over = {}) => ({ symbol: SYM, direction: side, entry_price: 100, exit_price: (side === "LONG") === won ? (won ? 103 : 102) : (won ? 97 : 98),
  sl_percent: 2, opened_at: new Date(NOW - daysAgo * DAY - 5 * H).toISOString(), closed_at: new Date(NOW - daysAgo * DAY).toISOString(), ...over });
const times = (n, f) => Array.from({ length: n }, f);
const build = (bots, over = {}) => marketStory({ bots: REGISTERED_READS.map((r) => ({ axis: r.axis, rows: [], open: null, ...(bots[r.axis] || {}) })),
  fundingBySymbol: { [SYM]: fmap() }, feeBps: 2.5, pairs: OVERLAP_PAIRS, btc4h: "DOWN", now: NOW, ...over });

test("every registered read sits in exactly one family", () => {
  const placed = FAMILIES.flatMap((f) => f.reads);
  assert.equal(new Set(placed).size, placed.length, "no read in two families");
  assert.deepEqual([...placed].sort(), REGISTERED_READS.map((r) => r.axis).sort(), "place a new read in engineFamilies.mjs");
  assert.equal(FAMILIES.length, RADAR_ROWS, "the skeleton draws as many rows as there are families");
  assert.equal(familyOf("session_fade"), familyOf("session_momentum"), "one moment, both sides: one family (open-observatory.md)");
  assert.equal(familyOf("nope"), null);
});

test("a trade in dollars per $100 risked is the judge's own net, fees and funding in", () => {
  for (const r of [row("LONG", true, 1), row("LONG", false, 1), row("SHORT", true, 2), row("SHORT", false, 2, { exit_price: 101.234 })]) {
    const f = fmap(0.0004), usd = tradeUsd(r, { feeBps: 2.5, fmap: f });
    assert.ok(Math.abs(usd - 100 * judgeTrade(r, { fmap: f, feeBps: 2.5 }).exactNetBps / (r.sl_percent * 100)) < 1e-9);
  }
  assert.ok(tradeUsd(row("LONG", true, 1), { feeBps: 2.5, fmap: fmap(0.001) }) < tradeUsd(row("LONG", true, 1), { feeBps: 2.5, fmap: fmap() }), "a long pays positive funding");
});

test("a trade whose cost or stop can't be read is left out and counted, never free", () => {
  for (const bad of [{ sl_percent: undefined }, { exit_price: null }, { opened_at: null }, { direction: "?" }]) assert.equal(tradeUsd({ ...row("LONG", true, 1), ...bad }, { feeBps: 2.5, fmap: fmap() }), null);
  assert.equal(tradeUsd(row("LONG", true, 1), { feeBps: 2.5, fmap: null }), null);
  const s = build({ level_reclaim: { rows: times(6, () => row("LONG", true, 1)) } }, { fundingBySymbol: {} });
  assert.match(s.gaps, /^6 trades left out/);
  assert.equal(s.windows[0].sides[0].usd, "none closed");
});

test("win rate against break-even never disagrees with the money", () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 400; k++) {
    const t = tally(times(2 + Math.floor(rnd() * 20), () => ({ usd: rnd() * 250 - 110 })));
    if (t.winPct === 0 || t.winPct === 100) continue;
    assert.equal(t.winPct > t.needPct, t.usd > 0, JSON.stringify(t));
  }
  assert.equal(Math.round(tally([{ usd: 150 }]).needPct), 40, "no loss yet: the contract's own payoff");
});

test("windows by close time; 30 days holds the week; a trade past 30 days is gone", () => {
  const s = build({ level_reclaim: { rows: [row("LONG", true, 1), row("LONG", true, 6.9), row("LONG", true, 7.1), row("LONG", true, 29), row("LONG", true, 31)] } });
  assert.deepEqual(s.windows.map((w) => w.sides[0].closed), [2, 4]);
  const f = s.families.find((x) => x.key === "bounce");
  assert.deepEqual([f.d7.closedText, f.d30.closedText, f.d7.rate], ["2 closed", "4 closed", "too few"]);
});

test("the headline: who made money this week, and whether the month agrees", () => {
  const side = (usd, n = 9) => ({ n, usd });
  const say = (a, b, c, d) => { const h = headlineOf({ long: side(a), short: side(b) }, { long: side(c), short: side(d) }); return `${h.title} ${h.sub}`; };
  assert.equal(say(438, -1754, -4352, 4400), "This week longs made money, shorts lost. A flip: over 30 days shorts made money, longs lost.");
  assert.equal(say(-205, -1175, -4407, 4502), "This week both sides lost money. Over 30 days shorts made money, longs lost.");
  assert.equal(say(5, 5, 9, 9), "This week both sides made money. Same over 30 days.");
  assert.equal(sidesPhrase(side(5, STORY_MIN_TRADES - 1), side(9)), null);
  assert.equal(headlineOf({ long: side(1, 0), short: side(1, 0) }, { long: side(1), short: side(1) }).title, "Too few trades closed this week to say.");
  assert.equal(sidesPhrase(side(0), side(-3)), "longs came out flat, shorts lost");
  assert.deepEqual([usdText(1234567.4), usdText(-56.2), usdText(-0.3)], ["+$1,234,567", "−$56", "$0"]);
});

test("agreement counts families, never siblings or recorded pairs", () => {
  const at = (axis, coin = "BTC", side = "LONG") => ({ axis, family: familyOf(axis), coin, side });
  const C = (...open) => consensusOf(open, OVERLAP_PAIRS);
  assert.deepEqual(C(at("oi_coil_break"), at("oi_coil_break_v2")), [], "coil v1 + v2 are one idea");
  assert.deepEqual(C(at("level_reclaim"), at("sfp_oi_trap")), [], "two families, but a recorded pair: one bet");
  assert.deepEqual(C(at("level_reclaim"), at("bb_rsi_momentum", "BTC", "SHORT")), [], "opposite sides don't agree");
  const [c] = C(at("oi_coil_break"), at("oi_coil_break_v2"), at("btc_lead_lag"), at("level_reclaim"), at("spot_lead_basis", "BTC", "SHORT"));
  assert.deepEqual([c.head, c.count, c.against, c.bots.length], ["BTC long", "3 families", 1, 4]);
  assert.equal(c.detail, "Breakout + Momentum + Bounce · 1 family on the other side");
  assert.equal(independentFamilies([at("level_reclaim"), at("level_reclaim_tight"), at("sfp_oi_trap")], OVERLAP_PAIRS).length, 2, "a family is counted when any of its bots is unpaired with the rest");
  const s = build({ level_reclaim: { open: { coin: SYM, side: "SHORT" } }, bb_rsi_momentum: { open: { coin: SYM, side: "SHORT" } } });
  assert.deepEqual(s.consensus.items.map((c) => [c.head, c.count]), [["ETH short", "2 families"]]);
  assert.equal(s.families.find((f) => f.key === "bounce").bots, "8 strategies · 1 open");
  assert.match(build({}).consensus.none, /No two families/);
});

test("an unread bot is said, never read as no trades; BTC unread says so", () => {
  const s = build({ sfp_oi_trap: { unread: true, rows: undefined } }, { btc4h: null });
  assert.deepEqual(s.unread, ["sfp_oi_trap"]);
  assert.match(s.gaps, /^1 of 32 strategies unread, not counted\.$/);
  assert.equal(s.families.find((f) => f.key === "washout").bots, "2 strategies · 0 open · 1 unread");
  assert.equal(s.regime, "BTC 4h unread");
});

test("no claim words, no advice, anywhere the story prints", () => {
  const s = JSON.stringify([build({ level_reclaim: { rows: times(9, () => row("LONG", true, 1)) } }), FAMILIES.map((f) => [f.name, f.what])]);
  const ui = ["../components/MarketStory.tsx", "../pages/proof/FamilyRadar.tsx", "../components/OpenBoard.tsx", "../components/OpenBoardDetail.tsx", "../components/Agreements.tsx", "../pages/lab/FamilyStrip.tsx", "../pages/proof/First30.tsx"].map((p) => readFileSync(new URL(p, import.meta.url), "utf8")).join("\n");
  for (const t of [s, ui]) assert.doesNotMatch(t, /\bproven\b|\bedge\b(?!")|validated|guarantee|\bbuy\b|\bsell\b|should/i);
  assert.doesNotMatch(ui, /Math\.|toFixed|toLocaleString|marketStory\.mjs"|engineFamilies\.mjs"/, "the screens format nothing and don't ship the rules");
});

test("fixed heights: the skeleton is as tall as what replaces it", () => {
  const radar = readFileSync(new URL("../pages/proof/FamilyRadar.tsx", import.meta.url), "utf8");
  assert.match(radar, /height: h, boxSizing: "border-box"/);
  assert.match(radar, /height: h \* RADAR_ROWS/);
  assert.match(radar, /<Agreements /);
  assert.match(readFileSync(new URL("../pages/proof/FeaturedLead.tsx", import.meta.url), "utf8"), /minHeight: isMobile \? PROOF_STORY_MIN_H\.mobile : PROOF_STORY_MIN_H\.desktop/);
});

test("the dollar figures are named as what they are: a total across all strategies, $100 risked per trade", () => {
  assert.equal(STORY_TOTAL, "Total across all strategies, $100 risked per trade");
  assert.ok(STORY_NOTE.startsWith(STORY_TOTAL));
  assert.match(RADAR_NOTE, /^Each family’s total, \$100 risked per trade/);
  // two trades add up; they are never averaged
  const a = tally([{ usd: 150 }, { usd: -100 }]), b = tally([{ usd: 150 }, { usd: -100 }, { usd: 150 }, { usd: -100 }]);
  assert.deepEqual([a.usd, b.usd], [50, 100]);
  const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  const screens = ["../components/MarketStory.tsx", "../pages/lab/LabStatusBar.tsx", "../pages/proof/FeaturedLead.tsx", "../pages/proof/FamilyRadar.tsx", "./labBootSnapshot.mjs"];
  for (const p of screens) { assert.match(src(p), /\bSTORY_TOTAL\b|\bSTORY_NOTE\b|\bRADAR_NOTE\b/, p); assert.doesNotMatch(src(p), /[Pp]er \$100/, `${p}: "per $100" reads as an average`); }
  assert.match(src("../pages/proof/FeaturedLead.tsx"), /minHeight: isMobile \? PROOF_HEAD_MIN_H_MOBILE : undefined/);
});

// The brand rule, enforced on every share card (docs/brand.md):
//   black surfaces · bone type · a bone accent mark · green/red ONLY on money and a trade's side.
// Each card is rendered with fixtures that exercise its branches; any colour outside
// app/lib/brand.mjs fails, a card without the bone top rule fails, and green/red on a
// card that shows no money figure and names no side fails. Three cards drifted back to the retired neon
// palette because nothing checked them — this is the check.
// Run: node --test workers/nexus-lab-api/ogCards.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BRAND, moneyColor } from "../../app/lib/brand.mjs";
import { buildBoardOgSvg, buildReadOgSvg, buildIdentitySvg, buildThesisOgSvg, buildArenaAgentSvg, quoteLines, cardPrice, monoSize } from "./ogCards.mjs";
import { MARK_PNG, MARK_W, MARK_H } from "./ogMark.mjs";
import { buildXrayCardSvg } from "./routes-xrayshare.mjs";

const ALLOWED = new Set(Object.values(BRAND).map((c) => c.toLowerCase()));
const colours = (svg) => [...svg.matchAll(/#[0-9a-fA-F]{6}\b/g)].map((m) => m[0].toLowerCase());
const W = "0x9a3012988d60d61b34660be06a321f7bf7bccb28";

const LONG_NOTES = "Funding is stretched on LINK while the basis sits at its 30-day median, the 4h trend still points up and the last two reclaims held. Taking it with a tight stop under the shelf, size small.";
const arenaPaper = (over) => ({ trades: 7, wins: 4, winRate: 57, profitFactor: 1.4, netPnl: 12.5, daysActive: 3, resets: 0, qualify: { eligible: false, criteria: [{ key: "trades", met: false, value: 7, target: 10 }] }, ...over });
const board = (klass, dir, agree, lens) => ({ coin: "BTC", play: { klass, dir, label: klass === "FADE" ? `FADE ${dir}` : "WATCH", strong: klass === "FADE" }, agree, lens });
const CARDS = {
  "board · rows": buildBoardOgSvg([
    board("FADE", "LONG", 3, { smart: "LONG", catalyst: "LONG", forecast: "LONG" }),
    board("FADE", "SHORT", 1, { smart: "SHORT", catalyst: null, forecast: "LONG" }),
    board("WATCH", null, 0, { smart: null, catalyst: null, forecast: null }),
  ], "2026-09-28 18:41 UTC"),
  "board · empty": buildBoardOgSvg([], ""),
  "read · FADE with smart money": buildReadOgSvg({ coin: "BTC", markPrice: "83,803", verdict: "FADE", direction: "SHORT", fundingAnnualPct: 31.2, hist: { pct: 97, n: 400 }, smartMoney: { side: "SHORT", count: 3 } }),
  "read · WATCH against": buildReadOgSvg({ coin: "ETH", markPrice: "2,410", verdict: "WATCH", direction: "LONG", fundingAnnualPct: -8.1, hist: null, smartMoney: { side: "SHORT", count: 1 } }),
  "identity · cold start": buildIdentitySvg({ profile: { tier: "UNKNOWN", archetype: null, meritRank: null, gradedCalls: 0, reads: [], headline: [] }, record: { calls: 0 }, wallet: W, displayName: "mfer" }),
  "identity · cold start with a record": buildIdentitySvg({ profile: { tier: "UNKNOWN", archetype: null, meritRank: null, gradedCalls: 3, reads: [], headline: [] }, record: { calls: 3, hitRate: 33.3, avgR: -0.2 }, wallet: W, displayName: "mfer" }),
  "identity · established": buildIdentitySvg({ profile: { tier: "ESTABLISHED", archetype: { label: "Trend follower" }, meritRank: { glyph: "◆", title: "Sharp" }, gradedCalls: 33, reads: [{ kind: "REGIME", text: "your edge is real in trends" }], headline: [
    { key: "expectancy", label: "Expectancy", value: "+0.4R", tone: "pos", sub: "per call" },
    { key: "profitFactor", label: "Profit factor", value: "0.8", tone: "neg", sub: "" },
    { key: "plan", label: "Plan quality", value: "71", tone: null, sub: "" },
  ] }, record: { calls: 33, hitRate: 52, avgR: 0.4 }, wallet: W, displayName: "mfer" }),
  "thesis · active long": buildThesisOgSvg({ displayName: "Nexus Signals", wallet: W, ticker: "LINK", direction: "LONG", entryPrice: 15.42, stopLoss: 14.96, takeProfit1: 16.04, riskReward: 1.33, status: "ACTIVE", notes: "funding stretched" }),
  "thesis · won": buildThesisOgSvg({ displayName: "x", wallet: W, ticker: "BTC", direction: "SHORT", entryPrice: 100, stopLoss: 102, takeProfit1: 96, riskReward: 2, status: "HIT_TP", gradedR: 2 }),
  "thesis · lost, invalidated chart layout": buildThesisOgSvg({ displayName: "x", wallet: W, ticker: "BTC", direction: "LONG", entryPrice: 100, stopLoss: 98, takeProfit1: 104, riskReward: 2, status: "STOPPED_OUT", gradedR: -1, chartDataUri: "data:image/png;base64,AA==" }),
  "thesis · long notes": buildThesisOgSvg({ displayName: "x", wallet: W, ticker: "LINK", direction: "LONG", entryPrice: 15.42, stopLoss: 14.96, takeProfit1: 16.04, riskReward: 1.33, status: "ACTIVE", notes: LONG_NOTES }),
  "thesis · invalidated": buildThesisOgSvg({ displayName: "x", wallet: W, ticker: "BTC", direction: "LONG", entryPrice: 100, stopLoss: 98, takeProfit1: 104, riskReward: 2, status: "INVALIDATED" }),
  "arena · up": buildArenaAgentSvg({ name: "Ada", builder: "kai", wallet: W, paper: arenaPaper({}) }),
  "arena · down, operator slot": buildArenaAgentSvg({ name: "Ada", wallet: W, paper: arenaPaper({ netPnl: -12.5, resets: 2 }), operator: { walletCount: 2, paper: { trades: 22, netPnl: 40 } } }),
  "xray · settled": buildXrayCardSvg({ status: "GRADED", kind: "HL", who: "0x9a30…cb28", headline: "+$1,204 IN 30D", headlineTone: "pos", context: "Hyperliquid", stats: [
    { label: "TRADES", value: "41", tone: null }, { label: "WIN RATE", value: "58%", tone: null }, { label: "PROFIT FACTOR", value: "1.4", tone: null }, { label: "AVG PER TRADE", value: "+$29.37", tone: "pos" },
  ], partialNote: "tape partial before Aug 2", stamp: "Sep 28 · 18:41 UTC" }),
  "xray · accruing": buildXrayCardSvg({ status: "ACCRUING", kind: "WATCHED", who: "0x9a30…cb28", headline: "WATCHED · ACCRUING", headlineTone: null, context: "Orderly", stats: [
    { label: "NET REALIZED", value: "+$0.00", tone: null }, { label: "WATCHED DAYS", value: "0/20", tone: null }, { label: "GREEN DAYS", value: "—", tone: null }, { label: "MAX DRAWDOWN", value: "$0.00", tone: null },
  ], partialNote: null, stamp: "Sep 28 · 18:41 UTC" }),
};

for (const [name, svg] of Object.entries(CARDS)) {
  test(`${name}: only brand colours`, () => {
    const off = [...new Set(colours(svg))].filter((c) => !ALLOWED.has(c));
    assert.deepEqual(off, [], `off-brand colours: ${off.join(", ")}`);
  });
  test(`${name}: carries the bone accent mark (the 3px top rule)`, () => {
    // Bone is also the type colour, so "the card contains bone" proves nothing: check the rule itself.
    const rule = svg.match(/<rect\b[^>]*\bheight="3"[^>]*\bfill="(#[0-9a-fA-F]{6})"/);
    assert.ok(rule, "no 3px top rule");
    assert.equal(rule[1].toLowerCase(), BRAND.brand.toLowerCase(), "top rule is not the brand mark");
  });
}

// Cards that show no money figure must not paint green or red anywhere.
const moneyFree = ["board · empty", "identity · cold start", "xray · accruing"];
for (const name of moneyFree) {
  test(`${name}: no green/red (it shows no money)`, () => {
    const c = colours(CARDS[name]);
    assert.ok(!c.includes(BRAND.win) && !c.includes(BRAND.loss), "green/red used on a non-money element");
  });
}

test("green/red land on the money when there is money", () => {
  assert.ok(colours(CARDS["thesis · won"]).includes(BRAND.win));
  assert.ok(colours(CARDS["thesis · lost, invalidated chart layout"]).includes(BRAND.loss));
  assert.ok(colours(CARDS["xray · settled"]).includes(BRAND.win));
  // The identity card's average R is money: red when below zero; the call count is not.
  const id = CARDS["identity · cold start with a record"];
  assert.match(id, new RegExp(`fill="${BRAND.loss}"[^>]*>−0\\.20R<`));
  assert.doesNotMatch(id, new RegExp(`fill="(${BRAND.win}|${BRAND.loss})"[^>]*>3<`));
});

// Every green / red text on a card, as [text, "long" | "short"] (borst 2026-12-28: a side wears its colour, brand rule 5).
const painted = (svg) => [...svg.matchAll(new RegExp(`fill="(${BRAND.win}|${BRAND.loss})"[^>]*>([^<]*)<`, "g"))].map((m) => [m[2].trim(), m[1] === BRAND.win ? "green" : "red"]);

test("a side wears its colour on every card that names one, and a level never does", () => {
  assert.deepEqual(painted(CARDS["thesis · active long"]), [["Long", "green"], ["↑ LONG", "green"]]);
  assert.deepEqual(painted(CARDS["board · rows"]), [["LONG", "green"], ["L", "green"], ["L", "green"], ["L", "green"], ["SHORT", "red"], ["S", "red"], ["L", "green"]]);
  // the colour is the side named: the crowd's long is green beside a red FADE SHORT. Who PAYS the funding stays in ink (borst 2026-12-29)
  assert.deepEqual(painted(CARDS["read · FADE with smart money"]), [["SHORT", "red"], ["over-long", "green"], ["long", "green"], ["SHORT", "red"], ["SHORT", "red"]]);
  assert.deepEqual(painted(CARDS["read · WATCH against"]), [["over-short", "red"], ["SHORT", "red"]]);
});

test("moneyColor: green above zero, red below, bone at zero / unknown", () => {
  assert.equal(moneyColor(5), BRAND.win);
  assert.equal(moneyColor(-0.01), BRAND.loss);
  assert.equal(moneyColor(0), BRAND.bright);
  assert.equal(moneyColor("n/a"), BRAND.bright);
});

// brand.mjs is the worker's copy of the brand; theme.ts is the app's. Pin them together.
test("brand.mjs matches app/config/theme.ts value for value", () => {
  const theme = readFileSync(new URL("../../app/config/theme.ts", import.meta.url), "utf8");
  const tok = (re) => { const m = theme.match(re); assert.ok(m, `theme.ts token missing: ${re}`); return m[1].toLowerCase(); };
  const pairs = {
    canvas: /canvas:\s*"(#[0-9a-f]{6})"/i, surface: /\bsurface:\s*"(#[0-9a-f]{6})"/i, panel: /surfaceAlt:\s*"(#[0-9a-f]{6})"/i,
    border: /\bborder:\s*"(#[0-9a-f]{6})"/i, borderStrong: /borderStrong:\s*"(#[0-9a-f]{6})"/i,
    bright: /bright:\s*"(#[0-9a-f]{6})"/i, bone: /\baccent:\s*"(#[0-9a-f]{6})"/i, fog: /\bfog:\s*"(#[0-9a-f]{6})"/i,
    muted: /\bmuted:\s*"(#[0-9a-f]{6})"/i, faint: /\bfaint:\s*"(#[0-9a-f]{6})"/i, brand: /\bbrand:\s*"(#[0-9a-f]{6})"/i,
    win: /\bpos:\s*"(#[0-9a-f]{6})"/i, loss: /\bneg:\s*"(#[0-9a-f]{6})"/i,
  };
  for (const [k, re] of Object.entries(pairs)) assert.equal(BRAND[k].toLowerCase(), tok(re), `BRAND.${k}`);
  // The accent mark is not the warning colour (2026-09-29: amber reads as caution, so the brand
  // left it to C.warn). A mark that looks like a warning would put a caution sign on every card.
  assert.notEqual(BRAND.brand.toLowerCase(), tok(/\bwarn:\s*"(#[0-9a-f]{6})"/i), "brand mark must not be C.warn");
});

// A rank chip is drawn only for a rank the grader gave (borst: no badge is better than a made-up one).
test("identity: no rank, no chip; the record is in parts; third person", () => {
  const cold = CARDS["identity · cold start with a record"];
  assert.ok(!/BUILDING/.test(cold.replace("BUILDING A PUBLIC RECORD", "")), "placeholder chip text");
  assert.ok(!/stroke="#ededf0" stroke-width="1.5"/i.test(cold), "a chip frame was drawn without a rank");
  assert.match(cold, /3 closed calls · 33% hit · −0.20R avg/);
  assert.match(cold, /closed calls to the caller board/);
  const est = CARDS["identity · established"];
  assert.match(est, /SHARP/);
  assert.match(est, /Their edge is real in trends/);
  assert.ok(!/[Yy]our edge/.test(est));
});

// ── The hero look (thesis + Arena, borst 2026-11-23) ─────────────────────────────
const HERO = ["thesis · active long", "thesis · won", "thesis · lost, invalidated chart layout", "thesis · long notes", "thesis · invalidated", "arena · up", "arena · down, operator slot"];
const MONO_CARDS = ["board · rows", "board · empty", "read · FADE with smart money", "read · WATCH against", "identity · cold start", "identity · established", "xray · settled", "xray · accruing"];

for (const name of HERO) {
  test(`${name}: hero look (mark + wordmark, mono headline, streak, light from brand colours only)`, () => {
    const svg = CARDS[name];
    assert.ok(svg.includes(`href="${MARK_PNG}"`), "no Nexus mark");
    assert.match(svg, />NEXUS TRADING LABS</);
    assert.ok(!svg.includes("class=\"serif\""), "serif class still present");
    assert.ok(!svg.includes("Libre Baskerville"), "serif font still referenced");
    for (const id of ["atmos", "sheen", "core", "edge"]) assert.match(svg, new RegExp(`fill="url\\(#${id}\\)"`), `streak layer ${id} missing`);
    // The light is bone at an opacity: never green/red, never a colour of its own.
    const stops = [...svg.matchAll(/<stop [^>]*stop-color="(#[0-9a-f]{6})"/gi)].map((m) => m[1].toLowerCase());
    assert.ok(stops.length >= 10);
    for (const c of stops) assert.ok(c === BRAND.bone || c === BRAND.bright, `stop ${c}`);
    assert.match(svg, /<svg width="1200" height="630"/);
  });
}

test("every share card stays mono (borst: not this pass)", () => {
  for (const name of [...HERO, ...MONO_CARDS]) {
    assert.ok(!CARDS[name].includes("class=\"serif\""), `${name} went serif`);
    assert.ok(!CARDS[name].includes("Libre Baskerville"), `${name} references serif`);
  }
  for (const name of MONO_CARDS) {
    // Every card carries the real Nexus mark through the one heroBrandRow() (2026-12-16; it used to say
    // "the other mono cards stay mark-less", from the 2026-11 frame pass).
    assert.ok(CARDS[name].includes(`href="${MARK_PNG}"`), `${name} has no Nexus mark`);
    assert.match(CARDS[name], />NEXUS TRADING LABS</, `${name} has no wordmark`);
  }
});

test("the mark is the logo's PNG at 60×72", () => {
  const png = Buffer.from(MARK_PNG.split(",")[1], "base64");
  assert.equal(png.subarray(1, 4).toString("ascii"), "PNG");
  assert.equal(png.readUInt32BE(16), MARK_W);
  assert.equal(png.readUInt32BE(20), MARK_H);
});

test("arena: net P&L green when up, red when down; nothing else is green/red", () => {
  const up = CARDS["arena · up"], down = CARDS["arena · down, operator slot"];
  assert.match(up, new RegExp(`fill="${BRAND.win}"[^>]*>\\+\\$12\\.50<`));
  assert.match(down, new RegExp(`fill="${BRAND.loss}"[^>]*>-\\$12\\.50<`));
  // The net appears once, in the headline stat across from the name (Stephen, Dec 8: the
  // detail row never repeats the headline number). Nothing else is coloured.
  for (const [svg, net] of [[up, "+$12.50"], [down, "-$12.50"]]) {
    const greenRed = [...svg.matchAll(new RegExp(`fill="(${BRAND.win}|${BRAND.loss})"[^>]*>([^<]*)<`, "g"))].map((m) => m[2]);
    assert.deepEqual(greenRed, [net]);
  }
  // Framed like the other cards (Stephen, Dec 8).
  assert.match(up, /<rect x="16" y="16" width="1168" height="598"[^>]*rx="10"/);
  // The qualify line keeps its meaning and its bone; the operator slot is named.
  assert.match(up, new RegExp(`fill="${BRAND.bone}"[^>]*>7 OF 10 TRADES TO QUALIFY<`));
  assert.match(down, /1 OF 2 WALLETS · OPERATOR SLOT: 22 TRADES · NET \+\$40\.00/);
  assert.match(down, /2 RESETS ON RECORD/);
  assert.match(up, />built by kai · 0x9a30…cb28</);
  assert.match(up, /<text[^>]*>Ada</);
});

test("thesis: green/red on the side and the graded outcome, nothing else", () => {
  assert.deepEqual(painted(CARDS["thesis · won"]), [["Short", "red"], ["+2R", "green"], ["↓ SHORT", "red"], ["✓ WIN", "green"]]);
  assert.deepEqual(painted(CARDS["thesis · lost, invalidated chart layout"]), [["Long", "green"], ["-1R", "red"], ["↑ LONG", "green"], ["× LOSS", "red"]]);
  assert.match(CARDS["thesis · won"], new RegExp(`<text[^>]*fill="${BRAND.bright}"[^>]*><tspan fill="${BRAND.loss}">Short </tspan>BTC<`), "the ticker stays bone");
});

test("thesis notes: two lines at most, broken between words, ending in “…” when cut", () => {
  const lines = quoteLines(LONG_NOTES, 54, 2);
  assert.equal(lines.length, 2);
  assert.ok(lines.every((l) => l.length <= 54), lines.join(" / "));
  assert.ok(lines[0].startsWith("“"));
  assert.ok(lines[1].endsWith("…”"));
  // Every word on the card is a whole word of the notes (no mid-word cut).
  const words = new Set(LONG_NOTES.split(/\s+/));
  for (const w of lines.join(" ").replace(/[“”…]/g, "").split(" ")) assert.ok(words.has(w) || words.has(`${w},`) || words.has(`${w}.`), `cut word: ${w}`);
  assert.deepEqual(quoteLines("short", 54), ["“short”"]);
  assert.deepEqual(quoteLines("  ", 54), []);
  assert.deepEqual(quoteLines(null, 54), []);
  // Fits exactly: no ellipsis.
  assert.deepEqual(quoteLines("one two three", 20), ["“one two three”"]);
  // Dangling punctuation is dropped before the ellipsis.
  assert.equal(quoteLines("alpha beta, gamma delta epsilon", 14, 1)[0], "“alpha beta…”");
  // A word longer than a line is cut, not lost.
  assert.ok(quoteLines("x".repeat(80), 20, 2).join("").length <= 40);
  const card = CARDS["thesis · long notes"];
  const quoteRows = [...card.matchAll(/<text[^>]*font-size="20">([^<]*)</g)];
  assert.equal(quoteRows.length, 2);
  assert.ok(quoteRows[1][1].endsWith("…”"));
});

test("card prices: two decimals from $1, four significant figures under it", () => {
  assert.equal(cardPrice(15.42), "$15.42");
  assert.equal(cardPrice(100), "$100.00");
  assert.equal(cardPrice(0.021), "$0.021");
  assert.equal(cardPrice(0.00001234567), "$0.00001235");
  assert.equal(cardPrice("0.5"), "$0.5");
  assert.equal(cardPrice(0), "$0.00");
  assert.equal(cardPrice("n/a"), "$—");
});

test("mono headline sizes shrink with the name and stay inside the card", () => {
  assert.equal(monoSize("Ada", 1072, 84), 84);
  const long = monoSize("Momentum Reversion Hunter v2", 1072, 84);
  assert.ok(long < 84 && long >= 28);
  assert.ok(monoSize("x".repeat(400), 1072, 84) === 28);
});

test("thesis kicker: the address once when there's no display name", () => {
  const base = { wallet: W, ticker: "NEAR", direction: "SHORT", entryPrice: 3.04, stopLoss: 3.14, takeProfit1: 2.88, riskReward: 1.5, status: "ACTIVE" };
  for (const displayName of [undefined, "", "0x9a30…cb28", "0x9a30...cb28"]) {
    const svg = buildThesisOgSvg({ ...base, displayName });
    assert.match(svg, />PUBLIC CALL · 0x9a30\.\.\.cb28</, String(displayName));
  }
  assert.match(buildThesisOgSvg({ ...base, displayName: "Banksy" }), />PUBLIC CALL · Banksy · 0x9a30\.\.\.cb28</);
});

test("thesis levels: a $100k+ price shrinks to keep a gap between columns", () => {
  const sizes = (svg) => [...svg.matchAll(/fill="#f4f4f5" font-size="(\d+)">\$/g)].map((m) => Number(m[1]));
  const small = buildThesisOgSvg({ displayName: "x", wallet: W, ticker: "BTC", direction: "SHORT", entryPrice: 63400, stopLoss: 64200, takeProfit1: 62150, riskReward: 1.56, status: "ACTIVE" });
  assert.deepEqual(sizes(small), [44, 44, 44]);
  const big = buildThesisOgSvg({ displayName: "x", wallet: W, ticker: "BTC", direction: "SHORT", entryPrice: 104250, stopLoss: 105900, takeProfit1: 101800, riskReward: 1.56, status: "ACTIVE" });
  for (const s of sizes(big)) assert.ok(s < 44 && "$105900.00".length * 0.6 * s <= 242, String(s));
});

// ── Share-card hierarchy (Stephen, Dec 8, 2026): header title + one headline stat,
// subhead in plain English, status pill at the bottom. No raw code names anywhere. ──

test("board: lens headers in plain words; headline stat counts the fades", () => {
  const svg = CARDS["board · rows"];
  for (const h of ["SENTIMENT", "CATALYST", "FLOW"]) assert.ok(svg.includes(`>${h}<`), `missing lens header ${h}`);
  assert.ok(!/>Sm</.test(svg) && !/>Ct</.test(svg) && !/>Fc</.test(svg), "cryptic lens abbreviations still on the card");
  assert.match(svg, />2 FADES</, "headline stat is the fade count");
  assert.match(CARDS["board · empty"], />0 FADES</);
  // Framed like the other five, with the Nexus mark top-left (grok2 settles the frame question).
  assert.match(svg, /<rect x="16" y="16" width="1168" height="598"[^>]*rx="10"/);
  assert.match(svg, /<image x="64" y="52"[^>]*href="data:image\/png;base64/);
});

test("read: the reversion record in plain words, with its sample count", () => {
  const svg = CARDS["read · FADE with smart money"];
  assert.match(svg, />HISTORIC WIN RATE: 97% · n=400</);
  assert.ok(!/HIST /.test(svg), "HIST says nothing to a stranger");
  assert.match(svg, />SMART MONEY</);
  assert.match(svg, new RegExp(`>3 SHARP TRADERS <tspan fill="${BRAND.loss}">SHORT</tspan></`));
  // Framed like the other five (grok3).
  assert.match(svg, /<rect x="16" y="16" width="1168" height="598"[^>]*rx="10"/);
});

test("identity: plan quality carries its /100 scale", () => {
  assert.match(CARDS["identity · established"], />71 \/ 100</);
  // No display name in the footer (grok2): the card is the archetype, not a name tag.
  assert.ok(!/mfer/.test(CARDS["identity · established"]), "display name still in the footer");
  assert.match(CARDS["identity · established"], />verify → trade\.nexustradinglabs\.com</);
  // Plain columns with dividers, no boxes (grok3).
  assert.ok(!/<rect x="48" y="404" width="360" height="144"/.test(CARDS["identity · established"]), "boxed stat panels still on the card");
  assert.match(CARDS["identity · established"], /<line x1="414" y1="436" x2="414" y2="540"/);
});

test("thesis: headline stat across from the title; notes as the subhead; status pill at the bottom", () => {
  const open = CARDS["thesis · active long"];
  assert.match(open, new RegExp(`<text[^>]*text-anchor="end"[^>]*>1:1\\.33<`), "open call headlines its R:R");
  assert.match(open, />ACTIVE</, "open call pills ACTIVE at the bottom");
  assert.ok(!/y="300"[^>]*>ACTIVE</.test(open), "status no longer floats under the headline");
  const won = CARDS["thesis · won"];
  assert.match(won, new RegExp(`<text[^>]*text-anchor="end"[^>]*>\\+2R<`), "settled call headlines its settled R");
  assert.match(won, />SETTLED · WON</);
  // The outcome row says WIN/LOSS without repeating the R (Stephen, Dec 8); the R:R never
  // repeats in the levels row either — both live only in the headline.
  assert.match(won, />✓ WIN</);
  assert.ok(!/>✓ WIN \+2R</.test(won), "settled R still repeated in the outcome row");
  assert.ok(!/>R:R</.test(open), "R:R still repeated in the levels row");
  // Framed like the other cards (Stephen, Dec 8).
  assert.match(open, /<rect x="16" y="16" width="1168" height="598"[^>]*rx="10"/);
  const lost = CARDS["thesis · lost, invalidated chart layout"];
  assert.match(lost, />SETTLED · LOST</);
  assert.match(CARDS["thesis · invalidated"], />INVALIDATED</);
  // The subhead is the notes quote, up under the headline while the call is open.
  const notes = CARDS["thesis · long notes"];
  const quoteRows = [...notes.matchAll(/<text[^>]*font-size="20">([^<]*)</g)];
  assert.equal(quoteRows.length, 2);
  assert.ok(quoteRows.every(([, t]) => t.length > 0));
});

test("xray: the headline net never repeats in the stat row", () => {
  const svg = CARDS["xray · settled"];
  assert.match(svg, />\+\$1,204 IN 30D</, "headline is the net");
  const statValues = [...svg.matchAll(/<text[^>]*font-size="40"[^>]*>([^<]*)</g)].map((m) => m[1]);
  assert.deepEqual(statValues, ["41", "58%", "1.4", "+$29.37"]);
  assert.ok(!statValues.includes("+$1,204"), "net figure appears twice");
});

test("no snake_case id or variable name on any share card", () => {
  for (const [name, svg] of Object.entries(CARDS)) {
    assert.ok(!/[a-z]{2,}_[a-z]{2,}/.test(svg), `${name} prints a snake_case id`);
  }
  // (The read card keeps "n=400" as Grok3 drew it: the sample count, now under a
  // spelled-out "HISTORIC WIN RATE" label — not a bare variable.)
});

// The Lab's pipeline bar + the Wire's paper peeks (app/lib/wirePipeline.mjs): the same counts /proof prints, the same
// verdict reading as the badge, one trade's R per peek, never a sum.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { slimJudgment, judgmentAxes, PEEKS_LINE, BAR_LINE } from "./wirePipeline.mjs";
import { pipelineStatus } from "./wireStatus.mjs";
import { boardGroups } from "./signalCard.mjs";
import { statusCounts } from "./proofLayout.mjs";
import { statusLine } from "./wireStatus.mjs";
import { HOUSE_PAPER_IDS } from "./housePaper.mjs";

const root = (p) => new URL(`../../${p}`, import.meta.url);
const houseAxis = Object.keys(HOUSE_PAPER_IDS)[0];
const reads = [
  { axis: "own", stage: "PAPER", paperWallet: "0x1", numbers: { events: 152 } },
  { axis: houseAxis, stage: "TRADEABLE", paperWallet: null, numbers: { events: 60 } },
  { axis: "no_run", stage: "TRADEABLE", paperWallet: null, numbers: { events: 60 } },
  { axis: "lead", stage: "LEAD", numbers: { events: 80 } },
  { axis: "testing", stage: "REGISTERED", numbers: { events: 9 } },
];
const sc = { axes: reads.map((r) => ({ name: r.axis, label: `${r.axis} label (aside)` })), pipeline: { reads } };

test("the Lab's line is /proof's line: statusCounts(boardGroups(...)) through the same judgments and locks", () => {
  const judgments = { own: slimJudgment({ recorded: true, verdict: "PASS", randomCheck: { verdict: "BEAT", pctBeaten: 92, usable: 300 }, target: 30 }) };
  for (const [j, locks] of [[{}, {}], [judgments, {}], [judgments, { own: { lostStage: "PAPER" } }]]) {
    const proof = statusLine(statusCounts(boardGroups(sc.axes, reads, [], { judgments: j, locks }), j));
    assert.equal(pipelineStatus(sc, { judgments: j, locks }).line, proof);
  }
  assert.equal(pipelineStatus(sc, { judgments }).line, "1 cleared · 3 leads · 1 still testing");
  assert.equal(pipelineStatus(sc, { judgments, locks: { own: { lostStage: "PAPER" } } }).line, "0 cleared · 4 leads · 1 still testing", "a lock holds the badge back");
  // A recorded FAIL is counted apart on the Lab's line too, and the line still sums to the board.
  const failed = { own: slimJudgment({ recorded: true, verdict: "FAIL", target: 30 }) };
  assert.equal(pipelineStatus(sc, { judgments: failed }).line, "0 cleared · 3 leads · 1 still testing · 1 judged FAIL");
  assert.equal(pipelineStatus(sc, { judgments: failed }).counts.failed, 1);
  assert.equal(pipelineStatus({}), null);
});

test("one verdict rule: the badge's reads and the slim shape are shared with usePaperJudgments", () => {
  assert.deepEqual(judgmentAxes(reads), ["own", houseAxis], "Tradeable / Paper with a wallet or a house run");
  assert.deepEqual(judgmentAxes(reads, { anyStage: true }), ["own", houseAxis]);
  assert.deepEqual(slimJudgment({ recorded: true, verdict: "FAIL", target: 30 }), { recorded: true, verdict: "FAIL", random: undefined, randomPct: null, randomUsable: null, target: 30, judgedAt: null, meanNetBps: null });
  assert.equal(slimJudgment(null), null);
  const hook = readFileSync(root("app/hooks/usePaperJudgments.ts"), "utf8");
  assert.match(hook, /slimJudgment\(j\)/, "the hook slims through the one copy");
  assert.match(hook, /\/signals\/paper-verdicts/, "and reads every recorded verdict in one request, any stage (FAIL-day drill)");
});

// borst 2026-12-10: the Wire's paper peeks are gone (open runs live on the Hero Table); the coin card's line stays.
test("the paper lines the coin card + the status bar still say", () => {
  assert.match(PEEKS_LINE, /Judged once, at 30 closed trades/);
  assert.match(BAR_LINE, /Only CLEARED is a claim/);
});

test("the Lab: Runs = the Wire + the Hero Table, the Wire opens on reads + paper + calls, the tape is thin and dismissible", () => {
  const lab = readFileSync(root("app/pages/lab/index.tsx"), "utf8");
  // borst 2026-12-06: the strategies' line moved INTO the status bar (LabStatusBar), so Runs starts on the Wire + table.
  assert.match(lab, /return <><FamilyStrip isMobile=\{isMobile\} \/>\{runs\}\{showSplash && <LabWelcome \/>\}/);
  assert.ok(lab.indexOf("<NexusTicker thin onDismiss=") < lab.indexOf("<header"), "the tape sits directly under the site nav, above the Lab header (2026-12-06)");
  assert.match(lab, /Show the market tape/);
  const bar = readFileSync(root("app/pages/lab/LabStatusBar.tsx"), "utf8");
  assert.match(bar, /useStory\(\)/, "the market story, shared through the Lab feed (2026-12-22)");
  assert.match(bar, /unread right now/);
  const wire = readFileSync(root("app/pages/lab/TheWire.tsx"), "utf8");
  assert.match(wire, /WIRE_DEFAULT_FILTER/);
  // borst 2026-12-10: the Hero Table is the ONE home for open paper runs. The Wire has no open-runs card, no prop to
  // hide one, and reads no `runs`; its quiet state still shows the last paper events.
  assert.doesNotMatch(wire, /PAPER TRADES OPEN NOW|peekLine|hideRuns|wire\.runs/);
  assert.match(wire, /paperEventLine\(e\)/);
  assert.doesNotMatch(lab, /hideRuns/);
  assert.equal((lab.match(/<TheWire onOpenBoard=\{openBoard\} \/>/g) || []).length, 2);
});

test("paper on one coin: this coin's open trades and closes in the last 24h, each with ITS last trade on this coin", async () => {
  const { coinRuns, coinView, coinStripLine, coinStripShort, coinHeadline, coinEntryLine, openCoinChips, RECENT_CLOSE_MS } = await import("./wirePipeline.mjs");
  const now = Date.parse("2026-11-29T12:00:00Z");
  const h = (n) => new Date(now - n * 3600_000).toISOString();
  const t = (coin, side, reason, r, closedH) => ({ coin, side, reason, r, closedAt: h(closedH) });
  const sc = { axes: [{ name: "a", label: "Read A" }, { name: "b", label: "Read B (range)" }, { name: "c", label: "Read C" }, { name: "d", label: "Read D" }] };
  const runs = {
    // open on ARB; its last trade anywhere is BTC, its last ARB trade was 3 days ago
    a: { count: 17, target: 30, open: { coin: "ARB", side: "LONG", openedAt: h(1) }, trades: [t("ARB", "SHORT", "TP", 1.69, 72), t("BTC", "LONG", "SL", -1.02, 2)] },
    // not open; closed an ARB trade 5h ago
    b: { count: 9, target: 30, open: { coin: "ETH", side: "SHORT", openedAt: h(3) }, trades: [t("PERP_ARB_USDC", "LONG", "TP", 1.52, 5)] },
    // closed on ARB 30h ago and nothing open here: not shown on ARB
    c: { count: 4, target: 30, open: null, trades: [t("ARB", "LONG", "SL", -1, 30)] },
    d: { ok: false },
  };
  const coins = coinRuns(sc, runs, now);
  assert.deepEqual(coins.ARB.map((e) => e.axis), ["a", "b"], "open first, then the recent close; a 30h-old close drops off");
  assert.equal(RECENT_CLOSE_MS, 24 * 3600_000);
  const a = coins.ARB[0];
  assert.deepEqual(a.lastHere, { side: "SHORT", exit: "target", r: 1.69, closedAt: h(72) }, "the last trade ON THIS COIN, not the BTC one");
  assert.equal(coinEntryLine(a, now), "17 of 30 · open long · last here: short, target +1.69R, 3d ago");
  assert.equal(coinEntryLine(coins.ARB[1], now), "9 of 30 · closed long, target +1.52R, 5h ago");
  assert.equal(coins.ARB[1].name, "Read B");
  assert.deepEqual(coins.ETH.map((e) => e.axis), ["b"]);
  assert.deepEqual(coins.BTC.map((e) => [e.axis, e.open, e.lastHere.exit]), [["a", null, "stop"]], "a close on BTC 2h ago shows on BTC, though the read is open on ARB now");

  const wire = { coins, runs: [{ open: { coin: "ARB" } }, { open: { coin: "ETH" } }, { open: { coin: "SOL" } }] };
  const { postCallLabel } = await import("./coinCrowd.mjs");
  assert.equal(postCallLabel({ callers: [], callCount: 0 }), "Post the first call", "'first' only with 0 open calls, read");
  assert.equal(postCallLabel({ callers: [{}], callCount: 2 }), "Post a call");
  assert.equal(postCallLabel(null), "Post a call", "unread callers never claim 'first'");
  const arb = coinView(wire, "$arb");
  assert.deepEqual([arb.state, arb.open, arb.closed], ["here", 1, 1]);
  assert.equal(coinStripLine(arb), "PAPER · 1 read trading ARB now · 1 more closed one here in the last 24h");
  assert.equal(coinHeadline(arb), "1 read holds a paper trade on ARB right now. 1 read closed one here in the last 24h.");
  const closedOnly = coinView({ coins: { XRP: [{ open: null, closedRecently: true }, { open: null, closedRecently: true }] }, runs: [] }, "XRP");
  assert.equal(coinStripLine(closedOnly), "PAPER · 2 reads closed a trade on XRP in the last 24h");
  const pepe = coinView(wire, "PEPE");
  assert.equal(coinStripLine(pepe), null, "nothing here = no strip");
  // Trade's phone row is held, so it always says something, on one line at 360 px (about 48 characters of mono 11).
  assert.equal(coinStripShort(arb), "PAPER · 1 read in ARB now · 1 closed in 24h");
  assert.equal(coinStripShort(closedOnly), "PAPER · 2 reads closed XRP in 24h");
  assert.equal(coinStripShort(pepe), `PAPER · no active read on ${pepe.coin}`);
  assert.equal(coinStripShort(null), "PAPER · reading…");
  assert.equal(coinStripShort(coinView(null, "ARB")), "PAPER · unread right now");
  assert.ok(coinStripShort({ state: "here", coin: "HYPE", open: 12, closed: 10 }).length <= 48);
  assert.equal(coinHeadline(pepe), "No active read on PEPE.", "the quiet line and nothing more");
  assert.equal(coinHeadline(coinView({ coins: {}, runs: [] }, "PEPE")), "No active read on PEPE.");
  assert.equal(coinView({ runs: [] }, "ARB").state, "unread", "a wire without `coins` is unread, never 'none'");
  assert.match(coinHeadline(coinView(null, "ARB")), /unread/);
  for (const s of [coinStripLine(arb), coinStripShort(arb), coinHeadline(arb), coinHeadline(pepe)]) assert.doesNotMatch(s, /\blong|\bshort|edge|proven|win rate/i, "counts, never a side tally or a claim");

  const chips = openCoinChips([{ open: { coin: "BTC", openedAt: h(1) } }, { open: { coin: "ARB", openedAt: h(5) } }, { open: { coin: "PERP_ARB_USDC", openedAt: h(2) } }, { open: { coin: "SOL", openedAt: h(9) } }, { open: null }]);
  assert.deepEqual(chips, [{ coin: "ARB", n: 2 }, { coin: "BTC", n: 1 }, { coin: "SOL", n: 1 }], "most reads first, then the newest open");
  assert.deepEqual(openCoinChips(undefined), []);
});

test("the Wire's quiet state: the newest 3 paper opens and closes across every read, whatever their age", async () => {
  const { lastPaperEvents, paperEventLine, PAPER_RECENT_N } = await import("./wirePipeline.mjs");
  const sc = { axes: [{ name: "a", label: "Read A" }, { name: "b", label: "Read B (range)" }] };
  const runs = {
    a: { open: { coin: "ARB", side: "LONG", openedAt: "2026-11-20T05:00:00Z" }, trades: [{ coin: "AVAX", side: "SHORT", reason: "TP", r: 1.69, closedAt: "2026-11-19T08:00:00Z" }] },
    b: { open: null, trades: [{ coin: "PERP_BTC_USDC", side: "LONG", reason: "SL", r: -1.02, closedAt: "2026-11-18T08:00:00Z" }, { coin: "SOL", side: "SHORT", reason: "TIMEOUT", r: 0.2, closedAt: "2026-11-10T08:00:00Z" }] },
    c: { ok: false },
  };
  const ev = lastPaperEvents(sc, runs);
  assert.equal(PAPER_RECENT_N, 3);
  assert.deepEqual(ev.map((e) => [e.axis, e.kind, e.coin]), [["a", "open", "ARB"], ["a", "close", "AVAX"], ["b", "close", "BTC"]], "newest first, 3 at most, days old is fine");
  assert.equal(ev[2].name, "Read B");
  assert.deepEqual(ev.map(paperEventLine), ["opened ARB long", "closed AVAX short, target +1.69R", "closed BTC long, stop −1.02R"]);
  assert.deepEqual(lastPaperEvents(sc, {}), []);
});

// borst 2026-11-29: the coin panel reads price → paper strip → action row (Trade · Post a call · Watch) → the paper card →
// the lenses. The Wire's pinned paper block left 2026-12-10 (open runs live on the Hero Table); its quiet state stays.
test("the Wire keeps only its quiet-state paper events, and the coin panel leads with the paper strip and one action row", () => {
  const wire = readFileSync(root("app/pages/lab/TheWire.tsx"), "utf8");
  assert.doesNotMatch(wire, /PEEK_FILTERS|No strategy has a paper trade open right now/, "no paper block on the Wire");
  assert.match(wire, /wire\.paperRecent/, "the quiet state still shows the last paper events");
  const panel = readFileSync(root("app/components/MarketDrawer.tsx"), "utf8");
  const at = (t) => panel.indexOf(t);
  const order = ["<CoinPaperStrip", ">Trade</button>", "{postCallLabel(callers)}", "★ Watching", "<CoinPaperRuns", "<CoinPaperHistory", "data?.lenses.map"].map(at);
  assert.ok(order.every((i, k) => i > 0 && (k === 0 || i > order[k - 1])), `panel order: ${order.join(",")}`);
  assert.match(panel, /<CoinPaperStrip coin=\{coin\} quiet/, "the quiet line shows in the panel");
  assert.match(panel, /<CoinPaperRuns coin=\{coin\} hideQuiet/, "the card only when something is on the coin");
  assert.doesNotMatch(panel, /Trade \{coin\}<\/button>/, "one action row, not a second bar at the bottom");
  // borst 2026-11-30: the Trade page's paper line sits right under the market read line, and opens the coin panel.
  const perp = readFileSync(root("app/pages/perp/Layout.tsx"), "utf8");
  // borst 2026-12-06: ONE Lab bar on Trade: the paper line is a segment of the LAB strip, not a second strip.
  assert.match(perp, /<LabPulseChip paper=\{<TradePaperSegment \/>\}/, "the paper line rides inside the LAB bar");
  assert.doesNotMatch(perp, /<TradePaperStrip/, "no second strip under the market read line");
  const strip = readFileSync(root("app/components/CoinPaperRuns.tsx"), "utf8");
  assert.match(strip, /onClick=\{\(\) => openMarket\(coin\)\}/, "the Trade line opens the coin panel");
  const chip = readFileSync(root("app/components/LabPulseChip.tsx"), "utf8");
  assert.match(chip, /flexWrap: isMobile \? "wrap"/, "phone LAB/PAPER stack instead of truncating");
  // 2026-12-22: the rows are a fixed height, so the chart under them never moves when the counts land (CLS up to 0.37).
  for (const [f, src] of [["chip", chip], ["paper", strip], ["call button", readFileSync(root("app/components/PositionCallButton.tsx"), "utf8")]]) {
    assert.match(src, /height: isMobile \? LAB_STRIP_ROW_H/, `${f}: a held row`);
    assert.doesNotMatch(src, /whiteSpace: isMobile \? "normal"|flexWrap: isMobile \? "wrap" : "nowrap", (?:columnGap|gap)/, `${f}: a row never wraps its own text`);
  }
  assert.match(chip, /flex: isMobile \? "1 1 100%"/);
  assert.match(strip, /maxWidth: isMobile \? "100%"/);
});

// borst 2026-11-30: the coin panel's "paper history on this coin" expander.
test("coinHistory: every read's closed trades on a coin, newest first, capped, each with its own R, never a sum", async () => {
  const { coinHistory, coinHistoryTitle, historyRowLine, COIN_HISTORY_MAX, HISTORY_LINE } = await import("./wirePipeline.mjs");
  const sc = { axes: [{ name: "a1", label: "Read one (detail)" }, { name: "a2", label: "Read two" }] };
  const tr = (coin, side, reason, r, closedAt) => ({ coin, side, reason, r, closedAt });
  const runs = {
    a1: { ok: true, trades: [tr("PERP_ARB_USDC", "LONG", "SL", -1.1, "2026-11-20T10:00:00Z"), tr("PERP_ETH_USDC", "SHORT", "TP", 1.5, "2026-11-21T10:00:00Z"), { coin: "ARB", side: "LONG" }] },
    a2: { ok: true, trades: [tr("ARB", "SHORT", "TP", 1.52, "2026-11-28T10:00:00Z")], open: { coin: "ARB", side: "LONG" } },
    a3: { ok: false, trades: [tr("ARB", "LONG", "SL", -1, "2026-11-29T10:00:00Z")] },
    a4: { unread: true, trades: [tr("ARB", "LONG", "SL", -1, "2026-11-29T10:00:00Z")] },
  };
  const h = coinHistory(sc, runs);
  assert.deepEqual(Object.keys(h).sort(), ["ARB", "ETH"]);
  assert.equal(h.ARB.total, 2, "open trades and rows without a close are not history; unread runs are left out");
  assert.equal(h.ARB.reads, 2);
  assert.deepEqual(h.ARB.trades.map((t) => [t.axis, t.name, t.side, t.r]), [["a2", "Read two", "SHORT", 1.52], ["a1", "Read one", "LONG", -1.1]]);
  assert.equal(coinHistoryTitle({ coinHistory: h }, "PERP_ARB_USDC"), "Paper history on ARB · 2 closed trades across 2 reads");
  assert.equal(coinHistoryTitle({ coinHistory: h }, "SOL"), null, "nothing closed on the coin = no expander");
  assert.equal(coinHistoryTitle({}, "ARB"), null);
  assert.match(historyRowLine(h.ARB.trades[1]), /^long · .*−1\.10R · Nov 20$/);
  const many = { a1: { ok: true, trades: Array.from({ length: 30 }, (_, i) => tr("BTC", "LONG", "TP", 1.5, new Date(Date.UTC(2026, 10, 1 + i)).toISOString())) } };
  const big = coinHistory(sc, many).BTC;
  assert.equal(big.total, 30);
  assert.equal(big.trades.length, COIN_HISTORY_MAX);
  assert.equal(big.trades[0].closedAt.slice(0, 10), "2026-11-30");
  // Counts and one trade's R only: no sum, average or win rate anywhere in the words.
  for (const w of [HISTORY_LINE, coinHistoryTitle({ coinHistory: h }, "ARB"), ...h.ARB.trades.map(historyRowLine)]) {
    assert.doesNotMatch(w, /total R|net R|average|avg|win rate|% win|edge|proven/i, w);
  }
});

test("wirePipeline.mjs never imports /proof's helpers (the Lab's startup chunk imports it)", () => {
  const src = readFileSync(new URL("./wirePipeline.mjs", import.meta.url), "utf8");
  // 2026-12-20: these edges let Rollup fold readTable / proofLayout / engineOverview / trendCheck into the wirePipeline
  // chunk, on /lab's first load (+7 KB gzip, the bundle budget), and which chunk won flipped between builds.
  // The worker-only status line lives in wireStatus.mjs.
  assert.doesNotMatch(src, /from "\.\/(proofLayout|readTable|engineOverview|trendCheck)\.mjs"/);
});

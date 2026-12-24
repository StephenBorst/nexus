// The strategies' status line (wireStatus.mjs) + the Wire's paper lines (app/lib/wirePipeline.mjs): one trade's R per
// line, never a sum.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PEEKS_LINE } from "./wirePipeline.mjs";
import { pipelineStatus, statusLine } from "./wireStatus.mjs";

const root = (p) => new URL(`../../${p}`, import.meta.url);

test("the strategies' line: running, live, stopped, from the two hand-set switches; unread says so", () => {
  const sc = (reads) => ({ pipeline: { reads } });
  assert.equal(pipelineStatus(sc([{ status: "running", live: false }, { status: "running" }, {}])).line, "3 running · 0 live");
  assert.equal(pipelineStatus(sc([{ status: "running", live: true }, { status: "stopped", live: true }])).line, "1 running · 1 live · 1 stopped", "a stopped read is never live");
  assert.equal(pipelineStatus({}), null);
  assert.match(statusLine(null), /unread/);
});

// borst 2026-12-10: the Wire's paper peeks are gone (open runs live on the Hero Table); the coin card's line stays.
test("the paper line the coin card still says", () => {
  assert.equal(PEEKS_LINE, "Each strategy trades its own paper wallet.");
});

test("the Lab: Runs = the Wire + the Hero Table, the Wire opens on reads + paper + calls, the tape is thin and dismissible", () => {
  const lab = readFileSync(root("app/pages/lab/index.tsx"), "utf8");
  // borst 2026-12-06: the strategies' line moved INTO the status bar (LabStatusBar), so Runs starts on the Wire + table.
  assert.match(lab, /return <>\{runs\}<WatchlistPanel \/>/, "Runs lead; no story block (2026-12-22)");
  assert.doesNotMatch(lab, /FamilyStrip/);
  assert.ok(lab.indexOf("<NexusTicker thin onDismiss=") < lab.indexOf("<header"), "the tape sits directly under the site nav, above the Lab header (2026-12-06)");
  assert.match(lab, /Show the market tape/);
  assert.doesNotMatch(lab, /LabStatusBar/, "the story lives on /proof only");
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
  const { coinRuns, coinView, coinStripLine, coinStripShort, coinHeadline, coinEntryLine, RECENT_CLOSE_MS } = await import("./wirePipeline.mjs");
  const now = Date.parse("2026-11-29T12:00:00Z");
  const h = (n) => new Date(now - n * 3600_000).toISOString();
  const t = (coin, side, reason, r, closedH) => ({ coin, side, reason, r, closedAt: h(closedH) });
  const sc = { axes: [{ name: "a", label: "Read A" }, { name: "b", label: "Read B (range)" }, { name: "c", label: "Read C" }, { name: "d", label: "Read D" }] };
  const runs = {
    // open on ARB; its last trade anywhere is BTC, its last ARB trade was 3 days ago
    a: { count: 17, open: { coin: "ARB", side: "LONG", openedAt: h(1) }, trades: [t("ARB", "SHORT", "TP", 1.69, 72), t("BTC", "LONG", "SL", -1.02, 2)] },
    // not open; closed an ARB trade 5h ago
    b: { count: 9, open: { coin: "ETH", side: "SHORT", openedAt: h(3) }, trades: [t("PERP_ARB_USDC", "LONG", "TP", 1.52, 5)] },
    // closed on ARB 30h ago and nothing open here: not shown on ARB
    c: { count: 4, open: null, trades: [t("ARB", "LONG", "SL", -1, 30)] },
    d: { ok: false },
  };
  const coins = coinRuns(sc, runs, now);
  assert.deepEqual(coins.ARB.map((e) => e.axis), ["a", "b"], "open first, then the recent close; a 30h-old close drops off");
  assert.equal(RECENT_CLOSE_MS, 24 * 3600_000);
  const a = coins.ARB[0];
  assert.deepEqual(a.lastHere, { side: "SHORT", exit: "target", r: 1.69, closedAt: h(72) }, "the last trade ON THIS COIN, not the BTC one");
  assert.equal(coinEntryLine(a, now), "17 trades · open long · last here: short, target +1.69R, 3d ago");
  assert.equal(coinEntryLine(coins.ARB[1], now), "9 trades · closed long, target +1.52R, 5h ago");
  assert.equal(coins.ARB[1].name, "Read B");
  assert.deepEqual(coins.ETH.map((e) => e.axis), ["b"]);
  assert.deepEqual(coins.BTC.map((e) => [e.axis, e.open, e.lastHere.exit]), [["a", null, "stop"]], "a close on BTC 2h ago shows on BTC, though the read is open on ARB now");

  const wire = { coins, runs: [{ open: { coin: "ARB" } }, { open: { coin: "ETH" } }, { open: { coin: "SOL" } }] };
  const arb = coinView(wire, "$arb");
  assert.deepEqual([arb.state, arb.open, arb.closed], ["here", 1, 1]);
  assert.equal(coinStripLine(arb), "PAPER · 1 strategy trading ARB now · 1 more closed one here in the last 24h");
  assert.equal(coinHeadline(arb), "1 strategy holds a paper trade on ARB right now. 1 strategy closed one here in the last 24h.");
  const closedOnly = coinView({ coins: { XRP: [{ open: null, closedRecently: true }, { open: null, closedRecently: true }] }, runs: [] }, "XRP");
  assert.equal(coinStripLine(closedOnly), "PAPER · 2 strategies closed a trade on XRP in the last 24h");
  const pepe = coinView(wire, "PEPE");
  assert.equal(coinStripLine(pepe), null, "nothing here = no strip");
  assert.deepEqual([arb, closedOnly, pepe].map(coinStripShort), ["PAPER · 1 open", "PAPER · 2 closed 24h", null], "the phone's short form: what is open, else what just closed");
  assert.equal(coinHeadline(pepe), "No active strategy on PEPE.", "the quiet line and nothing more");
  assert.equal(coinHeadline(coinView({ coins: {}, runs: [] }, "PEPE")), "No active strategy on PEPE.");
  assert.equal(coinView({ runs: [] }, "ARB").state, "unread", "a wire without `coins` is unread, never 'none'");
  assert.match(coinHeadline(coinView(null, "ARB")), /unread/);
  for (const s of [coinStripLine(arb), coinHeadline(arb), coinHeadline(pepe)]) assert.doesNotMatch(s, /\blong|\bshort|edge|proven|win rate/i, "counts, never a side tally or a claim");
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
  const order = ["<CoinPaperStrip", ">Trade</button>", ">Post call</button>", "★ Watching", "<CoinPaperRuns", "<CoinPaperHistory", "data?.lenses.map"].map(at);
  assert.ok(order.every((i, k) => i > 0 && (k === 0 || i > order[k - 1])), `panel order: ${order.join(",")}`);
  assert.match(panel, /<CoinPaperStrip coin=\{coin\} quiet/, "the quiet line shows in the panel");
  assert.match(panel, /<CoinPaperRuns coin=\{coin\} hideQuiet/, "the card only when something is on the coin");
  assert.doesNotMatch(panel, /Trade \{coin\}<\/button>/, "one action row, not a second bar at the bottom");
  // borst 2026-11-30: the Trade page's paper line sits right under the market read line, and opens the coin panel.
  const perp = readFileSync(root("app/pages/perp/ProView.tsx"), "utf8");
  // borst 2026-12-06: ONE Lab bar on Trade: the paper line is a segment of the LAB strip, not a second strip.
  assert.match(perp, /<LabPulseChip paper=\{<TradePaperSegment \/>\}/, "the paper line rides inside the LAB bar");
  assert.doesNotMatch(perp, /<TradePaperStrip/, "no second strip under the market read line");
  const strip = readFileSync(root("app/components/CoinPaperRuns.tsx"), "utf8");
  assert.match(strip, /onClick=\{\(\) => openMarket\(coin\)\}/, "the Trade line opens the coin panel");
  const chip = readFileSync(root("app/components/LabPulseChip.tsx"), "utf8");
  // 2026-12-22: the phone bar is ONE fixed line. It wrapped when its data landed and pushed Trade down (CLS up to 0.37).
  assert.match(chip, /height: isMobile \? 26 : 28 \}\}/, "a fixed height in every state");
  assert.doesNotMatch(chip, /flexWrap/, "never a second row");
  assert.match(chip, /overflowX: isMobile \? "auto"/, "a long record scrolls sideways, never cut");
  assert.match(chip, /nx-fade-edge[\s\S]*nx-fade-end/, "and its edge says so");
  assert.match(strip, /flex: isMobile \? "0 0 auto"/, "the paper counts are never squeezed");
  assert.match(strip, /aria-label=\{isMobile \? line/, "the short label keeps the whole sentence as its name");
});

test("the coin card prints a trade's R after costs or none at all, never the price-only R beside a history that disagrees", async () => {
  const { afterCostsR, coinEntryParts } = await import("./wirePipeline.mjs");
  const at = "2026-12-23T02:04:41.446Z", e = { axis: "a1", count: 4, open: null, lastHere: { side: "SHORT", exit: "target", r: 1.57, closedAt: at } };
  const h = (lastAt) => ({ strategies: [{ axis: "a1", lastAt, trades: [{ line: "", r: "+1.49R", tone: "up" }] }] });
  const now = Date.parse(at) + 5 * 3600_000;
  assert.deepEqual(coinEntryParts(e, now, afterCostsR(e, h(at))), { before: "4 trades · closed short, target ", r: "+1.49R", tone: "up", after: ", 5h ago" });
  for (const other of [undefined, null, h("2026-12-22T00:00:00.000Z"), { strategies: [] }]) {
    const p = coinEntryParts(e, now, afterCostsR(e, other));
    assert.deepEqual([p.before + p.after, p.r], ["4 trades · closed short, target, 5h ago", null], "not read yet, or another trade");
  }
});

test("PAPER HISTORY is ONE fold: no second chevron inside it, By strategy first", () => {
  const src = readFileSync(root("app/components/CoinPaperRuns.tsx"), "utf8");
  assert.equal((src.match(/<details/g) || []).length, 1);
  assert.match(src, /useState\(true\)/);
  assert.match(src, /useHistory\(coin\)/);
  assert.doesNotMatch(src, /wire\??\.coinHistory/, "never on the Wire's one-minute poll");
  assert.match(src, />By strategy<\/button>[\s\S]*>Trades<\/button>/);
  assert.doesNotMatch(src, /\breads\b[^\n"]*<\//, "strategies, never reads, on screen");
  const panel = readFileSync(root("app/components/MarketDrawer.tsx"), "utf8");
  assert.match(panel, /<CoinPaperHistory key=\{coin\} coin=\{coin\} \/>/, "a new coin starts folded");
  assert.doesNotMatch(panel, /Recent fills &amp; runs|Inputs, not a call/);
});

test("wirePipeline.mjs never imports /proof's helpers (the Lab's startup chunk imports it)", () => {
  const src = readFileSync(new URL("./wirePipeline.mjs", import.meta.url), "utf8");
  // 2026-12-20: these edges let Rollup fold readTable / proofLayout / engineOverview / trendCheck into the wirePipeline
  // chunk, on /lab's first load (+7 KB gzip, the bundle budget), and which chunk won flipped between builds.
  // The worker-only status line lives in wireStatus.mjs.
  assert.doesNotMatch(src, /from "\.\/(proofLayout|readTable|engineOverview|trendCheck)\.mjs"/);
});

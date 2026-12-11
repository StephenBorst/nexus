// PR B (borst 2026-12-11): Proof as a call source, what-you-saw facts from Every market / the coin panel / Proof, the
// Bracket Ticket as a link, the trend study's answer on each /proof row and the dimming only its AGAINST_WORSE arms.
// Run: node --test app/lib/handoffFacts.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  callHref, parseCallLink, startedFromLine, regimeFacts, bracketHref, parseBracketLink, CALL_SOURCES, FACT_KEYS, REGIME_KEYS,
} from "./callLink.mjs";
import { openBracket, takePendingTicket, takePendingTicketSide } from "./marketDrawerEvent.mjs";
import { trendCheckLine, trendVerdictOf, regimeFit } from "./trendCheck.mjs";
import { readTableRows } from "./readTable.mjs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const regime = { ok: true, trend: { state: "DOWN" }, vol: { state: "NORMAL" }, macro: { state: "CLEAR" } };

test("regime facts: the three labels the Lab bar shows, never from a stale or unread reply", () => {
  assert.deepEqual(regimeFacts(regime), { bt: "DOWN", vl: "NORMAL", mc: "CLEAR" });
  assert.deepEqual(regimeFacts({ ...regime, stale: true }), {}, "a stale label isn't what the trader saw");
  assert.deepEqual(regimeFacts(null), {});
  assert.deepEqual(regimeFacts({ ok: false }), {});
  assert.deepEqual(regimeFacts({ trend: { state: "CHOP" }, vol: { state: "NORMAL" }, macro: { state: null } }), { vl: "NORMAL" }, "only the labels the rule has");
  for (const s of ["market-table", "market-drawer", "proof"]) for (const k of REGIME_KEYS) assert.ok(FACT_KEYS[s].includes(k), `${s} carries ${k}`);
});

test("Every market and the coin panel: the Started-from line is what the trader saw, by a fixed template", () => {
  const href = callHref({ market: "PERP_ETH_USDC", side: "LONG", chosen: true, source: "market-table", facts: { f8: 0.0125, ov: 1.8, ...regimeFacts(regime) } });
  const l = parseCallLink(href.split("?")[1]);
  assert.equal(l.line, "Every market on ETH: funding +0.0125%/8h · open interest 1.8× 24h volume · BTC 4h DOWN · Vol NORMAL · Macro CLEAR.");
  assert.equal(startedFromLine("market-drawer", "ETH", { fy: "-12.5", bt: "UP" }), "Coin panel on ETH: funding −12.5%/yr · BTC 4h UP.");
  assert.equal(startedFromLine("market-table", "ETH", {}), null, "nothing read = no line");
  // a forged label or number is dropped, never shown
  const forged = parseCallLink("call=ETH&side=LONG&src=market-table&bt=SIDEWAYS&f8=lots&vl=NORMAL");
  assert.deepEqual(forged.facts, { vl: "NORMAL" });
});

test("Proof is a source; its line never names the read, says the stage, and isn't a result", () => {
  assert.equal(CALL_SOURCES.proof, "Proof");
  const href = callHref({ market: "SOL", side: "SHORT", source: "proof", facts: { g: "testing", ...regimeFacts(regime) } });
  const l = parseCallLink(href.split("?")[1]);
  assert.equal(l.chosen, false, "the read's side is a lean, outlined until the trader taps it");
  assert.equal(l.line, "Proof: a read at Still testing holds a paper SHORT on SOL · BTC 4h DOWN · Vol NORMAL · Macro CLEAR. A stage, not a result.");
  assert.ok(!FACT_KEYS.proof.includes("rd") && !FACT_KEYS.proof.includes("read"), "no read id rides a call link");
  assert.equal(parseCallLink("call=SOL&side=SHORT&src=proof&g=proven").line, null, "an unknown group word is dropped");
});

test("the Bracket link: where only; a side only when the trader tapped it; no number rides", () => {
  const href = bracketHref({ market: "PERP_ETH_USDC", side: "LONG", chosen: true, source: "proof", read: "btc_lead_lag" });
  assert.equal(href, "/lab?bracket=PERP_ETH_USDC&side=LONG&pick=1&src=proof&read=btc_lead_lag");
  assert.deepEqual(parseBracketLink(href.split("?")[1]), { market: "PERP_ETH_USDC", coin: "ETH", side: "LONG", source: "proof", read: "btc_lead_lag" });
  assert.equal(parseBracketLink("bracket=ETH&side=LONG&src=proof").side, null, "a side without pick=1 is never committed");
  assert.equal(bracketHref({ market: "ETH", side: "SHORT", source: "proof" }), "/lab?bracket=ETH&side=SHORT&src=proof");
  assert.equal(bracketHref({ market: "ETH", source: "nowhere" }), null);
  assert.equal(parseBracketLink("bracket=ETH&src=proof&read=Drop%20Table").read, null);
  assert.equal(parseBracketLink("tab=thesis"), null);
});

test("openBracket parks a tapped side once; a lean never reaches the ticket", () => {
  const t = new EventTarget();
  const w = { addEventListener: t.addEventListener.bind(t), removeEventListener: t.removeEventListener.bind(t), dispatchEvent: t.dispatchEvent.bind(t), CustomEvent };
  assert.equal(openBracket("PERP_ETH_USDC", "btc_lead_lag", w, "SHORT"), "ETH");
  assert.equal(takePendingTicket("ETH", w), true);
  assert.equal(takePendingTicketSide(w), "SHORT");
  assert.equal(takePendingTicketSide(w), null, "taken once");
  openBracket("ETH", null, w, "SIDEWAYS");
  assert.equal(takePendingTicketSide(w), null);
  openBracket("ETH", null, w);
  assert.equal(takePendingTicketSide(w), null, "the three-argument form opens with no side");
});

const gate = {
  reads: {
    session_fade: { status: "JUDGED", verdict: "NO_DIFFERENCE", judgedAt: "2026-12-10T05:00:00.000Z", counts: { WITH: 40, AGAINST: 33 } },
    level_reclaim: { status: "ACCRUING", verdict: null, counts: { WITH: 4, AGAINST: 68, pending: 3 } },
    oi_div_reversal_4h_long: { status: "JUDGED", verdict: "AGAINST_WORSE", judgedAt: "2026-12-10T05:00:00.000Z", counts: { WITH: 31, AGAINST: 30 } },
    broken: { status: "REFUSED", verdict: null },
  },
};

test("the trend check says the study's own answer, or its counts while it collects", () => {
  assert.equal(trendCheckLine(gate, "session_fade"), "Trend check: no difference with vs against BTC’s 4h trend (judged Dec 10).");
  assert.equal(trendCheckLine(gate, "level_reclaim"), "Trend check: collecting · 4 with / 68 against BTC’s 4h trend · 3 waiting on their 168h.");
  assert.equal(trendCheckLine(gate, "broken"), "Trend check: couldn’t be computed.");
  assert.equal(trendCheckLine(gate, "btc_lead_lag"), null, "not in the study = nothing said");
  assert.equal(trendCheckLine({ error: "BTC tape unread" }, "session_fade"), "Trend check: unread.");
  assert.equal(trendCheckLine(null, "session_fade"), "Trend check: unread.");
  assert.equal(trendVerdictOf(gate, "level_reclaim"), null);
  assert.equal(trendVerdictOf({ error: "x", reads: gate.reads }, "session_fade"), null);
});

test("dimming is built and switched off: only AGAINST_WORSE, only a one-sided read, only with BTC against it now", () => {
  assert.deepEqual(regimeFit({ verdict: "NO_DIFFERENCE", side: "LONG", btcTrend: "DOWN" }), { dim: false, why: null }, "today's verdicts dim nothing");
  assert.equal(regimeFit({ verdict: null, side: "LONG", btcTrend: "DOWN" }).dim, false, "collecting dims nothing");
  assert.equal(regimeFit({ verdict: "LOWER_STILL_POSITIVE", side: "LONG", btcTrend: "DOWN" }).dim, false);
  assert.equal(regimeFit({ verdict: "AGAINST_WORSE", side: "LONG", btcTrend: "UP" }).dim, false, "with the trend = not dimmed");
  assert.equal(regimeFit({ verdict: "AGAINST_WORSE", side: "BOTH", btcTrend: "DOWN" }).dim, false, "a two-sided read is never dimmed");
  assert.equal(regimeFit({ verdict: "AGAINST_WORSE", side: "LONG", btcTrend: null }).dim, false, "regime unread = no dim");
  const d = regimeFit({ verdict: "AGAINST_WORSE", side: "LONG", btcTrend: "DOWN" });
  assert.equal(d.dim, true);
  assert.match(d.why, /^Dimmed: its trend check judged it worse against BTC’s 4h trend, and BTC’s 4h trend is DOWN now\./);
  assert.equal(regimeFit({ verdict: "AGAINST_WORSE", side: "SHORT", btcTrend: "UP" }).dim, true);
});

test("table rows carry the line and the verdict; the board's order and columns don't move", () => {
  const sc = { trendGate: gate, axes: [], pipeline: { reads: [{ axis: "session_fade", stage: "REGISTERED", numbers: { events: 3 } }, { axis: "btc_lead_lag", stage: "REGISTERED", numbers: { events: 1 } }] } };
  const rows = readTableRows(sc);
  const sf = rows.find((r) => r.axis === "session_fade"), bl = rows.find((r) => r.axis === "btc_lead_lag");
  assert.equal(sf.trendVerdict, "NO_DIFFERENCE");
  assert.match(sf.trendLine, /^Trend check: no difference/);
  assert.equal(bl.trendLine, null);
  assert.deepEqual(rows.map((r) => r.axis), readTableRows({ ...sc, trendGate: undefined }).map((r) => r.axis), "the study never re-orders the board");
});

test("wiring: Proof rows start from the open paper trade; boards hand off what they saw; the Lab opens bracket links", () => {
  const rt = src("pages/proof/ReadTable.tsx");
  assert.match(rt, /regimeFit\(\{ verdict: r\.trendVerdict, side: readDirection\(r\.axis\), btcTrend \}\)/);
  assert.match(rt, /source: "proof", facts: \{ g: row\.group, \.\.\.regimeFacts\(regime\) \}/);
  assert.match(rt, /bracketHref\(\{ market: coin, source: "proof", read: row\.axis \}\)/);
  assert.match(rt, /paper\.openCoin/);
  assert.doesNotMatch(rt, /chosen: true/, "the read's side is never committed for the trader");
  assert.match(src("pages/lab/MarketTable.tsx"), /facts: \{ f8: row\.funding8hPct, ov: row\.oiVol, \.\.\.regimeFacts\(regimeNow\) \}/);
  assert.match(src("components/MarketDrawer.tsx"), /"market-drawer", \{ facts \}\)/);
  assert.match(src("components/MarketDrawer.tsx"), /initialSide=\{ticketSide\}/);
  const lab = src("pages/lab/index.tsx");
  assert.match(lab, /parseBracketLink\(bracketKey\)/);
  assert.match(lab, /openBracket\(b\.market, b\.read, window, b\.side\)/);
  assert.match(src("components/BracketTicket.tsx"), /useState<Side \| null>\(initialSide\)/);
});

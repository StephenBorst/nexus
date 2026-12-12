// One tap from the Wire and the Flow map to the Bracket Ticket (borst 2026-12-12). Run: node --test app/lib/bracketHandoff.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bracketOffer, wireBracketOffer, flowBracketOffer, BRACKET_WIRE_KINDS } from "./bracketHandoff.mjs";
import { openBracket, takePendingTicket, takePendingTicketSide, BRACKET_EVENT } from "./marketDrawerEvent.mjs";
import { WIRE_KINDS } from "./wire.mjs";

const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("a market row offers the ticket on its coin: one label, no side", () => {
  const o = wireBracketOffer({ kind: "SURGE", coin: "BTC", title: "BTC-PERP traded 70x its usual 15-minute volume" });
  assert.deepEqual(o, { coin: "BTC", read: null, label: "Bracket BTC", aria: "Open a bracket ticket on BTC" });
  assert.equal("side" in o, false, "the ticket asks for the side; no row ever picks one");
  for (const kind of BRACKET_WIRE_KINDS) assert.ok(wireBracketOffer({ kind, coin: "SOL" }), kind);
  assert.deepEqual(BRACKET_WIRE_KINDS, ["READ", "FUNDING", "MOMENTUM", "WALLET", "SURGE"]);
  for (const k of BRACKET_WIRE_KINDS) assert.ok(k in WIRE_KINDS, `${k} is a real Wire kind`);
});

test("a read's paper row pins its read, taken from its paper page", () => {
  const o = wireBracketOffer({ kind: "READ", coin: "BNB", path: "/proof/paper/disbelief_squeeze_long" });
  assert.equal(o.read, "disbelief_squeeze_long");
  assert.equal(wireBracketOffer({ kind: "READ", coin: "BNB", path: "/proof/paper/../../x" }).read, null, "a malformed path pins nothing");
  assert.equal(wireBracketOffer({ kind: "FUNDING", coin: "RAY", path: "/proof/paper/level_reclaim" }).read, null, "only a READ row names a read");
});

test("headlines and records offer nothing: news, graded calls, macro prints, your calls, tier moves", () => {
  for (const kind of ["NEWS", "CALL", "MINE", "MACRO", "TIER", "SOMETHING_NEW"]) assert.equal(wireBracketOffer({ kind, coin: "BTC" }), null, kind);
});

test("no plain market, no button: no coin, a venue market, junk", () => {
  assert.equal(wireBracketOffer({ kind: "READ", coin: null }), null);
  assert.equal(wireBracketOffer({ kind: "READ" }), null);
  assert.equal(wireBracketOffer(null), null);
  for (const bad of ["NATGAS_USDC_MYTHOS", "PERP_BTC_USDC", "btc", "", " ", "A B", "THISISFAR2LONGTOBE", 5, {}, undefined]) assert.equal(bracketOffer(bad), null, String(bad));
  assert.equal(bracketOffer(" ETH ").coin, "ETH");
  assert.equal(bracketOffer("SPX500").label, "Bracket SPX500");
});

test("a volume row (kind SURGE) offers its lead coin; a multi-market one says which coin the button opens", () => {
  // the row shape the Wire serves for a 15-minute surge: `coin` = the lead market, `coins` = every market in the event
  const one = { id: "surge-crypto-majors-20261212-1530", kind: "SURGE", coin: "SOL", coins: ["SOL"] };
  assert.equal(wireBracketOffer(one).label, "Bracket SOL");
  const many = { id: "surge-crypto-majors-20261212-1545", kind: "SURGE", coin: "BTC", coins: ["BTC", "ETH"] };
  assert.equal(wireBracketOffer(many).label, "Bracket BTC", "the button says which coin it opens");
});

test("the Flow map's selected coin offers it too", () => {
  assert.deepEqual(flowBracketOffer({ coin: "ETH" }), { coin: "ETH", read: null, label: "Bracket ETH", aria: "Open a bracket ticket on ETH" });
  assert.equal(flowBracketOffer(null), null);
  assert.equal(flowBracketOffer({ coin: "NATGAS_USDC_MYTHOS" }), null);
});

test("the tap is the Hero Table's own handoff: the coin parked for the ticket, the read pinned, NO side", () => {
  const events = [];
  const w = { CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } }, dispatchEvent: (e) => events.push(e) };
  const b = wireBracketOffer({ kind: "READ", coin: "SOL", path: "/proof/paper/btc_lead_lag" });
  assert.equal(openBracket(b.coin, b.read, w), "SOL");
  assert.equal(events.some((e) => e.type === BRACKET_EVENT && e.detail.coin === "SOL"), true, "the panel is told to open its ticket");
  assert.equal(takePendingTicket("SOL", w), true);
  assert.equal(takePendingTicketSide(w), null, "the ticket opens with no side picked: the trader taps it there");
});

test("on screen: both places call openBracket with the offer's coin and read only, never a side; no formatting in the component", () => {
  const wire = src("../pages/lab/TheWire.tsx");
  assert.match(wire, /import \{ wireBracketOffer \} from "@\/lib\/bracketHandoff\.mjs";/);
  assert.match(wire, /onClick=\{\(\) => openBracket\(b\.coin, b\.read\)\}/);
  assert.equal((wire.match(/openBracket\(/g) || []).length, 1);
  // it sits on the kind line (the row's first line), so a row gains no height
  const kindLine = wire.slice(wire.indexOf("What it is: the kind, then the coin."), wire.indexOf("{r.link ? ("));
  assert.match(kindLine, /wireBracketOffer\(r\)/);
  assert.match(kindLine, /margin: "-14px 0 -14px auto"/, "the 44px tap target adds no height");
  const flow = src("../pages/lab/FlowMap.tsx");
  assert.match(flow, /import \{ flowBracketOffer \} from "@\/lib\/bracketHandoff\.mjs";/);
  assert.match(flow, /onClick=\{\(\) => openBracket\(b\.coin, b\.read\)\}/);
  assert.equal((flow.match(/openBracket\(/g) || []).length, 1);
  for (const code of [wire, flow]) assert.doesNotMatch(code, /openBracket\([^)]*(LONG|SHORT)/);
  const mod = src("./bracketHandoff.mjs").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(mod, /fetch\(|LONG|SHORT/, "the rule reads nothing and picks no side");
});

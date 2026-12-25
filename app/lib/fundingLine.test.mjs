import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fundingLine, fundingStat, FUNDING_UNREAD, liveFunding, PAYOUT_GRACE_MS } from "./fundingLine.mjs";
import { positionRisk } from "./riskDesk.mjs";

const line = (side, notional, rate, periodH = 8) => fundingLine({ side, notional, funding: { rate, periodH } });

test("longs pay a positive rate, shorts a negative one", () => {
  assert.equal(line("LONG", 1333.33, 0.0001), "Funding: you pay about $0.40 a day");
  assert.equal(line("SHORT", 1333.33, 0.0001), "Funding: you earn about $0.40 a day");
  assert.equal(line("LONG", 1333.33, -0.0001), "Funding: you earn about $0.40 a day");
  assert.equal(line("SHORT", 1333.33, -0.0001), "Funding: you pay about $0.40 a day");
});

test("the market's own period: the same rate paid hourly costs eight times as much", () => {
  assert.equal(line("LONG", 1000, 0.0001, 8), "Funding: you pay about $0.30 a day");
  assert.equal(line("LONG", 1000, 0.0001, 4), "Funding: you pay about $0.60 a day");
  assert.equal(line("LONG", 1000, 0.0001, 1), "Funding: you pay about $2.40 a day");
});

test("a cost too small to print is still a cost; a zero rate is nothing", () => {
  assert.equal(line("LONG", 10, 0.0001), "Funding: you pay under $0.01 a day");
  assert.equal(line("LONG", 1000, 0), "Funding: nothing at the current rate");
});

test("unread is a dash, never $0 and never a guessed 8 hours", () => {
  const now = 1_798_040_000_000, row = { est_funding_rate: 0.0001, next_funding_time: now + 60_000 }, info = { funding_period: 4 };
  assert.deepEqual(liveFunding(row, info, now), { rate: 0.0001, periodH: 4 });
  assert.deepEqual(liveFunding({ ...row, est_funding_rate: 0 }, info, now), { rate: 0, periodH: 4 }, "a real zero is read");
  for (const [r, i] of [[undefined, info], [{ ...row, est_funding_rate: null }, info], [{ ...row, est_funding_rate: "" }, info], [row, undefined], [row, { funding_period: 0 }], [row, { funding_period: null }]]) assert.equal(liveFunding(r, i, now), null);
  assert.ok(liveFunding({ ...row, next_funding_time: now - 10_000 }, info, now), "the seconds after a payout");
  assert.equal(liveFunding({ ...row, next_funding_time: now - PAYOUT_GRACE_MS - 1 }, info, now), null, "a feed that stopped");
  for (const o of [{ funding: null, notional: 100 }, { funding: { rate: 0.0001, periodH: 8 }, notional: 0 }, { funding: { rate: 0.0001, periodH: 8 }, notional: null }]) assert.equal(fundingLine({ side: "LONG", ...o }), FUNDING_UNREAD);
});

test("one formula with the risk desk, and Simple never reads the SDK's once-a-load rate", () => {
  const p = positionRisk({ symbol: "PERP_ETH_USDC", position_qty: -2, mark_price: 1500 }, { fundingRate: 0.0002, fundingPeriodH: 4 });
  assert.equal(p.fundingPerDay, 3.6);
  assert.equal(line("SHORT", 3000, 0.0002, 4), "Funding: you earn about $3.60 a day");
  const hook = readFileSync(new URL("../hooks/useRiskDesk.ts", import.meta.url), "utf8");
  assert.match(hook, /liveFunding\(live\?\.\[r\.symbol\] \?\? rates\?\.\[r\.symbol\]/, "a blanked SDK rate is unread, never 0, and the period is never guessed");
  for (const f of ["components/PositionRiskLine", "pages/lab/RiskDeskPanel"]) assert.match(readFileSync(new URL(`../${f}.tsx`, import.meta.url), "utf8"), /useRiskDesk\(useLiveRows\(\)\)/, `${f}: the same rate Simple prints`);
  for (const f of ["SimpleView", "SimpleTicket", "SimplePositions"]) assert.doesNotMatch(readFileSync(new URL(`../pages/perp/${f}.tsx`, import.meta.url), "utf8"), /useFundingRate/, f);
});

test("under the chart: each market's own period and rate (8h, 4h, 2h, 1h), with its real countdown", () => {
  const now = 1_798_040_000_000, row = { est_funding_rate: 0.0001, next_funding_time: now + 134 * 60_000 + 5_000 };
  const at = (r, h) => { const s = fundingStat(r, { funding_period: h }, now); return [s.rate, s.periodH, s.left]; };
  assert.deepEqual(at(row, 8), ["+0.0100%", 8, "2h 14m"]);
  assert.deepEqual(at(row, 4), ["+0.0100%", 4, "2h 14m"]);
  assert.deepEqual(at(row, 2), ["+0.0100%", 2, "2h 14m"]);
  assert.deepEqual(at({ ...row, est_funding_rate: -0.0001, next_funding_time: now + 9 * 60_000 }, 1), ["−0.0100%", 1, "9m"]);
  assert.deepEqual(at({ ...row, est_funding_rate: 0, next_funding_time: now - 1_000 }, 8), ["0.0000%", 8, "now"]);
  assert.deepEqual(at({ ...row, next_funding_time: null }, 8), ["+0.0100%", 8, null]);
  for (const h of [null, 0]) assert.deepEqual(at(row, h), ["—", null, null], "an unknown schedule is never 8h");
  assert.match(fundingStat(row, { funding_period: 4 }, now).says, /per 4 hours\. Longs pay shorts right now; this market pays every 4 hours/);
  assert.match(fundingStat(row, { funding_period: 1 }, now).says, /per hour\. Longs pay shorts right now; this market pays every hour/);
});

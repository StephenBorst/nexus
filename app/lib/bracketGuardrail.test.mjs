import test from "node:test";
import assert from "node:assert/strict";
import { bracketGuardrail } from "./bracketGuardrail.mjs";

test("bracketGuardrail: returns null on missing market or side", () => {
  assert.equal(bracketGuardrail(null, "LONG"), null);
  assert.equal(bracketGuardrail({}, null), null);
  assert.equal(bracketGuardrail(undefined, "SHORT"), null);
});

test("bracketGuardrail: returns null under normal balanced conditions", () => {
  const market = {
    facts: { fundAnnual: 5.2, stretched: false },
    lenses: [{ id: "funding", line: "Longs pay 5.2%/yr, within its own range." }],
  };
  assert.equal(bracketGuardrail(market, "LONG"), null);
  assert.equal(bracketGuardrail(market, "SHORT"), null);
});

test("bracketGuardrail: catches crowded long funding at extreme thresholds", () => {
  const market = {
    facts: { fundAnnual: 48.0, stretched: false },
  };
  assert.equal(bracketGuardrail(market, "LONG"), "Crowded side: longs paying +48.0%/yr on perp");
  assert.equal(bracketGuardrail(market, "SHORT"), null);
});

test("bracketGuardrail: catches crowded short funding at extreme thresholds", () => {
  const market = {
    facts: { fundAnnual: -35.5, stretched: false },
  };
  assert.equal(bracketGuardrail(market, "SHORT"), "Crowded side: shorts paying -35.5%/yr on perp");
  assert.equal(bracketGuardrail(market, "LONG"), null);
});

test("bracketGuardrail: catches stretched funding on the crowded side", () => {
  const market = {
    facts: { fundAnnual: 22.4, stretched: true },
  };
  assert.equal(bracketGuardrail(market, "LONG"), "Crowded side: longs paying +22.4%/yr on perp");
});

test("bracketGuardrail: catches recent liquidation sweep from facts", () => {
  const market = {
    facts: {
      fundAnnual: 8.0,
      stretched: false,
      liquidations: {
        longSweep: true,
        longText: "$12.4M",
      },
    },
  };
  assert.equal(bracketGuardrail(market, "LONG"), "Recent sweep: $12.4M longs liquidated in 1h");
  assert.equal(bracketGuardrail(market, "SHORT"), null);
});

test("bracketGuardrail: catches recent liquidation sweep from lenses text", () => {
  const market = {
    facts: { fundAnnual: 10.0, stretched: false },
    lenses: [
      { id: "tape", line: "Recent sweep: $15.2M shorts liquidated in the last hour." },
    ],
  };
  assert.equal(bracketGuardrail(market, "SHORT"), "Recent sweep: $15.2M shorts liquidated in 1h");
  assert.equal(bracketGuardrail(market, "LONG"), null);
});

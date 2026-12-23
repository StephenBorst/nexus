// readTable.mjs STATUS_FILTERS + the combined Status x Direction filter on /proof's read table (PR 6).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  STATUS_FILTERS, DIRECTION_FILTERS, statusOf, filterByStatus, filterByDirection, countByStatus, filterEmptyLine, readTableRows, sortRows, readDirection,
} from "./readTable.mjs";
import { boardGroups } from "./signalCard.mjs";
import { statusCounts } from "./proofLayout.mjs";
import { REGISTERED_READS } from "./readPipeline.mjs";

const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const row = (axis, group, verdict = null) => ({ axis, group, verdict });
// Real registered axes, so Direction has real sides to filter on.
const byAxis = (side) => REGISTERED_READS.find((r) => r.side === side)?.axis;
const [LONG, SHORT, BOTH] = [byAxis("LONG"), byAxis("SHORT"), byAxis("BOTH")];
const ROWS = [
  row(LONG, "lead"), row(SHORT, "testing"), row(BOTH, "testing", "FAIL"), row("unregistered_a", "testing"), row("unregistered_b", "cleared"),
];

test("STATUS_FILTERS: All, Cleared, Leads, Testing, Failed, in that order, frozen", () => {
  assert.deepEqual(STATUS_FILTERS.map((s) => s.label), ["All", "Cleared", "Leads", "Testing", "Failed"]);
  assert.deepEqual(STATUS_FILTERS.map((s) => s.id), ["all", "cleared", "lead", "testing", "failed"]);
  assert.ok(Object.isFrozen(STATUS_FILTERS) && STATUS_FILTERS.every(Object.isFrozen));
  assert.deepEqual(DIRECTION_FILTERS.map((d) => d.label), ["All", "Long", "Short", "Both"], "Direction is untouched");
});

test("a recorded FAIL verdict puts a read in Failed and nowhere else", () => {
  assert.equal(statusOf(row("x", "testing", "FAIL")), "failed");
  assert.equal(statusOf(row("x", "lead", "FAIL")), "failed");
  assert.equal(statusOf(row("x", "cleared", "PASS")), "cleared");
  assert.equal(statusOf(row("x", "lead", "RESET")), "lead", "a reset run is not a fail");
  assert.equal(statusOf(row("x", "archived")), null);
  assert.equal(statusOf(null), null);
  assert.deepEqual(filterByStatus(ROWS, "testing").map((r) => r.axis), [SHORT, "unregistered_a"], "the FAIL row is not also Testing");
});

test("each Status bucket keeps its rows in the order given; All and unknown ids drop nothing", () => {
  assert.deepEqual(filterByStatus(ROWS, "cleared").map((r) => r.axis), ["unregistered_b"]);
  assert.deepEqual(filterByStatus(ROWS, "lead").map((r) => r.axis), [LONG]);
  assert.deepEqual(filterByStatus(ROWS, "failed").map((r) => r.axis), [BOTH]);
  assert.deepEqual(filterByStatus(ROWS, "all"), ROWS);
  assert.deepEqual(filterByStatus(ROWS, "nonsense"), ROWS);
  assert.deepEqual(filterByStatus(ROWS), ROWS);
  assert.deepEqual(filterByStatus(null, "lead"), []);
  assert.deepEqual(filterByStatus(ROWS.slice().reverse(), "testing").map((r) => r.axis), ["unregistered_a", SHORT], "never re-sorts");
});

test("Status and Direction combine: both drop rows, in either order, same answer", () => {
  for (const [st, dir, want] of [
    ["testing", "SHORT", [SHORT]], ["lead", "LONG", [LONG]], ["failed", "BOTH", [BOTH]],
    ["all", "LONG", [LONG]], ["testing", "all", [SHORT, "unregistered_a"]],
  ]) {
    const a = filterByStatus(filterByDirection(ROWS, dir), st).map((r) => r.axis);
    const b = filterByDirection(filterByStatus(ROWS, st), dir).map((r) => r.axis);
    assert.deepEqual(a, want, `${st} x ${dir}`);
    assert.deepEqual(b, want, `${dir} x ${st}`);
  }
  assert.ok([LONG, SHORT, BOTH].every(Boolean), "the registry has a LONG, a SHORT and a BOTH read");
});

test("0 matches: a combination with no rows is empty, and says why in plain words", () => {
  assert.deepEqual(filterByStatus(filterByDirection(ROWS, "SHORT"), "cleared"), []);
  assert.deepEqual(filterByStatus(ROWS.filter((r) => r.group !== "cleared"), "cleared"), [], "Cleared at 0");
  assert.equal(filterEmptyLine("cleared", "all"), "No read is at the Cleared stage right now.");
  assert.equal(filterEmptyLine("lead", "all"), "No read is at a Lead stage right now.");
  assert.equal(filterEmptyLine("testing", "all"), "No read is still testing right now.");
  assert.equal(filterEmptyLine("failed", "all"), "No read has a recorded FAIL verdict.");
  assert.equal(filterEmptyLine("all", "SHORT"), "No read trades that side.", "the old Direction line, word for word");
  assert.equal(filterEmptyLine("cleared", "SHORT"), "No read matches that stage on that side.");
  assert.equal(filterEmptyLine("all", "all"), "No reads to show.");
  assert.equal(filterEmptyLine(), "No reads to show.");
  for (const st of ["cleared", "lead", "testing", "failed"]) assert.doesNotMatch(filterEmptyLine(st, "all"), /\bproven\b|\bedge\b|guaranteed|\+EV/i, st);
});

test("countByStatus: the pill numbers, and they add up", () => {
  assert.deepEqual(countByStatus(ROWS), { all: 5, cleared: 1, lead: 1, testing: 2, failed: 1 });
  assert.deepEqual(countByStatus([]), { all: 0, cleared: 0, lead: 0, testing: 0, failed: 0 });
  assert.deepEqual(countByStatus(null), { all: 0, cleared: 0, lead: 0, testing: 0, failed: 0 });
  const c = countByStatus(ROWS);
  assert.equal(c.cleared + c.lead + c.testing + c.failed, c.all);
});

// The buckets are the status line's own: same fixture, the page's own counter.
const reg = (axis, stage, extra = {}) => ({ axis, stage, registeredAt: "2026-11-01T00:00:00Z", numbers: { events: 40, meanR: 0.1, beatsRandomPct: 70 }, failing: null, paperWallet: null, ...extra });
const axisRow = (name) => ({ name, label: name, oos: { since: "2026-11-01T00:00:00Z", r: { samples: 40, hitRate: 50, meanR: 0.1 }, random: { pooled: { pctBeaten: 70, randomMedianR: 0.05 } }, sides: {} } });
test("the pill numbers equal the status line's counts (statusCounts), FAIL verdict included", () => {
  const names = ["a_lead", "b_lead", "c_testing", "d_testing", "e_failed"];
  const sc = {
    axes: names.map(axisRow),
    pipeline: { reads: [reg("a_lead", "LEAD"), reg("b_lead", "PAPER"), reg("c_testing", "REGISTERED"), reg("d_testing", "REGISTERED"), reg("e_failed", "REGISTERED")] },
  };
  const judgments = { e_failed: { recorded: true, verdict: "FAIL" } };
  const rows = readTableRows(sc, { judgments });
  const line = statusCounts(boardGroups(sc.axes, sc.pipeline.reads, [], { judgments }), judgments);
  const n = countByStatus(rows);
  assert.equal(n.cleared, line.cleared);
  assert.equal(n.lead, line.lead);
  assert.equal(n.testing, line.testing);
  assert.equal(n.failed, line.failed ?? 0);
  assert.equal(n.failed, 1);
  assert.deepEqual(filterByStatus(sortRows(rows, "status", "desc"), "failed").map((r) => r.axis), ["e_failed"]);
});

test("the page wires it: Status beside Direction, both pills silver when on, a reset on the empty state, one table", () => {
  const ui = src("../pages/proof/ReadTable.tsx");
  assert.match(ui, /aria-label="Status"/);
  assert.match(ui, /aria-label="Direction"/);
  assert.match(ui, /STATUS_FILTERS\.map/);
  assert.match(ui, /DIRECTION_FILTERS\.map/);
  assert.match(ui, /className=\{on \? "nx-pill-silver" : "nx-btn"\}/, "active Status and Direction pills wear the silver pill");
  assert.match(ui, /filterByStatus\(filterByDirection\(sortRows\(base, sort\.key, sort\.dir\), direction\), status\)/);
  assert.match(ui, /filterEmptyLine\(status, direction\)/);
  assert.match(ui, /Show all reads/);
  assert.match(ui, /setStatus\("all"\); setDirection\("all"\)/, "the reset clears both");
  assert.match(ui, /className="nx-obsidian"/);
  assert.match(ui, /className="nx-sheen-panel"/);
  assert.equal((ui.match(/\{dirPills\}/g) || []).length, 2, "desktop toolbar + phone toolbar, as before");
  assert.equal(readDirection(LONG), "LONG");
});

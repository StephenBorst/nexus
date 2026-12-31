// Lab home's deep boards (app/lib/intelLenses.mjs): no chip strip; each board opens from the Wire or the market table.
// Run: node --test app/lib/intelLenses.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { INTEL_LENSES, BOARD_PILL_ORDER, BOARD_PILL_DEFAULT, boardPills, lensFromQuery, initialBoard, toggleBoard, boardById, boardsAt, closeTo, feeFirst, pillOf } from "./intelLenses.mjs";

const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("five boards, unique ids (old ?lens= links still land), each with a home", () => {
  assert.deepEqual(INTEL_LENSES.map((l) => l.id), ["news", "venues", "macro", "qsignals", "tape"]);
  for (const l of INTEL_LENSES) assert.ok(["wire", "table"].includes(l.home), l.id);
  assert.deepEqual(boardsAt("wire").map((l) => l.id), ["news", "macro"]);
});

test("four short pills, Every market first and the default; Exchanges and Q Signals open without one", () => {
  assert.deepEqual(boardPills().map((p) => p.label), ["Every market", "Snapshot", "Macro", "News"]);
  assert.equal(BOARD_PILL_DEFAULT, "table");
  assert.equal(BOARD_PILL_ORDER[0], BOARD_PILL_DEFAULT);
  assert.deepEqual([...BOARD_PILL_ORDER].sort(), ["table", ...INTEL_LENSES.map((l) => l.id).filter((id) => id !== "venues" && id !== "qsignals")].sort());
  assert.equal(pillOf("qsignals"), "macro", "opened from Macro, so Macro stays lit");
  assert.deepEqual([closeTo("qsignals"), closeTo("macro"), closeTo("tape")], ["macro", null, null]);
  const lab = src("../pages/lab/index.tsx");
  assert.ok(lab.includes("boardPills()") && lab.includes("deepBoard || BOARD_PILL_DEFAULT"), "the pill row and its default come from the registry");
});

test("a link opens a board; a plain visit opens none (the Wire leads)", () => {
  assert.equal(initialBoard("TAPE"), "tape");
  for (const old of ["funding", " Positioning ", "crowd"]) { assert.equal(initialBoard(old), "table", `?lens=${old} lands on Every market`); assert.equal(feeFirst(old), true, "biggest fee first"); }
  for (const old of ["calendar", "Catalysts", " forecast "]) assert.equal(initialBoard(old), "macro", `?lens=${old} lands on Macro`);
  assert.equal(initialBoard("qsignals"), "qsignals");
  assert.equal(feeFirst("tape") || feeFirst(null), false);
  assert.equal(initialBoard("constructor"), null);
  assert.equal(initialBoard(null), null);
  assert.equal(initialBoard("bogus"), null);
  assert.equal(lensFromQuery(undefined), null);
});

test("opening the open board closes it; another replaces it; an unknown id changes nothing", () => {
  assert.equal(toggleBoard(null, "news"), "news");
  assert.equal(toggleBoard("news", "news"), null);
  assert.equal(toggleBoard("news", "tape"), "tape");
  assert.equal(toggleBoard("news", "x"), "news");
  assert.equal(boardById("venues").label, "Exchanges");
});

test("no chip strip is left on Lab home; every board renders, and each opener lives at its home", () => {
  const lab = src("../pages/lab/index.tsx");
  assert.ok(!lab.includes("<IntelLenses"), "the strip is gone");
  for (const l of INTEL_LENSES) if (l.id !== "tape") assert.ok(lab.includes(`id === "${l.id}"`), `board ${l.id} rendered`);
  assert.ok(lab.includes("<MarketIntelView onClose="), "the market tape is the fallback render");
  const wire = src("../pages/lab/TheWire.tsx"), table = src("../pages/lab/MarketTable.tsx");
  assert.match(wire, /boardsAt\("wire"\)\.map/);           // every wire board gets an opener
  assert.match(wire, /onOpenBoard\("macro"\)/);          // and the week sits beside "Coming up"
  assert.doesNotMatch(table, /Full board →|aria-label="Close"|>Close</, "the pills above the table are the one way to a board; Every market has nothing to close");
});

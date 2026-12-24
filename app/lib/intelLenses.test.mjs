// Lab home's deep boards (app/lib/intelLenses.mjs): no chip strip; each board opens from the Wire or the market table.
// Run: node --test app/lib/intelLenses.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { INTEL_LENSES, BOARD_PILL_ORDER, BOARD_PILL_DEFAULT, boardPills, lensFromQuery, initialBoard, toggleBoard, boardById, boardsAt, boardForColumn } from "./intelLenses.mjs";
import { TABLE_COLUMNS } from "./marketTable.mjs";

const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("eight boards, unique ids (old ?lens= links still land), each with a home", () => {
  assert.deepEqual(INTEL_LENSES.map((l) => l.id), ["news", "crowd", "venues", "catalysts", "calendar", "forecast", "qsignals", "tape"]);
  for (const l of INTEL_LENSES) assert.ok(["wire", "table"].includes(l.home), l.id);
  assert.deepEqual(boardsAt("wire").map((l) => l.id), ["news", "catalysts", "calendar"]);
});

test("Market boards pills follow the trader flow, Every market first and the default; no id is lost", () => {
  assert.deepEqual(boardPills().map((p) => p.label), ["Every market", "Market snapshot", "Crowd", "Exchanges", "Q Signals", "News", "What could move prices", "Calendar", "Prediction bets"]);
  assert.equal(BOARD_PILL_DEFAULT, "table");
  assert.equal(BOARD_PILL_ORDER[0], BOARD_PILL_DEFAULT);
  assert.deepEqual([...BOARD_PILL_ORDER].sort(), ["table", ...INTEL_LENSES.map((l) => l.id)].sort(), "every board id still has a pill, plus the raw table");
  const lab = src("../pages/lab/index.tsx");
  assert.ok(lab.includes("boardPills()") && lab.includes("deepBoard || BOARD_PILL_DEFAULT"), "the pill row and its default come from the registry");
});

test("every column-backed board points at a real table column", () => {
  const cols = new Set(TABLE_COLUMNS.map((c) => c.id));
  for (const l of INTEL_LENSES.filter((x) => x.column)) assert.ok(cols.has(l.column), l.id);
  assert.equal(boardForColumn("funding").id, "crowd");
  assert.ok(boardsAt("table").some((l) => l.id === "venues"), "no column since 24h vol took the gap's place; still on the table's footer line");
  assert.equal(boardForColumn("news"), null);
});

test("a link opens a board; a plain visit opens none (the Wire leads)", () => {
  assert.equal(initialBoard("TAPE"), "tape");
  for (const old of ["funding", " Positioning ", "crowd"]) assert.equal(initialBoard(old), "crowd", `?lens=${old} lands on the merged board`);
  assert.equal(initialBoard("constructor"), null);
  assert.equal(initialBoard(null), null);
  assert.equal(initialBoard("bogus"), null);
  assert.equal(lensFromQuery(undefined), null);
});

test("opening the open board closes it; another replaces it; an unknown id changes nothing", () => {
  assert.equal(toggleBoard(null, "crowd"), "crowd");
  assert.equal(toggleBoard("crowd", "crowd"), null);
  assert.equal(toggleBoard("crowd", "tape"), "tape");
  assert.equal(toggleBoard("crowd", "x"), "crowd");
  assert.equal(boardById("venues").label, "Exchanges");
});

test("no chip strip is left on Lab home; every board renders, and each opener lives at its home", () => {
  const lab = src("../pages/lab/index.tsx");
  assert.ok(!lab.includes("<IntelLenses"), "the strip is gone");
  for (const l of INTEL_LENSES) if (l.id !== "tape") assert.ok(lab.includes(`id === "${l.id}"`), `board ${l.id} rendered`);
  assert.ok(lab.includes("<MarketIntelView onClose="), "the market tape is the fallback render");
  const wire = src("../pages/lab/TheWire.tsx"), table = src("../pages/lab/MarketTable.tsx");
  assert.match(wire, /boardsAt\("wire"\)\.map/);           // every wire board gets an opener
  assert.match(wire, /onOpenBoard\("calendar"\)/);          // and the week sits beside "Coming up"
  assert.match(table, /boardsAt\("table"\)/);
  assert.match(table, /boardForColumn\(/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { alertPrice } from "./priceAlerts.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const box = read("../components/PriceAlertsBox.tsx");
const view = read("../pages/lab/ThesisView.tsx");
const card = view.slice(view.indexOf("function ThesisCard("), view.indexOf("function ThesisAnalyticsSection("));

test("the in-app alert list prints a price with the shared formatter", () => {
  assert.match(box, /import \{ alertPrice,/);
  assert.doesNotMatch(box, /const money|toPrecision\(4\)/);
  assert.deepEqual([0.0037824, 0.02615, 0.001234, 2.2316, 2.5].map(alertPrice), ["$0.0037824", "$0.02615", "$0.001234", "$2.2316", "$2.50"]);
});

test("a saved call's card and actions are Obsidian Mercury", () => {
  assert.match(card, /className="nx-obsidian-card"/);
  assert.doesNotMatch(card, /\.\.\.navBtnStyle|■/);
  for (const label of ["Card", "Publish", "Automate", "Trade", "Remove"]) assert.match(card, new RegExp(label + "(</button>|\\s*\\n\\s*</button>)"));
});

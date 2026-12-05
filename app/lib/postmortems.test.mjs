import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve, dirname } from "node:path";
import { POSTMORTEM_DOCS, postmortemPath } from "./postmortems.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

test("every listed post-mortem page exists, at its own read's path", () => {
  for (const [axis, doc] of Object.entries(POSTMORTEM_DOCS)) {
    assert.equal(doc, postmortemPath(axis), `${axis}: the page sits at ${postmortemPath(axis)}`);
    assert.ok(existsSync(resolve(ROOT, doc)), `${axis}: ${doc} exists`);
  }
});

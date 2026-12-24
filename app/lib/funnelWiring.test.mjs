import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// The SDK fires place_order_success only from its own order form (useOrderEntry). A ticket of ours that posts /v1/order
// through useMutation must count its own accepted order: the Bracket Ticket didn't until 2026-12-24, so every first trade
// made in the Lab was missing from the funnel.
const APP = fileURLToPath(new URL("..", import.meta.url));
const read = (p) => readFileSync(join(APP, p), "utf8");
const COUNTS = ["hooks/useBracketExec.ts", "hooks/useSimpleOrders.ts"];
const NOT_AN_ENTRY = ["components/TimeStopReminder.tsx"]; // closes a position the Bracket Ticket opened and counted

test("every screen of ours that can open a perp position reports its first order", () => {
  const posts = readdirSync(APP, { recursive: true }).map((f) => String(f).replaceAll("\\", "/")).filter((f) => /\.tsx?$/.test(f) && /useMutation\("\/v1\/order", "POST"\)/.test(read(f)));
  assert.deepEqual(posts.sort(), [...COUNTS, ...NOT_AN_ENTRY].sort(), "a new order screen: count its order, then list it here");
  for (const f of COUNTS) assert.match(read(f), /trackFunnel\("first_order_submitted", "perp"\)/, f);
});

test("the Bracket Ticket counts its entry once Orderly took it, and never its close", () => {
  const src = read("hooks/useBracketExec.ts");
  assert.match(src, /if \(reply\?\.success === true\) trackFunnel\("first_order_submitted", "perp"\)/);
  assert.equal(src.match(/trackFunnel\(/g).length, 1);
  assert.equal(src.match(/\.then\(counted\)/g).length, 1, "the entry only");
});

test("a phone linked by QR code counts as connected and enabled", () => {
  assert.match(read("components/FunnelTracker.tsx"), /const linked = acct\.status === AccountStatusEnum\.EnableTradingWithoutConnected;\s*const connected = !!acct\.address \|\| linked;/);
});

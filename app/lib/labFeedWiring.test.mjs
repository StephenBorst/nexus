// The Lab's Runs mode reads through ONE feed (Live Spine phase 1, app/lib/labFeed.mjs). Run: node --test app/lib/labFeedWiring.test.mjs
// A component that goes back to its own sharedJson + setInterval polls in a hidden tab, skips the refresh on return and
// shows no source age: this fails first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const RUNS = ["app/pages/lab/TheWire.tsx", "app/pages/lab/HeroTable.tsx", "app/pages/lab/LabStatusBar.tsx",
  "app/pages/lab/RegimeLine.tsx", "app/pages/lab/PaperToasts.tsx"];

test("the Runs components read through useFeed, never their own polling", () => {
  for (const f of RUNS) {
    const src = read(f);
    assert.match(src, /from "@\/hooks\/useLabFeed"/, `${f} imports the feed`);
    assert.doesNotMatch(src, /sharedJson\(/, `${f} has no private sharedJson read`);
    assert.doesNotMatch(src, /setInterval\(\s*load/, `${f} has no polling loop of its own`);
  }
});

test("saved copies go through the feed, which marks them as copies", () => {
  for (const f of ["app/pages/lab/TheWire.tsx", "app/pages/lab/HeroTable.tsx"]) {
    const src = read(f);
    assert.doesNotMatch(src, /readLastCopy|writeLastCopy/, `${f} doesn't draw a copy behind the feed's back`);
    assert.match(src, /copyKey: LAST_KEY/, `${f} keeps its saved copy key`);
  }
});

test("the app's resume reconnect wakes the feed", () => {
  const src = read("app/hooks/useAppResumeReconnect.ts");
  assert.match(src, /import \{ wakeLabFeed \} from "@\/hooks\/useLabFeed"/);
  assert.match(src, /wakeLabFeed\(\);/);
});

test("the feed listens for every way a page comes back", () => {
  const src = read("app/hooks/useLabFeed.ts");
  for (const ev of ['"visibilitychange"', '"resume"', '"pageshow"', '"online"']) assert.ok(src.includes(ev), `listens for ${ev}`);
});

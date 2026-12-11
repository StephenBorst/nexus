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

// ── Spine S2 (borst 2026-12-11): the coin paper card, the drawer's Inspector, the raw market table and /proof ──────────
const S2 = ["app/components/CoinPaperRuns.tsx", "app/components/InspectorSections.tsx", "app/pages/lab/MarketTable.tsx",
  "app/pages/proof/index.tsx", "app/pages/proof/Graveyard.tsx", "app/pages/proof/CarrySleeve.tsx",
  "app/hooks/usePaperJudgments.ts", "app/hooks/usePaperCounts.ts"];

test("S2: the moved surfaces read through the feed: no private read, no timer of their own", () => {
  for (const f of S2) {
    const src = read(f);
    assert.match(src, /from "@\/hooks\/useLabFeed"/, `${f} imports the feed`);
    assert.doesNotMatch(src, /sharedJson/, `${f} has no private sharedJson read`);
    assert.doesNotMatch(src, /setInterval\(/, `${f} runs no timer of its own (the feed's timer pauses in a hidden tab)`);
    assert.doesNotMatch(src, /readLastCopy|writeLastCopy/, `${f} draws no copy behind the feed's back`);
  }
  // /proof's eight boards used to be eight bare fetches in one load()
  const proof = read("app/pages/proof/index.tsx");
  assert.doesNotMatch(proof, /const load = useCallback/);
  for (const path of ["theses/leaderboard", "agents/leaderboard", "arena/agents", "desks", "calls/pulse", "agents/ledger", "theses/proof-of-edge"]) {
    assert.match(proof, new RegExp(`useFeed<[^>]*>\\(\`\\$\\{API\\}/${path}\``), `/proof reads ${path} through the feed`);
  }
  assert.match(proof, /useFeed<Scorecard>\(BOARD_URL, \{[^}]*copyKey: BOARD_COPY[^}]*stamp: boardStamp/, "the scoreboard draws its saved copy, aged by its own asOf");
});

test("S2: one URL, one saved copy and one check per board, from feedSources", () => {
  for (const f of ["app/components/CoinPaperRuns.tsx", "app/pages/lab/TheWire.tsx", "app/pages/lab/LabStatusBar.tsx", "app/pages/lab/PaperToasts.tsx"]) {
    assert.match(read(f), /import \{[^}]*WIRE_URL[^}]*\} from "@\/lib\/feedSources\.mjs"/, `${f} reads the Wire from feedSources`);
  }
  for (const f of ["app/components/InspectorSections.tsx", "app/pages/lab/MarketTable.tsx", "app/pages/lab/HeroTable.tsx"]) {
    const src = read(f);
    assert.match(src, /import \{[^}]*TABLE_URL[^}]*\} from "@\/lib\/feedSources\.mjs"/, `${f} reads the table from feedSources`);
    assert.doesNotMatch(src, /"https:\/\/og\.nexustradinglabs\.com\/intel\/table"/, `${f} has no private copy of the URL`);
  }
  assert.match(read("app/pages/lab/MarketTable.tsx"), /copyKey: TABLE_COPY/);
  assert.match(read("app/components/InspectorSections.tsx"), /copyKey: TABLE_COPY/);
  assert.match(read("app/pages/lab/HeroTable.tsx"), /const LAST_KEY = TABLE_COPY;/, "the Hero Table and the raw table keep ONE saved table");
  assert.match(read("app/pages/proof/Graveyard.tsx"), /useFeed<Board>\(BOARD_URL/);
});

test("S2: every moved surface says its age and its unread state in words", () => {
  for (const f of ["app/components/CoinPaperRuns.tsx", "app/components/InspectorSections.tsx", "app/pages/lab/MarketTable.tsx",
    "app/pages/proof/index.tsx", "app/pages/proof/Graveyard.tsx", "app/pages/proof/CarrySleeve.tsx"]) {
    assert.match(read(f), /<FeedAgeLine /, `${f} shows the data's age`);
  }
  const proof = read("app/pages/proof/index.tsx");
  for (const name of ["callers", "engineRecs", "agents", "arena", "desks"]) {
    assert.match(proof, new RegExp(`${name} === undefined \\? empty\\("loading…"\\) : ${name} === null \\? empty\\(UNREAD_LINE\\)`),
      `/proof's ${name}: an unread board is said, never shown as "none yet"`);
  }
  assert.match(proof, /proofUnread && empty\(UNREAD_LINE\)/);
  assert.match(read("app/pages/proof/CarrySleeve.tsx"), /Couldn’t read the carry record right now/, "the carry sleeve says it's unread instead of vanishing");
  assert.match(read("app/pages/lab/MarketTable.tsx"), /Couldn’t load the market table right now/);
  assert.match(read("app/components/InspectorSections.tsx"), /Couldn’t read the market table right now/, "the Inspector tells an unread table from a coin that isn't on it");
  const line = read("app/components/FeedAgeLine.tsx");
  assert.match(line, /feedAge|useFeedAge/);
  assert.match(line, /role="status"/);
});

test("S2: the age clock fetches nothing and stops in a hidden tab", () => {
  const src = read("app/hooks/useLabFeed.ts");
  const clock = src.slice(src.indexOf("export function useNow"), src.indexOf("export function useFeedAge"));
  assert.ok(clock.length > 0, "useNow exists");
  assert.doesNotMatch(clock, /fetch\(|refresh\(|watch\(/, "the clock moves words, never data");
  assert.match(clock, /visibilityState !== "hidden"/);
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

// ── Spine S3 (borst 2026-12-11): the last one-off loaders read ONE snapshot (GET /lab/snapshot) through the feed ──────
const S3_FILES = ["app/pages/lab/StrategyShelf.tsx", "app/components/ReadBlock.tsx", "app/pages/lab/AgentShowcase.tsx"];

test("S3: the Shelf, the read block and the agent preview read the Lab snapshot, nothing of their own", () => {
  for (const f of S3_FILES) {
    const src = read(f);
    assert.match(src, /useLabSnapshot\(\)/, `${f} reads the snapshot`);
    assert.doesNotMatch(src, /sharedJson|setInterval|fetch\(|lastCopy|og\.nexustradinglabs\.com/, `${f}: no loader or URL of its own`);
  }
  const hook = read("app/hooks/useLabSnapshot.ts");
  assert.match(hook, /useFeed<Snapshot>\(SNAPSHOT_URL, \{ everyMs: SNAPSHOT_EVERY_MS, valid, request, merge \}\)/, "one feed entry, the conditional protocol");
  assert.match(read("app/lib/feedSources.mjs"), /export const SNAPSHOT_URL = `\$\{API\}\/lab\/snapshot`;/);
});

test("S3: an unread part is said in words on each surface, never 'no paper run' or 0", () => {
  const shelf = read("app/pages/lab/StrategyShelf.tsx");
  assert.match(shelf, /const run = runs === null \? \{ unread: true \} : runs\[r\.id\];/);
  assert.match(shelf, /couldn’t refresh just now: this is the last read/);
  assert.match(shelf, /<FeedAgeLine entry=\{entry\}/);
  const preview = read("app/pages/lab/AgentShowcase.tsx");
  assert.match(preview, /haltLine\(part\("halt"\)/, "an unread switch = haltLine's 'status unread right now'");
  assert.match(preview, /liveLine\(part\("live"\)/);
  assert.match(preview, /<FeedAgeLine entry=\{entry\}/);
  const block = read("app/components/ReadBlock.tsx");
  assert.match(block, /part\(JUDGE_PREFIX \+ read\) \?\? null/, "a judgment the snapshot didn't carry is unread, never a made-up 'no judgment'");
});

test("S3: the worker serves the snapshot in-process and the route is in the inventory", () => {
  const index = read("workers/nexus-lab-api/index.js");
  assert.match(index, /handleLabSnapshot\(parts, request, env, \{/);
  assert.ok(index.indexOf("handleLabSnapshot(parts") < index.indexOf("handleLab(parts") || !index.includes("handleLab(parts"), "before the /lab/:wallet routes");
  const inv = JSON.parse(read("tools/routes/routeInventory.json"));
  assert.ok(JSON.stringify(inv).includes('parts[0] === \\"lab\\" && parts[1] === \\"snapshot\\" && parts.length === 2'), "the route is pinned");
});

// OKX open interest joins on the bar's CLOSE, everywhere. Run: node --test app/lib/okxOiTime.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { okxOiAsOf, okxOiKnownAt, OKX_OI_BAR_MS } from "./okxOiTime.mjs";
import { okxOiByHour } from "../../workers/nexus-lab-api/explorerReads.mjs";

const H = 3600_000, T0 = 1_798_002_000_000; // on the hour
const rows = Array.from({ length: 48 }, (_, i) => ({ t: T0 + i * H, coin: 100 + i, usd: 5000 + i }));

test("a bar can't be read before it closes", () => {
  assert.equal(T0 % H, 0);
  assert.equal(OKX_OI_BAR_MS, H);
  assert.equal(okxOiKnownAt(rows[5]), rows[6].t);
  assert.equal(okxOiAsOf(rows, rows[5].t).coin, 104, "at 5's open the newest reading is bar 4");
  assert.equal(okxOiAsOf(rows, rows[6].t - 1).coin, 104, "1 ms before 5 closes, still bar 4");
  assert.deepEqual(okxOiAsOf(rows, rows[6].t), { t: rows[5].t, coin: 105, usd: 5005, knownAt: rows[6].t });
  assert.equal(okxOiAsOf(rows, T0 + H - 1), null, "nothing has closed yet");
});

test("no look-ahead: changing every bar still open at a moment changes nothing read at that moment", () => {
  for (let m = 0; m <= 48 * 60; m += 7) {
    const at = T0 + m * 60_000, seen = okxOiAsOf(rows, at);
    const future = rows.map((r) => (r.t + H > at ? { ...r, coin: r.coin * 9, usd: 1 } : r));
    assert.deepEqual(okxOiAsOf(future, at), seen);
    assert.deepEqual(okxOiAsOf(rows.filter((r) => r.t + H <= at), at), seen);
  }
});

test("late, empty and malformed rows are never a reading; order doesn't matter", () => {
  const odd = [{ t: T0 + 3 * H, coin: 9, usd: 1, late: true }, { t: T0 + 2 * H, coin: 0, usd: 1 }, null, { coin: 5 }, rows[1], rows[0]];
  assert.equal(okxOiAsOf(odd, T0 + 40 * H).coin, 101);
  for (const none of [null, undefined, []]) assert.equal(okxOiAsOf(none, T0), null);
});

test("the registered reads' hour map says the same hour as this helper, row by row", () => {
  const map = okxOiByHour([...rows, { t: T0 + 60 * H, coin: 7, late: true }]);
  assert.equal(map.size, rows.length);
  for (const r of rows) {
    assert.equal(map.get(okxOiKnownAt(r) / H), r.coin);
    assert.equal(map.get(okxOiKnownAt(r) / H), okxOiAsOf(rows, okxOiKnownAt(r)).coin);
  }
});

// Files that name the series but hand the rows on (or write them) without reading a value at a time.
const HANDS_ON = {
  "app/lib/readFingerprints.mjs": "a comment",
  "workers/nexus-lab-api/okxOi.mjs": "the recorder: writes the rows and serves them as stored, `t` explained in the reply",
  "workers/nexus-lab-api/globalPositioning.mjs": "serves the rows as stored, `t` explained in the reply",
  "workers/nexus-lab-api/routes-flow.mjs": "loads the series for the Flow Map, which places it on the close (flowMap.mjs okxLine)",
  "workers/nexus-lab-api/registeredReadLive.mjs": "loads the series for the registered reads",
  "workers/nexus-lab-api/axisbt.mjs": "passes the series to the registered reads",
  "workers/nexus-lab-api/index.js": "loads the series for the scoreboard",
  "workers/nexus-lab-api/readFingerprint.mjs": "makes a seeded series for the fingerprints",
  "tools/explorers/powerCheck.mjs": "loads a saved series for the registered reads",
  "tools/perf/scoreboardCpu.mjs": "loads a saved series for the timing run",
  "tools/backtest/exitStudy.mjs": "loads a saved series for the registered reads",
};
const USES_CLOSE = /\b(okxOiByHour|okxOiKnownAt|okxOiAsOf)\s*\(/;

test("a new file that touches OKX open interest reads it on the close, or says here why it doesn't read it", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url)), found = [];
  const walk = (dir) => {
    for (const name of readdirSync(join(root, dir))) {
      const p = `${dir}/${name}`;
      if (name === "node_modules") continue;
      if (statSync(join(root, p)).isDirectory()) walk(p);
      else if (/\.(m?js|tsx?)$/.test(name) && !/\.test\.mjs$/.test(name)) {
        const src = readFileSync(join(root, p), "utf8");
        if (/okxoi:hist|okxOiKey\(|okxOiHist/.test(src)) found.push([p, USES_CLOSE.test(src)]);
      }
    }
  };
  for (const dir of ["app", "workers", "tools"]) walk(dir);
  const unsafe = found.filter(([p, ok]) => !ok && !HANDS_ON[p]).map(([p]) => p);
  assert.deepEqual(unsafe, [], "join OKX open interest with okxOiAsOf / okxOiKnownAt (okxOiTime.mjs): `t` is the bar's OPEN");
  const names = new Set(found.map(([p]) => p));
  assert.deepEqual(Object.keys(HANDS_ON).filter((p) => !names.has(p)), [], "gone from the code: take it off the list");
});

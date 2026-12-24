// Open interest by venue: the rules (app/lib/oiVenues.mjs) and the route. Fake KV; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handleOiVenues, oiVenuesKey } from "./routes-oivenues.mjs";
import { GPOS_COINS, GPOS_STATE_KEY, STALE_MS, hlKey } from "./globalPositioning.mjs";
import { okxOiKey } from "./okxOi.mjs";
import { chunkOf } from "./histArchive.mjs";
import { oiVenueView, venueReading, OI_VENUE_COINS, OI_STALE_MS } from "../../app/lib/oiVenues.mjs";
import { oiVenuesOk } from "../../app/lib/feedSources.mjs";

const H = 3600_000, NOW = Date.UTC(2026, 11, 24, 12, 20), TOP = Date.UTC(2026, 11, 24, 12);
/** n hourly readings ending `ago` hours back; `coins(i)` = i hours before the newest. */
const hours = (n, coins = () => 100, ago = 0) => Array.from({ length: n }, (_, i) => ({ at: TOP - (ago + i) * H + 60_000, coins: coins(i), usd: coins(i) * 50_000 })).reverse();
const cellOf = (rows, now = NOW) => { const v = oiVenueView({ venues: { orderly: venueReading(rows, now), hyperliquid: { unread: true }, okx: { unread: true } } }, now); return [v.cells[0].usd, v.cells[0].change, v.cells[0].age]; };

test("— until 24 hourly readings are logged, then the change; never 0% or NaN for a day we don't have", () => {
  for (const n of [1, 2, 12, 23]) assert.deepEqual(cellOf(hours(n, (i) => 200 - i)), ["$10.0M", "—", null], `${n} readings`);
  assert.equal(cellOf(hours(24, (i) => (i === 23 ? 160 : 200)))[1], "+25.0%");
  assert.equal(cellOf(hours(30, (i) => (i >= 24 ? 250 : 200)))[1], "−20.0%");
  assert.equal(cellOf(hours(30))[1], "0.0%", "a day that really didn't move says so");
  assert.equal(cellOf(hours(30, (i) => (i >= 24 ? 100.01 : 100)))[1], "0.0%", "no signed zero");
  for (const rows of [[], [{ at: TOP, coins: 0, usd: 0 }], [{ at: TOP, coins: NaN, usd: NaN }], [null]]) assert.deepEqual(cellOf(rows), ["—", "—", null]);
  const zeroBase = hours(25); zeroBase[0].coins = 0; zeroBase[1].coins = 0;
  assert.equal(cellOf(zeroBase)[1], "—", "a zero a day back is no reading, never a division by it");
});

test("a missed tick: the hour beside it stands in; the change is in coins; the first reading in an hour is kept", () => {
  const gap = hours(26, (i) => (i === 25 ? 80 : 100)).filter((r) => r.at !== TOP - 24 * H + 60_000);
  assert.equal(cellOf(gap)[1], "+25.0%");
  assert.equal(cellOf(gap.filter((r) => r.at > TOP - 22 * H))[1], "—", "nothing near a day back");
  const dear = hours(25).map((r, i) => ({ ...r, usd: r.usd * (1 + i / 10) }));
  assert.equal(cellOf(dear)[1], "0.0%", "a price move alone is no change");
  assert.equal(cellOf([...hours(25), { at: TOP + 10 * 60_000, coins: 999, usd: 999 }])[0], "$5.0M");
  assert.equal(cellOf([...hours(25), { at: NOW + H, coins: 999, usd: 999 }])[0], "$5.0M", "a row from the future is dropped");
});

test("a venue that misses ticks shows its last number with its age, and no change; one late hour is not stale", () => {
  assert.deepEqual(cellOf(hours(30, undefined, 1)), ["$5.0M", "0.0%", null], "1h19m old");
  assert.deepEqual(cellOf(hours(30, undefined, 3)), ["$5.0M", "—", "3h old"]);
  assert.deepEqual(cellOf(hours(30, undefined, 75)), ["$5.0M", "—", "3d old"]);
  assert.equal(OI_STALE_MS, STALE_MS, "one meaning of stale");
});

test("the line under the cells: reading, unread and still building are three different things", () => {
  const ok = venueReading(hours(30), NOW), one = venueReading(hours(1), NOW);
  assert.equal(oiVenueView(undefined, NOW).note, "Reading…");
  assert.match(oiVenueView(null, NOW).note, /^Unread right now\. It retries/);
  assert.equal(oiVenueView({ venues: { orderly: ok, hyperliquid: ok, okx: { unread: true } } }, NOW).note, "Unread right now: OKX.");
  assert.equal(oiVenueView({ venues: { orderly: ok, hyperliquid: one, okx: ok } }, NOW).note, "24h needs a day of hourly readings: Hyperliquid 1 of 24.");
  assert.match(oiVenueView({ venues: { orderly: ok, hyperliquid: ok, okx: ok } }, NOW).note, /in coins/);
  for (const d of [undefined, null, {}, { venues: {} }]) assert.ok(oiVenueView(d, NOW).cells.every((c) => c.usd === "—" && c.change === "—"));
});

const kv = () => { const m = new Map(), puts = []; return { m, puts, fail: () => false, async get(k) { if (this.fail(k)) throw new Error("kv 500"); return m.get(k) ?? null; }, async put(k, v) { puts.push(k); m.set(k, v); }, async delete(k) { m.delete(k); } }; };
function envOf(hl = 1) {
  const env = { NEXUS_AGENT: kv(), LAB_STORE: kv() }, id = chunkOf(TOP), set = (k, v) => env.NEXUS_AGENT.m.set(k, JSON.stringify(v));
  const rows = hours(hl, () => 49_000).map((r) => ({ t: r.at, oi: r.coins, mark: 47_000, funding: 0, premium: null, vol: null }));
  set("oi:hist:PERP_BTC_USDC", hours(48, (i) => (i >= 24 ? 200 : 210)).map((r) => ({ t: r.at, price: 47_000, oi: r.coins, funding: 0 })));
  set(okxOiKey("BTC"), Array.from({ length: 40 }, (_, i) => ({ t: TOP - (40 - i) * H, coin: 32_000, usd: 1_541_000_000 }))); // newest bar opened 11:00, known 12:00
  set(hlKey("BTC", id), rows);
  set(GPOS_STATE_KEY, { at: TOP, hl: { doneHour: 0, error: null, unlisted: [], coins: { BTC: { chunks: { [id]: rows.length }, last: rows.at(-1) } } }, okxFunding: {} });
  return env;
}
const ask = async (env, coin = "BTC", now = NOW) => { const r = await handleOiVenues(["intel", "oi-venues", coin], new Request("https://og.nexustradinglabs.com/"), env, { now }); return { status: r.status, body: await r.json() }; };

test("the route: three recorded series side by side, OKX aged from when its bar closed; stored once, no series written", async () => {
  const env = envOf(), { status, body } = await ask(env, "btc");
  assert.equal(status, 200); assert.ok(oiVenuesOk(body));
  assert.deepEqual(oiVenueView(body, NOW).cells.map((c) => [c.name, c.usd, c.change, c.age]), [["Orderly", "$9.9M", "+5.0%", null], ["Hyperliquid", "$2.3B", "—", null], ["OKX", "$1.5B", "0.0%", null]]);
  assert.equal(body.venues.okx.at, TOP);
  assert.deepEqual([env.LAB_STORE.puts, env.NEXUS_AGENT.puts], [[oiVenuesKey("BTC")], []]);
  assert.equal(oiVenueView((await ask(envOf(24))).body, NOW).cells[1].change, "0.0%", "Hyperliquid's 24th reading");
  // The stored copy keeps ageing on screen: five hours on, the same reply says so.
  assert.deepEqual(oiVenueView(body, NOW + 5 * H).cells.map((c) => [c.change, c.age]), [["—", "5h old"], ["—", "5h old"], ["—", "5h old"]]);
});

test("one venue unread never hides the others and is never stored; an unrecorded coin is a 404", async () => {
  const env = envOf(); env.NEXUS_AGENT.fail = (k) => k.startsWith("gpos:");
  const { body } = await ask(env);
  assert.deepEqual([body.venues.hyperliquid, body.venues.orderly.unread, env.LAB_STORE.puts], [{ unread: true }, undefined, []]);
  assert.equal((await ask(envOf(), "NOPE")).status, 404);
  assert.equal(await handleOiVenues(["intel", "oi-venues"], new Request("https://x.y/"), env), null);
  assert.deepEqual([...OI_VENUE_COINS].sort(), [...GPOS_COINS].sort());
});

test("on screen: in the coin panel, ink only, formats nothing", () => {
  const ui = readFileSync(new URL("../../app/components/OiVenues.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(ui, /C\.(pos|neg)|toFixed|Math\./);
  assert.match(readFileSync(new URL("../../app/components/MarketDrawer.tsx", import.meta.url), "utf8"), /<CoinPaperHistory[^>]*\/>\s*<OiVenues coin=\{coin\} \/>/);
});

// The paper verdict share card (routes-verdictshare.mjs): reads only the stored judgment, strictly (a store hiccup =
// unread, never "not judged yet"); registered reads only; brand colours, no green/red; the page forwards to the run.
import test from "node:test";
import assert from "node:assert/strict";
import { BRAND } from "../../app/lib/brand.mjs";
import { verdictCard } from "../../app/lib/verdictCard.mjs";
import { fixture } from "../../app/lib/verdictCard.fixture.mjs";
import { handleVerdictShare, buildVerdictCardSvg, readName } from "./routes-verdictshare.mjs";

const READ = "funding_basis_split";
const ALLOWED = new Set(Object.values(BRAND).map((c) => c.toLowerCase()));
const colours = (svg) => [...svg.matchAll(/#[0-9a-fA-F]{6}\b/g)].map((m) => m[0].toLowerCase());
const kvWith = (stored, { fail = 0 } = {}) => {
  let calls = 0;
  return { calls: () => calls, get: async (k) => { calls++; if (calls <= fail) throw new Error("kv down"); return k === `pjudge:${READ}` && stored ? JSON.stringify(stored) : null; } };
};
const env = (kv) => ({ LAB_STORE: kv });
const req = (p, init) => new Request(`https://og.test${p}`, init);
const go = (p, e, deps = {}) => handleVerdictShare(new URL(p, "https://og.test").pathname.split("/").filter(Boolean), req(p), e, { cache: null, ...deps });
const words = (svg) => [...svg.matchAll(/>([^<]+)</g)].map((m) => m[1]).join(" ");

test("the card: brand colours only, no green/red, the bone top rule, every state", () => {
  const states = [
    verdictCard({ ...fixture(), recorded: true }, { read: READ, name: readName(READ) }),
    verdictCard({ ...fixture({ verdict: "PASS", wins: 20, randomCheck: { verdict: "BEAT", pctBeaten: 92, usable: 300 } }) }, { read: READ, name: readName(READ) }),
    verdictCard({ recorded: true, verdict: "RESET", target: 30 }, { read: READ, name: readName(READ) }),
    verdictCard({ recorded: false }, { read: READ, name: readName(READ) }),
    verdictCard(null, { read: READ, name: readName(READ) }),
  ];
  for (const c of states) {
    const svg = buildVerdictCardSvg(c);
    for (const col of colours(svg)) assert.ok(ALLOWED.has(col), `colour ${col} is not in brand.mjs`);
    assert.ok(!colours(svg).includes(BRAND.win.toLowerCase()) && !colours(svg).includes(BRAND.loss.toLowerCase()), "a verdict is not P&L: no green/red");
    assert.match(svg, new RegExp(`height="3" fill="${BRAND.brand}"`));
    assert.match(svg, /Funding and basis disagree: follow the basis/, "the board's public name");
    assert.doesNotMatch(words(svg), /CLEARED|proven|\bedge\b/);
  }
  assert.match(buildVerdictCardSvg(states[0]), />FAIL</);
  assert.match(buildVerdictCardSvg(states[3]), /NOT JUDGED YET/);
  assert.match(buildVerdictCardSvg(states[4]), /UNREAD[\s\S]*Nothing is claimed here/);
  assert.doesNotMatch(buildVerdictCardSvg(states[4]), /bps/);
});

test("the share page: the versioned card, the verdict in its meta, forwards people to the paper run page", async () => {
  const res = await go(`/share/verdict/${READ}`, env(kvWith(fixture())));
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(html, /twitter:card" content="summary_large_image"/);
  assert.match(html, new RegExp(`og:image" content="https://og\\.nexustradinglabs\\.com/og/verdict/${READ}\\.png\\?v=[0-9a-z]+"`));
  assert.match(html, /<title>Paper verdict: FAIL · Funding and basis disagree: follow the basis<\/title>/);
  assert.match(html, new RegExp(`location\\.replace\\("https://trade\\.nexustradinglabs\\.com/proof/paper/${READ}"\\)`));
});

test("registered reads only; other paths fall through; writes are refused", async () => {
  assert.equal((await go("/share/verdict/not_a_read", env(kvWith(fixture())))).status, 404);
  assert.equal((await go("/og/verdict/not_a_read.png", env(kvWith(fixture())))).status, 404);
  assert.equal(await go("/share/record", env(kvWith(null))), null);
  assert.equal(await go(`/share/verdict/${READ}/x`, env(kvWith(null))), null);
  const post = await handleVerdictShare(["share", "verdict", READ], req(`/share/verdict/${READ}`, { method: "POST" }), env(kvWith(null)), { cache: null });
  assert.equal(post.status, 405);
});

test("strict read: absent = not judged yet; a failed get retried once; still failing = unread, never 'not judged'", async () => {
  const svg = async (kv) => (await (await go(`/og/verdict/${READ}`, env(kv))).text());
  assert.match(await svg(kvWith(null)), /NOT JUDGED YET/);
  const once = kvWith(fixture(), { fail: 1 });
  assert.match(await svg(once), />FAIL</); assert.equal(once.calls(), 2);
  assert.match(await svg(kvWith(fixture(), { fail: 5 })), /UNREAD/);
  const corrupt = { get: async () => "{not json" };
  assert.match(await svg(corrupt), /UNREAD/);
});

test("png renders through the injected renderer; a failed render falls back to the SVG", async () => {
  const png = await go(`/og/verdict/${READ}.png?v=1`, env(kvWith(fixture())), { renderPng: async (s) => new TextEncoder().encode(s.slice(0, 4)) });
  assert.equal(png.headers.get("Content-Type"), "image/png");
  assert.match(png.headers.get("Cache-Control"), /max-age=86400/, "a recorded verdict is final");
  const notYet = await go(`/og/verdict/${READ}.png?v=1`, env(kvWith(null)), { renderPng: async () => new Uint8Array([1]) });
  assert.match(notYet.headers.get("Cache-Control"), /max-age=300/, "a card that can still change turns over");
  const broke = await go(`/og/verdict/${READ}.png`, env(kvWith(fixture())), { renderPng: async () => { throw new Error("no wasm"); } });
  assert.equal(broke.headers.get("Content-Type"), "image/svg+xml");
});

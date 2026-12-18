// lab-api's CORS answers our own origins, the Pages project's production alias and its PR previews
// (pr-<n>.nexus-trading-lab.pages.dev, deployed by .github/workflows/pr-checks.yml). Before 2026-12-18 a
// preview got the production origin back and the browser refused every read. Anything else still gets the
// production origin (never "*", never an echo of a look-alike).
import test from "node:test";
import assert from "node:assert/strict";
import { cors, originAllowed, ALLOWED_ORIGINS, PAGES_HOST } from "./shared.mjs";
import { keyProxyOriginOk } from "./keyProxy.mjs";

const req = (origin) => new Request("https://og.nexustradinglabs.com/intel/wire", { headers: origin ? { Origin: origin } : {} });
const PROD = "https://trade.nexustradinglabs.com";

const GOOD = [PROD, "http://localhost:5173", `https://${PAGES_HOST}`, `https://pr-742.${PAGES_HOST}`, `https://3f9c1a2b.${PAGES_HOST}`];
const BAD = ["", null, "*", "null", "https://evil.com", `https://evil${PAGES_HOST}`, `https://${PAGES_HOST}.evil.com`,
  `http://pr-1.${PAGES_HOST}`, `https://pr-1.${PAGES_HOST}:8443`, `https://pr-1.${PAGES_HOST}/`, `https://x@pr-1.${PAGES_HOST}`,
  "https://other-project.pages.dev", "https://trade.nexustradinglabs.com.evil.com", "not a url"];

test("originAllowed: ours pass, look-alikes fail", () => {
  for (const o of GOOD) assert.equal(originAllowed(o), true, o);
  for (const o of BAD) assert.equal(originAllowed(o), false, String(o));
});

test("cors echoes an allowed origin (previews included), else the production origin", () => {
  for (const o of GOOD) assert.equal(cors(req(o))["Access-Control-Allow-Origin"], o, o);
  for (const o of BAD.filter((o) => typeof o === "string" && o)) assert.equal(cors(req(o))["Access-Control-Allow-Origin"], PROD, o);
  assert.equal(cors(req(null))["Access-Control-Allow-Origin"], PROD);
  assert.equal(ALLOWED_ORIGINS[0], PROD, "the fallback stays production");
});

test("the key proxies use the same rule", () => {
  for (const o of [...GOOD, ...BAD]) assert.equal(keyProxyOriginOk(o), originAllowed(o), String(o));
});

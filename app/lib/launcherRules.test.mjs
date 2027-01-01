import test from "node:test";
import assert from "node:assert/strict";
import { launcherPlacement } from "./launcherRules.mjs";

test("desktop keeps the floating orb on every page", () => {
  for (const pathname of ["/", "/feed", "/proof", "/perp", "/perp/PERP_BTC_USDC"]) {
    assert.equal(launcherPlacement({ pathname, isMobile: false }), "orb", pathname);
  }
});

test("phone hides the launcher on Trade", () => {
  assert.equal(launcherPlacement({ pathname: "/perp", isMobile: true }), "hidden");
  assert.equal(launcherPlacement({ pathname: "/perp/", isMobile: true }), "hidden");
  assert.equal(launcherPlacement({ pathname: "/perp/PERP_BTC_USDC", isMobile: true }), "hidden");
  assert.equal(launcherPlacement({ pathname: "/PERP/PERP_ETH_USDC", isMobile: true }), "hidden");
});

test("Spot (landing and every token) has no floating launcher on any screen (2026-12-15)", () => {
  for (const isMobile of [true, false]) {
    for (const pathname of ["/token", "/token/", "/token/eth", "/Token/0xabc123"]) {
      assert.equal(launcherPlacement({ pathname, isMobile }), "hidden", `${pathname} ${isMobile}`);
    }
  }
});

test("phone hides the launcher on an open Spot token", () => {
  assert.equal(launcherPlacement({ pathname: "/token/eth", isMobile: true }), "hidden");
  assert.equal(launcherPlacement({ pathname: "/token/0xabc123", isMobile: true }), "hidden");
  assert.equal(launcherPlacement({ pathname: "/token/So11111111111111111111111111111111111111112", isMobile: true }), "hidden");
});

test("phone gets the launcher button on every other page", () => {
  for (const pathname of ["/feed/trader/0x1", "/feed/x/abc", "/proof/graveyard", "/intel", "/arena", "/"]) {
    assert.equal(launcherPlacement({ pathname, isMobile: true }), "tab", pathname);
  }
});

test("a missing pathname is treated as the root", () => {
  assert.equal(launcherPlacement({ isMobile: true }), "tab");
  assert.equal(launcherPlacement({ isMobile: false }), "orb");
});

test("a path that only starts with the same letters is not a Trade or Spot token page", () => {
  assert.equal(launcherPlacement({ pathname: "/perpetual", isMobile: true }), "tab");
  assert.equal(launcherPlacement({ pathname: "/tokens", isMobile: true }), "tab");
});

test("the Lab has no floating launcher on any screen; the header's Ask button opens the still-mounted copilot (2026-12-15)", async () => {
  const { readFileSync } = await import("node:fs");
  for (const isMobile of [true, false]) for (const pathname of ["/lab", "/lab/", "/LAB", "/lab/anything"]) {
    assert.equal(launcherPlacement({ pathname, isMobile }), "hidden", `${pathname} mobile=${isMobile}`);
  }
  assert.equal(launcherPlacement({ pathname: "/labs", isMobile: false }), "orb", "only /lab itself");
  const na = readFileSync(new URL("../components/NexusAssistant.tsx", import.meta.url), "utf8");
  assert.match(na, /addEventListener\("nexus:assistant-open"/, "the copilot listens for the header's open event");
  assert.match(na, /addEventListener\("nexus:assistant-ask"/, "and still for every Ask Nexus about this button");
  const hdr = readFileSync(new URL("../pages/lab/LabHeader.tsx", import.meta.url), "utf8");
  assert.match(hdr, /<AskNexusButton \/>/, "the header wears the one shared pill");
  const pill = readFileSync(new URL("../components/AskNexusButton.tsx", import.meta.url), "utf8");
  assert.match(pill, /nexus:assistant-open/);
  assert.match(pill, />\s*Ask Nexus\s*</);
  assert.doesNotMatch(pill, /◆/);
  assert.match(na, /className=\{`nx-ask nx-ask-float/, "and so does the floating launcher");
  assert.match(na, />\s*Ask Nexus\s*</);
});

test("/proof/studies hides the phone button; desktop keeps its orb; other Proof pages are unchanged (2026-12-15)", () => {
  for (const pathname of ["/proof/studies", "/proof/studies/", "/PROOF/STUDIES"]) assert.equal(launcherPlacement({ pathname, isMobile: true }), "hidden", pathname);
  assert.equal(launcherPlacement({ pathname: "/proof/studies", isMobile: false }), "orb");
  assert.equal(launcherPlacement({ pathname: "/proof/studiesx", isMobile: true }), "tab", "only that page");
});

test("a tablet's Trade page is Orderly's stacked phone page: the orb is hidden there too (it covered Reduce only at 820px)", () => {
  assert.equal(launcherPlacement({ pathname: "/perp/PERP_ETH_USDC", isMobile: false, phonePage: true }), "hidden");
  assert.equal(launcherPlacement({ pathname: "/perp/PERP_ETH_USDC", isMobile: false, phonePage: false }), "orb", "desktop Trade keeps it");
  assert.equal(launcherPlacement({ pathname: "/proof/studies", isMobile: false, phonePage: true }), "orb", "/proof/studies");
});

test("/markets has none on a phone or a tablet either: it sat on the price column; the page's tab row carries a ◆ (2026-12-25)", async () => {
  assert.equal(launcherPlacement({ pathname: "/markets", isMobile: true }), "hidden");
  assert.equal(launcherPlacement({ pathname: "/markets/", isMobile: false, phonePage: true }), "hidden", "tablet");
  assert.equal(launcherPlacement({ pathname: "/markets", isMobile: false }), "orb", "desktop keeps it");
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../pages/markets/Index.tsx", import.meta.url), "utf8");
  assert.match(page, /const \{ isMobile: phonePage \} = useScreen\(\)/);
  assert.match(page, /\{phonePage && \(\s*<AskNexusButton className="nx-markets-ask" \/>/, "the pill shows exactly where the floating one is off");
});

test("the Feed list has no floating launcher on a phone or a tablet: it sat on the call cards; the controls carry a ◆ (2026-12-25)", async () => {
  for (const pathname of ["/feed", "/feed/", "/FEED"]) {
    assert.equal(launcherPlacement({ pathname, isMobile: true }), "hidden", pathname);
    assert.equal(launcherPlacement({ pathname, isMobile: false, phonePage: true }), "hidden", `${pathname} tablet`);
    assert.equal(launcherPlacement({ pathname, isMobile: false }), "orb", `${pathname} desktop: the orb is clear of the 960px column`);
  }
  const { readFileSync } = await import("node:fs");
  const feed = readFileSync(new URL("../pages/feed/index.tsx", import.meta.url), "utf8");
  assert.match(feed, /launcherPlacement\(\{ pathname: "\/feed", isMobile, phonePage \}\) === "hidden"/, "the ◆ shows exactly where the button is off");
  assert.match(feed, /<AskNexusButton /);
});

test("/vaults has no floating launcher on a phone or a tablet: it covered the All-time return metric (2026-12-25)", () => {
  for (const pathname of ["/vaults", "/vaults/", "/VAULTS"]) {
    assert.equal(launcherPlacement({ pathname, isMobile: true }), "hidden", pathname);
    assert.equal(launcherPlacement({ pathname, isMobile: false, phonePage: true }), "hidden", `${pathname} tablet`);
    assert.equal(launcherPlacement({ pathname, isMobile: false }), "orb", `${pathname} desktop keeps it`);
  }
});

test("/proof has no floating launcher on a phone or a tablet: it covered the bottom-right Net P&L (2026-12-26)", () => {
  for (const pathname of ["/proof", "/proof/", "/PROOF"]) {
    assert.equal(launcherPlacement({ pathname, isMobile: true }), "hidden", pathname);
    assert.equal(launcherPlacement({ pathname, isMobile: false, phonePage: true }), "hidden", `${pathname} tablet`);
    assert.equal(launcherPlacement({ pathname, isMobile: false }), "orb", `${pathname} desktop keeps it`);
  }
});

test("/portfolio has no floating launcher on a phone or a tablet: it covered the monthly P&L calendar (2026-12-26)", () => {
  for (const pathname of ["/portfolio", "/portfolio/", "/PORTFOLIO"]) {
    assert.equal(launcherPlacement({ pathname, isMobile: true }), "hidden", pathname);
    assert.equal(launcherPlacement({ pathname, isMobile: false, phonePage: true }), "hidden", `${pathname} tablet`);
    assert.equal(launcherPlacement({ pathname, isMobile: false }), "orb", `${pathname} desktop keeps it`);
  }
});

// borst 2027-01-01: the corner orb sat on the Pro order form's Fees row.
test("desktop Pro Trade docks the button in the footer; Simple, other pages and phones are unchanged", () => {
  for (const pathname of ["/perp", "/perp/PERP_ETH_USDC"]) {
    assert.equal(launcherPlacement({ pathname, isMobile: false, phonePage: false, pro: true }), "foot", pathname);
    assert.equal(launcherPlacement({ pathname, isMobile: false, phonePage: false, pro: false }), "orb", pathname);
    assert.equal(launcherPlacement({ pathname, isMobile: false, phonePage: true, pro: true }), "hidden", "a tablet's stacked page");
    assert.equal(launcherPlacement({ pathname, isMobile: true, pro: true }), "hidden");
  }
  for (const pathname of ["/", "/feed", "/perpetual", "/intel"]) assert.equal(launcherPlacement({ pathname, isMobile: false, pro: true }), "orb", pathname);
  assert.equal(launcherPlacement({ pathname: "/lab", isMobile: false, pro: true }), "hidden");
});

test("the docked button: no tap halo over the form, no teaser card, and a dragged spot still wins", async () => {
  const { readFileSync } = await import("node:fs");
  const na = readFileSync(new URL("../components/NexusAssistant.tsx", import.meta.url), "utf8");
  assert.match(na, /pro: useTradeMode\(\) === "pro"/);
  assert.match(na, /asFoot = placement === "foot" && !anchor/);
  assert.match(na, /asFoot \? " nx-ask-foot" : " nx-hit"/);
  assert.match(na, /isMobile: isMobile \|\| placement === "foot"/, "the teaser is taller than the footer");
  const css = readFileSync(new URL("../styles/index.css", import.meta.url), "utf8");
  assert.match(css, /html \.nx-ask-foot \{ height: 22px;/);
});

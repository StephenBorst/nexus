// Rules for the 360px mobile viewport gate (tools/viewport/viewport360.mjs). Pure: no browser, no network, so
// `viewportRules.test.mjs` pins what the gate fails on.
//
// What it locks in: the 360px polish sweep (#734–#756). A route FAILS when, at 360×800,
//   1. the page scrolls sideways (document.documentElement.scrollWidth > clientWidth), or
//   2. an uncaught page error fires (`pageerror`), or
//   3. the app logs a console error, except the network noise listed in BENIGN_CONSOLE below.
//
// The gate runs OFFLINE on purpose: every request that isn't the local build is aborted, so CI never depends on
// Orderly / og / Privy being up, and every board renders its "unread" state (the state a phone on a bad connection
// sees). Because of that, a failed request's own console line is noise, not an app bug. Everything else is a bug.

export const VIEWPORT = { width: 360, height: 800 };

// The 7 routes the sweep touched. Spot lives at /token (the nav's "Spot" links there; /spot is not a route).
export const ROUTES = ["/lab", "/proof", "/intel", "/perp", "/token", "/portfolio", "/feed"];

// Console errors that are the offline harness talking, not the app. Each one names its cause; keep this list short.
// Matched against the console message text. A new entry needs a reason a reviewer can check.
export const BENIGN_CONSOLE = [
  // Chromium's own line for any request that failed (we abort every non-local request).
  { re: /^Failed to load resource\b/, why: "an aborted third-party request (the gate is offline)" },
  // Chromium's line when an aborted request was a WebSocket (Orderly's price / private sockets, WalletConnect relay).
  { re: /^WebSocket connection to '[^']+' failed/, why: "an aborted WebSocket (the gate is offline)" },
  // fetch() rejected by the abort: the browser's own TypeError text, logged by whoever caught it.
  { re: /\bnet::ERR_(FAILED|INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|CONNECTION_REFUSED|BLOCKED_BY_CLIENT)\b/, why: "a request the offline gate aborted" },
  { re: /^TypeError: Failed to fetch\b|\bFailed to fetch\b$/, why: "fetch() rejected by the offline abort" },
  // Chromium's unload deprecation: the vendored TradingView library (public/tradingview/charting_library) adds an
  // `unload` listener on /perp; Chromium ignores it and logs this line. Not our code, nothing breaks.
  { re: /^Permissions policy violation: unload is not allowed in this document\.$/, why: "TradingView's unload listener, ignored by Chromium" },
];

/** True when the gate should ignore this console error (offline-harness noise). */
export function benignConsole(text) {
  const t = String(text || "").trim();
  return BENIGN_CONSOLE.some((b) => b.re.test(t));
}

/** Sideways scroll verdict from the two numbers the browser reports. Any extra pixel counts. */
export function overflowOf({ scrollWidth, clientWidth }) {
  const sw = Number(scrollWidth), cw = Number(clientWidth);
  if (!Number.isFinite(sw) || !Number.isFinite(cw) || cw <= 0) return { ok: false, px: null, why: "unread" };
  const px = sw - cw;
  return px > 0 ? { ok: false, px, why: `scrolls sideways by ${px}px (scrollWidth ${sw} > clientWidth ${cw})` } : { ok: true, px: 0 };
}

/**
 * One route's verdict. `samples` = overflow readings (after settle, after scrolling to the bottom);
 * `pageErrors` / `consoleErrors` = raw texts. Returns { ok, problems[] } with one plain line per problem.
 */
export function routeVerdict({ route, samples = [], pageErrors = [], consoleErrors = [], offenders = [], loadError = null }) {
  const problems = [];
  if (loadError) problems.push(`did not load: ${loadError}`);
  for (const s of samples) {
    const v = overflowOf(s);
    if (!v.ok) problems.push(`${s.at ? s.at + ": " : ""}${v.why}`);
  }
  if (problems.some((p) => /scrolls sideways/.test(p)) && offenders.length) {
    problems.push("widest elements past the right edge: " + offenders.slice(0, 5).map((o) => `${o.path} (right ${o.right}px)`).join(" · "));
  }
  for (const e of pageErrors) problems.push(`uncaught error: ${oneLine(e)}`);
  for (const e of consoleErrors) if (!benignConsole(e)) problems.push(`console error: ${oneLine(e)}`);
  return { route, ok: problems.length === 0, problems: dedupe(problems) };
}

/** Is a URL the local build (kept) or anything else (aborted)? */
export function isLocal(url, origin) {
  try {
    const u = new URL(url);
    if (u.protocol === "data:" || u.protocol === "blob:") return true;
    return u.origin === new URL(origin).origin;
  } catch { return false; }
}

function oneLine(s) { return String(s || "").replace(/\s+/g, " ").trim().slice(0, 300); }
function dedupe(a) { return [...new Set(a)]; }

// ── Phone bottom nav checks (2026-12-21; the floating glass dock 2026-12-22) ──
// The dock is phone-only (under 768px): present, 0.90 obsidian glass with its blur, a full capsule exactly `row` tall, `side` px in
// from both edges and `float` px + the inset off the bottom, five equal tabs, gutters that pass a tap. The last content row clears it,
// and no big dead gap above it (that is double padding: the scaffold root already pads the bar, a page must not add it again).
// The dead gap is the space between the last content row and the bar. A double pad adds the dock's 66px (row + float) to whatever the page
// already leaves, so each cap has to sit under "natural gap + 66". As the offline gate draws them: /perp ends 10px above the bar
// (cap 40), the other pages end under 64px above it and over 8px (cap 64; /markets' empty list sits at 52). A page that clears
// the launcher on purpose (72px, LAUNCHER_CLEAR_PHONE: /arena) is not in the gate; adding it needs its own cap.
export const BAR = Object.freeze({ row: 56, float: 10, side: 12, minTab: 48, bg: "rgba(12, 13, 16, 0.9)", blur: "blur(12px)", maxDeadGap: 64, tightDeadGap: 40, phoneMax: 767 });
export const TIGHT_GAP_ROUTES = Object.freeze(["/perp"]);
/** Bar-only routes beyond ROUTES: /markets (its own list layout), /portfolio/setting because that layout reserves the bar by itself. */
export const BAR_EXTRA_ROUTES = Object.freeze(["/markets", "/portfolio/setting"]);
export const LAUNCHER_GAP_ROUTES = Object.freeze(["/proof"]);
export const deadGapFor = (route) => (TIGHT_GAP_ROUTES.includes(route) ? BAR.tightDeadGap : LAUNCHER_GAP_ROUTES.includes(route) ? 96 : BAR.maxDeadGap);

/**
 * Problems (plain lines) for one reading of the bar. `bar` is null when there is no .nx-bottom-nav in the DOM, else
 * { bg, blur, radius, height, top, left, rightGap, bottomGap, tabs[widths], gutterHit, lastBottom } in viewport px. `scrollable` = the page is taller than the viewport (the gap
 * check only means something at the bottom of a scrollable page). `inset` = the bottom inset in force for this reading.
 */
export function barVerdict({ width, bar, scrollable = true, inset = 0, label = "", maxGap = BAR.maxDeadGap } = {}) {
  const p = [];
  const at = label ? `${label}: ` : "";
  if (!(width <= BAR.phoneMax)) {
    if (bar) p.push(`${at}bottom nav is mounted at ${width}px (it is phone-only, under 768)`);
    return p;
  }
  if (!bar) { p.push(`${at}bottom nav missing at ${width}px`); return p; }
  if (bar.bg !== BAR.bg) p.push(`${at}bottom nav background is ${bar.bg}, expected ${BAR.bg}`);
  if (!String(bar.blur || "").includes(BAR.blur)) p.push(`${at}bottom nav blur is ${bar.blur || "none"}, expected ${BAR.blur}`);
  if (Math.abs(bar.height - BAR.row) > 1) p.push(`${at}bottom nav is ${Math.round(bar.height)}px tall, expected ${BAR.row} (the inset goes under it, not in it)`);
  if (!(bar.radius >= BAR.row / 2)) p.push(`${at}bottom nav is not a full capsule (radius ${bar.radius}px)`);
  if (Math.abs(bar.bottomGap - BAR.float - inset) > 1) p.push(`${at}bottom nav floats ${Math.round(bar.bottomGap)}px off the edge, expected ${BAR.float} + inset ${inset}`);
  if (Math.abs(bar.left - BAR.side) > 1 || Math.abs(bar.rightGap - BAR.side) > 1) p.push(`${at}bottom nav side gaps are ${Math.round(bar.left)} / ${Math.round(bar.rightGap)}px, expected ${BAR.side}`);
  const tabs = bar.tabs || [];
  if (tabs.length !== 5 || Math.max(...tabs) - Math.min(...tabs) > 1 || Math.min(...tabs) < BAR.minTab) p.push(`${at}bottom nav tabs are ${tabs.map(Math.round).join(" / ") || "missing"}px wide, expected five equal, ${BAR.minTab}+`);
  if (bar.gutterHit) p.push(`${at}the gutter beside the bottom nav is not tappable (${bar.gutterHit} catches it)`);
  if (bar.lastBottom != null) {
    if (bar.lastBottom > bar.top + 0.5) p.push(`${at}content runs ${Math.round(bar.lastBottom - bar.top)}px under the bottom nav`);
    else if (scrollable && bar.top - bar.lastBottom > maxGap) p.push(`${at}${Math.round(bar.top - bar.lastBottom)}px of dead space above the bottom nav (over ${maxGap}: double padding?)`);
  }
  return p;
}

/**
 * The phone header: glass on its ::before layer, none on the header itself (backdrop-filter there would re-anchor the bell's
 * position:fixed panel). `head` = { ownBlur, layerBlur, layerBg } or null when the page has no header.
 */
export function headerVerdict(head) {
  if (!head) return ["the phone header is missing"];
  const p = [];
  if (head.ownBlur && head.ownBlur !== "none") p.push(`the header itself carries backdrop-filter ${head.ownBlur}: move it to ::before`);
  if (!String(head.layerBlur || "").includes(BAR.blur)) p.push(`the header's glass layer blur is ${head.layerBlur || "none"}, expected ${BAR.blur}`);
  if (head.layerBg !== BAR.bg) p.push(`the header's glass layer is ${head.layerBg}, expected ${BAR.bg}`);
  return p;
}

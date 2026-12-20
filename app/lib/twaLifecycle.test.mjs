import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

describe("TWA Edge-to-Edge Safe-Area Inset Pass", () => {
  it("ensures viewport-fit=cover is present in index.html", () => {
    const html = fs.readFileSync(path.resolve("index.html"), "utf8");
    assert.match(
      html,
      /<meta\s+name=["']viewport["']\s+content=["'][^"']*viewport-fit=cover[^"']*["']/i,
      "index.html must specify viewport-fit=cover"
    );
  });

  it("ensures CSS tokens --nx-safe-* and safe-area utilities exist", () => {
    const css = fs.readFileSync(path.resolve("app/styles/index.css"), "utf8");
    assert.ok(css.includes("--nx-safe-top: env(safe-area-inset-top, 0px);"), "missing --nx-safe-top");
    assert.ok(css.includes("--nx-safe-bottom: env(safe-area-inset-bottom, 0px);"), "missing --nx-safe-bottom");
    assert.ok(css.includes("--nx-safe-left: env(safe-area-inset-left, 0px);"), "missing --nx-safe-left");
    assert.ok(css.includes("--nx-safe-right: env(safe-area-inset-right, 0px);"), "missing --nx-safe-right");
    assert.ok(css.includes(".nx-safe-top"), "missing .nx-safe-top");
    assert.ok(css.includes(".nx-safe-horizontal"), "missing .nx-safe-horizontal");
    assert.ok(css.includes(".nx-scroll-container-bottom"), "missing .nx-scroll-container-bottom");
  });

  it("verifies no fixed bottom element uses padding-bottom env(safe-area-inset-bottom)", () => {
    const css = fs.readFileSync(path.resolve("app/styles/index.css"), "utf8");
    const lines = css.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.includes("padding-bottom") && line.includes("safe-area-inset-bottom")) {
        // Only .nx-scroll-container-bottom is allowed (it pads scrollable page containers, not fixed bars)
        assert.ok(
          lines.slice(Math.max(0, i - 5), i + 1).some(l => l.includes(".nx-scroll-container-bottom")),
          `Unexpected padding-bottom with safe-area-inset-bottom on line ${i + 1}: ${line}`
        );
      }
    }
  });
});

describe("Orderly WS & Lifecycle Reconnect", () => {
  it("useAppResumeReconnect exports recordWsTick, getLastWsTickTime, and hook", async () => {
    const hookFile = fs.readFileSync(path.resolve("app/hooks/useAppResumeReconnect.ts"), "utf8");
    assert.ok(hookFile.includes("export function recordWsTick"), "missing recordWsTick");
    assert.ok(hookFile.includes("export function getLastWsTickTime"), "missing getLastWsTickTime");
    assert.ok(hookFile.includes("export function useAppResumeReconnect"), "missing useAppResumeReconnect");
  });

  it("listens to visibilitychange, resume, and online events with debounce", () => {
    const hookFile = fs.readFileSync(path.resolve("app/hooks/useAppResumeReconnect.ts"), "utf8");
    assert.ok(hookFile.includes("visibilitychange"), "missing visibilitychange listener");
    assert.ok(hookFile.includes("resume"), "missing resume listener");
    assert.ok(hookFile.includes("online"), "missing online listener");
    assert.ok(hookFile.includes("DEBOUNCE_MS"), "missing debounce timing");
    assert.ok(hookFile.includes("STALE_THRESHOLD_MS"), "missing stale threshold");
  });

  it("revalidates Orderly SWR keys and nudges the socket with backoff (priceFeedWatch.mjs)", () => {
    const hookFile = fs.readFileSync(path.resolve("app/hooks/useAppResumeReconnect.ts"), "utf8");
    assert.ok(hookFile.includes("/v1/positions"), "missing /v1/positions revalidation");
    assert.ok(hookFile.includes("/v1/client/holding"), "missing /v1/client/holding revalidation");
    assert.ok(hookFile.includes("/v1/orders"), "missing /v1/orders revalidation");
    assert.ok(hookFile.includes("feedVerdict("), "missing the watchdog (backoff lives in priceFeedWatch.mjs nudgeBackoff)");
  });
});

// Regression guard for "TypeError: Cannot read properties of undefined (reading 'get')" on /lab.
// useWS() reads configStore from OrderlyContext, so it must only run inside <OrderlyProvider>
// once configStore exists, and it must be called unconditionally (Rules of Hooks).
// These are structural checks on the source (the repo's test runner is plain node, no TSX/DOM),
// so they pin the mount pattern; they do not execute the components.
describe("useAppResumeReconnect mount safety (/lab crash regression)", () => {
  const app = fs.readFileSync(path.resolve("app/App.tsx"), "utf8");
  const hook = fs.readFileSync(path.resolve("app/hooks/useAppResumeReconnect.ts"), "utf8");

  it("App() body does not call useAppResumeReconnect (it renders above OrderlyProvider)", () => {
    const appFn = app.slice(app.indexOf("export default function App()"));
    const body = appFn.slice(0, appFn.indexOf("<OrderlyProvider>"));
    assert.ok(!body.includes("useAppResumeReconnect("), "App() must not call useAppResumeReconnect above OrderlyProvider");
  });

  it("<AppResumeReconnect /> is rendered inside <OrderlyProvider>", () => {
    const start = app.indexOf("<OrderlyProvider>");
    const end = app.indexOf("</OrderlyProvider>");
    assert.ok(start !== -1 && end > start, "OrderlyProvider block not found");
    assert.ok(app.slice(start, end).includes("<AppResumeReconnect />"), "AppResumeReconnect must mount inside OrderlyProvider");
  });

  it("gate checks configStore.get via useContext(OrderlyContext) before mounting the inner component", () => {
    assert.ok(app.includes("useContext(OrderlyContext)"), "gate must read OrderlyContext");
    assert.ok(app.includes('typeof ctx?.configStore?.get !== "function"'), "gate must check configStore.get");
    assert.ok(app.includes("<AppResumeReconnectPill />"), "gate must render the inner component that calls the hook");
  });

  it("the hook calls useWS() unconditionally (no try/catch or condition around it)", () => {
    assert.ok(/const \w+ = useWS\(\);/.test(hook), "useWS() must be a plain top-level call");
    assert.ok(!/try\s*{[^}]*useWS\(/.test(hook), "useWS() must not be wrapped in try/catch");
    assert.ok(!/if\s*\([^)]*\)\s*{[^}]*useWS\(/.test(hook), "useWS() must not be called conditionally");
  });
});

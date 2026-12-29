// push-sw.js tap routing: on Android only the installed app's window may be focused.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../../public/push-sw.js", import.meta.url), "utf8");

async function tap(userAgent, windows) {
  const on = {};
  const log = [];
  const clients = {
    matchAll: async () => windows.map((app, i) => ({
      url: "https://x.test/",
      focus: async () => log.push("focus " + i),
      postMessage: (msg, ports) => { if (msg.type === "nexus-is-app") ports[0].postMessage({ app }); },
    })),
    openWindow: async () => log.push("open"),
  };
  const self = { addEventListener: (t, f) => { on[t] = f; }, clients, navigator: { userAgent }, location: { origin: "https://x.test" } };
  vm.runInNewContext(source, { self, URL, MessageChannel, setTimeout, clearTimeout });
  let done;
  on.notificationclick({ notification: { close() {}, data: { url: "/lab" } }, waitUntil: (p) => { done = p; } });
  await done;
  return log;
}

test("Android: a browser tab is skipped for the app window", async () => {
  assert.deepEqual(await tap("Android", [false, true]), ["focus 1"]);
});
test("Android: only browser tabs opens the link", async () => {
  assert.deepEqual(await tap("Android", [false]), ["open"]);
});
test("desktop: an open tab is still focused", async () => {
  assert.deepEqual(await tap("Macintosh", [false]), ["focus 0"]);
});

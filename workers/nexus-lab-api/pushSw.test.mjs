import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const SRC = fs.readFileSync(new URL("../../public/push-sw.js", import.meta.url), "utf8");
const ORIGIN = "https://trade.nexustradinglabs.com";

// app: true = installed app window, false = browser tab, null = never answers.
async function tap(userAgent, apps) {
  const handlers = {}, focused = [], opened = [];
  const wins = apps.map((app, i) => ({
    url: ORIGIN + "/",
    focus: async () => { focused.push(i); },
    postMessage: (msg, ports) => { if (msg.type === "nexus-who" && app !== null) ports[0].postMessage({ app }); },
  }));
  const self = {
    navigator: { userAgent },
    location: { origin: ORIGIN },
    clients: { matchAll: async () => wins, openWindow: async (u) => { opened.push(u); } },
    addEventListener: (type, fn) => { handlers[type] = fn; },
  };
  vm.runInNewContext(SRC, { self, URL, MessageChannel, setTimeout, clearTimeout, Promise });
  let done;
  handlers.notificationclick({ notification: { close() {}, data: { url: "/lab?tab=agent" } }, waitUntil: (p) => { done = p; } });
  await done;
  return { focused, opened };
}

test("tap on Android: focuses the app window, not a browser tab", async () => {
  assert.deepEqual(await tap("Android", [false, true]), { focused: [1], opened: [] });
});

test("tap on Android: with only tabs or silent windows, opens the link", async () => {
  assert.deepEqual(await tap("Android", [false, null]), { focused: [], opened: [ORIGIN + "/lab?tab=agent"] });
});

test("tap elsewhere: still focuses the open tab", async () => {
  assert.deepEqual(await tap("Macintosh", [false]), { focused: [0], opened: [] });
});

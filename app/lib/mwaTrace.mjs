// Where a Mobile Wallet Adapter connection got to, step by step (borst 2026-12-25). PR previews only: it exists to name the step a real
// phone stops on, and goes when that is known. It keeps step names, times, counts and error text: never an address, a message or a signature.
// The library says nothing while it works, so the steps are read from outside: Chrome's permission, the page losing and regaining the
// screen, and the local socket (ws://localhost:<port>/solana-wallet) the wallet app answers on.
const KEY = "nx_mwa_trace_v1";
const KEEP_MS = 10 * 60_000; // Android can drop the page while the wallet is in front: the steps before that are the useful ones
const MWA_SOCKET = /^ws:\/\/(localhost|127\.0\.0\.1):\d+\/solana-wallet/;

export const STEP_WORDS = {
  connect: "Connect tapped", sign: "Signature asked", tap: "Needs a tap to open the wallet", allow: "Chrome local-network permission",
  left: "Left the page (wallet in front)", back: "Back on the page", try: "Looking for the wallet’s answer", open: "Wallet answered",
  hello: "Handshake done", reply: "Wallet replied", closed: "Wallet closed the line", connected: "Account received", signed: "Signature received",
  error: "Stopped", reload: "Page was reloaded",
};
const STARTS = ["connect", "sign"];

/** The steps of the newest attempt. */
export function lastRun(log) {
  let i = log.length - 1;
  while (i > 0 && !STARTS.includes(log[i].step)) i--;
  return log.slice(Math.max(0, i));
}

/** One sentence: where it is, or where it stopped. */
export function mwaWhere(log) {
  const run = lastRun(log), has = (s) => run.some((x) => x.step === s), last = (s) => run.filter((x) => x.step === s).at(-1);
  if (!run.length) return "";
  if (has("signed")) return "Signature received.";
  if (has("connected")) return "Connected.";
  if (has("error")) return `Stopped: ${last("error").detail || "no reason given"}`;
  if (has("reload")) return "The page was reloaded while the wallet was open, so the connection was lost.";
  if (has("reply")) return "The wallet replied, but the account or signature hasn’t arrived.";
  if (has("hello")) return "Handshake done. Waiting for your approval in the wallet.";
  if (has("open")) return "The wallet answered but hasn’t finished the handshake.";
  if (has("left")) return `The wallet opened but hasn’t answered (${last("try")?.n ?? 0} tries).`;
  if (has("try")) return "Looking for the wallet, but no wallet app came to the front.";
  if (last("tap")?.detail === "") return "Waiting for your tap to open the wallet.";
  const allow = last("allow")?.detail;
  if (allow === "denied") return "Chrome is blocking local network access for this site.";
  if (allow === "prompt") return "Waiting on Chrome’s “Allow connections” step.";
  return "Allowed, but the wallet app hasn’t opened yet.";
}

/** What Copy puts on the clipboard. */
export function traceText(log, about = "") {
  const t0 = log[0]?.t ?? 0;
  return [mwaWhere(log), about, ...log.map((x) => `+${((x.t - t0) / 1000).toFixed(1)}s ${STEP_WORDS[x.step] ?? x.step}${x.n > 1 ? ` ×${x.n}` : ""}${x.detail ? `: ${x.detail}` : ""}`)].filter(Boolean).join("\n");
}

/** The whole chain of an MWA error: the library wraps the reason twice. */
export function errorText(e) {
  const out = [];
  for (let i = 0; e && i < 5; i++) { const s = [e.code, e.message].filter(Boolean).join(" "); if (s && !out.includes(s)) out.push(s); e = e.error ?? e.cause; }
  return out.join(" ← ").slice(0, 300);
}

export function createMwaTrace(win, now = Date.now) {
  let log = [], waiting = null, watching = false;
  const subs = new Set();
  const tell = () => { try { win.sessionStorage.setItem(KEY, JSON.stringify(log)); } catch { /* private mode */ } for (const f of subs) f(); };
  const add = (step, detail = "") => {
    const last = log.at(-1);
    // the socket is retried up to once a second: one line, counted
    log = step === "try" && last?.step === "try" ? [...log.slice(0, -1), { ...last, n: last.n + 1 }] : [...log, { t: now(), step, detail, n: 1 }].slice(-60);
    tell();
  };
  try {
    const kept = JSON.parse(win.sessionStorage.getItem(KEY) ?? "[]");
    if (kept.length && now() - kept.at(-1).t < KEEP_MS) { log = kept; if (!["connected", "signed", "error", "reload"].includes(kept.at(-1).step)) add("reload"); }
  } catch { /* nothing kept */ }

  function watch() {
    if (watching) return;
    watching = true;
    let away = false;
    const busy = () => !["connected", "signed", "error"].includes(log.at(-1)?.step);
    const out = () => { if (!away && busy()) { away = true; add("left"); } };
    const back = () => { if (away && win.document.visibilityState !== "hidden") { away = false; add("back"); } };
    win.addEventListener("blur", out);
    win.addEventListener("focus", back);
    win.document.addEventListener("visibilitychange", () => (win.document.visibilityState === "hidden" ? out() : back()));
    win.WebSocket = new Proxy(win.WebSocket, {
      construct(Socket, args) {
        const ws = Reflect.construct(Socket, args);
        if (!MWA_SOCKET.test(String(args[0]))) return ws; // Orderly's own sockets: untouched
        add("try");
        let n = 0;
        ws.addEventListener("open", () => add("open"));
        ws.addEventListener("message", (e) => { if (e.data?.size === 0 || e.data?.byteLength === 0) return; add(++n === 1 ? "hello" : "reply"); });
        ws.addEventListener("close", (e) => { if (log.some((x) => x.step === "open")) add("closed", String(e.code)); });
        return ws;
      },
    });
  }
  async function allow() {
    try {
      const p = await win.navigator.permissions.query({ name: "loopback-network" });
      add("allow", p.state);
      p.addEventListener("change", () => add("allow", p.state));
    } catch { add("allow", "not asked by this browser"); }
  }

  return {
    get log() { return log; },
    get waiting() { return waiting; },
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
    clear() { log = []; tell(); },
    /** Android opens the wallet app only within a few seconds of a tap. When that tap has gone stale, ask for a new one first. */
    async run(step, go) {
      watch();
      add(step, win.navigator.userActivation?.isActive === false ? "tap gone stale" : "");
      void allow();
      try {
        if (win.navigator.userActivation?.isActive === false) {
          add("tap");
          await new Promise((resolve, reject) => { waiting = { open: resolve, cancel: () => reject(new Error("User rejected the request.")) }; tell(); }).finally(() => { waiting = null; tell(); });
          add("tap", "tapped");
        }
        const got = await go();
        add(step === "sign" ? "signed" : "connected");
        return got;
      } catch (e) { add("error", errorText(e)); throw e; }
    },
  };
}

/**
 * The library's connect() returns before the wallet has answered, and its failure goes to the "error" event only. This one settles when the
 * wallet does, so whoever called it knows. Asked twice while one is open = the same answer. `warm` starts as the wallet is opened.
 */
export function traceMwaAdapter(adapter, trace, warm = () => {}) {
  const connect = adapter.connect.bind(adapter), sign = adapter.signMessage.bind(adapter);
  let open = null;
  adapter.connect = () => {
    if (adapter.connected) return Promise.resolve();
    return (open ??= trace.run("connect", () => new Promise((resolve, reject) => {
      warm();
      const done = (f) => (v) => { adapter.off("connect", ok); adapter.off("error", no); f(v); };
      const ok = done(() => resolve()), no = done(reject);
      adapter.on("connect", ok);
      adapter.on("error", no);
      connect().catch(no);
    })).finally(() => { open = null; }));
  };
  adapter.signMessage = (message) => trace.run("sign", () => sign(message));
  return adapter;
}

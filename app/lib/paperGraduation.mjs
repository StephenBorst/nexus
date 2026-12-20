// ── "Ready to go live?" by the house rules (borst 2026-11-27, Agent tab pass) ───────────────────────────────────────
// The Agent tab used to show READY TO GO LIVE? with a "Go autonomous" button once a paper agent had 5 trades and a
// positive net. Paper P&L has no fees and no funding (computePnl), and 5 trades is noise: copy running ahead of the
// grade. This is the card by the same bar the house judges its own reads on (paper-judgment pages: 30 trades, judged
// after fees and funding):
//   · under 30 lifetime trades: the count of 30, nothing to switch,
//   · 30+ and after-cost net ≤ 0: says so, nothing to switch,
//   · 30+ and after-cost net > 0: "a reason to look closer, not proof", and the one step it offers is ASSISTED
//     (signals only; you place each order). AUTONOMOUS stays in the mode picker with its own GO LIVE confirm; this
//     card never offers it.
// The user's own record, never a grade of a read. Pure + tested (paperGraduation.test.mjs).

export const GRADUATION_TRADES = 30;

const usd = (v) => `${v >= 0 ? "+" : "−"}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * @param {{ lifetimeTrades: number|null, costs: { trades: number, netUsd: number, grossUsd: number } | null }} p
 * @returns {{ stage: "COUNTING"|"LOST_AFTER_COSTS"|"LOOK_CLOSER"|"UNREAD", title: string, line: string, offerAssisted: boolean }}
 */
export function graduation({ lifetimeTrades, costs }) {
  const n = Number(lifetimeTrades);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n < GRADUATION_TRADES) {
    return {
      stage: "COUNTING", title: `PAPER RECORD · ${n} OF ${GRADUATION_TRADES} TRADES`, offerAssisted: false,
      line: `Live money is judged on ${GRADUATION_TRADES} paper trades after fees and funding, the same bar the house reads are held to. ${GRADUATION_TRADES - n} to go. Paper P&L is the price move only.`,
    };
  }
  if (!costs || !Number.isFinite(Number(costs.netUsd)) || !(Number(costs.trades) > 0)) {
    return { stage: "UNREAD", title: `PAPER RECORD · ${n} TRADES`, offerAssisted: false,
      line: "Couldn’t read the after-costs check just now, so nothing here says this is ready. It re-reads with the record." };
  }
  const net = Number(costs.netUsd), counted = Number(costs.trades);
  const span = counted < n ? `the last ${counted} of ${n} trades` : `${counted} trades`;
  if (net <= 0) {
    return { stage: "LOST_AFTER_COSTS", title: `PAPER RECORD · ${n} TRADES`, offerAssisted: false,
      line: `After fees and funding, ${span} come to ${usd(net)}. Live, that is a loss before slippage. Nothing to switch on.` };
  }
  return {
    stage: "LOOK_CLOSER", title: `PAPER RECORD · ${n} TRADES`, offerAssisted: true,
    line: `After fees and funding, ${span} come to ${usd(net)}. A reason to look closer, not proof: paper fills at the mark, with no slippage, and this is one record on one stretch of market. The next step is ASSISTED: the agent signals, you place each order.`,
  };
}

// ── The paper record as a share card (borst 2026-12-20) ──────────────────────────────────────────────────────────────
// Offered only where the card above says LOOK_CLOSER: 30+ lifetime trades and a positive net after fees and funding.
// Under the bar, at or below zero after costs, or with the after-costs read missing, there is no card (null).
// Fields come from what the Agent tab already holds: the lifetime count, `/paper-costs`, the paper_trades window (the last
// 50 rows) and the config. Descriptive only: a record, never a grade of the agent and never a hint about live results.
//   · drawdown = the deepest fall of the running paper P&L over the rows held, price move only (paper P&L has no fees),
//   · the daily stop is the agent's SETTING; nothing records how often it triggered, so no breach count is shown.

export const PAPER_SHARE_FOOTER = Object.freeze([
  "Paper fills at the mark with no slippage. This says nothing about live results.",
  "Drawdown is the price move only, before fees and funding. The daily stop is a setting, not a count of times it triggered.",
]);

/** Deepest fall of the running paper P&L (start 0, close order) over the rows given. { n, usd } or null with no usable row. */
export function paperDrawdown(trades) {
  const rows = (Array.isArray(trades) ? trades : [])
    .map((t) => ({ pnl: Number(t?.pnl), at: Date.parse(t?.closed_at ?? "") }))
    .filter((r) => Number.isFinite(r.pnl) && Number.isFinite(r.at))
    .sort((a, b) => a.at - b.at);
  if (rows.length === 0) return null;
  let run = 0, peak = 0, dd = 0;
  for (const r of rows) {
    run += r.pnl;
    if (run > peak) peak = run;
    if (peak - run > dd) dd = peak - run;
  }
  return { n: rows.length, usd: dd };
}

/** The daily stop as the agent has it set: "3R", "$5" or "Not set". */
export function dailyStopText(cfg) {
  const r = Number(cfg?.maxDailyLossR);
  if (Number.isFinite(r) && r > 0) return `${r}R`;
  const u = Number(cfg?.maxDailyLossUsdc);
  if (Number.isFinite(u) && u > 0) return `$${u}`;
  return "Not set";
}

const money = (v) => `$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * @param {{ lifetimeTrades: number|null, costs: { trades: number, netUsd: number, grossUsd: number } | null, trades?: unknown[], stop?: { maxDailyLossR?: number, maxDailyLossUsdc?: number } | null, now?: number }} p
 * @returns {null | { brand: string, title: string, slice: string, stats: string[][], netTone: "pos", status: string, footer: string[], asOf: string, fileName: string }}
 */
export function paperRecordShare({ lifetimeTrades, costs, trades, stop, now = Date.now() }) {
  const g = graduation({ lifetimeTrades, costs });
  if (!g || g.stage !== "LOOK_CLOSER") return null;
  const n = Number(lifetimeTrades), net = Number(costs.netUsd), counted = Number(costs.trades);
  const span = counted < n ? `the last ${counted} of ${n} trades` : `${counted} trades`;
  const dd = paperDrawdown(trades);
  const ddKey = !dd ? "Max drawdown" : dd.n === 1 ? "Max drawdown, last trade" : `Max drawdown, last ${dd.n} trades`;
  const ddVal = !dd ? "Not read" : dd.usd > 0 ? `−${money(dd.usd)}` : money(0);
  return {
    brand: "NEXUS TRADING LABS",
    title: "Paper record",
    slice: "CLOSED PAPER TRADES · NOT LIVE",
    stats: [
      ["Closed trades", String(n)],
      ["Net after fees and funding", usd(net)],
      [ddKey, ddVal],
      ["Daily stop setting", dailyStopText(stop)],
    ],
    netTone: "pos",
    status: `After fees and funding, ${span} come to ${usd(net)}.`,
    footer: [...PAPER_SHARE_FOOTER],
    asOf: new Date(now).toISOString().slice(0, 10),
    fileName: "nexus-paper-record.png",
  };
}

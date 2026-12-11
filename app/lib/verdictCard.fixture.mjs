// Test fixture for the paper verdict card (verdictCard.test.mjs, routes-verdictshare.test.mjs). Not app code.
// A judgment shaped like the stored pjudge record: 9 targets, 21 stops, fees 2.5 bps each side, funding received.
export function fixture({ verdict = "FAIL", target = 30, wins = 9, randomCheck } = {}) {
  const trades = Array.from({ length: target }, (_, i) => {
    const win = i < wins, entry = 100, exit = win ? 103 : 98.4;
    const moveBps = ((exit / entry) - 1) * 10_000, feesBps = 2.5 * (1 + exit / entry), fundingBps = -0.7;
    return { n: i + 1, symbol: "PERP_XRP_USDC", side: "LONG", reason: win ? "TP" : "SL", openedAt: new Date(1795180000000 + i * 3.6e6).toISOString(), closedAt: new Date(1795180000000 + i * 3.6e6 + 1.8e6).toISOString(),
      paper: { entry, exit }, judged: { entry, exit }, tape: { entry: "ON_TAPE", exit: "ON_TAPE" }, repriced: false,
      moveBps: Math.round(moveBps * 10) / 10, feesBps: Math.round(feesBps * 100) / 100, fundingBps, netBps: Math.round((moveBps - feesBps - fundingBps) * 10) / 10,
      exactNetBps: moveBps - feesBps - fundingBps, exactPriceNetBps: moveBps - feesBps };
  });
  const mean = trades.reduce((a, t) => a + t.exactNetBps, 0) / target;
  return { recorded: true, axis: "funding_basis_split", target, feeBps: 2.5, verdict, parity: "CLEAN", signedAt: "2026-11-20T00:00:00Z", judgedAt: "2026-12-11T22:47:28.877Z",
    trades, fills: { total: target * 2, onTape: target * 2 - 4, near: 4, off: 0, unchecked: 0, pending: 0 },
    meanNetBps: Math.round(mean * 10) / 10, meanMoveBps: Math.round(trades.reduce((a, t) => a + t.moveBps, 0) / target * 10) / 10, ...(randomCheck ? { randomCheck } : {}) };
}

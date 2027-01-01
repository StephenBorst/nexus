// Moved here unchanged from workers/nexus-lab-api/axisbt.mjs (which re-exports it) on 2026-12-22, so the brain can count
// independent families without loading the scoreboard.
// Pairs of reads the scoreboard checks for "one bet counted twice" (readOverlap: same coin, same side, within 24h; counts
// only). level_reclaim_tight is level_reclaim filtered, so it overlaps by construction; the others share a fade-or-
// reclaim shape and would be the same bet in a stack (read-pipeline.md: a stack is built only from survivors).
export const OVERLAP_PAIRS = Object.freeze([
  ["basis_x_cvd", "rsi_reset_deep"],
  ["level_reclaim", "level_reclaim_tight"],
  ["level_reclaim", "session_fade"],
  ["level_reclaim", "spot_absorb"],
  ["session_fade", "oi_div_reversal_4h"],
  ["confluence_follow", "funding_basis_split"],
  ["smart_follow", "smart_consensus_2x"],
  // The same rule on two windows (oi_div_reversal_4h runs oiDivReversalEvents with a 4h window): a 24h
  // fade usually contains a 4h one on the same coin and side, so stacked they are one bet.
  ["oi_div_reversal", "oi_div_reversal_4h"],
  // A parent and its one-sided read (2026-11-16, one-sided-reads-prereg.md): every event of the side read is the
  // parent's, so stacked they are one bet.
  ["session_fade", "session_fade_short"],
  ["oi_div_reversal_4h", "oi_div_reversal_4h_long"],
  // Batch 6 (2026-11-30): a coil that breaks often becomes a strong move on rising OI, and a tight opening range that
  // breaks is a flat tape breaking; counted at registration, 45 of 106 and 40 of 170 events within a day of oi_coil_break.
  ["oi_coil_break", "oi_trend_confirm"],
  ["oi_coil_break", "or_squeeze_break"],
  // btc_lead_lag_short (2026-12-06) is btc_lead_lag's own SHORT events: every one of its events is the parent's.
  ["btc_lead_lag", "btc_lead_lag_short"],
  // Batch 7 (2026-12-07): spot_lead_basis reads the basis LEVEL change where funding_basis_split reads the basis LEVEL
  // vs funding, and spot_buys_crowded_perp reads spot CVD where spot_absorb reads perp CVD; both spot reads fire on
  // the same spot-led move as the basis/split reads, so each pair is one bet for the count.
  ["funding_basis_split", "spot_lead_basis"],
  ["spot_absorb", "spot_buys_crowded_perp"],
  ["funding_basis_split", "spot_buys_crowded_perp"],
  // Batch 8 (2026-12-07): session_momentum_down_extreme is a subset of the parent's events by construction (same
  // coin, same side, same time), so it is one bet with session_momentum. Not session_fade: the opposite side of the
  // same NY open window, and overlap is same coin and side within 24h.
  ["session_momentum", "session_momentum_down_extreme"],
  // Batch 9 (2026-12-08): session_fade_up_normal is a subset of the parent's events by construction (same
  // coin, same side, same time), so it is one bet with session_fade. Not session_momentum: the opposite side of the
  // same NY open window, and overlap is same coin and side within 24h.
  ["session_fade", "session_fade_up_normal"],
  // Wave 1 (2026-12-08): disbelief_squeeze_long overlaps oi_trend_confirm (26% of its main-card events) and
  // oi_coil_break (36%) — partial, same coin and side within 24h, not the same bet. Not session_momentum: 56% of
  // its events land within 24h of a session_momentum event, but that read fires about 4 times a day, so most of
  // that is its base rate.
  ["oi_trend_confirm", "disbelief_squeeze_long"],
  ["oi_coil_break", "disbelief_squeeze_long"],
  // Wave 1 (2026-12-08): liquidation_flush_absorb overlaps basis_x_liqflush (59% of its main-card events) — partial,
  // same coin and side within 24h, not the same bet: basis_x_liqflush fired 577 times in the window, this read's 108
  // are the flush subset with funding reset, spot absorb, and a 0.5× ATR move. Not session_momentum: 50% of its
  // events land within 24h of a session_momentum event, but that read fires about 4 times a day, so most of that
  // is its base rate.
  ["basis_x_liqflush", "liquidation_flush_absorb"],
  // Wave 1 (2026-12-09): sfp_oi_trap overlaps level_reclaim (41% of its main-card events vs 22% at chance) —
  // partial, same coin and side within 24h, not the same bet: both fade a failed level break, but the SFP needs
  // the OI jump and the 2-bar close-back, and 59% of its events have no level_reclaim event within 24h.
  // Not session_momentum: 39% of its events land within 24h of one, but that is its base rate (39% placebo).
  ["level_reclaim", "sfp_oi_trap"],
  // oi_coil_break_v2 (oi-coil-break-v2-prereg.md): v1's rule with the cooldown applied in break order, so the same
  // bet: 120 of 132 main-card events identical since 2026-10-28 (the rest move to the break that came first). It
  // inherits v1's three pairs, the same events within a day of the same reads.
  ["oi_coil_break", "oi_coil_break_v2"],
  ["oi_coil_break_v2", "oi_trend_confirm"],
  ["oi_coil_break_v2", "or_squeeze_break"],
  ["oi_coil_break_v2", "disbelief_squeeze_long"],
  // batch 10 (2026-12-18, batch10-relative-reversal-prereg.md "Overlap", signed as written): relative_reversal fades a
  // coin's extreme 24h move against the 11-coin median; both OI-divergence reads fade an extreme move too. 32% of its
  // main-card events have an oi_div_reversal event within 24h (18% at chance), 43% an oi_div_reversal_4h one (30%).
  // btc_lead_lag (51 vs 40) and session_momentum (56 vs 43) sit near their base rates: borst kept them unpaired.
  ["oi_div_reversal", "relative_reversal"],
  ["oi_div_reversal_4h", "relative_reversal"],
  // batch 13 (2026-12-22, batch13-oi-coil-break-okx-prereg.md "Overlap", signed): oi_coil_break_v2 on OKX's open interest.
  // ONE idea with v1 and v2 (borst: "one idea passing, never two"): 46% of its main-card events are v2's too (30% at chance).
  ["oi_coil_break", "oi_coil_break_okx"],
  ["oi_coil_break_v2", "oi_coil_break_okx"],
  ["oi_coil_break_okx", "oi_trend_confirm"],
  ["oi_coil_break_okx", "or_squeeze_break"],
  ["oi_coil_break_okx", "disbelief_squeeze_long"],
  // batch 12 (2026-12-22, batch12-range-z-fade-prereg.md "Overlap", signed): both buy a dip (or sell a pop) that didn't
  // follow through. 42.3% of range_z_fade's main-card events are level_reclaim's too (20.5% at chance), so never two bets.
  ["level_reclaim", "range_z_fade"],
  // batch 14 (2026-12-23, batch14-xs-regime-momo-prereg.md "Overlap"): both go with the trend on the same coin. 73% of
  // xs_regime_momo's main-card events are within 24h of a bb_rsi_momentum one (49.5% at chance), so never two bets.
  ["bb_rsi_momentum", "xs_regime_momo"],
  // batch 15 (2026-12-23, batch15-oi-flush-snap-prereg.md "Overlap"): oi_flush_snap buys the turn after forced selling (or
  // sells it after forced buying). session_momentum: 51.3% of its main-card events (36.5% at chance). level_reclaim buys the
  // same sweep back (38.5% vs 25.0%). liquidation_flush_absorb is the same idea on another feed (33.3% vs 27.6%). Never two bets.
  ["oi_flush_snap", "session_momentum"],
  ["level_reclaim", "oi_flush_snap"],
  ["liquidation_flush_absorb", "oi_flush_snap"],
  // quiet_reclaim (2026-12-23, quiet-reclaim.md) is level_reclaim_tight on three coins, itself level_reclaim filtered: every one
  // of its events is both of theirs too, so the three are one bet.
  ["level_reclaim", "quiet_reclaim"],
  ["level_reclaim_tight", "quiet_reclaim"],
  // quiet_runner_* (2027-01-01, quiet-runner.md) are quiet_reclaim's own signals, one coin each, on another exit: one bet.
  ["level_reclaim", "quiet_runner_btc"],
  ["level_reclaim_tight", "quiet_runner_btc"],
  ["quiet_reclaim", "quiet_runner_btc"],
  ["level_reclaim", "quiet_runner_eth"],
  ["level_reclaim_tight", "quiet_runner_eth"],
  ["quiet_reclaim", "quiet_runner_eth"],
  ["level_reclaim", "quiet_runner_sol"],
  ["level_reclaim_tight", "quiet_runner_sol"],
  ["quiet_reclaim", "quiet_runner_sol"],
]);

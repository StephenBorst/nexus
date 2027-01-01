// ── Registered reads, frozen by fingerprint (borst 2026-11-20, pipeline-if-then.md "Reads no longer retire") ──────────
// One entry per registered read: the sha256 of the events its scoreboard generator fires on the fixed seeded tapes
// (workers/nexus-lab-api/readFingerprint.mjs), and how many. Recorded with the registration, never edited:
// readFingerprint.test.mjs recomputes each and fails on a difference. A read whose events change is a new read with a
// new name and date. A new registration adds its line in the same PR (print it: node workers/nexus-lab-api/readFingerprint.mjs).
// The 17 below were recorded on 2026-11-20, when this freeze replaced signed registrations; each read registered earlier
// on its own page, and these are the rules as they run today.
export const TAPES_SHA256 = "8b452c55974a11794127a4b31426cd251e5288e5cbf2decdb5d6873846a5a39e";

// Tape set 2 (workers/nexus-lab-api/readFingerprint.mjs fingerprintTapes2): set 1's tapes plus a seeded liq:hist
// series. Set 1 lacks liq:hist and must never be edited, so a read that needs liq:hist is fingerprinted on set 2.
export const TAPES2_SHA256 = "31e0de9338f6317eee8d94afbf6bc475161d33f37c3bc18817c7c19f57eae7dd";

// Tape set 3 (fingerprintTapes3): set 1's tapes with the 11-coin basket in their context, built from set 1's ETH / SOL /
// ARB tapes, BTC's, and seven more seeded tapes. For reads that need the whole main card (relative_reversal; and
// basis_relative_fade, whose context adds the nine basis coins' median basis built from the same tapes).
export const TAPES3_SHA256 = "20f8b751b4c10235db721ef12904376482116cc9537d9dd7cd56ae8a0a8e84a1";

// Tape set 4 (fingerprintTapes4): set 1's tapes plus a seeded OKX open-interest series (okxoi:hist's row shape), for
// oi_coil_break_okx and oi_flush_snap.
export const TAPES4_SHA256 = "a3940f6af3bc49e136b79b244c619da5136a669d771ed1256f4d1081f52daedd";

// Tape set 5 (fingerprintTapes5): BTC, ETH and SOL, 300 days from 2027-01-01, for slow_trend_*: it looks 120 days back and never
// trades before 2027-01-04, so no older set can see it.
export const TAPES5_SHA256 = "466f9a3077fa473fcd86e8aafda93c530c8d668494e274b509e40f44c8af73e0";

export const READ_FINGERPRINTS = Object.freeze({
  rsi_reset_deep: Object.freeze({ at: "2026-11-20", events: 48, sha256: "d683ee0b625b1a642f65853960ee425b18716fffd7310b7e0ee1f472e5e1ffb3" }),
  level_reclaim: Object.freeze({ at: "2026-11-20", events: 85, sha256: "4ee72442a922259aac81cf3bd394ef78901637d8a4b5b1df0dc900891400678b" }),
  oi_div_reversal: Object.freeze({ at: "2026-11-20", events: 48, sha256: "8d0a5a380bd1886435edf0fe6377c3a960c334535348a537d92e03f0063e1e34" }),
  session_momentum: Object.freeze({ at: "2026-11-20", events: 157, sha256: "26e089201c17db2a035a49aded23e1d47986ab06c3ecda8b91490d9a05410b5d" }),
  confluence_follow: Object.freeze({ at: "2026-11-20", events: 200, sha256: "d9be191d56919be9732a44940d94003f5828e2fb46ea2ca6b67cbf5ef4acf2d0" }),
  oi_div_reversal_4h: Object.freeze({ at: "2026-11-20", events: 45, sha256: "58e16fdc9d2bb9704b5130783837b846dc425432388a042111007880e5fdfdab" }),
  oi_coil_break: Object.freeze({ at: "2026-11-20", events: 82, sha256: "2c8f00ebe3bd6333f050bd393388f934bbb2053a6f684888620c1347ff99dba7" }),
  session_fade: Object.freeze({ at: "2026-11-20", events: 157, sha256: "948f79ad830d57cf84cc4e617e3f4fb6601a2d07ca78cdb91261916a511fc08a" }),
  level_reclaim_tight: Object.freeze({ at: "2026-11-20", events: 37, sha256: "b9d6e1fb94628020ac3a0384cc6c26c7832b3aaa4dc5fcc1a52171c958805920" }),
  spot_absorb: Object.freeze({ at: "2026-11-20", events: 154, sha256: "96b0125d2ca0d68bd1e0a3f29ffa2498000fffba892159f762c55a5c71a0c332" }),
  btc_lead_lag: Object.freeze({ at: "2026-11-20", events: 339, sha256: "94c35e5355d48d2d5fcd3f79cd57b26b782a106644d7b99ebcb75ef6f67a1985" }),
  funding_basis_split: Object.freeze({ at: "2026-11-20", events: 191, sha256: "d14f17689f366ecd16b586bd56cdf7766c5e5fa9ae6eb8f466406a350cd456b0" }),
  smart_consensus_2x: Object.freeze({ at: "2026-11-20", events: 243, sha256: "56021bdb3dd71ee832bc1dd2f04a083db9160abd343b681ca261967267843c2c" }),
  shelf_breakdown_short: Object.freeze({ at: "2026-11-20", events: 4, sha256: "1da911d46b0e47eccaa9e4a2533456d2edaa09e86669caf2d7062fcb017eb754" }),
  bb_rsi_momentum: Object.freeze({ at: "2026-11-20", events: 294, sha256: "d99ea16cf1d749dbe1a6f97794f637074323c794c83fd8b7104b66ea2069ec26" }),
  session_fade_short: Object.freeze({ at: "2026-11-20", events: 77, sha256: "857acd382b4ef38f723d4e5e0c62da3574ee2e20572de06086ce56e836d183ef" }),
  oi_div_reversal_4h_long: Object.freeze({ at: "2026-11-20", events: 18, sha256: "d11b0de2adecb9d65b2eeddbefe25aece0e5f8a3d2401e341fb2792e5e165219" }),  // batch 6, registered 2026-11-30 (signed by borst in session)
  oi_trend_confirm: Object.freeze({ at: "2026-11-30", events: 62, sha256: "2c2a384724a50b2f25d5ae91066b89d4ed1641f2913bddfcd0f90f74fef54ca2" }),
  or_squeeze_break: Object.freeze({ at: "2026-11-30", events: 86, sha256: "ed7c4a2860ed2dfa75e42c1ba3b9472176785253545eaa19bc380eaaa60a86f6" }),
  // one-sided read, registered 2026-12-06 (signed by borst in session): btc_lead_lag's own SHORT events
  btc_lead_lag_short: Object.freeze({ at: "2026-12-06", events: 171, sha256: "e95e04c7a9c9c550fc875f5524b7b4d2c798b8773e4348e9a87ab518bcfe015f" }),
  // batch 7, registered 2026-12-07 (signed by borst in session): spot leads a flat perp, and spot CVD into a crowded perp
  spot_lead_basis: Object.freeze({ at: "2026-12-07", events: 207, sha256: "510581f07cc46b47c8260595c82e026fccb37c65b79575f2f2c5b8722ec5ee22" }),
  spot_buys_crowded_perp: Object.freeze({ at: "2026-12-07", events: 182, sha256: "c581e21430af52c7a065f5366ebee0cf3a110f2549d1e24fc098331ca22155f1" }),
  // batch 8, registered 2026-12-07 (signed by borst in session): the parent session_momentum rule, gated to DOWN x EXTREME
  session_momentum_down_extreme: Object.freeze({ at: "2026-12-07", events: 12, sha256: "43d07a48261e162408f0553cafe4b3281adc4650594208501d50265965e4e025" }),
  // batch 9, registered 2026-12-08 (signed by borst in session): the parent session_fade rule, gated to UP x NORMAL
  session_fade_up_normal: Object.freeze({ at: "2026-12-08", events: 55, sha256: "7c392d85004483479f0ea8bae4c45d37a8e9f9ed86d0984fc854c0502f7f0abe" }),
  // wave 1, registered 2026-12-08 (signed by borst in session): 24h-high breakout while funding sits at or below its own 30-day median
  disbelief_squeeze_long: Object.freeze({ at: "2026-12-08", events: 69, sha256: "1c686557798b974ac1e098a3e0783aa419f7c1d8e9215293672038ed20a9b18d" }),
  // wave 1, registered 2026-12-08 (signed by borst in session, main-card-only): liquidation flush absorbed by spot,
  // funding reset, 0.5× 4h ATR move. Fingerprinted on tape set 2 (it needs liq:hist, which set 1 lacks).
  liquidation_flush_absorb: Object.freeze({ at: "2026-12-08", events: 8, sha256: "48f45eea4158c916945a998d8685fa42af4eeafa7556b0f4c9a3e4f48eeac452" }),
  // wave 1, registered 2026-12-09 (signed by borst in session): 24h extreme swept on an OI jump, close back
  // inside within 2 bars — fade the failed sweep. Fingerprinted on tape set 1 (oi + candles only).
  sfp_oi_trap: Object.freeze({ at: "2026-12-09", events: 10, sha256: "b13846d2b2e04388bfa1d35eae7bd7024e41bf3880d4f0b82d0fa2206480b4a2" }),
  // oi_coil_break_v2 (oi-coil-break-v2-prereg.md): oi_coil_break with the cooldown applied in break order. Same event
  // count as v1 on tape set 1 (82), a different hash: the events that move are the ones v1 let a later break erase.
  oi_coil_break_v2: Object.freeze({ at: "2026-12-12", events: 82, sha256: "6febf1ef2cdc5dde9c6317fa5a118582360243d1877788743535433a60378897" }),
  // batch 10, registered 2026-12-18 (signed by borst in session): the coin's 24h move against the 11-coin median, at its
  // own 3rd / 97th percentile, faded. Fingerprinted on tape set 3 (it needs the whole main card in its context).
  relative_reversal: Object.freeze({ at: "2026-12-18", events: 90, sha256: "5c976ff2089e7ea487ce19f279a0992c1400ff0a04489bea9c886255fa2959fb" }),
  // batch 11, registered 2026-12-19 (signed by borst, PR #764): the coin's basis against the nine basis coins' median
  // basis, at its own 3rd / 97th percentile, faded. Fingerprinted on tape set 3 (the basis group in its context).
  basis_relative_fade: Object.freeze({ at: "2026-12-18", events: 81, sha256: "042b1eaebb0f2f6999b700362c7bf24e0ae045357f3a7fbddc225c7c953c10a5" }),
  // batch 13, registered 2026-12-22 (signed by borst in session): oi_coil_break_v2's rule on OKX's open interest.
  // Fingerprinted on tape set 4 (set 1 has no OKX series). v2's own line above is unmoved.
  oi_coil_break_okx: Object.freeze({ at: "2026-12-22", events: 68, sha256: "022215559a5b9f927f6d3e07e73e8c47f06e93a62cba9c6dbb71a8773c094630" }),
  // batch 12, registered 2026-12-22 (signed by borst in session): flat for three days, then stretched from its own average,
  // faded. Fingerprinted on tape set 1 (it reads candles only).
  range_z_fade: Object.freeze({ at: "2026-12-22", events: 77, sha256: "0bec03f800da8cd91d62c7bf3df2cb78558e3f0400330fc3e142b86bd71ceaec" }),
  // batch 14, registered 2026-12-23 (borst's go, paper only): the strongest coins vs BTC on a dip, the weakest on a bounce,
  // with BTC's 4h trend. Fingerprinted on tape set 3 (it ranks the whole main card).
  // batch 15, registered 2026-12-23 (paper only): the turn after OKX's open interest and price both dropped hard. Tape set 4.
  oi_flush_snap: Object.freeze({ at: "2026-12-23", events: 31, sha256: "0902eefb660c1661ea1adb199191f2350c3e4f7862e29c84ad270e0693f50350" }),
  xs_regime_momo: Object.freeze({ at: "2026-12-23", events: 70, sha256: "c5c27a9c33ecbdd1b42b1b11393d5ff3b052c301c0da47aabdebe288af6d3be6" }),
  // 2026-12-23 (borst, paper only): level_reclaim_tight on BTC, ETH and SOL only. Tape set 1; its ARB tape fires nothing, by design.
  quiet_reclaim: Object.freeze({ at: "2026-12-23", events: 25, sha256: "29fdc802c9496a27b8c3f912a5bcdad538f295e7ff8f1c81103a4525867dcb00" }),
  // 2027-01-01 (borst, paper only): quiet_reclaim's signals one coin each, on the runner exit. Set 3's own BTC, ETH and SOL tapes.
  quiet_runner_btc: Object.freeze({ at: "2027-01-01", events: 11, sha256: "cd5fe959de01707aae1c288734f21dd98a95e1f6656bd39f6b87e68dea5dadcb" }),
  quiet_runner_eth: Object.freeze({ at: "2027-01-01", events: 11, sha256: "bb3f26378c44b2f872ff5215436bf7b4e8423750b02ba7557ee7e29891f4d47e" }),
  quiet_runner_sol: Object.freeze({ at: "2027-01-01", events: 14, sha256: "94d3868664b40ee8bac62ac340ec51e43979327e8789ceec6b1cdc402faf9350" }),
  // 2027-01-01 (borst, paper only): the daily trend, held a week at a time, one coin each. Tape set 5.
  slow_trend_btc: Object.freeze({ at: "2027-01-01", events: 45, sha256: "228b611bc5b712b7a606f8decdfe7fe424a368413cd78d21539b6e778ebe0fd8" }),
  slow_trend_eth: Object.freeze({ at: "2027-01-01", events: 20, sha256: "e0f6caaa038cec62bd559f84dcd8a1454902fc68e46f98c8142ef4b14fec1873" }),
  slow_trend_sol: Object.freeze({ at: "2027-01-01", events: 26, sha256: "7ff6629635445811f9cabe353e778522936ab429ff82ddb83dae3ceb39f5d3f6" }),
});

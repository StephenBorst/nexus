// ── House paper runs: one keyless paper wallet per registered read (borst 2026-11-17, step 2) ─────────────────────────
// Every registered read gets a paper record that starts accruing at once, so its paper run doesn't wait for a person to
// make a wallet. Its whole record is public on /proof, after fees and funding (GET /signals/story).
//
// The id is a hash, not a wallet: "0x" + the first 40 hex of sha256("nexus/house-paper/v1/" + read). No private key
// is known for it, so nobody can sign for it: no owner signature (requireOwner), no trading key, no live order. It is
// paper by construction, and the agent routes and exec refuse anything else for it anyway (house paper = read only).
//
// Who: every registered read except one that already has its own paper wallet (level_reclaim, oi_div_reversal_4h). Since
// 2026-12-22 (docs/research/open-observatory.md) a run needs no signed page. session_momentum runs too: it is the event
// session_fade trades the other way, so the two are one family on both sides. A new registration adds its read here in
// the same PR (housePaper.test.mjs fails otherwise).
//
// What: the same config the two hand-made paper wallets run (the graded exit, the 11 main-card coins, no filters, caps
// wide enough never to bind), with signalMode REGISTERED_READ + read (the brain runs the scoreboard's own generator,
// workers/nexus-lab-api/registeredReadLive.mjs).
import { LEVEL_RECLAIM_PAPER_CONFIG } from "./levelReclaim.mjs";
import { exitKeyOfRead, contractOfRead } from "./readExit.mjs";
import { coinsOfRead } from "./readCoins.mjs";

export const HOUSE_PAPER_TAG = "nexus/house-paper/v1/";

// Computed once from the tag (housePaper.test.mjs recomputes each). Frozen: an id never changes for its read.
export const HOUSE_PAPER_IDS = Object.freeze({
  rsi_reset_deep: "0x9a61b0888a84ed40f7b4d783400aec8ae1eedcbd",
  oi_div_reversal: "0x41783694fa09bc07b31ca4f067dc09a4bde6802b",
  confluence_follow: "0x3f326e6d1c6b71bc3ae64605d5045ef8ef847479",
  oi_coil_break: "0xf94fc07c972f7a922150bcd7e347a3f4ef7c0ec0",
  session_fade: "0xbaab05e8809ffd7706d9103647a74fe56739bdfc",
  level_reclaim_tight: "0xe8dbf959e6b0f932b49caf99d06f3547ad22f663",
  spot_absorb: "0x66a13127c59f36c97a9285df48cc56089adb1583",
  btc_lead_lag: "0x97371cec6dc63aa0e9c0747110e5e3042b6217a5",
  funding_basis_split: "0xbe07c41cb236e57a0bcdfc6a521a482187eae0c0",
  smart_consensus_2x: "0xc84313955e8a30fc3e719df67248c2bfa610f896",
  shelf_breakdown_short: "0x161d743f8a4557c76c9d5871dfe85f157619e555",
  bb_rsi_momentum: "0x955010226b3a2124790aba173950cfa826569258",
  session_fade_short: "0xccc0821fac9d5083006fc56322eddf4804407de5",
  oi_div_reversal_4h_long: "0x8ab3611f863ce15295db684376bc1884abae738f",
  oi_trend_confirm: "0xbec361b3d88aee432434a3e2022d9ab3b6863b9f",
  or_squeeze_break: "0xfea78c613045d634aba00b4ea814457306b07643",
  btc_lead_lag_short: "0x8c7221d782bccc6af1bb011c14f9d5e98be889d3",
  spot_lead_basis: "0x5ae748fbc07bf285acd5c589cb650f5f4da91554",
  spot_buys_crowded_perp: "0xdcb12515d8e8c68e697072876afbebbc2f3169ef",
  session_momentum_down_extreme: "0xbf32d2a47f4c8e101ac5ba44a22b28368983fd79",
  session_fade_up_normal: "0xa39054b3e06cab218b34986dfe1c32cc3f156d39",
  disbelief_squeeze_long: "0x0f03465533e1d0d492aa00306fb754508c86f333",
  liquidation_flush_absorb: "0xd4c02135875fa7db1ee46edf0b7ce3b53ec0b9e2",
  sfp_oi_trap: "0x70c48c1c9b17dd800bd3a97a95262469ea41226d",
  oi_coil_break_v2: "0x600bc5b54f45fb0c95ec1265fb2c80546aceb95f",
  relative_reversal: "0xc1fad854d87a081854e493db78fd7ccf699a2282",
  session_momentum: "0x3bee131b44e862b40cf5dfaf231353ede548c878",     // borst 2026-12-22, open observatory: every read runs
  basis_relative_fade: "0xfddc126afde18775b9899e8a391e3d24addb56ac",  // borst 2026-12-22, open observatory
  oi_coil_break_okx: "0xea8d1106e8409081a5484bfb093f017dfbcd92d4",
  range_z_fade: "0x78d6b6fae635ce270d9443219b421a8e92117a9e",
  xs_regime_momo: "0x07eac316776a99978a82b83fbbcb7a29557ce9e8",
  oi_flush_snap: "0x84a9e2d2c40d746128b5de5959e010a197519795",
  quiet_reclaim: "0x3c38abe9cc80fd85da0a62e291139e442ec57bb2",
  quiet_runner_btc: "0x64783200d9017df382e4c04747985bc986a7fa50",
  quiet_runner_eth: "0xc67390f2d8bee78378ec0b52b2971337a6c0675d",
  quiet_runner_sol: "0xcfda9af60c2ad81939820e62b9ab6c9b5ca1c35d",
  slow_trend_btc: "0x331344ae91fae9e83e53fe9e5cea47b3d704fb23",
  slow_trend_eth: "0x65dff6ea418949eb766e5e1f7c1f7a9b9cafa709",
  slow_trend_sol: "0x5ccbfa871c75b76d40313f1be68560ecb0c750e4",
});
/** Registered reads with no house run, and why. */
export const HOUSE_PAPER_SKIP = Object.freeze({
  level_reclaim: "has its own paper wallet",
  oi_div_reversal_4h: "has its own paper wallet",
});

// ── The wide-stop runs (docs/research/exit-wide-stop-prereg.md Part 2, signed by borst 2026-12-11) ──────────────────────
// One keyless paper run per read registered at signing (all 27, session_momentum and the two reads with their own wallets
// included), trading the read's house config with ONE field changed: exitContract "R_CONTRACT_WIDE" (stop 2.0× H4 ATR).
// Id = "0x" + the first 40 hex of sha256("nexus/house-paper-wide/v1/" + read): the page's table, pinned by
// exitWideStop.test.mjs. No key exists for any of them: paper by construction, read-only on every agent route.
export const HOUSE_PAPER_WIDE_TAG = "nexus/house-paper-wide/v1/";
export const HOUSE_PAPER_WIDE_IDS = Object.freeze({
  rsi_reset_deep: "0x2edf06be6d1fce09d3ebd8762a1379c67febc445",
  level_reclaim: "0xea4a3e90cef97531c66334ec6da354085b0e1bed",
  oi_div_reversal: "0xf383fb0b432c03df4dfdba4aef42ff804476c396",
  session_momentum: "0xeac35440368f62ee9bbb1444be115945d250fe02",
  confluence_follow: "0x4ae4ba1df91d121a0ccca95f1770164ded06e18e",
  oi_div_reversal_4h: "0x410d2886203186a78e61d1b46362b490c8989d9d",
  oi_coil_break: "0x03382c9d3def8be2dece60187b468b52c5a3deeb",
  session_fade: "0x827c815edd676d7bb2a7a164aafd27d7e5286b63",
  level_reclaim_tight: "0x84c578df123131e6bda45944c547a9f68e3eba40",
  spot_absorb: "0x09a5d47b49295152d13268ec2ec7f1a788c30a6a",
  btc_lead_lag: "0x8cb9c870de7b6291e330334c39ac28a89b29f806",
  funding_basis_split: "0x3dba3e690ddd77dc4af77dcc60bca5215ec5b45a",
  smart_consensus_2x: "0x04eec7e9e71625ca94365b1b7a29855459e08d14",
  shelf_breakdown_short: "0x62ad73e5e8af10197ed1293a606bf1546c2ef710",
  bb_rsi_momentum: "0x72fc0ad381606156e3115507234888184a1dc12b",
  session_fade_short: "0x812f95dbe812993d6a139e194174367fee2aec5d",
  oi_div_reversal_4h_long: "0x870ed5538e505b14cec51e0cec4a9fca4a1c9bc9",
  oi_trend_confirm: "0xa47934c5a711bdf4040dec93b94d5cf2415c2575",
  or_squeeze_break: "0x0efbfebf3f628d9d76a2c644d4d52b9a3bd5d4e7",
  btc_lead_lag_short: "0xe7f0cc16b229432595049751bfca999adadc8513",
  spot_lead_basis: "0x1c21560d4167bdcaeae91cd3cec42bbec1f4a1a1",
  spot_buys_crowded_perp: "0xb8ae11e0759b606f9a291e723cca6c2206804dcb",
  session_momentum_down_extreme: "0xae27eb492377d725a0115971f99bd0f2429209b9",
  session_fade_up_normal: "0x1d6c9e3f7ee56046410f3c880996ff56e376d952",
  disbelief_squeeze_long: "0xbe1f8a9eda97d0f70b15bd9055b2902577543ae0",
  liquidation_flush_absorb: "0xa177f82d000c31ece72f538d06357ad2a47d254a",
  sfp_oi_trap: "0x41e0759db4c3802a1e775fe18bde32c3f8b9de3e",
});

// ── The yardstick bots (open observatory step 3, 2026-12-22) ───────────────────────────────────────────────────────────
// Two keyless paper runs that are not registered reads: a coin flip and the family-agreement bot. Rules, frozen:
// app/lib/yardstickBots.mjs. Same exit, coins, size and costs as every house run. They are never live and are left
// out of every total and family count.
// Id = "0x" + the first 40 hex of sha256("nexus/house-paper-yardstick/v1/" + name).
export const YARDSTICK_TAG = "nexus/house-paper-yardstick/v1/";
export const YARDSTICK_MODE = "YARDSTICK";
export const YARDSTICK_IDS = Object.freeze({
  coin_flip: "0xccf1506edaea430d3dc145c2c5c57f0f0462ffe5",
  family_agreement: "0x84536695d71356d68407299749b8435beb8dc984",
});

const HOUSE_IDS = new Set(Object.values(HOUSE_PAPER_IDS));
const WIDE_IDS = new Set(Object.values(HOUSE_PAPER_WIDE_IDS));
const YARD_IDS = new Set(Object.values(YARDSTICK_IDS));
/** Is this address a house paper run, on either contract, or a yardstick bot? (lowercase or not) The agent routes 403 every non-GET for one
 *  and exec refuses any non-PAPER entry for one. */
export const isHousePaper = (address) => { const a = String(address || "").toLowerCase(); return HOUSE_IDS.has(a) || WIDE_IDS.has(a) || YARD_IDS.has(a); };
/** Is this address one of the wide-stop runs? */
export const isHousePaperWide = (address) => WIDE_IDS.has(String(address || "").toLowerCase());
/** The read a house paper id runs, or null. */
export const housePaperRead = (address) => Object.keys(HOUSE_PAPER_IDS).find((r) => HOUSE_PAPER_IDS[r] === String(address || "").toLowerCase()) || null;

/** The config a house paper run is set up with (and must keep). */
export function housePaperConfig(read) {
  if (!HOUSE_PAPER_IDS[read]) throw new Error(`${read} has no house paper run`);
  return readPaperConfig(read);
}

/**
 * Any registered read on paper, at its exact rule: what a house run trades, and what the Strategy Shelf loads into a
 * user's agent (borst 2026-11-22, "open the shelf"). The brain refuses it anywhere but PAPER (registeredReadRefusal) and
 * lab-api refuses the graded exit live (gradedExitRefusal), so it can't become a live config by an edit.
 */
export function readPaperConfig(read) {
  // level_reclaim's paper wallet config, field for field, with this mode and read (housePaper.test.mjs pins it), on the
  // read's own exit (the house contract unless readExit.mjs names another) and its own coins (the 11 unless readCoins.mjs does)
  return {
    ...LEVEL_RECLAIM_PAPER_CONFIG,
    signalMode: "REGISTERED_READ",
    read,
    exitContract: exitKeyOfRead(read),
    maxHoldHours: contractOfRead(read).maxHoldH,
    symbols: coinsOfRead(read)?.map((c) => `PERP_${c}_USDC`) ?? [...LEVEL_RECLAIM_PAPER_CONFIG.symbols],
    takeProfits: [],
  };
}

/** The config a wide-stop run is set up with (and must keep): the read's house config, exitContract R_CONTRACT_WIDE,
 *  nothing else changed (the page's Part 2 rule 1). `readPaperConfig`, not `housePaperConfig`: level_reclaim,
 *  oi_div_reversal_4h and session_momentum have no house run on the house contract, but each has a wide one. */
export function housePaperWideConfig(read) {
  if (!HOUSE_PAPER_WIDE_IDS[read]) throw new Error(`${read} has no wide-stop paper run`);
  return { ...readPaperConfig(read), exitContract: "R_CONTRACT_WIDE" };
}

/** The config a yardstick bot is set up with (and must keep): a house run's config, with its own mode and name. */
export function yardstickConfig(name) {
  if (!YARDSTICK_IDS[name]) throw new Error(`${name} is not a yardstick strategy`);
  const { read: _read, ...rest } = readPaperConfig(name);
  return { ...rest, signalMode: YARDSTICK_MODE, bot: name };
}

/**
 * What the setup job does for one house run, from what is stored. Pure.
 * @returns {{ action: "create" | "keep" | "mismatch", config?: object, why?: string }}
 */
export function housePaperPlan(read, storedConfig, { wide = false, yardstick = false } = {}) {
  const want = yardstick ? yardstickConfig(read) : wide ? housePaperWideConfig(read) : housePaperConfig(read);
  if (storedConfig == null) return { action: "create", config: want };
  // never rewritten: a changed config would cut the record in two. A difference is reported, never "fixed".
  const same = JSON.stringify(canon(storedConfig)) === JSON.stringify(canon(want));
  return same ? { action: "keep" } : { action: "mismatch", why: `${read}${wide ? " (wide stop)" : ""}: stored config differs from the house config` };
}
function canon(o) {
  if (Array.isArray(o)) return o.map(canon);
  if (o && typeof o === "object") return Object.fromEntries(Object.keys(o).sort().map((k) => [k, canon(o[k])]));
  return o;
}

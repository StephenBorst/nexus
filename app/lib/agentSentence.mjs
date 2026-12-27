// ── What one sentence asks an agent to do, read by code (borst 2026-12-27, Ask Nexus builds an agent) ─────────────────────
// "Run Quiet reclaim on BTC/ETH/SOL, scale half at 1.5R, trail the rest, on Dry run" → the settings it names, and everything in it
// that isn't a setting. No AI: it works with no key, gives the same answer every time, and is what an AI's own reading is checked
// against (agentDraft.mjs). It only reads. What may run is decided by forkConfig.mjs, and nothing here starts anything.
import { REGISTERED_READS } from "./readPipeline.mjs";
import { HOLDOUT_COINS } from "./recordedUniverse.mjs";
import { LEVEL_RECLAIM_MAIN_SYMBOLS } from "./levelReclaim.mjs";
import { BASIS_STRATEGIES } from "./basisAgent.mjs";
import { shortName } from "./strategyNames.mjs";

export const SENTENCE_MAX = 600;

// ── Strategies by name ──────────────────────────────────────────────────────────────────────────────────────────────────
const flat = (s) => ` ${String(s).toLowerCase().replace(/×/g, " x ").replace(/[^a-z0-9.$%]+/g, " ").trim()} `;
/** The same with its pauses kept, as " , ". */
const clauses = (s) => ` ${String(s).split(/[,;:!?\n()]+|\.(?=\s|$)/).map((p) => flat(p).trim()).filter(Boolean).join(" , ")} , `;
/** Every strategy a sentence can name: the registered ones (a stopped one too, so it can be said) and Basis fade. */
export const STRATEGIES = Object.freeze([
  ...REGISTERED_READS.map((r) => ({ id: r.axis, name: shortName(r.axis), stopped: r.status === "stopped" })),
  ...Object.entries(BASIS_STRATEGIES).map(([id, b]) => ({ id, name: b.name, stopped: false })),
]);
const MORE_NAMES = { basis_fade: ["basis extreme fade", "basis extreme"], basis_cvd: ["basis x cvd", "basis cvd", "basis fade with cvd"], smart_consensus_2x: ["smart money consensus", "2x smart money"], sfp_oi_trap: ["sfp trap", "sfp", "sweep trap"], or_squeeze_break: ["opening range breakout"], btc_lead_lag: ["btc lead lag"], oi_coil_break: ["coil break"] };
const NAMES = STRATEGIES.flatMap((s) => [s.name, s.id, ...(MORE_NAMES[s.id] ?? [])].map((n) => ({ id: s.id, at: flat(n), re: new RegExp(` ${flat(n).trim().split(" ").join("(?: ,)? ").replace(/([.$%])/g, "\\$1")}(?= )`, "g") }))).sort((a, b) => b.at.length - a.at.length);
// One word several strategies share: it narrows the choice, it never makes it.
const FAMILY_WORDS = ["momentum", "reclaim", "coil", "divergence", "basis", "squeeze", "sweep", "liquidation", "breakout", "reversal"];
const FAMILY_OF = { breakout: ["or_squeeze_break", "oi_coil_break_v2"], reversal: ["relative_reversal", "oi_div_reversal_4h"] };

/** The strategies named in full (`ids`), the text without them, and the ones one shared word could mean (`maybe`). */
export function strategiesIn(text) {
  let rest = flat(text);
  const ids = [];
  for (const n of NAMES) {
    if (!rest.includes(n.at)) continue;
    rest = rest.split(n.at).join(" , ");
    if (!ids.includes(n.id)) ids.push(n.id);
  }
  const word = ids.length ? null : FAMILY_WORDS.find((w) => rest.includes(` ${w} `));
  const maybe = !word ? [] : FAMILY_OF[word] ?? STRATEGIES.filter((s) => flat(s.name).includes(` ${word} `)).map((s) => s.id);
  return { ids, maybe, word, rest: rest.replace(/[\s,]+/g, " ").trim() };
}

// ── Coins ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Every coin a strategy here can be recorded on, delisted ones included (so they can be said). */
export const KNOWN_COINS = Object.freeze([...new Set([...LEVEL_RECLAIM_MAIN_SYMBOLS.map((s) => s.slice(5, -5)), ...HOLDOUT_COINS])]);
const COIN_NAMES = { bitcoin: "BTC", ethereum: "ETH", ether: "ETH", solana: "SOL", ripple: "XRP", dogecoin: "DOGE", avalanche: "AVAX", chainlink: "LINK", worldcoin: "WLD", arbitrum: "ARB", hyperliquid: "HYPE", zcash: "ZEC", injective: "INJ", ethena: "ENA" };
const ALSO_WORDS = new Set(["LINK", "NEAR", "PUMP", "HYPE"]); // ordinary words too: a coin only in capitals or after a $
const NOT_COINS = new Set("AGENT ALL ASK BUY CLOSE COIN COINS ETHER EXIT FADE HALF HOLD LONG MODE SELL SHORT START STOP SYSTEM TRADE TRAIL AI API AM AND ATR ATRS BB BE BEP BOS CEX CPI CVD DCA DEX DM DRY EMA ETF EU FED FOMC FOMO FOR FVG GDP HTF I IF IN IT LIVE LTF MACD MAX MIN MY NFP NO NOT NOW NY OI OK OKX ON OR PAPER PCE PM PNL PPI PRO R ROI RR RSI RUN SFP SL SMA THE TO TP TWAP UK US USA USD USDC USDT UTC VWAP WITH X".split(" "));

const BOT = /^bots?$/i; // people say it, so it is read; no screen of ours prints it

/** Coins named: known ones in any case, any other ticker in capitals or after a $. */
function coinsIn(text) {
  const shout = !/[a-z]/.test(text); // all in capitals: capitals say nothing, so only known coins count
  const out = [];
  for (const m of text.matchAll(/(\$?)\b([A-Za-z][A-Za-z0-9]{1,11})\b/g)) {
    const [, dollar, w] = m, up = w.toUpperCase().replace(/^PERP(?=[A-Z])/, ""), caps = w === w.toUpperCase();
    const coin = Object.hasOwn(COIN_NAMES, w.toLowerCase()) ? COIN_NAMES[w.toLowerCase()]
      : KNOWN_COINS.includes(up) && (!ALSO_WORDS.has(up) || caps || dollar) ? up
      : dollar || (caps && !shout && w.length <= 7 && !NOT_COINS.has(up) && !BOT.test(up)) ? up : null;
    if (coin && !out.includes(coin)) out.push(coin);
  }
  // "trades link and near", "on link": in a list of coins those words are coins whatever their case
  for (const m of text.matchAll(/\b(?:on|trades?|trading|for)\s+((?:\$?[A-Za-z]{2,12}\s*(?:[,/&+]|\band\b)?\s*)+)/gi)) {
    for (const w of m[1].split(/[\s,/&+]+/).filter((x) => x && x.toLowerCase() !== "and")) {
      const up = w.replace("$", "").toUpperCase(), coin = (Object.hasOwn(COIN_NAMES, w.toLowerCase()) ? COIN_NAMES[w.toLowerCase()] : null) ?? (KNOWN_COINS.includes(up) ? up : null);
      if (!coin) break;
      if (!out.includes(coin)) out.push(coin);
    }
  }
  return out;
}

// ── Numbers ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
const SMALL = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20, thirty: 30, fifty: 50 };
const SMALL_RE = Object.keys(SMALL).join("|");
/** Numbers written out, as digits: "one and a half r" → "1.5 r", "five hundred" → "500", "2k" → "2000". */
export const digits = (s) => String(s)
  .replace(/(\d),(?=\d{3}\b)/g, "$1")
  .replace(new RegExp(`\\b(${SMALL_RE}|\\d+) and a half\\b`, "gi"), (_, a) => String((SMALL[a.toLowerCase()] ?? Number(a)) + 0.5))
  .replace(new RegExp(`\\b(${SMALL_RE}|a) (hundred|thousand|grand)\\b`, "gi"), (_, a, b) => String((SMALL[a.toLowerCase()] ?? 1) * (b.toLowerCase() === "hundred" ? 100 : 1000)))
  .replace(new RegExp(`\\b(${SMALL_RE})\\b`, "gi"), (w) => String(SMALL[w.toLowerCase()]))
  .replace(/\b(\d+(?:\.\d+)?)k\b/gi, (_, n) => String(Number(n) * 1000));
/** Every number in a text, however it was written. */
export const numbersIn = (text) => [...digits(text).matchAll(/\d+(?:\.\d+)?|\.\d+/g)].map((m) => Number(m[0]));

// ── What a draft leaves out, and why ────────────────────────────────────────────────────────────────────────────────────
// Read from the person's own words, never from an AI's list, so nothing asked for can go missing quietly.
const OUT = [
  ["macro", /\b(cpi|ppi|pce|fomc|nfp|the fed|fed (?:day|meeting|decision)s?|jobs report|payrolls?|macro|rate decisions?|economic (?:data|calendar|events?)|news)\b/,
    "Pausing around CPI, the Fed and other news: held until our study of it ends, June 2027 at the latest."],
  ["weekend", /\bweekends?\b/, "Skipping weekends: held until our study of it ends, June 2027 at the latest."],
  ["whales", /\b(whales?|smart money|top (?:traders?|wallets?)|big wallets?|insiders?|copy (?:trad\w+|wallets?))\b/,
    "Following whales or top wallets: that filter isn’t measured yet, so it stays off."],
  ["trend", /\b((?:with|against|only in|in|follow(?:ing)?) (?:the |an? )?(?:\w+ )?(?:up|down)?trend|trend filter|(?:up|down)trends?|trending|regime|ema|moving averages?)\b/,
    "A trend filter: in our tests so far it made no clear difference, so it isn’t offered."],
  ["stress", /\b(market stress|stress(?:ed)? (?:hours?|filter)|crash(?:es)?)\b/, "A market-stress filter: in our tests so far it made no clear difference, so it isn’t offered."],
  ["volatility", /\b(volatil\w+|chop(?:py)?)\b/, "A volatility filter: not measured yet, so it stays off."],
  ["session", /\b((?:us|eu|london|asia|asian|new york|ny|european) (?:session|hours|open)|session filter|(?:only|just) (?:during|between)|at night)\b/, "Trading only at certain hours: not measured yet, so it stays off."],
  ["side", /\b(long only|only longs?|longs? only|no shorts?|short only|only shorts?|shorts? only|no longs?|don.?t short|never short)\b/, "One side only: the strategy picks the side itself."],
  ["invert", /\b(invert\w*|revers(?:e|ed) (?:it|the signals?|signals?)|opposite|fade (?:the )?(?:bot|strategy|signals?)|flip(?:ped)? (?:it|the signals?))\b/, "Flipping its signals: that would be a different strategy, with no record of its own."],
  ["dca", /\b(dca|averag(?:e|ing) (?:in|down)|martingale|double (?:down|up)|grid|pyramid\w*|scale in)\b/, "Adding to an open trade: a copy opens each trade once."],
  ["limits", /\b((?:max|daily|weekly) (?:daily )?(?:loss|trades|drawdown)[^,.;]*|(?:stop|pause) (?:after|for the day)[^,.;]*|lose more than[^,.;]*|\d+ trades? (?:a|per) day|cool ?down[^,.;]*|\d+ loss(?:es)? in a row)/, "Daily limits and loss pauses: set those on the Agent tab once it runs."],
  ["risk", /\brisk(?:ing)? (?:only )?(?:\$ ?)?\d+(?:\.\d+)?(?: ?%| dollars| usdc?)?(?: (?:a|per|each) trade)?/, "Sizing by risk: a copy is sized by margin and leverage. Fixed risk is on the Agent tab."],
  ["alerts", /\b(telegram|alert me|notify me|notifications?|text me)\b/, "Alerts: link Telegram on the Agent tab once it runs."],
  ["pct_stop", /\b(?:stop(?: loss)?|sl|trail(?:ing)?(?: stop)?|target|tp|take profits?)(?: (?:at|of|by))? \d+(?:\.\d+)? ?(?:%|percent)/, "A % stop, target or trail: here they are set in R, so each coin gets a distance that fits it."],
  ["part", /\b(?:a )?(?:(?:third|quarter)|(?:10|20|25|30|33|40|60|70|75|80|90) ?(?:%|percent))(?: (?:off|out|at))/, "Taking off anything but half: only half can come off early."],
];
const OUT_LINE = Object.freeze(Object.fromEntries(OUT.map(([id, , line]) => [id, line])));
export const outLine = (id) => OUT_LINE[id];
/** The ids of everything asked for that a draft leaves out on purpose. The strategy's own name never counts ("Smart money 2x"). */
export function leftOutIn(text) {
  const t = withoutNames(digits(text));
  return OUT.filter(([, re]) => re.test(t)).map(([id]) => id);
}
const withoutNames = (text) => { let t = clauses(text); for (const n of NAMES) t = t.replace(n.re, " , "); return t; };

const CAREFUL = /\b(safe(?:st|r|ly)?|conservative|careful|cautious|low[- ]risk|small(?:est)?|beginner|starter)\b/i;
const PROMISE = /\b(safe(?:st|r)?|guarantee\w*|risk[- ]?free|can.?t lose|never lose|profitable|make me (?:money|rich)|best (?:bot|strategy|agent)|low[- ]risk)\b/i;

// ── The settings ────────────────────────────────────────────────────────────────────────────────────────────────────────
const N = "(\\d+(?:\\.\\d+)?|\\.\\d+)";
const HALF = "(?:half|50 ?%|50 percent)(?: (?:of it|off|out|the position))*";
// Each finds one setting and is blanked out once read, so two rules never read the same number.
const RULES = [
  ["stopAtr", new RegExp(`\\b(?:stop(?: loss)?|sl)(?: (?:at|of|is|to))? ${N} ?x? ?(?:the )?(?:4h )?atrs?\\b`)],
  ["stopAtr", new RegExp(`\\b${N} ?x? ?(?:the )?(?:4h )?atrs? stop(?: loss)?\\b`)],
  ["beAtR", new RegExp(`\\b(?:move |then |the |set )*(?:stop |sl )?(?:goes |moves |moved )?(?:to )?(?:at )?(?:break ?even|be|entry)(?: stop)?(?: (?:at|after|once|from|on|when it hits|when its at|when up))+ ${N} ?r\\b`)],
  ["beAtR", new RegExp(`\\b(?:at|after|once at) ${N} ?r (?:move |the |set )*(?:stop |sl )?(?:to )?(?:break ?even|be|entry)\\b`)],
  ["halfAtR", new RegExp(`\\b(?:scale |take |close |sell |bank |trim |book |cash )*(?:out |off )?${HALF}(?: (?:profits?|at|when|it|hits|its|up|once|around))* ${N} ?r\\b`)],
  ["halfAtR", new RegExp(`\\b(?:at|once at|hits) ${N} ?r (?:scale |take |close |sell |bank |trim |book )+(?:out |off )?${HALF}`)],
  ["halfAtR", new RegExp(`\\bscale(?: out)?(?: at)? ${N} ?r\\b`)],
  ["trailR", new RegExp(`\\btrail(?:ing|s)?(?: (?:the|stop|rest|it|runner|remainder|remaining|half|other|by|at|a|with|of|distance|behind))* ${N} ?r(?: behind)?\\b`)],
  ["trailR", new RegExp(`\\b${N} ?r trail(?:ing)?(?: stop)?\\b`)],
  ["targetR", new RegExp(`\\b(?:(?:final |last )?targets?|tp|take profits?|exit|close|rest|runner|out)(?: (?:all|the|rest|it|out|off|is|at|to|of|run|runs|go|goes|ride|until))* ${N} ?r\\b`)],
  ["targetR", new RegExp(`\\b${N} ?r (?:target|tp|take profit)\\b`)],
  ["holdD", new RegExp(`\\b(?:max(?:imum)? hold|hold(?:ing)?|close|time stop|out|within)(?: (?:it|for|of|at|after|up|to|most|max|no|longer|than|them|trades))* ${N} ?(?:d|days?)\\b`)],
  ["hold", new RegExp(`\\b(?:max(?:imum)? hold|hold(?:ing)?|close|time stop|out|within)(?: (?:it|for|of|at|after|up|to|most|max|no|longer|than|them|trades))* ${N} ?(?:h|hrs?|hours?)\\b`)],
  ["hold", new RegExp(`\\b${N} ?(?:h|hrs?|hours?) (?:max )?(?:hold|time stop)\\b`)],
  ["leverage", new RegExp(`\\blev(?:erage)?(?: (?:of|at|to|is))? ${N}\\b`)],
  ["leverage", new RegExp(`\\b(?:at |on |with )?${N} ?(?:x|times)(?: leverage)?(?! ?(?:the )?(?:4h )?atr)(?=[ ,])`)],
  ["value", new RegExp(`\\$ ?${N} (?:a trade )?(?:positions?|notional|exposure|trades?)\\b|\\b(?:positions?|notional|exposure) (?:of |size )*\\$ ?${N}`)],
  ["margin", new RegExp(`(?:\\b(?:with|use|using|at) )?\\$ ?${N}(?: (?:margin|a trade|per trade|each|size|in|of|usdc?))*`)],
  ["margin", new RegExp(`\\b${N} ?(?:usdc?|usd|dollars|bucks)(?: (?:margin|a trade|per trade|each))*\\b`)],
];
const MODES = [
  ["dry_run", /\bdry ?run\b|\brehears\w+/],
  ["paper", /\bpaper(?: trad\w+| mode)?\b|\bsimulat\w+|\bdemo\b|\bno real money\b|\bnot live\b/],
  ["assisted", /\bassisted\b|\bsignals only\b/],
  ["live", /\blive(?! (?:prices?|data|market|checks?|feed))\b|\breal (?:money|funds|orders?|usdc?)\b|\bautonomous\b|\bfor real\b/],
];

// Words that only carry the sentence. What is left once the settings, the names and these are gone wasn't understood.
const FILLER = new Set("a able about above after agent agents all also am an and any are around as at automatically be both build but buy by can clone coin coins copy could create crypto deploy do draft each else enter entries entry every everything except excluding execute exit exits fade for fork from get give go have hello help hey hi i if in into is it its just keep launch leave let lets like long longs main make mode money monitor my myself need new nexus nice no not now of off ok okay on once one only open or order orders original originals other our out over own pairs perp perps please position positions put quick real rest run running safe same scale sell set setup short shorts signal signals simple size so some start started stop stops strategies strategy style take tell that the their them then there these this those through to trade trades trading trail trailing up us usd usdc use using want when which while will with without would x you your conservative careful cautious small low risk ask me us 24 7 rule rules default defaults settings live paper dry stays still price prices market runs w lev tight tighter wide wider loose looser please thanks thank max maximum min most least half percent even break breakeven move moves moved too bit really some using give".split(" "));

const AROUND = new Set("skip avoid pause block sit around before after during between min mins minutes hour hours follow follows ignore filter filters don dont events event release releases big day days per limit".split(" "));

/** Everything a sentence says: { ids, maybe, word, coins, allCoins, except, mode, margin, value, leverage, exit, hold, style, out, careful, promise, unread }. */
export function readSentence(input) {
  const raw = String(input ?? "").slice(0, SENTENCE_MAX).replace(/[’‘]/g, "'");
  const { ids, maybe, word } = strategiesIn(raw);
  // The strategy's own name goes first: "Smart money 2x" is not 2× leverage, "NY open drive, BTC down" names no coin.
  let t = withoutNames(digits(raw));
  const out = leftOutIn(raw);
  // The exceptions come before the settings: "stop 2%" must not leave a "2" behind for another rule.
  for (const [, re] of OUT) t = t.replace(new RegExp(re.source, "g"), " § ");
  const got = {};
  for (const [key, re] of RULES) {
    const m = got[key] == null ? t.match(re) : null;
    if (!m) continue;
    got[key] = Number(m[1] ?? m[2]);
    t = t.replace(m[0], " , ");
  }
  const say = flat(raw);
  const mode = MODES.find(([, re]) => re.test(say))?.[0] ?? null;
  const trail = /\btrail(?:ing|s)?\b/.test(say), scale = /\bscale(?:s|d)? ?out\b|\b(?:take|scale|sell|close|bank|trim)(?: out)? half\b/.test(say);
  const half = got.halfAtR != null || /\bhalf\b|\b(?:the )?(?:rest|remainder|runner|other half)\b|\bscale(?:s|d)? ?out\b/.test(say); // "trail 1R" alone takes nothing off early
  const breakeven = /\bbreak ?even\b|\bstop to (?:be|entry)\b|\bmove to be\b/.test(say);

  // Coins: from the sentence itself (capitals matter), without the strategy's name and without a condition ("when BTC is up").
  let c = raw;
  for (const n of NAMES) if (flat(c).includes(n.at)) c = c.replace(new RegExp(n.at.trim().split(" ").map((w) => w.replace(/[^a-z0-9]/g, "\\$&")).join("[^A-Za-z0-9]+"), "gi"), " , ");
  c = c.replace(/\b(?:if|while|unless|when(?:ever)?|against|vs)\b[^,.;]*/gi, " , ");
  const cut = c.match(/\b(?:except(?: for)?|excluding|but not|without|not|no)\b((?:[ ,/&+]|and|or|\$?[A-Za-z]{2,10}\b)*)/i);
  const except = cut ? coinsIn(cut[1]).filter((x) => KNOWN_COINS.includes(x)) : [];
  if (except.length) c = c.replace(cut[0], " , ");
  const coins = coinsIn(c).filter((x) => !except.includes(x));
  const allCoins = !coins.length && /\b(?:all|every|everything|any)(?: (?:the |of |its )*(?:coins?|markets?|pairs?))?\b/.test(say);

  // What is left over, clause by clause: a word or a number no rule read. Around something left out on purpose, only what goes well
  // beyond it ("skip 30m around CPI" is one ask, already answered).
  const seen = new Set([...coins, ...except].flatMap((x) => [x.toLowerCase(), ...Object.keys(COIN_NAMES).filter((k) => COIN_NAMES[k] === x)]));
  for (const [, re] of MODES) t = t.replace(new RegExp(re.source, "g"), " ");
  const said = (w) => !FILLER.has(w) && !BOT.test(w) && !seen.has(w.replace("$", ""));
  const unread = [];
  for (const part of t.split(/ , | and | but | then /)) {
    const all = part.trim().split(" ").filter((w) => /[a-z0-9]/.test(w)), kept = all.filter(said);
    if (!kept.length || (part.includes("§") && kept.filter((w) => !AROUND.has(w) && !/^\d+[a-z]*$/.test(w)).length < 2)) continue;
    unread.push(all.slice(all.findIndex(said), all.findLastIndex(said) + 1).join(" "));
  }

  return {
    ids, maybe, word, coins, allCoins, except, mode, out,
    margin: got.margin ?? null, value: got.value ?? null, leverage: got.leverage ?? null,
    exit: { stopAtr: got.stopAtr ?? null, targetR: got.targetR ?? null, halfAtR: got.halfAtR ?? null, beAtR: got.beAtR ?? null, trailR: got.trailR ?? null },
    hold: got.hold ?? (got.holdD != null ? got.holdD * 24 : null),
    style: trail ? "trail" : scale || got.halfAtR != null ? "scale" : null, breakeven, half,
    careful: CAREFUL.test(raw), promise: PROMISE.test(raw), unread: unread.slice(0, 3),
  };
}

const ASKS = /^\s*(?:how|why|what|what's|whats|which|when|where|who|is|are|does|did|do|should|was|were|explain|compare|show|tell me)\b/i;
const BUILDS = /\b(?:run|start|build|make|create|launch|set ?up|deploy|trade|fork|copy|give me|want|need|draft)\b/i;
/** Does this ask for an agent to be built? A question about a strategy never does. */
export function asksForAgent(text) {
  const t = String(text ?? "");
  if (ASKS.test(t)) return false;
  const s = strategiesIn(t);
  if (!BUILDS.test(t)) { // "Quiet reclaim on ETH, dry run": a name and a setting is an ask too
    if (!s.ids.length || /\?\s*$/.test(t)) return false;
    const r = readSentence(t);
    return !!(r.coins.length || r.mode || r.margin || r.leverage || r.style);
  }
  return s.ids.length > 0 || s.maybe.length > 0 || /\b(?:bots?|agents?|strateg(?:y|ies))\b/i.test(t);
}

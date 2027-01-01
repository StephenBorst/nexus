/**
 * Nexus Assistant — tool definitions (v2: read-only, agentic).
 *
 * Each tool is provider-agnostic: a name + description + JSON-schema input + an
 * async executor that fetches from Nexus/Orderly public endpoints and returns a
 * compact string the model reads. All v2 tools are READ-ONLY (no orders, no
 * writes) — safe to call autonomously, and they keep the "analysis not advice"
 * line clean. The browser calls these directly (same BYOK, no Nexus server).
 */

import { deployDirectiveFromThesis } from "@/utils/agentPrefill";
import { bareTicker } from "@/utils/utils";
import { callRR } from "@/lib/callMath.mjs";
// Same synthesis the Lab renders — the copilot must speak with ONE point of view,
// not answer from an older, narrower readout while the terminal shows another.
import { buildOperatorProfile, profileNarrative, PUBLIC_READS } from "@/lib/operatorProfile.mjs";
import { bookConcentration } from "@/lib/bookRisk.mjs";
import { fusePositioning, positioningRead } from "@/lib/positioning.mjs";
import { countedWallets, MAKER_LINE, MAKERS_UNREAD_LINE } from "@/lib/smartMakers.mjs";
import { rankConviction } from "@/lib/conviction.mjs";
import { fetchDeribitTerm } from "@/lib/deribit.mjs";
import { fetchHLTape, fetchHLPortfolio } from "@/utils/hyperliquid";
import { xraySummary, fmtPf } from "@/lib/xrayGrade.mjs";
// The Lab's venues / calendar / risk panels, shaped by their own rules (one answer on screen and in chat).
import { venuesForCopilot, calendarForCopilot, riskForCopilot, watchlistForCopilot, callsForCopilot, scoreboardForCopilot, wireForCopilot } from "@/lib/copilotLab.mjs";
import { regimeForCopilot, paperRunForCopilot, paperCountsForCopilot, resolveRead, agentForCopilot, forecastsForCopilot } from "@/lib/copilotLive.mjs";
import { myCallRows, WIRE_SEEN_KEY } from "@/lib/wire.mjs";
import { readWatch } from "@/lib/watchStore";
import { fadeFamilyLine, type FadeFamilyGrade } from "@/lib/fadeGrade.mjs";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { DRAFT_SCHEMA, draftAgent, draftForCopilot } from "@/lib/agentDraft.mjs";
import type { AgentDraft } from "@/components/AgentDraftCard";

const ORDERLY_API = "https://api-evm.orderly.org";
const AGENT_API = "https://og.nexustradinglabs.com";
const CARRY_API = "https://nexus-carry-engine.stephenpatrick24.workers.dev";

export interface ToolCtx {
  wallet: string | null;
  // Client-side navigation (react-router). Action tools use this to take the
  // user somewhere — they never execute orders or move funds.
  navigate?: (path: string) => void;
  // The user's live open positions (from the Orderly private query in the
  // assistant component) — provided so the position tool needs no extra auth.
  openPositions?: { symbol: string; qty: number; entry: number; mark: number; pnl: number }[];
  // Pre-computed realized-performance summary (from /v1/position_history).
  performance?: Record<string, unknown> | null;
  // Pre-computed behavioral reads (tilt/session/overtrading/sizing) from the user's own
  // sequenced fills — the PRIVATE, emotional half of the operator profile. Computed in the
  // assistant component (which holds the trade history) so get_operator_profile can compose
  // the SAME full read the Lab shows, keeping the AI congruent with the intelligence layer.
  behavioral?: { tilt: unknown; session: unknown; overtrading: unknown; sizing: unknown } | null;
  // The Lab's risk desk (useRiskDesk → riskDesk(), app/lib/riskDesk.mjs): liquidation distance, what each stop loses,
  // funding a day, the book vs the account. Read in the browser; nothing leaves it.
  riskDesk?: unknown;
  // The user's own messages in this chat, oldest first: draft_agent checks the model's reading against them.
  said?: string[];
  // Where a drafted agent goes: the card under this answer (AgentDraftCard).
  onAgentDraft?: (draft: AgentDraft) => void;
}

// One copy, in app/lib/thesisDraft.mjs (Phase 3a): this re-export keeps every existing import working.
import { THESIS_DRAFT_KEY } from "@/lib/thesisDraft.mjs";
export { THESIS_DRAFT_KEY };

export interface ToolDef {
  name: string;
  description: string;
  // JSON Schema for the input object.
  input_schema: { type: "object"; properties: Record<string, unknown>; required?: string[] };
  run: (args: Record<string, unknown>, ctx: ToolCtx) => Promise<string>;
}

// Bare ticker, e.g. "perp_btc_usdc" / "BTC-USD" → "BTC".
function shortTicker(raw: string): string {
  return (raw || "").toUpperCase().replace("PERP_", "").replace("_USDC", "").replace("-USD", "").replace("USDT", "").replace("USDC", "").replace(/[^A-Z0-9]/g, "");
}
// Full Orderly perp symbol, e.g. "BTC" → "PERP_BTC_USDC".
function normSymbol(raw: string): string {
  const t = shortTicker(raw);
  return t ? `PERP_${t}_USDC` : "";
}

export const TOOLS: ToolDef[] = [
  {
    name: "get_market",
    description:
      "Get live perp market data for a symbol on Nexus/Orderly: mark price, last funding rate (per 8h), open interest, and 24h volume. Use for any question about current price, funding, or OI of a coin.",
    input_schema: {
      type: "object",
      properties: { symbol: { type: "string", description: "Ticker like BTC, ETH, SOL (or full PERP_BTC_USDC)." } },
      required: ["symbol"],
    },
    run: async (args) => {
      const sym = normSymbol(String(args.symbol ?? ""));
      const res = await fetch(`${ORDERLY_API}/v1/public/futures/${sym}`);
      if (!res.ok) return JSON.stringify({ error: `no market for ${sym} (${res.status})` });
      const d = (await res.json())?.data ?? {};
      return JSON.stringify({
        symbol: sym,
        mark_price: d.mark_price,
        last_funding_rate_8h: d.last_funding_rate,
        open_interest: d.open_interest,
        volume_24h: d["24h_amount"] ?? d.volume,
      });
    },
  },
  {
    name: "q_signals",
    description:
      "Read the trader's most recent Quotient Q-Signals pull (a prediction-market model FAIR VALUE vs the live venue price), focused on the PERP-tradeable slice — crypto price-target markets mapped to an Orderly perp with a LONG/SHORT lean. This reads their LAST PAID pull cached in the browser; Q-Signals is pay-per-pull, so this does NOT spend anything. If nothing is cached, tell them to open The Lab → Market Intel → Q Signals and hit Load first. Use for 'what is Quotient flagging', 'any Q signal on BTC', 'perp reads from Q'. Each row is a PROMPT to investigate + post a public call, never advice — the spread means Q's model and the venue disagree. Offer to draft a thesis (draft_thesis) or open the perp.",
    input_schema: {
      type: "object",
      properties: { perpsOnly: { type: "boolean", description: "Only the perp-mapped (tradeable) signals. Default true." } },
    },
    run: async (args) => {
      let cache: { board?: { signals?: unknown[]; perpCount?: number }; usd?: number; ts?: number } | null = null;
      try { cache = JSON.parse(localStorage.getItem("nx_qsignals_cache") || "null"); } catch { cache = null; }
      const sigsRaw = cache?.board?.signals;
      if (!cache || !Array.isArray(sigsRaw) || !sigsRaw.length)
        return JSON.stringify({ available: false, note: "No Q-Signals pull cached. Open The Lab → Market Intel → Q Signals and hit Load (pay-per-pull, ~$0.01 from your wallet) first, then ask again." });
      const perpsOnly = args.perpsOnly !== false;
      type QS = { question?: string; venue?: string; side?: string; qProbPct?: number; marketProbPct?: number; spreadPp?: number; conviction?: string; thesis?: string; perp?: { perpSymbol: string; coin: string; direction: string; targetUsd: number | null } | null };
      const sigs = (sigsRaw as QS[])
        .filter((s) => (perpsOnly ? !!s.perp : true))
        .slice(0, 12)
        .map((s) => ({
          question: s.question, venue: s.venue, side: s.side,
          qFairPct: s.qProbPct, marketPct: s.marketProbPct, spreadPp: s.spreadPp,
          conviction: s.conviction, thesis: s.thesis,
          perp: s.perp ? { symbol: s.perp.perpSymbol, coin: s.perp.coin, direction: s.perp.direction, targetUsd: s.perp.targetUsd } : null,
        }));
      const ageMin = cache.ts ? Math.round((Date.now() - cache.ts) / 60000) : null;
      return JSON.stringify({
        available: true, loadedMinutesAgo: ageMin, paidUsd: cache.usd ?? null,
        perpCount: cache.board?.perpCount ?? sigs.filter((x) => x.perp).length, count: sigs.length,
        signals: sigs,
        note: "Q's fair value vs the live venue. A prompt to investigate + post a public call, not advice.",
      });
    },
  },
  {
    name: "explain_move",
    description:
      "Explain WHY a market may be moving. Returns the live move (24h % change, funding, OI, volume) plus recent NEWS HEADLINES for that specific asset (works for crypto, commodities like CL/WTI crude or GC/gold, and equities). Use for 'why is oil pumping', 'what's moving BTC', 'why is X dumping'. IMPORTANT when you answer: the headlines are CANDIDATE context, not proven causes — synthesize the most likely drivers, CITE the specific headlines you used (by title), and frame it as a hypothesis ('possible drivers'), never as confirmed causation. If nothing relevant is in the headlines, say the move isn't clearly explained by current news rather than inventing a reason. Offer to draft a thesis from the read.",
    input_schema: {
      type: "object",
      properties: { symbol: { type: "string", description: "Ticker like BTC, CL (WTI crude), GC (gold), SOL." } },
      required: ["symbol"],
    },
    run: async (args) => {
      const t = shortTicker(String(args.symbol ?? ""));
      if (!t) return JSON.stringify({ error: "symbol required" });
      const res = await fetch(`${AGENT_API}/intel/catalysts/${t}`);
      if (!res.ok) return JSON.stringify({ error: `catalyst fetch failed for ${t} (${res.status})` });
      const d = await res.json();
      type HL = { title: string; source: string; link: string; pubDate: string };
      // Headlines are fetched HERE, in the browser (per-user IP), NOT in the worker:
      // rss2json blocks Cloudflare Worker IPs, so /intel/catalysts returns only the live
      // `move` + meta and leaves the news to us. ⚠ We do NOT use Google News search —
      // rss2json fetches that feed but extracts ZERO items from it (can't parse Google's
      // RSS). It DOES parse CoinTelegraph's per-asset TAG feeds, which are the real
      // asset-specific source (verified 10 relevant items each for BTC/ETH/SOL).
      const rss = async (u: string) => { try { return await (await fetch(`https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(u)}`)).json(); } catch { return null; } };
      const toHL = (items: { title?: string; link?: string; pubDate?: string }[], source: string): HL[] =>
        (items ?? []).map((it) => ({ title: String(it.title ?? "").trim(), source, link: it.link ?? "", pubDate: it.pubDate ?? "" })).filter((h) => h.title);
      let headlines: HL[] = [];
      try {
        if (d.assetClass === "crypto" && d.name) {
          // CoinTelegraph per-asset tag feed, e.g. .../rss/tag/ethereum
          const tag = String(d.name).toLowerCase().replace(/\s+/g, "-");
          const nd = await rss(`https://cointelegraph.com/rss/tag/${tag}`);
          if (nd?.status === "ok" && nd.items?.length) headlines = toHL(nd.items, "Cointelegraph").slice(0, 6);
        }
        if (!headlines.length) {
          // Non-crypto (or a crypto tag miss): filter the broad finance/crypto feeds by
          // the asset name/ticker. Thinner coverage, but honest — empty → AI says the
          // move isn't clearly explained by current news rather than inventing one.
          const BROAD = [
            { u: "https://finance.yahoo.com/news/rssindex", s: "Yahoo Finance" },
            { u: "https://www.coindesk.com/arc/outboundfeeds/rss/", s: "CoinDesk" },
            { u: "https://cointelegraph.com/rss", s: "Cointelegraph" },
          ];
          const results = await Promise.all(BROAD.map((f) => rss(f.u)));
          const terms = [d.name, d.ticker].filter(Boolean).map((s: string) => String(s).toLowerCase()).filter((s) => s.length >= 2);
          if (terms.length) {
            const rx = new RegExp(`\\b(${terms.map((s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`, "i");
            const all = results.flatMap((nd, i) => (nd?.status === "ok" && Array.isArray(nd.items) ? toHL(nd.items, BROAD[i].s) : []));
            headlines = all.filter((h) => rx.test(`${h.title} ${h.source}`)).slice(0, 6);
          }
        }
      } catch { /* fail-soft — return move-only */ }
      return JSON.stringify({
        asset: d.name, ticker: d.ticker, assetClass: d.assetClass,
        move: d.move, headlines,
        guidance: d.note ?? "Headlines are candidate context, not confirmed causes.",
      });
    },
  },
  {
    name: "get_agent_status",
    description:
      "Get the connected user's agent: mode (PAPER/ASSISTED/AUTONOMOUS), active, its strategy and markets, the open position or why it sits out (the brain's last check and its age), its guardrails (trades today vs its daily cap, today's P&L vs its daily loss cap, the rolling 24h day window) and its last paper closes. Use for 'what is my agent doing', 'how close is it to its caps', 'why isn't it trading'. Paper P&L is before fees and funding: say so.",
    input_schema: { type: "object", properties: {} },
    run: async (_args, ctx) => {
      if (!ctx.wallet) return JSON.stringify({ error: "wallet not connected" });
      const res = await fetch(`${AGENT_API}/agent/${ctx.wallet}`).catch(() => null);
      // Picked fields only (copilotLive.mjs agentForCopilot): status, position, why it sits out, its caps and day window.
      return JSON.stringify(agentForCopilot(res && res.ok ? await res.json().catch(() => null) : null));
    },
  },
  {
    name: "get_open_positions",
    description:
      "Get the user's LIVE open perp positions on Nexus: symbol, signed size, entry price, mark price, and unrealized PnL. Use for 'my positions', 'how am I doing right now', live exposure/risk questions. (This is live exchange data, distinct from their planned theses.)",
    input_schema: { type: "object", properties: {} },
    run: async (_args, ctx) => {
      const pos = ctx.openPositions ?? [];
      if (!pos.length) return JSON.stringify({ positions: [], note: "no open positions (or wallet not authenticated to Orderly)" });
      return JSON.stringify({ count: pos.length, positions: pos, total_unrealized_pnl: pos.reduce((s, p) => s + (p.pnl || 0), 0) });
    },
  },
  {
    name: "get_my_performance",
    description:
      "Get the user's REALIZED trading track record from their closed trades on Nexus: win rate, total PnL, best/worst trade, and per-symbol breakdown. Use for 'how have I been trading', 'review my performance', 'what am I doing wrong', or any coaching on their actual results (distinct from planned theses or live positions).",
    input_schema: { type: "object", properties: {} },
    run: async (_args, ctx) => {
      if (!ctx.performance) return JSON.stringify({ error: "no closed trades found (or wallet not authenticated to Orderly)" });
      return JSON.stringify(ctx.performance);
    },
  },
  {
    name: "get_my_edge",
    description:
      "Get the user's PERSONALIZED EDGE — a coach's read derived purely from their own realized results: which symbols and which direction (long vs short) they actually make money on, and where they bleed, with per-symbol win rate + avg PnL. Use for 'what am I good at', 'where's my edge', 'what should I stop trading', or to ground any coaching in the user's real record (not vibes). Respect the sample_note (small samples are directional, not conclusive), and keep to analysis — never a 'trade this now' instruction.",
    input_schema: { type: "object", properties: {} },
    run: async (_args, ctx) => {
      const edge = (ctx.performance as { edge?: unknown } | null)?.edge;
      if (!edge) return JSON.stringify({ error: "no closed trades yet — an edge readout needs a realized record (or wallet not authenticated to Orderly)" });
      return JSON.stringify(edge);
    },
  },
  {
    name: "get_operator_profile",
    description:
      "Get the OPERATOR PROFILE — the Lab's single synthesized read of a trader, and the RIGHT starting point for any 'how am I doing', 'what kind of trader am I', 'what should I work on' question. Composes the closed-call record into: an archetype (e.g. 'Fat-tail trend-follower'), expectancy + profit factor, WHICH MARKET REGIME their edge lives and dies in, plan quality (were the calls well-formed when posted), and conviction calibration (do they size up on their best ideas). FOR THE CONNECTED USER it ALSO includes the BEHAVIORAL/EMOTIONAL reads from their own fills — TILT (trading worse right after a loss), OVERTRADING (the extra trades after your first couple each day bleeding), SIZING (betting bigger after a loss = revenge, or after a win = pressing), and SESSION (which UTC hours pay) — the private half competitors can't see, and usually where the real money leaks are. These are the SAME reads the Lab's Operator Profile and Briefing show, so your coaching stays congruent with the app. Omit `wallet` for the connected user (full read); pass a wallet to read any public profile (public record only). PREFER THIS OVER get_my_edge for overall assessment. Public reads are verifiable from public price; behavioral reads are private and for coaching only — never state them about anyone but the connected user. Respect the `tier` field: FORMING means small sample — say so rather than stating conclusions.",
    input_schema: { type: "object", properties: { wallet: { type: "string", description: "Optional wallet address; defaults to the connected user." } } },
    run: async (args, ctx) => {
      const addr = String(args.wallet || ctx.wallet || "").trim();
      if (!addr) return JSON.stringify({ error: "no wallet — connect one or pass a wallet address" });
      const res = await fetch(`${AGENT_API}/theses/process/${addr}`);
      if (!res.ok) return JSON.stringify({ error: `process read failed (${res.status})` });
      const process = await res.json();
      if (!process?.calls) {
        return JSON.stringify({
          calls: 0,
          note: "No resolved public calls yet, so there is no public record to read. A profile needs calls posted PUBLIC that have since resolved against real price. Say this plainly instead of inferring a profile from nothing.",
        });
      }
      // Connected user (no explicit wallet): compose the FULL private profile — graded reads
      // PLUS the behavioral leaks from their own fills — so the AI coaches on the same thing
      // the Lab shows. Another wallet: graded/public only (we don't hold their private fills).
      const isSelf = !args.wallet;
      const profile = buildOperatorProfile(
        isSelf
          ? { process, behavioral: ctx.behavioral || undefined, edge: (ctx.performance as { edge?: unknown } | null)?.edge || undefined }
          : { process }
      );
      return JSON.stringify({
        tier: profile.tier,
        gradedCalls: profile.gradedCalls,
        archetype: profile.archetype?.label ?? null,
        headline: profile.headline,
        reads: profile.reads
          .filter((r: { kind: string }) => isSelf || PUBLIC_READS.has(r.kind))
          .map((r: { kind: string; text: string; provenance?: string }) => ({ kind: r.kind, text: r.text, provenance: r.provenance })),
        narrative: profileNarrative(profile, { publicOnly: !isSelf, voice: args.wallet ? "third" : "second" }),
        unlocks: profile.unlocks,
      });
    },
  },
  {
    name: "get_book_risk",
    description:
      "Read the RISK in the user's OPEN book right now: `desk` = the Lab's YOUR OPEN RISK panel (each position's liquidation distance %, what its resting stop loses or that it sits past liquidation and never fires, funding $/day, the book's exposure vs the account, unstopped coins, WARN/WATCH flags) — report these numbers as they are, never estimate a liquidation yourself. Also: is what they're holding secretly ONE bet? Detects hidden concentration: a book that looks diversified (several tickers) but is really one directional or one-SECTOR bet at multiplied size (e.g. long BTC + ETH + SOL is not three positions, it's one L1-beta bet at 3× — a single L1 selloff hits all of it). Weighted by position notional. Use for 'how's my book', 'am I too exposed', 'is my portfolio risky', or proactively when the user is about to add a position that stacks the same way. Returns null-safe: if the book is small or genuinely hedged/mixed, say it's balanced rather than inventing a risk. Analysis only — never a 'close this' instruction; surface the concentration and let them decide.",
    input_schema: { type: "object", properties: {} },
    run: async (_args, ctx) => {
      const pos = (ctx.openPositions || []).map((p) => ({ symbol: p.symbol, side: p.qty >= 0 ? 1 : -1, notional: Math.abs(p.qty) * (p.mark || 0) }));
      if (pos.length === 0) return JSON.stringify({ open_positions: 0, note: "No open positions to assess." });
      // The same numbers as the Lab's YOUR OPEN RISK panel (liquidation, stops, funding a day, the book vs the account).
      const desk = riskForCopilot(ctx.riskDesk);
      const risk = bookConcentration(pos);
      if (!risk) return JSON.stringify({ open_positions: pos.length, concentrated: false, note: "The open book is balanced — no single sector or direction dominates it.", desk });
      return JSON.stringify({
        desk,
        open_positions: risk.positions,
        concentrated: true,
        kind: risk.kind,
        net_side: risk.netSide,
        net_pct: risk.netPct,
        top_sector: risk.topSector,
        read: risk.kind === "sector" && risk.topSector
          ? `${risk.topSector.count} positions are ${risk.topSector.pct}% ${risk.topSector.side} ${risk.topSector.name} — effectively one ${risk.topSector.name} bet, not diversified. One ${risk.topSector.name} move hits all of it.`
          : `The book is ${risk.netPct}% net ${risk.netSide} across ${risk.positions} positions — one directional bet, not hedged.`,
      });
    },
  },
  {
    name: "get_call_advice",
    description:
      "Sanity-check a SPECIFIC trade idea BEFORE it is posted or taken. Given a symbol (and optionally direction + entry/stop/target), returns: the market regime that symbol is in RIGHT NOW (trending up/down or chopping, and its volatility), the user's own public record IN THAT REGIME, and any defects in the proposed plan — entry the market has already run past, a stop inside the noise, a stop too wide to be risk control, or an R:R that doesn't match the levels. Use whenever the user is considering a trade, asks 'should I take this', or drafts a thesis. This runs the SAME functions that will settle the call later, so the warnings match how it will actually settle. Report what it returns; do not turn it into an instruction to trade.",
    input_schema: {
      type: "object",
      properties: {
        symbol: { type: "string", description: "Ticker or perp symbol, e.g. BTC or PERP_BTC_USDC" },
        direction: { type: "string", description: "LONG or SHORT (optional — omit if the user hasn't picked a side)" },
        entryPrice: { type: "number" }, stopLoss: { type: "number" }, takeProfit1: { type: "number" },
        riskReward: { type: "number" },
      },
      required: ["symbol"],
    },
    run: async (args, ctx) => {
      const res = await fetch(`${AGENT_API}/theses/advice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wallet: ctx.wallet, ...args }),
      });
      if (!res.ok) return JSON.stringify({ error: `advice failed (${res.status})` });
      return JSON.stringify(await res.json());
    },
  },
  {
    name: "get_top_agents",
    description:
      "Get the public autonomous-agent leaderboard: agents ranked by risk-adjusted score over their real hash-chained trade ledger (not anchored on-chain). Use to compare agent strategies or answer 'who are the top agents'. The user can ⚡ Autocopy any of these — their own agent mirrors the leader's trades at their own risk (see open_autocopy).",
    input_schema: { type: "object", properties: {} },
    run: async () => {
      const res = await fetch(`${AGENT_API}/agents/leaderboard`);
      if (!res.ok) return JSON.stringify({ error: `leaderboard failed (${res.status})` });
      const d = await res.json();
      const rows = (d?.leaderboard ?? d?.agents ?? d ?? []).slice?.(0, 10) ?? [];
      return JSON.stringify({ count: rows.length, leaderboard: rows });
    },
  },
  {
    name: "get_carry_sleeve",
    description:
      "Get the HOUSE CARRY SLEEVE: Nexus's OWN market-neutral funding-carry strategy, run transparently in PAPER with a live equity curve on /proof. It longs the most-negative-funding perp and shorts the most-positive WITHIN each sector, so market moves cancel and funding income is what's left. It is a PAPER record with an assumed trading cost on every fill, not a measured edge: say so, and never quote a yearly return or a backtest for it. Use for 'what is the carry sleeve', 'how is the house strategy doing', 'is funding carry working', or to tell the transparency story. Key field: carry share % = how much of the P&L is funding vs price — high means it's real carry, not price luck.",
    input_schema: { type: "object", properties: {} },
    run: async () => {
      const res = await fetch(`${CARRY_API}/carry/status`);
      if (!res.ok) return JSON.stringify({ error: `carry status failed (${res.status})` });
      const d = await res.json();
      const s = d?.summary ?? {};
      return JSON.stringify({
        mode: d?.mode ?? "paper",
        netPnl: s.netPnl, carrySharePct: s.carrySharePct, cumFunding: s.cumFunding, cumPrice: s.cumPrice,
        rebalances: s.rebalances, legs: s.legs,
        book: (d?.book ?? []).map((l: { symbol: string; sector: string; side: number; funding: number }) => ({
          symbol: l.symbol, sector: l.sector, side: l.side === 1 ? "LONG" : "SHORT", funding8h: l.funding,
        })),
        view: "https://trade.nexustradinglabs.com/proof",
      });
    },
  },
  {
    name: "get_arena",
    description:
      "Get the NEXUS ARENA board: external AI trading agents (built by anyone — Bankr agents, LangChain scripts, LLM loops) that registered a wallet and trade through the venue's webhook rail. Records are settled by the venue engine (paper = simulated at public mark price, live = real Orderly orders on the hash-chained ledger; anchoring paused) — never self-reported. Use for 'what is the arena', 'which AI agents are competing', or when the user asks how to plug their own agent in (point them to /arena and trade.nexustradinglabs.com/arena-api.md).",
    input_schema: { type: "object", properties: {} },
    run: async () => {
      const res = await fetch(`${AGENT_API}/arena/agents`);
      if (!res.ok) return JSON.stringify({ error: `arena board failed (${res.status})` });
      const d = await res.json();
      return JSON.stringify({
        count: d?.count ?? 0,
        agents: (d?.agents ?? []).slice(0, 15),
        register_docs: "https://trade.nexustradinglabs.com/arena-api.md",
      });
    },
  },
  {
    name: "get_market_regime",
    description:
      "Get the broad market TAPE: crypto Fear & Greed index (0-100 + classification), total market-cap 24h change, and BTC dominance. Use for 'how's the market' or sentiment questions. Call this the 'tape' in your answer, NOT the 'regime': the live regime (BTC 4h trend, volatility, macro window) is get_regime.",
    input_schema: { type: "object", properties: {} },
    run: async () => {
      const out: Record<string, unknown> = {};
      try {
        const fng = await (await fetch("https://api.alternative.me/fng/?limit=1")).json();
        const d = fng?.data?.[0];
        if (d) out.fear_greed = { value: Number(d.value), classification: d.value_classification };
      } catch { /* skip */ }
      try {
        const g = (await (await fetch("https://api.coingecko.com/api/v3/global")).json())?.data;
        if (g) {
          out.total_mcap_change_24h_pct = g.market_cap_change_percentage_24h_usd;
          out.btc_dominance_pct = g.market_cap_percentage?.btc;
          out.eth_dominance_pct = g.market_cap_percentage?.eth;
        }
      } catch { /* skip */ }
      if (!Object.keys(out).length) return JSON.stringify({ error: "regime data unavailable" });
      return JSON.stringify(out);
    },
  },
  {
    name: "get_funding_venues",
    description:
      "Funding for the same coin on Orderly, Hyperliquid and OKX, each annualized from its own period (%/yr; positive = longs pay), and the gap = Orderly minus the others' average. With a coin: that coin's row. Without: the widest gaps. Use for 'is funding high here vs elsewhere', 'where is funding cheaper'. An input, not measured. Never call a gap arbitrage, free money or an edge: fees on two venues, funding resets every period and the price legs move (the note says so; pass it on). A venue in `unread` was not read: say so, never treat it as 0.",
    input_schema: { type: "object", properties: { coin: { type: "string", description: "Optional ticker, e.g. ETH" } } },
    run: async (args) => {
      const coin = args.coin ? shortTicker(String(args.coin)) : "";
      try {
        const reply = await sharedJson(`${AGENT_API}/intel/funding-venues${coin ? `/${coin}` : ""}`);
        return JSON.stringify(venuesForCopilot(reply, { coin: coin || null }));
      } catch { return JSON.stringify({ error: "funding across venues unavailable" }); }
    },
  },
  {
    name: "get_my_calls",
    description:
      "The user's PUBLISHED calls (theses posted publicly), live: each open call's state from the price check (waiting for the entry, live, split runner, not checked yet, can't be settled), its levels and planned R, and the mark's distance to the stop and target in R; plus the last few settled results. Use for 'did my BTC call fill', 'how are my calls doing', 'how close is my stop'. Pass a wallet to read anyone's public calls. Distances are not a rating: a fill or a result counts only once the price check stamps it. Not trades on the exchange (get_open_positions has those).",
    input_schema: { type: "object", properties: { wallet: { type: "string", description: "Optional 0x… wallet; defaults to the connected user." } } },
    run: async (args, ctx) => {
      const w = String(args.wallet || ctx.wallet || "").trim().toLowerCase();
      if (!/^0x[0-9a-f]{40}$/.test(w)) return JSON.stringify({ error: "no wallet: connect one, or name a 0x address" });
      try {
        const r = await fetch(`${AGENT_API}/theses/status/${w}`);
        return JSON.stringify(callsForCopilot(r.ok ? await r.json() : null));
      } catch { return JSON.stringify({ error: "calls unavailable right now" }); }
    },
  },
  {
    name: "get_wire",
    description:
      "THE WIRE, as Lab home shows it: what changed in the last day, newest first, from every board on one clock: headlines, registered reads opening or closing paper trades, funding crossing its stated line, tracked wallets moving ≥ $10k, closed calls, and (with a wallet) the user's OWN calls filling, reaching +0.5R or TP1, getting settled or expiring; plus what's scheduled in the next 12h. Use for 'what changed today', 'catch me up', 'what's happening on ETH', 'anything on my calls'. Filter: news, reads, markets, wallets, calls, mine. Each row keeps its source line: pass it on, never add rows up into a direction or a call. `new_since_last_look` = rows since the user last opened the Wire (read only). A source in `unread` was not read: say so.",
    input_schema: {
      type: "object",
      properties: {
        coin: { type: "string", description: "Optional ticker, e.g. ETH: only rows about that coin" },
        filter: { type: "string", enum: ["all", "news", "reads", "markets", "wallets", "calls", "mine"], description: "Optional; default all" },
      },
    },
    run: async (args, ctx) => {
      let wire: unknown = null;
      try { wire = await sharedJson(`${AGENT_API}/intel/wire`); } catch { wire = null; }
      const w = String(ctx.wallet || "").trim().toLowerCase();
      let mine: unknown[] | null = null, walletUnread = false;
      if (/^0x[0-9a-f]{40}$/.test(w)) {
        try {
          const st = await sharedJson(`${AGENT_API}/theses/status/${w}`);
          if (Array.isArray(st?.calls)) mine = myCallRows(st, Date.now()); else walletUnread = true;
        } catch { walletUnread = true; }
      }
      let lastLook: number | null = null;
      try { const v = Number(localStorage.getItem(WIRE_SEEN_KEY)); lastLook = v > 0 ? v : null; } catch { lastLook = null; }
      return JSON.stringify(wireForCopilot(wire, mine, {
        coin: args.coin ? shortTicker(String(args.coin)) : null, filter: args.filter ? String(args.filter) : null, lastLook, walletUnread,
      }));
    },
  },
  {
    name: "get_watchlist",
    description:
      "The user's WATCHING list (the coins they starred, kept on this device): each coin's price, 24h move, the move since they last looked, and what changed since then (funding stretched, smart-money 2× consensus formed or flipped, forecast moved ±15 pts). Use for 'what moved on my watchlist', 'anything change on my coins', 'catch me up'. Inputs, not a rating; empty = tell them how to star a coin.",
    input_schema: { type: "object", properties: {} },
    run: async () => {
      const watch = readWatch();
      if (!watch.coins.length) return JSON.stringify(watchlistForCopilot(watch, null));
      const reply = await sharedJson(`${AGENT_API}/intel/markets?coins=${encodeURIComponent(watch.coins.join(","))}`);
      return JSON.stringify(watchlistForCopilot(watch, reply));
    },
  },
  {
    name: "get_calendar",
    description:
      "What is SCHEDULED to move the tape: US macro releases (CPI, jobs, FOMC, GDP, PCE; dates from FRED's release calendar, previous values from BLS / BEA / FRED, forecasts from ForexFactory, high/medium impact) and dated world-event markets (Polymarket via the Catalysts board, with the crowd's yes % and the coins they touch; the date is when the market closes). Times in UTC plus 'in 2h'. Use for 'what's coming up', 'anything this week', 'should I worry about CPI', or before the user holds a position through a date. With a coin: macro rows plus the events that touch it. Scheduled facts, never a predicted direction. A source in `unread` was not read: say the calendar is incomplete, never 'nothing scheduled'.",
    input_schema: {
      type: "object",
      properties: {
        days: { type: "number", description: "How far ahead, 1-45 (default 7)" },
        coin: { type: "string", description: "Optional ticker, e.g. BTC" },
      },
    },
    run: async (args) => {
      try {
        const reply = await sharedJson(`${AGENT_API}/intel/calendar`);
        return JSON.stringify(calendarForCopilot(reply, { days: Number(args.days) || 7, coin: args.coin ? String(args.coin) : null }));
      } catch { return JSON.stringify({ error: "events calendar unavailable" }); }
    },
  },
  {
    name: "get_market_read",
    description:
      "THE default for 'read ETH for me', 'what's going on with SOL', 'what do the boards say on X'. Returns the same one-coin read the market drawer shows: funding, tape, smart money, callers, forecasts, catalysts and open calls, each as one plain line, and under each lens the LIVE numbers of its nearest measured rule from the scoreboard (or 'not measured'). Relay the lens lines and their record lines as given. NEVER add the lenses up into a score, conviction or call, and never call a lens 'measured' unless its record line says the exact rule is. Offer to open the coin's drawer read in the app or draft a call the trader sets the side for.",
    input_schema: {
      type: "object",
      properties: { symbol: { type: "string", description: "Ticker (BTC, ETH, SOL…)." } },
      required: ["symbol"],
    },
    run: async (args) => {
      const coin = shortTicker(String(args.symbol ?? ""));
      if (!coin) return JSON.stringify({ error: "pass a symbol (BTC, ETH, SOL…)" });
      const d = await fetch(`${AGENT_API}/intel/market/${encodeURIComponent(coin)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!d?.lenses) return JSON.stringify({ error: `couldn't read ${coin} right now` });
      type Lens = { id: string; label: string; line: string; detail?: string; graded?: string };
      return JSON.stringify({
        coin: d.coin, price: d.price, change_24h_pct: d.change24hPct,
        lenses: (d.lenses as Lens[]).map((l) => ({ lens: l.label, read: l.line, caution: l.detail ?? null, grade: l.graded ?? null })),
        unread: d.unread ?? [],
        note: "Inputs, not a call. None of these is a measured strategy on this coin; each record line names exactly what the scoreboard measured. Don't sum them into a call.",
      });
    },
  },
  {
    name: "get_read",
    description:
      "Get THE READ — every input on ONE coin, the same inputs the Lab's Read panel shows at the decision, for a deeper look than get_market_read: funding fade + on-chain smart money + callers + historical base rate + spot-perp basis + CVD aggressor-flow divergence + order-book imbalance + liq-magnet pull (target vs counter) + the pending liquidation magnets + the options vol regime. PLUS two meta-reads that modulate trust: setup MOMENTUM (is the setup still BUILDING → you're early, or UNWINDING → you're late) and BTC BETA (how much of the move is just market beta — a high-beta single-name read is really a BTC bet). Use for 'break down every input on SOL' or a deep single-coin question after get_market_read. Lists which inputs point with the side being weighed and which point against it. These are INPUTS, not measured rules: never add them up into a conviction, score or call (get_market_read carries the numbers). Not advice; when the inputs are thin say so. A source in `unread` was not read: say so, never treat it as 0 or \"n/a\".",
    input_schema: {
      type: "object",
      properties: { symbol: { type: "string", description: "Ticker (BTC, ETH, SOL…)." }, direction: { type: "string", enum: ["LONG", "SHORT"], description: "Optional — the direction being weighed; defaults to the funding-fade side." } },
      required: ["symbol"],
    },
    run: async (args) => {
      const coin = shortTicker(String(args.symbol ?? ""));
      if (!coin) return JSON.stringify({ error: "pass a symbol (BTC, ETH, SOL…)" });
      const [mp, sm, cons, br, flow, lm, term, mom, beta] = await Promise.all([
        fetch(`${AGENT_API}/intel/mispriced`).then((r) => r.json()).catch(() => null),
        fetch(`${AGENT_API}/smart/consensus`).then((r) => r.json()).catch(() => null),
        fetch(`${AGENT_API}/theses/consensus`).then((r) => r.json()).catch(() => null),
        fetch(`${AGENT_API}/intel/baserate/${coin}`).then((r) => r.json()).catch(() => null),
        fetch(`${AGENT_API}/intel/flow/${coin}`).then((r) => r.json()).catch(() => null),
        fetch(`${AGENT_API}/intel/liqmap/${coin}`).then((r) => r.json()).catch(() => null),
        fetchDeribitTerm(coin).catch(() => null),
        fetch(`${AGENT_API}/intel/persistence/${coin}`).then((r) => r.json()).catch(() => null),
        fetch(`${AGENT_API}/intel/beta/${coin}`).then((r) => r.json()).catch(() => null),
      ]);
      const mkt = (mp?.markets || []).find((m: { coin?: string }) => String(m.coin).toUpperCase() === coin);
      const fadeDir = mkt?.direction === "LONG" || mkt?.direction === "SHORT" ? mkt.direction : null;
      const dir = (args.direction === "LONG" || args.direction === "SHORT") ? args.direction : fadeDir;
      const smSide = sm?.consensus?.[coin]?.side, cSide = cons?.consensus?.[coin]?.side;
      const confirm: string[] = [], against: string[] = [];
      const tag = (label: string, side: string | undefined) => { if (side === "LONG" || side === "SHORT") { (side === dir ? confirm : against).push(label); } };
      if (fadeDir) (fadeDir === dir ? confirm : against).push("funding fade");
      tag("smart money", smSide); tag("callers", cSide);
      if (br?.available) (br.expectancyR > 0 && fadeDir === dir ? confirm : against).push(`base rate ${br.hitRate}%/${br.expectancyR >= 0 ? "+" : ""}${br.expectancyR}R`);
      // New orthogonal axes (votes): CVD flow, order book, liq-magnet pull.
      tag("CVD flow", flow?.cvdSignal?.side);
      tag("order book", flow?.obSignal?.side);
      // liq-magnet pull — strength ÷ distance, tailwind (target) vs headwind (counter).
      let liqPull: { side: string; targetPrice: number } | null = null;
      if (lm?.available && lm.currentPrice > 0 && dir) {
        const px = lm.currentPrice;
        const scoreM = (m: { price: number; mag?: number }) => { const d = Math.abs(m.price - px) / px * 100; return d > 0.05 ? (Number(m.mag) || 1) / d : 0; };
        const bestOf = (arr: { price: number; mag?: number }[]) => (arr || []).reduce((b: { price: number; mag?: number } | null, x) => (scoreM(x) > (b ? scoreM(b) : 0) ? x : b), null);
        const tail = bestOf(dir === "SHORT" ? lm.below : lm.above), head = bestOf(dir === "SHORT" ? lm.above : lm.below);
        const ts = tail ? scoreM(tail) : 0, hs = head ? scoreM(head) : 0;
        if (ts >= hs * 1.3 && tail) liqPull = { side: dir, targetPrice: tail.price };
        else if (hs >= ts * 1.3 && head) liqPull = { side: dir === "SHORT" ? "LONG" : "SHORT", targetPrice: head.price };
        if (liqPull) (liqPull.side === dir ? confirm : against).push("liq pull");
      }
      // Meta/context (NOT votes) — setup momentum (early vs late) + BTC beta (idiosyncratic vs market).
      const momentum = mom?.available && mom.state !== "FLAT" ? { state: mom.state, note: mom.headline } : null;
      const btcBeta = beta?.available ? { driven_pct: beta.drivenPct, verdict: beta.verdict, beta: beta.beta } : null;
      return JSON.stringify({
        coin, side_weighed: dir || "(no funding extreme — the trader picks a side)",
        inputs_pointing_with_it: confirm, inputs_pointing_against_it: against,
        funding_annual_pct: mkt?.fundingAnnualPct ?? null,
        smart_money: sm?.consensus ? smSide || "n/a" : "unread", graded_callers: cSide || "n/a",
        base_rate: br?.available ? { hit_rate_pct: br.hitRate, expectancy_r: br.expectancyR, samples: br.samples } : "insufficient history",
        spot_perp_basis_pct: flow?.basis?.basisPct ?? null,
        cvd_flow: flow?.cvdSignal ? { side: flow.cvdSignal.side, kind: flow.cvdSignal.kind } : "no divergence",
        order_book: flow?.obSignal?.side || "balanced",
        liq_pull: liqPull ? { side: liqPull.side, target: liqPull.targetPrice, is_target: liqPull.side === dir } : "no decisive gradient",
        setup_momentum: momentum || "flat / n/a",
        btc_beta: btcBeta || "n/a (BTC or thin history)",
        vol_regime: term?.structure || "n/a (BTC/ETH/SOL only)",
        liq_magnets: lm?.available ? { downside_pull: lm.below?.[0]?.price ?? null, upside_pull: lm.above?.[0]?.price ?? null } : "n/a",
        unread: [...(flow?.unread ?? []), ...(lm?.unread ?? []), ...(br?.unread ?? [])],
        note: "Inputs, not a call: none is a measured strategy in this form, so never count them into a conviction. Momentum says whether the stretch is building or unwinding; high BTC beta means a single-name read is largely a BTC bet; a below-break-even base rate means this market's past fades bled. For each lens's live numbers use get_market_read. Not advice. Offer to draft_thesis (the trader sets the side) or open_symbol.",
      });
    },
  },
  {
    name: "get_conviction",
    description:
      "Get the market-wide scan of funding-stretched coins, ordered by how stretched funding is: for each, which inputs (smart money, the caller crowd) point the same way as the funding fade and which don't. Use for 'where do the inputs line up', 'what should I be watching', or to triage the board before get_market_read on one coin. ALWAYS relay fade_grade: the plain funding fade's live scoreboard reading (it has measured NOISE, worse than random entries). Inputs lining up is NOT a rating: never call a row high-conviction, strong or an edge. Not advice.",
    input_schema: { type: "object", properties: {} },
    run: async () => {
      const [mp, sm, cons, fg] = await Promise.all([
        fetch(`${AGENT_API}/intel/mispriced`).then((r) => r.json()).catch(() => null),
        fetch(`${AGENT_API}/smart/consensus`).then((r) => r.json()).catch(() => null),
        fetch(`${AGENT_API}/theses/consensus`).then((r) => r.json()).catch(() => null),
        fetch(`${AGENT_API}/intel/fade-grade`).then((r) => r.json()).catch(() => null),
      ]);
      type CRead = { label: string; ok: boolean };
      type CRow = { coin: string; direction: string; reads: CRead[]; fundingAnnualPct: number; extra: number; against: number };
      const ranked = rankConviction(mp?.markets || [], sm?.consensus || {}, cons?.consensus || {}, 10) as CRow[];
      if (!ranked.length) return JSON.stringify({ error: "no funding-stretched markets right now (quiet tape)" });
      return JSON.stringify({
        board: ranked.map((r: CRow) => ({
          coin: r.coin, fade_direction: r.direction,
          inputs_with_the_fade: r.reads.filter((x: CRead) => x.ok).map((x: CRead) => x.label), inputs_against_it: r.reads.filter((x: CRead) => !x.ok).map((x: CRead) => x.label),
          funding_annual_pct: r.fundingAnnualPct,
        })),
        fade_grade: fadeFamilyLine((fg?.grade ?? null) as FadeFamilyGrade | null) ?? "unread right now",
        note: "Stretched markets ordered by how stretched funding is, with the other inputs beside each (counts, not a rating). The fade itself is measured above. Triage only, not advice; get_market_read gives one coin with its numbers.",
      });
    },
  },
  {
    name: "get_signal_scoreboard",
    description:
      "Get the SIGNAL SCOREBOARD: our OWN reads measured in the open (forward returns, no lookahead, pooled across the core markets, first half vs second half must agree). Reading vs zero: PREDICTIVE (positive and stable), PROMISING (positive, unconfirmed), NOISE, INSUFFICIENT/ACCRUING (not enough history). vs_random per side = the read's signals moved to other times ALL TOGETHER (same coins and sides): whether it picks good moments or the window did the work. It is a finished sentence counted in separate bets (one day = one bet, however many coins); quote it as it stands, always with its count, and under 30 separate bets it holds no percentage: say too few, never work one out. PREDICTIVE alone is NOT enough, and `tide` shows what a random long/short earned. A low share means the read's timing trailed random entries: say so plainly, and never suggest inverting it: the inverse is a different rule that hasn't been measured. Never call a read an edge, proven or validated unless vs_random says 95% or more on new data, and then say that with this many reads one can do that by luck. `registered_reads` = the reads under test on NEW data: running or stopped, live or paper only, and each side against a random entry on that side. Compare a side with its random entry, not zero: a side that made money while a random entry on that side made more rode the market. Use for 'do your signals actually work', 'which reads have an edge', 'is the funding fade profitable', 'why did the paper wallet lose'. Many axes are still ACCRUING; say so, and report the misses as plainly as the hits. Not advice.",
    input_schema: { type: "object", properties: {} },
    run: async () => {
      const sc = await fetch(`${AGENT_API}/intel/axis-backtest`).then((r) => r.json()).catch(() => null);
      return JSON.stringify(scoreboardForCopilot(sc));
    },
  },
  {
    name: "get_regime",
    description:
      "The LIVE market regime the Lab shows under its header: BTC's 4h trend (UP/DOWN vs its EMA-20), volatility (BTC 4h ATR-14 against its own 30 days: LOW / NORMAL / EXTREME, with the percentile) and the macro window (ACTIVE 15 min before to 30 min after a high-impact US release, with the release named), the next high-impact release, and how many trades and signals have been tagged with it. Use for 'explain the current regime', 'is a macro window open', 'are we in a high-vol regime'. A label on the market, not a signal, not measured: never turn it into a direction. Cite its as_of. Zero tags = say there is no tagged sample yet.",
    input_schema: { type: "object", properties: {} },
    run: async () => {
      const r = await sharedJson(`${AGENT_API}/intel/regime`).catch(() => null);
      return JSON.stringify(regimeForCopilot(r as never));
    },
  },
  {
    name: "get_paper_run",
    description:
      "One registered read's own PAPER RUN, trade by trade: the read's rule in words + its rule page, whether it is running and live, its record since registration (signals, mean R, how it did against random tries and over how many separate bets), the paper run's closed-trade count, the open trade, the last closed trades (entry, exit, exit reason, hold, each trade's own R) and, when tagged, the regime at each entry. Without a read: every run as a count. Use for 'how is btc_lead_lag's paper run doing', 'why did <read> just short HYPE', 'which paper run has the most trades'. Why a trade opened = the read's rule fired; never invent more. Never sum or average the paper run's R: it leaves costs out, and the /proof table has the net after fees and funding. The paper run and the record since registration are two samples: name them apart.",
    input_schema: { type: "object", properties: { read: { type: "string", description: "A read id (btc_lead_lag) or words from its name (\"BTC impulse\"). Omit for every run." } } },
    run: async (args) => {
      const sc = await sharedJson(`${AGENT_API}/intel/axis-backtest`).catch(() => null) as { axes?: { name: string; label?: string }[]; pipeline?: { reads?: { axis: string }[] } } | null;
      const axes = Array.isArray(sc?.axes) ? sc!.axes : [];
      const labels = Object.fromEntries(axes.map((a) => [a.name, a.label || a.name]));
      if (!args.read) {
        const counts = await sharedJson(`${AGENT_API}/signals/paper-counts`).catch(() => null);
        return JSON.stringify(paperCountsForCopilot(counts as never, labels));
      }
      const axis = resolveRead(String(args.read), axes as never);
      if (!axis) return JSON.stringify({ error: "no registered read by that name", reads: axes.map((a) => ({ read: a.name, label: a.label })) });
      const month = new Date().toISOString().slice(0, 7);
      const [run, reg] = await Promise.all([
        fetch(`${AGENT_API}/signals/paper-run/${encodeURIComponent(axis)}`).then((r) => r.json()).catch(() => null),
        sharedJson(`${AGENT_API}/intel/regime?month=${month}`).catch(() => null) as Promise<{ stamps?: unknown[] } | null>,
      ]);
      const row = (sc?.pipeline?.reads || []).find((r) => r.axis === axis) || null;
      return JSON.stringify(paperRunForCopilot(run, { axis, label: labels[axis] || null, pipelineRow: row as never, stamps: (reg?.stamps as never) ?? null }));
    },
  },
  {
    name: "get_forecast_divergence",
    description:
      "Every price-target prediction market on our coins: the crowd's YES % beside how often the coin itself made that move in the time left (its own history, a base rate), the gap in points, which way the crowd is more sure than history (only past a 10-point gap) and whether that runs against funding. Widest gaps first; with a coin, that coin's markets. Use for 'where does the crowd disagree with history', 'forecast divergence on SOL'. Inputs, not measured: never a prediction, never a fair value.",
    input_schema: { type: "object", properties: { coin: { type: "string", description: "Optional ticker, e.g. SOL" } } },
    run: async (args) => {
      const r = await sharedJson(`${AGENT_API}/intel/forecasts`).catch(() => null);
      return JSON.stringify(forecastsForCopilot(r as never, { coin: args.coin ? String(args.coin) : null }));
    },
  },
  {
    name: "open_conviction",
    description:
      "Open the CONVICTION SCANNER (the market-wide multi-axis board, at the top of the Smart Money tab). Use when the user wants to browse the stretched-funding markets with their inputs side by side. Read-only; places no order.",
    input_schema: { type: "object", properties: {} },
    run: async (_args, ctx) => {
      ctx.navigate?.(`/lab?tab=smart`);
      try { window.dispatchEvent(new CustomEvent("nexus:lab-tab", { detail: { tab: "smart" } })); } catch { /* deep-link handles it */ }
      return JSON.stringify({ navigated: "/lab?tab=smart", note: "Opened the scanner: stretched-funding markets with the inputs beside them. Any row can be drafted into a call the trader sets the side for; it is settled from public price once posted." });
    },
  },
  {
    name: "get_smart_money",
    description:
      "Get what the top on-chain traders (Smart Money) are doing right now: the CONSENSUS coins (where multiple top traders hold the same side; context, not a measured read), the top-ranked traders with their live positions, and the most recent opens/closes. Sourced live from Orderly + Hyperliquid public settlement data. Use for 'what is smart money doing', 'are the whales long or short X', 'who's the best trader on-chain', or to sanity-check a directional idea against the crowd.",
    input_schema: {
      type: "object",
      properties: { symbol: { type: "string", description: "Optional ticker (BTC, ETH, SOL…) to focus the answer on." } },
    },
    run: async (args) => {
      const [b, e] = await Promise.all([
        fetch(`${AGENT_API}/smart/board`).then((r) => r.json()).catch(() => null),
        fetch(`${AGENT_API}/smart/events`).then((r) => r.json()).catch(() => null),
      ]);
      const traders = b?.traders ?? [];
      if (!traders.length) return JSON.stringify({ error: "smart money data unavailable" });
      const counted = countedWallets(b);
      // Consensus: coins where ≥2 top traders share a side (agreement > any one whale).
      const byCoin = new Map<string, { sym: string; side: string; traders: Set<string>; netUsd: number }>();
      for (const t of counted ?? []) for (const p of (t.positions ?? [])) {
        if (!p.sym) continue;
        const k = `${p.sym}|${p.side}`;
        const c = byCoin.get(k) ?? { sym: p.sym, side: p.side, traders: new Set(), netUsd: 0 };
        c.traders.add(t.address); c.netUsd += p.szUsd; byCoin.set(k, c);
      }
      let consensus = [...byCoin.values()].filter((c) => c.traders.size >= 2)
        .map((c) => ({ coin: c.sym, side: c.side, traders: c.traders.size, netUsd: Math.round(c.netUsd) }))
        .sort((a, b) => b.traders - a.traders || b.netUsd - a.netUsd);
      const focus = bareTicker(String(args.symbol ?? "")).toUpperCase();
      if (focus) consensus = consensus.filter((c) => c.coin.toUpperCase() === focus);
      const topTraders = traders.slice(0, 8).map((t: { address: string; source: string; pnl: number; pnlLabel: string; maker?: number; positions?: { side: string; sym: string; szUsd: number }[] }) => ({
        address: t.address, source: t.source, pnl: t.pnl, pnlLabel: t.pnlLabel,
        ...(t.maker ? { markets_held: t.maker, not_counted: "likely a market maker" } : {}),
        positions: (t.positions ?? []).slice(0, 4).map((p) => `${p.side} ${p.sym} $${Math.round(p.szUsd / 1000)}k`),
      }));
      const recentMoves = (e?.events ?? []).slice(0, 8).map((ev: { sym: string; side: string; type: string; szUsd: number; source?: string }) => ({ coin: ev.sym, side: ev.side, type: ev.type, szUsd: ev.szUsd, source: ev.source ?? "hl" }));
      return JSON.stringify({ note: "Smart money is context, often early AND often wrong — not a signal.", consensus: counted ? consensus.slice(0, 8) : MAKERS_UNREAD_LINE, counting: MAKER_LINE, topTraders, recentMoves });
    },
  },
  {
    name: "get_positioning",
    description:
      "Get the POSITIONING read — the CROWD (funding) fused with the SMART MONEY (sharp wallets) per coin, the lead of the Smart Money tab. CONFLUENCE = the funding-fade and the smart money point the SAME way (two inputs line up; context, not a call); SPLIT = the smart money is WITH the crowd, against the fade (the fade is contested — the interesting debate). Use for 'where do the crowd and smart money agree', 'is the fade contested', or as the best single 'what should I be looking at' positioning answer. This is a read on positioning, NOT advice, and inputs lining up is not a rating (get_signal_scoreboard measures the plain fade and the fade × smart money rule). A stretched market can stay stretched. Offer to draft a call the trader sets the side for.",
    input_schema: { type: "object", properties: {} },
    run: async () => {
      const [mp, sb] = await Promise.all([
        fetch(`${AGENT_API}/intel/mispriced`).then((r) => r.json()).catch(() => null),
        fetch(`${AGENT_API}/smart/board`).then((r) => r.json()).catch(() => null),
      ]);
      const counted = countedWallets(sb);
      if (!counted) return JSON.stringify({ error: "tracked wallets unread right now" });
      const rows = fusePositioning(mp?.markets ?? [], counted) as { coin: string; verdict: string; crowdFade: string | null; smartSide: string | null; fundingAnnualPct: number | null; smartTraders: number }[];
      const both = rows.filter((r) => r.verdict === "CONFLUENCE" || r.verdict === "SPLIT");
      return JSON.stringify({
        confluence: rows.filter((r) => r.verdict === "CONFLUENCE").length,
        reads: both.slice(0, 10).map((r) => ({ coin: r.coin, verdict: r.verdict, crowd_fade: r.crowdFade, smart_side: r.smartSide, funding_annual_pct: r.fundingAnnualPct, smart_traders: r.smartTraders, read: positioningRead(r) })),
        note: "CONFLUENCE = funding-fade and smart money agree (high conviction); SPLIT = smart money is with the crowd (contested). Sparse at cold-start (needs both a funding extreme AND ≥2 clustered sharp wallets on a coin). A positioning read, not advice.",
      });
    },
  },
  {
    name: "get_mispriced",
    description:
      "Get the MISPRICED BOARD: every liquid perp by its funding, annualized (%/yr, comparable across markets). Stretched positive funding = longs crowded, the fade side is SHORT (and vice versa). Returns the most stretched markets (fade side, funding %/yr, raw 8h funding, 24h move), each market's own past fades (`past_fades`, an in-sample count, not a rating), the callers' lean beside each (`divergence` = they lean the other way), and `fade_grade`: the plain funding fade's live scoreboard reading (it has measured NOISE, worse than random entries). ALWAYS relay fade_grade; never call the fade or a stretched market an edge. Pass a symbol to read one market. Use for 'what's mispriced', 'where is funding extreme', 'where is the crowd offside'. A positioning input, not advice.",
    input_schema: {
      type: "object",
      properties: { symbol: { type: "string", description: "Optional ticker (BTC, ETH…) to focus on one market." } },
    },
    run: async (args) => {
      const [board, cons, fg] = await Promise.all([
        fetch(`${AGENT_API}/intel/mispriced`).then((r) => r.json()).catch(() => null),
        fetch(`${AGENT_API}/theses/consensus`).then((r) => r.json()).catch(() => null),
        sharedJson(`${AGENT_API}/intel/fade-grade`),
      ]);
      type M = { coin: string; direction: string; fundingAnnualPct: number; funding8hPct: number; change24hPct: number | null; status: string; edgeQuality?: { tier: string; revertedPct: number | null; samples: number } };
      const markets: M[] = board?.markets ?? [];
      if (!markets.length) return JSON.stringify({ error: "mispriced board unavailable" });
      const lean: Record<string, { side: string; participants: number }> = cons?.consensus ?? {};
      const focus = shortTicker(String(args.symbol ?? ""));
      const picked = focus ? markets.filter((m) => m.coin === focus) : markets.filter((m) => m.status === "MISPRICED");
      const rows = picked.slice(0, 12).map((m) => {
        const l = lean[m.coin];
        const diverges = !!l && l.side !== "SPLIT" && m.direction !== "NONE" && l.side !== m.direction;
        const q = m.edgeQuality;
        return {
          coin: m.coin, fade: m.direction, funding_annual_pct: m.fundingAnnualPct,
          funding_8h_pct: m.funding8hPct, change_24h_pct: m.change24hPct, status: m.status,
          // This market's own past fades (in-sample count, the scan's "past fades" fact), not a grade.
          past_fades: q ? { tier: q.tier, reverted_pct: q.revertedPct, samples: q.samples } : undefined,
          sharp_callers: l ? { lean: l.side, n: l.participants } : null,
          divergence: diverges || undefined,
        };
      });
      return JSON.stringify({
        scanned: board?.scanned ?? null,
        mispriced_count: board?.mispricedCount ?? null,
        markets: rows,
        fade_grade: fadeFamilyLine((fg?.grade ?? null) as FadeFamilyGrade | null) ?? "unread right now",
        note: "fade = the side that bets funding reverts; not a measured edge (fade_grade is its live reading: relay it). past_fades = how this market's own past fades went, counted in-sample: TRAP = stretched before and the fade lost (always surface it), PROVEN / MIXED / UNPROVEN are that count's labels, NOT a scoreboard reading, so never repeat 'proven' as a claim. 'divergence' = the callers lean the other way. Positioning input, not advice.",
      });
    },
  },
  {
    name: "get_trader",
    description:
      "Analyze a specific trader by wallet: their caller record (from public price: closed calls, hit rate, average R, merit rank) and their PUBLIC calls with the settled result of each. Use when the user is viewing or asks about a trader's track record. Only public calls are returned.",
    input_schema: {
      type: "object",
      properties: { wallet: { type: "string", description: "0x… wallet address." } },
      required: ["wallet"],
    },
    run: async (args) => {
      const w = String(args.wallet ?? "").trim();
      if (!/^0x[0-9a-fA-F]{40}$/.test(w)) return JSON.stringify({ error: "invalid wallet address" });
      // The record comes from the grader (the same numbers the profile and the board show), never
      // from statuses or P&L typed into the Lab.
      const [feedRes, procRes] = await Promise.all([
        fetch(`${AGENT_API}/feed`),
        fetch(`${AGENT_API}/theses/process/${w.toLowerCase()}`).catch(() => null),
      ]);
      if (!feedRes.ok) return JSON.stringify({ error: `feed fetch failed (${feedRes.status})` });
      const all = (await feedRes.json())?.feed ?? [];
      const proc = procRes && procRes.ok ? await procRes.json().catch(() => null) : null;
      // /feed also carries resolution announcements (no levels): not calls.
      const calls = all.filter((t: { wallet?: string; resolution?: boolean }) =>
        !t.resolution && String(t.wallet ?? "").toLowerCase() === w.toLowerCase());
      const record = proc && typeof proc.calls === "number" ? {
        graded_calls: proc.calls,
        hit_rate_pct: proc.calls > 0 ? proc.hitRate ?? null : null,
        avg_r: proc.calls > 0 ? proc.avgR ?? null : null,
        merit_rank: proc.meritRank?.title ?? null,
      } : null;
      return JSON.stringify({
        wallet: w,
        public_calls: calls.length,
        graded_record: record,
        calls: calls.slice(0, 15).map((t: Record<string, unknown>) => ({
          symbol: t.symbol, direction: t.direction,
          entry: t.entryPrice, stop: t.stopLoss, target: t.takeProfit1,
          planned_rr: callRR(t),
          graded: t.gradedOutcome === "WIN" || t.gradedOutcome === "LOSS" ? { outcome: t.gradedOutcome, r: t.gradedR ?? null } : null,
          fill: t.fillState ?? null,
        })),
        note: "graded_record is from public price: calls settled from public price, a WIN pays the call's planned R from its levels. Never quote the hit rate without the average R beside it. graded_record null or 0 closed calls = no record yet; say so. fill WORKING = price hasn't reached the entry, so there is no position yet. Calls carry no position size: never state a dollar P&L for them.",
      });
    },
  },
  {
    name: "get_verified_callers",
    description:
      "Get the public human-caller leaderboard: traders ranked by objectively-resolved public thesis calls (first-touch TP-vs-SL vs public price), needing >=5 resolved calls. Each entry also carries a `contrarian` record ({calls, avgR, edge, score} or null) — how they do on calls made AGAINST the crowd's consensus lean, so you can name who's right when they fade the crowd. Use for 'best callers', 'who's a good contrarian', or social-proof questions.",
    input_schema: { type: "object", properties: {} },
    run: async () => {
      const res = await fetch(`${AGENT_API}/theses/leaderboard`);
      if (!res.ok) return JSON.stringify({ error: `callers leaderboard failed (${res.status})` });
      const d = await res.json();
      return JSON.stringify({ criteria: d?.criteria?.grading ?? null, leaderboard: (d?.leaderboard ?? []).slice(0, 10) });
    },
  },
  {
    name: "get_contested",
    description:
      "Get the DISAGREEMENT board: symbols where credible, merit-weighted callers currently hold OPPOSING directions right now — and which SIDE has the better public record (win rate + avg-R). Consensus is cheap; disagreement between people with track records is the signal. Use for 'where do the smart callers disagree', 'what's contested', or to find high-information standoffs before taking a side.",
    input_schema: { type: "object", properties: {} },
    run: async () => {
      const res = await fetch(`${AGENT_API}/theses/contested`);
      if (!res.ok) return JSON.stringify({ error: `contested failed (${res.status})` });
      const d = await res.json();
      type Party = { displayName?: string; wallet?: string; meritRank?: { title?: string } | null; record?: unknown; contrarian?: unknown };
      type ContestedRow = { symbol: string; balance?: unknown; edge?: unknown; longs?: Party[]; shorts?: Party[] };
      const party = (p: Party) => ({ name: p.displayName || p.wallet, rank: p.meritRank?.title ?? null, record: p.record ?? null, contrarian: p.contrarian ?? null });
      const rows = ((d?.contested ?? []) as ContestedRow[]).slice(0, 8).map((r) => ({
        symbol: r.symbol, split: r.balance, edge: r.edge ?? null,
        longs: (r.longs ?? []).map(party),
        shorts: (r.shorts ?? []).map(party),
      }));
      return JSON.stringify({ count: rows.length, contested: rows, note: "`edge` names the side with the better avg-R (withheld until both sides have >=3 closed calls). `contrarian` on a participant = their fade-the-crowd record." });
    },
  },
  {
    name: "get_contrarians",
    description:
      "Get the CONTRARIANS board: callers ranked by their public record on calls made AGAINST the merit-weighted consensus lean that preceded them (settled from persisted stance snapshots, first-touch vs public price). Report each record with its sample size; a short record is not a skill. Use for 'who's the best contrarian', 'who's right fading the crowd'. Sparse until stance history accrues.",
    input_schema: { type: "object", properties: {} },
    run: async () => {
      const res = await fetch(`${AGENT_API}/theses/contrarians`);
      if (!res.ok) return JSON.stringify({ error: `contrarians failed (${res.status})` });
      const d = await res.json();
      type ContrarianRow = {
        displayName?: string; wallet?: string; meritRank?: { title?: string } | null;
        contrarianCalls?: unknown; contrarianAvgR?: unknown; contrarianWinRate?: unknown; edge?: unknown;
      };
      const rows = ((d?.contrarians ?? []) as ContrarianRow[]).slice(0, 10).map((r) => ({
        name: r.displayName || r.wallet, rank: r.meritRank?.title ?? null,
        contrarianCalls: r.contrarianCalls, contrarianAvgR: r.contrarianAvgR, contrarianWinRate: r.contrarianWinRate,
        edgeVsCrowd: r.edge,
      }));
      return JSON.stringify({ count: rows.length, contrarians: rows, note: "contrarianAvgR = avg R on calls made against the crowd; edgeVsCrowd = how much better they do fading vs following consensus." });
    },
  },
  {
    name: "xray_wallet",
    description:
      "X-ray ANY wallet's perp record from public data — no login, works on wallets that have never touched Nexus. Returns the SAME record the /analyze page shows: Hyperliquid per window (24H/7D/30D/ALL, each ACCRUING until it has enough closed positions; a position closed in many pieces counts once), the edge-decay row, the copy gate (whether the page lets anyone copy this wallet, and why not), the Orderly network incl. Nexus (per-market settled PnL + live open positions), and the Tracked Record (consistency over time). Use when the user pastes a wallet address, asks 'is this trader any good', or wants to vet someone before copying them.",
    input_schema: {
      type: "object",
      properties: { wallet: { type: "string", description: "0x… wallet address." } },
      required: ["wallet"],
    },
    run: async (args) => {
      const w = String(args.wallet ?? "").trim();
      if (!/^0x[0-9a-fA-F]{40}$/.test(w)) return JSON.stringify({ error: "invalid wallet address" });

      const [hlRes, ordRes, trkRes, pfRes] = await Promise.allSettled([
        // The SAME tape the page grades: the worker's stored, forward-collected tape
        // (falls back to reading Hyperliquid directly if the worker is down).
        fetchHLTape(w),
        fetch(`${AGENT_API}/smart/xray?address=${encodeURIComponent(w)}`).then((r) => r.json()),
        // Self-seeding: reading the history also begins/extends this wallet's Tracked
        // Record, so vetting a wallet starts grading its consistency over time.
        fetch(`${AGENT_API}/smart/xray/history?address=${encodeURIComponent(w)}`).then((r) => r.json()),
        // Total vs perp-only lifetime PnL — the HL leaderboard ranks TOTAL PnL, so a
        // wallet can show $445M there with $0 from perps (vault/spot).
        fetchHLPortfolio(w),
      ]);

      // Tracked Record first — the copy gate reads it, same as the page.
      const trk = trkRes.status === "fulfilled" ? (trkRes.value?.track as Record<string, unknown> | undefined) : undefined;

      // Hyperliquid: graded by xraySummary — the exact composition the /analyze page shows
      // (windows, ACCRUING minimums, decay, partial-tape windows, copy gate). The assistant
      // must never compute its own grade: a win rate on a window the page calls ACCRUING,
      // or "worth copying" on a wallet whose copy is locked, would contradict the page.
      // A rejected fills read is NOT "no history" — it stays distinguishable so the agent
      // never vets a real trader as a blank wallet during an outage.
      type Grade = { status: string; closed: number; fills?: number; openNet?: number; min: number; net: number; winRate?: number; pf?: number; expectancy?: number };
      const shapeWindow = (g: Grade) => g.status === "GRADED"
        ? { status: "GRADED", closed_positions: g.closed, closing_fills: g.fills, net_pnl: Math.round(g.net), win_rate_pct: Math.round(g.winRate ?? 0),
            profit_factor: fmtPf(g.pf), expectancy_per_position: Math.round((g.expectancy ?? 0) * 100) / 100, booked_on_open_positions: Math.round(g.openNet ?? 0) }
        : { status: "ACCRUING", closed_positions: g.closed, closing_fills: g.fills, needs_closed_positions: g.min, net_so_far: Math.round(g.net), booked_on_open_positions: Math.round(g.openNet ?? 0) };
      const iso = (t: number | null | undefined) => (t ? new Date(t).toISOString().slice(0, 10) : null);
      let hyperliquid: Record<string, unknown> = { fills_fetch_failed: true, closed_positions: null };
      let summary: ReturnType<typeof xraySummary> | null = null;
      if (hlRes.status === "fulfilled") {
        const tape = hlRes.value;
        summary = xraySummary({ fills: tape.fills, completeFrom: tape.truncated ? tape.oldestTs : null, track: trk ?? null });
        const grades = summary.grades as Record<string, Grade> | null;
        hyperliquid = grades
          ? {
              headline_window: summary.defaultWindow.key,
              headline_fell_back_to_all: summary.defaultWindow.fellBack,
              windows: Object.fromEntries(Object.entries(grades).map(([k, g]) => [k, shapeWindow(g)])),
              edge_decay_pf: (summary.decay ?? []).map((d: { key: string; status: string; pf: number | null }) =>
                `${d.key} ${d.status === "GRADED" ? fmtPf(d.pf) : "accruing"}`).join(" → "),
              partial_windows: summary.partialWindows,
              tape: {
                source: tape.source, fills: tape.fills.length,
                complete_from: tape.truncated ? iso(tape.oldestTs) : "wallet's first fill",
                collected_since: iso(tape.seededAt), stale: tape.stale,
              },
            }
          : { closed_positions: 0, tape: { source: tape.source, fills: tape.fills.length } };
      }
      // The copy gate — identical to the page's. When it's locked, the page offers no copy.
      const g = summary ? summary.gate : null;
      const copy_gate = g
        ? { pass: g.pass, evidence: g.evidence.map((e: { label: string }) => e.label), locked_reasons: g.reasons }
        : null;

      // Orderly: per-market aggregates per broker (ours flagged). NO per-trade tape
      // exists publicly, so never claim hold-time/timing stats from this side.
      const ord = ordRes.status === "fulfilled" ? ordRes.value : null;
      const orderlyFailed = ordRes.status === "rejected";
      const orderly = ord?.venues?.length
        ? {
            venues: ord.venues.map((v: Record<string, unknown>) => ({
              broker: v.brokerId, is_nexus: v.isNexus, realized: v.realized,
              unrealized: v.unrealized, markets: v.markets, markets_capped: !!v.marketsCapped,
              profitable_markets_pct: v.profitableMarketsPct, open_positions: v.openPositions,
              top_markets: (v.bySymbol as Record<string, unknown>[] ?? []).slice(0, 5)
                .map((s) => ({ sym: s.sym, realized: s.realized, open: s.open, side: s.side })),
            })),
            total_realized: ord.totalRealized,
            markets_capped: !!ord.marketsCapped,
            brokers_failed: ord.brokersFailed ?? [],
          }
        : null;

      // Tracked Record: the accruing, self-grading consistency read (realized-PnL
      // DELTAS between daily snapshots, not lifetime). Lets the AI separate a lucky
      // single print from a wallet that is consistently profitable over time.
      const tracked_record = trk
        ? (trk.building
            ? { status: "tracking_started", snapshots: trk.points }
            : {
                days_tracked: trk.daysTracked,
                net_realized_while_tracked: trk.netRealized,
                net_on_watched_days: trk.netWatched ?? null, // a tier needs both above zero; the rest landed between reads
                green_day_rate_pct: trk.winWindowRate,   // null until daily-cadence data accrues
                consistency_score: trk.operatorScore,    // 0-100, null until ~4 daily windows
                tier: (trk.tier as { title?: string } | null)?.title ?? null,
                trend: trk.trend,
                graded_windows: trk.gradedWindows,
              })
        : null;

      // Portfolio split: total vs perp-only lifetime PnL. A wallet with a big
      // all-time number and zero perp PnL is a vault/spot record — no perp tape
      // to grade, and it must be reported as such, never as "no history".
      const pf = pfRes.status === "fulfilled" ? pfRes.value : null;
      const hl_portfolio = pf
        ? { all_time_pnl: Math.round(pf.allTime), perp_all_time_pnl: Math.round(pf.perpAllTime) }
        : null;
      const nonPerpRecord = !!hl_portfolio && hl_portfolio.all_time_pnl > 0 && hl_portfolio.perp_all_time_pnl === 0;

      // Compact $ formatter matching the /analyze page's usd() style.
      const usdShort = (n: number) => {
        const a = Math.abs(n);
        const s = a >= 1e6 ? `${(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(1)}K` : a.toFixed(2);
        return `${n < 0 ? "-" : ""}$${s}`;
      };

      const notes = [
        orderly
          ? "Orderly figures are per-MARKET settled totals (no public per-trade tape), so hold-time/timing stats are Hyperliquid-only. tracked_record measures the CHANGE in realized PnL between daily snapshots — consistency_score/tier are EARNED from consistency over time and stay null until enough daily windows accrue; long gaps in watching are excluded so a month can't pose as a green day."
          : orderlyFailed
            ? "Orderly-network read failed (indexer error) — retry; do not report this as no history."
            : "No Orderly-network history found for this wallet on the venues probed.",
      ];
      if (nonPerpRecord)
        notes.push(`Hyperliquid shows ${usdShort(hl_portfolio!.all_time_pnl)} all-time PnL that is entirely NON-perp (vault/spot) — this wallet has no perp tape to read. Report that explicitly; never call it "no trading history".`);
      if (hlRes.status === "rejected" && !nonPerpRecord)
        notes.push("Hyperliquid fills failed to load (API error) — do NOT report this wallet as having no perp history; tell the user to retry.");
      if (orderly?.markets_capped)
        notes.push("Orderly per-venue market lists cap at 100 — total_realized may understate for diversified wallets.");
      if (orderly && (orderly.brokers_failed as string[]).length > 0)
        notes.push(`Orderly venues failed to read (${(orderly.brokers_failed as string[]).join(", ")}) — treat as unread, not empty.`);
      if (summary && summary.partialWindows.length)
        notes.push(`Partial tape: Hyperliquid serves only a wallet's 10,000 most recent fills; the tape is complete from ${(hyperliquid.tape as { complete_from?: string })?.complete_from}. Windows ${summary.partialWindows.join("/")} reach back past that — say so when quoting them.`);
      if (summary && summary.grades)
        notes.push("Reading rules (same as the /analyze page): lead with headline_window. A window marked ACCRUING has NO reading — never quote a win rate or profit factor for it. The record is its parts (net, closed positions, win rate, PF); there is no single score. closed_positions is the count; closing_fills are the pieces they were closed in, never say them as trades. booked_on_open_positions is money taken on positions still open, not in net_pnl. If copy_gate.pass is false, the page will not let the user copy this wallet — relay locked_reasons and never suggest copying it.");

      return JSON.stringify({
        wallet: w, hyperliquid, copy_gate, hl_portfolio, orderly, tracked_record,
        note: notes.join(" "),
        full_report: `/analyze?address=${w}`,
        share_link: `https://og.nexustradinglabs.com/share/xray/${w.toLowerCase()}`,
      });
    },
  },
  {
    name: "get_defi",
    description:
      "Get DeFi macro context from DeFiLlama: total DeFi TVL, the top chains by TVL, and (if a chain is named) that chain's TVL + rank. Use for 'how's DeFi TVL', 'which chains are growing', 'where's the liquidity', or to frame an asset's chain in macro terms. Read-only, free public data.",
    input_schema: {
      type: "object",
      properties: { chain: { type: "string", description: "Optional chain name (Ethereum, Base, Solana, Arbitrum…)." } },
    },
    run: async (args) => {
      // DeFiLlama is free + CORS-friendly → direct client fetch (no key, no proxy).
      const chains = await fetch("https://api.llama.fi/v2/chains").then((r) => r.json()).catch(() => null);
      if (!Array.isArray(chains) || !chains.length) return JSON.stringify({ error: "DeFiLlama unavailable" });
      const sorted = [...chains].sort((a, b) => (b.tvl || 0) - (a.tvl || 0));
      const total = sorted.reduce((s, c) => s + (Number(c.tvl) || 0), 0);
      const top = sorted.slice(0, 8).map((c, i) => ({ rank: i + 1, chain: c.name, tvl_usd: Math.round(c.tvl || 0) }));
      const want = String(args.chain ?? "").trim().toLowerCase();
      let focus: Record<string, unknown> | undefined;
      if (want) {
        const idx = sorted.findIndex((c) => String(c.name || "").toLowerCase() === want || String(c.tokenSymbol || "").toLowerCase() === want);
        if (idx >= 0) focus = { chain: sorted[idx].name, tvl_usd: Math.round(sorted[idx].tvl || 0), rank: idx + 1 };
      }
      return JSON.stringify({ total_defi_tvl_usd: Math.round(total), top_chains: top, focus, note: "Snapshot TVL from DeFiLlama. Macro liquidity context, not a trade signal." });
    },
  },
  {
    name: "get_macro",
    description:
      "Get TradFi macro quotes (via TwelveData): price + daily change for indices/FX/commodities like SPX, NDX, DXY, GOLD, US10Y. Use to frame crypto against risk-on/risk-off (e.g. 'how's the dollar', 'is risk bid today', 'what's SPX doing'). Read-only. Returns 'not configured' if the data key isn't set on the worker.",
    input_schema: {
      type: "object",
      properties: { symbols: { type: "string", description: "Comma-separated, e.g. 'SPX,DXY,GOLD'. Defaults to SPX,DXY,GOLD." } },
    },
    run: async (args) => {
      const symbols = String(args.symbols ?? "SPX,DXY,GOLD").replace(/\s+/g, "");
      const r = await fetch(`${AGENT_API}/proxy/twelvedata?symbols=${encodeURIComponent(symbols)}`).then((x) => x.json()).catch(() => null);
      if (!r || r.error) return JSON.stringify({ error: r?.error ?? "macro data unavailable" });
      return JSON.stringify({ quotes: r.quotes ?? r, note: "TradFi context to frame crypto risk appetite — not a trade signal." });
    },
  },
  {
    name: "get_indicators",
    description:
      "Get technical indicators for a crypto pair (via TAAPI): RSI, MACD, and other common reads on a chosen interval. Use when the user asks 'is BTC overbought', 'what's the RSI', 'MACD on ETH 4h'. Read-only, and TA is a lagging lens — frame it as context, never as advice. Returns 'not configured' if the data key isn't set on the worker.",
    input_schema: {
      type: "object",
      properties: {
        symbol: { type: "string", description: "Ticker like BTC, ETH, SOL." },
        interval: { type: "string", description: "Candle interval: 1h, 4h, 1d (default 1h)." },
        indicators: { type: "string", description: "Comma-separated subset of rsi,macd,ema,bbands (default rsi,macd)." },
      },
      required: ["symbol"],
    },
    run: async (args) => {
      const sym = shortTicker(String(args.symbol ?? ""));
      if (!sym) return JSON.stringify({ error: "symbol required" });
      const interval = String(args.interval ?? "1h");
      const indicators = String(args.indicators ?? "rsi,macd").replace(/\s+/g, "");
      const r = await fetch(`${AGENT_API}/proxy/taapi?symbol=${sym}&interval=${encodeURIComponent(interval)}&indicators=${encodeURIComponent(indicators)}`).then((x) => x.json()).catch(() => null);
      if (!r || r.error) return JSON.stringify({ error: r?.error ?? "indicator data unavailable" });
      return JSON.stringify({ symbol: sym, interval, indicators: r.indicators ?? r, note: "TA is a lagging context lens, not advice. An overbought reading can stay overbought." });
    },
  },
];

// ── ACTION tools (client-side navigation + thesis drafting) ──
// Still ZERO order execution / fund movement — they only take the user somewhere
// or pre-fill a planning form. The user reviews & commits everything themselves.
TOOLS.push(
  {
    name: "open_symbol",
    description: "Open the live trading page for a perp symbol (chart + order ticket). Use when the user wants to look at or trade a coin. Does NOT place any order.",
    input_schema: {
      type: "object",
      properties: { symbol: { type: "string", description: "Ticker like BTC, ETH, SOL." } },
      required: ["symbol"],
    },
    run: async (args, ctx) => {
      const sym = normSymbol(String(args.symbol ?? ""));
      ctx.navigate?.(`/perp/${sym}`);
      return JSON.stringify({ navigated: `/perp/${sym}`, note: "Opened the trading page. The user places any order themselves." });
    },
  },
  {
    name: "open_trader",
    description: "Open a trader's public profile (track record, theses, rep score) by wallet address.",
    input_schema: {
      type: "object",
      properties: { wallet: { type: "string", description: "0x… wallet address." } },
      required: ["wallet"],
    },
    run: async (args, ctx) => {
      const w = String(args.wallet ?? "").trim();
      if (!/^0x[0-9a-fA-F]{40}$/.test(w)) return JSON.stringify({ error: "invalid wallet address" });
      ctx.navigate?.(`/feed/trader/${w}`);
      return JSON.stringify({ navigated: `/feed/trader/${w}` });
    },
  },
  {
    name: "open_xray",
    description: "Open the full Wallet X-Ray report page for an address (charts, per-market breakdown, and ⚡ copy-to-agent on any live position). Use after xray_wallet when the user wants the visual breakdown, or when they ask to 'x-ray' a wallet.",
    input_schema: {
      type: "object",
      properties: { wallet: { type: "string", description: "0x… wallet address." } },
      required: ["wallet"],
    },
    run: async (args, ctx) => {
      const w = String(args.wallet ?? "").trim();
      if (!/^0x[0-9a-fA-F]{40}$/.test(w)) return JSON.stringify({ error: "invalid wallet address" });
      ctx.navigate?.(`/analyze?address=${w}`);
      return JSON.stringify({ navigated: `/analyze?address=${w}` });
    },
  },
  {
    name: "open_leaderboard",
    description: "Open the social Feed (ranks / verified callers). Use for 'show me the leaderboard' or to browse public theses.",
    input_schema: { type: "object", properties: {} },
    run: async (_args, ctx) => {
      ctx.navigate?.(`/feed`);
      return JSON.stringify({ navigated: "/feed" });
    },
  },
  {
    name: "open_autocopy",
    description:
      "Open the autonomous-agent leaderboard (TOP AGENTS) in the Lab, where the user can ⚡ Autocopy an agent from the board (each row carries its record; say how many trades it rests on) — their OWN agent then mirrors the leader's trades at their own size, mode and guardrails, with the leader's record read from settled exchange trades, not self-reported. Use when the user wants to copy/follow an agent from the board, or asks 'who should I copy' after get_top_agents (relay the records, never a recommendation).",
    input_schema: { type: "object", properties: {} },
    run: async (_args, ctx) => {
      ctx.navigate?.(`/lab?tab=agent`);
      try { window.dispatchEvent(new CustomEvent("nexus:lab-tab", { detail: { tab: "agent" } })); } catch { /* not in Lab yet — the ?tab= deep-link handles it */ }
      return JSON.stringify({ navigated: "/lab?tab=agent", note: "TOP AGENTS board — tap ⚡ Autocopy on any ranked agent to mirror it with your own agent" });
    },
  },
  {
    name: "open_mispriced",
    description:
      "Open the MISPRICED board (funding stretch, not a measured edge: the plain fade measures NOISE) — markets ranked by how stretched funding is, with the sharp-callers' merit-weighted lean beside each (it now lives in the SMART MONEY tab). Use when the user wants to browse what's mispriced / where funding is extreme. Read-only; places no order.",
    input_schema: { type: "object", properties: {} },
    run: async (_args, ctx) => {
      ctx.navigate?.(`/lab?tab=smart`);
      try { window.dispatchEvent(new CustomEvent("nexus:lab-tab", { detail: { tab: "smart" } })); } catch { /* deep-link handles it */ }
      return JSON.stringify({ navigated: "/lab?tab=smart", note: "Opened Smart Money — smart-wallet follow up top, the stretched-funding board below (an input, not a measured edge). Rows can be drafted into a thesis." });
    },
  },
  {
    name: "draft_thesis",
    description:
      "Pre-fill the Nexus Thesis Engine with a trade plan (symbol, direction, entry, stop, take-profit, notes) and open it for the user to review. This DRAFTS a plan only — it never places an order; the user reviews, adjusts sizing/risk, and saves or executes themselves.",
    input_schema: {
      type: "object",
      properties: {
        symbol: { type: "string", description: "Ticker like BTC, ETH, SOL." },
        direction: { type: "string", enum: ["LONG", "SHORT"] },
        entryPrice: { type: "number" },
        stopLoss: { type: "number" },
        takeProfit1: { type: "number" },
        notes: { type: "string", description: "Short rationale for the thesis." },
        catalyst: { type: "string", description: "Optional near-term 'why now' — the trigger the market may move on (e.g. 'CPI Thu', 'funding reset', 'range breakout'). Makes it a Signal, not just a plan." },
        targetWindow: { type: "string", description: "Optional defined exit horizon — when the trader will know they were right or wrong (e.g. '7D', '48h', 'by FOMC')." },
      },
      required: ["symbol", "direction", "entryPrice", "stopLoss", "takeProfit1"],
    },
    run: async (args, ctx) => {
      const dir = String(args.direction ?? "").toUpperCase();
      if (dir !== "LONG" && dir !== "SHORT") return JSON.stringify({ error: "direction must be LONG or SHORT" });
      const entry = Number(args.entryPrice), stop = Number(args.stopLoss), tp = Number(args.takeProfit1);
      if (![entry, stop, tp].every((n) => Number.isFinite(n) && n > 0)) return JSON.stringify({ error: "entry/stop/takeProfit must be positive numbers" });
      const draft = {
        symbol: shortTicker(String(args.symbol ?? "")), // form expects bare ticker (e.g. "BTC")
        direction: dir,
        entryPrice: String(entry),
        stopLoss: String(stop),
        takeProfit1: String(tp),
        notes: String(args.notes ?? ""),
        catalyst: args.catalyst ? String(args.catalyst) : undefined,
        targetWindow: args.targetWindow ? String(args.targetWindow) : undefined,
      };
      try { window.localStorage.setItem(THESIS_DRAFT_KEY, JSON.stringify(draft)); } catch { /* ignore */ }
      ctx.navigate?.(`/lab?tab=thesis`);
      // Fire events so it works even when the Lab is already open on the Thesis tab
      // (a re-navigate to the same URL is a no-op → the mount-only reader never ran).
      // nexus:lab-tab switches the tab via local state; nexus:thesis-draft tells an
      // already-mounted ThesisView to re-read + prefill the draft.
      try {
        window.dispatchEvent(new CustomEvent("nexus:lab-tab", { detail: { tab: "thesis" } }));
        window.dispatchEvent(new CustomEvent("nexus:thesis-draft"));
      } catch { /* non-browser / SSR — ignore */ }
      return JSON.stringify({ drafted: draft, note: "Opened the Thesis Engine pre-filled. The user reviews risk/size and saves or executes — no order was placed." });
    },
  },
  {
    name: "draft_directive",
    description:
      "Hand the user's autonomous agent an EXACT directional trade to review and arm (the ▶ TRADE flow). Unlike draft_thesis (just a plan) or the signal strategy (which picks its OWN direction), a directive makes the agent enter the user's specified direction and manage the exit for them (scale-out, trailing stop, breakeven, timeout), then stop — one-shot. This DRAFTS it and opens the Agent review panel; it NEVER arms or places anything — the user picks PAPER or live, reviews, and signs. Use when the user wants to AUTOMATE a specific trade (e.g. 'run my BTC long on the agent', 'automate this exact setup'). Only one directive is active at a time — check get_agent_directive first if unsure.",
    input_schema: {
      type: "object",
      properties: {
        symbol: { type: "string", description: "Ticker like BTC, ETH, SOL." },
        direction: { type: "string", enum: ["LONG", "SHORT"] },
        entryPrice: { type: "number", description: "Planned entry (also the trigger if the user later chooses a resting LIMIT entry)." },
        stopLoss: { type: "number" },
        takeProfit1: { type: "number" },
        takeProfit2: { type: "number", description: "Optional second target — becomes the runner leg of a scale-out ladder." },
        leverage: { type: "number", description: "Optional; defaults to the agent's configured leverage." },
      },
      required: ["symbol", "direction", "entryPrice", "stopLoss", "takeProfit1"],
    },
    run: async (args, ctx) => {
      const dir = String(args.direction ?? "").toUpperCase();
      if (dir !== "LONG" && dir !== "SHORT") return JSON.stringify({ error: "direction must be LONG or SHORT" });
      const entry = Number(args.entryPrice), stop = Number(args.stopLoss), tp = Number(args.takeProfit1);
      if (![entry, stop, tp].every((n) => Number.isFinite(n) && n > 0)) return JSON.stringify({ error: "entry/stop/takeProfit must be positive numbers" });
      // Direction-side sanity (mirrors the exec guard) so we never draft a contradiction.
      if (dir === "LONG" && !(stop < entry && tp > entry)) return JSON.stringify({ error: "for a LONG: need stop < entry < takeProfit1" });
      if (dir === "SHORT" && !(stop > entry && tp < entry)) return JSON.stringify({ error: "for a SHORT: need takeProfit1 < entry < stop" });
      const tp2 = Number(args.takeProfit2), lev = Number(args.leverage);
      const sym = shortTicker(String(args.symbol ?? ""));
      deployDirectiveFromThesis({
        symbol: sym,
        direction: dir as "LONG" | "SHORT",
        entryPrice: entry, stopLoss: stop, takeProfit1: tp,
        takeProfit2: Number.isFinite(tp2) && tp2 > 0 ? tp2 : undefined,
        leverage: Number.isFinite(lev) && lev > 0 ? lev : undefined,
      }, ctx.navigate);
      // Edge-aware sizing: surface the user's OWN record on this symbol/direction
      // so the model can factor it into position size. Analysis, NOT an auto-size —
      // a small historical sample must never mechanically set risk.
      let edge_note: string | undefined;
      const edge = (ctx.performance as { edge?: { by_symbol?: { symbol: string; trades: number; winRatePct: number; pnl: number }[]; by_side?: Record<string, { trades: number; winRatePct: number; pnl: number }> } } | null)?.edge;
      if (edge) {
        const row = edge.by_symbol?.find((r) => r.symbol === sym);
        const sideRow = edge.by_side?.[dir];
        const fmt = (p: number) => `${p >= 0 ? "+" : "-"}$${Math.abs(p)}`;
        const parts: string[] = [];
        if (row && row.trades >= 3) parts.push(`your ${sym} record: ${row.winRatePct}% over ${row.trades} trades (${fmt(row.pnl)})`);
        if (sideRow && sideRow.trades >= 3) parts.push(`your ${dir.toLowerCase()} record: ${sideRow.winRatePct}% (${fmt(sideRow.pnl)})`);
        if (parts.length) edge_note = `Edge check — ${parts.join("; ")}. Factor this into size (analysis, not an instruction); a small sample isn't destiny.`;
      }
      return JSON.stringify({ drafted: { symbol: sym, direction: dir, entry, stop, takeProfit1: tp }, edge_note, note: "Opened the Agent DIRECTIVE panel pre-filled. The user picks PAPER/live, reviews the levels, and arms it — nothing was placed or armed." });
    },
  },
  {
    name: "draft_agent",
    description:
      "Build the user's own agent from a sentence: which strategy it runs, on which coins, its size, its exits, and Paper or Dry run. Use for 'run Quiet reclaim on ETH', 'make me an agent that…', 'copy Range fade but take half off at 1R', and again with the full setup when they change something ('make it 5x'). It only fills in a draft: a card with every setting appears under your answer and the user reviews and launches it. Pass only what the user said; never fill in a size, a number or a coin for them, the app's own defaults do that. Every strategy here runs on Paper or Dry run only. For ONE exact trade in a direction they chose, use draft_directive instead.",
    input_schema: DRAFT_SCHEMA as ToolDef["input_schema"],
    run: async (args, ctx) => {
      const said = ctx.said ?? [];
      const draft = draftAgent({ said: said.at(-1) ?? "", earlier: said.slice(0, -1), args }) as AgentDraft;
      ctx.onAgentDraft?.(draft);
      return JSON.stringify(draftForCopilot(draft));
    },
  },
  {
    name: "get_agent_directive",
    description:
      "Get the connected user's current directional DIRECTIVE (the exact one-shot trade the agent is running or waiting to run): status (ARMED = waiting to fill, LIVE = position open), direction, entry type (MARKET/LIMIT) + trigger price, stop, and targets. Also returns whether Telegram alerts are linked. Use for 'what is my agent set to trade', or before drafting a new directive (only one is active at a time).",
    input_schema: { type: "object", properties: {} },
    run: async (_args, ctx) => {
      if (!ctx.wallet) return JSON.stringify({ error: "wallet not connected" });
      const res = await fetch(`${AGENT_API}/agent/${ctx.wallet}`);
      if (!res.ok) return JSON.stringify({ error: `agent fetch failed (${res.status})` });
      const d = await res.json();
      return JSON.stringify({ directive: d?.directive ?? null, telegram_linked: !!d?.tgLinked });
    },
  }
);

export const TOOL_BY_NAME: Record<string, ToolDef> = Object.fromEntries(TOOLS.map((t) => [t.name, t]));

// ── Provider-specific tool-schema shapes ──
export function anthropicTools() {
  return TOOLS.map((t) => ({ name: t.name, description: t.description, input_schema: t.input_schema }));
}
export function openaiTools() {
  return TOOLS.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } }));
}

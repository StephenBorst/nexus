---
paths:
  - "app/components/{NexusAssistant,AskNexusButton,AgentDraftCard}.tsx"
  - "app/config/assistant*.ts"
  - "app/lib/{anthropicTurn,copilot*}*.mjs"
  - "workers/nexus-lab-api/logic*.mjs"
  - "app/lib/{launcherRules,assistantGrades,hostedCopilot}.*"
---

# Ask Nexus and hosted AI

- Wallet-signed, PRO-gated proxy with our key, prompt caching (`hostedCacheBreakpoints`: the proxy drops the client's
  marks and sets two, the stable prompt block + the question's last turn; the client sends the system as [prompt, live
  context], `systemBlocks` in anthropicTurn.mjs) and a **per-MODEL daily cap of QUESTIONS**
  (`ai:usage:{addr}:{model}:{date}`). Tiers (borst 2026-11-15, the current model of each family): Haiku 5.5 100 ·
  Sonnet 5.5 40 (default) · Opus 5.5 12 · Fable 5.2 5; the 4.x tiers and Fable 5.1 are retired (a stored old id falls
  back to the default). `resolveHostedModel`/`hostedCaps` (lab-api `logic.mjs`) whitelist the id; client mirror
  `HOSTED_TIERS` in `config/assistant.ts` (`logic.test.mjs` + `app/lib/hostedCopilot.test.mjs` fail if they disagree).
  Env per family: `HOSTED_CAP_HAIKU|SONNET|OPUS|FABLE`, `HOSTED_AI_DEFAULT_MODEL`.
- **One slot per question** (`takeHostedSlot`): the client sends `_q` (random, one per question); its first request takes
  the slot, its tool rounds ride on it (≤ `HOSTED_QUESTION_ROUNDS` 5 within 15 min, `ai:q:{addr}:{q}`, else 429
  `question_rounds`). No `_q` = one slot per request (the old rule).
- **What reaches our key** (`shapeHostedBody`, 2026-11-15): only model (whitelisted), max_tokens (server ceiling),
  system, messages, CUSTOM tools (name / description / input_schema; server tools such as web search / code execution
  dropped), tool_choice auto/none, stream, effort "low". Everything else (speed, fallbacks, mcp_servers, container, …)
  is dropped. Bodies over `HOSTED_BODY_MAX_BYTES` (200 KB) → 413 `too_long` before parsing. The copilot shows the
  proxy's `hint` (`errText`).
- The counter is read + bumped under a NexusLock lease (`LOCK_KEYS.aiUsage`): busy → 409, lock down → 503, nothing sent.
- **Spend path = Bankr LLM Gateway** (`AI_GATEWAY=bankr` in wrangler.toml + secret `BANKR_LLM_KEY`) →
  `https://llm.bankr.bot/v1/messages`, dot-notation ids mapped by `bankrGatewayModel` (`BANKR_MODEL_HAIKU|SONNET|OPUS|FABLE`;
  all four ids confirmed on Bankr's model list by borst, haiku-5.5 + fable-5.2 on 2026-11-15). Falls back to
  direct Anthropic (`ANTHROPIC_API_KEY`) if the key is absent. Revert = remove `AI_GATEWAY`. Credits at bankr.bot/llm.
- **Thinking tiers (all four):** `shapeHostedBody` sets effort `low` + a 4096 ceiling (`isThinkingModel` includes Haiku 5.5); the client reads text by block TYPE and sends thinking blocks back unchanged with their
  signature (`app/lib/anthropicTurn.mjs`, `createStreamAssembler`). BYOK users get the same handling.
- **Copilot** (`NexusAssistant.tsx`, `config/assistant.ts`, `config/assistantTools.ts`): BYOK keys stay in the browser.
  Hosted sign-in signs with the connected wallet's provider (`useLabWallet`, so WalletConnect / the Android app work;
  EVM only). Each question sends the last `HISTORY_MAX_MESSAGES` 20 (`trimHistory`); BYOK requests carry top-level
  `cache_control` (prompt caching on the user's key); a stream `error` event surfaces as a line (`streamErrorText`),
  never "(empty response)". Rules in `app/lib/anthropicTurn.mjs`.
  **Lab panels in chat (2026-11-15, `app/lib/copilotLab.mjs`):** `get_funding_venues` (/intel/funding-venues), `get_calendar`
  (/intel/calendar, UTC) and `get_book_risk`'s `desk` (the risk desk's `riskDesk()` from `useRiskDesk`, in the browser) are shaped
  by the panels' own rules; unread sources stay named. `get_watchlist` (2026-11-16) reads the Watching list (`readWatch`) +
  /intel/markets through `watchRow`, read only: chat never moves the "since your last look" baseline.
  `get_my_calls` (2026-11-16) reads `/theses/status/:wallet` through `callsForCopilot`: the grader's state in words, levels,
  live distance in R ("not a grade"), recent results with TIME / TRAIL / BE exits named.
  `get_signal_scoreboard` (2026-11-16, `scoreboardForCopilot`) adds the `tide` and each REGISTERED read's served stage + its
  new-data split per side vs a random entry on that side; the prompt's THE TIDE rule: judge a side against its random
  entry, never zero, and say both numbers.
  **Words (2026-11-16, `app/lib/copilotWords.test.mjs`):** every model-facing string is checked sentence by sentence: no
  "proven"/"provably"/"+EV"/"funding-edge"/"guaranteed", and "edge" only beside a denial, the grade, or the user's own record.
  **Grounded in the live terminal (borst 2026-12-05, Lab upgrade Phase 3; shapers `app/lib/copilotLive.mjs`, starters
  `app/lib/copilotStarters.mjs`, tested `copilotLive.test.mjs`):** new tools `get_regime` (/intel/regime: the line, each
  label with its rule + numbers + as_of, the next high-impact release, tag counts; zero tags = "no tagged sample yet"),
  `get_paper_run` (one read's own run: rule in words + rule page, served stage, record since registration, n of 30, open
  trade, last closes each with its own R, the regime at entry when tagged; no read = every run as a count; a read named
  by id or words from its label via `resolveRead`, ambiguous = asks) and `get_forecast_divergence` (crowd YES vs the
  coin's own history, widest gaps first). `get_agent_status` now hands over `agentForCopilot` (picked fields only:
  status, strategy, markets, position or why it sits out, guardrails vs caps + the rolling day window; never the raw
  config / state, so no secret, key or signature reaches a prompt, test-pinned). Every shaper prints markets by
  `coinLabel`, says unread vs empty apart and carries `as_of`. The system prompt's GROUNDING rule: every number from a
  tool or the context with when it was read, unread said, no targets / predicted direction / advice, no edge unless
  CLEARED, paper run and record named apart. Failed sources are unread, never cached, never "n/a". A history that can't be read is null. The context block carries the live regime line (`regimeContextLine`, one
  shared request, ≤ 1.5 s). Starters fit the screen AND the Lab tab (`startersFor(pathname, search)`). Tools run in the
  browser, so BYOK and hosted PRO read the same data through the same shapers. BYOK's fallback model list = the current
  family (opus / sonnet / haiku 5.5, fable 5.2; a key's own list replaces it once read).
  **Token readout:** each answer shows "N in (X% from cache) · M out" (`usageLine`, anthropicTurn.mjs; Anthropic paths only).
  Bounded tool loop (max 5), models listed live from the key, thesis drafts via localStorage `nexus_thesis_draft` →
  `/lab?tab=thesis` (bare ticker, not `PERP_`). Its prompt must not call PREDICTIVE an edge or suggest inverting a read.
  **Grades (2026-11-14, pinned by `app/lib/assistantGrades.test.mjs`):** `get_market_read` = the drawer's
  `/intel/market/:coin` (each lens + its grade line), the default for "read X for me". No tool hands the model a
  conviction verdict over ungraded inputs (`get_read` lists inputs with / against a side; `get_conviction` counts them
  and carries the plain fade's own grade from `/intel/fade-grade`); the prompt's GRADES rule forbids summing inputs.
- **Ask Nexus has one trigger** (borst 2026-12-26): the "Ask ◆" pill, `AskNexusButton.tsx` / `.nx-ask` (Lab header, /markets, Feed, and the
  floating launcher). Where it shows is still `launcherRules.mjs`. On desktop Pro Trade it docks in Orderly's footer bar
  (`"foot"`, borst 2027-01-01): the order column runs to the bottom of the screen, so the corner button sat on the Fees row. Inline "Ask Nexus about X →" links are prompts, not the trigger.

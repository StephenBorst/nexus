import type { AgentConfig } from "./types";
import { agentCardStyle, agentLabelStyle } from "./styles";
import { NumberField, AgentToggleCard } from "./AgentPanels";
import { L as C, LAB_SIGNAL as SIGNAL } from "@/config/theme";
import { GUARDRAIL_LIMITS, GUARDRAIL_DEFAULTS, guardrailConfigRefusal } from "@/lib/agentGuardrails.mjs";

// ── Circuit breakers (Agent tab, 2026-12-13): the two opt-in risk breakers of app/lib/agentGuardrails.mjs ─────────────
// Writes three optional config fields through the form's own setConfig; saved by the same Update / Save buttons and
// checked by lab-api (guardrailConfigRefusal), enforced by exec. Off = the field unset. Words state what each does, no
// claim about results. Formats nothing itself: numbers come straight from the config.

const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui)";
const L = GUARDRAIL_LIMITS;

function Field({ label, suffix, value, min, max, step, onCommit }: {
  label: string; suffix: string; value: number; min: number; max: number; step: number; onCommit: (n: number) => void;
}) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ ...agentLabelStyle, fontSize: 9 }}>{label}</div>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <NumberField value={value} min={min} max={max} step={step} onCommit={onCommit} />
        <span style={{ color: C.text.muted, fontFamily: MONO, fontSize: 10 }}>{suffix}</span>
      </div>
    </div>
  );
}

export function AgentBreakers({ config, onChange }: { config: AgentConfig; onChange: (patch: Partial<AgentConfig>) => void }) {
  const riskSized = Number(config.riskPerTradeUsd ?? 0) > 0;
  const dailyOn = Number(config.maxDailyLossR ?? 0) > 0;
  const streakOn = Number(config.maxConsecutiveLosses ?? 0) > 0;
  const why = guardrailConfigRefusal(config);
  const clamp = (n: number, lim: { min: number; max: number; int: boolean }) => {
    const v = Math.min(lim.max, Math.max(lim.min, n));
    return lim.int ? Math.round(v) : v;
  };

  return (
    <div>
      <div style={{ fontFamily: UI, fontSize: 12.5, lineHeight: 1.55, color: C.text.fog, margin: "2px 0 10px", overflowWrap: "anywhere" }}>
        Limits on new entries. Open positions keep their stop, target and time stop. They read your closed trades, not the market. Off unless you switch one on.
      </div>

      <AgentToggleCard
        label="DAILY STOP IN R"
        description={<>Once the day’s closed trades add up to −{config.maxDailyLossR || GUARDRAIL_DEFAULTS.maxDailyLossR}R, it opens nothing new until the agent’s day resets (the same rolling 24h as the dollar daily stop). Needs fixed risk per trade.</>}
        on={dailyOn}
        onToggle={() => {
          if (dailyOn) onChange({ maxDailyLossR: undefined });
          else if (riskSized) onChange({ maxDailyLossR: GUARDRAIL_DEFAULTS.maxDailyLossR });
        }}
      />
      {!riskSized ? (
        <div style={{ fontFamily: MONO, fontSize: 11, lineHeight: 1.5, color: C.text.muted, margin: "-4px 0 10px", overflowWrap: "anywhere" }}>
          Needs FIXED RISK / TRADE (house exit, paper), set under Exit Contract &amp; Sizing. Without a known risk per trade there is no R to count.
        </div>
      ) : null}
      {dailyOn && riskSized ? (
        <div style={{ ...agentCardStyle, marginTop: -4 }}>
          <Field label="STOP AT" suffix="R lost today" value={Number(config.maxDailyLossR)} min={L.maxDailyLossR.min} max={L.maxDailyLossR.max} step={L.maxDailyLossR.step}
            onCommit={(n) => onChange({ maxDailyLossR: clamp(n, L.maxDailyLossR) })} />
          <div style={{ color: C.text.muted, fontFamily: MONO, fontSize: 10.5, lineHeight: 1.5, marginTop: 6 }}>
            1R = your fixed risk (${config.riskPerTradeUsd}). A gap can close a trade past its stop, so a day can end below the limit.
          </div>
        </div>
      ) : null}

      <AgentToggleCard
        label="LOSING-STREAK PAUSE"
        description={<>After {config.maxConsecutiveLosses || GUARDRAIL_DEFAULTS.maxConsecutiveLosses} losing closes in a row, it opens nothing new for {config.cooldownHours || GUARDRAIL_DEFAULTS.cooldownHours}h. The count then starts again from zero.</>}
        on={streakOn}
        onToggle={() => onChange(streakOn
          ? { maxConsecutiveLosses: undefined, cooldownHours: undefined }
          : { maxConsecutiveLosses: GUARDRAIL_DEFAULTS.maxConsecutiveLosses, cooldownHours: Number(config.cooldownHours) > 0 ? config.cooldownHours : GUARDRAIL_DEFAULTS.cooldownHours })}
      />
      {streakOn ? (
        <div style={{ ...agentCardStyle, marginTop: -4 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 12 }}>
            <Field label="LOSSES IN A ROW" suffix="closes" value={Number(config.maxConsecutiveLosses)} min={L.maxConsecutiveLosses.min} max={L.maxConsecutiveLosses.max} step={L.maxConsecutiveLosses.step}
              onCommit={(n) => onChange({ maxConsecutiveLosses: clamp(n, L.maxConsecutiveLosses) })} />
            <Field label="PAUSE FOR" suffix="hours" value={Number(config.cooldownHours ?? GUARDRAIL_DEFAULTS.cooldownHours)} min={L.cooldownHours.min} max={L.cooldownHours.max} step={L.cooldownHours.step}
              onCommit={(n) => onChange({ cooldownHours: clamp(n, L.cooldownHours) })} />
          </div>
          <div style={{ color: C.text.muted, fontFamily: MONO, fontSize: 10.5, lineHeight: 1.5, marginTop: 6 }}>
            A loss = a close below $0. A $0 close or a win resets the count. Kill and webhook CLOSE still work during a pause.
          </div>
        </div>
      ) : null}

      {why ? (
        <div style={{ fontFamily: MONO, fontSize: 11, color: SIGNAL.watch, margin: "2px 0 8px", overflowWrap: "anywhere" }}>Won’t save: {why}</div>
      ) : null}
    </div>
  );
}

export default AgentBreakers;

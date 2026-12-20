// The Bracket Ticket's two risk warnings (borst 2026-12-20, PR 4), in the one soft amber the product keeps for "watch this"
// (SIGNAL.watch). It lives in its own file so BracketTicket.tsx stays ink-only, as the pins on it say. It formats nothing:
// the words and the tier come from bracketTicket.riskWarning (through ticketView). Tier 1 = the line; tier 2 = the line and
// one extra tick the confirm step waits for. Neither ever blocks a funded order on its own.
import { UI, SIGNAL } from "@/config/theme";

export type RiskWarn = { tier: 0 | 1 | 2; text: string | null; ackLabel: string | null };

export function RiskWarning({ warn, confirm = false, ack = false, onAck }: { warn: RiskWarn; confirm?: boolean; ack?: boolean; onAck?: (v: boolean) => void }) {
  if (!warn.text) return null;
  return (
    <>
      <div role="status" style={{ fontFamily: UI, fontSize: confirm ? 13 : 12.5, lineHeight: 1.5, color: SIGNAL.watch, marginTop: 6 }}>{warn.text}</div>
      {confirm && warn.tier === 2 && onAck && (
        <label style={{ display: "flex", alignItems: "flex-start", gap: 8, marginTop: 8, fontFamily: UI, fontSize: 13, lineHeight: 1.5, color: SIGNAL.watch, cursor: "pointer" }}>
          <input type="checkbox" checked={ack} onChange={(e) => onAck(e.target.checked)} style={{ marginTop: 4, width: 18, height: 18 }} />
          <span>{warn.ackLabel}</span>
        </label>
      )}
    </>
  );
}

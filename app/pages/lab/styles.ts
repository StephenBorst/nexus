// Shared inline styles + status config for The Lab.
// Extracted from index.tsx (god-file split) — pure constants, no behavior change.
import type { CSSProperties } from "react";
import type { ThesisStatus } from "./types";
import { C, S, RADIUS, MONO } from "./tokens";

export const cardStyle: CSSProperties = {
  background: "linear-gradient(180deg, rgba(255,255,255,0.045), rgba(255,255,255,0) 38%), var(--nx-canvas)",
  border: "1px solid rgba(255,255,255,0.10)",
  borderRadius: 16,
  padding: "14px 16px",
  boxShadow: "inset 0 1px 0 rgba(255,255,255,0.08)",
};

export const labelStyle: CSSProperties = {
  fontSize: 9,
  letterSpacing: "0.16em",
  textTransform: "uppercase",
  color: C.text.muted,
  marginBottom: S.sm,
  fontFamily: "var(--nx-font-ui)",
};

export const navBtnStyle: CSSProperties = {
  background: "none",
  border: `1px solid ${C.border}`,
  color: C.text.muted,
  fontFamily: MONO,
  fontSize: 11,
  padding: "5px 12px",
  cursor: "pointer",
  borderRadius: 999,
};

export const inputStyle: CSSProperties = {
  width: "100%",
  background: C.inset,
  border: `1px solid ${C.border}`,
  borderRadius: RADIUS.sm,
  color: C.text.bright,
  fontFamily: MONO,
  fontSize: 12,
  padding: "8px 10px",
  outline: "none",
  boxSizing: "border-box",
};

export const fieldLabelStyle: CSSProperties = {
  fontSize: 9,
  color: C.text.faint,
  fontFamily: MONO,
  letterSpacing: "0.1em",
  marginBottom: S.xs,
  display: "block",
};

export const STATUS_CONFIG: Record<ThesisStatus, { label: string; color: string; bg: string; border: string }> = {
  ACTIVE:      { label: "ACTIVE",      color: "#d4d4d8", bg: "transparent", border: "#33333a" },
  HIT_TP:      { label: "HIT TP",      color: "#3ecf8e", bg: "transparent", border: "#33333a" },
  STOPPED_OUT: { label: "STOPPED OUT", color: "#f7525f", bg: "transparent", border: "#33333a" },
  INVALIDATED: { label: "INVALIDATED", color: "#a1a1aa", bg: "transparent", border: "#33333a" },
  // A declared order expiry closed it unfilled (callMath fillWindowPlan): not a win, not a loss.
  EXPIRED:     { label: "EXPIRED",     color: "#a1a1aa", bg: "transparent", border: "#33333a" },
};

export const CLOSED_STATUSES: ThesisStatus[] = ["HIT_TP", "STOPPED_OUT", "INVALIDATED", "EXPIRED"];

// ─── Agent (Trading Agent tab) styles — Obsidian Mercury tokens ─────────────
export const agentCardStyle: CSSProperties = {
  background: "linear-gradient(180deg, rgba(255,255,255,0.035), rgba(255,255,255,0) 38%), var(--nx-canvas)",
  border: "1px solid rgba(255,255,255,0.10)",
  borderRadius: 12,
  padding: S.lg,
  marginBottom: S.md,
  boxShadow: "inset 0 1px 0 rgba(255,255,255,0.06), 0 1px 0 rgba(0,0,0,0.4)",
};

export const agentLabelStyle: CSSProperties = {
  fontFamily: MONO,
  fontSize: 10,
  color: C.text.muted,
  textTransform: "uppercase",
  letterSpacing: "0.1em",
  marginBottom: S.xs,
};

export const agentHelperStyle: CSSProperties = {
  fontFamily: "var(--nx-font-ui, sans-serif)",
  fontSize: 12,
  lineHeight: 1.5,
  color: C.text.fog,
  textTransform: "none",
  letterSpacing: "normal",
};

export const agentInputStyle: CSSProperties = {
  background: C.inset,
  border: "1px solid rgba(255,255,255,0.12)",
  borderRadius: 8,
  color: C.text.bright,
  fontFamily: MONO,
  fontSize: 13,
  padding: "6px 10px",
  width: "100%",
  outline: "none",
};

// The ONE rationed accent CTA — filled green. Use ≤1 per card/screen.
export const btnPrimary: CSSProperties = {
  background: "#ededf018",
  border: `1px solid ${C.accent}`,
  borderRadius: RADIUS.sm,
  color: C.accent,
  fontFamily: MONO,
  fontSize: 11,
  padding: "8px 16px",
  cursor: "pointer",
  letterSpacing: "0.05em",
  textTransform: "uppercase",
  fontWeight: 600,
};

// Quiet default button — everything that isn't the primary action.
export const btnGhost: CSSProperties = {
  background: "none",
  border: `1px solid ${C.border}`,
  borderRadius: RADIUS.sm,
  color: C.text.muted,
  fontFamily: MONO,
  fontSize: 11,
  padding: "8px 16px",
  cursor: "pointer",
  letterSpacing: "0.05em",
  textTransform: "uppercase",
};

// Toggle (active/inactive) — used for mode/selector buttons. Active = rationed
// accent; inactive = quiet. Keeps hierarchy by tone, not by adding new colors.
export const agentBtnStyle = (active: boolean): CSSProperties =>
  active ? { ...btnPrimary } : { ...btnGhost };

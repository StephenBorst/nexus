// The scoreboard as /proof reads it (GET /intel/axis-backtest): only the fields a component renders.
type SideStat = { samples: number; hitRate: number; meanBps: number };
type Drift = { baseBps: number; excessBps: number; excessStable: boolean; bySide: Record<"LONG" | "SHORT", { baseBps: number; excessBps: number; samples: number }> };
type Horizon = { h: number; samples: number; hitRate: number; meanBps: number; stable: boolean; verdict: string; drift?: Drift };
type ExitGrade = { preset: string; tpPercent: number; slPercent: number; maxHoldHours: number; samples: number; hitRate: number; netBps: number; stable: boolean; verdict: string; exits: Record<string, number>; avgHoldH: number; presetExit?: boolean; shadowOf?: string; bySide?: Record<"LONG" | "SHORT", SideStat>; oos?: { since: string; samples: number; hitRate: number; netBps: number }; exitContract?: string; avgSlPercent?: number; atrMult?: number; rMultiple?: number; funding?: FundingLine };
// The graded exit also net of the funding its trades paid while open (an estimate; the grade above doesn’t use it).
type FundingLine = { estimate: boolean; samples: number; missing: number; feesNetBps?: number; netBps: number; hitRate: number; costBps: number; oos: { samples: number; missing: number; feesNetBps?: number; netBps: number; hitRate: number; costBps: number } };
type AxisSides = Record<"LONG" | "SHORT", { events: number; r: { samples: number; hitRate: number; meanR: number } }>;
type RandomSide = { verdict: string; n: number; pctBeaten?: number; realMeanR?: number; randomMedianR?: number; moreTradesNeeded?: number | null };
type RandomBaseline = { metric: string; runs: number; window: { from: string; to: string; hours: number }; pooled: RandomSide; bySide: Record<"LONG" | "SHORT", RandomSide> };
export type Tide = { metric: string; from: string; to: string; markets: number; LONG: { n: number; meanR: number }; SHORT: { n: number; meanR: number } };
// A read registered in the read pipeline: the same grade on events after its registration only.
export type OosGrade = { since: string; verdict: string; r?: { samples: number; meanR: number } | null };
export type AxisRow = { name: string; label: string; verdict: string; r?: { samples: number; meanR: number; hitRate?: number } | null; best: (Horizon & { bySide?: Record<"LONG" | "SHORT", SideStat> }) | null; horizons?: Horizon[]; exit?: ExitGrade | null; exit24h?: ExitGrade | null; exitGraded?: ExitGrade | null; sides?: AxisSides; random?: RandomBaseline | null; oos?: OosGrade | null };
export type PipelineRead = { axis: string; side?: string; stage: string; registeredAt?: string; next?: string; paperWallet?: string | null; numbers?: { events: number; meanR: number; beatsRandomPct?: number | null; exitTrades?: number; exitNetBps?: number | null } };
export type Scorecard = { failed?: boolean; axes: AxisRow[]; tide?: Tide | null; pipeline?: { rules?: { minEvents?: number }; reads?: PipelineRead[] } | null; config?: { minSamples: number; coins: string[]; horizonsHours: number[] }; asOf?: string };

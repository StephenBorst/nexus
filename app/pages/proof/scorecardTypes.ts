// The scoreboard (/intel/axis-backtest) as /proof reads it: only the fields the page uses.
export type Tide = { metric: string; from: string; to: string; markets: number; LONG: { n: number; meanR: number }; SHORT: { n: number; meanR: number } };
export type AxisRow = { name: string; label: string };
export type PipelineRead = { axis: string; side?: string; status?: "running" | "stopped"; live?: boolean; registeredAt?: string; paperWallet?: string | null; numbers?: { events: number; meanR: number | null; hitRate?: number | null; beatsRandomPct?: number | null; bets?: { days: number; pct: number | null } | null } };
export type Scorecard = { failed?: boolean; axes: AxisRow[]; tide?: Tide | null; pipeline?: { reads?: PipelineRead[]; note?: string } | null; trendGate?: unknown; asOf?: string };

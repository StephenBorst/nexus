import { C } from "@/config/theme";
/** Green / red for a price move or P&L only (docs/brand.md rule 5). */
export const TONE: Record<string, string> = { up: C.pos, down: C.neg, flat: C.text.fog };

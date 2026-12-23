// Hit rate and win rate, defined once (borst 2026-12-02: the two must never be confusable). /proof's "How we count" prints
// exactly these words.
/** Plain definition of a hit rate, finishing the sentence "Hit rate: …". */
export const HIT_RATE_DEF = "how often the price moved the read’s way a set number of hours after it fired. Gross, close to close: no stop, no target, no fees. Never called a win rate.";
/** Plain definition of a win rate, finishing the sentence "Win rate: …". */
export const WIN_RATE_DEF = "how often a trade reached its 1.5R target before its stop. Never called a hit rate.";

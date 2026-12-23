// What the market story's dollar figures are, in one place (2026-12-22). They used to be labelled "Per $100 risked", which
// reads as an average trade; they are the sum of every closed trade of every bot, each sized to risk $100. Its own small file
// so the app, the boot layers and lab-api print the same words without the app loading the story's rules.
export const RISK_USD = 100;
/** Printed beside the numbers on /proof and in the Lab's bar. */
export const STORY_TOTAL = `Total across all strategies, $${RISK_USD} risked per trade`;
export const STORY_NOTE = `${STORY_TOTAL}, on paper, after fees and funding. 30 days includes this week.`;
/** Over the family radar: the same totals, split by family. */
export const RADAR_NOTE = `Each family’s total, $${RISK_USD} risked per trade, after fees and funding. Under it: the win rate, and the break-even rate (BE) it had to beat.`;

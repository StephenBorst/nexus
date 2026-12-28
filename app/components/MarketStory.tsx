// The market story line (open observatory step 2, 2026-12-22): what longs and shorts made this week and over 30 days, from
// every paper bot's closed trades. Tops /proof (StoryNumbers under its headline). The Lab carries no story block (2026-12-22). Every string is
// finished by GET /signals/story (rules app/lib/marketStory.mjs); this only lays it out. Longs and shorts sit in columns, so
// a flip reads straight down. Green / red on the money only.
import { C, MONO, UI } from "@/config/theme";
import { useFeed } from "@/hooks/useLabFeed";
import { STORY_TOTAL } from "@/lib/storyWords.mjs";
import { STORY_URL, STORY_COPY, STORY_EVERY_MS, storyOk } from "@/lib/feedSources.mjs";
import { SideWords } from "@/components/SideWords";

export type Tone = "pos" | "neg" | "flat";
export type Cell = { usd: string; tone: Tone; closed: number; closedText: string; rate: string };
export type Family = { key: string; name: string; what: string; bots: string; d7: Cell; d30: Cell };
export type Agreement = { coin: string; side: string; head: string; count: string; detail: string };
/** One paper bot on the open board (app/lib/openBoard.mjs boardRow): every string finished; `sort` = numbers to order by. */
/** The same trades after slippage (bookCost.mjs). */
export type BookColumn = { value: string; tone: Tone; under: string | null; line: string | null; n: number };
export type BoardRow = {
  axis: string; name: string; what?: string; family: string | null; style: string | null; direction: "LONG" | "SHORT" | "BOTH"; unread: boolean;
  d7: { usd: string; tone: Tone } | null; d30: { usd: string; tone: Tone } | null; all: { usd: string; tone: Tone } | null;
  closed: number | null; rate: string | null; perTrade: string | null; sort: Record<string, number | null> | null;
  drawdown: { usd: string; tone: Tone } | null; days: string | null; status: "running" | "stopped"; live: boolean;
  book?: BookColumn | null;
  open: string | null; openCoin: string | null; openSide?: string | null; sides: string[]; since: string | null; leftOut: string | null;
};
export type Story = {
  board?: { rows: BoardRow[]; yardsticks: BoardRow[] };
  builtAt: number; title: string; sub: string; regime: string; note: string; gaps: string | null; line: string;
  windows: { key: string; label: string; sides: { name: string; usd: string; tone: Tone; closed: number }[] }[];
  families: Family[];
  consensus: { items: Agreement[]; more: string | null; none: string | null };
  luck?: { line: string } | null;
  book?: BookColumn | null;
};

/** One request for the page. `story`: undefined = reading, null = unread. */
export function useStory() {
  const { data, entry } = useFeed<Story>(STORY_URL, { everyMs: STORY_EVERY_MS, copyKey: STORY_COPY, valid: storyOk });
  return { story: data, entry };
}

export const toneInk = (t: Tone) => (t === "pos" ? C.pos : t === "neg" ? C.neg : C.text.fog);

const HOLD = [{ key: "d7", label: "This week" }, { key: "d30", label: "30 days" }];

/** Longs and shorts, this week over 30 days. Same height while reading, read or unread. */
export function StoryNumbers({ story, big = false }: { story: Story | null | undefined; big?: boolean }) {
  const rows = story ? story.windows : HOLD;
  const size = big ? 20 : 13, line = big ? "28px" : "18px";
  const head = { fontFamily: UI, fontSize: big ? 12 : 11, lineHeight: big ? "18px" : "16px", color: C.text.muted } as const;
  return (
    <div role="table" aria-label={`${STORY_TOTAL}, after fees and funding`} style={{ display: "grid", gridTemplateColumns: "max-content max-content max-content", columnGap: big ? 24 : 16, alignItems: "baseline" }}>
      <div role="row" style={{ display: "contents" }}>
        <span role="columnheader" style={head}>Total</span>
        <span role="columnheader" style={{ ...head, textAlign: "right" }}><SideWords text={"Longs"} /></span>
        <span role="columnheader" style={{ ...head, textAlign: "right" }}><SideWords text={"Shorts"} /></span>
      </div>
      {rows.map((w) => (
        <div role="row" key={w.key} style={{ display: "contents" }}>
          <span role="rowheader" style={{ fontFamily: UI, fontSize: big ? 14 : 12, lineHeight: line, color: C.text.fog, whiteSpace: "nowrap" }}>{w.label}</span>
          {("sides" in w ? w.sides as Story["windows"][number]["sides"] : [null, null]).map((s, i) => (
            <span role="cell" key={i} style={{ textAlign: "right", fontFamily: MONO, fontSize: s && s.closed === 0 ? 11 : size, lineHeight: line, minWidth: big ? 84 : 58, fontWeight: big ? 600 : 500, color: s ? toneInk(s.tone) : C.text.faint, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{s ? s.usd : "—"}</span>
          ))}
        </div>
      ))}
    </div>
  );
}

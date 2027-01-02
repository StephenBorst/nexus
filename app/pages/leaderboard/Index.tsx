import { useMemo, useState } from "react";
import { SWRConfig, useSWRConfig, type SWRConfiguration } from "swr";
import { GeneralLeaderboardWidget } from "@orderly.network/trading-leaderboard";
import { useScreen } from "@orderly.network/ui";
import { getPageMeta } from "@/utils/seo";
import { renderSEOTags } from "@/utils/seo-tags";
import NexusPageHeader from "@/components/NexusPageHeader";
import { Button } from "@/components/ui";
import { C, UI } from "@/config/theme";
import { BOARD_FAILED, BOARD_FAILED_SUB, afterRead, boardFailed } from "@/lib/leaderboardRead.mjs";

export default function LeaderboardIndex() {
  const pageMeta = getPageMeta("/leaderboard");
  const { isMobile } = useScreen(); // the widget's own switch between its table and its endless list
  const { cache } = useSWRConfig();
  const [reads, setReads] = useState<{ table?: boolean; pages?: boolean }>({});
  const [attempt, setAttempt] = useState(0);
  const failed = boardFailed(reads, isMobile);
  // The widget prints "No results found." when its request fails, so the page listens to that same request.
  const listen = useMemo<SWRConfiguration>(() => ({
    onError: (_err, key) => setReads((r) => afterRead(r, { key, ok: false, hasRows: cache.get(key)?.data !== undefined })),
    onSuccess: (_data, key) => setReads((r) => afterRead(r, { key, ok: true })),
  }), [cache]);

  return (
    <>
      {renderSEOTags(pageMeta)}
      <div className="nx-page">
      <NexusPageHeader eyebrow="Leaderboard · Traders" title="Leaderboard" sub="Top traders ranked by profit and volume. Rankings fill in from settled trades across Orderly markets." />
      {failed && (
        <div role="status" style={{ display: "grid", justifyItems: "center", gap: 8, padding: "72px 16px", margin: "24px 0", textAlign: "center", fontFamily: UI, border: `1px solid ${C.border}`, borderRadius: 18 }}>
          <span style={{ fontSize: 16, fontWeight: 600, color: C.text.bright }}>{BOARD_FAILED}</span>
          <span style={{ fontSize: 13, lineHeight: 1.45, color: C.text.fog }}>{BOARD_FAILED_SUB}</span>
          <Button style={{ marginTop: 8 }} onClick={() => { setReads({}); setAttempt((n) => n + 1); }}>Try again</Button>
        </div>
      )}
      {/* Hidden, not removed: the widget keeps retrying and the board comes back by itself. */}
      <SWRConfig value={listen}>
        <div className="nx-board-shell oui-py-6" hidden={failed}>
          <GeneralLeaderboardWidget key={attempt} />
        </div>
      </SWRConfig>
      </div>
    </>
  );
}

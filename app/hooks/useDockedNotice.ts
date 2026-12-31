// Portfolio, Spot, Messages, Leaderboard and Vaults: Orderly's announcements card sits in the page as one slim row under the
// header instead of floating over the content (app/styles/dockedNotice.css). useBannerHeight.ts folds it once when it appears.
import { useEffect } from "react";
import "@/styles/dockedNotice.css";

export function useDockedNotice() {
  useEffect(() => {
    document.documentElement.classList.add("nx-notice-docked");
    return () => document.documentElement.classList.remove("nx-notice-docked");
  }, []);
}

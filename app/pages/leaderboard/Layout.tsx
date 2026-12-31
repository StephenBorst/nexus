import { useEffect } from "react";
import { Outlet } from "react-router-dom";
import { Scaffold } from "@orderly.network/ui-scaffold";
import { useOrderlyConfig } from "@/utils/config";
import { useNav } from "@/hooks/useNav";
import { useDockedNotice } from "@/hooks/useDockedNotice";
import "@/hooks/useRouteClass"; // brings secondary.css; through that file, so the sheet never sits in a chunk with no code

export default function LeaderboardLayout() {
  useDockedNotice();
  const config = useOrderlyConfig();
  const { onRouteChange } = useNav();
  // Scopes the leaderboard rules in index.css.
  useEffect(() => {
    document.documentElement.classList.add("nx-leaderboard-route");
    return () => document.documentElement.classList.remove("nx-leaderboard-route");
  }, []);

  return (
    <Scaffold
      mainNavProps={{
        ...config.scaffold.mainNavProps,
        initialMenu: "/leaderboard",
      }}
      footerProps={config.scaffold.footerProps}
      routerAdapter={{
        onRouteChange,
      }}
      bottomNavProps={config.scaffold.bottomNavProps}
    >
      <Outlet />
    </Scaffold>
  );
}


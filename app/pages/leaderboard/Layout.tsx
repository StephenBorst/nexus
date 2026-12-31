import { Outlet } from "react-router-dom";
import { Scaffold } from "@orderly.network/ui-scaffold";
import { useOrderlyConfig } from "@/utils/config";
import { useNav } from "@/hooks/useNav";
import { useDockedNotice } from "@/hooks/useDockedNotice";
import { useRouteClass } from "@/hooks/useRouteClass";

export default function LeaderboardLayout() {
  useDockedNotice();
  const config = useOrderlyConfig();
  const { onRouteChange } = useNav();
  // Scopes the leaderboard rules in index.css.
  useRouteClass("nx-leaderboard-route");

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


import { Outlet } from "react-router-dom";
import { Scaffold } from "@orderly.network/ui-scaffold";
import { useOrderlyConfig } from "@/utils/config";
import { useNav } from "@/hooks/useNav";

export default function LeaderboardLayout() {
  const config = useOrderlyConfig();
  const { onRouteChange } = useNav();

  return (
    <div style={{ width: "100%", overflowX: "clip" }}>
      <Scaffold
        mainNavProps={{
          ...config.scaffold.mainNavProps,
          initialMenu: "/points",
        }}
        footerProps={config.scaffold.footerProps}
        routerAdapter={{
          onRouteChange,
        }}
        bottomNavProps={config.scaffold.bottomNavProps}
      >
        <Outlet />
      </Scaffold>
    </div>
  );
}

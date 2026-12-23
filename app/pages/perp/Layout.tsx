import { Outlet } from "react-router-dom";
import { Scaffold } from "@orderly.network/ui-scaffold";
import { useOrderlyConfig } from "@/utils/config";
import { useNav } from "@/hooks/useNav";
import AccountSetupBar from "@/components/AccountSetupBar";

export default function PerpLayout() {
  const config = useOrderlyConfig();
  const { onRouteChange } = useNav();

  return (
    <Scaffold
      mainNavProps={config.scaffold.mainNavProps}
      footerProps={config.scaffold.footerProps}
      routerAdapter={{
        onRouteChange,
        currentPath: "/",
      }}
      bottomNavProps={config.scaffold.bottomNavProps}
    >
      {/* A connected wallet that can't trade yet: what's missing + the one next step (create / enable / deposit). */}
      <AccountSetupBar />
      {/* Everything else is the view's own (Symbol.tsx): Pro keeps its strips, Simple has none above its chart. */}
      <Outlet />
    </Scaffold>
  );
}


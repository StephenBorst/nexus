import { Outlet } from "react-router-dom";
import { Scaffold } from "@orderly.network/ui-scaffold";
import { useOrderlyConfig } from "@/utils/config";
import { useNav } from "@/hooks/useNav";
import { useRouteClass } from "@/hooks/useRouteClass";

export default function PerpLayout() {
  const config = useOrderlyConfig();
  const { onRouteChange } = useNav();
  // Orderly's floating announcements card is off on Trade (index.css): its rows are in the bell's Notices tab.
  useRouteClass("nx-perp-route");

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
      {/* Everything else is the view's own (Symbol.tsx): Pro keeps its strips, Simple has none above its chart. */}
      <Outlet />
    </Scaffold>
  );
}


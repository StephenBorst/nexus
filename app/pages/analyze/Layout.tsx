import { Outlet } from "react-router-dom";
import { useOrderlyConfig } from "@/utils/config";
import { Scaffold } from "@orderly.network/ui-scaffold";
import { useNav } from "@/hooks/useNav";
import { useRouteClass } from "@/hooks/useRouteClass";

export default function AnalyzeLayout() {
  const config = useOrderlyConfig();
  const { onRouteChange } = useNav();
  // Scopes the Orderly announcement card rule in index.css (proof surface, like Lab/Proof).
  useRouteClass("nx-analyze-route");
  return (
    <Scaffold
      mainNavProps={{
        ...config.scaffold.mainNavProps,
        initialMenu: "/analyze",
      }}
      footerProps={config.scaffold.footerProps}
      routerAdapter={{ onRouteChange }}
      bottomNavProps={config.scaffold.bottomNavProps}
    >
      <Outlet />
    </Scaffold>
  );
}

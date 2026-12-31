import { useEffect } from "react";
import { Outlet } from "react-router-dom";
import { useOrderlyConfig } from "@/utils/config";
import { Scaffold } from "@orderly.network/ui-scaffold";
import { useNav } from "@/hooks/useNav";
import "@/hooks/useRouteClass"; // brings secondary.css; through that file, so the sheet never sits in a chunk with no code

export default function AnalyzeLayout() {
  const config = useOrderlyConfig();
  const { onRouteChange } = useNav();
  // Scopes the Orderly announcement card rule in index.css (proof surface, like Lab/Proof).
  useEffect(() => {
    document.documentElement.classList.add("nx-analyze-route");
    return () => document.documentElement.classList.remove("nx-analyze-route");
  }, []);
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

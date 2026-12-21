import { useEffect } from "react";
import { Outlet } from "react-router-dom";
import { useOrderlyConfig } from "@/utils/config";
import { Scaffold } from "@orderly.network/ui-scaffold";
import { useNav } from "@/hooks/useNav";

export default function FeedLayout() {
  const config = useOrderlyConfig();
  const { onRouteChange } = useNav();
  // Scopes the Orderly announcement card rule in index.css (proof surface, like Lab/Proof).
  useEffect(() => {
    document.documentElement.classList.add("nx-feed-route");
    return () => document.documentElement.classList.remove("nx-feed-route");
  }, []);
  return (
    <div style={{ width: "100%", overflowX: "clip" }}>
      <Scaffold
      mainNavProps={{
        ...config.scaffold.mainNavProps,
        initialMenu: "/feed",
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

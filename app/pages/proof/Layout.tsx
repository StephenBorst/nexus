import { useEffect } from "react";
import { Outlet } from "react-router-dom";
import { useOrderlyConfig } from "@/utils/config";
import { Scaffold } from "@orderly.network/ui-scaffold";
import { useNav } from "@/hooks/useNav";

export default function ProofLayout() {
  const config = useOrderlyConfig();
  const { onRouteChange } = useNav();
  // Standalone /proof only (the Lab embeds ProofPage and sets nx-lab-route itself): scopes the Orderly announcement card rule in index.css.
  useEffect(() => {
    document.documentElement.classList.add("nx-proof-route");
    return () => document.documentElement.classList.remove("nx-proof-route");
  }, []);
  return (
    <Scaffold
      mainNavProps={{
        ...config.scaffold.mainNavProps,
        initialMenu: "/proof",
      }}
      footerProps={config.scaffold.footerProps}
      routerAdapter={{ onRouteChange }}
      bottomNavProps={config.scaffold.bottomNavProps}
    >
      <Outlet />
    </Scaffold>
  );
}

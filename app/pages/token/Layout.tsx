import { Outlet } from "react-router-dom";
import { useOrderlyConfig } from "@/utils/config";
import { Scaffold } from "@orderly.network/ui-scaffold";
import { useNav } from "@/hooks/useNav";
import { useDockedNotice } from "@/hooks/useDockedNotice";
import { useRouteClass } from "@/hooks/useRouteClass";
import LabPulseChip from "@/components/LabPulseChip";
import { TradeDeskFirst, TradeDeskSwitch } from "@/components/TradeDeskSwitch";

// Nexus chrome (top nav + brand lockup + footer) around the token terminal. The terminal
// itself renders full-bleed inside the Scaffold content area. initialMenu = "/token" so the
// Spot nav item reads as active here (was "/swap", copied from the retired swap page).
export default function TokenLayout() {
  useDockedNotice();
  useRouteClass("nx-spot-route");
  const config = useOrderlyConfig();
  const { onRouteChange } = useNav();
  return (
    <Scaffold
      mainNavProps={{
        ...config.scaffold.mainNavProps,
        initialMenu: "/token",
      }}
      footerProps={config.scaffold.footerProps}
      routerAdapter={{ onRouteChange }}
      bottomNavProps={config.scaffold.bottomNavProps}
    >
      {/* Under 1024px: one row like Simple /perp's header (title left, Perps | Spot right) and no LAB strip; "Perps first" then
          sits under the swap card (Index.tsx). The desktop keeps its own row and strip (.nx-spot-* in index.css). */}
      <div className="nx-desk-row nx-spot-top"><h2 className="nx-spot-title">Trade any token</h2><TradeDeskFirst /><TradeDeskSwitch desk="spot" /></div>
      <div className="nx-spot-lab"><LabPulseChip /></div>
      <Outlet />
    </Scaffold>
  );
}

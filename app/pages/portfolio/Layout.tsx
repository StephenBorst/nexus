import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { PortfolioLayoutWidget } from "@orderly.network/portfolio";
import { useOrderlyConfig } from "@/utils/config";
import { useNav } from "@/hooks/useNav";
import { useDockedNotice } from "@/hooks/useDockedNotice";
import "@/styles/portfolio.css";

export default function PortfolioLayout() {
  useDockedNotice();
  // Scopes portfolio.css, pop-ups included (they mount outside this layout).
  useEffect(() => {
    document.documentElement.classList.add("nx-ptf");
    return () => document.documentElement.classList.remove("nx-ptf");
  }, []);
  const location = useLocation();
  const pathname = location.pathname;

  const { onRouteChange } = useNav();
  const config = useOrderlyConfig();

  return (
    <div style={{ width: "100%", overflowX: "clip" }}>
      <PortfolioLayoutWidget
      classNames={{ leftSidebar: "nexus-portfolio-side" }}
      footerProps={config.scaffold.footerProps}
      mainNavProps={{
        ...config.scaffold.mainNavProps,
        initialMenu: "/portfolio",
      }}
      routerAdapter={{
        onRouteChange,
      }}
      leftSideProps={{
        current: pathname,
      }}
      bottomNavProps={config.scaffold.bottomNavProps}
    >
      <div className="nx-portfolio-shell"><Outlet /></div>
    </PortfolioLayoutWidget>
    </div>
  );
}


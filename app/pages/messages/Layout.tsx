import { Outlet } from "react-router-dom";
import { useOrderlyConfig } from "@/utils/config";
import { Scaffold } from "@orderly.network/ui-scaffold";
import { useNav } from "@/hooks/useNav";
import { useDockedNotice } from "@/hooks/useDockedNotice";
import { useRouteClass } from "@/hooks/useRouteClass";

/**
 * Messages keeps the site shell (top nav) like every other surface, so a
 * visitor landing here directly can get back to the rest of Nexus. The page
 * still ships its own conversation header and compose bar inside the shell.
 */
export default function MessagesLayout() {
  useDockedNotice();
  useRouteClass("nx-messages-route");
  const config = useOrderlyConfig();
  const { onRouteChange } = useNav();
  return (
    <Scaffold
      mainNavProps={{ ...config.scaffold.mainNavProps, initialMenu: "/messages" }}
      footerProps={config.scaffold.footerProps}
      routerAdapter={{ onRouteChange }}
      bottomNavProps={config.scaffold.bottomNavProps}
    >
      <Outlet />
    </Scaffold>
  );
}

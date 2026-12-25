import { useMemo } from "react";
import { CHART_COLOR_CONFIG, CHART_OVERRIDES, CHART_STUDIES_OVERRIDES, PHONE_CHART_OFF } from "@/lib/chartTheme.mjs";
import { useTranslation } from "@orderly.network/i18n";
import { TradingPageProps } from "@orderly.network/trading";
import {
  BottomNavProps,
  FooterProps,
  MainNavWidgetProps,
  MainNavItem as SdkNavItem,
} from "@orderly.network/ui-scaffold";
import { AppLogos } from "@orderly.network/react-app";
import { SiteLinks } from "@/components/SiteLinks";
import { withBasePath } from "./base-path";
import {
  PortfolioActiveIcon,
  PortfolioInactiveIcon,
  TradingActiveIcon,
  TradingInactiveIcon,
  LeaderboardActiveIcon,
  LeaderboardInactiveIcon,
  MarketsActiveIcon,
  MarketsInactiveIcon,
  useScreen,
  Flex,
  cn,
} from "@orderly.network/ui";
import {
  getRuntimeConfig,
  getRuntimeConfigBoolean,
  getRuntimeConfigNumber,
} from "./runtime-config";
import { Link } from "react-router-dom";
import ProfileAvatar from "@/components/ProfileAvatar";
import MessagesNavButton from "@/components/MessagesNavButton";
import SignalsNavButton from "@/components/SignalsNavButton";
import PriceFeedDot from "@/components/PriceFeedDot";
import { buildCampaignsUrl } from "@/components/CampaignsNavTitle";
import { useAccount } from "@orderly.network/hooks";
import type { ReactNode } from "react";

// Nav pieces that only mean something with a wallet (the balance summary, DMs). Signed out
// they rendered as placeholders ("Total value - USDC", an envelope with nothing behind it).
// A component, not a check in customRender: the render callback isn't a hook context.
function WithWallet({ children }: { children: ReactNode }) {
  const { state } = useAccount();
  return (state as { address?: string })?.address ? <>{children}</> : null;
}

interface MainNavItem {
  name: string;
  href: string;
  target?: string;
}

interface ColorConfigInterface {
  upColor?: string;
  downColor?: string;
  pnlUpColor?: string;
  pnlDownColor?: string;
  chartBG?: string;
}

export type OrderlyConfig = {
  orderlyAppProvider: {
    appIcons: AppLogos;
  };
  scaffold: {
    mainNavProps: MainNavWidgetProps;
    footerProps: FooterProps;
    bottomNavProps: BottomNavProps;
  };
  /** The phone Menu tab opens the left drawer with these (phones and tablets). */
  phoneDrawer: { menus: SdkNavItem[]; externalLinks: ReturnType<typeof getCustomMenuItems> };
  tradingPage: {
    tradingViewConfig: TradingPageProps["tradingViewConfig"];
    sharePnLConfig: TradingPageProps["sharePnLConfig"];
  };
};

const ALL_MENU_ITEMS = [
  { name: "Trading", href: "/", translationKey: "common.trading" },
  { name: "Portfolio", href: "/portfolio", translationKey: "common.portfolio" },
  { name: "Markets", href: "/markets", translationKey: "common.markets" },
  { name: "Swap", href: "/swap", translationKey: "extend.swap" },
  {
    name: "Rewards",
    href: "/rewards",
    translationKey: "tradingRewards.rewards",
  },
  {
    name: "Leaderboard",
    href: "/leaderboard",
    translationKey: "tradingLeaderboard.leaderboard",
  },
  { name: "Vaults", href: "/vaults", translationKey: "common.vaults" },
  { name: "Points", href: "/points", translationKey: "tradingPoints.points" },
];

const DEFAULT_ENABLED_MENUS = [
  { name: "Trading", href: "/", translationKey: "common.trading" },
  { name: "Portfolio", href: "/portfolio", translationKey: "common.portfolio" },
  { name: "Markets", href: "/markets", translationKey: "common.markets" },
  { name: "Swap", href: "/swap", translationKey: "extend.swap" },
  {
    name: "Leaderboard",
    href: "/leaderboard",
    translationKey: "tradingLeaderboard.leaderboard",
  },
];

const getCustomMenuItems = (): MainNavItem[] => {
  const customMenusEnv = getRuntimeConfig("VITE_CUSTOM_MENUS");

  if (
    !customMenusEnv ||
    typeof customMenusEnv !== "string" ||
    customMenusEnv.trim() === ""
  ) {
    return [];
  }

  try {
    // Parse delimiter-separated menu items
    // Expected format: "Documentation,https://docs.example.com;Blog,https://blog.example.com;Support,https://support.example.com"
    const menuPairs = customMenusEnv
      .split(";")
      .map((pair) => pair.trim())
      .filter((pair) => pair.length > 0);

    const validCustomMenus: MainNavItem[] = [];

    for (const pair of menuPairs) {
      const [name, href] = pair.split(",").map((item) => item.trim());

      if (!name || !href) {
        console.warn(
          "Invalid custom menu item format. Expected 'name,url':",
          pair
        );
        continue;
      }

      validCustomMenus.push({
        name,
        href,
        target: "_blank",
      });
    }

    return validCustomMenus;
  } catch (e) {
    console.warn("Error parsing VITE_CUSTOM_MENUS:", e);
    return [];
  }
};

const getEnabledMenus = () => {
  const enabledMenusEnv = getRuntimeConfig("VITE_ENABLED_MENUS");

  if (
    !enabledMenusEnv ||
    typeof enabledMenusEnv !== "string" ||
    enabledMenusEnv.trim() === ""
  ) {
    return DEFAULT_ENABLED_MENUS;
  }

  try {
    const enabledMenuNames = enabledMenusEnv
      .split(",")
      .map((name) => name.trim());

    const enabledMenus = [];
    for (const menuName of enabledMenuNames) {
      const menuItem = ALL_MENU_ITEMS.find((item) => item.name === menuName);
      if (menuItem) {
        enabledMenus.push(menuItem);
      }
    }

    return enabledMenus.length > 0 ? enabledMenus : DEFAULT_ENABLED_MENUS;
  } catch (e) {
    console.warn("Error parsing VITE_ENABLED_MENUS:", e);
    return DEFAULT_ENABLED_MENUS;
  }
};

const getPnLBackgroundImages = (): string[] => {
  const useCustomPnL = getRuntimeConfigBoolean("VITE_USE_CUSTOM_PNL_POSTERS");

  if (useCustomPnL) {
    const customPnLCount = getRuntimeConfigNumber(
      "VITE_CUSTOM_PNL_POSTER_COUNT"
    );

    if (isNaN(customPnLCount) || customPnLCount < 1) {
      return [
        // Only the branded poster (tools/brand/previews.html?card=poster). The other three were
        // Orderly's stock template art, so no config path may fall back to them.
        withBasePath("/pnl/poster_bg_1.png"),
      ];
    }

    const customPosters: string[] = [];
    for (let i = 1; i <= customPnLCount; i++) {
      customPosters.push(withBasePath(`/pnl/poster_bg_${i}.webp`));
    }

    return customPosters;
  }

  return [withBasePath("/pnl/poster_bg_1.png")];
};

const getBottomNavIcon = (menuName: string) => {
  switch (menuName) {
    case "Trading":
      return {
        activeIcon: <TradingActiveIcon />,
        inactiveIcon: <TradingInactiveIcon />,
      };
    case "Portfolio":
      return {
        activeIcon: <PortfolioActiveIcon />,
        inactiveIcon: <PortfolioInactiveIcon />,
      };
    case "Leaderboard":
      return {
        activeIcon: <LeaderboardActiveIcon />,
        inactiveIcon: <LeaderboardInactiveIcon />,
      };
    case "Markets":
      return {
        activeIcon: <MarketsActiveIcon />,
        inactiveIcon: <MarketsInactiveIcon />,
      };
    default:
      throw new Error(`Unsupported menu name: ${menuName}`);
  }
};

const getColorConfig = (): ColorConfigInterface | undefined => {
  const customColorConfigEnv = getRuntimeConfig(
    "VITE_TRADING_VIEW_COLOR_CONFIG"
  );

  if (
    !customColorConfigEnv ||
    typeof customColorConfigEnv !== "string" ||
    customColorConfigEnv.trim() === ""
  ) {
    return undefined;
  }

  try {
    const customColorConfig = JSON.parse(customColorConfigEnv);
    return customColorConfig;
  } catch (e) {
    console.warn("Error parsing VITE_TRADING_VIEW_COLOR_CONFIG:", e);
    return undefined;
  }
};

export const useOrderlyConfig = () => {
  const { t } = useTranslation();
  const { isMobile } = useScreen();

  return useMemo<OrderlyConfig>(() => {
    const enabledMenus = getEnabledMenus();
    const customMenus = getCustomMenuItems();

    const translatedEnabledMenus = enabledMenus.map((menu) => ({
      name: t(menu.translationKey),
      href: menu.href,
    }));

    const campaignsMenu = getRuntimeConfigBoolean("VITE_ENABLE_CAMPAIGNS")
  ? [{ name: "Campaigns", href: buildCampaignsUrl(), target: "_blank" as const }]
  : [];

  const labMenu      = [{ name: "Lab",      href: "/lab"      }];
  const feedMenu     = [{ name: "Feed",     href: "/feed"     }];
  const arenaMenu    = [{ name: "Arena",    href: "/arena"    }];
  const proofMenu    = [{ name: "Proof",    href: "/proof"    }];
  const analyzeMenu  = [{ name: "Wallet X-Ray",  href: "/analyze"  }];
  const tokenMenu    = [{ name: "Spot",     href: "/token"    }];
  // INTEL lives as a tab inside LAB — not in the top nav

const byHref = (href: string): SdkNavItem | undefined => translatedEnabledMenus.find(m => m.href === href);

// ── One door ── Trade merges Perps and Spot (matching the phone dock). Desktop bar:
// Markets · Trade · Lab · X-Ray · Feed · Proof · Portfolio · More. On desktop, Trade lights up on
// both /perp (/) and /token, and opens whichever desk this device picked first (useNav).
// The utilities collapse under "More". Swap is retired from the nav (/swap → /token in the router).
// Mobile keeps Spot and Wallet X-Ray in flatMenus / mobileMenus so the drawer groups (navGroups.mjs)
// and Scaffold's mobile header lookup stay intact.
const marketsItem   = byHref("/markets");
const tradeItem     = byHref("/");          // "Trading" → "Trade"
const portfolioItem = byHref("/portfolio");

// "More" overflow. The SDK renders a nav item's `children` as a desktop dropdown (it gates on
// `children?.length`); the mobile drawer (CustomLeftNav) does NOT recurse into children, so it
// gets a FLATTENED list instead (flatMenus below) — that's the "mobile flattens More" rule.
const moreChildren: SdkNavItem[] = [
  byHref("/vaults"),
  ...arenaMenu,
  ...analyzeMenu,            // Wallet X-Ray — kept in mobile Menu drawer
  byHref("/leaderboard"),
  byHref("/points"),
  byHref("/rewards"),
  ...campaignsMenu,
].filter(Boolean) as SdkNavItem[];
const moreDesktopChildren: SdkNavItem[] = moreChildren.filter((c) => c.href !== "/analyze");

// Primary bar, in order. Portfolio stays visible (moved to the tail, after Proof).
const primaryDesktopMenus: SdkNavItem[] = [
  marketsItem,
  tradeItem ? { ...tradeItem, name: "Trade", activeHrefs: ["/", "/perp", "/token"] } : undefined,
  ...labMenu,
  { name: "X-Ray", href: "/analyze" },
  ...feedMenu,
  ...proofMenu,
  portfolioItem,
  ...customMenus,
].filter(Boolean) as SdkNavItem[];

const primaryMobileMenus: SdkNavItem[] = [
  marketsItem,
  tradeItem ? { ...tradeItem, name: "Trade" } : undefined,
  ...tokenMenu,             // Spot (/token) — kept for mobile drawer grouping & initialMenu lookup
  ...labMenu,
  ...feedMenu,
  ...proofMenu,
  portfolioItem,
  ...customMenus,
].filter(Boolean) as SdkNavItem[];

// Desktop = primary + the More dropdown. Parent href = a benign fallback (first child) for a
// click on the label; `activeHrefs` keeps "More" lit while you're on any of its children.
const moreMenu: SdkNavItem[] = moreDesktopChildren.length
  ? [{ name: "More", href: moreDesktopChildren[0].href, activeHrefs: moreDesktopChildren.map((c) => c.href), children: moreDesktopChildren }]
  : [];
const allMenuItems: SdkNavItem[] = [...primaryDesktopMenus, ...moreMenu];
// Mobile drawer = fully flat: primary + More's children inline, no "More" wrapper.
const flatMenus: SdkNavItem[] = [...primaryMobileMenus, ...moreChildren];
// Lookup-only additions for the mobile header: /intel and /ops/revenue are not nav items
// (Intel is a Lab tab, Ops is internal), but their Layouts set initialMenu to those hrefs,
// so without a top-level match Scaffold gives them the back-chevron sub-page header.
// The drawer still gets flatMenus, so neither appears in navigation.
const mobileMenus: SdkNavItem[] = [...flatMenus, { name: "Intel", href: "/intel" }, { name: "Ops", href: "/ops/revenue" }];

    const supportedBottomNavMenus = [
      "Trading",
      "Portfolio",
      "Markets",
    ];
    const bottomNavMenus = enabledMenus
      .filter((menu) => supportedBottomNavMenus.includes(menu.name))
      .map((menu) => {
        const icons = getBottomNavIcon(menu.name);
        return {
          name: t(menu.translationKey),
          href: menu.href,
          ...icons,
        };
      })
      .filter((menu) => menu.activeIcon && menu.inactiveIcon);

    const mainNavProps: MainNavWidgetProps = {
      initialMenu: "/",
      // Mobile: hand Scaffold the FLAT list. Its mobile header looks up
      // initialMenu by top-level href only, so pages nested under "More"
      // (/arena, /analyze) matched nothing and got a sub-page back-chevron
      // header with no wallet button. Desktop keeps the More dropdown.
      mainMenus: isMobile ? mobileMenus : allMenuItems,
    };

    // No "$ORDER" campaigns pill in the nav: it promoted Orderly's token beside ours and
    // pointed at /rewards, which the menu already carries. VITE_ENABLE_CAMPAIGNS still
    // drives the Campaigns menu item above.

    mainNavProps.customRender = (components) => {
      return (
        <Flex justify="between" className="oui-w-full" style={{ overflowX: "clip" }}>
          <Flex
            itemAlign={"center"}
            className={cn("oui-gap-3", "oui-overflow-hidden")}
            style={{ flexShrink: 0 }}
          >
            <Link to="/">
              {isMobile ? (
                // Mobile: the real Nexus brand mark (icon-only to save nav width),
                // NOT the old generic secondary logo — keeps the mark congruent with
                // the desktop lockup (same icon-512 asset).
                <img
                  src={withBasePath("/logo-mark.png")}
                  alt="Nexus Trading Labs"
                  style={{ height: "30px", width: "auto", flexShrink: 0, objectFit: "contain" }}
                />
              ) : (
                components.title
              )}
            </Link>
            {components.mainNav}
          </Flex>

          {/* Mobile declutter: the nav can't fit 10 items on a phone. Collapse the
              desktop-oriented ones (balance summary, device-linking QR flows, the
              sub-account switcher) and keep the essentials — signals, messages,
              network, wallet. Language lives in the drawer on phones and tablets (CustomLeftNav). */}
          <Flex itemAlign={"center"} className={isMobile ? "oui-gap-1" : "oui-gap-2"} style={{ flexShrink: 0, overflowX: "clip" }}>
            {!isMobile && <WithWallet>{components.accountSummary}</WithWallet>}
            <PriceFeedDot />
            <SignalsNavButton />
            <WithWallet><MessagesNavButton /></WithWallet>
            {!isMobile && components.linkDevice}
            {!isMobile && components.scanQRCode}
            {!isMobile && components.languageSwitcher}
            {!isMobile && components.subAccount}
            <span className="nx-nav-chain">{components.chainMenu}</span>
            <span className="nx-nav-wallet">{components.walletConnect}</span>
            {/* PFP editor stays on desktop (borst 2026-12-07): at ~390px the six-item right group
                overflows into the logo; the wallet pill already carries the identity on phone. */}
            {!isMobile && <ProfileAvatar />}
          </Flex>
        </Flex>
      );
    };

    return {
      scaffold: {
        mainNavProps,
        bottomNavProps: {
          mainMenus: bottomNavMenus,
        },
        footerProps: {
          telegramUrl: getRuntimeConfig("VITE_TELEGRAM_URL") || undefined,
          discordUrl: getRuntimeConfig("VITE_DISCORD_URL") || undefined,
          twitterUrl: getRuntimeConfig("VITE_TWITTER_URL") || undefined,
          trailing: (<>
            <SiteLinks place="footer" />
            <span className="nx-tv-credit oui-text-2xs oui-text-base-contrast-54">
              Charts powered by{" "}
              <a
                href="https://tradingview.com"
                target="_blank"
                rel="noopener noreferrer"
              >
                TradingView
              </a>
            </span>
          </>),
        },
      },
      orderlyAppProvider: {
        appIcons: {
          // The Nexus brand lockup — permanent + prominent top-left (it read as generic/
          // borrowed before, and was gated behind an env flag). Mark + serif wordmark,
          // matching the editorial design system so it feels owned, not bolted on.
          main: {
            component: (
              // Congruent lockup (Definitive's △ DEFINITIVE): the mark and the wordmark read as
              // ONE unit — mark height ≈ the wordmark's optical size, not towering over it. Was
              // 30px mark / 19px word (1.58×, the mark dwarfed the name); now 22 / 20 so they sit
              // as a matched pair. Tune the ratio here if the mark's own padding reads heavy.
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <img
                  src={withBasePath("/logo-mark.png")}
                  alt="Nexus Trading Labs"
                  style={{ height: "22px", width: "auto", flexShrink: 0 }}
                />
                <span style={{ fontFamily: "var(--nx-font-ui, sans-serif)", fontSize: 20, fontWeight: 700, color: "#f4f4f5", letterSpacing: "0.01em", lineHeight: 1, whiteSpace: "nowrap" }}>Nexus</span>
              </span>
            ),
          },
          secondary: {
            img: getRuntimeConfigBoolean("VITE_HAS_SECONDARY_LOGO")
              ? withBasePath("/logo-secondary.webp")
              : withBasePath("/orderly-logo-secondary.svg"),
          },
        },
      },
      phoneDrawer: { menus: flatMenus, externalLinks: customMenus },
      tradingPage: {
        tradingViewConfig: {
          scriptSRC: withBasePath(
            "/tradingview/charting_library/charting_library.js"
          ),
          library_path: withBasePath("/tradingview/charting_library/"),
          customCssUrl: withBasePath("/tradingview/chart.css"),
          // Neutral structure, green / red for price action only (app/lib/chartTheme.mjs). Ours merge LAST, so the
          // SDK's slate / purple defaults (pane, grid, separator, teal volume) never show.
          colorConfig: { ...getColorConfig(), ...CHART_COLOR_CONFIG },
          overrides: { ...CHART_OVERRIDES },
          ...(isMobile ? { disabled_features: [...PHONE_CHART_OFF] } : {}),
          // The SDK types this as EVERY study key; TradingView reads a partial map (only the keys given change).
          studiesOverrides: { ...CHART_STUDIES_OVERRIDES } as unknown as NonNullable<TradingPageProps["tradingViewConfig"]>["studiesOverrides"],
        },
        sharePnLConfig: {
          backgroundImages: getPnLBackgroundImages(),
          color: "rgba(255, 255, 255, 0.98)",
          profitColor: "rgba(62, 207, 142, 1)",
          lossColor: "rgba(247, 82, 95, 1)",
          brandColor: "rgba(255, 255, 255, 0.98)",
          // ref
          refLink:
            typeof window !== "undefined" ? window.location.origin : undefined,
          refSlogan:
            getRuntimeConfig("VITE_ORDERLY_BROKER_NAME") || "Orderly Network",
        },
      },
    };
  }, [t, isMobile]);
};

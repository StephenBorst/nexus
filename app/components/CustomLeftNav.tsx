import { FC, useCallback } from "react";
import { Link } from "react-router-dom";
import {
  Sheet,
  SheetContent,
  modal,
  useModal,
  VectorIcon,
} from "@orderly.network/ui";
import { LanguageSwitcher, LeftNavProps, LeftNavItem, useLanguageSwitcherScript } from "@orderly.network/ui-scaffold";
import { useTranslation } from "@orderly.network/i18n";
import { ExternalLink } from "lucide-react";
import { withBasePath } from "@/utils/base-path";
import { groupDrawer } from "@/lib/navGroups.mjs";

type LeftNavUIProps = LeftNavProps &
  {
    className?: string;
    logo?: {
      src: string;
      alt: string;
    };
    externalLinks?: Array<{
      name: string;
      href: string;
      target?: string;
    }>;
  };

const LeftNavUI: FC<LeftNavUIProps> = (props) => {
  const showModal = useCallback(() => {
    modal.show(LeftNavSheet, {
      ...props,
    });
  }, [props]);

  return (
    <button
      onClick={showModal}
      className={props?.className}
      aria-label="Open navigation menu"
      style={{
        zoom: "1.2",
      }}
    >
      <VectorIcon />
    </button>
  );
};

const LeftNavSheet = modal.create<LeftNavUIProps>((props) => {
  const { visible, hide, onOpenChange } = useModal();

  return (
    <Sheet open={visible} onOpenChange={onOpenChange}>
      <SheetContent
        side="left"
        className="oui-w-[276px] oui-bg-base-8"
        style={{ maxWidth: "calc(100vw - 32px)", overflowX: "clip" }}
        closeable
        closeableSize={24}
        closeOpacity={0.54}
      >
        <div className="oui-relative oui-flex oui-h-full oui-flex-col oui-gap-3">
          {/* The Nexus lockup — transparent mark (blends seamlessly, no box/border) +
              UI wordmark, congruent with the desktop/mobile header. */}
          <div className="oui-mt-[6px] oui-flex oui-h-[44px] oui-items-center" style={{ gap: 9 }}>
            <img src={withBasePath("/logo-mark.png")} alt="Nexus Trading Labs" className="oui-h-[30px]" style={{ width: "auto", flexShrink: 0 }} />
            <span style={{ fontFamily: "var(--nx-font-ui, sans-serif)", fontSize: 19, fontWeight: 700, color: "#f4f4f5", letterSpacing: "0.01em", lineHeight: 1 }}>Nexus</span>
          </div>
          
          <div className="oui-flex oui-h-[calc(100vh-120px)] oui-flex-col oui-items-start oui-overflow-y-auto">
            {/* Four groups, Trade / Lab / Social / Rewards (navGroups.mjs). Phone drawer only. */}
            {Array.isArray(props?.menus) && props.menus.length > 0 && (
              <>
                {(groupDrawer(props.menus) as { label: string; items: LeftNavItem[] }[]).map((group, gi) => (
                  <div key={`group-${group.label}`} className="oui-w-full" role="group" aria-label={group.label}>
                    <div
                      className="oui-px-3"
                      style={{ paddingTop: gi === 0 ? 4 : 14, paddingBottom: 2, fontFamily: "var(--nx-font-mono)", fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: "#71717a", borderTop: gi === 0 ? "none" : "1px solid #232327", marginTop: gi === 0 ? 0 : 6 }}
                    >
                      {group.label}
                    </div>
                    {group.items.map((item) => (
                      <NavItem
                        item={item}
                        key={`item-${item.name}`}
                        onLinkClick={hide}
                      />
                    ))}
                  </div>
                ))}
              </>
            )}
            
            {Array.isArray(props?.externalLinks) && props.externalLinks.length > 0 && (
              <>
                <div className="oui-w-full oui-border-t oui-border-line-12 oui-my-2 oui-bg-base-3"></div>
                {props.externalLinks?.map((item) => (
                  <ExternalNavItem
                    item={item}
                    key={`external-${item.name}`}
                  />
                ))}
              </>
            )}
            <LanguageRow />
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
});

// The language picker's home on phones and tablets (it left the header 2026-12-22). The row opens the SDK's own picker; the SDK's
// globe trigger is hidden because the row is the trigger. The picker portals to the body, so hiding the trigger never hides it.
function LanguageRow() {
  const { t } = useTranslation();
  const picker = useLanguageSwitcherScript({});
  if (picker.languages.length <= 1) return null;
  const current = picker.languages.find((l) => l.localCode === picker.selectedLang)?.displayName;
  return (
    <div className="oui-w-full" style={{ borderTop: "1px solid #232327", marginTop: 10, paddingTop: 6, paddingBottom: "calc(8px + var(--nx-safe-bottom, 0px))" }}>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => picker.onOpenChange(true)}
        className="oui-flex oui-w-full oui-items-center oui-justify-between oui-px-3 hover:oui-bg-base-7"
        style={{ minHeight: 44, gap: 12, background: "none", border: 0, cursor: "pointer", textAlign: "start" }}
      >
        <span className="oui-text-base oui-font-semibold oui-text-base-contrast-80">{t("languageSwitcher.language")}</span>
        {current && <span className="oui-text-sm" style={{ color: "#a1a1aa" }}>{current}</span>}
      </button>
      <span style={{ display: "none" }}><LanguageSwitcher {...picker} /></span>
    </div>
  );
}

type NavItemProps = {
  item: LeftNavItem;
  onLinkClick?: () => void;
};

const NavItem: FC<NavItemProps> = ({ item, onLinkClick }) => {
  const { href, name, icon, trailing } = item;
  return (
    <Link
      to={href}
      onClick={onLinkClick}
      className="oui-flex oui-items-center oui-px-3 oui-w-full hover:oui-bg-base-7 oui-no-underline"
      style={{ minHeight: 36, paddingTop: 8, paddingBottom: 8, display: "flex", flexShrink: 0 }}
    >
      <div style={{ flexShrink: 0 }}>{icon}</div>
      <div className="oui-text-base oui-font-semibold oui-text-base-contrast-80" style={{ overflowWrap: "anywhere" }}>
        {name}
      </div>
      {trailing && <div style={{ flexShrink: 0 }}>{trailing}</div>}
    </Link>
  );
};

type ExternalNavItemProps = {
  item: {
    name: string;
    href: string;
    target?: string;
  };
};

const ExternalNavItem: FC<ExternalNavItemProps> = ({ item }) => {
  return (
    <a
      href={item.href}
      target={item.target || "_blank"}
      rel="noopener noreferrer"
      className="oui-flex oui-items-center oui-justify-between oui-px-3 oui-py-4 oui-w-full hover:oui-bg-base-7 oui-no-underline"
      style={{ minHeight: 36, paddingTop: 8, paddingBottom: 8, display: "flex", flexShrink: 0 }}
    >
      <div className="oui-text-base oui-font-semibold oui-text-base-contrast-80" style={{ overflowWrap: "anywhere" }}>
        {item.name}
      </div>
      <ExternalLink className="oui-w-4 oui-h-4 oui-text-base-contrast-54 oui-flex-shrink-0" />
    </a>
  );
};

/** The Menu tab's way in: the same drawer, the same groups, without the header button. */
export function openNavDrawer(props: LeftNavUIProps) {
  modal.show(LeftNavSheet, { ...props });
}

export default LeftNavUI;

import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { VeitLocaleSwitch } from "@veit/react-i18n";
import { useVeitMenuNav } from "@veit/react-navigation";
import { VeitThemeSwitch } from "@veit/react-theme";
import { AppShell, VeitHeaderBar, VeitHeaderBrand } from "@veit/react-controls";
import { useAccount } from "../api";
import { IMPRINT_URL } from "../legal";
import { useI18n, type MessageKey } from "../i18n";

/** Inline text links, as in Hochwasserdienst. */
export const linkClass = "text-primary no-underline hover:underline";

const USER_NAV: Array<{ to: string; label: MessageKey }> = [
  { to: "/chatbots", label: "navDevices" },
  { to: "/api-schluessel", label: "navKeys" },
  { to: "/werkzeuge", label: "navMcp" },
  { to: "/ki-anbieter", label: "navProviders" },
];
/** Admins only (role `admin` in the central account); the tabs are in the admin area. */
const ADMIN_NAV: Array<{ to: string; label: MessageKey }> = [{ to: "/admin", label: "navAdmin" }];

/** Header with the menu, theme, language and the account menu; the same on every signed-in page. */
export function Layout({ children }: { children: ReactNode }) {
  const { t, locale, baseLocale } = useI18n();
  const { user, logout } = useAccount();
  const nav = useVeitMenuNav(
    [...(user ? USER_NAV : []), ...(user?.is_admin ? ADMIN_NAV : [])].map((item) => ({
      to: item.to,
      label: t(item.label),
    })),
  );
  const name = user ? user.display_name || [user.first_name, user.last_name].filter(Boolean).join(" ") || user.email : "";

  return (
    <AppShell variant="viewport">
      <VeitHeaderBar
        className="shrink-0"
        locale={locale}
        brand={
          <Link to={user ? "/chatbots" : "/konto"} className="text-inherit no-underline">
            {/* From branding/logo.svg (veit-app-icons). */}
            <VeitHeaderBrand logoSrc="/app-icon.svg" name={t("appName")} />
          </Link>
        }
        menu={nav.items}
        onNavigate={nav.onNavigate}
        menuAriaLabel={t("mainNavigation")}
        actions={
          <>
            <VeitThemeSwitch locale={baseLocale} />
            <VeitLocaleSwitch />
          </>
        }
        account={
          user
            ? {
                label: name,
                description: user.email,
                leading: user.picture_url ? <img className="size-full object-cover" alt="" src={user.picture_url} /> : undefined,
                href: "/konto",
                items: [
                  {
                    id: "legal",
                    label: t("legalGroup"),
                    items: [
                      { id: "imprint", label: t("legalImprint"), onSelect: () => window.location.assign(IMPRINT_URL) },
                      { id: "privacy", label: t("legalPrivacy"), href: "/datenschutz" },
                    ],
                  },
                ],
                onLogout: () => void logout(),
              }
            : undefined
        }
      />
      <main id="main" className="min-h-0 flex-1 overflow-auto">
        {children}
      </main>
    </AppShell>
  );
}

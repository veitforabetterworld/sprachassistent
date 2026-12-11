import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { LogOut } from "lucide-react";
import { VeitLocaleSwitch } from "@veit/react-i18n";
import { useVeitMenuNav } from "@veit/react-navigation";
import { VeitThemeSwitch } from "@veit/react-theme";
import { AppShell, VeitHeaderAction, VeitHeaderBar, VeitHeaderBrand } from "@veit/react-controls";
import { useAccount } from "../api";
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

/** Header with the admin tabs, theme, language and the account; the same on every signed-in page. */
export function Layout({ children }: { children: ReactNode }) {
  const { t, locale } = useI18n();
  const { user, logout } = useAccount();
  const nav = useVeitMenuNav(
    [...(user ? USER_NAV : []), ...(user?.is_admin ? ADMIN_NAV : []), { to: "/konto", label: "navAccount" as MessageKey }].map((item) => ({
      to: item.to,
      label: t(item.label),
    })),
  );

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
            <VeitThemeSwitch locale={locale} />
            <VeitLocaleSwitch />
            <VeitHeaderAction icon={<LogOut className="size-4" />} label={t("logout")} variant="secondary" onClick={() => void logout()} />
          </>
        }
      />
      <main className="min-h-0 flex-1 overflow-auto">{children}</main>
    </AppShell>
  );
}

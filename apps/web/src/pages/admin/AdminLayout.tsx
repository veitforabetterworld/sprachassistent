import type { ReactNode } from "react";
import { Outlet } from "react-router-dom";
import { ProtectedRoute } from "@veit/react-auth";
import { VeitAdminLayout } from "@veit/react-admin";
import { AppShell, VeitSpinner } from "@veit/react-controls";
import { LOGIN_URL } from "../../api";
import { useI18n } from "../../i18n";
import { Layout } from "../Layout";

/** Signed-in pages; without a session straight to the central account (LOGIN_URL?next=…), back here afterwards. */
export function SignedIn({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <ProtectedRoute
      loginPath={LOGIN_URL}
      external
      loadingFallback={
        <AppShell variant="center">
          <VeitSpinner size="lg" label={t("loading")} />
        </AppShell>
      }
    >
      <Layout>{children}</Layout>
    </ProtectedRoute>
  );
}

/** The pages of every signed-in user (chatbots, keys, tools, providers). */
export function SignedInLayout() {
  return (
    <SignedIn>
      <Outlet />
    </SignedIn>
  );
}

/** The admin area: role check and tabs from the framework (@veit/react-admin). */
export function AdminLayout() {
  const { t, locale } = useI18n();
  return (
    <SignedIn>
      <VeitAdminLayout
        loginUrl={LOGIN_URL}
        locale={locale}
        items={[
          { path: "/admin/benutzer", label: t("navUsers") },
          { path: "/admin/einstellungen", label: t("navSettings") },
        ]}
      />
    </SignedIn>
  );
}

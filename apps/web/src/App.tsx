import { useMemo, type ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { VeitToastProvider } from "@veit/react-controls";
import { createVeitDialogUnsavedConfirm, VeitDialogUnsavedConfirmProvider } from "@veit/react-dialog";
import { veitAuthT, veitSsoRoutes } from "@veit/react-auth";
import { ACCOUNT_URL, AuthProvider, LOGIN_URL } from "./api";
import { I18nProvider, useI18n } from "./i18n";
import { AccountPage } from "./pages/AccountPage";
import { Layout } from "./pages/Layout";
import { PrivacyPage } from "./pages/PrivacyPage";
import { AdminLayout, SignedInLayout } from "./pages/admin/AdminLayout";
import { AdminSettingsPage, AdminUsersPage } from "./pages/admin/AdminPages";
import { DevicesPage } from "./pages/admin/DevicesPage";
import { KeysPage } from "./pages/admin/KeysPage";
import { McpPage } from "./pages/admin/McpPage";
import { ProvidersPage } from "./pages/admin/ProvidersPage";

/** Texts of the sign-in pages in the app's language. */
function useAuthT() {
  const { baseLocale } = useI18n();
  return useMemo(() => veitAuthT(baseLocale), [baseLocale]);
}

/** Short confirmations and errors of actions that close their dialog. */
function Toasts({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return <VeitToastProvider texts={{ close: t("close") }}>{children}</VeitToastProvider>;
}

/** Asked when an edit dialog with unsaved changes is closed. */
function UnsavedConfirm({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const value = useMemo(
    () =>
      createVeitDialogUnsavedConfirm({
        title: t("unsavedTitle"),
        message: t("unsavedMessage"),
        saveLabel: t("save"),
        confirmLabel: t("unsavedDiscard"),
        cancelLabel: t("unsavedKeepEditing"),
        closeAriaLabel: t("close"),
      }),
    [t],
  );
  return <VeitDialogUnsavedConfirmProvider value={value}>{children}</VeitDialogUnsavedConfirmProvider>;
}

export function App() {
  return (
    <AuthProvider>
      <I18nProvider>
        <Toasts>
        <UnsavedConfirm>
          <Routes>
            <Route element={<SignedInLayout />}>
              <Route path="/chatbots" element={<DevicesPage />} />
              <Route path="/chatbots/:id" element={<DevicesPage />} />
              <Route path="/api-schluessel" element={<KeysPage />} />
              <Route path="/werkzeuge" element={<McpPage />} />
              <Route path="/werkzeuge/:id" element={<McpPage />} />
              <Route path="/ki-anbieter" element={<ProvidersPage />} />
            </Route>
            {/* Admin area from the framework (@veit/react-admin); /admin leads to the first tab. */}
            <Route path="/admin" element={<AdminLayout />}>
              <Route path="benutzer" element={<AdminUsersPage />} />
              <Route path="einstellungen" element={<AdminSettingsPage />} />
            </Route>
            <Route path="/admin/geraete" element={<Navigate to="/chatbots" replace />} />
            <Route path="/admin/schluessel" element={<Navigate to="/api-schluessel" replace />} />
            <Route path="/admin/mcp" element={<Navigate to="/werkzeuge" replace />} />
            <Route path="/admin/ki-anbieter" element={<Navigate to="/ki-anbieter" replace />} />
            <Route path="/konto" element={<AccountPage />} />
            {/* Public: readable without signing in. */}
            <Route
              path="/datenschutz"
              element={
                <Layout>
                  <PrivacyPage />
                </Layout>
              }
            />
            {/* Sign-in and old account links: the same in every app, from the framework (single sign-on). */}
            {veitSsoRoutes({ loginUrl: LOGIN_URL, accountUrl: ACCOUNT_URL, useT: useAuthT })}
            <Route path="*" element={<Navigate to="/chatbots" replace />} />
          </Routes>
        </UnsavedConfirm>
        </Toasts>
      </I18nProvider>
    </AuthProvider>
  );
}

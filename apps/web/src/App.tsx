import { useMemo, type ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { VeitToastProvider } from "@veit/react-controls";
import { createVeitDialogUnsavedConfirm, VeitDialogUnsavedConfirmProvider } from "@veit/react-dialog";
import { veitAuthT, veitSsoRoutes } from "@veit/react-auth";
import { ACCOUNT_URL, AuthProvider, LOGIN_URL, useAccount } from "./api";
import { I18nProvider, useI18n } from "./i18n/I18nProvider";
import { AccountPage } from "./pages/AccountPage";
import { AdminLayout } from "./pages/admin/AdminLayout";
import { DevicesPage } from "./pages/admin/DevicesPage";
import { KeysPage } from "./pages/admin/KeysPage";
import { McpPage } from "./pages/admin/McpPage";
import { ProvidersPage } from "./pages/admin/ProvidersPage";
import { SettingsPage } from "./pages/admin/SettingsPage";
import { UsersPage } from "./pages/admin/UsersPage";

/** Texts of the sign-in pages in the app's language. */
function useAuthT() {
  const { locale } = useI18n();
  return useMemo(() => veitAuthT(locale), [locale]);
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

function AdminOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAccount();
  if (loading) return null;
  if (!user?.is_admin) return <Navigate to="/chatbots" replace />;
  return children;
}

export function App() {
  return (
    <I18nProvider>
      <AuthProvider>
        <Toasts>
        <UnsavedConfirm>
          <Routes>
            <Route element={<AdminLayout />}>
              <Route path="/chatbots" element={<DevicesPage />} />
              <Route path="/api-schluessel" element={<KeysPage />} />
              <Route path="/werkzeuge" element={<McpPage />} />
              <Route path="/ki-anbieter" element={<ProvidersPage />} />
              <Route path="/admin/benutzer" element={<AdminOnly><UsersPage /></AdminOnly>} />
              <Route path="/admin/einstellungen" element={<AdminOnly><SettingsPage /></AdminOnly>} />
            </Route>
            <Route path="/admin" element={<Navigate to="/chatbots" replace />} />
            <Route path="/admin/geraete" element={<Navigate to="/chatbots" replace />} />
            <Route path="/admin/schluessel" element={<Navigate to="/api-schluessel" replace />} />
            <Route path="/admin/mcp" element={<Navigate to="/werkzeuge" replace />} />
            <Route path="/admin/ki-anbieter" element={<Navigate to="/ki-anbieter" replace />} />
            <Route path="/konto" element={<AccountPage />} />
            {/* Sign-in and old account links: the same in every app, from the framework (single sign-on). */}
            {veitSsoRoutes({ loginUrl: LOGIN_URL, accountUrl: ACCOUNT_URL, useT: useAuthT })}
            <Route path="*" element={<Navigate to="/chatbots" replace />} />
          </Routes>
        </UnsavedConfirm>
        </Toasts>
      </AuthProvider>
    </I18nProvider>
  );
}

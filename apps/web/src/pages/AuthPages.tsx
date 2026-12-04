import { useEffect, useMemo } from "react";
import { VeitSsoLogin, veitAuthT } from "@veit/react-auth";
import { AppShell, VeitSpinner } from "@veit/react-controls";
import { ACCOUNT_URL, API_BASE, authClient } from "../api";
import { useI18n } from "../i18n/I18nProvider";
import { LocaleSwitch } from "./Layout";

/**
 * Sign-in through the central account (single sign-on, @veit/oidc-client in apps/api): the page goes straight on and
 * only stays after a refused sign-in (?sso_error=, e.g. no_access without the role `user`). Register, forgotten
 * password and e-mail confirmation live in the central account.
 */

function Brand() {
  const { t } = useI18n();
  return (
    <div className="flex items-center justify-between gap-3">
      <strong className="text-xl font-bold">{t("appName")}</strong>
      <LocaleSwitch />
    </div>
  );
}

export function LoginPage() {
  const { locale } = useI18n();
  const t = useMemo(() => veitAuthT(locale), [locale]);
  return (
    <AppShell variant="center">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <Brand />
        <VeitSsoLogin loginUrl={`${API_BASE}/auth/login`} t={t} className="flex flex-col gap-4" />
      </div>
    </AppShell>
  );
}

/** Old links (register, forgotten password, reset mails): on to the central account or its registration. */
export function AccountRedirect({ register = false }: { register?: boolean }) {
  const { t } = useI18n();
  useEffect(() => {
    window.location.replace(register ? `${authClient.loginUrl("/")}&prompt=create` : ACCOUNT_URL);
  }, [register]);
  return (
    <AppShell variant="center">
      <VeitSpinner size="lg" label={t("loading")} />
    </AppShell>
  );
}

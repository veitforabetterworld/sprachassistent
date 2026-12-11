import { useEffect, useMemo, useState } from "react";
import { Activity } from "lucide-react";
import { VeitAdminSettingsPage, VeitAdminUsersPage } from "@veit/react-admin";
import { veitSettingText, type VeitSettingsGroup } from "@veit/react-app-settings";
import { VeitAlert, VeitDescriptionList, VeitDescriptionRow, VeitSettingsSection, VeitSpinner, VeitStatusBadge } from "@veit/react-controls";
import { adminApi, adminUsersClient, codeText, errorText, settingsClient, type Health } from "../../api";
import { useI18n } from "../../i18n";

/** Accounts from the framework; deleting one also deletes its chatbots. */
export function AdminUsersPage() {
  const { locale } = useI18n();
  return <VeitAdminUsersPage client={adminUsersClient} locale={locale} errorText={errorText} />;
}

/** State of the voice server: database, speech recognition and the installed voices. */
function SystemStatus() {
  const { t, tf } = useI18n();
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    adminApi.status().then(setHealth, (e: unknown) => setError(errorText(e)));
  }, []);
  const state = (ok: boolean) => <VeitStatusBadge variant={ok ? "success" : "destructive"}>{ok ? t("statusOk") : t("statusDown")}</VeitStatusBadge>;
  return (
    <VeitSettingsSection title={t("statusTitle")} icon={Activity}>
      {error ? (
        <VeitAlert>{error}</VeitAlert>
      ) : !health ? (
        <VeitSpinner label={t("loading")} />
      ) : (
        <VeitDescriptionList>
          <VeitDescriptionRow label={t("statusDb")} value={state(health.db)} />
          <VeitDescriptionRow label={t("statusStt")} value={state(health.stt)} />
          <VeitDescriptionRow
            label={t("statusVoices")}
            value={health.voices.length === 0 ? t("statusVoicesNone") : tf("statusVoicesList", { count: health.voices.length, voices: health.voices.join(", ") })}
          />
        </VeitDescriptionList>
      )}
    </VeitSettingsSection>
  );
}

/** Admin settings from the framework: Google sign-in for tools, speech, and e-mail with a test mail. */
export function AdminSettingsPage() {
  const { t, tf, locale } = useI18n();
  const groups = useMemo<VeitSettingsGroup[]>(
    () => [
      {
        id: "tools",
        title: t("toolsTitle"),
        description: t("toolsHint"),
        fields: [
          { key: "google_oauth_client_id", label: t("googleClientId"), kind: "text", hint: t("googleOAuthHint") },
          { key: "google_oauth_client_secret", label: t("googleClientSecret"), kind: "secret" },
        ],
        summary: (v) => tf("toolsSummary", { google: veitSettingText(v, "google_oauth_client_id") ? t("on") : t("off") }),
      },
      {
        id: "speech",
        title: t("speechTitle"),
        description: t("speechHint"),
        fields: [
          { key: "stt_model", label: t("sttModel"), kind: "text", hint: t("sttModelHint") },
          { key: "stt_threads", label: t("sttThreads"), kind: "number", min: 1, max: 8, hint: t("sttThreadsHint") },
          { key: "tts_threads", label: t("ttsThreads"), kind: "number", min: 1, max: 8 },
        ],
        summary: (v) =>
          tf("speechSummary", {
            model: veitSettingText(v, "stt_model").split("/").pop() ?? "",
            threads: veitSettingText(v, "stt_threads"),
          }),
      },
    ],
    [t, tf],
  );
  return (
    <VeitAdminSettingsPage
      client={settingsClient}
      locale={locale}
      errorText={errorText}
      fieldErrorText={codeText}
      groups={groups}
      notice={<SystemStatus />}
    />
  );
}

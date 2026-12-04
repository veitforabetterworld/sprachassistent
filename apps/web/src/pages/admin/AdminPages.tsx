import { useMemo } from "react";
import { VeitAdminSettingsPage, VeitAdminUsersPage } from "@veit/react-admin";
import { veitSettingText, type VeitSettingsGroup } from "@veit/react-app-settings";
import { adminUsersClient, codeText, errorText, settingsClient } from "../../api";
import { useI18n } from "../../i18n";

/** Accounts from the framework; deleting one also deletes its chatbots. */
export function AdminUsersPage() {
  const { locale } = useI18n();
  return <VeitAdminUsersPage client={adminUsersClient} locale={locale} errorText={errorText} />;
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
    />
  );
}

import type { ReactNode } from "react";
import { VeitPage } from "@veit/react-controls";
import { useI18n, type MessageKey } from "../i18n";
import { ACCOUNT_PRIVACY_URL, IMPRINT_URL, OPERATOR } from "../legal";
import { linkClass } from "./Layout";

/** Sections that are only paragraphs, in reading order after "Verantwortlicher", "Hosting" and "Konto". */
const TEXT_SECTIONS: Array<{ title: MessageKey; body: MessageKey[] }> = [
  { title: "privVoiceTitle", body: ["privVoiceText1", "privVoiceText2", "privVoiceText3", "privVoiceText4"] },
  { title: "privDataTitle", body: ["privDataText1", "privDataText2", "privDataText3"] },
  {
    title: "privRecipientsTitle",
    body: [
      "privRecipientsBrowser",
      "privRecipientsLlm",
      "privRecipientsGoogle",
      "privRecipientsHome",
      "privRecipientsSearch",
      "privRecipientsMail",
    ],
  },
  { title: "privStorageTitle", body: ["privStorageText1", "privStorageText2"] },
  { title: "privLegalTitle", body: ["privLegalText1", "privLegalText2", "privLegalText3"] },
  { title: "privRetentionTitle", body: ["privRetentionText1", "privRetentionText2", "privRetentionText3"] },
  { title: "privRightsTitle", body: ["privRightsText1", "privRightsText2"] },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="m-0 mt-4 font-display text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** A text with `{link}` in it: the link sits in that place. */
function WithLink({ text, href, label }: { text: string; href: string; label: string }) {
  const [before, after = ""] = text.split("{link}");
  return (
    <p>
      {before}
      <a className={linkClass} href={href}>
        {label}
      </a>
      {after}
    </p>
  );
}

/** Privacy policy, public (no sign-in). The operator and the imprint are the same for all plenivo services. */
export function PrivacyPage() {
  const { t } = useI18n();
  const mail = `mailto:${OPERATOR.email}`;

  return (
    <VeitPage width="narrow" title={t("privTitle")} description={t("privUpdated")}>
      <div className="flex flex-col gap-3 text-foreground">
        <p>{t("privIntro")}</p>

        <Section title={t("privControllerTitle")}>
          <p>
            {OPERATOR.name}
            <br />
            {OPERATOR.street}
            <br />
            {OPERATOR.city}
            <br />
            {t("privCountry")}
          </p>
          <p>
            {t("privEmailLabel")}{" "}
            <a className={linkClass} href={mail}>
              {OPERATOR.email}
            </a>
          </p>
          <WithLink text={t("privImprintText")} href={IMPRINT_URL} label={t("privImprintLink")} />
        </Section>

        <Section title={t("privHostingTitle")}>
          <p>{t("privHostingText1")}</p>
          <p>{t("privHostingText2")}</p>
          <p>{t("privHostingText3")}</p>
        </Section>

        <Section title={t("privAccountTitle")}>
          <p>{t("privAccountText1")}</p>
          <p>{t("privAccountText2")}</p>
          <WithLink text={t("privAccountText3")} href={ACCOUNT_PRIVACY_URL} label={t("privAccountLink")} />
        </Section>

        {TEXT_SECTIONS.map((section) => (
          <Section key={section.title} title={t(section.title)}>
            {section.body.map((key) => (
              <p key={key}>{t(key)}</p>
            ))}
          </Section>
        ))}

        <Section title={t("privContactTitle")}>
          <WithLink text={t("privContactText")} href={mail} label={OPERATOR.email} />
        </Section>
      </div>
    </VeitPage>
  );
}

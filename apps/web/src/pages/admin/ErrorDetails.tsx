import { VeitCodeBlock, VeitDisclosure } from "@veit/react-controls";
import { useI18n } from "../../i18n";

/** What the other side said behind an error, folded away under our own sentence. */
export function ErrorDetails({ detail }: { detail?: string }) {
  const { t, locale } = useI18n();
  if (!detail) return null;
  return (
    <VeitDisclosure title={t("errDetails")}>
      <VeitCodeBlock label={t("errDetails")} code={detail} locale={locale} />
    </VeitDisclosure>
  );
}

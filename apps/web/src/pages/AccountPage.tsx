import { VeitSsoAccountSettings, veitAccountTexts } from "@veit/react-account";
import { veitAuthErrorText, veitAuthT } from "@veit/react-auth";
import { VeitPage } from "@veit/react-controls";
import { ACCOUNT_URL, accountClient, useAccount } from "../api";
import { useI18n } from "../i18n/I18nProvider";
import { SignedIn } from "./admin/AdminLayout";

/** Who is signed in, a link to the central account (profile, password, two-factor login, deletion), sessions here. */
export function AccountPage() {
  return (
    <SignedIn>
      <AccountSettings />
    </SignedIn>
  );
}

function AccountSettings() {
  const { locale } = useI18n();
  const { user } = useAccount();
  const authT = veitAuthT(locale);
  if (!user) return null;

  return (
    <VeitPage width="narrow">
      <VeitSsoAccountSettings
        client={accountClient}
        user={{ firstName: user.first_name, lastName: user.last_name, email: user.email, pictureUrl: user.picture_url }}
        texts={veitAccountTexts[locale]}
        errorText={(error: unknown) => veitAuthErrorText(error, authT)}
        manageUrl={ACCOUNT_URL}
      />
    </VeitPage>
  );
}

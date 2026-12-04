import { useCallback, useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import {
  VeitAlert,
  VeitEmptyState,
  VeitList,
  VeitListItem,
  VeitPage,
  VeitSettingsSection,
  VeitSpinner,
  useVeitToast,
} from "@veit/react-controls";
import { VeitOverlayEditDialog, useDialogFormBaseline, useManagedOverlayDialogBinding } from "@veit/react-dialog";
import { adminApi, errorText, type AdminAccount } from "../../api";
import { useI18n } from "../../i18n/I18nProvider";

const nameOf = (user: AdminAccount) => `${user.first_name} ${user.last_name}`.trim() || user.email;

/**
 * Accounts to look at and delete. Name, address, password and the admin role live in the central account
 * (account.plenivo.de) and come from there on every login.
 */
export function UsersPage() {
  const { t } = useI18n();
  const [users, setUsers] = useState<AdminAccount[] | null>(null);
  const [selected, setSelected] = useState<AdminAccount | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setUsers((await adminApi.users()).users);
  }, []);

  useEffect(() => {
    void load().catch((e: unknown) => setError(errorText(e)));
  }, [load]);

  return (
    <VeitPage width="narrow">
      {error && <VeitAlert>{error}</VeitAlert>}
      <VeitSettingsSection title={t("usersTitle")} description={t("usersSsoHint")}>
        <div className="flex flex-col gap-4">
          {users === null && !error && <VeitSpinner label={t("loading")} />}
          {users?.length === 0 && <VeitEmptyState embedded title={t("usersEmpty")} />}
          {users && users.length > 0 && (
            <VeitList>
              {users.map((user) => (
                <VeitListItem
                  key={user.id}
                  title={nameOf(user)}
                  meta={`${user.email}${user.is_admin ? ` · ${t("usersAdmin")}` : ""}`}
                  trailing={<ChevronRight className="size-4 text-muted-foreground" aria-hidden />}
                  onClick={() => setSelected(user)}
                />
              ))}
            </VeitList>
          )}
        </div>
      </VeitSettingsSection>
      <UserDialog user={selected} onClose={() => setSelected(null)} onChanged={() => void load()} />
    </VeitPage>
  );
}

const NOTHING = {};

/** One account: look at it and delete it in the footer. */
function UserDialog({ user, onClose, onChanged }: { user: AdminAccount | null; onClose: () => void; onChanged: () => void }) {
  const { t, tf } = useI18n();
  const toast = useVeitToast();
  const open = user !== null;
  const binding = useManagedOverlayDialogBinding(open, onClose);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) setError(null);
  }, [open]);
  // Nothing to edit: the dialog shows the account and only offers to delete it.
  const { formBaseline } = useDialogFormBaseline({ draft: NOTHING, resolveBaseline: () => NOTHING, resetDeps: [open], track: open });

  /** Errors stay in the dialog and keep it open; the footer closes it after the deletion. */
  const remove = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await adminApi.deleteUser(id);
      toast.show("success", t("usersDeleted"));
      onChanged();
    } catch (e) {
      setError(errorText(e));
      throw e;
    } finally {
      setBusy(false);
    }
  };

  return (
    <VeitOverlayEditDialog
      binding={binding}
      title={user ? nameOf(user) : t("usersTitle")}
      closeAriaLabel={t("close")}
      variant="responsive"
      size="sm"
      disabled={busy}
      blockBackdropClose={busy}
      footerProps={{
        busy,
        dirty: false,
        formBaseline,
        cancelLabel: t("close"),
        saveLabel: t("save"),
        onSave: () => undefined,
        deleteAction: user
          ? {
              ariaLabel: t("delete"),
              confirm: {
                title: t("usersDeleteTitle"),
                message: tf("usersDeleteText", { name: nameOf(user) }),
                confirmLabel: t("delete"),
                cancelLabel: t("cancel"),
                destructive: true,
              },
              onDelete: () => remove(user.id),
            }
          : undefined,
      }}
    >
      {user && (
        <div className="flex flex-col gap-2">
          <p className="m-0 text-sm text-muted-foreground">{user.email}</p>
          <p className="m-0 text-sm">{user.is_admin ? t("usersAdminByRole") : t("usersMemberByRole")}</p>
          {error && <VeitAlert>{error}</VeitAlert>}
        </div>
      )}
    </VeitOverlayEditDialog>
  );
}

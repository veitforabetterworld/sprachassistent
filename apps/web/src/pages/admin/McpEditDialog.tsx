import { useEffect, useMemo, useState } from "react";
import { VeitAlert, VeitField, VeitInput, VeitSecretField, VeitSelect, VeitSettingsToggleRow } from "@veit/react-controls";
import { VeitOverlayEditDialog, useDialogFormBaseline, useManagedOverlayDialogBinding } from "@veit/react-dialog";
import { adminApi, errorText, type McpInput, type McpServer } from "../../api";
import type { MessageKey } from "../../i18n/de";
import { useI18n } from "../../i18n";

const PRESET_URL: Record<string, string> = {
  homeassistant: "",
  calendar: "https://calendarmcp.googleapis.com/mcp/v1",
  gmail: "https://gmailmcp.googleapis.com/mcp/v1",
  custom: "",
};

const PRESET_AUTH: Record<string, string> = {
  homeassistant: "bearer",
  calendar: "oauth",
  gmail: "oauth",
  custom: "none",
};

const PRESET_LABEL: Record<string, MessageKey> = {
  homeassistant: "mcpPresetHa",
  calendar: "mcpPresetCalendar",
  gmail: "mcpPresetGmail",
  custom: "mcpPresetCustom",
};

type Draft = McpInput;

function emptyDraft(): Draft {
  return { name: "", preset: "homeassistant", transport: "http", url: "", command: "", enabled: true, auth_type: "bearer", secret: "" };
}

/** Add or edit a tool server (preset, name, address, token, on/off; delete). */
export function McpEditDialog({
  open,
  server,
  onClose,
  onSaved,
}: {
  open: boolean;
  server: McpServer | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, tf } = useI18n();
  const binding = useManagedOverlayDialogBinding(open, onClose);
  const initial = useMemo<Draft>(
    () =>
      server
        ? { name: server.name, preset: server.preset, transport: server.transport, url: server.url, command: server.command, enabled: server.enabled, auth_type: server.auth_type, secret: "" }
        : emptyDraft(),
    [server],
  );
  const [draft, setDraft] = useState<Draft>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  useEffect(() => {
    if (open) {
      setDraft(initial);
      setError(null);
    }
  }, [open, initial]);
  const { dirty, formBaseline } = useDialogFormBaseline({ draft, resolveBaseline: () => initial, resetDeps: [open, initial], track: open });

  const save = async () => {
    setSaving(true);
    try {
      if (server) await adminApi.updateMcp(server.id, draft);
      else await adminApi.createMcp(draft);
      onSaved();
    } catch (e) {
      setError(errorText(e));
      throw e;
    } finally {
      setSaving(false);
    }
  };

  return (
    <VeitOverlayEditDialog
      binding={binding}
      title={server ? server.name : t("mcpAdd")}
      closeAriaLabel={t("close")}
      variant="responsive"
      size="sm"
      disabled={saving}
      blockBackdropClose={saving}
      footerProps={{
        busy: saving,
        dirty,
        formBaseline,
        saveRequiresDirty: server !== null,
        cancelLabel: t("cancel"),
        saveLabel: server ? t("save") : t("add"),
        onSave: save,
        deleteAction: server
          ? {
              ariaLabel: t("mcpDelete"),
              confirm: {
                title: t("mcpDeleteTitle"),
                message: tf("mcpDeleteText", { name: server.name }),
                confirmLabel: t("delete"),
                cancelLabel: t("cancel"),
                destructive: true,
              },
              onDelete: async () => {
                await adminApi.deleteMcp(server.id);
                onSaved();
              },
            }
          : undefined,
      }}
    >
      <div className="flex flex-col gap-4">
        <VeitField label={t("mcpPreset")} htmlFor="mcp-preset">
          <VeitSelect
            id="mcp-preset"
            value={draft.preset}
            disabled={saving}
            onValueChange={(value) =>
              setDraft((d) => ({
                ...d,
                preset: value,
                url: d.url || PRESET_URL[value] || "",
                auth_type: PRESET_AUTH[value] || "none",
              }))
            }
            options={Object.keys(PRESET_LABEL).map((value) => ({ value, label: t(PRESET_LABEL[value]) }))}
          />
        </VeitField>
        <VeitField label={t("name")} htmlFor="mcp-name">
          <VeitInput id="mcp-name" value={draft.name} disabled={saving} onChange={(e) => set("name", e.target.value)} />
        </VeitField>
        <VeitField label={t("mcpUrl")} htmlFor="mcp-url" hint={t("mcpUrlHint")}>
          <VeitInput id="mcp-url" value={draft.url} disabled={saving} onChange={(e) => set("url", e.target.value)} />
        </VeitField>
        {draft.auth_type === "bearer" && (
          <VeitField label={t("mcpToken")} htmlFor="mcp-token" hint={server?.secret_set ? t("mcpTokenStored") : undefined}>
            <VeitSecretField
              key={server?.id ?? "new"}
              id="mcp-token"
              value={draft.secret}
              onChange={(value) => set("secret", value)}
              stored={server?.secret_set ?? false}
              showLabel={t("showPassword")}
              hideLabel={t("hidePassword")}
              copyLabel={t("copy")}
              copiedLabel={t("copied")}
              disabled={saving}
            />
          </VeitField>
        )}
        {draft.transport === "stdio" && <p className="m-0 text-sm text-muted-foreground">{t("mcpStdio")}</p>}
        <VeitSettingsToggleRow variant="embed" label={t("mcpEnabled")} checked={draft.enabled} disabled={saving} onCheckedChange={(v) => set("enabled", v)} />
        {error && <VeitAlert>{error}</VeitAlert>}
      </div>
    </VeitOverlayEditDialog>
  );
}

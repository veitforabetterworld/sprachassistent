import { useEffect, useMemo, useState } from "react";
import {
  VEIT_SETTINGS_ACTIONS,
  VeitAlert,
  VeitDeleteButton,
  VeitField,
  VeitInput,
  VeitNumberField,
  VeitSelect,
  VeitSettingsToggleRow,
  VeitTabbedOverlayEditDialog,
  VeitTextarea,
} from "@veit/react-controls";
import { useDialogFormBaseline, useManagedOverlayDialogBinding } from "@veit/react-dialog";
import { adminApi, errorText, type Device, type DeviceInput, type Voice } from "../../api";
import { useI18n } from "../../i18n";

const DEFAULT_VOICE = "vits-piper-de_DE-thorsten-medium"; // i18n-ignore: voice id
const DEFAULT_PROVIDER = "default";
/** Same limit as CONTEXT_CHARS in src/context.rs. */
const CONTEXT_CHARS = 500;
/** Range of the speaking rate the voice server accepts. */
const SPEED_MIN = 0.5;
const SPEED_MAX = 2;
const ITERATIONS_MIN = 1;
const ITERATIONS_MAX = 12;

type Tab = "general" | "voice" | "ai" | "memory";

/** The context (memory) is saved with the rest. */
type Draft = DeviceInput & { context: string };

type Props = {
  open: boolean;
  /** null creates a new device. */
  device: Device | null;
  voices: Voice[];
  providers: { id: string; name: string }[];
  onClose: () => void;
  onSaved: (device: Device) => void;
  onDeleted: () => void;
  onHistoryCleared?: () => void;
};

/** Settings of a chatbot in four tabs: general, voice, AI, memory (memory and delete only for an existing one). */
export function DeviceEditDialog({ open, device, voices, providers, onClose, onSaved, onDeleted, onHistoryCleared }: Props) {
  const { t, tf, locale } = useI18n();
  const binding = useManagedOverlayDialogBinding(open, onClose);
  const [tab, setTab] = useState<Tab>("general");
  /** The stored context of the device; null while it loads (new devices have none). */
  const [savedContext, setSavedContext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setError(null);
    setTab("general");
    if (!device) {
      setSavedContext("");
      return;
    }
    setSavedContext(null);
    let current = true;
    adminApi.memory(device.id).then(
      (memory) => current && setSavedContext(memory.context),
      (e: unknown) => current && setError(errorText(e)),
    );
    return () => {
      current = false;
    };
  }, [open, device]);
  const initial = useMemo<Draft>(
    () => ({
      ...(device ?? {
        name: t("newDeviceName"),
        voice: voices[0]?.id ?? DEFAULT_VOICE,
        speed: 1,
        persona: t("newDevicePersona"),
        provider_id: null,
        max_iterations: 6,
        busy_phrase: t("defaultBusyPhrase"),
        still_busy_phrase: t("defaultStillBusyPhrase"),
        tools_enabled: true,
      }),
      context: savedContext ?? "",
    }),
    [device, voices, t, savedContext],
  );
  const [draft, setDraft] = useState<Draft>(initial);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  useEffect(() => {
    if (open) setDraft(initial);
  }, [open, initial]);

  const { dirty, formBaseline } = useDialogFormBaseline({
    draft,
    resolveBaseline: () => initial,
    resetDeps: [open, initial],
    track: open,
  });

  const save = async () => {
    const { context, ...fields } = draft;
    const input: DeviceInput = { ...fields, name: fields.name.trim() };
    setSaving(true);
    setError(null);
    try {
      const saved = device ? await adminApi.updateDevice(device.id, input) : await adminApi.createDevice(input);
      if (device && savedContext !== null && context.trim() !== savedContext) await adminApi.setContext(device.id, context);
      onSaved(saved);
    } catch (e) {
      setError(errorText(e));
      throw e;
    } finally {
      setSaving(false);
    }
  };

  const voiceOptions = [
    ...voices.map((v) => ({ value: v.id, label: v.label })),
    ...(voices.some((v) => v.id === draft.voice) ? [] : [{ value: draft.voice, label: tf("voiceMissing", { voice: draft.voice }) }]),
  ];
  const tabs: { id: Tab; label: string; invalid?: boolean }[] = [
    { id: "general", label: t("tabGeneral"), invalid: draft.name.trim() === "" },
    { id: "voice", label: t("voice") },
    { id: "ai", label: t("tabAi") },
    ...(device ? [{ id: "memory" as const, label: t("tabMemory") }] : []),
  ];

  return (
    <VeitTabbedOverlayEditDialog<Tab>
      binding={binding}
      title={device ? tf("editDevice", { name: device.name }) : t("newDevice")}
      closeAriaLabel={t("close")}
      cancelLabel={t("cancel")}
      saveLabel={device ? t("save") : t("create")}
      onSave={save}
      dirty={dirty}
      formBaseline={formBaseline}
      busy={saving}
      size="lg"
      locale={locale}
      tabs={tabs}
      tabsAriaLabel={t("deviceTabs")}
      activeTab={tab}
      onTabChange={setTab}
      footerProps={{
        saveRequiresDirty: device !== null,
        saveDisabled: draft.name.trim() === "",
        deleteAction: device
          ? {
              ariaLabel: t("deleteDevice"),
              confirm: {
                title: t("deleteDeviceTitle"),
                message: tf("deleteDeviceText", { name: device.name }),
                confirmLabel: t("delete"),
                cancelLabel: t("cancel"),
                destructive: true,
              },
              onDelete: async () => {
                await adminApi.deleteDevice(device.id);
                onDeleted();
              },
            }
          : undefined,
      }}
    >
      <div className="flex flex-col gap-4">
        {tab === "general" && (
          <>
            <VeitField label={t("name")} htmlFor="device-name">
              <VeitInput id="device-name" value={draft.name} disabled={saving} onChange={(e) => set("name", e.target.value)} />
            </VeitField>
            <VeitField label={t("persona")} htmlFor="device-persona" hint={t("personaHint")}>
              <VeitTextarea id="device-persona" rows={7} value={draft.persona} disabled={saving} onChange={(e) => set("persona", e.target.value)} />
            </VeitField>
          </>
        )}
        {tab === "voice" && (
          <>
            <VeitField label={t("voice")} htmlFor="device-voice">
              <VeitSelect id="device-voice" value={draft.voice} disabled={saving} onValueChange={(v) => set("voice", v)} options={voiceOptions} />
            </VeitField>
            <VeitNumberField
              label={t("speed")}
              hint={t("speedHint")}
              value={draft.speed}
              min={SPEED_MIN}
              max={SPEED_MAX}
              step={0.1}
              digits={1}
              locale={locale}
              disabled={saving}
              onChange={(value) => set("speed", value)}
            />
            <VeitField label={t("busyPhrase")} htmlFor="device-busy">
              <VeitInput id="device-busy" value={draft.busy_phrase} disabled={saving} onChange={(e) => set("busy_phrase", e.target.value)} />
            </VeitField>
            <VeitField label={t("stillBusyPhrase")} htmlFor="device-still">
              <VeitInput id="device-still" value={draft.still_busy_phrase} disabled={saving} onChange={(e) => set("still_busy_phrase", e.target.value)} />
            </VeitField>
          </>
        )}
        {tab === "ai" && (
          <>
            <VeitField label={t("provider")} htmlFor="device-provider">
              <VeitSelect
                id="device-provider"
                value={draft.provider_id ?? DEFAULT_PROVIDER}
                disabled={saving}
                onValueChange={(v) => set("provider_id", v === DEFAULT_PROVIDER ? null : v)}
                options={[
                  { value: DEFAULT_PROVIDER, label: t("providerDefault") },
                  ...providers.map((p) => ({ value: p.id, label: tf("providerFirst", { name: p.name }) })),
                ]}
              />
            </VeitField>
            <VeitNumberField
              label={t("maxIterations")}
              hint={t("maxIterationsHint")}
              value={draft.max_iterations}
              min={ITERATIONS_MIN}
              max={ITERATIONS_MAX}
              step={1}
              integer
              locale={locale}
              disabled={saving}
              onChange={(value) => set("max_iterations", value)}
            />
            <VeitSettingsToggleRow
              variant="embed"
              label={t("toolsEnabled")}
              description={t("toolsEnabledHint")}
              checked={draft.tools_enabled}
              disabled={saving}
              onCheckedChange={(v) => set("tools_enabled", v)}
            />
          </>
        )}
        {tab === "memory" && device && (
          <MemoryFields
            deviceId={device.id}
            context={draft.context}
            loading={savedContext === null}
            disabled={saving}
            onContextChange={(context) => set("context", context)}
            onHistoryCleared={onHistoryCleared}
          />
        )}
        {error && <VeitAlert>{error}</VeitAlert>}
      </div>
    </VeitTabbedOverlayEditDialog>
  );
}

/**
 * The chatbot's memory: the context is part of the draft and saved with the dialog. Deleting the history is an
 * action of its own (with confirmation), like deleting the chatbot.
 */
function MemoryFields({
  deviceId,
  context,
  loading,
  disabled,
  onContextChange,
  onHistoryCleared,
}: {
  deviceId: string;
  context: string;
  loading: boolean;
  disabled: boolean;
  onContextChange: (context: string) => void;
  onHistoryCleared?: () => void;
}) {
  const { t, tf } = useI18n();
  return (
    <>
      <VeitField
        label={t("contextTitle")}
        htmlFor="device-context"
        hint={`${tf("contextHint", { max: CONTEXT_CHARS })} ${tf("contextCount", { count: context.length, max: CONTEXT_CHARS })}`}
      >
        <VeitTextarea
          id="device-context"
          rows={5}
          maxLength={CONTEXT_CHARS}
          value={context}
          disabled={disabled || loading}
          onChange={(e) => onContextChange(e.target.value)}
        />
      </VeitField>
      <div className={VEIT_SETTINGS_ACTIONS}>
        <VeitDeleteButton
          disabled={disabled}
          deleteConfirm={{
            title: t("clearHistoryTitle"),
            message: t("cannotUndo"),
            confirmLabel: t("delete"),
            cancelLabel: t("cancel"),
            destructive: true,
          }}
          onClick={async () => {
            await adminApi.clearMemory(deviceId, "messages");
            onHistoryCleared?.();
          }}
        >
          {t("clearHistory")}
        </VeitDeleteButton>
      </div>
    </>
  );
}

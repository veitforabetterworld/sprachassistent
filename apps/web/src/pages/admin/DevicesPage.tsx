import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { ChevronRight, MessagesSquare, Plus, Settings } from "lucide-react";
import {
  VeitAlert,
  VeitButton,
  VeitEmptyState,
  VeitIconButton,
  VeitList,
  VeitListItem,
  VeitPage,
  VeitSpinner,
  VeitSplitView,
} from "@veit/react-controls";
import { adminApi, errorText, type Device, type Voice } from "../../api";
import { useI18n } from "../../i18n";
import { ChatPanel } from "./ChatPanel";
import { DeviceEditDialog } from "./DeviceEditDialog";

const chevron = <ChevronRight className="size-4 text-muted-foreground" aria-hidden />;

/**
 * Chatbots and the chat with the chosen one (`/chatbots/:id`): list and chat side by side when they fit, otherwise
 * the list is the page and the chat a page of its own with back. The settings are a dialog opened from the chat.
 */
export function DevicesPage() {
  const { t, tf, locale } = useI18n();
  const { id } = useParams();
  const navigate = useNavigate();
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [voices, setVoices] = useState<Voice[]>([]);
  const [providers, setProviders] = useState<{ id: string; name: string }[]>([]);
  const [editing, setEditing] = useState<Device | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);

  const reload = useCallback(async () => {
    setDevices(await adminApi.devices());
  }, []);

  useEffect(() => {
    reload().catch((e: unknown) => setError(errorText(e)));
    void adminApi.voices().then(setVoices).catch(() => setVoices([]));
    void adminApi.providerChoices().then(setProviders).catch(() => setProviders([]));
  }, [reload]);

  const voiceOf = (device: Device) => voices.find((v) => v.id === device.voice)?.label ?? device.voice;
  const providerOf = (device: Device) => providers.find((p) => p.id === device.provider_id)?.name ?? t("defaultProvider");
  const device = devices?.find((d) => d.id === id) ?? null;
  const add = () => setEditing("new");

  const dialog = (
    <DeviceEditDialog
      open={editing !== null}
      device={editing === "new" ? null : editing}
      voices={voices}
      providers={providers}
      onClose={() => setEditing(null)}
      onSaved={(saved) => {
        void reload();
        if (editing === "new") navigate(`/chatbots/${saved.id}`);
      }}
      onDeleted={() => {
        setEditing(null);
        void reload();
        navigate("/chatbots");
      }}
      onHistoryCleared={() => setHistoryVersion((version) => version + 1)}
    />
  );

  if (devices === null) {
    return (
      <VeitPage width="wide">
        {error ? <VeitAlert>{error}</VeitAlert> : <VeitSpinner label={t("loading")} />}
      </VeitPage>
    );
  }
  if (id && !device) return <Navigate to="/chatbots" replace />;

  if (devices.length === 0) {
    return (
      <VeitPage width="narrow">
        {error && <VeitAlert>{error}</VeitAlert>}
        <VeitEmptyState
          variant="framed"
          icon={<MessagesSquare className="size-10" aria-hidden />}
          title={t("noDeviceTitle")}
          description={t("noDeviceText")}
          actions={
            <VeitButton onClick={add}>
              <Plus className="size-4" aria-hidden />
              {t("addDevice")}
            </VeitButton>
          }
        />
        {dialog}
      </VeitPage>
    );
  }

  return (
    <VeitPage width="wide" fill>
      {error && <VeitAlert>{error}</VeitAlert>}
      <VeitSplitView
        fill
        detailFill
        locale={locale}
        listHeader={{
          title: t("navDevices"),
          count: devices.length,
          actions: <VeitIconButton label={t("addDevice")} icon={<Plus className="size-4" aria-hidden />} onClick={add} />,
        }}
        list={
          <VeitList>
            {devices.map((d) => (
              <VeitListItem
                key={d.id}
                title={d.name}
                description={d.persona.trim() || undefined}
                meta={[voiceOf(d), tf("metaSpeed", { speed: d.speed }), tf("metaProvider", { provider: providerOf(d) })]}
                selected={d.id === id}
                trailing={chevron}
                link={<Link to={`/chatbots/${d.id}`} />}
              />
            ))}
          </VeitList>
        }
        selectedId={device?.id ?? null}
        onBack={() => navigate("/chatbots")}
        detailHeader={
          device
            ? {
                title: device.name,
                meta: [providerOf(device), voiceOf(device)],
                actions: (
                  <VeitIconButton
                    label={t("deviceSettings")}
                    icon={<Settings className="size-4" aria-hidden />}
                    onClick={() => setEditing(device)}
                  />
                ),
              }
            : undefined
        }
        detail={device ? <ChatPanel key={device.id} device={device} historyVersion={historyVersion} /> : null}
        emptyDetail={<VeitEmptyState icon={<MessagesSquare className="size-10" aria-hidden />} title={t("pickDevice")} description={t("pickDeviceText")} />}
      />
      {dialog}
    </VeitPage>
  );
}

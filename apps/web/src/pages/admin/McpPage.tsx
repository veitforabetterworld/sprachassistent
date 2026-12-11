import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ChevronRight, Plus, Settings, Wrench } from "lucide-react";
import {
  VeitAlert,
  VeitButton,
  VeitEmptyState,
  VeitFilterBar,
  VeitIconButton,
  VeitList,
  VeitListItem,
  VeitPage,
  VeitSelect,
  VeitSettingsSubsection,
  VeitSplitView,
  VeitSpinner,
  VeitStatusBadge,
  type VeitStatusBadgeVariant,
} from "@veit/react-controls";
import { adminApi, codeText, errorText, type McpServer, type McpTool, type NativeTool, type ToolEffect } from "../../api";
import type { MessageKey } from "../../i18n/de";
import { useI18n } from "../../i18n";
import { GROUP_LABEL, GROUP_ORDER, readableTool, toolGroup } from "../../tools";
import { ErrorDetails } from "./ErrorDetails";
import { McpEditDialog } from "./McpEditDialog";

/** Route id of the built-in tools (next to the servers in the list). */
const BUILTIN = "eingebaut";

const EFFECTS: ToolEffect[] = ["auto", "confirm", "deny"];
const EFFECT_LABEL: Record<ToolEffect, MessageKey> = {
  auto: "effectAuto",
  confirm: "effectConfirm",
  deny: "effectDeny",
};

function effectOf(value: string | null): ToolEffect {
  return value === "confirm" || value === "deny" ? value : "auto";
}

type Permission = ToolEffect | "off";

function permissionOf(enabled: boolean, effect: string | null): Permission {
  return enabled ? effectOf(effect) : "off";
}

function PermissionSelect({ value, onChange }: { value: Permission; onChange: (value: Permission) => void }) {
  const { t } = useI18n();
  return (
    <VeitSelect
      value={value}
      aria-label={t("mcpEffect")}
      onValueChange={(next) => onChange(next as Permission)}
      options={[...EFFECTS.map((effect) => ({ value: effect, label: t(EFFECT_LABEL[effect]) })), { value: "off", label: t("mcpToolOff") }]}
    />
  );
}


const PERMISSION_BADGE: Record<Exclude<Permission, "auto">, VeitStatusBadgeVariant> = {
  confirm: "warning",
  deny: "destructive",
  off: "inactive",
};
const PERMISSION_LABEL: Record<Permission, MessageKey> = { ...EFFECT_LABEL, off: "mcpToolOff" };

/** A tool with its permission; what does not run on its own also shows as a badge at the title. */
function ToolRow({ title, permission, onChange }: { title: string; permission: Permission; onChange: (permission: Permission) => void }) {
  const { t } = useI18n();
  return (
    <VeitListItem
      title={title}
      badge={
        permission === "auto" ? undefined : (
          <VeitStatusBadge size="sm" variant={PERMISSION_BADGE[permission]}>
            {t(PERMISSION_LABEL[permission])}
          </VeitStatusBadge>
        )
      }
      trailing={<PermissionSelect value={permission} onChange={onChange} />}
    />
  );
}

/** The tools of one server, grouped, with a filter that stays on top. */
function ServerTools({ server, tools, onPermission }: { server: McpServer; tools: McpTool[]; onPermission: (tool: McpTool, permission: Permission) => void }) {
  const { t, tf, locale } = useI18n();
  const [filter, setFilter] = useState("");
  const present = tools.filter((tool) => tool.present);
  const query = filter.trim().toLowerCase();
  const visible = present.filter(
    (tool) =>
      !query ||
      readableTool(tool.name, t).toLowerCase().includes(query) ||
      t(GROUP_LABEL[toolGroup(tool.name)]).toLowerCase().includes(query),
  );
  return (
    <div className="flex flex-col gap-4">
      {server.last_error && <VeitAlert>{codeText(server.last_error)}</VeitAlert>}
      <ErrorDetails detail={server.last_error_detail} />
      {server.transport === "stdio" && <VeitAlert variant="info">{t("mcpStdio")}</VeitAlert>}
      {present.length === 0 ? (
        <VeitEmptyState variant="embedded" title={t("mcpNoTools")} />
      ) : (
        <>
          <VeitFilterBar
            sticky
            locale={locale}
            search={{ value: filter, onChange: setFilter, placeholder: t("mcpFilter") }}
            count={tf(visible.length === 1 ? "mcpToolCountOne" : "mcpToolCount", { count: visible.length })}
          />
          {visible.length === 0 && <VeitEmptyState variant="embedded" title={t("mcpNoMatch")} />}
          {GROUP_ORDER.map((group) => {
            const rows = visible.filter((tool) => toolGroup(tool.name) === group);
            if (rows.length === 0) return null;
            return (
              <VeitSettingsSubsection key={group} title={t(GROUP_LABEL[group])}>
                <VeitList>
                  {rows.map((tool) => (
                    <ToolRow
                      key={`${tool.server_id}-${tool.name}`}
                      title={readableTool(tool.name, t)}
                      permission={permissionOf(tool.enabled, tool.effect)}
                      onChange={(permission) => onPermission(tool, permission)}
                    />
                  ))}
                </VeitList>
              </VeitSettingsSubsection>
            );
          })}
        </>
      )}
    </div>
  );
}

/**
 * Tool servers (MCP) and built-in tools (`/werkzeuge/:id`): the list of servers next to the tools of the chosen one,
 * or as pages of their own on a narrow screen. Each tool gets a permission (active, ask, blocked, off).
 */
export function McpPage() {
  const { t, tf, locale } = useI18n();
  const { id } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [servers, setServers] = useState<McpServer[] | null>(null);
  const [tools, setTools] = useState<McpTool[]>([]);
  const [native, setNative] = useState<NativeTool[]>([]);
  const [editing, setEditing] = useState<McpServer | "new" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [mcp, builtin] = await Promise.all([adminApi.mcp(), adminApi.nativeTools()]);
    setServers(mcp.servers);
    setTools(mcp.tools);
    setNative(builtin.tools);
    return mcp.servers;
  }, []);

  const refreshServers = useCallback(
    async (list: McpServer[]) => {
      const live = list.filter((server) => server.enabled && server.transport !== "stdio");
      if (live.length === 0) return;
      setRefreshing(true);
      let failed = "";
      await Promise.all(
        live.map(async (server) => {
          try {
            const result = await adminApi.discoverMcp(server.id);
            if (!result.ok && result.error) failed = `${server.name}: ${codeText(result.error.code)}`;
          } catch (error) {
            failed = errorText(error);
          }
        }),
      );
      if (failed) setNotice(failed);
      await load();
      setRefreshing(false);
    },
    [load],
  );

  useEffect(() => {
    let cancel = false;
    void (async () => {
      try {
        const list = await load();
        if (!cancel) await refreshServers(list);
      } catch (error) {
        if (!cancel) setNotice(errorText(error));
      }
    })();
    return () => {
      cancel = true;
    };
  }, [load, refreshServers]);

  useEffect(() => {
    if (params.get("oauth") === "ok") setNotice(t("mcpOauthOk"));
    if (params.get("oauth") === "error") {
      const code = params.get("code");
      setNotice(code ? `${t("mcpOauthError")} ${codeText(code)}` : t("mcpOauthError"));
    }
  }, [params, t]);

  const saveTool = async (tool: McpTool, permission: Permission) => {
    const enabled = permission !== "off";
    const effect = permission === "off" ? effectOf(tool.effect) : permission;
    setTools((current) => current.map((item) => (item.server_id === tool.server_id && item.name === tool.name ? { ...item, enabled, effect } : item)));
    try {
      await adminApi.updateMcpTool(tool.server_id, tool.name, { enabled, effect });
    } catch (error) {
      setNotice(errorText(error));
      await load();
    }
  };

  const saveNative = async (tool: NativeTool, permission: Permission) => {
    const enabled = permission !== "off";
    const effect = permission === "off" ? tool.effect : permission;
    setNative((current) => current.map((item) => (item.name === tool.name ? { ...item, enabled, effect } : item)));
    try {
      await adminApi.updateNativeTool(tool.name, { enabled, effect });
    } catch (error) {
      setNotice(errorText(error));
      await load();
    }
  };

  if (servers === null) {
    return (
      <VeitPage width="wide">
        {notice ? <VeitAlert>{notice}</VeitAlert> : <VeitSpinner label={t("loading")} />}
      </VeitPage>
    );
  }

  const server = servers.find((item) => item.id === id) ?? null;
  if (id && id !== BUILTIN && !server) return <Navigate to="/werkzeuge" replace />;
  const chevron = <ChevronRight className="size-4 text-muted-foreground" aria-hidden />;
  const toolCount = (count: number) => tf(count === 1 ? "mcpToolCountOne" : "mcpToolCount", { count });
  const countOf = (item: McpServer) => tools.filter((tool) => tool.server_id === item.id && tool.present).length;
  const statusOf = (item: McpServer) => (item.last_error ? t("error") : item.status);
  const statusBadge = (item: McpServer) => (
    <VeitStatusBadge size="sm" variant={item.last_error ? "destructive" : item.enabled ? "success" : "inactive"}>
      {statusOf(item)}
    </VeitStatusBadge>
  );

  const detailHeader = server
    ? {
        title: server.name,
        badge: statusBadge(server),
        meta: toolCount(countOf(server)),
        actions: (
          <>
            {server.auth_type === "oauth" && (
              <VeitButton variant="secondary" onClick={() => window.location.assign(`/v1/admin/mcp/${server.id}/oauth/start`)}>
                {server.oauth_set ? t("mcpConnected") : t("mcpConnect")}
              </VeitButton>
            )}
            <VeitButton variant="secondary" onClick={() => setEditing(server)}>
              <Settings className="size-4" aria-hidden />
              {t("mcpEditServer")}
            </VeitButton>
          </>
        ),
      }
    : id === BUILTIN
      ? { title: t("nativeTitle"), subtitle: t("nativeHint") }
      : undefined;

  const detail = server ? (
    <ServerTools key={server.id} server={server} tools={tools.filter((tool) => tool.server_id === server.id)} onPermission={(tool, permission) => void saveTool(tool, permission)} />
  ) : id === BUILTIN ? (
    <VeitList>
      {native.map((tool) => (
        <ToolRow
          key={tool.name}
          title={t("nativeResearch")}
          permission={permissionOf(tool.enabled, tool.effect)}
          onChange={(permission) => void saveNative(tool, permission)}
        />
      ))}
    </VeitList>
  ) : null;

  return (
    <VeitPage width="wide" fill>
      {notice && <VeitAlert variant="info">{notice}</VeitAlert>}
      <VeitSplitView
        fill
        locale={locale}
        listHeader={{
          title: t("mcpTitle"),
          meta: t("mcpHint"),
          actions: <VeitIconButton label={t("mcpAdd")} icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing("new")} />,
        }}
        list={
          <VeitList>
            {servers.map((item) => {
              const count = countOf(item);
              return (
                <VeitListItem
                  key={item.id}
                  title={item.name}
                  badge={statusBadge(item)}
                  meta={[refreshing && count === 0 ? t("mcpLoading") : toolCount(count)]}
                  selected={item.id === id}
                  trailing={chevron}
                  link={<Link to={`/werkzeuge/${item.id}`} />}
                />
              );
            })}
            {servers.length === 0 && <VeitEmptyState variant="embedded" title={t("mcpEmpty")} />}
            <VeitListItem
              title={t("nativeTitle")}
              meta={[toolCount(native.length)]}
              selected={id === BUILTIN}
              trailing={chevron}
              link={<Link to={`/werkzeuge/${BUILTIN}`} />}
            />
          </VeitList>
        }
        selectedId={id ?? null}
        onBack={() => navigate("/werkzeuge")}
        detailHeader={detailHeader}
        detail={detail}
        emptyDetail={<VeitEmptyState icon={<Wrench className="size-10" aria-hidden />} title={t("mcpPick")} description={t("mcpPickText")} />}
      />
      <McpEditDialog
        open={editing !== null}
        server={editing === "new" ? null : editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          const saved = editing !== "new" && editing ? editing.id : null;
          setEditing(null);
          void (async () => {
            const list = await load();
            await refreshServers(saved ? list.filter((item) => item.id === saved) : list);
            if (saved && !list.some((item) => item.id === saved)) navigate("/werkzeuge");
          })();
        }}
      />
    </VeitPage>
  );
}

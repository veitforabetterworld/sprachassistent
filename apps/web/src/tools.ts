import type { MessageKey } from "./i18n/de";

/** Readable names and groups of MCP tools; the tools page and the chat use the same ones. */
export const GROUP_ORDER = ["home", "control", "calendar", "todo", "media", "time", "announce", "advanced", "other"] as const;
export type ToolGroup = (typeof GROUP_ORDER)[number];

export const GROUP_LABEL: Record<ToolGroup, MessageKey> = {
  home: "mcpGroupHome",
  control: "mcpGroupControl",
  calendar: "mcpGroupCalendar",
  todo: "mcpGroupTodo",
  media: "mcpGroupMedia",
  time: "mcpGroupTime",
  announce: "mcpGroupAnnounce",
  advanced: "mcpGroupAdvanced",
  other: "mcpGroupOther",
};

const TOOL_LABEL: Record<string, MessageKey> = {
  turnon: "toolTurnOn",
  turnoff: "toolTurnOff",
  setposition: "toolSetPosition",
  stopmoving: "toolStopMoving",
  cancelalltimers: "toolCancelTimers",
  getevents: "toolGetEvents",
  getlivecontext: "toolLiveContext",
  getdatetime: "toolDateTime",
  broadcast: "toolBroadcast",
  medianext: "toolMediaNext",
  mediaprevious: "toolMediaPrevious",
  mediapause: "toolMediaPause",
  mediaunpause: "toolMediaUnpause",
  mediaplayermute: "toolMediaMute",
  mediaplayerunmute: "toolMediaUnmute",
  setvolume: "toolSetVolume",
  setvolumerelative: "toolSetVolumeRelative",
  getitems: "toolGetItems",
  listadditem: "toolListAdd",
  listcompleteitem: "toolListComplete",
  listremoveitem: "toolListRemove",
  search: "toolSearch",
  getoverview: "toolOverview",
  configgetautomation: "toolAutomationRead",
  configsetautomation: "toolAutomationWrite",
  calltool: "toolCall",
  searchtools: "toolSearchTools",
  getskillguide: "toolGuide",
  reportissue: "toolReport",
};

function toolToken(name: string): string {
  const last = name.split("__").pop() ?? name;
  return last.replace(/^ha_/i, "").replace(/^hass/i, "").replace(/_/g, "").toLowerCase();
}

export function toolGroup(name: string): ToolGroup {
  const value = name.toLowerCase();
  if (value.includes("ha-mcp-server-tool-search")) return "advanced";
  if (value.includes("calendar")) return "calendar";
  if (value.includes("todo")) return "todo";
  if (value.includes("media")) return "media";
  if (value.includes("datetime") || value.includes("__llm__")) return "time";
  if (value.includes("livecontext")) return "home";
  if (value.includes("broadcast") || value.includes("satellite")) return "announce";
  if (value.includes("intent")) return "control";
  return "other";
}

export function readableTool(name: string, t: (key: MessageKey) => string): string {
  const key = TOOL_LABEL[toolToken(name)];
  if (key) return t(key);
  const last = (name.split("__").pop() ?? name).replace(/^ha_/i, "").replace(/^hass/i, "");
  const spaced = last.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : name;
}


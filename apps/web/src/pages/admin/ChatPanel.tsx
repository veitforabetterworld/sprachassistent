import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Bot, Mic, Square, Volume2 } from "lucide-react";
import {
  VeitChat,
  VeitChatComposer,
  VeitChatEmpty,
  VeitChatMessage,
  VeitChatToolCalls,
  VeitChatTranscript,
  VeitChatTyping,
  type VeitChatRunMeta,
  type VeitChatToolCall,
} from "@veit/react-chat";
import { VeitAlert, VeitIconButton, VeitSpinner, VeitStatusBadge } from "@veit/react-controls";
import { adminApi, errorText, speakUrl, transcribe, type Device, type Message, type Run, type ToolCallMeta } from "../../api";
import { toWav16k } from "../../audio";
import { micErrorText } from "../../errors";
import { useI18n } from "../../i18n";
import { readableTool } from "../../tools";

type Turn = { id: string; user?: Message; calls: VeitChatToolCall[]; reply?: Message };
type Speech = { id: string; url: string | null; player: HTMLAudioElement | null };

/** A run belongs to the turn whose question it answered, started within a minute of it. */
const RUN_MATCH_MS = 60_000;

function parsed(value: string): unknown {
  const text = value.trim();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function toolBody(content: string): { name: string; body: string } {
  const start = content.match(/^\[tool_result name=(\S+) untrusted]\s*/);
  if (!start) return { name: "", body: content.trim() };
  let body = content.slice(start[0].length);
  const end = body.indexOf("[/tool_result]");
  if (end >= 0) body = body.slice(0, end);
  return { name: start[1], body: body.trim() };
}

function isErrorText(text: string): boolean {
  return /^\s*fehler/i.test(text) || /"error"\s*:/.test(text);
}

function callsOf(message: Message): ToolCallMeta[] {
  const calls = message.metadata?.tool_calls;
  return Array.isArray(calls) ? calls : [];
}

/** One user line, the tool calls that followed it, then the spoken answer. */
function groupTurns(messages: Message[], name: (raw: string) => string): Turn[] {
  const turns: Turn[] = [];
  let turn: Turn | null = null;
  let calls: ToolCallMeta[] = [];
  const push = () => {
    if (turn && (turn.user || turn.reply || turn.calls.length > 0)) turns.push(turn);
  };
  for (const message of messages) {
    if (message.role === "user") {
      push();
      calls = [];
      turn = { id: message.id, user: message, calls: [] };
      continue;
    }
    if (!turn) turn = { id: message.id, calls: [] };
    const next = callsOf(message);
    if (next.length > 0) calls = next;
    if (!message.content.trim() && next.length > 0) continue;
    if (message.role === "tool") {
      const result = toolBody(message.content);
      const call = calls.find((item) => item.id && item.id === message.metadata?.tool_call_id);
      turn.calls.push({
        id: message.id,
        name: name(message.metadata?.name || result.name || call?.name || ""),
        status: isErrorText(result.body) ? "error" : "ok",
        input: parsed(call?.arguments ?? ""),
        output: parsed(result.body),
      });
      continue;
    }
    if (message.role === "assistant" && message.content.trim()) turn.reply = message;
  }
  push();
  return turns;
}

/** Steps, tokens and time of the run that answered this turn (newest runs only, see the API). */
function runOf(turn: Turn, runs: Run[]): VeitChatRunMeta | null {
  const asked = turn.user;
  if (!asked) return null;
  const at = Date.parse(asked.created_at);
  let best: Run | null = null;
  for (const run of runs) {
    if (run.user_text.trim() !== asked.content.trim()) continue;
    const distance = Math.abs(Date.parse(run.started_at) - at);
    if (distance > RUN_MATCH_MS) continue;
    if (!best || distance < Math.abs(Date.parse(best.started_at) - at)) best = run;
  }
  if (!best) return null;
  const finished = best.finished_at ? Date.parse(best.finished_at) : NaN;
  return {
    steps: best.iterations,
    tokens: best.input_tokens + best.output_tokens,
    durationMs: Number.isFinite(finished) ? finished - Date.parse(best.started_at) : undefined,
  };
}

/** Chat with a chatbot: the same loop as the speaker, typed or spoken. Speech plays only from the speaker button. */
export function ChatPanel({ device, historyVersion = 0 }: { device: Device; historyVersion?: number }) {
  const { t, tf, locale } = useI18n();
  const deviceId = device.id;
  const [messages, setMessages] = useState<Message[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [playing, setPlaying] = useState<{ id: string; loading: boolean } | null>(null);
  const speech = useRef<Speech | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);

  const load = useCallback(async () => {
    const [memory, list] = await Promise.all([adminApi.memory(deviceId), adminApi.runs(deviceId).catch(() => ({ runs: [] }))]);
    setMessages(memory.messages);
    setRuns(list.runs);
  }, [deviceId]);

  useEffect(() => {
    load().catch((error: unknown) => setNotice(errorText(error)));
  }, [load, historyVersion]);

  /** At most one voice output: stops the current one (loading or playing) and frees its blob URL. */
  const stopAudio = useCallback(() => {
    const current = speech.current;
    speech.current = null;
    current?.player?.pause();
    if (current?.url) URL.revokeObjectURL(current.url);
    setPlaying(null);
  }, []);

  useEffect(() => stopAudio, [deviceId, stopAudio]);

  // Seconds counter while recording.
  const recordingActive = recording !== null;
  useEffect(() => {
    if (!recordingActive) return;
    const timer = window.setInterval(() => setRecording((seconds) => (seconds === null ? null : seconds + 1)), 1000);
    return () => window.clearInterval(timer);
  }, [recordingActive]);

  const send = async (value: string) => {
    if (!value || busy) return false;
    setBusy(true);
    setNotice(null);
    setMessages((current) => [...current, { id: "pending", role: "user", content: value, created_at: new Date().toISOString() }]);
    try {
      await adminApi.chat(deviceId, value);
      await load();
      return true;
    } catch (error) {
      setMessages((current) => current.filter((message) => message.id !== "pending"));
      setNotice(errorText(error));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const speak = async (message: Message) => {
    const current = speech.current;
    if (current?.id === message.id) {
      if (current.player) stopAudio();
      return;
    }
    stopAudio();
    setNotice(null);
    const entry: Speech = { id: message.id, url: null, player: null };
    speech.current = entry;
    setPlaying({ id: message.id, loading: true });
    try {
      const url = await speakUrl(deviceId, message.content);
      if (speech.current !== entry) {
        URL.revokeObjectURL(url);
        return;
      }
      entry.url = url;
      entry.player = new Audio(url);
      entry.player.onended = () => {
        if (speech.current === entry) stopAudio();
      };
      setPlaying({ id: message.id, loading: false });
      await entry.player.play();
    } catch (error) {
      if (speech.current !== entry) return;
      stopAudio();
      setNotice(errorText(error));
    }
  };

  const dictate = async () => {
    if (recorder.current && recorder.current.state === "recording") {
      recorder.current.stop();
      return;
    }
    setNotice(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const media = new MediaRecorder(stream);
      chunks.current = [];
      media.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.current.push(event.data);
      };
      media.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        setRecording(null);
        const blob = new Blob(chunks.current, { type: media.mimeType });
        void toWav16k(blob)
          .then((wav) => transcribe(wav))
          .then((heard) => {
            const value = heard.trim();
            if (!value) setNotice(t("chatNothingHeard"));
            else setText((current) => (current.trim() ? `${current.trim()} ${value}` : value));
          })
          .catch((error: unknown) => setNotice(errorText(error)));
      };
      recorder.current = media;
      media.start();
      setRecording(0);
    } catch (error) {
      setNotice(micErrorText(error));
    }
  };

  const speakButton = (message: Message) => {
    const mine = playing?.id === message.id;
    return (
      <VeitIconButton
        size="sm"
        variant="ghost"
        label={!mine ? t("chatSpeak") : playing.loading ? t("chatSpeakLoading") : t("chatStop")}
        disabled={mine && playing.loading}
        icon={!mine ? <Volume2 className="size-4" aria-hidden /> : playing.loading ? <VeitSpinner size="sm" /> : <Square className="size-4" aria-hidden />}
        onClick={() => void speak(message)}
      />
    );
  };

  const turns = groupTurns(
    messages.filter((message) => message.id !== "pending"),
    (raw) => readableTool(raw, t),
  );
  const pending = messages.find((message) => message.id === "pending");
  const items: ReactNode[] = [];
  for (const turn of turns) {
    if (turn.user) {
      items.push(
        <VeitChatMessage key={`${turn.id}-q`} role="user" time={turn.user.created_at}>
          {turn.user.content}
        </VeitChatMessage>,
      );
    }
    if (turn.calls.length > 0) items.push(<VeitChatToolCalls key={`${turn.id}-calls`} calls={turn.calls} run={runOf(turn, runs)} />);
    if (turn.reply) {
      items.push(
        <VeitChatMessage key={`${turn.id}-a`} role="assistant" time={turn.reply.created_at} actions={speakButton(turn.reply)}>
          {turn.reply.content}
        </VeitChatMessage>,
      );
    }
  }
  if (pending) {
    items.push(
      <VeitChatMessage key="pending" role="user" time={pending.created_at}>
        {pending.content}
      </VeitChatMessage>,
    );
  }
  if (busy) items.push(<VeitChatTyping key="typing" phrase={device.busy_phrase || undefined} stillPhrase={device.still_busy_phrase || undefined} />);
  if (notice) {
    items.push(
      <VeitAlert key="notice" plain>
        {notice}
      </VeitAlert>,
    );
  }

  return (
    <VeitChat locale={locale} ariaLabel={tf("chatWith", { name: device.name })}>
      <VeitChatTranscript empty={<VeitChatEmpty icon={<Bot className="size-10" aria-hidden />} title={t("chatTitle")} description={t("chatHint")} />}>
        {items}
      </VeitChatTranscript>
      <VeitChatComposer
        value={text}
        onValueChange={setText}
        onSend={send}
        busy={busy || recordingActive}
        placeholder={t("chatPlaceholder")}
        trailing={
          <>
            {recordingActive && <VeitStatusBadge variant="destructive">{tf("chatRecording", { seconds: recording })}</VeitStatusBadge>}
            <VeitIconButton
              variant={recordingActive ? "destructive" : "ghost"}
              label={recordingActive ? t("chatMicStop") : t("chatMic")}
              disabled={busy}
              icon={recordingActive ? <Square className="size-4" aria-hidden /> : <Mic className="size-5" aria-hidden />}
              onClick={() => void dictate()}
            />
          </>
        }
      />
    </VeitChat>
  );
}

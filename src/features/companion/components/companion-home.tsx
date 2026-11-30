"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Clock, Lock, Maximize2, MessageSquare, Mic, MicOff, Minimize2, Pencil, SendHorizontal, Square, Users, Volume2, VolumeX } from "lucide-react";
import { exitKidsMode, renameCompanion, setCompanionVoice, switchProfile } from "@/features/kids/actions";
import type { TutorEvent } from "@/features/tutor/prompt";
import { cn } from "@/lib/utils/cn";
import { cleanForSpeech, isValidCompanionName } from "../script";
import { cloudVoiceOf } from "../cloud-voices";
import { chooseVoice, isRecommendedVoice, listen, listeningSupported, loadVoices, primeSpeech, rankVoices, savedVoiceName, speak, speechSupported, stopSpeaking, voicesForGender, type VoiceOption } from "../voice";

type Status = "idle" | "speaking" | "listening" | "thinking" | "blocked";
type Mode = "companion" | "study";

interface Turn {
  role: "companion" | "child";
  text: string;
}

export interface CompanionHomeProps {
  childId: string;
  sessionKey: string;
  childName: string;
  avatar: string;
  clock: string;
  dayPart: string;
  companion: { name: string; voice: string | null; voiceGender: "female" | "male"; tagline: string; language: string };
  greeting: { title: string; subtitle: string; spoken: string };
  suggestions: string[];
  aiReady: boolean;
  /** Mood tiles and today's plan, rendered on the server. */
  children: ReactNode;
}

const MUTE_KEY = "alc-companion-muted";
const MUTE_EVENT = "alc-companion-muted-change";

// Browser-only facts read without an effect (the server renders the defaults).
const subscribeMuted = (cb: () => void) => {
  window.addEventListener(MUTE_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(MUTE_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
};
const readMuted = () => localStorage.getItem(MUTE_KEY) === "1";
const noSubscribe = () => () => {};

export function CompanionHome(props: CompanionHomeProps) {
  const { childName, companion, greeting } = props;
  const router = useRouter();

  const [status, setStatus] = useState<Status>("idle");
  const [live, setLive] = useState(false);
  const muted = useSyncExternalStore(subscribeMuted, readMuted, () => false);
  const [seconds, setSeconds] = useState(0);
  const [lastLine, setLastLine] = useState(greeting.spoken);
  const [interim, setInterim] = useState("");
  const [turns, setTurns] = useState<Turn[]>([{ role: "companion", text: greeting.spoken }]);
  const [showTranscript, setShowTranscript] = useState(false);
  const [input, setInput] = useState("");
  const [mode, setMode] = useState<Mode>("companion");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [name, setName] = useState(companion.name);
  const [renaming, setRenaming] = useState(false);
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [voicesReady, setVoicesReady] = useState(false);
  const [voiceName, setVoiceName] = useState<string | null>(companion.voice);
  const [voicePicker, setVoicePicker] = useState(false);
  const canListen = useSyncExternalStore(noSubscribe, listeningSupported, () => true);
  const [fullscreen, setFullscreen] = useState(false);

  const liveRef = useRef(false);
  const mutedRef = useRef(muted);
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);
  const stopListenRef = useRef<() => void>(() => {});
  const abortRef = useRef<AbortController | null>(null);
  const sendRef = useRef<(text: string) => void>(() => {});

  const lang = companion.language === "hi" ? "hi-IN" : "en-IN";

  // ---------------------------------------------------------------- voice out
  const say = useCallback(
    (text: string, after?: () => void) => {
      const spoken = cleanForSpeech(text);
      if (mutedRef.current || !speechSupported() || !spoken) {
        setStatus("idle");
        after?.();
        return;
      }
      // Don't listen while talking (and never hear ourselves).
      stopListenRef.current();
      let failed = false;
      speak(spoken, {
        voiceName,
        lang,
        onStart: () => setStatus("speaking"),
        onEnd: () => {
          // If the browser wouldn't play the voice, wait on the "Tap to hear" button instead.
          if (failed) return;
          setStatus((s) => (s === "speaking" || s === "thinking" ? "idle" : s));
          after?.();
        },
        onError: () => {
          failed = true;
          setStatus("blocked");
        },
      });
    },
    [voiceName, lang],
  );

  // ---------------------------------------------------------------- voice in
  // Browsers stop listening after a few seconds of silence. In a live session we
  // quietly start again (the child may be thinking), up to about a minute.
  const silentRounds = useRef(0);
  const startListening = useCallback(function listenNow(keepRound = false) {
    stopSpeaking();
    stopListenRef.current();
    setInterim("");
    if (!keepRound) silentRounds.current = 0;
    let heard = false;
    let cancelled = false;
    let fatal = false;
    const stop = listen({
      lang,
      onStart: () => setStatus("listening"),
      onInterim: (text) => setInterim(text),
      onFinal: (text) => {
        heard = true;
        setInterim("");
        sendRef.current(text);
      },
      onError: (error) => {
        if (error === "not-allowed" || error === "service-not-allowed") setNotice("Please allow the microphone so I can hear you (click the 🔒 or 🎤 icon in the address bar).");
        else if (error === "network") setNotice("I couldn't reach the speech service. You can type instead!");
        else if (error === "unsupported") setNotice("This browser can't listen. Try Chrome or Edge, or type to me!");
        if (error !== "no-speech" && error !== "aborted") fatal = true;
      },
      onEnd: () => {
        if (heard || cancelled) return;
        if (liveRef.current && !fatal && silentRounds.current < 10) {
          silentRounds.current++;
          setTimeout(() => {
            if (!cancelled && liveRef.current) listenNow(true);
          }, 250);
          return;
        }
        setStatus((s) => (s === "listening" ? "idle" : s));
        if (liveRef.current && !fatal) setNotice("Still there? Tap the microphone when you want to talk.");
      },
    });
    stopListenRef.current = () => {
      cancelled = true;
      stop();
    };
  }, [lang]);

  // ---------------------------------------------------------------- chat
  const send = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text) return;
      stopSpeaking();
      setNotice(null);
      setTurns((t) => [...t, { role: "child", text }]);
      setInput("");
      setStatus("thinking");

      if (!props.aiReady) {
        const reply = `I'd love to chat about that, ${childName}! I just need a grown-up to finish switching me on. Meanwhile, pick something fun below.`;
        setLastLine(reply);
        setTurns((t) => [...t, { role: "companion", text: reply }]);
        say(reply);
        return;
      }

      const controller = new AbortController();
      abortRef.current?.abort();
      abortRef.current = controller;
      let reply = "";
      try {
        const res = await fetch("/api/kids/tutor", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question: text, conversationId, mode: mode === "study" ? "tutor" : "companion" }),
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          if (res.status === 401) router.push("/kids");
          throw new Error(body?.error ?? "Oops, I couldn't answer just now.");
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.trim()) continue;
            const event = JSON.parse(line) as TutorEvent;
            if (event.type === "start") setConversationId(event.conversationId);
            else if (event.type === "text") {
              reply += event.text;
              setLastLine(reply);
            } else if (event.type === "done" && event.replaced) reply = event.replaced;
            else if (event.type === "error") throw new Error(event.message);
          }
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        reply = error instanceof Error ? error.message : "Oops, I couldn't answer just now.";
      }
      setLastLine(reply);
      setTurns((t) => [...t, { role: "companion", text: reply }]);
      // In a live session, listen again once the reply has been spoken.
      say(reply, () => {
        if (liveRef.current) startListening();
      });
    },
    [childName, conversationId, mode, props.aiReady, router, say, startListening],
  );
  useEffect(() => {
    sendRef.current = (text) => void send(text);
  }, [send]);

  // ---------------------------------------------------------------- lifecycle
  useEffect(() => {
    loadVoices().then((list) => {
      // Only voices of the gender the parent chose.
      setVoices(rankVoices(voicesForGender(list, companion.voiceGender), companion.language));
      setVoiceName((current) => chooseVoice(list, current, companion.language, companion.voiceGender)?.name ?? current);
      setVoicesReady(true);
    });
    return () => {
      stopSpeaking();
      stopListenRef.current();
      abortRef.current?.abort();
    };
  }, [companion.language, companion.voiceGender]);

  // Next.js keeps recently visited pages alive in the background. Leaving Kids
  // home ends any voice session, so coming back never shows a half-stopped one.
  useLayoutEffect(
    () => () => {
      liveRef.current = false;
      setLive(false);
      setInterim("");
      setStatus("idle");
      setNotice(null);
    },
    [],
  );

  // Greet once per sign-in, as soon as the voices are ready.
  const greetedRef = useRef(false);
  useEffect(() => {
    if (greetedRef.current || !voicesReady) return;
    const key = `alc-greeted-${props.childId}-${props.sessionKey}`;
    if (sessionStorage.getItem(key)) return;
    greetedRef.current = true;
    if (mutedRef.current) return;
    sessionStorage.setItem(key, "1");
    say(greeting.spoken);
  }, [voicesReady, props.childId, props.sessionKey, greeting.spoken, say]);

  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [live]);

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // ---------------------------------------------------------------- controls
  const startLive = () => {
    liveRef.current = true;
    setLive(true);
    setSeconds(0);
    if (canListen) startListening();
    else setNotice("This browser can't listen. Try Chrome or Edge, or type to me!");
  };
  const endLive = () => {
    liveRef.current = false;
    setLive(false);
    stopListenRef.current();
    stopSpeaking();
    abortRef.current?.abort();
    setInterim("");
    setStatus("idle");
  };
  const toggleMic = () => (status === "listening" ? (stopListenRef.current(), setStatus("idle")) : (setNotice(null), startListening()));
  const toggleMute = () => {
    const next = !muted;
    mutedRef.current = next;
    localStorage.setItem(MUTE_KEY, next ? "1" : "0");
    window.dispatchEvent(new Event(MUTE_EVENT));
    if (next) stopSpeaking();
  };
  const pickVoice = (v: VoiceOption) => {
    setVoiceName(v.name);
    setVoicePicker(false);
    void setCompanionVoice(savedVoiceName(v));
    speak(`Hi ${childName}! This is my new voice.`, { voiceName: v.name, lang });
  };
  const saveName = async (value: string) => {
    const clean = value.replace(/\s+/g, " ").trim();
    setRenaming(false);
    if (!clean || clean === name) return;
    if (!isValidCompanionName(clean)) return setNotice("Names can use letters only, up to 20.");
    const result = await renameCompanion(clean);
    if (result.ok) {
      setName(clean);
      say(`I love it! You can call me ${clean} now.`);
    } else setNotice(result.error ?? "Couldn't save that name.");
  };
  const toggleFullscreen = () => (document.fullscreenElement ? void document.exitFullscreen() : void document.documentElement.requestFullscreen?.());

  const statusLabel =
    status === "speaking" ? `${name} is talking…` : status === "listening" ? "Listening…" : status === "thinking" ? "Thinking…" : status === "blocked" ? "Tap to hear me" : live ? "Your turn" : "Ready to chat";
  const animating = status === "speaking" || status === "listening";
  const voiceLabel = cloudVoiceOf(voiceName) ? cloudVoiceOf(voiceName)!.name : voiceName ? voiceName.replace(/^(Microsoft|Google)\s+/, "").replace(/\s*\(.*\)$/, "").split(" - ")[0] : "Default";

  return (
    // Any tap unlocks the voice for replies that arrive later (Safari needs a tap first).
    <div className="flex min-h-screen flex-col" onPointerDownCapture={primeSpeech}>
      {/* Top bar */}
      <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-500 text-2xl shadow-sm" aria-hidden>
            {props.avatar}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="truncate font-bold">{childName}&apos;s Space</p>
              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-indigo-700">{name} active</span>
            </div>
            <p className="flex items-center gap-1 text-xs text-slate-500">
              <Users className="h-3 w-3" aria-hidden /> {props.clock} — {props.dayPart}
            </p>
          </div>
          <span className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 sm:inline-flex">
            <Clock className="h-3.5 w-3.5 text-emerald-600" aria-hidden /> {props.clock} — {props.dayPart}
          </span>
          <button type="button" onClick={toggleMute} className={cn("flex h-9 w-9 items-center justify-center rounded-full border", muted ? "border-slate-200 text-slate-400" : "border-indigo-200 bg-indigo-50 text-indigo-600")} aria-label={muted ? `Turn ${name}'s voice on` : `Mute ${name}`} title={muted ? "Voice off" : "Voice on"}>
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button type="button" onClick={toggleFullscreen} className="hidden h-9 w-9 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 sm:flex" aria-label={fullscreen ? "Exit full screen" : "Full screen"}>
            {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
          <form action={switchProfile}>
            <button type="submit" className="rounded-full px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100">Switch</button>
          </form>
          <form action={exitKidsMode}>
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              <Lock className="h-3.5 w-3.5" /> Parent Access
            </button>
          </form>
        </div>
        <div className="h-1 bg-gradient-to-r from-indigo-600 via-violet-500 to-fuchsia-500" />
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:py-8">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{greeting.title}</h1>
            <p className="text-sm text-slate-500">{greeting.subtitle}</p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold shadow-sm">
            <Clock className="h-4 w-4 text-slate-500" aria-hidden /> {props.clock.replace(/^0/, "")}
          </span>
        </div>

        {/* Companion card */}
        <section className="rounded-3xl border border-slate-200/80 bg-white shadow-[0_8px_30px_-12px_rgba(79,70,229,0.25)]">
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-4">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-2xl shadow-md" aria-hidden>🤖</span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                {renaming ? (
                  <input
                    autoFocus
                    defaultValue={name}
                    maxLength={20}
                    aria-label="Companion name"
                    className="w-36 rounded-lg border border-indigo-300 px-2 py-0.5 font-bold outline-none focus:ring-2 focus:ring-indigo-200"
                    onBlur={(e) => void saveName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void saveName(e.currentTarget.value);
                      if (e.key === "Escape") setRenaming(false);
                    }}
                  />
                ) : (
                  <button type="button" onClick={() => setRenaming(true)} className="group inline-flex items-center gap-1 font-bold" title="Rename your companion">
                    {name} <Pencil className="h-3 w-3 text-slate-400 group-hover:text-indigo-600" aria-hidden />
                  </button>
                )}
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                  <Volume2 className="h-3 w-3" aria-hidden /> Voice: {voiceLabel}
                  <button type="button" onClick={() => setVoicePicker((v) => !v)} className="ml-1 underline underline-offset-2">Change</button>
                </span>
              </div>
              <p className="text-xs text-slate-500">{companion.tagline}</p>
            </div>
            <div className="relative flex items-center gap-2">
              <button type="button" onClick={() => setVoicePicker((v) => !v)} className="hidden items-center gap-1.5 rounded-full border border-indigo-100 bg-indigo-50/60 px-3 py-1.5 text-xs font-semibold text-indigo-700 sm:inline-flex">
                <Volume2 className="h-3.5 w-3.5" aria-hidden /> Change Voice
              </button>
              <label className="relative">
                <span className="sr-only">Mode</span>
                <select
                  value={mode}
                  onChange={(e) => {
                    setMode(e.target.value as Mode);
                    setConversationId(null);
                  }}
                  className="appearance-none rounded-full border border-slate-200 bg-white py-1.5 pl-3 pr-8 text-xs font-semibold text-slate-700"
                >
                  <option value="companion">Companion</option>
                  <option value="study">Study buddy</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
              </label>
              {voicePicker ? (
                <div className="absolute right-0 top-10 z-30 max-h-72 w-72 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
                  <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Pick {name}&apos;s voice</p>
                  <p className="px-2 pb-2 text-[11px] leading-snug text-slate-500">✨ = natural AI voices that sound like a real friend. ⭐ = the best voices on this device.</p>
                  {voices.length ? (
                    voices.map((v) => (
                      <button
                        key={v.name}
                        type="button"
                        onClick={() => pickVoice(v)}
                        className={cn("flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-left text-sm hover:bg-indigo-50", v.name === voiceName && "bg-indigo-50 font-semibold text-indigo-700")}
                      >
                        <span className="truncate">
                          {v.cloud ? "✨ " : isRecommendedVoice(v) ? "⭐ " : ""}
                          {v.label ?? v.name}
                        </span>
                        <span className="ml-2 shrink-0 text-[10px] text-slate-400">{v.cloud ? "Natural" : v.lang}</span>
                      </button>
                    ))
                  ) : (
                    <p className="px-2 py-2 text-sm text-slate-500">No voices found in this browser.</p>
                  )}
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col items-center gap-4 px-5 py-8 text-center">
            <div className="flex items-center gap-2">
              <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold", status === "listening" ? "bg-rose-50 text-rose-700" : status === "speaking" ? "bg-indigo-50 text-indigo-700" : "bg-slate-100 text-slate-600")}>
                <span className={cn("h-2 w-2 rounded-full", status === "listening" ? "animate-pulse bg-rose-500" : status === "speaking" ? "animate-pulse bg-indigo-500" : "bg-slate-400")} />
                {statusLabel}
              </span>
              {live ? <span className="rounded-full bg-slate-100 px-2.5 py-1 font-mono text-xs font-semibold text-slate-600">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span> : null}
            </div>

            <div className="flex h-12 items-end gap-1.5" aria-hidden>
              {Array.from({ length: 13 }).map((_, i) => (
                <span
                  key={i}
                  className={cn("w-2 rounded-full", animating ? (status === "listening" ? "animate-wave bg-rose-400" : "animate-wave bg-indigo-400") : "bg-slate-200")}
                  style={animating ? { height: `${18 + ((i * 37) % 30)}px`, animationDelay: `${(i % 6) * 0.11}s` } : { height: "8px" }}
                />
              ))}
            </div>

            <p className="max-w-2xl text-lg font-medium leading-relaxed text-slate-800 sm:text-xl">
              {interim ? <span className="text-slate-400">“{interim}”</span> : <>&ldquo;{cleanForSpeech(lastLine) || "…"}&rdquo;</>}
            </p>

            {status === "blocked" ? (
              <button
                type="button"
                onClick={() => {
                  primeSpeech();
                  say(lastLine, () => {
                    if (liveRef.current) startListening();
                  });
                }}
                className="inline-flex items-center gap-2 rounded-full bg-indigo-600 px-6 py-3 font-semibold text-white shadow-md hover:bg-indigo-700">
                <Volume2 className="h-5 w-5" /> Tap to hear {name}
              </button>
            ) : live ? (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={toggleMic}
                  disabled={!canListen || status === "thinking"}
                  className={cn("flex h-11 w-11 items-center justify-center rounded-full border shadow-sm", status === "listening" ? "border-rose-200 bg-rose-50 text-rose-600" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50")}
                  aria-label={status === "listening" ? "Stop listening" : "Talk"}
                >
                  {status === "listening" ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
                </button>
                <button type="button" onClick={endLive} className="inline-flex items-center gap-2 rounded-full bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white shadow-md hover:bg-slate-800">
                  <Square className="h-3.5 w-3.5 fill-rose-400 text-rose-400" /> End Voice
                </button>
              </div>
            ) : (
              <button type="button" data-tour="echo-voice" onClick={startLive} className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-indigo-600 to-violet-600 px-6 py-3 font-semibold text-white shadow-lg shadow-indigo-200 hover:from-indigo-700 hover:to-violet-700">
                <Mic className="h-5 w-5" /> Start Live Audio Session
              </button>
            )}

            {notice ? <p className="max-w-md rounded-2xl bg-amber-50 px-4 py-2 text-sm text-amber-900">{notice}</p> : null}

            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Suggested replies</p>
              <div className="flex flex-wrap justify-center gap-2">
                {props.suggestions.map((s) => (
                  <button key={s} type="button" onClick={() => void send(s)} disabled={status === "thinking"} className="rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-sm font-medium shadow-sm hover:border-indigo-200 hover:bg-indigo-50 disabled:opacity-50">
                    {s}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <form
            className="flex items-center gap-2 border-t border-slate-100 px-4 py-3"
            onSubmit={(e) => {
              e.preventDefault();
              void send(input);
            }}
          >
            <label htmlFor="companion-input" className="sr-only">Message {name}</label>
            <input
              id="companion-input"
              data-tour="echo-type"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              maxLength={1000}
              placeholder={`Ask ${name} anything or type here…`}
              className="h-11 flex-1 rounded-2xl border border-slate-200 bg-slate-50/60 px-4 text-sm outline-none focus:border-indigo-300 focus:bg-white focus:ring-4 focus:ring-indigo-100"
            />
            <button type="submit" disabled={!input.trim() || status === "thinking"} className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-500 text-white hover:bg-indigo-600 disabled:bg-indigo-200" aria-label="Send">
              <SendHorizontal className="h-4 w-4" />
            </button>
          </form>
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 pb-4 text-xs text-slate-500">
            <button type="button" onClick={() => setShowTranscript((v) => !v)} className="inline-flex items-center gap-1.5 font-medium hover:text-slate-700">
              <MessageSquare className="h-3.5 w-3.5" /> Session Transcript ({turns.length} {turns.length === 1 ? "turn" : "turns"})
              <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", showTranscript && "rotate-180")} />
            </button>
            <span>Free browser voice{canListen ? "" : " · type to chat in this browser"}</span>
          </div>
          {showTranscript ? (
            <ol className="mx-5 mb-5 flex max-h-64 flex-col gap-2 overflow-y-auto rounded-2xl bg-slate-50 p-3 text-sm">
              {turns.map((t, i) => (
                <li key={i} className={cn("max-w-[85%] rounded-2xl px-3 py-2", t.role === "child" ? "self-end bg-indigo-600 text-white" : "self-start bg-white text-slate-800 shadow-sm")}>
                  <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide opacity-70">{t.role === "child" ? childName : name}</span>
                  {cleanForSpeech(t.text)}
                </li>
              ))}
            </ol>
          ) : null}
        </section>

        {props.children}
      </main>

      <footer className="border-t border-slate-200/70 bg-white/60 py-4 text-center text-xs text-slate-500">
        AI Learning Companion · Freedom within parent-defined boundaries
      </footer>
    </div>
  );
}

"use client";

import { useEffect, useRef } from "react";

export type UsageModule = "home" | "chat" | "study" | "quiz" | "watch" | "move" | "test" | "draw" | "practice" | "game";
export interface UsageDetail {
  chapterId?: string;
  chapter?: string;
  subject?: string;
  mode?: string;
  pages?: number[];
}

const STEP_SECONDS = 15;

/**
 * Reports how long this Kids-mode page is on screen (for the parent dashboard).
 * Time only counts while the tab is visible; renders nothing.
 */
export function UsageTracker({ module, detail }: { module: UsageModule; detail?: UsageDetail }) {
  const visit = useRef<string | null>(null);
  const latest = useRef(detail);
  const pending = useRef(0);
  useEffect(() => {
    latest.current = detail;
  }, [detail]);

  useEffect(() => {
    visit.current = crypto.randomUUID();
    let last = Date.now();
    const send = (beacon = false) => {
      const seconds = Math.min(60, pending.current);
      pending.current = 0;
      if (!visit.current || (seconds === 0 && !latest.current)) return;
      const payload = JSON.stringify({ id: visit.current, module, seconds, detail: latest.current });
      if (beacon && navigator.sendBeacon) navigator.sendBeacon("/api/kids/usage", new Blob([payload], { type: "application/json" }));
      else void fetch("/api/kids/usage", { method: "POST", headers: { "Content-Type": "application/json" }, body: payload, keepalive: true }).catch(() => {});
    };
    const tick = () => {
      const now = Date.now();
      if (document.visibilityState === "visible") pending.current += Math.round((now - last) / 1000);
      last = now;
    };
    const timer = setInterval(() => {
      tick();
      send();
    }, STEP_SECONDS * 1000);
    const onHide = () => {
      tick();
      if (document.visibilityState === "hidden") send(true);
    };
    const onLeave = () => {
      tick();
      send(true);
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onLeave);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onLeave);
      onLeave();
    };
  }, [module]);

  return null;
}

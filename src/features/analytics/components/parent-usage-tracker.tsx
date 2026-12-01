"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { parentSection } from "../stats";

const STEP_SECONDS = 15;

/** Counts a parent's on-screen time per section (no content), for the admin analytics. Renders nothing. */
export function ParentUsageTracker() {
  const section = parentSection(usePathname());
  useEffect(() => {
    const id = crypto.randomUUID();
    let last = Date.now();
    let pending = 0;
    const send = (beacon = false) => {
      const seconds = Math.min(60, pending);
      pending = 0;
      if (!seconds) return;
      const payload = JSON.stringify({ id, section, seconds });
      if (beacon && navigator.sendBeacon) navigator.sendBeacon("/api/usage/parent", new Blob([payload], { type: "application/json" }));
      else void fetch("/api/usage/parent", { method: "POST", headers: { "Content-Type": "application/json" }, body: payload, keepalive: true }).catch(() => {});
    };
    const tick = () => {
      const now = Date.now();
      if (document.visibilityState === "visible") pending += Math.round((now - last) / 1000);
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
  }, [section]);
  return null;
}

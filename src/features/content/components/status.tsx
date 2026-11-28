"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { STAGE_LABELS } from "../stages";

const STATUS: Record<string, { label: string; tone: "success" | "warning" | "danger" | "neutral" | "brand" }> = {
  ready: { label: "Live", tone: "success" },
  processing: { label: "Processing", tone: "brand" },
  pending: { label: "Queued", tone: "warning" },
  failed: { label: "Failed", tone: "danger" },
  archived: { label: "Archived", tone: "neutral" },
};

export function StatusBadge({ status, stage }: { status: string; stage?: string | null }) {
  const s = STATUS[status] ?? { label: status, tone: "neutral" as const };
  const label = status === "processing" && stage ? STAGE_LABELS[stage] ?? s.label : s.label;
  return (
    <Badge tone={s.tone} className="whitespace-nowrap">
      {status === "processing" ? <span className="mr-1.5 h-1.5 w-1.5 animate-pulse rounded-full bg-current" aria-hidden /> : null}
      {label}
    </Badge>
  );
}

/** Re-renders the server page every few seconds while something is processing. */
export function AutoRefresh({ active, intervalMs = 4000 }: { active: boolean; intervalMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => router.refresh(), intervalMs);
    return () => window.clearInterval(id);
  }, [active, intervalMs, router]);
  return active ? (
    <p className="text-xs text-muted-foreground" aria-live="polite">
      Updating automatically while processing…
    </p>
  ) : null;
}

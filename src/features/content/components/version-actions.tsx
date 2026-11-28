"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Download, RotateCcw, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { getOriginalDownloadUrl, makeVersionCurrent, retryContentVersion, setDocumentArchived } from "../actions";

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      setError(null);
      const result = await fn();
      if (!result.ok) setError(result.error ?? "Something went wrong.");
      else router.refresh();
    });
  return { pending, error, run };
}

export function VersionActions({
  documentId,
  versionId,
  status,
  isCurrent,
  canRetry,
}: {
  documentId: string;
  versionId: string;
  status: string;
  isCurrent: boolean;
  canRetry: boolean;
}) {
  const { pending, error, run } = useAction();
  const [downloading, startDownload] = useTransition();

  return (
    <div className="flex flex-wrap items-center gap-2">
      {status === "ready" && !isCurrent ? (
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => makeVersionCurrent(documentId, versionId))}>
          {pending ? <Spinner className="h-3.5 w-3.5" /> : <Star className="h-3.5 w-3.5" />} Make current
        </Button>
      ) : null}
      {canRetry ? (
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => retryContentVersion(versionId))}>
          {pending ? <Spinner className="h-3.5 w-3.5" /> : <RotateCcw className="h-3.5 w-3.5" />} Retry
        </Button>
      ) : null}
      <Button
        size="sm"
        variant="ghost"
        disabled={downloading}
        onClick={() =>
          startDownload(async () => {
            const result = await getOriginalDownloadUrl(versionId);
            if (result.ok) window.location.assign(result.url);
          })
        }
      >
        {downloading ? <Spinner className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />} Original
      </Button>
      {error ? <span className="text-xs text-red-600 dark:text-red-400">{error}</span> : null}
    </div>
  );
}

export function ArchiveButton({ documentId, archived }: { documentId: string; archived: boolean }) {
  const { pending, error, run } = useAction();
  return (
    <div className="flex items-center gap-2">
      <Button variant="secondary" disabled={pending} onClick={() => run(() => setDocumentArchived(documentId, !archived))}>
        {pending ? <Spinner className="h-4 w-4" /> : archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
        {archived ? "Restore" : "Archive"}
      </Button>
      {error ? <span className="text-xs text-red-600 dark:text-red-400">{error}</span> : null}
    </div>
  );
}

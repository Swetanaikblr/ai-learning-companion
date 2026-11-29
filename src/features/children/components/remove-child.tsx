"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw, Trash2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { removeChild, restoreChild } from "../actions";

/** "Remove profile" on a child's page: a soft delete, confirmed by typing the child's name. */
export function RemoveChild({ childId, firstName }: { childId: string; firstName: string }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) {
    return (
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)} className="text-red-600 hover:bg-red-50 hover:text-red-700">
        <Trash2 className="h-4 w-4" /> Remove {firstName}&apos;s profile
      </Button>
    );
  }
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50/60 p-4 text-sm dark:border-red-900 dark:bg-red-950/30">
      <p className="font-medium">Remove {firstName}&apos;s profile?</p>
      <p className="text-muted-foreground">
        {firstName} will disappear from your family page and from Kids mode, and will be signed out. Nothing is deleted: their learning history, drawings, notes and tests are kept, and you can restore the profile any time from your family page.
      </p>
      <label className="flex flex-col gap-1">
        Type <b>{firstName}</b> to confirm
        <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" disabled={pending} />
      </label>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="flex gap-2">
        <Button
          variant="danger"
          disabled={pending || name.trim().toLowerCase() !== firstName.trim().toLowerCase()}
          onClick={() =>
            start(async () => {
              const res = await removeChild(childId, name);
              if (res && "error" in res && res.error) setError(res.error);
            })
          }
        >
          Remove profile
        </Button>
        <Button variant="ghost" disabled={pending} onClick={() => (setOpen(false), setName(""), setError(null))}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** A removed profile on the family page, with Restore. */
export function RestoreChild({ childId, name, removedOn }: { childId: string; name: string; removedOn: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm">
      <span className="flex-1">
        <b>{name}</b> <span className="text-muted-foreground">· removed {removedOn}</span>
      </span>
      {error ? <span className="text-xs text-red-600">{error}</span> : null}
      <Button
        variant="secondary"
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await restoreChild(childId);
            if (res && "error" in res && res.error) setError(res.error);
            else router.refresh();
          })
        }
      >
        <RotateCcw className="h-4 w-4" /> Restore
      </Button>
    </li>
  );
}

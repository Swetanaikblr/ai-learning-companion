"use client";

import { useState } from "react";

/** Shows every "How it works" card, the tours and the getting-started checklist again on this device. */
export function ResetGuides() {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        for (const key of Object.keys(localStorage)) if (/^alc-(intro|tour)-|^alc-getting-started-hidden$/.test(key)) localStorage.removeItem(key);
        window.dispatchEvent(new Event("alc-guide-change"));
        setDone(true);
      }}
      className="rounded-full border border-border px-4 py-2 text-sm font-medium hover:bg-muted"
    >
      {done ? "✓ All guides will show again" : "Show all guides and tours again"}
    </button>
  );
}

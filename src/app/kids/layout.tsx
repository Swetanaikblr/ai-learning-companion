import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { BreakReminders } from "@/features/kids/components/break-reminders";
import { ExamAlarm } from "@/features/tests/components/exam-alarm";

export const metadata: Metadata = { title: "Kids mode", robots: { index: false } };

export default function KidsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="kids-light min-h-screen bg-gradient-to-b from-[#f7f7fd] via-[#f5f6fb] to-[#eef1fb] text-slate-900">
      {children}
      {/* Rings when a scheduled exam is due (reads the current path, so it streams in). */}
      <Suspense>
        <ExamAlarm />
        <BreakReminders />
      </Suspense>
    </div>
  );
}

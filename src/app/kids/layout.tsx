import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "Kids mode", robots: { index: false } };

export default function KidsLayout({ children }: { children: ReactNode }) {
  return <div className="kids-light min-h-screen bg-gradient-to-b from-[#f7f7fd] via-[#f5f6fb] to-[#eef1fb] text-slate-900">{children}</div>;
}

import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/app-shell";

// Each admin page checks admin rights itself (requireAdmin); the proxy only
// ensures the visitor is signed in.
export default function AdminLayout({ children }: { children: ReactNode }) {
  return <AppShell variant="admin">{children}</AppShell>;
}

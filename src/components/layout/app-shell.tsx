"use client";

import { Suspense, useEffect, useState, type ReactNode } from "react";
import { ParentUsageTracker } from "@/features/analytics/components/parent-usage-tracker";
import { LogOut, Menu, X } from "lucide-react";
import { signOut } from "@/features/auth/actions";
import { Button } from "@/components/ui/button";
import { shellNavigation, type ShellVariant } from "@/config/navigation";
import { cn } from "@/lib/utils/cn";
import { Logo } from "./logo";
import { SidebarNav } from "./sidebar-nav";

/**
 * Responsive application shell: fixed sidebar on large screens,
 * slide-over drawer with a top bar on small screens.
 */
export function AppShell({ children, variant = "parent" }: { children: ReactNode; variant?: ShellVariant }) {
  const [open, setOpen] = useState(false);
  const home = shellNavigation[variant].home;

  // Close on Escape. (Nav links close the drawer themselves via onNavigate.)
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="flex min-h-screen">
      {/* Time per section for the admin analytics (no content). Reads the path, so it streams in. */}
      {variant === "parent" ? (
        <Suspense>
          <ParentUsageTracker />
        </Suspense>
      ) : null}
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-border bg-surface lg:flex">
        <div className="flex h-16 items-center px-5">
          <Logo href={home} />
        </div>
        <div className="flex-1 px-3 py-4">
          <SidebarNav variant={variant} />
        </div>
        <form action={signOut} className="border-t border-border px-3 py-4">
          <Button type="submit" variant="ghost" className="w-full justify-start text-muted-foreground">
            <LogOut className="h-4 w-4" /> Sign out
          </Button>
        </form>
      </aside>

      {/* Mobile drawer */}
      <div
        className={cn("fixed inset-0 z-40 bg-black/40 transition-opacity lg:hidden", open ? "opacity-100" : "pointer-events-none opacity-0")}
        onClick={() => setOpen(false)}
        aria-hidden
      />
      <aside
        id="mobile-nav"
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-border bg-surface transition-transform lg:hidden",
          open ? "translate-x-0" : "-translate-x-full",
        )}
        aria-hidden={!open}
        inert={!open}
      >
        <div className="flex h-16 items-center justify-between px-5">
          <Logo href={home} />
          <Button variant="ghost" size="icon" onClick={() => setOpen(false)} aria-label="Close menu">
            <X className="h-5 w-5" />
          </Button>
        </div>
        <div className="flex-1 px-3 py-4">
          <SidebarNav variant={variant} onNavigate={() => setOpen(false)} />
        </div>
        <form action={signOut} className="border-t border-border px-3 py-4">
          <Button type="submit" variant="ghost" className="w-full justify-start text-muted-foreground">
            <LogOut className="h-4 w-4" /> Sign out
          </Button>
        </form>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-background/80 px-4 backdrop-blur sm:px-6 lg:hidden">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setOpen(true)}
            aria-label="Open menu"
            aria-expanded={open}
            aria-controls="mobile-nav"
          >
            <Menu className="h-5 w-5" />
          </Button>
          <Logo href={home} />
        </header>
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-10">{children}</main>
      </div>
    </div>
  );
}

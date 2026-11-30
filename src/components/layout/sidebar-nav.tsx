"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { shellNavigation, type ShellVariant } from "@/config/navigation";
import { cn } from "@/lib/utils/cn";

interface NavProps {
  onNavigate?: () => void;
  variant?: ShellVariant;
}

function NavList({ pathname, onNavigate, variant = "parent" }: NavProps & { pathname: string | null }) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {shellNavigation[variant].items.map((item) => {
        const active =
          pathname !== null &&
          (item.match
            ? item.match.test(pathname)
            : pathname === item.href ||
              (!item.exact && pathname.startsWith(`${item.href}/`)) ||
              (item.exact && pathname.startsWith(`${item.href}/`) && !shellNavigation[variant].items.some((other) => other !== item && pathname.startsWith(other.href))));
        return (
          <Link
            key={item.href}
            href={item.href}
            data-tour={`nav${item.href.replace(/\//g, "-")}`}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              active
                ? "bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-200"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <item.icon className="h-4 w-4" aria-hidden />
            {item.title}
          </Link>
        );
      })}
    </nav>
  );
}

function ActiveNavList(props: NavProps) {
  return <NavList {...props} pathname={usePathname()} />;
}

/** Links render immediately; the active-page highlight streams in (pathname is request data). */
export function SidebarNav(props: NavProps) {
  return (
    <Suspense fallback={<NavList {...props} pathname={null} />}>
      <ActiveNavList {...props} />
    </Suspense>
  );
}

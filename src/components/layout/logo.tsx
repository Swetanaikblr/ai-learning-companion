import Link from "next/link";
import { GraduationCap } from "lucide-react";
import { siteConfig } from "@/config/site";
import { cn } from "@/lib/utils/cn";

export function Logo({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={cn("flex min-w-0 items-center gap-2 font-semibold text-foreground", className)}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-white">
        <GraduationCap className="h-5 w-5" aria-hidden />
      </span>
      <span className="truncate">{siteConfig.name}</span>
    </Link>
  );
}

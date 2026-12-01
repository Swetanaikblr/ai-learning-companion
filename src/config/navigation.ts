import { BarChart3, ClipboardList, FileText, Film, LifeBuoy, SlidersHorizontal, LayoutDashboard, Library, PlayCircle, Search, Settings, Upload, UserPlus, type LucideIcon } from "lucide-react";

export interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
  /** Highlight only on this exact path (not its sub-pages). */
  exact?: boolean;
  /** Highlight on any path this matches (instead of the href rules). */
  match?: RegExp;
}

/** Primary navigation for the parent application shell. */
export const appNavigation: NavItem[] = [
  // Family: the overview and each child's profile page.
  { title: "Family", href: "/dashboard", icon: LayoutDashboard, match: /^\/(dashboard|children\/(?!new)[^/]+\/?$)/ },
  // These open the child's page directly (or ask which child, with several).
  { title: "Learning dashboard", href: "/progress", icon: BarChart3, match: /^\/(progress|children\/[^/]+\/progress)(\/|$)/ },
  { title: "Tests", href: "/tests", icon: ClipboardList, match: /^\/(tests|children\/[^/]+\/tests)(\/|$)/ },
  { title: "Videos", href: "/videos", icon: Film, match: /^\/(videos|children\/[^/]+\/videos)(\/|$)/ },
  { title: "Study materials", href: "/materials", icon: FileText, match: /^\/(materials|children\/[^/]+\/materials)(\/|$)/ },
  { title: "Apps & limits", href: "/apps", icon: SlidersHorizontal, match: /^\/(apps|children\/[^/]+\/apps)(\/|$)/ },
  { title: "Add child", href: "/children/new", icon: UserPlus },
  { title: "Settings", href: "/settings", icon: Settings },
  { title: "Help & guide", href: "/help", icon: LifeBuoy },
];

/** Navigation for the platform admin area (content repository). */
export const adminNavigation: NavItem[] = [
  { title: "Content library", href: "/admin/content", icon: Library, exact: true },
  { title: "Upload content", href: "/admin/content/upload", icon: Upload },
  { title: "Videos", href: "/admin/content/videos", icon: PlayCircle },
  { title: "Retrieval test", href: "/admin/content/search", icon: Search },
  { title: "Analytics", href: "/admin/analytics", icon: BarChart3 },
];

export type ShellVariant = "parent" | "admin";
export const shellNavigation: Record<ShellVariant, { items: NavItem[]; home: string }> = {
  parent: { items: appNavigation, home: "/dashboard" },
  admin: { items: adminNavigation, home: "/admin/content" },
};

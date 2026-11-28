import { BookOpen, LayoutDashboard, Library, PlayCircle, Search, Settings, Upload, UserPlus, type LucideIcon } from "lucide-react";

export interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
  /** Highlight only on this exact path (not its sub-pages). */
  exact?: boolean;
}

/** Primary navigation for the parent application shell. */
export const appNavigation: NavItem[] = [
  { title: "Family", href: "/dashboard", icon: LayoutDashboard },
  { title: "Add child", href: "/children/new", icon: UserPlus },
  { title: "Learn", href: "/learn", icon: BookOpen },
  { title: "Settings", href: "/settings", icon: Settings },
];

/** Navigation for the platform admin area (content repository). */
export const adminNavigation: NavItem[] = [
  { title: "Content library", href: "/admin/content", icon: Library, exact: true },
  { title: "Upload content", href: "/admin/content/upload", icon: Upload },
  { title: "Videos", href: "/admin/content/videos", icon: PlayCircle },
  { title: "Retrieval test", href: "/admin/content/search", icon: Search },
];

export type ShellVariant = "parent" | "admin";
export const shellNavigation: Record<ShellVariant, { items: NavItem[]; home: string }> = {
  parent: { items: appNavigation, home: "/dashboard" },
  admin: { items: adminNavigation, home: "/admin/content" },
};

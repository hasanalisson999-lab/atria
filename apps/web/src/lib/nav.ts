import { Compass, FlaskConical, LayoutGrid, Radar, Settings2, Store, type LucideIcon } from "@/components/icons";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** The section's colour, shared by its row, its label and its blocks. */
  tone: "yellow" | "pink" | "red" | "blue" | "green" | "stone";
  /** Phase in which the page gets real functionality. */
  phase: number;
  shortcut?: string;
}

export interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    id: "research",
    label: "Research",
    items: [
      { href: "/discover", label: "Discover", icon: Compass, tone: "yellow", phase: 1, shortcut: "G D" },
      { href: "/brands", label: "Brands", icon: Store, tone: "pink", phase: 1, shortcut: "G B" },
      { href: "/tracking", label: "Tracking", icon: Radar, tone: "red", phase: 1, shortcut: "G T" },
    ],
  },
  {
    id: "create",
    label: "Create",
    items: [
      { href: "/boards", label: "Boards", icon: LayoutGrid, tone: "blue", phase: 2 },
      { href: "/lab", label: "Brand Lab", icon: FlaskConical, tone: "green", phase: 4 },
    ],
  },
];

export const NAV: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

export const NAV_FOOTER: NavItem[] = [{ href: "/settings", label: "Settings", icon: Settings2, tone: "stone", phase: 0, shortcut: "G S" }];

/** Phase we're currently building — pages for later phases show a roadmap state. */
export const CURRENT_PHASE = 4;

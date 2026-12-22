"use client";

import { useUrlState } from "@/lib/url-state";
import { cn } from "@/lib/utils";
import { LayoutGrid, ChartNoAxesCombined, Quote, MessageSquare, Tag, Package, Globe, UsersRound } from "lucide-react";
const icons: Record<string, React.ElementType> = {ads:LayoutGrid, overview:ChartNoAxesCombined, hooks:Quote, messaging:MessageSquare, offers:Tag, products:Package, landing:Globe, creators:UsersRound};

export interface ProfileTab {
  id: string;
  label: string;
  count?: number;
  content: React.ReactNode;
}

/** Tracking-matched pill tab switcher for Brand Profile pages. */
export function ProfileTabs({ tabs }: { tabs: ProfileTab[] }) {
  const [active, setActive] = useUrlState("tab", tabs[0]?.id ?? "", tabs.map((t) => t.id));
  const current = tabs.find((t) => t.id === active) ?? tabs[0];

  return (
    <div className="flex flex-col gap-6">
      <div className="gl-tab-wrap sticky top-16 z-20">
        <nav
          className="gl-tabs"
          role="tablist"
        >
          {tabs.map((t) => {
            const isSelected = t.id === active;
            const Icon = icons[t.id] ?? LayoutGrid;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => {
                  setActive(t.id);
                  window.scrollTo({ top: Math.min(window.scrollY, 320), behavior: "smooth" });
                }}
                className={cn(
                  "gl-tab", isSelected && "gl-tab-active",
                )}
              >
                <Icon className="size-4 shrink-0" /><span>{t.label}</span>
                {t.count !== undefined && (
                  <span
                    className={cn(
                      "gl-tab-count",
                    )}
                  >
                    {t.count.toLocaleString()}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div key={current?.id} className="gl-current-tab animate-enter">
        {current?.content}
      </div>
    </div>
  );
}

"use client";

import { useUrlState } from "@/lib/url-state";
import { cn } from "@/lib/utils";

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
      <div className="pointer-events-none sticky top-(--sticky-top) z-20 -mx-1 flex justify-center px-1 py-2">
        <nav
          className="pointer-events-auto flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-surface p-1.5 shadow-[0_6px_20px_-8px_rgba(15,23,42,0.14)] [scrollbar-width:none] dark:bg-card [&::-webkit-scrollbar]:hidden"
          role="tablist"
        >
          {tabs.map((t) => {
            const isSelected = t.id === active;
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
                  "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-all",
                  isSelected
                    ? "bg-card font-semibold text-foreground shadow-xs dark:bg-surface-2"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span>{t.label}</span>
                {t.count !== undefined && (
                  <span
                    className={cn(
                      "rounded-md px-1.5 py-0.5 text-xs tabular-nums",
                      isSelected
                        ? "bg-surface text-foreground dark:bg-white/[0.1]"
                        : "bg-black/[0.05] text-muted-foreground dark:bg-white/[0.06]",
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

      <div key={current?.id} className="animate-enter">
        {current?.content}
      </div>
    </div>
  );
}

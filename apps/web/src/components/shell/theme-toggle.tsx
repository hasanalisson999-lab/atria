"use client";

import { Monitor, Moon, Sun } from "@/components/icons";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";

const OPTIONS = [
  { value: "light", icon: Sun, label: "Light" },
  { value: "dark", icon: Moon, label: "Dark" },
  { value: "system", icon: Monitor, label: "System" },
] as const;

const useMounted = () =>
  useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

/** Light / dark / system switch with a sliding tile. `compact` is one button that steps through them, for the folded sidebar. */
export function ThemeToggle({ className, compact = false }: { className?: string; compact?: boolean }) {
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();
  const active = mounted ? (theme ?? "light") : "light";
  const index = Math.max(OPTIONS.findIndex((o) => o.value === active), 0);

  if (compact) {
    const next = OPTIONS[(index + 1) % OPTIONS.length]!;
    const Icon = OPTIONS[index]!.icon;
    return (
      <button
        type="button"
        onClick={() => setTheme(next.value)}
        aria-label={`Theme: ${OPTIONS[index]!.label}. Switch to ${next.label}`}
        title={`Theme: ${OPTIONS[index]!.label}`}
        className={cn("grid size-9 place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring", className)}
      >
        <Icon className="size-4" />
      </button>
    );
  }

  return (
    <div role="radiogroup" aria-label="Theme" className={cn("relative grid grid-cols-3 rounded-lg bg-foreground/5 p-1", className)}>
      <span
        aria-hidden
        className="absolute inset-y-1 left-1 w-[calc((100%-8px)/3)] rounded-sm bg-card shadow-[var(--shadow-card)] transition-transform duration-300 ease-[var(--ease-out-quart)] dark:bg-white/12"
        style={{ transform: `translateX(${index * 100}%)` }}
      />
      {OPTIONS.map(({ value, icon: Icon, label }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={active === value}
          aria-label={label}
          title={label}
          onClick={() => setTheme(value)}
          className={cn(
            "relative z-10 grid h-7 place-items-center rounded-sm text-muted-foreground outline-none transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            active === value && "text-foreground",
          )}
        >
          <Icon className="size-4" />
        </button>
      ))}
    </div>
  );
}

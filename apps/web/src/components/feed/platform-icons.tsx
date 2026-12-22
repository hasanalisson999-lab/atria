"use client";

import { FacebookLogo, InstagramLogo, TikTokLogo } from "@/components/icons/brand-marks";
import { cn } from "@/lib/utils";

export function PlatformIcons({ platforms, className }: { platforms: string[]; className?: string }) {
  const unique = [...new Set(platforms.map((p) => p.toLowerCase()))].filter((p) =>
    ["facebook", "instagram", "tiktok", "messenger", "threads"].includes(p),
  );
  if (!unique.length) return null;

  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      {unique.slice(0, 4).map((p) => {
        if (p === "facebook") return <FacebookLogo key={p} className="size-4" />;
        if (p === "instagram") return <InstagramLogo key={p} className="size-4" />;
        if (p === "tiktok") return <TikTokLogo key={p} className="size-4" />;
        return (
          <span
            key={p}
            className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium capitalize text-muted-foreground"
          >
            {p}
          </span>
        );
      })}
    </span>
  );
}

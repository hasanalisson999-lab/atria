import { Apple, Armchair, Brush, Cpu, Dumbbell, Footprints, Glasses, HeartPulse, Layers3, PawPrint, PerfumeBottle, PillBottle, Pipette, Scissors, Shirt, type LucideIcon } from "@/components/icons";
import Link from "next/link";
import { DiscoverRail } from "./discover-rail";
import { cn } from "@/lib/utils";

const icons: Record<string, [LucideIcon, string]> = {
  skincare: [Pipette, "text-ok"],
  supplements: [PillBottle, "text-warn"],
  apparel: [Shirt, "text-pink-ink"],
  makeup: [Brush, "text-destructive"],
  haircare: [Scissors, "text-pink-ink"],
  fragrance: [PerfumeBottle, "text-pink-ink"],
  footwear: [Footprints, "text-muted-foreground"],
  wellness: [HeartPulse, "text-destructive"],
  fitness: [Dumbbell, "text-warn"],
  accessories: [Glasses, "text-pink-ink"],
  home: [Armchair, "text-warn"],
  food: [Apple, "text-ok"],
  pets: [PawPrint, "text-warn"],
  tech: [Cpu, "text-pink-ink"],
};

export function NicheTabs({ items, active, action }: { items: { id: string; label: string; count?: number; href: string }[]; active: string; action?: React.ReactNode }) {
  return (
    <DiscoverRail label="Category" action={action}>
      {items.map((item) => {
        const [Icon, tone] = icons[item.id] ?? [Layers3, "text-muted-foreground"];
        const selected = item.id === active;
        return (
          <Link
            key={item.id}
            prefetch={false}
            href={item.href}
            scroll={false}
            aria-current={selected ? "page" : undefined}
            className={cn(
              "group flex h-9 shrink-0 snap-start items-center gap-2 rounded-lg border px-3 text-[13px] transition-all focus-visible:outline-2 focus-visible:outline-ring",
              selected
                ? "border-foreground bg-foreground text-background"
                : "border-border/75 bg-transparent text-muted-foreground hover:border-foreground/30 hover:text-foreground",
            )}
          >
            <Icon aria-hidden className={cn("size-3.5 shrink-0", selected ? "text-background/85" : tone)} strokeWidth={1.85} />
            <span className="leading-none font-medium whitespace-nowrap">{item.label}</span>
            {item.count !== undefined && item.count > 0 && (
              <span className={cn("text-xs leading-none tabular-nums", selected ? "text-background/70" : "text-muted-foreground/75")}>
                {item.count.toLocaleString()}
              </span>
            )}
          </Link>
        );
      })}
    </DiscoverRail>
  );
}

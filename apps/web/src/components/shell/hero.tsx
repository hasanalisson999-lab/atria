"use client";

import { motion } from "motion/react";
import { Art, type ArtName } from "@/components/art/objects";
import { cn } from "@/lib/utils";

export type Tone = "yellow" | "pink" | "red" | "blue" | "green" | "stone";
/** Small solid label, the way every section names itself. */
export function Label({ tone = "yellow", className, children }: { tone?: Tone; className?: string; children: React.ReactNode }) {
  return (
    <span data-tone={tone} className={cn("tone-fill inline-flex h-7 w-fit items-center px-3 font-display text-xs font-semibold tracking-[0.02em] uppercase", className)}>
      {children}
    </span>
  );
}

/** Where each object sits, in % of the art area, with its size in px and its tilt. */
type Placed = [name: ArtName, x: number, y: number, size: number, tilt?: number];

/**
 * The opening of a section: what it is, one big line, the actions, and a loose arrangement of objects.
 * Bleeds to the edges of the page so its bottom rule meets the sidebar.
 */
export function Hero({ label, tone, title, notes, blurb, actions, art, className }: {
  label: React.ReactNode;
  tone: Tone;
  /** Wrap one word in <em> to lean it. */
  title: React.ReactNode;
  /** Two or three handwritten words beside the plus. */
  notes?: string[];
  /** A plain sentence under the line, where the title alone doesn't say what the page does. */
  blurb?: string;
  actions?: React.ReactNode;
  art: Placed[];
  className?: string;
}) {
  return (
    <header className={cn("relative -mx-4 -mt-6 grid border-b sm:-mx-6 lg:-mx-8 lg:-mt-8 lg:grid-cols-[minmax(0,1fr)_minmax(320px,440px)]", className)}>
      <div className="relative z-10 flex flex-col items-start gap-5 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <Label tone={tone}>{label}</Label>
        <h1 className="headline max-w-[18ch] text-[32px] leading-[1.02] sm:text-[44px] xl:text-[52px]">{title}</h1>
        {notes && (
          <p className="flex gap-3 font-hand text-xl leading-6">
            <span aria-hidden className="font-sans font-light">+</span>
            <span className="flex flex-wrap gap-x-3">{notes.map((n) => <span key={n}>{n}</span>)}</span>
          </p>
        )}
        {blurb && <p className="max-w-[46ch] text-base text-muted-foreground">{blurb}</p>}
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      <div aria-hidden className="relative hidden min-h-[260px] lg:block">
        {art.map(([name, x, y, size, tilt = 0], i) => (
          <motion.span
            key={`${name}${i}`}
            className="absolute block"
            style={{ left: `${x}%`, top: `${y}%`, width: size, height: size }}
            initial={{ opacity: 0, scale: 0.4, rotate: tilt - 25 }}
            animate={{ opacity: 1, scale: 1, rotate: tilt }}
            whileHover={{ scale: 1.12, rotate: tilt + 10 }}
            transition={{ type: "spring", stiffness: 260, damping: 16, delay: 0.08 + i * 0.05 }}
          >
            <Art name={name} className="size-full" />
          </motion.span>
        ))}
      </div>
    </header>
  );
}

/** Same footprint while a section loads. */
export function HeroSkeleton() {
  return (
    <div className="-mx-4 -mt-6 flex min-h-[260px] flex-col gap-5 border-b px-4 py-6 sm:-mx-6 sm:px-6 lg:-mx-8 lg:-mt-8 lg:px-8 lg:py-8">
      <div className="skeleton-shimmer h-7 w-28" />
      <div className="flex flex-col gap-3">
        <div className="skeleton-shimmer h-10 w-full max-w-md" />
        <div className="skeleton-shimmer h-10 w-full max-w-sm" />
      </div>
      <div className="skeleton-shimmer h-9 w-60" />
    </div>
  );
}

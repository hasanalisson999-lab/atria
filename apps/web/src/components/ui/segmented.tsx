"use client";

import { motion } from "motion/react";
import { useId, useRef } from "react";
import { cn } from "@/lib/utils";
import "./button.css";

export type Segment<T extends string> = { id: T; label: React.ReactNode; icon?: React.ReactNode; count?: number; title?: string; disabled?: boolean };

/** Pick one of a few views. joined: a sliding tile on a grey track. split: separate buttons, for filters with counts. Arrow keys move it. */
export function Segmented<T extends string>({ items, value, onChange, label, look = "joined", className }: {
  items: readonly Segment<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  look?: "joined" | "split";
  className?: string;
}) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const move = (e: React.KeyboardEvent) => {
    const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    const open = items.filter((x) => !x.disabled);
    const next = open[(open.findIndex((x) => x.id === value) + dir + open.length) % open.length];
    if (!next) return;
    onChange(next.id);
    ref.current?.querySelector<HTMLButtonElement>(`[data-id="${CSS.escape(next.id)}"]`)?.focus();
  };
  return (
    <div ref={ref} role="radiogroup" aria-label={label} data-look={look} onKeyDown={move} className={cn("atria-segments no-scrollbar overflow-x-auto", className)}>
      {items.map((x) => {
        const on = x.id === value;
        return (
          <button key={x.id} type="button" role="radio" data-id={x.id} data-on={on || undefined} aria-checked={on} tabIndex={on ? 0 : -1} title={x.title} disabled={x.disabled} onClick={() => !on && onChange(x.id)} className="atria-segment">
            {on && look === "joined" && <motion.span layoutId={`segment-${id}`} className="atria-segment-thumb" transition={{ type: "spring", stiffness: 520, damping: 42 }} />}
            {x.icon}
            <span className="relative">{x.label}</span>
            {x.count != null && <span className="atria-count relative">({x.count.toLocaleString("en-US")})</span>}
          </button>
        );
      })}
    </div>
  );
}

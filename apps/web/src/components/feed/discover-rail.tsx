"use client";

import { ChevronLeft, ChevronRight } from "@/components/icons";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export function DiscoverRail({ title, label, action, children }: { title?: string; label: string; action?: ReactNode; children: ReactNode }) {
  const id = useId();
  const rail = useRef<HTMLElement>(null);
  const drag = useRef<{ id: number; x: number; left: number } | null>(null);
  const dragged = useRef(false);
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    const measure = () => {
      const left = el.scrollLeft > 2;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
      setEdges(old => old.left === left && old.right === right ? old : { left, right });
    };
    const active = el.querySelector('[aria-current="page"]');
    if (active) {
      const bounds = el.getBoundingClientRect();
      const item = active.getBoundingClientRect();
      if (item.left < bounds.left || item.right > bounds.right) el.scrollLeft += item.left - bounds.left;
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    for (const child of el.children) observer.observe(child);
    el.addEventListener("scroll", measure, { passive: true });
    const wheel = (event: WheelEvent) => {
      if (!event.cancelable || event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      const atEnd = el.scrollLeft >= el.scrollWidth - el.clientWidth - 1;
      if (event.deltaY > 0 ? atEnd : el.scrollLeft <= 1) return;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientWidth : 1;
      event.preventDefault();
      el.scrollLeft += event.deltaY * unit;
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", measure);
      el.removeEventListener("wheel", wheel);
    };
  }, [children]);

  function scroll(direction: number) {
    const el = rail.current;
    if (el) el.scrollBy({ left: direction * el.clientWidth * 0.85, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }

  return (
    <section className="min-w-0">
      {title && (
        <header className="mb-1.5 flex min-h-7 items-center gap-3">
          <h2 className="mr-auto text-xs font-medium tracking-[-0.02em] text-muted-foreground">{title}</h2>
        </header>
      )}
      <div className="flex min-w-0 items-center gap-2">
        <nav ref={rail} id={id} aria-label={label}
          className="no-scrollbar flex min-w-0 flex-1 select-none items-center gap-2 overflow-x-auto pointer-fine:cursor-grab pointer-fine:active:cursor-grabbing pointer-fine:[&_a]:cursor-inherit"
          onPointerDown={event => {
            dragged.current = false;
            if (event.pointerType !== "mouse" || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            drag.current = { id: event.pointerId, x: event.clientX, left: event.currentTarget.scrollLeft };
          }}
          onDragStart={event => event.preventDefault()}
          onPointerMove={event => {
            const start = drag.current;
            if (start?.id !== event.pointerId || event.buttons !== 1) return;
            const distance = event.clientX - start.x;
            if (!dragged.current && Math.abs(distance) < 5) return;
            if (!dragged.current) event.currentTarget.setPointerCapture(event.pointerId);
            dragged.current = true;
            event.currentTarget.scrollLeft = start.left - distance;
          }}
          onPointerLeave={() => { if (!dragged.current) drag.current = null; }}
          onPointerUp={() => { drag.current = null; }}
          onPointerCancel={() => { drag.current = null; }}
          onClickCapture={event => {
            if (event.detail && dragged.current) {
              event.preventDefault();
              event.stopPropagation();
              dragged.current = false;
            }
          }}
        >{children}</nav>
        {(edges.left || edges.right || action) && (
          <div className="flex shrink-0 items-center gap-1.5 pl-1">
            {(edges.left || edges.right) && (
              <div className="flex items-center gap-1.5">
                {[-1, 1].map(dir => {
                  const previous = dir < 0;
                  const Icon = previous ? ChevronLeft : ChevronRight;
                  return <button key={dir} type="button" aria-controls={id} aria-label={`${previous ? "Previous" : "Next"} ${label.toLowerCase()}`}
                    disabled={previous ? !edges.left : !edges.right} onClick={() => scroll(dir)}
                    className="grid size-9 place-items-center rounded-full border border-foreground/32 transition-colors hover:border-transparent hover:bg-foreground hover:text-background focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-30">
                    <Icon aria-hidden className="size-4" />
                  </button>;
                })}
              </div>
            )}
            {action}
          </div>
        )}
      </div>
    </section>
  );
}

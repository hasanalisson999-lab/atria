"use client";

import { ArrowLeft, ArrowRight, Check, ChevronsUpDown, Link2, TextAlignStart } from "@/components/icons";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { EASE, Rich, useCopy } from "./lab-ui";

/**
 * The Brand Lab's document layout: one chapter on screen at a time (a script, "Taglines", an ad concept…),
 * a numbered title and Previous/Next at the end. Wide screens list every chapter beside the page; narrower ones
 * get a floating Index pill with the same list and the reading progress. Each chapter has its own URL (the parent owns that).
 */
export interface DocChapter {
  id: string;
  title: string;
  /** Small right-aligned note in the Index (e.g. the platform). */
  hint?: string;
}

export const pad = (n: number) => String(n).padStart(2, "0");

/** Titles, toolbars and text all start on the same left edge; timings and labels sit in a narrow column inside it. */
export const gutter = "";

export function DocShell({ chapters, active, onSelect, children, empty }: { chapters: DocChapter[]; active: string | null; onSelect: (id: string) => void; children: ReactNode; empty?: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);
  const index = Math.max(0, chapters.findIndex((c) => c.id === active));
  const prev = index > 0 ? chapters[index - 1] : null;
  const next = index < chapters.length - 1 ? chapters[index + 1] : null;
  const first = useRef(true);

  // Reading progress through the chapter on screen.
  useEffect(() => {
    const onScroll = () => {
      const el = root.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const travel = r.height - window.innerHeight;
      const p = travel > 0 ? -r.top / travel : 1;
      setProgress(Math.round(Math.min(1, Math.max(0, p)) * 100));
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [active]);

  // A new chapter starts at its title, not halfway down the previous one's scroll position.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const el = root.current;
    if (el && el.getBoundingClientRect().top < 0) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 72, behavior: "instant" });
  }, [active]);

  // [ and ] move between chapters (ignored while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || t?.closest("input, textarea, select, [contenteditable=true]")) return;
      if (e.key === "]" && next) onSelect(next.id);
      if (e.key === "[" && prev) onSelect(prev.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev, onSelect]);

  if (!chapters.length) return <>{empty}</>;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_280px] xl:gap-14">
    <div ref={root} className="relative flex min-w-0 max-w-[780px] flex-col">
      <motion.div key={active ?? ""} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: EASE }}>
        {children}
      </motion.div>

      {(prev || next) && (
        <nav aria-label="Chapters" className={cn("mt-16 grid grid-cols-2 gap-3 border-t pt-6", gutter)}>
          {prev ? (
            <button onClick={() => onSelect(prev.id)} className="group/p flex min-w-0 flex-col items-start gap-1 text-left outline-none focus-visible:underline">
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <ArrowLeft className="size-3.5 transition-transform group-hover/p:-translate-x-0.5" /> Previous
              </span>
              <span className="w-full truncate font-display text-lg font-semibold tracking-[-0.02em] underline-offset-4 group-hover/n:underline group-hover/p:underline">
                {pad(index)}. {prev.title}
              </span>
            </button>
          ) : (
            <span />
          )}
          {next ? (
            <button onClick={() => onSelect(next.id)} className="group/n flex min-w-0 flex-col items-end gap-1 text-right outline-none focus-visible:underline">
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                Next <ArrowRight className="size-3.5 transition-transform group-hover/n:translate-x-0.5" />
              </span>
              <span className="w-full truncate font-display text-lg font-semibold tracking-[-0.02em] underline-offset-4 group-hover/n:underline group-hover/p:underline">
                {pad(index + 2)}. {next.title}
              </span>
            </button>
          ) : (
            <span />
          )}
        </nav>
      )}

      <div className="sticky bottom-6 z-30 mt-auto w-fit pt-10 xl:hidden">
        <IndexPill chapters={chapters} active={chapters[index]?.id ?? null} progress={progress} onJump={onSelect} />
      </div>
    </div>
    <ChapterList chapters={chapters} active={chapters[index]?.id ?? null} onJump={onSelect} />
    </div>
  );
}

/** Every chapter, always in view on wide screens. */
function ChapterList({ chapters, active, onJump }: { chapters: DocChapter[]; active: string | null; onJump: (id: string) => void }) {
  return (
    <ol aria-label="Index" className="no-scrollbar sticky top-[calc(var(--sticky-top)+5.5rem)] hidden max-h-[calc(100dvh-7rem)] self-start overflow-y-auto border-t xl:block">
      {chapters.map((c, i) => {
        const on = c.id === active;
        return (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => onJump(c.id)}
              aria-current={on ? "true" : undefined}
              className={cn("relative flex w-full items-baseline gap-3 border-b py-3 pr-3 text-left text-sm leading-5 outline-none transition-[padding,color] duration-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", on ? "pl-3 font-medium text-foreground" : "text-muted-foreground hover:pl-1 hover:text-foreground")}
            >
              {on && <motion.span layoutId="chapter" className="absolute inset-0 -z-10 bg-[color-mix(in_oklab,var(--c-green)_34%,transparent)]" transition={{ type: "spring", stiffness: 480, damping: 40 }} />}
              <span className="shrink-0 font-display text-xs tabular-nums">{pad(i + 1)}</span>
              <span className="min-w-0 flex-1">{c.title}</span>
              {c.hint && <span className="shrink-0 text-xs font-normal text-muted-foreground">{c.hint}</span>}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function IndexPill({ chapters, active, progress, onJump }: { chapters: DocChapter[]; active: string | null; progress: number; onJump: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <motion.div
      ref={ref}
      layout
      transition={{ type: "spring", stiffness: 480, damping: 40 }}
      style={{ borderRadius: 22 }}
      className={cn("overflow-hidden bg-[#1f1e1c] text-white shadow-[var(--shadow-pop)] dark:bg-[#34312d]", open ? "w-[min(460px,calc(100vw-2rem))]" : "w-[220px]")}
    >
      <AnimatePresence initial={false}>
        {open && (
          <motion.div key="list" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.26, ease: EASE }}>
            <ol className="no-scrollbar max-h-[min(60vh,520px)] overflow-y-auto px-2 pt-2.5">
              {chapters.map((c, i) => {
                const on = c.id === active;
                return (
                  <li key={c.id}>
                    <button
                      onClick={() => {
                        setOpen(false);
                        onJump(c.id);
                      }}
                      aria-current={on ? "true" : undefined}
                      className={cn("flex w-full items-baseline gap-2 rounded-xl px-3 py-2 text-left text-sm transition-colors", on ? "bg-white/10 text-white" : "text-white/55 hover:text-white")}
                    >
                      <span className="shrink-0 tabular-nums">{pad(i + 1)}.</span>
                      <span className="min-w-0 flex-1 truncate">{c.title}</span>
                      {c.hint && <span className="shrink-0 text-xs text-white/35">{c.hint}</span>}
                    </button>
                  </li>
                );
              })}
            </ol>
            <p className="px-5 pt-2 pb-1 text-[11px] text-white/35">Press [ or ] to move between them</p>
          </motion.div>
        )}
      </AnimatePresence>
      <motion.button layout="position" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Index" className="flex h-11 w-full items-center gap-3 pr-1.5 pl-4 text-left">
        <TextAlignStart className="size-4 text-white/80" />
        <span className="text-sm font-medium">Index</span>
        <ChevronsUpDown className="size-3.5 text-white/55" />
        <span className="ml-auto rounded-full bg-white/15 px-3 py-1.5 text-xs font-medium tabular-nums">{progress}%</span>
      </motion.button>
    </motion.div>
  );
}

/** Numbered chapter title ("02. Taglines") with a link icon in the gutter on hover that copies the chapter's URL. */
export function DocTitle({ n, link, children, eyebrow }: { n: number; link: string; children: ReactNode; eyebrow?: ReactNode }) {
  const [copied, copy] = useCopy();
  return (
    <div className={cn("group/h relative flex flex-col gap-2", gutter)}>
      {eyebrow && <div className="text-[13px] font-medium text-muted-foreground">{eyebrow}</div>}
      <h2 className="flex min-w-0 items-start gap-4 font-display text-[28px] leading-[1.12] font-semibold tracking-[-0.03em] sm:text-[36px]">
        <span className="shrink-0 text-muted-foreground/60 tabular-nums">{pad(n)}</span>
        <span className="min-w-0 flex-1">{children}</span>
        <button
          type="button"
          data-variant="ghost"
          data-icon-only
          onClick={() => {
            window.history.replaceState(null, "", link);
            copy(`${window.location.origin}${link}`);
          }}
          aria-label="Copy a link to this"
          title={copied ? "Link copied" : "Copy link"}
          className="atria-btn"
        >
          {copied ? <Check /> : <Link2 />}
        </button>
      </h2>
    </div>
  );
}

/** A labelled block inside a chapter, sitting in the reading column with its label in the gutter. */
export function DocBlock({ label, children, className }: { label?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn("grid grid-cols-[minmax(0,1fr)] gap-x-4 sm:grid-cols-[72px_minmax(0,1fr)]", className)}>
      <div className="hidden pt-1 text-[13px] leading-5 text-muted-foreground sm:block">{label}</div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/**
 * Click-to-edit text: shows the text (with [blanks] highlighted); a click turns it into a textarea with the same
 * typography. Enter or clicking away saves, Esc cancels. Read-only when no onSave is given.
 */
export function EditableText({
  value,
  onSave,
  className,
  placeholder = "Click to write",
  startEditing = false,
  singleLine = false,
  label,
}: {
  value: string;
  onSave?: (v: string) => void;
  className?: string;
  placeholder?: string;
  startEditing?: boolean;
  singleLine?: boolean;
  label: string;
}) {
  const [editing, setEditing] = useState(startEditing);
  const [draft, setDraft] = useState(value);
  const cancelled = useRef(false);
  const begin = () => {
    cancelled.current = false;
    setDraft(value);
    setEditing(true);
  };
  if (!onSave) return <div className={className}>{value ? <Rich text={value} /> : null}</div>;
  if (editing)
    return (
      <textarea
        autoFocus
        aria-label={label}
        value={draft}
        rows={1}
        onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
        onChange={(e) => setDraft(singleLine ? e.target.value.replace(/\n/g, " ") : e.target.value)}
        onBlur={() => {
          setEditing(false);
          if (!cancelled.current && draft.trim() !== value.trim()) onSave(draft.trim());
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            cancelled.current = true;
            e.currentTarget.blur();
          } else if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
        className={cn("field-sizing-content -mx-1.5 block w-[calc(100%+0.75rem)] resize-none rounded-lg bg-secondary px-1.5 ring-2 ring-ring/30 outline-none", className)}
      />
    );
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Edit ${label}`}
      title="Click to edit"
      onClick={(e) => {
        // Selecting text to copy shouldn't jump into edit mode.
        if (window.getSelection()?.toString()) return;
        e.stopPropagation();
        begin();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          begin();
        }
      }}
      className={cn("-mx-1.5 cursor-text rounded-lg px-1.5 transition-colors hover:bg-secondary/70 focus-visible:bg-secondary/70 focus-visible:outline-none outline-none", className)}
    >
      {value ? <Rich text={value} /> : <span className="text-muted-foreground/50">{placeholder}</span>}
    </div>
  );
}

import { cn } from "@/lib/utils";

/** The one page header: a plain title, one muted line, and the page's actions on the right. */
export function PageHead({
  title,
  meta,
  description,
  actions,
  className,
}: {
  title: React.ReactNode;
  /** Quiet count beside the title, e.g. "128 brands". */
  meta?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-wrap items-center justify-between gap-x-6 gap-y-4", className)}>
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="flex flex-wrap items-baseline gap-x-3 text-[28px] leading-9 font-medium tracking-[-0.03em] text-foreground">
          {title}
          {meta != null && <span className="text-sm font-normal tracking-normal text-muted-foreground tabular-nums">{meta}</span>}
        </h1>
        {description && <p className="max-w-2xl text-sm text-pretty text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** The same header while a page loads, so nothing jumps when it arrives. */
export function PageHeadSkeleton({ description = false, actions = 1 }: { description?: boolean; actions?: number }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
      <div className="flex flex-col gap-1">
        <div className="flex h-9 items-center"><div className="skeleton-shimmer h-7 w-40 rounded-md" /></div>
        {description && <div className="flex h-5 items-center"><div className="skeleton-shimmer h-4 w-72 max-w-full rounded-sm" /></div>}
      </div>
      <div className="flex gap-2">
        {Array.from({ length: actions }).map((_, i) => (
          <div key={i} className="skeleton-shimmer h-9 w-28 rounded-md" />
        ))}
      </div>
    </div>
  );
}

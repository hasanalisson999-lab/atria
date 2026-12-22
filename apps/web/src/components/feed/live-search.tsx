"use client";

import { Loader2, Radar } from "@/components/icons";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { liveSearchAds } from "@/app/live-search-actions";

/**
 * Keyword search beyond the library: pulls matching ads from the public Meta Ad Library (free sources),
 * keeps established brands only, and refreshes the results. Runs automatically when nothing matched.
 */
export function LiveSearch({ q, found, autoSearch = false }: { q: string; found: number; autoSearch?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<string | null>(null);
  const autoRan = useRef(false);

  const run = () =>
    start(async () => {
      const r = await liveSearchAds(q);
      if (!r.ok) {
        toast.error(r.error);
        setResult(r.error);
        return;
      }
      setResult(r.added ? `Found ${r.added} new ads${r.brands.length ? ` from ${r.brands.slice(0, 4).join(", ")}${r.brands.length > 4 ? "…" : ""}` : ""}` : "No new branded ads for this keyword right now.");
      router.refresh();
    });

  // Nothing in the library yet: search the Ad Library straight away (once per keyword).
  useEffect(() => {
    if (!autoSearch || found > 0 || autoRan.current) return;
    autoRan.current = true;
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, autoSearch]);

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border/80 bg-surface/60 px-4 py-3 text-sm">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border/75 bg-card text-muted-foreground">
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Radar className="size-4" />}
      </span>
      <span className="min-w-0 flex-1 text-muted-foreground">
        {pending ? (
          <>
            Searching the Meta Ad Library for <b className="font-medium text-foreground">&ldquo;{q}&rdquo;</b>…
          </>
        ) : result ? (
          result
        ) : (
          <>
            {found.toLocaleString()} ads in your library match <b className="font-medium text-foreground">&ldquo;{q}&rdquo;</b>. Want more from brands you don&apos;t have yet?
          </>
        )}
      </span>
      {!pending && !result && (
        <button
          type="button"
          onClick={run}
          data-variant="outline" className="atria-btn"
        >
          Search the Ad Library
        </button>
      )}
    </div>
  );
}

"use client";

import { ArrowUpRight, Images, Loader2, Search } from "@/components/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { fetchCategoryStatus } from "@/lib/api-client";

type Status = Awaited<ReturnType<typeof fetchCategoryStatus>>;

export function CategorySeeder({ categoryId, mode = "brands", country = "ALL", brandId }: { categoryId: string; mode?: "brands" | "creatives"; country?: string; brandId?: string }) {
  const router = useRouter();
  const [st, setSt] = useState<Status>(null);
  const target = mode === "brands" ? 1 : 10;
  const [starting, setStarting] = useState(false);
  const [tick, setTick] = useState(0);
  const [windowEnded, setWindowEnded] = useState(false);
  const lastAdded = useRef(0);
  const collecting = useRef(false);
  const notified = useRef<string | null>(null);
  const requestActive = useRef(false);
  const statusEpoch = useRef(0);

  async function start(amount = target) {
    if (!Number.isSafeInteger(amount) || amount < 1) return toast.error(`Enter a positive whole number of ${mode}`);
    if (requestActive.current) return;
    requestActive.current = true;
    statusEpoch.current++;
    setWindowEnded(false);
    setStarting(true);
    try {
      const response = await fetch(`/api/categories/${categoryId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: amount, mode, country, brandId }),
        signal: AbortSignal.timeout(45_000),
      });
      const r = await response.json() as NonNullable<Status> & { error?: string };
      if (!response.ok) return toast.error(r.error ?? "Collection could not start", { duration: 10_000 });
      collecting.current = true;
      setSt(r);
      lastAdded.current = r.newAds + r.added.length;
      if (lastAdded.current) router.refresh();
    } catch {
      toast.error("Could not start collection. Please try again.");
    } finally {
      requestActive.current = false;
      setStarting(false);
      setTick((t) => t + 1);
    }
  }

  useEffect(() => {
    if (st?.state !== "running") return;
    const deadline = st.deadlineAt ?? st.startedAt + 45_000;
    const timeout = setTimeout(() => setWindowEnded(true), Math.max(0, deadline - Date.now()));
    return () => clearTimeout(timeout);
  }, [st?.state, st?.id, st?.deadlineAt, st?.startedAt]);

  useEffect(() => {
    let live = true;
    const epoch = statusEpoch.current;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void fetchCategoryStatus(categoryId, mode, country, brandId).then((s) => {
      if (!live || epoch !== statusEpoch.current) return;
      if (s) setSt(s);
      if (s?.state === "running") {
        collecting.current = true;
        if (s.newAds + s.added.length > lastAdded.current) {
          lastAdded.current = s.newAds + s.added.length;
          router.refresh();
        }
        const delay = s.retryAt ? Math.min(10_000, Math.max(1200, s.retryAt - Date.now())) : 1200;
        timer = setTimeout(() => setTick((t) => t + 1), delay);
      } else if (!s && collecting.current) {
        timer = setTimeout(() => setTick((t) => t + 1), 2500);
      } else if (s?.finishedAt && notified.current !== s.id) {
        collecting.current = false;
        notified.current = s.id;
        if (s.newAds + s.added.length > lastAdded.current) {
          lastAdded.current = s.newAds + s.added.length;
          router.refresh();
        }
        if (Date.now() - s.finishedAt < 60_000) {
          if (s.state === "error") toast.error(s.error ?? "Collection stopped. Retry to continue.", { duration: 10_000 });
          else if (mode === "brands" ? s.foundBrands?.length : s.newAds) toast.success(mode === "brands" ? "Verified brands ready to open." : `Saved ${s.newAds} new creatives.`);
        }
      }
    });
    return () => { live = false; if (timer) clearTimeout(timer); };
  }, [tick, categoryId, router, mode, country, brandId]);

  const running = starting || (st?.state === "running" && !windowEnded);
  const Icon = mode === "brands" ? Search : Images;
  const found = mode === "brands" ? st?.foundBrands?.length ?? 0 : st?.newAds ?? 0;
  const title = mode === "brands" ? "Find new brands" : "Add new creatives";
  const status = starting ? "Starting search…" : running ? "Checking verified sources…"
    : st?.state === "error" ? st.error : found ? `${found} ${mode === "brands" ? (found === 1 ? "brand" : "brands") : (found === 1 ? "creative" : "creatives")} saved`
    : (windowEnded || st?.state === "done") ? "No new verified matches in this search." : undefined;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <button type="button" onClick={() => void start()} disabled={running} className="group flex min-h-12 w-full items-center gap-3 rounded-xl px-2 text-left text-sm font-semibold transition-colors hover:bg-secondary disabled:cursor-progress">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl border bg-background">
          {running ? <Loader2 className="size-4 animate-spin" /> : <Icon className="size-4" />}
        </span>
        {title}
        <ArrowUpRight className="ml-auto size-4 shrink-0 text-muted-foreground group-disabled:invisible" />
      </button>
      {status && <p role="status" className="px-2 text-xs text-muted-foreground">{status}</p>}
      {!!st?.foundBrands?.length && (
        <ul aria-label="New brands" className="space-y-1 px-2">
          {st.foundBrands.map(brand => (
            <li key={brand.id}><Link className="inline-flex items-center gap-1 text-sm font-medium underline underline-offset-2" href={`/brands/${brand.id}`}>{brand.name}<ArrowUpRight className="size-3" /></Link></li>
          ))}
        </ul>
      )}
    </div>
  );
}

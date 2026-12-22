"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

export function ForeplayButton({ brandId }: { brandId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function collect() {
    setBusy(true);
    try {
      const response = await fetch(`/api/brands/${brandId}/foreplay`, { method: "POST" });
      const result = (await response.json().catch(() => ({}))) as { error?: string; found?: number; added?: number; cached?: boolean; hasMore?: boolean };
      if (!response.ok) throw new Error(result.error || "Foreplay request failed.");
      const found = result.found ?? 0;
      const added = result.added ?? 0;
      toast.success(
        result.cached
          ? `Checked recently. Foreplay found ${found} ads for this brand.`
          : `Foreplay found ${found} ads and added ${added} new ads.${result.hasMore ? " Click again to load more." : ""}`,
      );
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Foreplay request failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <button
      type="button"
      disabled={busy}
      onClick={collect}
      title="Fetch Meta ads from Foreplay"
      className="h-9 rounded-lg border bg-card px-3 text-sm font-medium hover:bg-secondary disabled:opacity-60"
    >
      {busy ? "Fetching Foreplay ads…" : "Fetch Foreplay ads"}
    </button>
  );
}

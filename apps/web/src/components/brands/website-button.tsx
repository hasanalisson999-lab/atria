"use client";

import { Globe2, Loader2 } from "@/components/icons";
import { useState } from "react";
import { toast } from "sonner";
import type { BrandShowcase } from "@/lib/brand-reference";

export function WebsiteButton({ brandId, onShowcase, compact = false }: { brandId: string; onShowcase: (showcase: BrandShowcase) => void; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  async function read() {
    if (busy) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/brands/${brandId}/showcase`, { method: "POST" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not read this website.");
      onShowcase(result.showcase);
      toast.success("Product showcase updated");
    } catch (err) { toast.error(err instanceof Error ? err.message : "Could not read this website."); }
    finally { setBusy(false); }
  }
  return <button type="button" onClick={() => void read()} disabled={busy} title="Refresh this brand's verified product showcase"
    className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-60">
    {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Globe2 className="size-3.5" />}<span className={compact?'sr-only':undefined}>{busy ? "Refreshing products…" : "Refresh products"}</span>
  </button>;
}

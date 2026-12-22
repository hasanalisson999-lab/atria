"use client";
import { Check, ImageIcon, Layers, Play, Shapes } from "@/components/icons";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { type AdFormatPreference } from "@/lib/ad-format";
import { cn } from "@/lib/utils";

const OPTIONS = [{ id: "all", label: "All formats", icon: Shapes }, { id: "image", label: "Images", icon: ImageIcon }, { id: "video", label: "Videos", icon: Play }, { id: "carousel", label: "Carousels", icon: Layers }] as const;
export function AdPreferences({ initial }: { initial: AdFormatPreference }) {
  const [format, setFormat] = useState(initial);
  const [saving, setSaving] = useState(false);
  const router = useRouter();
  const save = async (next: AdFormatPreference) => {
    setSaving(true);
    try {
      const response = await fetch("/api/preferences", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ format: next }) });
      if (!response.ok) throw new Error("Could not save the format preference");
      setFormat(next);
      router.refresh();
      toast.success("Default ad format saved");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save preference"); }
    finally { setSaving(false); }
  };
  return <div className="flex flex-col gap-4">
    <div role="radiogroup" aria-label="Default ad format" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {OPTIONS.map(o => { const Icon = o.icon; const on = format === o.id; return <button key={o.id} role="radio" aria-label={o.label} aria-checked={on} disabled={saving} onClick={() => void save(o.id)} className={cn("flex items-center gap-2 rounded-xl border px-3 py-3 text-sm transition-colors disabled:opacity-60", on ? "border-pink-ink bg-pink-soft text-pink-ink" : "bg-card hover:bg-surface")}><Icon className="size-4" />{o.label}{on && <Check className="ml-auto size-3.5" />}</button>; })}
    </div>
    <p className="text-xs leading-relaxed text-muted-foreground">Discover opens with this format. Its Filter menu lets you change it for a particular search.</p>
    <div className="flex flex-wrap items-center gap-2 border-t pt-4 text-xs"><span className="mr-2 text-muted-foreground">Ad platforms</span>{["Facebook", "Instagram", "TikTok"].map(p=><span key={p} className="rounded-lg border bg-surface px-3 py-1.5">{p}</span>)}</div>
  </div>;
}

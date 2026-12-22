"use client";

import { Check, Loader2, Plus, X } from "@/components/icons";
import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { saveMyBrand, type BrandEdit } from "@/app/brand-actions";
import { cn } from "@/lib/utils";

const field =
  "w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground outline-none transition-all placeholder:text-muted-foreground/55 focus:border-[var(--brand-accent,#2563eb)] focus:ring-2 focus:ring-[var(--brand-accent,#2563eb)]/15 dark:border-white/[0.1] dark:bg-card";

/** Interactive chip editor for competitors and keywords (Enter or comma to add, Backspace or × to remove). */
function ChipInput({
  items,
  onChange,
  placeholder,
}: {
  items: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
}) {
  const [draft, setDraft] = useState("");

  const add = (raw: string) => {
    const parts = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!parts.length) return;
    const existing = new Set(items.map((x) => x.toLowerCase()));
    const fresh = parts.filter((p) => !existing.has(p.toLowerCase()));
    if (fresh.length) onChange([...items, ...fresh]);
    setDraft("");
  };

  const remove = (idx: number) => onChange(items.filter((_, i) => i !== idx));

  return (
    <div className="flex min-h-[42px] flex-wrap items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 transition-all focus-within:border-[var(--brand-accent,#2563eb)] focus-within:ring-2 focus-within:ring-[var(--brand-accent,#2563eb)]/15 dark:border-white/[0.1] dark:bg-card">
      <AnimatePresence initial={false}>
        {items.map((item, idx) => (
          <motion.span
            key={item}
            layout
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.88 }}
            transition={{ duration: 0.14 }}
            className="inline-flex items-center gap-1 rounded-md bg-surface py-0.5 pr-1.5 pl-2 text-xs font-medium text-foreground dark:bg-white/[0.08]"
          >
            <span>{item}</span>
            <button
              type="button"
              onClick={() => remove(idx)}
              aria-label={`Remove ${item}`}
              className="grid size-4 place-items-center rounded text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
            >
              <X className="size-2.5" />
            </button>
          </motion.span>
        ))}
      </AnimatePresence>
      <div className="flex min-w-[130px] flex-1 items-center gap-1 px-1">
        <input
          value={draft}
          onChange={(e) => {
            if (e.target.value.includes(",")) add(e.target.value);
            else setDraft(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add(draft);
            } else if (e.key === "Backspace" && !draft && items.length) {
              remove(items.length - 1);
            }
          }}
          onBlur={() => {
            if (draft.trim()) add(draft);
          }}
          placeholder={items.length ? "Add another…" : placeholder}
          className="h-6 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/55"
        />
        {draft.trim() && (
          <button
            type="button"
            onClick={() => add(draft)}
            aria-label="Add item"
            className="grid size-5 place-items-center rounded-md bg-[var(--brand-accent,#2563eb)] text-white transition-opacity hover:opacity-90"
          >
            <Plus className="size-3" />
          </button>
        )}
      </div>
    </div>
  );
}

/** Clean two-column horizontal-row Brand Profile form matching the Settings design system. */
export function BrandProfileForm({ initial, onSaved }: { initial: BrandEdit; onSaved?: (next: BrandEdit) => void }) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [b, setB] = useState(initial);
  const [pending, start] = useTransition();
  const set = <K extends keyof BrandEdit>(k: K, v: BrandEdit[K]) => setB((x) => ({ ...x, [k]: v }));

  const dirty = useMemo(() => JSON.stringify(b) !== JSON.stringify(saved), [b, saved]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await saveMyBrand(b);
      if (r.ok) {
        setSaved(b);
        onSaved?.(b);
        toast.success("Brand profile saved");
        router.refresh();
      } else toast.error(r.error);
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col">
      <div className="divide-y divide-[#f0f0f2] dark:divide-white/[0.07]">
        {/* Brand name & website */}
        <SettingFieldRow title="Brand identity" subtitle="Your brand name and storefront domain.">
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              value={b.name}
              onChange={(e) => set("name", e.target.value)}
              placeholder="Brand name"
              className={field}
            />
            <input
              value={b.url}
              onChange={(e) => set("url", e.target.value)}
              placeholder="yourdomain.com"
              className={field}
            />
          </div>
        </SettingFieldRow>

        {/* Products */}
        <SettingFieldRow title="What you sell" subtitle="Core products, categories, or materials.">
          <textarea
            value={b.products}
            onChange={(e) => set("products", e.target.value)}
            rows={2}
            placeholder="Performance activewear, minimalist running shoes…"
            className={cn(field, "resize-none")}
          />
        </SettingFieldRow>

        {/* Price range & voice */}
        <SettingFieldRow title="Price range & voice" subtitle="Typical product price band and copy tone.">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                value={b.priceMin ?? ""}
                onChange={(e) => set("priceMin", e.target.value ? Number(e.target.value) : null)}
                placeholder="Min $"
                className={field}
              />
              <span className="text-xs text-muted-foreground">–</span>
              <input
                type="number"
                min={0}
                value={b.priceMax ?? ""}
                onChange={(e) => set("priceMax", e.target.value ? Number(e.target.value) : null)}
                placeholder="Max $"
                className={field}
              />
            </div>
            <input
              value={b.voice}
              onChange={(e) => set("voice", e.target.value)}
              placeholder="Direct, athletic, science-backed"
              className={field}
            />
          </div>
        </SettingFieldRow>

        {/* Target audience */}
        <SettingFieldRow title="Target audience" subtitle="Who buys your products and why.">
          <textarea
            value={b.audience}
            onChange={(e) => set("audience", e.target.value)}
            rows={2}
            placeholder="Everyday runners and gym-goers aged 24–45…"
            className={cn(field, "resize-none")}
          />
        </SettingFieldRow>

        {/* Active offers */}
        <SettingFieldRow title="Offers & promos" subtitle="Shipping, bundles, guarantees, or discounts.">
          <input
            value={b.offers}
            onChange={(e) => set("offers", e.target.value)}
            placeholder="Free shipping over $75, 30-day wear test"
            className={field}
          />
        </SettingFieldRow>

        {/* Competitors */}
        <SettingFieldRow title="Competitors" subtitle="Press Enter to add — tracked automatically.">
          <ChipInput items={b.competitors} onChange={(next) => set("competitors", next)} placeholder="Nike, On, Vuori, Lululemon…" />
        </SettingFieldRow>

        {/* Keywords */}
        <SettingFieldRow title="Discovery keywords" subtitle="Press Enter to add topics for your feed.">
          <ChipInput items={b.keywords} onChange={(next) => set("keywords", next)} placeholder="running shoes, activewear, recovery…" />
        </SettingFieldRow>
      </div>

      {/* Bottom Action Footer */}
      <div className="mt-4 flex items-center justify-end gap-3 border-t border-border pt-5 dark:border-white/[0.07]">
        <button
          type="button"
          disabled={!dirty || pending}
          onClick={() => setB(saved)}
          className="h-9 rounded-lg border border-border bg-card px-4 text-[13px] font-medium text-foreground shadow-2xs transition-colors hover:bg-surface-2 disabled:opacity-45 dark:border-white/[0.1] dark:bg-card dark:hover:bg-white/[0.06]"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={!dirty || pending}
          data-variant="primary" className="atria-btn"
        >
          {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
          Save changes
        </button>
      </div>
    </form>
  );
}

function SettingFieldRow({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-3 py-5 sm:grid-cols-[210px_1fr] sm:items-start sm:gap-6">
      <div className="pt-0.5">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{subtitle}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

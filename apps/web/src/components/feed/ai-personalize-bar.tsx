"use client";

import { CATEGORIES } from "@signal/shared/catalog";
import { Check, SlidersHorizontal, Sparkles, X } from "@/components/icons";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { DiscoverFreshButton } from "@/components/feed/discover-fresh-button";
import { AD_STYLES } from "@/lib/ad-styles";
import type { AiPersonalizationProfile } from "@/lib/server/ai-personalization";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { cn } from "@/lib/utils";

export function AiPersonalizeBar({
  profile: initialProfile,
  activeCategory,
  activeCategoryLabel,
  isEmpty,
}: {
  profile: AiPersonalizationProfile;
  followedNames?: string[];
  activeCategory?: string;
  activeCategoryLabel?: string;
  isEmpty: boolean;
}) {
  const router = useRouter();
  const [profile, setProfile] = useState(initialProfile);
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<"industries" | "styles">("industries");
  const [draftEnabled, setDraftEnabled] = useState(initialProfile.enabled);
  const [draftCats, setDraftCats] = useState<string[]>(initialProfile.preferredCategories);
  const [draftStyles, setDraftStyles] = useState<string[]>(initialProfile.preferredStyles);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function openCustomize() {
    setDraftEnabled(profile.enabled);
    setDraftCats(profile.preferredCategories);
    setDraftStyles(profile.preferredStyles);
    setOpen((v) => !v);
  }

  function toggleItem(list: string[], id: string, limit: number): string[] {
    if (list.includes(id)) return list.filter((x) => x !== id);
    if (list.length >= limit) return [...list.slice(1), id];
    return [...list, id];
  }

  async function runVisionScan() {
    if (scanning) return;
    setScanning(true);
    try {
      const res = await fetch("/api/discover/ai-personalize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "scan" }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        profile?: AiPersonalizationProfile;
        taggedAds?: number;
        usedVision?: boolean;
      };
      if (!res.ok || !data.ok || !data.profile) {
        throw new Error(data.error ?? "AI Vision personalization could not complete.");
      }
      setProfile(data.profile);
      setDraftCats(data.profile.preferredCategories);
      setDraftStyles(data.profile.preferredStyles);
      toast.success(
        data.usedVision
          ? `AI Vision classified ${data.taggedAds ?? 0} creatives & updated your feed.`
          : "Feed personalized to your followed brands.",
      );
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not run AI Vision.");
    } finally {
      setScanning(false);
    }
  }

  async function savePreferences() {
    if (saving) return;
    setSaving(true);
    try {
      const res = await fetch("/api/discover/ai-personalize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update",
          enabled: draftEnabled,
          preferredCategories: draftCats,
          preferredStyles: draftStyles,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; profile?: AiPersonalizationProfile };
      if (!res.ok || !data.ok || !data.profile) {
        throw new Error(data.error ?? "Could not save personalization.");
      }
      setProfile(data.profile);
      setOpen(false);
      toast.success("Feed preferences updated.");
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save preferences.");
    } finally {
      setSaving(false);
    }
  }

  const totalSelected = profile.preferredCategories.length + profile.preferredStyles.length;

  return (
    <header className={cn("flex flex-wrap items-center gap-2", isEmpty && "sr-only")}>
      <h1 className="sr-only">{activeCategoryLabel ? `${activeCategoryLabel} ads` : "Discover"}</h1>
      {!isEmpty && (
        <>
          <Button variant="primary" onClick={runVisionScan} loading={scanning} icon={<Sparkles />} title="Inspect creatives with AI Vision and personalize ranking">
            {scanning ? "Analyzing…" : "AI Vision"}
          </Button>

          {/* Clean, airy 2-tab Customize popover */}
          <div ref={popRef} className="relative">
            <Button onClick={openCustomize} aria-expanded={open} icon={<SlidersHorizontal />} count={totalSelected || undefined}>
              Customize
            </Button>

            {open && (
              <div
                role="dialog"
                aria-label="Customize feed"
                className="absolute top-[calc(100%+8px)] left-0 z-40 w-[300px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-[var(--shadow-pop)]"
              >
                <div className="flex items-center justify-between border-b border-border/75 px-4 py-3">
                  <span className="text-[13px] font-semibold text-foreground">Feed preferences</span>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Close"
                    className="grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>

                <div className="flex flex-col gap-3 p-4">
                  <button
                    type="button"
                    onClick={() => setDraftEnabled((v) => !v)}
                    className="flex w-full items-center justify-between rounded-xl bg-surface px-3 py-2 text-left dark:bg-white/[0.04]"
                  >
                    <span className="text-xs font-medium text-foreground">AI Vision ranking</span>
                    <span
                      className={cn(
                        "inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors",
                        draftEnabled ? "justify-end bg-foreground" : "justify-start bg-muted-foreground/30",
                      )}
                    >
                      <span className="size-4 rounded-md bg-background shadow-xs" />
                    </span>
                  </button>

                  {/* Calm segmented tab switch — only 1 group visible at a time */}
                  <Segmented
                    label="Preference group"
                    value={panelTab}
                    onChange={setPanelTab}
                    className="[&>button]:flex-1"
                    items={[
                      { id: "industries", label: "Industries", count: draftCats.length || undefined },
                      { id: "styles", label: "Ad styles", count: draftStyles.length || undefined },
                    ]}
                  />

                  <div className="max-h-[220px] overflow-y-auto pr-0.5">
                    {panelTab === "industries" ? (
                      <div className="flex flex-col gap-0.5">
                        {CATEGORIES.map((cat) => {
                          const selected = draftCats.includes(cat.id);
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => setDraftCats((prev) => toggleItem(prev, cat.id, 4))}
                              className={cn(
                                "flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-left text-[13px] transition-colors",
                                selected
                                  ? "bg-foreground/[0.07] font-semibold text-foreground dark:bg-white/[0.09]"
                                  : "text-muted-foreground hover:bg-surface hover:text-foreground",
                              )}
                            >
                              <span>{cat.label}</span>
                              {selected && <Check className="size-3.5 text-foreground" />}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="flex flex-col gap-0.5">
                        {AD_STYLES.map((style) => {
                          const selected = draftStyles.includes(style.id);
                          return (
                            <button
                              key={style.id}
                              type="button"
                              onClick={() => setDraftStyles((prev) => toggleItem(prev, style.id, 5))}
                              className={cn(
                                "flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-left text-[13px] transition-colors",
                                selected
                                  ? "bg-foreground/[0.07] font-semibold text-foreground dark:bg-white/[0.09]"
                                  : "text-muted-foreground hover:bg-surface hover:text-foreground",
                              )}
                            >
                              <span>{style.label}</span>
                              {selected && <Check className="size-3.5 text-foreground" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-border/75 px-3 py-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDraftCats([]);
                      setDraftStyles([]);
                    }}
                    className="text-xs font-medium text-muted-foreground hover:text-foreground"
                  >
                    Reset
                  </button>
                  <Button variant="primary" loading={saving} onClick={savePreferences}>Apply</Button>
                </div>
              </div>
            )}
          </div>

          <DiscoverFreshButton category={activeCategory} />
        </>
      )}
    </header>
  );
}

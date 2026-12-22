"use client";

import {
  Activity,
  BrainCircuit,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleDashed,
  Database,
  Loader2,
  Palette,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  X,
  Zap,
} from "@/components/icons";
import { AnimatePresence, motion } from "motion/react";
import { useTheme } from "next-themes";
import { useRouter } from "next/navigation";
import { Dialog } from "radix-ui";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { loadSettingsData, type SettingsPayload, type SourceAllowance } from "@/app/settings-actions";
import { LogoMark } from "@/components/brand/logo";
import { BrandProfileForm } from "@/components/settings/brand-profile-form";
import { SkeletonBlock } from "@/components/states";
import { type AdFormatPreference } from "@/lib/ad-format";
import {
  applyAppearancePrefs,
  BRAND_COLOR_PRESETS,
  isValidHexColor,
  saveAppearancePrefs,
  useAppearancePrefs,
  type TableDensity,
} from "@/lib/appearance-prefs";
import { cn } from "@/lib/utils";

export type SettingsTab = "general" | "brand" | "sources" | "workspace";

const EASE = [0.22, 1, 0.36, 1] as const;

const PRIMARY_TABS: {
  id: SettingsTab;
  label: string;
  title: string;
  icon: React.ElementType;
}[] = [
  { id: "general", label: "Appearance", title: "Appearance", icon: Palette },
  { id: "brand", label: "Brand profile", title: "Brand profile", icon: Sparkles },
  { id: "sources", label: "Providers & AI", title: "Providers & AI", icon: Zap },
];

const SECONDARY_TABS: {
  id: SettingsTab;
  label: string;
  title: string;
  icon: React.ElementType;
}[] = [{ id: "workspace", label: "Workspace", title: "Workspace & reset", icon: SlidersHorizontal }];

const ALL_TABS = [...PRIMARY_TABS, ...SECONDARY_TABS];

const FORMAT_OPTIONS: { id: AdFormatPreference; label: string; dot: string }[] = [
  { id: "all", label: "All formats", dot: "bg-ok" },
  { id: "video", label: "Videos first", dot: "bg-pink" },
  { id: "image", label: "Images first", dot: "bg-pink" },
  { id: "carousel", label: "Carousels first", dot: "bg-warn" },
];

const useMounted = () =>
  useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

function duration(a: string, b: string | null) {
  if (!b) return "running";
  const ms = Math.max(0, new Date(b).getTime() - new Date(a).getTime());
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

interface SettingsModalCtx {
  open: boolean;
  openSettings: (tab?: SettingsTab) => void;
  closeSettings: () => void;
  prefetchSettings: () => void;
}

const Ctx = createContext<SettingsModalCtx>({
  open: false,
  openSettings: () => {},
  closeSettings: () => {},
  prefetchSettings: () => {},
});

export function useSettingsModal() {
  return useContext(Ctx);
}

export function SettingsModalProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<SettingsTab>("general");
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchLatest = useCallback(async () => {
    setLoading(true);
    try {
      const payload = await loadSettingsData();
      setData(payload);
    } finally {
      setLoading(false);
    }
  }, []);

  const prefetchSettings = useCallback(() => {
    if (!data && !loading) void fetchLatest();
  }, [data, loading, fetchLatest]);

  const openSettings = useCallback(
    (nextTab?: SettingsTab) => {
      if (nextTab) setTab(nextTab);
      setOpen(true);
      void fetchLatest();
    },
    [fetchLatest],
  );

  const closeSettings = useCallback(() => setOpen(false), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ",") {
        e.preventDefault();
        if (open) setOpen(false);
        else openSettings();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, openSettings]);

  return (
    <Ctx.Provider value={{ open, openSettings, closeSettings, prefetchSettings }}>
      {children}
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <AnimatePresence>
          {open && (
            <Dialog.Portal forceMount>
              <Dialog.Overlay asChild>
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16, ease: EASE }}
                  className="fixed inset-0 z-[90] bg-black/38 backdrop-blur-[5px]"
                />
              </Dialog.Overlay>
              <Dialog.Content asChild>
                <motion.div
                  initial={{ opacity: 0, scale: 0.97, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.98, y: 6 }}
                  transition={{ type: "spring", stiffness: 460, damping: 36, mass: 0.85 }}
                  className="fixed top-1/2 left-1/2 z-[91] flex h-[min(88dvh,780px)] w-[calc(100%-2rem)] max-w-[1040px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-black/[0.08] bg-card shadow-[var(--shadow-pop)] outline-none sm:flex-row dark:border-white/[0.1] dark:bg-background"
                >
                  <Dialog.Title className="sr-only">Settings</Dialog.Title>
                  <Dialog.Description className="sr-only">
                    Configure appearance, brand profile, ad providers, and workspace preferences.
                  </Dialog.Description>
                  <SettingsWorkspace
                    data={data}
                    loading={loading}
                    tab={tab}
                    onTabChange={setTab}
                    onRefresh={() => void fetchLatest()}
                    onUpdateBrand={(brand) => setData((prev) => (prev ? { ...prev, brand } : prev))}
                    onUpdateFormat={(format) => setData((prev) => (prev ? { ...prev, format } : prev))}
                    onReset={() => {
                      setData(null);
                      closeSettings();
                    }}
                    onClose={closeSettings}
                  />
                </motion.div>
              </Dialog.Content>
            </Dialog.Portal>
          )}
        </AnimatePresence>
      </Dialog.Root>
    </Ctx.Provider>
  );
}

export function SettingsPageView({ initial }: { initial: SettingsPayload }) {
  const [tab, setTab] = useState<SettingsTab>("general");
  const [data, setData] = useState(initial);
  const [loading, setLoading] = useState(false);

  const refresh = async () => {
    setLoading(true);
    try {
      setData(await loadSettingsData());
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[720px] w-full max-w-[1060px] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-[0_12px_40px_-20px_rgba(0,0,0,0.08)] sm:flex-row dark:border-white/[0.08] dark:bg-background">
      <SettingsWorkspace
        data={data}
        loading={loading}
        tab={tab}
        onTabChange={setTab}
        onRefresh={() => void refresh()}
        onUpdateBrand={(brand) => setData((prev) => ({ ...prev, brand }))}
        onUpdateFormat={(format) => setData((prev) => ({ ...prev, format }))}
      />
    </div>
  );
}

export function SettingsWorkspace({
  data,
  loading = false,
  tab,
  onTabChange,
  onRefresh,
  onUpdateBrand,
  onUpdateFormat,
  onReset,
  onClose,
}: {
  data: SettingsPayload | null;
  loading?: boolean;
  tab: SettingsTab;
  onTabChange: (t: SettingsTab) => void;
  onRefresh?: () => void;
  onUpdateBrand?: (brand: NonNullable<SettingsPayload["brand"]>) => void;
  onUpdateFormat?: (format: AdFormatPreference) => void;
  onReset?: () => void;
  onClose?: () => void;
}) {
  const appearance = useAppearancePrefs();
  const currentMeta = ALL_TABS.find((t) => t.id === tab) ?? ALL_TABS[0]!;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)))) return;
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < ALL_TABS.length) onTabChange(ALL_TABS[idx]!.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onTabChange]);

  const activeSourcesCount = data ? data.sources.adLibrary.filter((s) => s.ok && s.used < s.total).length : 0;
  const competitorCount = data?.brand?.competitors?.length ?? 0;
  const trackedCount = data?.workspace.trackedBrands ?? 0;
  const workspaceName = data?.brand?.name?.trim() || "Atria Workspace";

  const badgeFor = (id: SettingsTab): number | null => {
    if (id === "brand" && competitorCount > 0) return competitorCount;
    if (id === "sources" && activeSourcesCount > 0) return activeSourcesCount;
    if (id === "workspace" && trackedCount > 0) return trackedCount;
    return null;
  };

  return (
    <>
      {/* Clean Minimal Left Sidebar Rail */}
      <aside className="flex shrink-0 flex-col border-b border-border bg-surface sm:w-[238px] sm:border-r sm:border-b-0 dark:border-white/[0.07] dark:bg-background">
        {/* Top Workspace Identity Row */}
        <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-3 sm:px-5 sm:pt-5 sm:pb-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="relative grid size-8 shrink-0 place-items-center rounded-lg bg-card shadow-2xs ring-1 ring-black/[0.06] dark:bg-card dark:ring-white/[0.08]">
              {appearance.customLogo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={appearance.customLogo} alt={workspaceName} className="size-5 object-contain" />
              ) : (
                <LogoMark className="size-4.5" />
              )}
              <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-border bg-ok dark:border-border" />
            </div>
            <span className="truncate text-sm font-semibold text-foreground">{workspaceName}</span>
          </div>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              title="Refresh workspace status"
              aria-label="Refresh workspace status"
              className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-black/[0.05] hover:text-foreground disabled:opacity-50 dark:hover:bg-white/[0.07]"
            >
              <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
            </button>
          )}
        </div>

        {/* Primary Settings Navigation */}
        <nav className="flex flex-row gap-1 overflow-x-auto px-3 pb-3 sm:flex-1 sm:flex-col sm:gap-0.5 sm:px-3 sm:py-1">
          {PRIMARY_TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            const count = badgeFor(t.id);
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onTabChange(t.id)}
                className={cn(
                  "flex shrink-0 items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors",
                  active
                    ? "bg-surface font-semibold text-foreground dark:bg-white/[0.09] dark:text-white"
                    : "font-medium text-muted-foreground hover:bg-black/[0.04] hover:text-foreground dark:hover:bg-white/[0.04] dark:hover:text-foreground",
                )}
              >
                <Icon
                  className={cn(
                    "size-4 shrink-0",
                    active ? "text-foreground dark:text-white" : "text-muted-foreground",
                  )}
                />
                <span className="flex-1 truncate">{t.label}</span>
                {count !== null && (
                  <span className="hidden rounded-md bg-surface px-1.5 py-0.5 text-xs font-semibold text-pink tabular-nums sm:inline">
                    {count}
                  </span>
                )}
              </button>
            );
          })}

          {/* Mobile secondary items */}
          <div className="flex items-center gap-1 sm:hidden">
            {SECONDARY_TABS.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onTabChange(t.id)}
                  className={cn(
                    "flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors",
                    active
                      ? "bg-surface font-semibold text-foreground dark:bg-white/[0.09]"
                      : "font-medium text-muted-foreground hover:bg-black/[0.04]",
                  )}
                >
                  <Icon className="size-4 shrink-0" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Bottom Pinned Navigation & Live Inventory Footer */}
        <div className="hidden flex-col gap-1 border-t border-border px-3 py-3 sm:flex dark:border-white/[0.07]">
          {SECONDARY_TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            const count = badgeFor(t.id);
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onTabChange(t.id)}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors",
                  active
                    ? "bg-surface font-semibold text-foreground dark:bg-white/[0.09] dark:text-white"
                    : "font-medium text-muted-foreground hover:bg-black/[0.04] hover:text-foreground dark:hover:bg-white/[0.04] dark:hover:text-foreground",
                )}
              >
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                <span className="flex-1 truncate">{t.label}</span>
                {count !== null && (
                  <span className="rounded-md bg-surface px-1.5 py-0.5 text-xs font-semibold text-pink tabular-nums">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
          {data && (
            <div className="mt-1.5 flex items-center justify-between px-3 pt-1 text-xs text-muted-foreground">
              <span className="tabular-nums">{data.workspace.brands.toLocaleString()} brands</span>
              <span className="opacity-35">·</span>
              <span className="tabular-nums">{data.workspace.activeAds.toLocaleString()} live ads</span>
            </div>
          )}
        </div>
      </aside>

      {/* Right Main Settings Content Pane */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-card dark:bg-background">
        {/* Crisp Header */}
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-border px-6 py-4.5 sm:px-8 dark:border-white/[0.07]">
          <h2 className="text-xl leading-tight font-medium tracking-[-0.02em] text-foreground">
            {currentMeta.title}
          </h2>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              className="grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground dark:hover:bg-white/[0.07]"
            >
              <X className="size-4" />
            </button>
          )}
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-2 sm:px-8">
          {loading && !data ? (
            <div className="flex flex-col gap-5 py-6">
              <SkeletonBlock className="h-16 rounded-xl" />
              <SkeletonBlock className="h-20 rounded-xl" />
              <div className="grid grid-cols-3 gap-4">
                <SkeletonBlock className="h-28 rounded-xl" />
                <SkeletonBlock className="h-28 rounded-xl" />
                <SkeletonBlock className="h-28 rounded-xl" />
              </div>
              <SkeletonBlock className="h-14 rounded-xl" />
            </div>
          ) : tab === "general" ? (
            <AppearanceTab
              key={data?.format ?? "all"}
              format={data?.format ?? "all"}
              onFormatChange={onUpdateFormat}
              onClose={onClose}
            />
          ) : tab === "brand" ? (
            <BrandProfileForm
              key={data?.brand ? `${data.brand.name}|${data.brand.competitors.join(",")}` : "new-brand"}
              initial={
                data?.brand ?? {
                  name: "",
                  url: "",
                  products: "",
                  priceMin: null,
                  priceMax: null,
                  audience: "",
                  voice: "",
                  offers: "",
                  competitors: [],
                  keywords: [],
                }
              }
              onSaved={onUpdateBrand}
            />
          ) : tab === "sources" ? (
            <ProvidersTab
              sources={data?.sources ?? { adLibrary: [], aiModels: [] }}
              spend={data?.spend ?? []}
              jobs={data?.jobs ?? []}
            />
          ) : (
            <WorkspaceTab
              workspace={data?.workspace ?? { brands: 0, trackedBrands: 0, ads: 0, activeAds: 0 }}
              onResetDone={onReset ?? onRefresh ?? onClose}
            />
          )}
        </div>
      </div>
    </>
  );
}

/** Appearance Tab — faithfully matching the clean two-column horizontal Settings reference design */
function AppearanceTab({
  format,
  onFormatChange,
  onClose,
}: {
  format: AdFormatPreference;
  onFormatChange?: (next: AdFormatPreference) => void;
  onClose?: () => void;
}) {
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();
  const router = useRouter();
  const savedAppearance = useAppearancePrefs();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [draftLogo, setDraftLogo] = useState<string | null>(savedAppearance.customLogo);
  const [draftAccent, setDraftAccent] = useState<string>(savedAppearance.accent);
  const [hexInput, setHexInput] = useState<string>(savedAppearance.accent);
  const [draftTheme, setDraftTheme] = useState<string | null>(null);
  const [draftTransparent, setDraftTransparent] = useState<boolean>(savedAppearance.transparentSidebar);
  const [draftFormat, setDraftFormat] = useState<AdFormatPreference>(format);
  const [draftDensity, setDraftDensity] = useState<TableDensity>(savedAppearance.density);
  const [saving, setSaving] = useState(false);

  const [initialTheme, setInitialTheme] = useState<string | null>(null);
  const currentTheme = mounted ? (theme ?? "system") : "system";
  const selectedTheme = draftTheme ?? currentTheme;

  const activeAccent = isValidHexColor(draftAccent) ? draftAccent : "#2563EB";
  const activeFormatMeta = FORMAT_OPTIONS.find((f) => f.id === draftFormat) ?? FORMAT_OPTIONS[0]!;

  const isDirty =
    draftLogo !== savedAppearance.customLogo ||
    activeAccent.toUpperCase() !== savedAppearance.accent.toUpperCase() ||
    (draftTheme !== null && initialTheme !== null && draftTheme !== initialTheme) ||
    draftTransparent !== savedAppearance.transparentSidebar ||
    draftFormat !== format ||
    draftDensity !== savedAppearance.density;

  const handleSelectTheme = (nextTheme: string) => {
    if (initialTheme === null) setInitialTheme(currentTheme);
    setDraftTheme(nextTheme);
    setTheme(nextTheme);
  };

  const handleSelectColor = (hex: string) => {
    const upper = hex.toUpperCase();
    setDraftAccent(upper);
    setHexInput(upper);
  };

  const handleHexChange = (val: string) => {
    const clean = val.startsWith("#") ? val : `#${val}`;
    setHexInput(clean.slice(0, 7).toUpperCase());
    if (isValidHexColor(clean)) {
      setDraftAccent(clean.toUpperCase());
    }
  };

  const handleLogoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file (PNG, SVG, JPG, or WebP)");
      return;
    }
    if (file.size > 512 * 1024) {
      toast.error("Logo image must be under 512 KB");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setDraftLogo(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleCancel = () => {
    if (!isDirty) {
      onClose?.();
      return;
    }
    setDraftLogo(savedAppearance.customLogo);
    setDraftAccent(savedAppearance.accent);
    setHexInput(savedAppearance.accent);
    if (initialTheme) {
      setTheme(initialTheme);
      setInitialTheme(null);
    }
    setDraftTheme(null);
    setDraftTransparent(savedAppearance.transparentSidebar);
    setDraftFormat(format);
    setDraftDensity(savedAppearance.density);
    applyAppearancePrefs(savedAppearance);
    toast("Changes discarded");
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      // 1. Persist local appearance prefs (accent, logo, transparent sidebar, table density)
      saveAppearancePrefs({
        accent: activeAccent,
        transparentSidebar: draftTransparent,
        density: draftDensity,
        customLogo: draftLogo,
      });

      // 2. Apply theme via next-themes
      if (draftTheme) {
        setTheme(draftTheme);
        setInitialTheme(draftTheme);
        setDraftTheme(null);
      }

      // 3. Persist default feed format server cookie if changed
      if (draftFormat !== format) {
        const response = await fetch("/api/preferences", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ format: draftFormat }),
        });
        if (!response.ok) throw new Error("Could not save default feed format");
        onFormatChange?.(draftFormat);
        router.refresh();
      }

      toast.success("Appearance settings saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save changes");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col">
      <div className="divide-y divide-[#f0f0f2] dark:divide-white/[0.07]">
        {/* 1. Company logo */}
        <SettingRow title="Company logo" subtitle="Update your workspace logo.">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-4">
              <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-surface p-3 dark:border-white/[0.1] dark:bg-card">
                {draftLogo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={draftLogo} alt="Company logo" className="max-h-full max-w-full object-contain" />
                ) : (
                  <LogoMark className="size-8" />
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={handleLogoFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="h-9 rounded-lg border border-border bg-card px-3 text-[13px] font-medium text-foreground shadow-2xs transition-colors hover:bg-surface-2 dark:border-white/[0.12] dark:bg-card dark:hover:bg-white/[0.06]"
              >
                Replace logo
              </button>
            </div>
            <button
              type="button"
              disabled={!draftLogo}
              onClick={() => setDraftLogo(null)}
              className="h-9 rounded-lg bg-surface px-3 text-[13px] font-medium text-destructive transition-colors hover:bg-surface-2 disabled:opacity-40"
            >
              Remove
            </button>
          </div>
        </SettingRow>

        {/* 2. Brand color */}
        <SettingRow title="Brand color" subtitle="Select or customize your brand color.">
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-3">
              {BRAND_COLOR_PRESETS.map((preset) => {
                const selected = activeAccent.toUpperCase() === preset.hex.toUpperCase();
                return (
                  <button
                    key={preset.hex}
                    type="button"
                    title={preset.name}
                    aria-label={preset.name}
                    aria-pressed={selected}
                    onClick={() => handleSelectColor(preset.hex)}
                    style={{
                      backgroundColor: preset.hex,
                      boxShadow: selected ? `0 0 0 2px var(--background), 0 0 0 4px ${preset.hex}` : undefined,
                    }}
                    className="size-7 rounded-lg transition-transform hover:scale-110 active:scale-95"
                  />
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[13px] text-muted-foreground">Custom color:</span>
              <input
                type="text"
                value={hexInput}
                onChange={(e) => handleHexChange(e.target.value)}
                maxLength={7}
                aria-label="Custom brand color hex"
                className="h-9 w-[112px] rounded-lg border border-border bg-card px-3 tabular-nums text-[13px] text-foreground outline-none transition-colors focus:border-[var(--brand-accent,#2563eb)] dark:border-white/[0.12] dark:bg-card"
              />
              <span
                aria-hidden
                style={{
                  backgroundColor: activeAccent,
                  boxShadow: `0 0 0 2px var(--background), 0 0 0 4px ${activeAccent}`,
                }}
                className="ml-0.5 size-6 rounded-md"
              />
            </div>
          </div>
        </SettingRow>

        {/* 3. Interface theme */}
        <SettingRow title="Interface theme" subtitle="Select or customize your UI theme.">
          <div role="radiogroup" aria-label="Interface theme" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {(
              [
                { id: "system", label: "System preference" },
                { id: "light", label: "Light" },
                { id: "dark", label: "Dark" },
              ] as const
            ).map((opt) => {
              const selected = selectedTheme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => handleSelectTheme(opt.id)}
                  className="group flex flex-col text-left outline-none"
                >
                  <div
                    style={
                      selected
                        ? {
                            borderColor: activeAccent,
                            boxShadow: `0 0 0 2px ${activeAccent}`,
                          }
                        : undefined
                    }
                    className={cn(
                      "relative aspect-[16/10] w-full overflow-hidden rounded-lg border transition-all",
                      selected
                        ? "border-transparent"
                        : "border-border group-hover:border-border dark:border-white/[0.1] dark:group-hover:border-white/[0.22]",
                    )}
                  >
                    <ThemeMiniPreview variant={opt.id} />
                    {selected && (
                      <span
                        style={{ backgroundColor: activeAccent }}
                        className="absolute bottom-2 left-2 grid size-5 place-items-center rounded-md text-white shadow-sm"
                      >
                        <Check className="size-3" strokeWidth={3} />
                      </span>
                    )}
                  </div>
                  <span
                    className={cn(
                      "mt-2 text-[13px] transition-colors",
                      selected ? "font-semibold text-foreground" : "font-medium text-muted-foreground group-hover:text-foreground",
                    )}
                  >
                    {opt.label}
                  </span>
                </button>
              );
            })}
          </div>
        </SettingRow>

        {/* 4. Transparent sidebar */}
        <SettingRow title="Transparent sidebar" subtitle="Make the desktop sidebar transparent.">
          <div className="flex items-center pt-0.5">
            <button
              type="button"
              role="switch"
              aria-checked={draftTransparent}
              aria-label="Make the desktop sidebar transparent"
              onClick={() => setDraftTransparent((v) => !v)}
              style={{
                backgroundColor: draftTransparent ? activeAccent : undefined,
              }}
              className={cn(
                "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-md transition-colors duration-200",
                !draftTransparent && "bg-surface-2 dark:bg-white/[0.15]",
              )}
            >
              <span
                className={cn(
                  "pointer-events-none block size-5 rounded-md bg-card shadow-sm transition-transform duration-200",
                  draftTransparent ? "translate-x-[22px]" : "translate-x-[2px]",
                )}
              />
            </button>
          </div>
        </SettingRow>

        {/* 5. Default feed format (matches the clean status-dot dropdown row) */}
        <SettingRow title="Default feed format" subtitle="What Discover prioritizes on open.">
          <div className="relative w-full max-w-[300px]">
            <span
              className={cn(
                "pointer-events-none absolute top-1/2 left-3.5 size-2 -translate-y-1/2 rounded-full",
                activeFormatMeta.dot,
              )}
            />
            <select
              value={draftFormat}
              onChange={(e) => setDraftFormat(e.target.value as AdFormatPreference)}
              aria-label="Default feed format"
              className="h-10 w-full cursor-pointer appearance-none rounded-lg border border-border bg-card pr-9 pl-8 text-sm font-medium text-foreground shadow-2xs outline-none transition-colors hover:border-border focus:border-[var(--brand-accent,#2563eb)] dark:border-white/[0.12] dark:bg-card"
            >
              {FORMAT_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
          </div>
        </SettingRow>

        {/* 6. Tables view */}
        <SettingRow title="Tables view" subtitle="How are tables displayed in the app.">
          <div role="radiogroup" aria-label="Tables view" className="grid max-w-[420px] grid-cols-2 gap-4">
            {(
              [
                { id: "default", label: "Default" },
                { id: "compact", label: "Compact" },
              ] as const
            ).map((opt) => {
              const selected = draftDensity === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setDraftDensity(opt.id)}
                  className="group flex flex-col text-left outline-none"
                >
                  <div
                    style={
                      selected
                        ? {
                            borderColor: activeAccent,
                            boxShadow: `0 0 0 2px ${activeAccent}`,
                          }
                        : undefined
                    }
                    className={cn(
                      "relative aspect-[16/10] w-full overflow-hidden rounded-lg border bg-surface p-3 transition-all dark:bg-card",
                      selected
                        ? "border-transparent"
                        : "border-border group-hover:border-border dark:border-white/[0.1] dark:group-hover:border-white/[0.22]",
                    )}
                  >
                    <TableMiniPreview compact={opt.id === "compact"} />
                    {selected && (
                      <span
                        style={{ backgroundColor: activeAccent }}
                        className="absolute bottom-2 left-2 grid size-5 place-items-center rounded-md text-white shadow-sm"
                      >
                        <Check className="size-3" strokeWidth={3} />
                      </span>
                    )}
                  </div>
                  <span
                    className={cn(
                      "mt-2 text-[13px] transition-colors",
                      selected ? "font-semibold text-foreground" : "font-medium text-muted-foreground group-hover:text-foreground",
                    )}
                  >
                    {opt.label}
                  </span>
                </button>
              );
            })}
          </div>
        </SettingRow>
      </div>

      {/* Bottom Sticky Action Bar */}
      <div className="sticky bottom-0 mt-2 flex items-center justify-end gap-3 border-t border-border bg-card py-4 backdrop-blur-sm dark:border-white/[0.07] dark:bg-background/95">
        <button
          type="button"
          onClick={handleCancel}
          disabled={saving}
          className="h-9 rounded-lg border border-border bg-card px-4 text-[13px] font-medium text-foreground shadow-2xs transition-colors hover:bg-surface-2 disabled:opacity-50 dark:border-white/[0.12] dark:bg-card dark:hover:bg-white/[0.06]"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={saving}
          style={{ backgroundColor: activeAccent }}
          data-variant="ghost" className="atria-btn"
        >
          {saving && <Loader2 className="size-3.5 animate-spin" />}
          Save changes
        </button>
      </div>
    </div>
  );
}

function SettingRow({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-4 py-5.5 sm:grid-cols-[210px_1fr] sm:items-start sm:gap-6">
      <div className="pt-0.5">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{subtitle}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Miniature Dashboard Window Preview for System / Light / Dark Theme Cards */
function ThemeMiniPreview({ variant }: { variant: "system" | "light" | "dark" }) {
  if (variant === "light") {
    return (
      <div className="flex h-full w-full bg-surface p-1.5">
        <div className="flex h-full w-full overflow-hidden rounded-md bg-card shadow-2xs ring-1 ring-black/[0.06]">
          <div className="flex w-[26%] flex-col gap-1.5 border-r border-border bg-surface p-2">
            <div className="flex gap-1">
              <span className="size-1.5 rounded-full bg-destructive" />
              <span className="size-1.5 rounded-full bg-warn" />
              <span className="size-1.5 rounded-full bg-ok" />
            </div>
            <div className="mt-1 h-1.5 w-3/4 rounded-full bg-surface-2" />
            <div className="h-1.5 w-2/3 rounded-full bg-surface-2" />
            <div className="h-1.5 w-1/2 rounded-full bg-surface-2" />
          </div>
          <div className="flex flex-1 flex-col gap-1.5 p-2">
            <div className="h-1.5 w-12 rounded-full bg-muted-foreground/50" />
            <div className="grid flex-1 grid-cols-2 gap-1.5">
              <div className="rounded bg-surface" />
              <div className="rounded bg-surface" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (variant === "dark") {
    return (
      <div className="flex h-full w-full bg-ink p-1.5">
        <div className="flex h-full w-full overflow-hidden rounded-md bg-ink ring-1 ring-white/[0.08]">
          <div className="flex w-[26%] flex-col gap-1.5 border-r border-white/[0.06] bg-ink p-2">
            <div className="flex gap-1">
              <span className="size-1.5 rounded-full bg-destructive" />
              <span className="size-1.5 rounded-full bg-warn" />
              <span className="size-1.5 rounded-full bg-ok" />
            </div>
            <div className="mt-1 h-1.5 w-3/4 rounded-full bg-white/25" />
            <div className="h-1.5 w-2/3 rounded-full bg-white/12" />
            <div className="h-1.5 w-1/2 rounded-full bg-white/12" />
          </div>
          <div className="flex flex-1 flex-col gap-1.5 p-2">
            <div className="h-1.5 w-12 rounded-full bg-white/30" />
            <div className="grid flex-1 grid-cols-2 gap-1.5">
              <div className="rounded bg-white/[0.06]" />
              <div className="rounded bg-white/[0.06]" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Split half-light / half-dark System preference preview
  return (
    <div className="grid h-full w-full grid-cols-2 overflow-hidden">
      <div className="flex flex-col bg-surface py-1.5 pl-1.5">
        <div className="flex h-full w-full overflow-hidden rounded-l-md bg-card ring-1 ring-black/[0.06]">
          <div className="flex w-[44%] flex-col gap-1.5 border-r border-border bg-surface p-1.5">
            <div className="flex gap-0.5">
              <span className="size-1.5 rounded-full bg-destructive" />
              <span className="size-1.5 rounded-full bg-warn" />
              <span className="size-1.5 rounded-full bg-ok" />
            </div>
            <div className="mt-1 h-1.5 w-full rounded-full bg-surface-2" />
            <div className="h-1.5 w-3/4 rounded-full bg-surface-2" />
            <div className="h-1.5 w-2/3 rounded-full bg-surface-2" />
          </div>
          <div className="flex flex-1 flex-col gap-1.5 p-1.5">
            <div className="h-1.5 w-8 rounded-full bg-muted-foreground/50" />
            <div className="flex-1 rounded-l bg-surface" />
          </div>
        </div>
      </div>
      <div className="flex flex-col bg-ink py-1.5 pr-1.5">
        <div className="flex h-full w-full flex-col gap-1.5 overflow-hidden rounded-r-md bg-ink p-2 ring-1 ring-white/[0.08]">
          <div className="h-1.5 w-10 rounded-full bg-white/30" />
          <div className="flex-1 rounded bg-white/[0.07]" />
        </div>
      </div>
    </div>
  );
}

/** Miniature Table Density Preview for Default vs Compact cards */
function TableMiniPreview({ compact }: { compact: boolean }) {
  const rows = compact ? 6 : 4;
  return (
    <div className="flex h-full w-full flex-col overflow-hidden rounded-lg bg-card p-2 shadow-2xs ring-1 ring-black/[0.05] dark:bg-surface-2 dark:ring-white/[0.07]">
      <div className="mb-1.5 flex items-center justify-between border-b border-border pb-1 dark:border-white/[0.07]">
        <div className="h-1.5 w-10 rounded-full bg-muted-foreground/50 dark:bg-white/35" />
        <div className="flex gap-2">
          <div className="h-1.5 w-6 rounded-full bg-surface-2 dark:bg-white/15" />
          <div className="h-1.5 w-6 rounded-full bg-surface-2 dark:bg-white/15" />
        </div>
      </div>
      <div className={cn("flex flex-1 flex-col justify-center", compact ? "gap-1" : "gap-2")}>
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className={cn("shrink-0 rounded-lg bg-surface-2 dark:bg-white/25", compact ? "size-1.5" : "size-2")} />
            <div className="h-1.5 flex-1 rounded-full bg-surface-2 dark:bg-white/12" />
            <div className="h-1.5 w-6 rounded-full bg-surface dark:bg-white/[0.08]" />
            <div className="h-1.5 w-5 rounded-full bg-surface dark:bg-white/[0.08]" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Providers & AI: Borderless soft-tonal surfaces for third-party scrapers, AI engines & spend */
function ProvidersTab({
  sources,
  spend,
  jobs,
}: {
  sources: SettingsPayload["sources"];
  spend: SettingsPayload["spend"];
  jobs: SettingsPayload["jobs"];
}) {
  const primarySources = sources.adLibrary.filter((s) => s.tier === "primary");
  const fallbackSources = sources.adLibrary.filter((s) => s.tier !== "primary");
  const liveScrapers = sources.adLibrary.filter((s) => s.ok && s.used < s.total).length;
  const liveAi = sources.aiModels.filter((s) => s.ok && s.used < s.total).length;
  const totalSpend = spend.reduce((acc, s) => acc + s.spentUsd, 0);

  return (
    <div className="flex flex-col gap-6 py-5">
      {/* Live Summary Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-surface px-4 py-4 dark:bg-white/[0.04]">
          <p className="text-xs font-medium text-muted-foreground">Active providers</p>
          <p className="mt-1 flex items-baseline gap-1.5 font-display text-xl font-medium tracking-[-0.02em] text-foreground tabular-nums">
            <span>{liveScrapers}</span>
            <span className="text-xs font-normal text-muted-foreground">/ {sources.adLibrary.length}</span>
          </p>
        </div>
        <div className="rounded-2xl bg-surface px-4 py-4 dark:bg-white/[0.04]">
          <p className="text-xs font-medium text-muted-foreground">AI engines ready</p>
          <p className="mt-1 flex items-baseline gap-1.5 font-display text-xl font-medium tracking-[-0.02em] text-foreground tabular-nums">
            <span>{liveAi}</span>
            <span className="text-xs font-normal text-muted-foreground">/ {sources.aiModels.length}</span>
          </p>
        </div>
        <div className="rounded-2xl bg-surface px-4 py-4 dark:bg-white/[0.04]">
          <p className="text-xs font-medium text-muted-foreground">Month-to-date spend</p>
          <p className="mt-1 font-display text-xl font-medium tracking-[-0.02em] text-foreground tabular-nums">
            ${totalSpend.toFixed(2)}
          </p>
        </div>
      </div>

      <ProviderSection
        title="Primary third-party providers"
        subtitle="Main ad library & website enrichment engines"
        icon={Database}
        items={primarySources}
      />

      {fallbackSources.length > 0 && (
        <ProviderSection
          title="Fallback providers"
          subtitle="Automatic backup sources when primary credits pause"
          icon={Zap}
          items={fallbackSources}
        />
      )}

      <ProviderSection
        title="AI analysis & vision models"
        subtitle="Powering ad scripts, AI Vision ranking & embeddings"
        icon={BrainCircuit}
        items={sources.aiModels}
      />

      {jobs.length > 0 && (
        <details className="group rounded-2xl bg-surface px-4 py-4 dark:bg-white/[0.04]">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[13px] font-semibold text-foreground">
            <span className="inline-flex items-center gap-2">
              <Activity className="size-3.5 text-muted-foreground" />
              Recent background syncs ({jobs.length})
            </span>
            <ChevronDown className="size-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <ul className="mt-3 flex flex-col divide-y divide-black/[0.05] pt-1 dark:divide-white/[0.06]">
            {jobs.slice(0, 6).map((j) => (
              <li key={j.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      j.status === "succeeded" ? "bg-ok" : j.status === "failed" ? "bg-destructive" : "bg-warn",
                    )}
                  />
                  <span className="truncate font-medium text-foreground">{j.job_name}</span>
                </div>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {duration(j.started_at, j.finished_at)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function ProviderSection({
  title,
  subtitle,
  icon: Icon,
  items,
}: {
  title: string;
  subtitle: string;
  icon: React.ElementType;
  items: SourceAllowance[];
}) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h3 className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
          <Icon className="size-3.5 text-muted-foreground" />
          {title}
        </h3>
        <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {items.map((s) => {
          const pct = s.total > 0 ? Math.min(100, (s.used / s.total) * 100) : 0;
          const remaining = Math.max(0, s.total - s.used);
          const exhausted = s.ok && s.used >= s.total;
          const live = s.ok && !exhausted;

          return (
            <div
              key={s.name}
              className={cn(
                "flex flex-col gap-3 rounded-2xl p-4 transition-colors",
                live ? "bg-surface dark:bg-white/[0.04]" : "bg-surface opacity-70 dark:bg-white/[0.02]",
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {live ? (
                      <CheckCircle2 className="size-3.5 shrink-0 text-ok" />
                    ) : (
                      <CircleDashed className="size-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <span className="truncate text-[13px] font-semibold text-foreground">{s.name}</span>
                  </div>
                  <p className="mt-0.5 truncate pl-5.5 text-xs text-muted-foreground">{s.detail}</p>
                </div>
                <span
                  className={cn(
                    "shrink-0 rounded-md px-2 py-0.5 text-xs font-medium tabular-nums",
                    !s.ok
                      ? "bg-black/[0.05] text-muted-foreground dark:bg-white/[0.07]"
                      : exhausted
                        ? "bg-destructive/12 text-destructive"
                        : "bg-ok-soft text-ok",
                  )}
                >
                  {!s.ok
                    ? "Not set"
                    : exhausted
                      ? "Exhausted"
                      : s.money
                        ? `$${remaining.toFixed(2)} left`
                        : `${remaining.toLocaleString()} left`}
                </span>
              </div>

              <div className="flex flex-col gap-1">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.09]">
                  {s.ok && (
                    <div
                      style={{ width: `${Math.max(pct > 0 ? 4 : 2, pct)}%` }}
                      className={cn(
                        "h-full rounded-lg transition-all duration-300",
                        pct >= 90
                          ? "bg-destructive"
                          : pct >= 65
                            ? "bg-warn"
                            : "bg-ok",
                      )}
                    />
                  )}
                </div>
                {s.ok && (
                  <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                    <span>{s.money ? `$${s.used.toFixed(2)} used` : `${s.used.toLocaleString()} ${s.unit} used`}</span>
                    <span>{s.money ? `$${s.total.toFixed(2)} cap` : `${s.total.toLocaleString()} cap`}</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Workspace & Reset Tab — Live inventory snapshot + Safe two-step workspace reset */
function WorkspaceTab({
  workspace,
  onResetDone,
}: {
  workspace: SettingsPayload["workspace"];
  onResetDone?: () => void;
}) {
  const router = useRouter();
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  const handleReset = async () => {
    setResetting(true);
    try {
      const response = await fetch("/api/settings/reset", { method: "POST" });
      const result = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!response.ok || !result.ok) throw new Error(result.error ?? "Could not reset workspace");
      toast.success("Workspace cleared — starting fresh");
      setConfirmReset(false);
      onResetDone?.();
      router.push("/discover");
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not reset workspace");
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="divide-y divide-[#f0f0f2] dark:divide-white/[0.07]">
      <SettingRow title="Connected networks" subtitle="Live ad libraries indexed into this workspace.">
        <div className="flex flex-wrap items-center gap-2">
          {["Facebook", "Instagram", "TikTok"].map((network) => (
            <span
              key={network}
              className="inline-flex items-center gap-1.5 rounded-lg bg-surface px-3 py-1.5 text-[13px] font-medium text-foreground dark:bg-white/[0.06]"
            >
              <span className="size-1.5 rounded-full bg-ok" />
              {network}
            </span>
          ))}
        </div>
      </SettingRow>

      <SettingRow title="Indexed library" subtitle="Real-time counts stored in your database.">
        <dl className="grid grid-cols-2 gap-3">
          {[
            { label: "Vetted brands", value: workspace.brands.toLocaleString() },
            { label: "Following", value: workspace.trackedBrands.toLocaleString() },
            { label: "Active ads", value: workspace.activeAds.toLocaleString() },
            { label: "Total stored", value: workspace.ads.toLocaleString() },
          ].map((item) => (
            <div key={item.label} className="rounded-2xl bg-surface px-4 py-3 dark:bg-white/[0.04]">
              <dt className="text-xs font-medium text-muted-foreground">{item.label}</dt>
              <dd className="mt-1 font-display text-lg font-medium tracking-[-0.02em] text-foreground tabular-nums">
                {item.value}
              </dd>
            </div>
          ))}
        </dl>
      </SettingRow>

      <SettingRow
        title="Reset workspace"
        subtitle="Clear brands, ads, boards, and discovery history. API keys stay intact."
      >
        <div className="flex items-center gap-3 pt-0.5">
          {confirmReset ? (
            <>
              <button
                type="button"
                disabled={resetting}
                onClick={() => setConfirmReset(false)}
                className="h-9 rounded-lg border border-border bg-card px-3 text-[13px] font-medium text-foreground shadow-2xs transition-colors hover:bg-surface-2 dark:border-white/[0.12] dark:bg-card"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resetting}
                onClick={() => void handleReset()}
                data-variant="primary" data-tone="danger" className="atria-btn"
              >
                {resetting ? <Loader2 className="size-3.5 animate-spin" /> : <RotateCcw className="size-3.5" />}
                Confirm reset
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              data-variant="outline" data-tone="danger" className="atria-btn"
            >
              <RotateCcw className="size-3.5" />
              Reset workspace
            </button>
          )}
        </div>
      </SettingRow>
    </div>
  );
}

"use client";

import {
  ArrowDown,
  ArrowUp,
  BadgeCheck,
  CornerDownLeft,
  Flame,
  Globe2,
  Hash,
  Loader2,
  MoreVertical,
  Palette,
  Plus,
  Radar,
  RotateCw,
  Search,
  Store,
  TrendingUp,
  X,
} from "@/components/icons";
import { AnimatePresence, motion } from "motion/react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  addBrandFromMeta,
  getRecentSearchBrands,
  getSearchBrandSummary,
  searchAll,
  searchMetaPages,
  type MetaBrandResult,
  type SearchBrand,
  type SearchResults,
} from "@/app/search-actions";
import { useAdPanel } from "@/components/ad/ad-panel";
import { BrandAvatar } from "@/components/brand-avatar";
import {
  CAMPAIGN_EVENTS,
  NICHE_ITEMS,
  TOKEN_COLORS,
  findEventPreset,
  keywordToken,
  matchEvents,
  matchNiches,
  matchStyles,
  nicheTokenById,
  parseKeywordParam,
  serializeKeywordTokens,
  styleTokenById,
  type SearchToken,
  type TokenColorKey,
} from "@/lib/search-tokens";
import { SEARCH_EVENT } from "@/components/shell/open-search";
import { cn } from "@/lib/utils";

const RECENT_STORAGE_KEY = "atria:recent-search-brands:v1";
const EASE = [0.22, 1, 0.36, 1] as const;

const compact = (n: number | null | undefined) =>
  n == null ? "" : Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);

function Highlight({ text, q }: { text: string; q: string }) {
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded-sm bg-black/[0.08] px-0.5 font-semibold text-foreground dark:bg-white/15">
        {text.slice(i, i + q.length)}
      </mark>
      {text.slice(i + q.length)}
    </>
  );
}

function KeyCap({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-grid h-7 min-w-7 place-items-center rounded-md border border-black/[0.09] bg-card px-1.5 font-sans text-xs font-medium text-muted-foreground shadow-xs dark:border-white/[0.12] dark:bg-white/[0.05] dark:text-muted-foreground",
        className,
      )}
    >
      {children}
    </kbd>
  );
}

function FooterKey({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-grid h-[22px] min-w-[22px] place-items-center rounded-md border border-black/[0.09] bg-card px-1.5 font-sans text-xs font-medium text-muted-foreground shadow-xs dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-muted-foreground",
        className,
      )}
    >
      {children}
    </kbd>
  );
}

type PaletteItem =
  | { key: string; type: "recent-brand"; brand: SearchBrand }
  | { key: string; type: "niche"; id: string; label: string; color: TokenColorKey }
  | { key: string; type: "event"; id: string; label: string; color: TokenColorKey; tag: string }
  | { key: string; type: "brand"; brand: SearchBrand }
  | { key: string; type: "style"; id: string; label: string; color: TokenColorKey }
  | { key: string; type: "custom"; label: string }
  | { key: string; type: "meta"; brand: MetaBrandResult }
  | {
      key: string;
      type: "ad";
      id: string;
      headline: string | null;
      body: string | null;
      brand: string | null;
      thumbnail_url: string | null;
      days_running: number | null;
    }
  | { key: string; type: "action"; href: string; label: string; shortcut: string };

const QUICK_ACTIONS = [
  { key: "action:discover", href: "/discover", label: "Discover Feed", shortcut: "D", icon: TrendingUp },
  { key: "action:brands", href: "/brands", label: "Brand Directory", shortcut: "B", icon: Store },
  { key: "action:tracking", href: "/tracking", label: "Tracking Radar", shortcut: "T", icon: Radar },
] as const;

const DEFAULT_STARTER_PILLS: SearchToken[] = [
  { kind: "event", id: "Black Friday", label: "Black Friday", color: "amber", meta: "Campaign" },
  { kind: "niche", id: "footwear", label: "Footwear", color: "indigo", meta: "Niche" },
  { kind: "niche", id: "skincare", label: "Skincare", color: "rose", meta: "Niche" },
];

function readStoredRecent(): SearchBrand[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as SearchBrand[]).slice(0, 4) : [];
  } catch {
    return [];
  }
}

function writeStoredRecent(brand: SearchBrand) {
  if (typeof window === "undefined") return;
  try {
    const prev = readStoredRecent().filter((b) => b.id !== brand.id);
    window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify([brand, ...prev].slice(0, 4)));
  } catch {
    // Ignore storage quota errors
  }
}

export function GlobalSearch() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const panel = useAdPanel();
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const [draftTokens, setDraftTokens] = useState<{ urlKey: string; tokens: SearchToken[] } | null>(null);
  const [brandCache, setBrandCache] = useState<Record<string, SearchBrand>>({});
  const [recentBrands, setRecentBrands] = useState<SearchBrand[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [open, setOpen] = useState(false);
  const [showAddPicker, setShowAddPicker] = useState(false);
  const [res, setRes] = useState<SearchResults | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [meta, setMeta] = useState<{ q: string; brands: MetaBrandResult[] } | null>(null);
  const [metaLoading, setMetaLoading] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);

  const reqId = useRef(0);
  const metaTriggeredId = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const metaTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedRecentRef = useRef(false);

  const urlQ = params.get("q") ?? "";
  const urlNiche = params.get("niche") ?? "";
  const urlBrand = params.get("brand") ?? "";
  const urlStyle = params.get("style") ?? "";
  const urlKey = `${urlQ}\u0000${urlNiche}\u0000${urlBrand}\u0000${urlStyle}`;

  useEffect(() => {
    if (!urlBrand || brandCache[urlBrand]) return;
    let alive = true;
    void getSearchBrandSummary(urlBrand).then((b) => {
      if (alive && b) setBrandCache((prev) => ({ ...prev, [b.id]: b }));
    });
    return () => {
      alive = false;
    };
  }, [urlBrand, brandCache]);

  // Load real recent / top active brands once when the palette opens
  useEffect(() => {
    if (!open || loadedRecentRef.current) return;
    loadedRecentRef.current = true;
    const stored = readStoredRecent();
    void getRecentSearchBrands().then((live) => {
      const merged = [...stored];
      for (const b of live) {
        if (!merged.some((m) => m.id === b.id)) merged.push(b);
      }
      if (merged.length) setRecentBrands(merged.slice(0, 4));
    });
  }, [open]);

  const urlTokens = useMemo<SearchToken[]>(() => {
    const next: SearchToken[] = [];
    for (const part of parseKeywordParam(urlQ)) {
      next.push(keywordToken(part));
    }
    const nTok = nicheTokenById(urlNiche);
    if (nTok) next.push(nTok);
    if (urlBrand) {
      const b = brandCache[urlBrand];
      next.push({
        kind: "brand",
        id: urlBrand,
        label: b?.name ?? "Brand",
        color: "emerald",
        avatar: b?.logo ?? b?.logo_small ?? null,
        meta: b?.category ?? "Brand",
      });
    }
    const sTok = styleTokenById(urlStyle);
    if (sTok) next.push(sTok);
    return next;
  }, [urlQ, urlNiche, urlBrand, urlStyle, brandCache]);

  const tokens = draftTokens && draftTokens.urlKey === urlKey ? draftTokens.tokens : urlTokens;
  const activeNiche = useMemo(() => tokens.find((t) => t.kind === "niche")?.id ?? null, [tokens]);
  const activeBrand = useMemo(() => tokens.find((t) => t.kind === "brand")?.id ?? null, [tokens]);
  const activeStyle = useMemo(() => tokens.find((t) => t.kind === "style")?.id ?? null, [tokens]);
  const activeKeywordSet = useMemo(
    () => new Set(tokens.filter((t) => t.kind === "event" || t.kind === "keyword").map((t) => t.id.toLowerCase())),
    [tokens],
  );

  const buildDiscoverUrl = useCallback(
    (nextTokens: SearchToken[]) => {
      const sp = new URLSearchParams(pathname === "/discover" ? params.toString() : "");
      sp.delete("q");
      sp.delete("niche");
      sp.delete("brand");
      sp.delete("style");
      sp.delete("limit");
      sp.delete("seed");

      const serializedQ = serializeKeywordTokens(nextTokens);
      if (serializedQ) sp.set("q", serializedQ);
      const nicheTok = nextTokens.find((t) => t.kind === "niche");
      if (nicheTok) sp.set("niche", nicheTok.id);
      const brandTok = nextTokens.find((t) => t.kind === "brand");
      if (brandTok) sp.set("brand", brandTok.id);
      const styleTok = nextTokens.find((t) => t.kind === "style");
      if (styleTok) sp.set("style", styleTok.id);

      const qs = sp.toString();
      return qs ? `/discover?${qs}` : "/discover";
    },
    [pathname, params],
  );

  const applyTokens = useCallback(
    (nextTokens: SearchToken[], opts?: { keepOpen?: boolean; clearInput?: boolean }) => {
      setDraftTokens({ urlKey, tokens: nextTokens });
      if (opts?.clearInput !== false) {
        setInputValue("");
        setRes(null);
        setMeta(null);
        setMetaError(null);
        setMetaLoading(false);
      }
      setActiveIdx(0);
      router.push(buildDiscoverUrl(nextTokens), { scroll: false });
      if (opts?.keepOpen) {
        setOpen(true);
        requestAnimationFrame(() => inputRef.current?.focus());
      } else {
        setOpen(false);
        setShowAddPicker(false);
        inputRef.current?.blur();
      }
    },
    [buildDiscoverUrl, router, urlKey],
  );

  const addToken = useCallback(
    (token: SearchToken, opts?: { keepOpen?: boolean }) => {
      let next: SearchToken[];
      if (token.kind === "niche" || token.kind === "brand" || token.kind === "style") {
        next = [...tokens.filter((t) => t.kind !== token.kind), token];
      } else {
        const exists = tokens.some(
          (t) => (t.kind === "event" || t.kind === "keyword") && t.id.toLowerCase() === token.id.toLowerCase(),
        );
        next = exists ? tokens : [...tokens, token];
      }
      applyTokens(next, { keepOpen: opts?.keepOpen, clearInput: true });
    },
    [tokens, applyTokens],
  );

  const removeToken = useCallback(
    (token: SearchToken) => {
      const next = tokens.filter((t) => !(t.kind === token.kind && t.id === token.id));
      applyTokens(next, { keepOpen: true, clearInput: false });
    },
    [tokens, applyTokens],
  );

  const clearTimers = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (metaTimer.current) {
      clearTimeout(metaTimer.current);
      metaTimer.current = null;
    }
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    setShowAddPicker(false);
    inputRef.current?.blur();
  }, []);

  const runMeta = useCallback(async (term: string, id: number, force = false) => {
    if (!force && metaTriggeredId.current === id) return;
    metaTriggeredId.current = id;
    if (metaTimer.current) {
      clearTimeout(metaTimer.current);
      metaTimer.current = null;
    }
    setMetaLoading(true);
    setMetaError(null);
    try {
      const r = await searchMetaPages(term);
      if (id !== reqId.current) return;
      if (r.ok) {
        setMeta({ q: term, brands: r.brands });
      } else {
        setMeta({ q: term, brands: [] });
        setMetaError(r.error);
      }
    } finally {
      if (id === reqId.current) setMetaLoading(false);
    }
  }, []);

  const onInputChange = (nextVal: string) => {
    setInputValue(nextVal);
    setOpen(true);
    setActiveIdx(0);
    setShowAddPicker(false);
    clearTimers();
    const term = nextVal.trim();
    if (!term) {
      reqId.current++;
      setRes(null);
      setMeta(null);
      setMetaError(null);
      setLoading(false);
      setMetaLoading(false);
      return;
    }
    setLoading(true);
    const id = ++reqId.current;
    timer.current = setTimeout(async () => {
      const data = await searchAll(term, {
        niche: activeNiche ?? undefined,
        brandId: activeBrand ?? undefined,
      });
      if (id !== reqId.current) return;
      setRes(data);
      setLoading(false);
      setActiveIdx(0);
      const hasBrandMatch = data.brands.some((b) => b.name.toLowerCase().includes(term.toLowerCase()));
      const nicheHit = matchNiches(term, activeNiche).length > 0;
      const eventHit = matchEvents(term, activeKeywordSet).length > 0;
      if (term.length >= 2 && !hasBrandMatch && !nicheHit && !eventHit) {
        metaTimer.current = setTimeout(() => void runMeta(term, id), 380);
      }
    }, 130);
  };

  // Close on outside click + global Cmd/Ctrl+K and shortcut keys while open
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const inField = el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (open) {
          close();
        } else {
          setOpen(true);
          requestAnimationFrame(() => inputRef.current?.focus());
        }
        return;
      }

      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey && !inField) {
        e.preventDefault();
        setOpen(true);
        requestAnimationFrame(() => inputRef.current?.focus());
        return;
      }

      if (open && (e.metaKey || e.ctrlKey)) {
        const keyLower = e.key.toLowerCase();
        const action = QUICK_ACTIONS.find((a) => a.shortcut.toLowerCase() === keyLower);
        if (action) {
          e.preventDefault();
          close();
          router.push(action.href);
        }
      }
    };

    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
        setShowAddPicker(false);
      }
    };

    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open, close, router]);

  useEffect(() => () => clearTimers(), [clearTimers]);

  // The search icons in the sidebar and the phone bar open it.
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(SEARCH_EVENT, show);
    return () => window.removeEventListener(SEARCH_EVENT, show);
  }, []);
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const term = inputValue.trim();

  const nicheMatches = useMemo(
    () => (term ? matchNiches(term, activeNiche).slice(0, 3) : []),
    [term, activeNiche],
  );
  const eventMatches = useMemo(
    () => (term ? matchEvents(term, activeKeywordSet).slice(0, 2) : []),
    [term, activeKeywordSet],
  );
  const styleMatches = useMemo(
    () => (term ? matchStyles(term, activeStyle).slice(0, 2) : []),
    [term, activeStyle],
  );

  // Live accent color morphing when typing a niche/event or when a colored niche/event token is active
  const previewColor = useMemo<TokenColorKey | null>(() => {
    if (term) {
      const topNiche = nicheMatches[0];
      if (topNiche) return topNiche.color;
      const topEvent = eventMatches[0];
      if (topEvent) return topEvent.color;
      const topStyle = styleMatches[0];
      if (topStyle) return topStyle.color;
    }
    const lastColored = [...tokens].reverse().find((t) => t.kind === "niche" || t.kind === "event" || t.kind === "style");
    return lastColored?.color ?? null;
  }, [term, nicheMatches, eventMatches, styleMatches, tokens]);

  const previewStyle = previewColor ? TOKEN_COLORS[previewColor] : null;

  const ghostSuffix = useMemo(() => {
    if (!term) return "";
    const topLabel = nicheMatches[0]?.label ?? eventMatches[0]?.label ?? styleMatches[0]?.label ?? "";
    if (!topLabel || !topLabel.toLowerCase().startsWith(term.toLowerCase())) return "";
    return topLabel.slice(term.length);
  }, [term, nicheMatches, eventMatches, styleMatches]);

  const existingBrandNames = useMemo(
    () => new Set((res?.brands ?? []).map((b) => b.name.toLowerCase())),
    [res],
  );
  const visibleMetaBrands = useMemo(
    () => (meta && meta.q === term ? meta.brands.filter((m) => !existingBrandNames.has(m.name.toLowerCase())).slice(0, 3) : []),
    [meta, term, existingBrandNames],
  );

  // Unified keyboard-navigable list matching the exact visible rows
  const items = useMemo<PaletteItem[]>(() => {
    const out: PaletteItem[] = [];
    if (!term) {
      for (const b of recentBrands.slice(0, 4)) {
        out.push({ key: `recent:${b.id}`, type: "recent-brand", brand: b });
      }
      for (const a of QUICK_ACTIONS) {
        out.push({ key: a.key, type: "action", href: a.href, label: a.label, shortcut: a.shortcut });
      }
      return out;
    }

    for (const n of nicheMatches) {
      out.push({ key: `niche:${n.id}`, type: "niche", id: n.id, label: n.label, color: n.color });
    }
    for (const ev of eventMatches) {
      out.push({ key: `event:${ev.id}`, type: "event", id: ev.id, label: ev.label, color: ev.color, tag: ev.tag });
    }
    for (const b of (res?.brands ?? []).slice(0, 4)) {
      out.push({ key: `brand:${b.id}`, type: "brand", brand: b });
    }
    for (const st of styleMatches) {
      out.push({ key: `style:${st.id}`, type: "style", id: st.id, label: st.label, color: st.color });
    }
    const exactPreset = Boolean(findEventPreset(term)) || nicheMatches.some((n) => n.label.toLowerCase() === term.toLowerCase());
    if (!exactPreset && !activeKeywordSet.has(term.toLowerCase())) {
      out.push({ key: `custom:${term.toLowerCase()}`, type: "custom", label: term });
    }
    for (const a of (res?.ads ?? []).slice(0, 3)) {
      out.push({
        key: `ad:${a.id}`,
        type: "ad",
        id: a.id,
        headline: a.headline,
        body: a.body,
        brand: a.brand,
        thumbnail_url: a.thumbnail_url,
        days_running: a.days_running,
      });
    }
    for (const m of visibleMetaBrands) {
      out.push({ key: `meta:${m.pages[0]?.page_id ?? m.name}`, type: "meta", brand: m });
    }
    for (const a of QUICK_ACTIONS) {
      out.push({ key: a.key, type: "action", href: a.href, label: a.label, shortcut: a.shortcut });
    }
    return out;
  }, [term, recentBrands, nicheMatches, eventMatches, styleMatches, res, activeKeywordSet, visibleMetaBrands]);

  const handleAddMeta = useCallback(
    async (b: MetaBrandResult) => {
      if (adding) return;
      setAdding(b.name);
      try {
        const r = await addBrandFromMeta({ name: b.name, pages: b.pages, niche: activeNiche });
        if (!r.ok) {
          toast.error(r.error);
          return;
        }
        toast.success(
          r.initialAds > 0
            ? `Added ${b.name} (${r.initialAds} Facebook ads ready)`
            : `Added ${b.name} — fetching Facebook ads`,
        );
        close();
        router.push(`/brands/${r.brandId}`);
      } finally {
        setAdding(null);
      }
    },
    [adding, activeNiche, close, router],
  );

  const selectBrand = useCallback(
    (brand: SearchBrand, asFilter: boolean) => {
      writeStoredRecent(brand);
      setRecentBrands((prev) => [brand, ...prev.filter((b) => b.id !== brand.id)].slice(0, 4));
      setBrandCache((prev) => ({ ...prev, [brand.id]: brand }));
      if (asFilter) {
        addToken(
          {
            kind: "brand",
            id: brand.id,
            label: brand.name,
            color: "emerald",
            avatar: brand.logo ?? brand.logo_small ?? null,
            meta: brand.category ?? "Brand",
          },
          { keepOpen: false },
        );
      } else {
        close();
        router.push(`/brands/${brand.id}`);
      }
    },
    [addToken, close, router],
  );

  const selectItem = useCallback(
    (item: PaletteItem) => {
      if (item.type === "niche") {
        addToken({ kind: "niche", id: item.id, label: item.label, color: item.color, meta: "Niche" }, { keepOpen: true });
      } else if (item.type === "event") {
        addToken({ kind: "event", id: item.label, label: item.label, color: item.color, meta: item.tag }, { keepOpen: true });
      } else if (item.type === "style") {
        addToken({ kind: "style", id: item.id, label: item.label, color: item.color, meta: "Style" }, { keepOpen: true });
      } else if (item.type === "custom") {
        addToken(keywordToken(item.label), { keepOpen: true });
      } else if (item.type === "brand") {
        // When user already has a scene/keyword/niche active, selecting a brand filters ads to that brand + scene; otherwise jump to brand!
        selectBrand(item.brand, tokens.length > 0);
      } else if (item.type === "recent-brand") {
        selectBrand(item.brand, tokens.length > 0);
      } else if (item.type === "ad") {
        close();
        panel.open(item.id);
      } else if (item.type === "meta") {
        void handleAddMeta(item.brand);
      } else if (item.type === "action") {
        close();
        router.push(item.href);
      }
    },
    [addToken, selectBrand, tokens.length, close, panel, handleAddMeta, router],
  );

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) setOpen(true);
      setActiveIdx((i) => (items.length ? (i + 1) % items.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) setOpen(true);
      setActiveIdx((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
    } else if (e.key === "Tab" && ghostSuffix) {
      e.preventDefault();
      const firstMatch = items.find((it) => it.type === "niche" || it.type === "event" || it.type === "style");
      if (firstMatch) selectItem(firstMatch);
    } else if (e.key === "Backspace" && !inputValue && tokens.length > 0) {
      e.preventDefault();
      removeToken(tokens[tokens.length - 1]!);
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "Enter") {
      e.preventDefault();
      const current = items[activeIdx];
      if (current && (term || open)) {
        selectItem(current);
      } else if (term) {
        addToken(keywordToken(term), { keepOpen: false });
      }
    }
  };

  const idxOf = (key: string) => items.findIndex((it) => it.key === key);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="search"
          className="fixed inset-0 z-[70] flex justify-center bg-[#1f1e1c]/40 p-4 pt-[10vh]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
        >
          <motion.div
            ref={boxRef}
            role="dialog"
            aria-modal="true"
            aria-label="Search"
            className="flex h-fit max-h-[78vh] w-full max-w-[640px] flex-col overflow-hidden bg-card text-foreground shadow-[var(--shadow-pop)]"
            initial={{ opacity: 0, y: -14, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.985 }}
            transition={{ type: "spring", stiffness: 460, damping: 36 }}
          >
      <div
        onClick={() => {
          setOpen(true);
          inputRef.current?.focus();
        }}
        className="flex min-h-16 w-full shrink-0 cursor-text items-center gap-3.5 px-5 py-2"
      >
        <Search
          className={cn(
            "size-[18px] shrink-0 transition-colors duration-200",
            previewStyle ? "text-foreground" : "text-muted-foreground",
          )}
          strokeWidth={1.9}
        />

        {/* Inline active pills (compact) + input with ghost completion */}
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          {tokens.map((tok) => {
            const c = TOKEN_COLORS[tok.color];
            return (
              <span
                key={`bar:${tok.kind}:${tok.id}`}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-full px-2 text-[13px] font-medium transition-colors",
                  c.pill,
                )}
              >
                {tok.kind === "brand" ? (
                  <BrandAvatar name={tok.label} src={tok.avatar ?? null} className="size-4 text-[10px]" />
                ) : (
                  <span className={cn("size-1.5 rounded-full", c.dot)} />
                )}
                <span className="max-w-[140px] truncate">{tok.label}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    removeToken(tok);
                  }}
                  className="-mr-0.5 grid size-4 place-items-center rounded-md opacity-60 transition-opacity hover:opacity-100"
                  aria-label={`Remove ${tok.label}`}
                >
                  <X className="size-3" />
                </button>
              </span>
            );
          })}

          <div className="relative flex min-w-[120px] flex-1 items-center">
            {ghostSuffix && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 flex items-center whitespace-pre font-display text-lg text-transparent"
              >
                <span>{inputValue}</span>
                <span className="text-muted-foreground opacity-65">
                  {ghostSuffix}
                </span>
              </span>
            )}
            <input
              ref={inputRef}
              value={inputValue}
              onFocus={() => setOpen(true)}
              onChange={(e) => onInputChange(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={tokens.length > 0 ? "Add brand, niche or keyword..." : "Search brands, products or niches"}
              className="w-full bg-transparent py-1 font-display text-lg text-foreground outline-none placeholder:text-muted-foreground"
              role="combobox"
              aria-label="Global search"
              aria-expanded={open}
              aria-controls="global-search-palette"
            />
          </div>
        </div>

        {/* Right controls: spinner / clear + separated ⌘ K keycaps exactly like Image 1 */}
        <div className="flex shrink-0 items-center gap-1.5">
          {loading && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
          {(inputValue || tokens.length > 0) && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setInputValue("");
                applyTokens([], { keepOpen: true, clearInput: true });
              }}
              className="grid size-7 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/65"
              aria-label="Clear search"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      </div>

          <div id="global-search-palette" className="min-h-0 flex-1 overflow-y-auto border-t">
            {/* SECTION 1: Searching For */}
            <div className="border-b border-black/[0.06] px-5 pt-4 pb-4 dark:border-white/[0.07]">
              <p className="mb-2.5 text-xs font-medium text-muted-foreground dark:text-muted-foreground">
                Filter ads by
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {tokens.length > 0 ? (
                  tokens.map((tok) => {
                    const c = TOKEN_COLORS[tok.color];
                    return (
                      <span
                        key={`sf:${tok.kind}:${tok.id}`}
                        className={cn(
                          "inline-flex h-[30px] items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-colors",
                          c.pill,
                        )}
                      >
                        <span className={cn("size-1.5 rounded-full", c.dot)} />
                        <span>{tok.label}</span>
                        <button
                          type="button"
                          onClick={() => removeToken(tok)}
                          className="-mr-1 grid size-4 place-items-center rounded-md opacity-60 transition-opacity hover:opacity-100"
                          aria-label={`Remove ${tok.label}`}
                        >
                          <X className="size-3" />
                        </button>
                      </span>
                    );
                  })
                ) : (
                  DEFAULT_STARTER_PILLS.map((pill) => (
                    <button
                      key={`starter:${pill.kind}:${pill.id}`}
                      type="button"
                      onClick={() => addToken(pill, { keepOpen: true })}
                      className="inline-flex h-[30px] items-center gap-1.5 rounded-lg border border-black/[0.1] bg-card px-3 text-[13px] font-medium text-foreground transition-colors hover:border-black/[0.18] hover:bg-surface-2 dark:border-white/[0.12] dark:bg-white/[0.03] dark:text-foreground dark:hover:bg-white/[0.06]"
                    >
                      <span>{pill.label}</span>
                      <Plus className="size-3 text-muted-foreground" />
                    </button>
                  ))
                )}

                <button
                  type="button"
                  onClick={() => setShowAddPicker((v) => !v)}
                  className={cn(
                    "inline-flex h-[30px] items-center gap-1 rounded-lg border px-3 text-[13px] font-medium transition-colors",
                    showAddPicker
                      ? "border-foreground bg-ink text-white dark:border-white dark:bg-white dark:text-black"
                      : "border-black/[0.1] bg-card text-foreground hover:bg-surface-2 dark:border-white/[0.12] dark:bg-white/[0.03] dark:text-foreground dark:hover:bg-white/[0.06]",
                  )}
                >
                  <span>More</span>
                </button>
              </div>

              {/* Expandable Niche & Campaign Picker when "Add New" is clicked */}
              <AnimatePresence initial={false}>
                {showAddPicker && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.16, ease: EASE }}
                    className="overflow-hidden"
                  >
                    <div className="mt-3 space-y-2.5 border-t border-black/[0.05] pt-3 dark:border-white/[0.06]">
                      <div>
                        <p className="mb-1.5 text-xs font-medium text-muted-foreground">Campaigns & Moments</p>
                        <div className="flex flex-wrap gap-1.5">
                          {CAMPAIGN_EVENTS.slice(0, 6).map((ev) => {
                            const c = TOKEN_COLORS[ev.color];
                            const selected = activeKeywordSet.has(ev.label.toLowerCase());
                            return (
                              <button
                                key={ev.id}
                                type="button"
                                onClick={() =>
                                  addToken(
                                    { kind: "event", id: ev.label, label: ev.label, color: ev.color, meta: ev.tag },
                                    { keepOpen: true },
                                  )
                                }
                                className={cn(
                                  "inline-flex h-7 items-center gap-1.5 rounded-full px-2 text-xs font-medium transition-all",
                                  selected
                                    ? c.pill
                                    : "border border-black/[0.08] bg-card text-muted-foreground hover:bg-surface-2 dark:border-white/[0.1] dark:bg-white/[0.03] dark:text-foreground",
                                )}
                              >
                                <span className={cn("size-1.5 rounded-full", c.dot)} />
                                {ev.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div>
                        <p className="mb-1.5 text-xs font-medium text-muted-foreground">Niches & Industries</p>
                        <div className="flex flex-wrap gap-1.5">
                          {NICHE_ITEMS.map((n) => {
                            const c = TOKEN_COLORS[n.color];
                            const selected = activeNiche === n.id;
                            return (
                              <button
                                key={n.id}
                                type="button"
                                onClick={() =>
                                  addToken(
                                    { kind: "niche", id: n.id, label: n.label, color: n.color, meta: "Niche" },
                                    { keepOpen: true },
                                  )
                                }
                                className={cn(
                                  "inline-flex h-7 items-center gap-1.5 rounded-full px-2 text-xs font-medium transition-all",
                                  selected
                                    ? c.pill
                                    : "border border-black/[0.08] bg-card text-muted-foreground hover:bg-surface-2 dark:border-white/[0.1] dark:bg-white/[0.03] dark:text-foreground",
                                )}
                              >
                                <span className={cn("size-1.5 rounded-full", c.dot)} />
                                {n.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* SECTION 2: Recent (when idle) OR Live Suggestions (when typing) */}
            <div className="border-b border-black/[0.06] px-3 py-3 dark:border-white/[0.07]">
              {!term ? (
                <>
                  <p className="mb-1.5 px-2 text-xs font-medium text-muted-foreground dark:text-muted-foreground">
                    Recent
                  </p>
                  {recentBrands.length > 0 ? (
                    <div className="space-y-0.5">
                      {recentBrands.slice(0, 4).map((b) => {
                        const rowKey = `recent:${b.id}`;
                        const active = idxOf(rowKey) === activeIdx;
                        return (
                          <button
                            key={rowKey}
                            type="button"
                            onMouseEnter={() => setActiveIdx(idxOf(rowKey))}
                            onClick={() => selectBrand(b, tokens.length > 0)}
                            className={cn(
                              "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors",
                              active ? "bg-surface dark:bg-white/[0.06]" : "hover:bg-surface-2 dark:hover:bg-white/[0.04]",
                            )}
                          >
                            <BrandAvatar
                              name={b.name}
                              src={b.logo ?? b.logo_small}
                              className="size-7 shrink-0 rounded-lg text-xs font-semibold"
                            />
                            <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground dark:text-foreground">
                              {b.name}
                            </span>
                            <span className="shrink-0 rounded-md bg-surface px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums dark:bg-white/[0.08] dark:text-muted-foreground">
                              {b.ads.toLocaleString()} ads
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="px-2 py-4 text-[13px] text-muted-foreground">Loading recent brands...</div>
                  )}
                </>
              ) : (
                <>
                  <div className="mb-1.5 flex items-center justify-between px-2">
                    <p className="text-xs font-medium text-muted-foreground dark:text-muted-foreground">Suggestions</p>
                    {res && res.totalAds > 0 && (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {res.totalAds.toLocaleString()} matching ads
                      </span>
                    )}
                  </div>

                  <div className="space-y-0.5">
                    {/* Matched Niches */}
                    {nicheMatches.map((n) => {
                      const rowKey = `niche:${n.id}`;
                      const active = idxOf(rowKey) === activeIdx;
                      const c = TOKEN_COLORS[n.color];
                      return (
                        <button
                          key={rowKey}
                          type="button"
                          onMouseEnter={() => setActiveIdx(idxOf(rowKey))}
                          onClick={() =>
                            addToken(
                              { kind: "niche", id: n.id, label: n.label, color: n.color, meta: "Niche" },
                              { keepOpen: true },
                            )
                          }
                          className={cn(
                            "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors",
                            active ? "bg-surface dark:bg-white/[0.06]" : "hover:bg-surface-2 dark:hover:bg-white/[0.04]",
                          )}
                        >
                          <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg", c.lens)}>
                            <span className={cn("size-2.5 rounded-full", c.dot)} />
                          </span>
                          <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground dark:text-foreground">
                            <Highlight text={n.label} q={term} />
                          </span>
                          <span className={cn("shrink-0 rounded-md px-2 py-0.5 text-xs font-medium", c.badge)}>
                            Niche
                          </span>
                        </button>
                      );
                    })}

                    {/* Matched Campaigns / Events */}
                    {eventMatches.map((ev) => {
                      const rowKey = `event:${ev.id}`;
                      const active = idxOf(rowKey) === activeIdx;
                      const c = TOKEN_COLORS[ev.color];
                      return (
                        <button
                          key={rowKey}
                          type="button"
                          onMouseEnter={() => setActiveIdx(idxOf(rowKey))}
                          onClick={() =>
                            addToken(
                              { kind: "event", id: ev.label, label: ev.label, color: ev.color, meta: ev.tag },
                              { keepOpen: true },
                            )
                          }
                          className={cn(
                            "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors",
                            active ? "bg-surface dark:bg-white/[0.06]" : "hover:bg-surface-2 dark:hover:bg-white/[0.04]",
                          )}
                        >
                          <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg", c.lens)}>
                            <Flame className="size-3.5" />
                          </span>
                          <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground dark:text-foreground">
                            <Highlight text={ev.label} q={term} />
                          </span>
                          <span className={cn("shrink-0 rounded-md px-2 py-0.5 text-xs font-medium", c.badge)}>
                            {ev.tag}
                          </span>
                        </button>
                      );
                    })}

                    {/* Matched Library Brands */}
                    {(res?.brands ?? []).slice(0, 4).map((b) => {
                      const rowKey = `brand:${b.id}`;
                      const active = idxOf(rowKey) === activeIdx;
                      return (
                        <button
                          key={rowKey}
                          type="button"
                          onMouseEnter={() => setActiveIdx(idxOf(rowKey))}
                          onClick={() => selectBrand(b, tokens.length > 0)}
                          className={cn(
                            "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors",
                            active ? "bg-surface dark:bg-white/[0.06]" : "hover:bg-surface-2 dark:hover:bg-white/[0.04]",
                          )}
                        >
                          <BrandAvatar
                            name={b.name}
                            src={b.logo ?? b.logo_small}
                            className="size-7 shrink-0 rounded-lg text-xs font-semibold"
                          />
                          <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground dark:text-foreground">
                            <Highlight text={b.name} q={term} />
                          </span>
                          <span className="shrink-0 rounded-md bg-surface px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums dark:bg-white/[0.08] dark:text-muted-foreground">
                            {b.ads.toLocaleString()} ads
                          </span>
                        </button>
                      );
                    })}

                    {/* Matched Visual Styles */}
                    {styleMatches.map((st) => {
                      const rowKey = `style:${st.id}`;
                      const active = idxOf(rowKey) === activeIdx;
                      const c = TOKEN_COLORS[st.color];
                      return (
                        <button
                          key={rowKey}
                          type="button"
                          onMouseEnter={() => setActiveIdx(idxOf(rowKey))}
                          onClick={() =>
                            addToken(
                              { kind: "style", id: st.id, label: st.label, color: st.color, meta: "Style" },
                              { keepOpen: true },
                            )
                          }
                          className={cn(
                            "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors",
                            active ? "bg-surface dark:bg-white/[0.06]" : "hover:bg-surface-2 dark:hover:bg-white/[0.04]",
                          )}
                        >
                          <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg", c.lens)}>
                            <Palette className="size-3.5" />
                          </span>
                          <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground dark:text-foreground">
                            <Highlight text={st.label} q={term} />
                          </span>
                          <span className={cn("shrink-0 rounded-md px-2 py-0.5 text-xs font-medium", c.badge)}>
                            Format
                          </span>
                        </button>
                      );
                    })}

                    {/* Custom Keyword Filter Row */}
                    {items
                      .filter((it): it is Extract<PaletteItem, { type: "custom" }> => it.type === "custom")
                      .map((it) => {
                        const active = idxOf(it.key) === activeIdx;
                        return (
                          <button
                            key={it.key}
                            type="button"
                            onMouseEnter={() => setActiveIdx(idxOf(it.key))}
                            onClick={() => addToken(keywordToken(it.label), { keepOpen: true })}
                            className={cn(
                              "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors",
                              active ? "bg-surface dark:bg-white/[0.06]" : "hover:bg-surface-2 dark:hover:bg-white/[0.04]",
                            )}
                          >
                            <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-surface text-muted-foreground dark:bg-white/[0.08]">
                              <Hash className="size-3.5" />
                            </span>
                            <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground dark:text-foreground">
                              Filter ads by &ldquo;{it.label}&rdquo;
                            </span>
                            <span className="shrink-0 rounded-md bg-surface px-2 py-0.5 text-xs font-medium text-muted-foreground dark:bg-white/[0.08]">
                              Keyword
                            </span>
                          </button>
                        );
                      })}

                    {/* Matched Ads */}
                    {(res?.ads ?? []).slice(0, 3).map((a) => {
                      const rowKey = `ad:${a.id}`;
                      const active = idxOf(rowKey) === activeIdx;
                      return (
                        <button
                          key={rowKey}
                          type="button"
                          onMouseEnter={() => setActiveIdx(idxOf(rowKey))}
                          onClick={() => {
                            close();
                            panel.open(a.id);
                          }}
                          className={cn(
                            "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors",
                            active ? "bg-surface dark:bg-white/[0.06]" : "hover:bg-surface-2 dark:hover:bg-white/[0.04]",
                          )}
                        >
                          <div className="size-7 shrink-0 overflow-hidden rounded-lg bg-surface">
                            {a.thumbnail_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={a.thumbnail_url} alt="" className="size-full object-cover" />
                            ) : (
                              <div className="grid size-full place-items-center text-[11px] font-semibold text-muted-foreground">
                                Ad
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-foreground dark:text-foreground">
                              {a.headline || a.body?.slice(0, 60) || "Untitled ad"}
                            </p>
                          </div>
                          <span className="shrink-0 rounded-md bg-surface px-2 py-0.5 text-xs font-medium text-muted-foreground dark:bg-white/[0.08]">
                            {a.brand ?? (a.days_running != null ? `${a.days_running}d live` : "Ad")}
                          </span>
                        </button>
                      );
                    })}

                    {/* Live Facebook Ad Library Brand Lookup */}
                    {metaLoading && (
                      <div className="flex items-center gap-3 px-2 py-2 text-[13px] text-muted-foreground">
                        <Loader2 className="size-3.5 animate-spin" />
                        <span>Searching Facebook Ad Library for &ldquo;{term}&rdquo;…</span>
                      </div>
                    )}

                    {visibleMetaBrands.map((m) => {
                      const rowKey = `meta:${m.pages[0]?.page_id ?? m.name}`;
                      const active = idxOf(rowKey) === activeIdx;
                      const busy = adding === m.name;
                      return (
                        <button
                          key={rowKey}
                          type="button"
                          disabled={Boolean(adding)}
                          onMouseEnter={() => setActiveIdx(idxOf(rowKey))}
                          onClick={() => void handleAddMeta(m)}
                          className={cn(
                            "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors",
                            active ? "bg-surface dark:bg-white/[0.06]" : "hover:bg-surface-2 dark:hover:bg-white/[0.04]",
                          )}
                        >
                          <BrandAvatar name={m.name} src={m.image} className="size-7 shrink-0 rounded-lg text-xs" />
                          <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-sm font-medium text-foreground dark:text-foreground">
                            <span className="truncate">{m.name}</span>
                            {m.verified && <BadgeCheck className="size-3.5 shrink-0 text-blue-500" />}
                          </span>
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-ink px-2 py-0.5 text-xs font-medium text-white dark:bg-white dark:text-black">
                            {busy ? <Loader2 className="size-3 animate-spin" /> : <Plus className="size-3" />}
                            {busy ? "Adding…" : m.likes ? `${compact(m.likes)} · Add` : "Add Brand"}
                          </span>
                        </button>
                      );
                    })}

                    {!metaLoading && term.length >= 2 && visibleMetaBrands.length === 0 && (
                      <button
                        type="button"
                        onClick={() => void runMeta(term, reqId.current, true)}
                        className="mt-1 flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-[13px] font-medium text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground dark:hover:bg-white/[0.04]"
                      >
                        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-surface text-muted-foreground dark:bg-white/[0.08]">
                          {metaError ? <RotateCw className="size-3.5" /> : <Globe2 className="size-3.5" />}
                        </span>
                        <span className="flex-1 truncate">
                          {metaError ? `Retry Facebook lookup for "${term}"` : `Search Facebook Ad Library for "${term}"`}
                        </span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* SECTION 3: Quick Actions — matches Image 1 */}
            <div className="px-3 py-3">
              <p className="mb-1.5 px-2 text-xs font-medium text-muted-foreground dark:text-muted-foreground">
                Go to
              </p>
              <div className="space-y-0.5">
                {QUICK_ACTIONS.map((action) => {
                  const Icon = action.icon;
                  const active = idxOf(action.key) === activeIdx;
                  return (
                    <button
                      key={action.key}
                      type="button"
                      onMouseEnter={() => setActiveIdx(idxOf(action.key))}
                      onClick={() => {
                        close();
                        router.push(action.href);
                      }}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors",
                        active ? "bg-surface dark:bg-white/[0.06]" : "hover:bg-surface-2 dark:hover:bg-white/[0.04]",
                      )}
                    >
                      <span className="grid size-7 shrink-0 place-items-center rounded-md bg-surface text-muted-foreground dark:bg-white/[0.08] dark:text-muted-foreground">
                        <Icon className="size-[15px]" strokeWidth={1.8} />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground dark:text-foreground">
                        {action.label}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        <KeyCap>⌘</KeyCap>
                        <KeyCap>{action.shortcut}</KeyCap>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

          </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

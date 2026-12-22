"use client";

import { LayoutGroup, motion } from "motion/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect } from "react";
import { BrandAvatar } from "@/components/brand-avatar";
import { Logo } from "@/components/brand/logo";
import { PanelLeft, Plus, Search } from "@/components/icons";
import { useSettingsModal } from "@/components/settings/settings-modal";
import { openSearch } from "@/components/shell/open-search";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import { useWorkspace } from "@/components/shell/workspace";
import { useAppearancePrefs } from "@/lib/appearance-prefs";
import { useFold } from "@/lib/fold";
import { NAV, NAV_FOOTER, type NavItem } from "@/lib/nav";
import { cn } from "@/lib/utils";

/** Seven logos and the "follow" tile make two full rows. */
const MAX_LOGOS = 7;
/** Text that goes away when the sidebar is folded to icons. */
const FOLDS = "in-data-[sidebar=collapsed]:lg:sr-only";
const ROW =
  "group/nav relative flex h-11 w-full items-center gap-3.5 px-3.5 font-display text-[15px] font-medium tracking-[-0.01em] outline-none focus-visible:ring-2 focus-visible:ring-ring in-data-[sidebar=collapsed]:lg:justify-center in-data-[sidebar=collapsed]:lg:px-0";
const ICON_BUTTON =
  "grid size-9 shrink-0 place-items-center rounded-full text-foreground outline-none transition-colors duration-150 hover:bg-foreground/[0.07] focus-visible:ring-2 focus-visible:ring-ring";

/** A place. The current one sits on its section's colour, and the block slides from one to the next. */
function NavRow({ item, active, tileId, onNavigate }: { item: NavItem; active: boolean; tileId?: string; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <Link href={item.href} data-tone={item.tone} prefetch={true} onClick={onNavigate} aria-current={active ? "page" : undefined} title={item.label} className={cn(ROW, active ? "text-[#1f1e1c]" : "text-foreground")}>
      {active ? (
        <motion.span layoutId={tileId} className="tone-fill absolute inset-0" transition={{ type: "spring", stiffness: 420, damping: 36, mass: 0.8 }} />
      ) : (
        <span aria-hidden className="absolute inset-0 bg-foreground/[0.06] opacity-0 transition-opacity duration-150 group-hover/nav:opacity-100" />
      )}
      <Icon className="relative size-5 shrink-0" />
      <span className={cn("relative truncate transition-transform duration-300 ease-[var(--ease-out-quart)] group-hover/nav:translate-x-0.5", FOLDS)}>{item.label}</span>
    </Link>
  );
}

/** The brands you follow, as logos. A red dot means new ads this week. */
function Following({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  const { brands } = useWorkspace();
  const first = brands.slice(0, MAX_LOGOS);
  const open = brands.find((b) => pathname === `/tracking/${b.id}`);
  const shown = open && !first.includes(open) ? [...first.slice(0, MAX_LOGOS - 1), open] : first;
  return (
    <section aria-label="Following" className="flex flex-col gap-3 px-3.5">
      <span className={cn("text-[13px] text-muted-foreground", FOLDS)}>Following</span>
      <div className="grid grid-cols-4 gap-2 in-data-[sidebar=collapsed]:lg:grid-cols-1">
        {shown.map((b, i) => {
          const on = b === open;
          const label = b.new7 ? `${b.name}, ${b.new7} new ads this week` : b.name;
          return (
            <Link
              key={b.id}
              href={`/tracking/${b.id}`}
              onClick={onNavigate}
              aria-current={on ? "page" : undefined}
              aria-label={label}
              title={label}
              className={cn(
                "relative aspect-square bg-white outline-none ring-1 ring-foreground/10 transition-[transform,box-shadow] duration-200 ease-[var(--ease-out-quart)] hover:-translate-y-0.5 hover:ring-foreground/40 focus-visible:ring-2 focus-visible:ring-ring",
                on && "ring-2 ring-foreground hover:ring-foreground",
                i > 3 && "in-data-[sidebar=collapsed]:lg:hidden",
              )}
            >
              <BrandAvatar name={b.name} src={b.logo_url} fallbackSrc={b.logo_small} domain={b.domain} className="absolute inset-0 size-full text-xs text-[#1f1e1c]" />
              {b.new7 > 0 && <span aria-hidden className="absolute -top-1 -right-1 size-2.5 rounded-full border-2 border-shell bg-[var(--c-red)]" />}
            </Link>
          );
        })}
        <Link href="/brands" onClick={onNavigate} aria-label="Follow a brand" title="Follow a brand" className="grid aspect-square place-items-center text-muted-foreground outline-none ring-1 ring-foreground/15 transition-colors duration-150 hover:bg-foreground hover:text-background focus-visible:ring-2 focus-visible:ring-ring">
          <Plus className="size-4" />
        </Link>
      </div>
    </section>
  );
}

function FollowingSkeleton() {
  return (
    <div className="grid grid-cols-4 gap-2 px-3.5 pt-8 in-data-[sidebar=collapsed]:lg:grid-cols-1">
      {Array.from({ length: 8 }, (_, i) => (
        <span key={i} className={cn("aspect-square bg-foreground/[0.06]", i > 3 && "in-data-[sidebar=collapsed]:lg:hidden")} />
      ))}
    </div>
  );
}

export function SidebarNav({ onNavigate, idPrefix = "desk", foldButton }: { onNavigate?: () => void; idPrefix?: string; foldButton?: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { open: settingsOpen, openSettings, prefetchSettings } = useSettingsModal();
  const SettingsIcon = NAV_FOOTER[0]!.icon;
  const onSettings = settingsOpen || pathname === "/settings";

  useEffect(() => {
    const t = setTimeout(() => {
      for (const item of NAV) if (!pathname.startsWith(item.href)) router.prefetch(item.href);
    }, 150);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  return (
    <LayoutGroup id={idPrefix}>
      <div className="flex min-h-0 flex-1 flex-col">
        <nav className="no-scrollbar flex min-h-0 flex-1 flex-col gap-8 overflow-y-auto px-3 pt-2 pb-6" aria-label="Main">
          <div className="flex flex-col gap-1">
            {NAV.map((item) => (
              <NavRow key={item.href} item={item} active={pathname === item.href || pathname.startsWith(`${item.href}/`)} tileId={`${idPrefix}-nav-active`} onNavigate={onNavigate} />
            ))}
          </div>
          <Suspense fallback={<FollowingSkeleton />}>
            <Following pathname={pathname} onNavigate={onNavigate} />
          </Suspense>
        </nav>
        <div className="flex shrink-0 items-center gap-1 px-4 pb-4 in-data-[sidebar=collapsed]:lg:flex-col in-data-[sidebar=collapsed]:lg:px-0">
          <button
            type="button"
            onMouseEnter={prefetchSettings}
            onFocus={prefetchSettings}
            onClick={() => {
              onNavigate?.();
              openSettings();
            }}
            title="Settings (Ctrl+,)"
            aria-label="Settings"
            aria-current={onSettings ? "page" : undefined}
            className={cn(ICON_BUTTON, "group/set", onSettings && "bg-foreground text-background hover:bg-foreground")}
          >
            <SettingsIcon className="size-[18px] transition-transform duration-500 ease-[var(--ease-out-quart)] group-hover/set:rotate-60" />
          </button>
          <ThemeToggle compact className={ICON_BUTTON} />
          {foldButton}
        </div>
      </div>
    </LayoutGroup>
  );
}

/** Before the client takes over: the same rows, without a current one. */
function StaticNav() {
  return (
    <nav className="flex flex-1 flex-col gap-1 px-3 pt-2" aria-label="Main">
      {NAV.map((item) => (
        <NavRow key={item.href} item={item} active={false} />
      ))}
    </nav>
  );
}

/** Places, the brands you follow, and three small controls. Folds to icons with the button or Ctrl+B. */
export function Sidebar() {
  const [collapsed, toggle] = useFold("sidebar");
  const appearance = useAppearancePrefs();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "b") {
        const t = e.target as HTMLElement | null;
        if (t?.closest("input, textarea, [contenteditable=true]")) return;
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);

  const label = collapsed ? "Expand sidebar" : "Collapse sidebar";
  return (
    <aside className="ui-sidebar sticky top-0 z-40 hidden h-dvh w-(--sidebar-w) shrink-0 flex-col overflow-hidden border-r bg-shell transition-[width] duration-300 ease-[var(--ease-out-quart)] lg:flex in-data-[sidebar-transparent=true]:bg-shell/60">
      <div className="flex h-20 shrink-0 items-center justify-between gap-2 pr-4 pl-6 in-data-[sidebar=collapsed]:h-28 in-data-[sidebar=collapsed]:flex-col in-data-[sidebar=collapsed]:justify-center in-data-[sidebar=collapsed]:px-0">
        <Link href="/discover" className="inline-flex h-10 items-center outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Atria" title="Atria">
          {appearance.customLogo ? (
            <span className="inline-flex shrink-0 items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={appearance.customLogo} alt="Workspace logo" className="size-7 shrink-0 object-contain" />
              {!collapsed && <span className="font-display text-xl font-semibold tracking-[-0.04em]">Atria</span>}
            </span>
          ) : (
            <Logo collapsed={collapsed} />
          )}
        </Link>
        <button type="button" onClick={openSearch} aria-label="Search" title="Search ( / )" className={ICON_BUTTON}>
          <Search className="size-[18px]" />
        </button>
      </div>
      <Suspense fallback={<StaticNav />}>
        <SidebarNav
          foldButton={
            <button type="button" onClick={toggle} title={`${label} (Ctrl+B)`} aria-label={label} aria-expanded={!collapsed} className={cn(ICON_BUTTON, "ml-auto in-data-[sidebar=collapsed]:ml-0")}>
              <PanelLeft className="size-[18px]" />
            </button>
          }
        />
      </Suspense>
    </aside>
  );
}

"use client";

import { AnimatePresence, motion } from "motion/react";
import { ChevronLeft, ChevronRight, Link2, X } from "@/components/icons";
import { toast } from "sonner";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { createPortal } from "react-dom";
import { fetchAd } from "@/lib/api-client";
import dynamic from "next/dynamic";
import { ErrorState, SkeletonBlock } from "@/components/states";
import type { AdDetail } from "@/lib/server/ads";
import "./popup.css";

const AdDetailView = dynamic(() => import("@/components/ad/ad-detail").then(module => module.AdDetailView));

/** Top-inset sheet modal (leaves a blurred clickable strip at the very top to exit cleanly). */
const BASE_SHELL = { overlay: "ad-popup-overlay items-end justify-center", dim: "ad-popup-backdrop", box: "ad-popup-shell", from: { opacity: 0, y: 32 }, out: { opacity: 0, y: 24 } };

interface Preview {
  id: string;
  thumbnail_url?: string | null;
}

interface AdPanelApi {
  open: (id: string, list?: Preview[]) => void;
  close: () => void;
  /** Re-fetch an ad (e.g. after AI analysis) without closing the popup. */
  reload: (id: string) => Promise<void>;
  openId: string | null;
  /** Timestamp (ms) of the most recent popup close, used to suppress synthetic mouseenter auto-play. */
  lastClosedAt: React.RefObject<number>;
  step: (direction: number) => void;
  index: number;
  total: number;
}

const Ctx = createContext<AdPanelApi | null>(null);

/** Mirrors the open ad into the URL (?ad=<id>) without a navigation, so a refresh or a shared link reopens it. */
function syncAdParam(id: string | null) {
  const url = new URL(window.location.href);
  if ((url.searchParams.get("ad") ?? null) === id) return;
  if (id) url.searchParams.set("ad", id);
  else url.searchParams.delete("ad");
  window.history.replaceState(window.history.state, "", url);
}
const AD_ID = /^[0-9a-f-]{36}$/i;

export function useAdPanel() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAdPanel must be used inside <AdPanelProvider>");
  return c;
}

/**
 * One centered ad popup for the whole app (feed, brands, boards, search, studio). Stays on the same
 * page; click anywhere outside it or press Esc to close. ←/→ on the keyboard browse the current list.
 */
export function AdPanelProvider({ children }: { children: React.ReactNode }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [list, setList] = useState<Preview[]>([]);
  const [details, setDetails] = useState<Record<string, AdDetail>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [, startLoading] = useTransition();
  const requested = useRef(new Set<string>());
  const dialogRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const lastClosedAt = useRef<number>(0);
  const isOpen = openId !== null;

  const load = useCallback((id: string) => {
    if (requested.current.has(id)) return;
    requested.current.add(id);
    startLoading(async () => {
      const r = await fetchAd(id);
      if (r.ok) setDetails((d) => ({ ...d, [id]: r.ad }));
      else {
        requested.current.delete(id);
        setErrors((e) => ({ ...e, [id]: r.error }));
      }
    });
  }, []);

  const open = useCallback(
    (id: string, l?: Preview[]) => {
      if (!dialogRef.current) returnFocus.current = document.activeElement as HTMLElement | null;
      setList(l ?? [{ id }]);
      setOpenId(id);
      load(id);
    },
    [load],
  );
  const close = useCallback(() => {
    lastClosedAt.current = Date.now();
    // Pause every video (both inside the closing dialog and any grid tile behind it) immediately.
    for (const v of document.querySelectorAll("video")) {
      if (!v.paused) v.pause();
    }
    setOpenId(null);
  }, []);
  const reload = useCallback(async (id: string) => {
    const r = await fetchAd(id, true);
    if (r.ok) setDetails((d) => ({ ...d, [id]: r.ad }));
  }, []);

  const index = openId ? list.findIndex((a) => a.id === openId) : -1;
  const step = useCallback(
    (dir: number) => {
      if (index < 0 || list.length < 2) return;
      const next = list[(index + dir + list.length) % list.length];
      if (next) {
        setOpenId(next.id);
        load(next.id);
      }
    },
    [list, index, load],
  );

  useEffect(() => {
    if (!openId) return;
    // Immediately pause any grid video playing in the background so nothing leaks audio or motion behind the pop-up.
    for (const v of document.querySelectorAll("video")) {
      if (!dialogRef.current?.contains(v) && !v.paused) {
        v.pause();
      }
    }
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const tag = target?.tagName;
      if (document.querySelector('[data-ad-popover]')) return;
      if (e.key === "Escape" && document.fullscreenElement) return;
      if (e.key === "Escape") { e.preventDefault(); close(); }
      if (e.key === "Tab") {
        const elements = [...(dialogRef.current?.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), video[controls], [tabindex]:not([tabindex='-1'])") ?? [])].filter((el) => el.getClientRects().length && !el.closest("[inert]"));
        const first = elements[0], last = elements.at(-1);
        if (!first) { e.preventDefault(); dialogRef.current?.focus(); }
        else if (e.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && (document.activeElement === last || document.activeElement === dialogRef.current)) { e.preventDefault(); first.focus(); }
        return;
      }
      if (["INPUT", "TEXTAREA", "SELECT", "VIDEO"].includes(tag) || target?.isContentEditable || target?.closest('[role="tablist"]')) return;
      if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
      if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
    };
    window.addEventListener("keydown", onKey, true);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = prev;
    };
  }, [openId, close, step]);

  useEffect(() => {
    if (!isOpen) return;
    const previous = returnFocus.current;
    const frame = requestAnimationFrame(() => dialogRef.current?.focus());
    return () => { cancelAnimationFrame(frame); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, [isOpen]);

  // Open the ad named in the URL (?ad=<id>) on load and on Back/Forward; keep the URL in step with the popup.
  // Only write the URL once a popup has been open, so the first render never wipes an incoming ?ad=.
  const everOpened = useRef(false);
  useEffect(() => {
    const fromUrl = () => {
      const id = new URL(window.location.href).searchParams.get("ad");
      if (id && AD_ID.test(id)) open(id);
      else if (everOpened.current) setOpenId(null);
    };
    fromUrl();
    window.addEventListener("popstate", fromUrl);
    return () => window.removeEventListener("popstate", fromUrl);
  }, [open]);
  useEffect(() => {
    if (openId) everOpened.current = true;
    if (everOpened.current) syncAdParam(openId);
  }, [openId]);

  // Preload neighbours so ←/→ feels instant.
  useEffect(() => {
    if (index < 0 || list.length < 2) return;
    for (const d of [1, -1]) {
      const n = list[(index + d + list.length) % list.length];
      if (n) load(n.id);
    }
  }, [index, list, load]);

  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const api = useMemo(
    () => ({ open, close, reload, openId, lastClosedAt, step, index, total: list.length }),
    [open, close, reload, openId, step, index, list.length],
  );
  const shell = BASE_SHELL;
  const showing = openId ? details[openId] : undefined;
  const error = openId && !showing ? errors[openId] : undefined;
  const preview = index >= 0 ? list[index] : undefined;

  return (
    <Ctx.Provider value={api}>
      <div className="contents" inert={isOpen}>{children}</div>
      {mounted &&
        createPortal(
          <AnimatePresence>
            {openId && (
              <motion.div
                key="ad-overlay"
                className={`fixed inset-0 z-50 flex ${shell.overlay}`}
                onClick={(e) => {
                  if (e.target === e.currentTarget) close();
                }}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
              >
                {/* Click anywhere outside the card to close. */}
                <button
                  type="button"
                  aria-label="Close"
                  tabIndex={-1}
                  onClick={close}
                  className={`absolute inset-0 cursor-default ${shell.dim}`}
                />
                <motion.div
                  role="dialog"
                  ref={dialogRef}
                  tabIndex={-1}
                  aria-modal="true"
                  aria-label="Ad details"
                  className={`atria-ad-popup relative z-10 outline-none ${shell.box}`}
                  onClick={(event) => {
                    const target = event.target as HTMLElement;
                    if (target === event.currentTarget || target.matches('.ad-detail-grid, .ad-workspace')) close();
                  }}
                  initial={shell.from}
                  animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
                  exit={shell.out}
                  transition={{
                    type: "spring",
                    stiffness: 380,
                    damping: 34,
                    mass: 0.85,
                  }}
                >
                  <div className="@container relative h-full w-full">
                    {error ? (
                      <div data-popup-keep className="ad-popup-error relative flex h-full flex-col items-center justify-center gap-5 p-6">
                        <ErrorState reason={error} />
                        <button type="button" className="rounded-lg border bg-card px-4 py-2 text-sm" onClick={() => { if (openId) { setErrors((e) => ({ ...e, [openId]: "" })); load(openId); } }}>Try again</button>
                        <CloseX onClose={close} />
                      </div>
                    ) : showing ? (
                      <AdDetailView key={showing.id} ad={showing} />
                    ) : (
                      <PopupLoading thumb={preview?.thumbnail_url} onClose={close} />
                    )}
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </Ctx.Provider>
  );
}

export function AdNavigation() {
  const panel = useAdPanel();
  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success("Link copied");
    } catch { toast.error("Could not copy the link. Copy it from your address bar."); }
  };
  const button = "ad-navigation-button grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-30";
  return <div className="ad-navigation flex shrink-0 items-center gap-1">
    {panel.total > 1 && <>
      <span className="mr-2 hidden text-xs text-muted-foreground tabular-nums sm:inline">{panel.index + 1} <span className="opacity-50">/</span> {panel.total}</span>
      <button type="button" onClick={() => panel.step(-1)} aria-label="Previous ad" title="Previous ad (←)" className={button}><ChevronLeft className="size-4" /></button>
      <button type="button" onClick={() => panel.step(1)} aria-label="Next ad" title="Next ad (→)" className={button}><ChevronRight className="size-4" /></button>
      <span className="mx-1 h-4 w-px bg-border" />
    </>}
    <button type="button" onClick={share} aria-label="Copy ad link" title="Copy ad link" className={`${button} hidden sm:grid`}><Link2 className="size-4" /></button>
    <button type="button" onClick={panel.close} aria-label="Close" title="Close (Esc)" className={button}><X className="size-4" /></button>
  </div>;
}

function CloseX({ onClose }: { onClose: () => void }) {
  return (
    <button onClick={onClose} aria-label="Close" title="Close (Esc)" className="absolute top-5 right-5 z-20 grid size-9 place-items-center rounded-full bg-secondary text-muted-foreground transition-[background-color,color,transform] hover:rotate-90 hover:bg-ink hover:text-ink-foreground">
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
        <path d="M18 6 6 18M6 6l12 12" />
      </svg>
    </button>
  );
}

function PopupLoading({ thumb, onClose }: { thumb?: string | null; onClose: () => void }) {
  return (
    <div data-popup-keep className="ad-workspace">
      <div className="ad-detail-grid ad-loading-grid">
      <div className="ad-creative-column relative flex items-center justify-center overflow-hidden">
        {thumb && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumb} alt="" referrerPolicy="no-referrer" className="absolute inset-0 size-full object-contain opacity-80" />
        )}
      </div>
      <div className="ad-detail-sidebar relative flex min-w-0 flex-col gap-7 p-7" aria-label="Loading ad details" aria-busy="true">
        <div className="flex items-center gap-4"><SkeletonBlock className="size-14 rounded-lg" /><SkeletonBlock className="h-6 w-32" /></div>
        <SkeletonBlock className="h-12 w-full rounded-xl" />
        <SkeletonBlock className="h-8 w-4/5" />
        <SkeletonBlock className="h-24" />
        <SkeletonBlock className="mt-auto h-12 rounded-xl" />
        <CloseX onClose={onClose} />
      </div>
      </div>
    </div>
  );
}

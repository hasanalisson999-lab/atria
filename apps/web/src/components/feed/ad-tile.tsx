"use client";

import { ArrowUpRight, ChevronLeft, ChevronRight, Volume1, Volume2, VolumeX } from "@/components/icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { SaveButton } from "@/components/boards/save-button";
import { useAdPanel } from "@/components/ad/ad-panel";
import { BrandAvatar } from "@/components/brand-avatar";
import { WebsiteAddress } from "@/components/website-address";
import type { FeedAd } from "@/lib/server/ads";
import { fetchAd } from "@/lib/api-client";
import { adReason, ageChip } from "@/lib/format";
import { sized, sizedSet } from "@/lib/media";
import { cn } from "@/lib/utils";
import { hasUserActivation, setVolume, useVolume } from "@/lib/volume";

/** Hover volume: speaker toggles mute, slider sets level. Clicks never open the ad. */
function VolumeControl({ className }: { className?: string }) {
  const volume = useVolume();
  const [last, setLast] = useState(0.6);
  const Icon = volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  return (
    <div
      className={cn("group/vol flex items-center gap-1.5 rounded-lg bg-black/60 p-1 text-white backdrop-blur-md", className)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        aria-label={volume === 0 ? "Unmute" : "Mute"}
        onClick={() => {
          if (volume === 0) setVolume(last || 0.6);
          else {
            setLast(volume);
            setVolume(0);
          }
        }}
        className="grid size-7 place-items-center rounded-full transition-colors hover:bg-white/15"
      >
        <Icon className="size-3.5" />
      </button>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={volume}
        aria-label="Volume"
        onChange={(e) => setVolume(Number(e.target.value))}
        className="volume-slider w-0 opacity-0 transition-[width,opacity] duration-300 ease-[var(--ease-out-quart)] group-hover/vol:w-20 group-hover/vol:opacity-100 focus:w-20 focus:opacity-100"
        style={{ "--fill": `${volume * 100}%` } as React.CSSProperties}
      />
    </div>
  );
}

/** Real width/height ratio per media URL, remembered so re-renders don't jump. */
const ratios = new Map<string, number>();
const clampRatio = (r: number) => Number.isFinite(r) && r > 0 ? r : 0.8;

export function AdTile({ ad, index, onOpen, selected }: { ad: FeedAd; index: number; onOpen: (id: string) => void; selected?: boolean }) {
  const panel = useAdPanel();
  const ref = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const volume = useVolume();
  const [inView, setInView] = useState(index < 8);
  const [hovering, setHovering] = useState(false);
  const [activated, setActivated] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [progress, setProgress] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);
  const [useOriginal, setUseOriginal] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [slide, setSlide] = useState(0);
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [savedFailed, setSavedFailed] = useState(false);
  const thumbnail = !savedFailed && ad.saved_preview_url ? ad.saved_preview_url : ad.thumbnail_url;
  const ratioKey = thumbnail ?? ad.video_url ?? ad.id;
  const [ratio, setRatioState] = useState<number>(() => ratios.get(ratioKey) ?? 0.8);
  // Cached images can finish before hydration attaches onLoad. Measure them at mount too.
  const imageRef = useCallback((image: HTMLImageElement | null) => {
    if (!image?.complete || !image.naturalWidth || !image.naturalHeight) return;
    const actual = image.naturalWidth / image.naturalHeight;
    ratios.set(ratioKey, actual);
    setRatioState(actual);
    setImgLoaded(true);
  }, [ratioKey]);
  const setRatio = (w: number, h: number, final = false) => {
    if (!w || !h) return;
    const r = clampRatio(w / h);
    // The video's own frame wins over its poster image.
    if (final || !ratios.has(ratioKey)) ratios.set(ratioKey, r);
    setRatioState(ratios.get(ratioKey)!);
  };

  // Pre-activate tiles well before scrolling into view so every ad image & video frame paints immediately.
  useEffect(() => {
    const el = ref.current;
    if (!el || inView) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setInView(true), { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, [inView]);

  useEffect(() => {
    const v = videoRef.current;
    if (v && v.readyState >= 1 && !videoReady) {
      setVideoReady(true);
    }
  }, [inView, videoReady]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = volume || 0;
    v.muted = volume === 0;
  }, [volume]);

  const hoveringRef = useRef(false);
  const savedTimeRef = useRef(0);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Immediately pause grid video & clear hover state whenever the pop-up opens or closes so leaving a video never restarts it.
  useEffect(() => {
    hoveringRef.current = false;
    if (leaveTimer.current) {
      clearTimeout(leaveTimer.current);
      leaveTimer.current = null;
    }
    const v = videoRef.current;
    if (v) {
      if (v.currentTime > 0) savedTimeRef.current = v.currentTime;
      v.pause();
    }
  }, [panel.openId]);

  useEffect(() => {
    return () => {
      if (leaveTimer.current) clearTimeout(leaveTimer.current);
      if (prefetchTimer.current) clearTimeout(prefetchTimer.current);
    };
  }, []);

  const enter = () => {
    // Never start playback while a popup is open or during the synthetic mouseenter immediately after closing one.
    if (panel.openId || Date.now() - panel.lastClosedAt.current < 450) return;
    if (leaveTimer.current) {
      clearTimeout(leaveTimer.current);
      leaveTimer.current = null;
    }
    hoveringRef.current = true;
    setHovering(true);
    setActivated(true);
    if (prefetchTimer.current) clearTimeout(prefetchTimer.current);
    prefetchTimer.current = setTimeout(() => { void fetchAd(ad.id); }, 180);
    const v = videoRef.current;
    if (v) {
      const wantSound = volume > 0;
      v.volume = volume || 0;
      v.muted = !wantSound || !hasUserActivation();
      setSoundBlocked(wantSound && v.muted);
      // Preserve exact timestamp if browser reset currentTime while paused; never restart from 0 unless video ended.
      if (!v.ended && savedTimeRef.current > 0.1 && Math.abs(v.currentTime - savedTimeRef.current) > 0.4 && v.readyState >= 1) {
        try {
          v.currentTime = Math.min(savedTimeRef.current, Math.max(0, (v.duration || savedTimeRef.current) - 0.1));
        } catch {
          // Ignore seek error if metadata isn't seekable yet
        }
      }
      if (v.paused) {
        void v.play().then(() => {
          // Guard against a play() promise resolving after the pointer already left or the popup opened.
          if (!hoveringRef.current) v.pause();
        }).catch(() => {
          if (!hoveringRef.current) return;
          v.muted = true;
          setSoundBlocked(wantSound);
          void v.play().then(() => {
            if (!hoveringRef.current) v.pause();
          }).catch(() => undefined);
        });
      }
    }
  };
  const pauseImmediate = () => {
    if (leaveTimer.current) {
      clearTimeout(leaveTimer.current);
      leaveTimer.current = null;
    }
    hoveringRef.current = false;
    setHovering(false);
    setPlaying(false);
    if (prefetchTimer.current) clearTimeout(prefetchTimer.current);
    const v = videoRef.current;
    if (v) {
      if (v.currentTime > 0) savedTimeRef.current = v.currentTime;
      v.pause();
    }
  };
  const leave = () => {
    // Brief grace window so an accidental micro-slip of the mouse off the tile edge does not even stutter playback;
    // when leaving for longer, pause in place without ever clearing src or resetting currentTime to 0.
    if (leaveTimer.current) clearTimeout(leaveTimer.current);
    leaveTimer.current = setTimeout(() => {
      leaveTimer.current = null;
      pauseImmediate();
    }, 180);
  };
  const openAd = () => {
    pauseImmediate();
    onOpen(ad.id);
  };

  const [brokenSlides, setBrokenSlides] = useState<string[]>([]);
  const gallery = ad.gallery.filter(src => !brokenSlides.includes(src));
  const activeSlide = Math.min(slide, Math.max(0, gallery.length - 1));
  const isVideo = !videoFailed && !!ad.video_url;
  const showImage = thumbnail && !imgFailed;
  const age = ageChip(ad.days_running);
  const reason = adReason(ad);
  const REASON_TONE = { hot: "bg-[var(--c-red)] text-[#1f1e1c]", scaled: "bg-[var(--c-yellow)] text-[#1f1e1c]", new: "bg-[var(--c-green)] text-[#1f1e1c]", tracked: "bg-secondary text-foreground" } as const;

  if (!showImage && !isVideo && !gallery.length) return null;

  const naturalImage = showImage && !gallery.length;
  const naturalVideo = isVideo && !showImage && !gallery.length;
  const mediaLoaded = gallery.length > 0 || (showImage && imgLoaded) || (naturalVideo && videoReady);

  return (
    <div
      className={cn(
        "group/card flex flex-col gap-2 bg-transparent transition-transform duration-200",
        selected && "ring-2 ring-foreground/25 rounded-xl",
      )}
      style={{ animation: "var(--animate-enter)", animationDuration: "160ms", animationDelay: `${Math.min(index % 48, 6) * 12}ms` }}
    >
    <article
      ref={ref}
      role="button"
      data-ad-id={ad.id}
      data-ad-format={ad.format}
      data-brand-id={ad.brand_id}
      tabIndex={0}
      aria-label={`${ad.brand_name ?? "Ad"}: ${ad.headline ?? (ad.body_text ? Array.from(ad.body_text).slice(0, 60).join("") : "open details")}`}
      onClick={openAd}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), openAd())}
      onMouseEnter={enter}
      onMouseLeave={leave}
      className={cn(
        "group/tile relative w-full cursor-pointer overflow-hidden rounded-lg bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
        !mediaLoaded && !gallery.length && "min-h-[180px]",
      )}
      style={gallery.length ? { aspectRatio: ratio } : undefined}
    >
      {/* Media: every image & video renders edge-to-edge at its exact original height, width, and theme — zero background, zero pillarbox. */}
      {gallery.length ? (
        <div className="absolute inset-0 flex transition-transform duration-500 ease-[var(--ease-out-quart)]" style={{ transform: `translateX(-${activeSlide * 100}%)` }}>
          {gallery.map((src, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={src}
              ref={i === activeSlide ? imageRef : undefined}
              src={sized(src, 720)}
              alt=""
              referrerPolicy="no-referrer"
              decoding="async"
              loading={i === 0 && index < 8 ? "eager" : "lazy"}
              onLoad={(e) => {
                const image = e.currentTarget;
                ratios.set(src, image.naturalWidth / image.naturalHeight);
                if (i === activeSlide) setRatio(image.naturalWidth, image.naturalHeight, true);
              }}
              // The resizer can't reach a few CDN links: fall back to the original image.
              onError={({ currentTarget }) => {
                if (!currentTarget.dataset.original) { currentTarget.dataset.original = "1"; currentTarget.src = src; }
                else setBrokenSlides(failed => [...failed, src]);
              }}
              className="h-full w-full shrink-0 object-contain"
            />
          ))}
        </div>
      ) : naturalImage ? (
        <>
          {!imgLoaded && <div className="skeleton-shimmer absolute inset-0" />}
          {/* eslint-disable-next-line @next/next/no-img-element -- remote CDN media */}
          <img
            ref={imageRef}
            // A resized WebP (about 30x smaller than the Ad Library original); the original is the fallback.
            src={useOriginal ? thumbnail! : sized(thumbnail, 720)}
            srcSet={useOriginal ? undefined : sizedSet(thumbnail, 360)}
            sizes="(min-width: 1560px) 18vw, (min-width: 1024px) 22vw, (min-width: 720px) 30vw, 48vw"
            alt=""
            referrerPolicy="no-referrer"
            decoding="async"
            loading={index < 8 ? "eager" : "lazy"}
            fetchPriority={index < 4 ? "high" : undefined}
            onLoad={(e) => {
              setRatio(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight, true);
              setImgLoaded(true);
            }}
            onError={() => {
              if (thumbnail === ad.saved_preview_url && !savedFailed) setSavedFailed(true);
              else if (!useOriginal && sized(thumbnail, 720) !== thumbnail) setUseOriginal(true);
              else setImgFailed(true);
            }}
            className={cn(
              "block h-auto w-full rounded-lg transition-opacity duration-200 ease-[var(--ease-out-quart)]",
              imgLoaded ? "opacity-100" : "opacity-0",
            )}
          />
        </>
      ) : !videoReady ? (
        <div className="skeleton-shimmer absolute inset-0" />
      ) : null}
      {isVideo && (
        <video
          ref={videoRef}
          // Keep src attached once activated so brief/accidental mouse leaves pause in place without ever wiping currentTime or restarting from 0:00.
          src={inView && (activated || !showImage) ? (showImage ? ad.video_url! : `${ad.video_url}#t=0.1`) : undefined}
          preload={activated || (inView && !showImage) ? "metadata" : "none"}
          muted
          loop
          playsInline
          onLoadedMetadata={(e) => {
            setRatio(e.currentTarget.videoWidth, e.currentTarget.videoHeight, true);
            setVideoReady(true);
            if (savedTimeRef.current > 0.1 && Math.abs(e.currentTarget.currentTime - savedTimeRef.current) > 0.4) {
              try {
                e.currentTarget.currentTime = Math.min(savedTimeRef.current, Math.max(0, (e.currentTarget.duration || savedTimeRef.current) - 0.1));
              } catch {
                // Ignore non-seekable metadata
              }
            }
          }}
          onLoadedData={() => setVideoReady(true)}
          onCanPlay={(e) => {
            if (!hoveringRef.current || panel.openId) {
              e.currentTarget.pause();
              return;
            }
            if (e.currentTarget.paused) void e.currentTarget.play().catch(() => undefined);
          }}
          onError={() => setVideoFailed(true)}
          onPlaying={(e) => {
            if (!hoveringRef.current || panel.openId) {
              e.currentTarget.pause();
              setPlaying(false);
              return;
            }
            setPlaying(true);
          }}
          onPause={() => setPlaying(false)}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            if (v.currentTime > 0) savedTimeRef.current = v.currentTime;
            if (v.duration) setProgress(v.currentTime / v.duration);
          }}
          className={cn(
            naturalVideo
              ? "block h-auto w-full rounded-lg transition-opacity duration-200"
              : "absolute inset-0 size-full rounded-lg object-cover transition-opacity duration-200",
            naturalVideo ? (videoReady ? "opacity-100" : "opacity-0") : activated && (playing || progress > 0) ? "opacity-100" : "opacity-0",
          )}
        />
      )}


      {/* Carousel controls */}
      {gallery.length > 1 && (
        <>
          {[-1, 1].map((dir) => (
            <button
              key={dir}
              type="button"
              aria-label={dir < 0 ? "Previous image" : "Next image"}
              onClick={(e) => {
                e.stopPropagation();
                const next = (slide + dir + gallery.length) % gallery.length;
                const nextRatio = ratios.get(gallery[next]!);
                if (nextRatio) setRatioState(nextRatio);
                setSlide(next);
              }}
              className={cn(
                "absolute top-1/2 z-[3] grid size-7 -translate-y-1/2 place-items-center rounded-full bg-white text-black opacity-0 transition-[opacity,transform] duration-200 group-hover/tile:opacity-100 hover:scale-110",
                dir < 0 ? "left-2" : "right-2",
              )}
            >
              {dir < 0 ? <ChevronLeft className="size-4" /> : <ChevronRight className="size-4" />}
            </button>
          ))}
          <span className="absolute bottom-3 left-1/2 z-[3] flex -translate-x-1/2 gap-1 opacity-0 transition-opacity group-hover/tile:opacity-100">
            {gallery.map((g, k) => (
              <span key={g} className={cn("h-1.5 rounded-full bg-white/60 transition-all duration-300", k === slide ? "w-4 bg-white" : "w-1.5")} />
            ))}
          </span>
        </>
      )}

      {/* Nothing covers the creative on hover (so its own text and offer stay readable); only video controls sit on it. */}
      {isVideo && soundBlocked && hovering && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            const v = videoRef.current;
            if (v) {
              v.muted = false;
              v.volume = volume || 0.7;
              void v.play();
            }
            setSoundBlocked(false);
          }}
          className="absolute bottom-3 left-2.5 z-[4] inline-flex h-7 animate-enter items-center gap-1.5 bg-white px-3 text-xs font-semibold text-black transition-transform hover:scale-105"
        >
          <Volume2 className="size-3.5" /> Click for sound
        </button>
      )}
      {isVideo && (
        <>
          <VolumeControl className="absolute right-2.5 bottom-3 z-[3] translate-y-1 opacity-0 transition-[opacity,transform] duration-300 group-hover/tile:translate-y-0 group-hover/tile:opacity-100" />
          <div className="absolute inset-x-0 bottom-0 z-[3] h-[3px] bg-white/15 opacity-0 transition-opacity group-hover/tile:opacity-100">
            <div className="h-full origin-left bg-pink" style={{ transform: `scaleX(${progress})` }} />
          </div>
        </>
      )}
    </article>
      {/* Clean frameless footer directly on the canvas: backgroundless logo, brand, domain, hover actions. */}
      <div className="flex flex-col gap-0.5 px-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <button type="button" onClick={openAd} className="flex min-w-0 flex-1 items-center gap-2 text-left">
            <BrandAvatar name={ad.brand_name} src={ad.brand_logo} fallbackSrc={ad.brand_logo_small} className="size-5" />
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium tracking-[-0.01em] text-foreground">{ad.brand_name ?? "Unknown brand"}</span>
            <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums group-focus-within/card:hidden group-hover/card:hidden">
              {reason && (
                <span title={reason.why} className={cn("inline-flex caps h-5 items-center px-1.5 font-semibold", REASON_TONE[reason.tone])}>
                  {reason.label}
                </span>
              )}
              <span className={cn("size-1.5 rounded-full", ad.is_active ? "bg-ok" : "bg-muted-foreground/50")} />
              {age ?? "—"}
            </span>
          </button>
          <div className="hidden shrink-0 items-center gap-1 group-focus-within/card:flex group-hover/card:flex [@media(hover:none)]:flex">
            <SaveButton adId={ad.id} variant="icon" />
            {ad.landing_url && (
              <a
                href={ad.landing_url}
                target="_blank"
                rel="noreferrer noopener"
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                title={`Visit ${ad.landing_domain ?? "website"}`}
                className="group/shop inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-border/80 bg-transparent px-2 text-xs font-medium text-foreground transition-colors hover:border-foreground/30 hover:bg-surface/60 active:scale-95"
              >
                Visit
                <ArrowUpRight className="size-3 text-muted-foreground transition-transform duration-200 group-hover/shop:translate-x-0.5 group-hover/shop:-translate-y-0.5 group-hover/shop:text-foreground" />
              </a>
            )}
          </div>
        </div>
        {(ad.landing_url || ad.landing_domain) && (
          <div className="flex items-center justify-between gap-2 pl-7">
            <WebsiteAddress url={ad.landing_url} domain={ad.landing_domain} variant="inline" className="min-w-0" />
            {ad.format && (
              <span className="shrink-0 tabular-nums text-xs text-muted-foreground/65">
                {ad.format === "dco" ? "catalog" : ad.format}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

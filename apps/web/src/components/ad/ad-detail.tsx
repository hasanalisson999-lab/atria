"use client";

import { ArrowUpRight, Check, ChevronLeft, ChevronRight, Clock, Copy, Download, Expand, ExternalLink, Eye, FileText, Film, Globe, Image as ImageIcon, Images, Info as InfoIcon, Layers3, Loader2, Pause, Play, Sparkles, Volume2, VolumeX, Zap } from "@/components/icons";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useAdPanel } from "@/components/ad/ad-panel";
import { GeminiLogo, MetaLogo, OverviewMark, TikTokLogo } from "@/components/icons/brand-marks";
import { SaveButton } from "./ad-save-button";
import { BrandAvatar } from "@/components/brand-avatar";
import { LandingAddressCard } from "@/components/website-address";
import { TrackButton } from "@/components/brands/track-button";
import { PlatformIcons } from "@/components/feed/platform-icons";
import type { AdDetail } from "@/lib/server/ads";
import { adReason, daysText, fmtDuration } from "@/lib/format";
import { ensureAnalysis } from "@/lib/analysis-queue";
import { cn } from "@/lib/utils";
import { sized } from "@/lib/media";
import { setVolume, useVolume } from "@/lib/volume";

/** Atria creative preview, original ad copy and structured analysis. */

const fmtDate = (d: string | null) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—");

/** Unwraps Meta redirect links (l.facebook.com/l.php?u=...) and ensures a valid https:// destination URL. */
function cleanLandingUrl(raw?: string | null): string | null {
  if (!raw) return null;
  let candidate = raw.trim();
  if (!candidate || /^(javascript|data|mailto|tel):/i.test(candidate) || candidate === "#") return null;
  if (!/^https?:\/\//i.test(candidate)) {
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+/i.test(candidate)) candidate = `https://${candidate}`;
    else return null;
  }
  try {
    const parsed = new URL(candidate);
    if (/^(l|lm|m)\.facebook\.com$/i.test(parsed.hostname) && parsed.pathname === "/l.php") {
      const unwrapped = parsed.searchParams.get("u");
      if (unwrapped) return cleanLandingUrl(unwrapped);
    }
    return parsed.href;
  } catch {
    return null;
  }
}

/** "https://www.shop.com/x" -> "shop.com" (null if it isn't a URL). */
function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ data

function useAdInfo(ad: AdDetail, analysisOpen: boolean) {
  const panel = useAdPanel();
  // Version 7 explains the observed creative before suggesting strategy.
  const fresh = ad.analysis && (ad.analysis.version ?? 1) >= 7 ? ad.analysis : null;
  const [state, setState] = useState<"idle" | "running" | "error">("idle");
  const [aiError, setAiError] = useState<string | null>(null);
  const requested = useRef(false);

  const request = async () => {
    setState("running");
    // Concurrent requests for this ad share one result.
    const r = await ensureAnalysis(ad.id);
    if (r.ok) {
      await panel.reload(ad.id);
      setState("idle");
    } else {
      setAiError(r.error);
      setState("error");
    }
  };
  const rerun = () => {
    setState("running");
    setAiError(null);
    void request();
  };
  // Analysis starts when requested; opening an ad never competes with AI/media downloads.
  useEffect(() => {
    if (!analysisOpen || fresh || requested.current) return;
    requested.current = true;
    void request();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ad.id, analysisOpen]);

  // Resolve a working, unwrapped destination URL — never a broken l.facebook.com redirect or missing protocol.
  const variantUrl = ad.variant_list.find((v) => cleanLandingUrl(v.landing_url))?.landing_url ?? null;
  const rawLanding = cleanLandingUrl(ad.landing_url) ?? cleanLandingUrl(variantUrl);
  const isIgCta = /instagram/i.test(ad.cta ?? "") || /^https?:\/\/(www\.)?instagram\.com\/?$/i.test(rawLanding ?? "");
  const igFromRaw = (() => {
    if (!isIgCta) return null;
    if (rawLanding && /^https?:\/\/(www\.)?instagram\.com\/[^/?#]+/i.test(rawLanding)) return rawLanding;
    const handleMatch = `${ad.body_text ?? ""} ${ad.headline ?? ""}`.match(/@([a-z0-9._]{2,30})/i);
    const brandSlug = (ad.brand_name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const handle = handleMatch?.[1] ?? (brandSlug.length >= 2 ? brandSlug : null);
    return handle ? `https://www.instagram.com/${handle}/` : "https://www.instagram.com/";
  })();
  const fallbackWebsite = cleanLandingUrl(ad.brand_website) ?? cleanLandingUrl(ad.landing_domain);
  const resolvedUrl = (isIgCta && (!rawLanding || /^https?:\/\/(www\.)?instagram\.com\/?$/i.test(rawLanding))
    ? igFromRaw
    : rawLanding) ?? fallbackWebsite;
  const destination = resolvedUrl
    ? { url: resolvedUrl, label: ad.cta || "Visit landing page", domain: hostOf(resolvedUrl) ?? ad.landing_domain }
    : null;
  const libraryId = ad.library_ad_id;
  const libraryUrl = libraryId && /^\d+$/.test(libraryId)
    ? ad.brand_platform === "tiktok"
      ? `https://library.tiktok.com/ads/detail/?ad_id=${libraryId}`
      : `https://www.facebook.com/ads/library/?id=${libraryId}`
    : null;

  return {
    panel,
    a: fresh,
    state,
    aiError,
    rerun,
    destination,
    libraryUrl,
    reason: adReason(ad),
    versions: Math.max(ad.variants, ad.variations_count),
    whyList: (fresh?.why_it_works ?? "").split(/\n+/).map((x) => x.trim()).filter(Boolean).slice(0, 3),
    format: ad.format === "dco" ? "Dynamic" : ad.format.charAt(0).toUpperCase() + ad.format.slice(1),
  };
}
type Info = ReturnType<typeof useAdInfo>;

// ------------------------------------------------------------------ the creative

const creativeRatios = new Map<string, number>();

function Stage({ ad, videoRef, libraryUrl, className, mediaClass, onRatio }: { ad: AdDetail; videoRef: React.RefObject<HTMLVideoElement | null>; libraryUrl: string | null; className?: string; mediaClass?: string; onRatio?: (ratio: number) => void }) {
  const items = ad.media.length ? ad.media : ad.video_url ? [{ type: "video" as const, url: ad.video_url, previewUrl: ad.thumbnail_url }] : ad.thumbnail_url ? [{ type: "image" as const, url: ad.thumbnail_url }] : [];
  const [i, setI] = useState(0);
  const [failed, setFailed] = useState<Record<number, boolean>>({});
  const [alternate, setAlternate] = useState<Record<number, boolean>>({});
  const [original, setOriginal] = useState<Record<number, boolean>>({});
  const [ready, setReady] = useState<Record<number, boolean>>({});
  const [posterFailed, setPosterFailed] = useState<Record<number, boolean>>({});
  const stageRef = useRef<HTMLDivElement>(null);
  const volume = useVolume();
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [duration, setDuration] = useState(0);
  const cur = items[i];
  const backup = cur && (("fallbackUrl" in cur && cur.fallbackUrl) || (cur.type === "video" ? ad.video_url : ad.thumbnail_url));
  const src = alternate[i] && backup ? backup : cur?.url;
  const recover = () => {
    if (backup && backup !== cur?.url && !alternate[i]) setAlternate(prev => ({ ...prev, [i]: true }));
    else setFailed(prev => ({ ...prev, [i]: true }));
  };
  const reportRatio = (ratio: number) => {
    if (!cur || !Number.isFinite(ratio) || ratio <= 0) return;
    creativeRatios.set(cur.url, ratio);
    onRatio?.(ratio);
  };

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = volume || 0;
    v.muted = volume === 0;
    // Preview the original poster; playback starts from either play control.
  }, [volume, cur?.url, videoRef]);

  const play = () => {
    const v = videoRef.current;
    if (v) void v.play().catch(() => toast.error("The video could not play. Try opening the original ad."));
  };
  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) play();
    else v.pause();
  };
  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (stageRef.current?.requestFullscreen) void stageRef.current.requestFullscreen().catch(() => toast.error("Fullscreen is unavailable in this browser."));
    else toast.error("Fullscreen is unavailable in this browser.");
  };

  if (!cur)
    return (
      <div data-popup-keep className={cn("grid place-items-center p-10 text-center", className)}>
        <p className="font-display max-w-md text-2xl leading-tight font-medium">{ad.headline ?? ad.body_text ?? "Creative preview unavailable"}</p>
      </div>
    );
  const media = cn("max-h-full max-w-full w-auto h-auto object-contain rounded-xl", mediaClass);
  return (
    <div ref={stageRef} data-popup-keep className={cn("relative flex items-center justify-center overflow-hidden", className)}>
      {!ready[i] && !failed[i] && <div role="status" className="absolute inset-0 grid place-content-center gap-2 text-center text-xs text-muted-foreground"><Loader2 className="mx-auto size-5 animate-spin" />Loading creative</div>}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={cur.url} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="absolute inset-0 flex size-full items-center justify-center">
          {failed[i] ? (
            <div className="relative flex size-full flex-col items-center justify-center gap-3 p-5 text-center">
              {cur.type === "video" && !posterFailed[i] && (cur.previewUrl || ad.thumbnail_url) && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={cur.previewUrl || ad.thumbnail_url!} alt="Saved video preview" className="min-h-0 max-w-full flex-1 object-contain" onError={() => setPosterFailed(prev => ({ ...prev, [i]: true }))} />
              )}
              <p className="text-sm text-muted-foreground">The media source could not load this creative.</p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button className="rounded-lg border px-4 py-2 text-sm" onClick={() => { setAlternate({}); setOriginal({}); setFailed({}); setPosterFailed({}); }}>Retry media</button>
                {libraryUrl && <a className="text-sm underline" href={libraryUrl} target="_blank" rel="noreferrer">Open original ad</a>}
              </div>
            </div>
          ) : cur.type === "video" ? (
            <video ref={videoRef} src={src} poster={cur.previewUrl ?? ad.thumbnail_url ?? undefined} preload="metadata" loop playsInline onClick={togglePlay} onLoadedData={() => setReady(r => ({...r,[i]:true}))} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onLoadedMetadata={(e) => { const v = e.currentTarget; v.volume = volume; v.muted = volume === 0; setReady(r => ({...r,[i]:true})); setPlaying(false); setElapsed(0); setDuration(Number.isFinite(v.duration) ? v.duration : 0); if (v.videoHeight) reportRatio(v.videoWidth / v.videoHeight); }} onTimeUpdate={(e) => setElapsed(e.currentTarget.currentTime)} onError={recover} className={cn(media, "cursor-pointer", !ready[i] && "opacity-0")} />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={original[i] ? src : sized(src, 960)} alt={`${ad.brand_name ?? "Brand"} ad creative`} referrerPolicy="no-referrer" decoding="async" fetchPriority="high" onLoad={(e) => { setReady(r => ({...r,[i]:true})); if (e.currentTarget.naturalHeight) reportRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight); }} onError={() => { if (!original[i]) setOriginal((o) => ({ ...o, [i]: true })); else recover(); }} className={cn(media, !ready[i] && "opacity-0")} />
          )}
        </motion.div>
      </AnimatePresence>
      {cur.type !== "video" && !failed[i] && <button type="button" aria-label="View creative fullscreen" onClick={fullscreen} className="ad-media-control ad-image-fullscreen"><Expand /></button>}
      {cur.type === "video" && !failed[i] && <>
        {!playing && <button type="button" aria-label="Play creative" onClick={play} className="ad-center-play"><Play /></button>}
        <div className="ad-video-controls">
          <button type="button" aria-label={playing ? "Pause video" : "Play video"} onClick={() => { const v = videoRef.current; if (v?.paused) play(); else v?.pause(); }} className="ad-media-control">{playing ? <Pause /> : <Play />}</button>
          <input type="range" aria-label="Video position" min="0" max={duration || 1} step="0.1" disabled={!duration} value={Math.min(elapsed, duration || 1)} onChange={(e) => { const v = videoRef.current; if (v) { const time = Number(e.target.value); setElapsed(time); v.currentTime = time; } }} className="ad-video-seek" style={{ "--video-progress": `${duration ? Math.min(100, elapsed / duration * 100) : 0}%` } as React.CSSProperties} />
          <span className="ad-video-time">{fmtDuration(elapsed)} / {fmtDuration(duration)}</span>
          <button type="button" aria-label={volume === 0 ? "Unmute video" : "Mute video"} onClick={() => setVolume(volume === 0 ? 0.7 : 0)} className="ad-media-control">{volume === 0 ? <VolumeX /> : <Volume2 />}</button>
          <button type="button" aria-label="View creative fullscreen" onClick={fullscreen} className="ad-media-control"><Expand /></button>
        </div>
      </>}
      {items.length > 1 && (
        <>
          {[-1, 1].map((d) => (
            <button
              key={d}
              onClick={() => setI((i + d + items.length) % items.length)}
              className={cn("absolute top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg bg-card text-black shadow-lg", d < 0 ? "left-3" : "right-3")}
              aria-label={d < 0 ? "Previous image" : "Next image"}
            >
              {d < 0 ? <ChevronLeft className="size-5" /> : <ChevronRight className="size-5" />}
            </button>
          ))}
          <span className="absolute top-3 left-1/2 h-fit -translate-x-1/2 rounded-lg bg-black/60 px-3 py-1 text-xs text-white tabular-nums">
            {i + 1} / {items.length}
          </span>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ blocks

const LABEL = "text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase";

/** Started, running time, format, platforms, countries: as cells, property rows or chips. */
function Facts({ ad, info }: { ad: AdDetail; info: Info }) {
  const rows: [string, React.ReactNode][] = [
    ["Started", fmtDate(ad.start_date)],
    ["Observed run", !ad.is_active && ad.end_date ? `Ended ${fmtDate(ad.end_date)}` : (daysText(ad.days_running) ?? "Not disclosed")],
    ["Format", info.format],
    ["Platforms", ad.platforms.length ? <PlatformIcons key="p" platforms={ad.platforms.filter((p) => ["facebook", "instagram", "tiktok"].includes(p))} /> : "Not disclosed"],
    ["Reported countries", ad.countries.slice(0, 8).join(", ") || "Not disclosed"],
    ["Seen in Ad Library", ad.library_countries?.slice(0, 8).join(", ") || "Not recorded"],
  ];

  return (
    <dl className="divide-y divide-border">
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-center justify-between gap-4 py-3">
          <dt className="text-xs text-muted-foreground">{k}</dt>
          <dd className="text-right text-xs font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The ad's own words, shown right away (long text folds), with a copy button. */
function CopyText({ ad }: { ad: AdDetail }) {
  const [more, setMore] = useState(false);
  const [copied, setCopied] = useState(false);
  const body = ad.body_text ?? "";
  const long = body.length > 260 || body.split("\n").length > 5;
  return (
    <section className="ad-copy-card">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium tracking-[-0.02em]">Original ad copy</h2>
        <button
          type="button"
          disabled={!ad.headline && !body}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText([ad.headline, ad.body_text].filter(Boolean).join("\n\n"));
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
              toast.success("Copied ad copy");
            } catch { toast.error("Could not copy the ad text. Try selecting it manually."); }
          }}
          className="ad-copy-button inline-flex items-center border font-medium text-muted-foreground disabled:opacity-40"
        >
          {copied ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      {ad.headline && <p className="ad-copy-headline font-display">{ad.headline}</p>}
      {body ? (
        <p className={cn("ad-copy-body whitespace-pre-line", !more && long && "line-clamp-5")}>{body}</p>
      ) : !ad.headline && (
        <p className="text-sm text-muted-foreground">Visual-only creative with no ad copy.</p>
      )}
      {long && (
        <button type="button" onClick={() => setMore(!more)} className="w-fit text-xs font-semibold text-foreground/80 underline underline-offset-4 hover:text-foreground">
          {more ? "Show less" : "Read full copy"}
        </button>
      )}
      {ad.description && <p className="text-xs text-muted-foreground">{ad.description}</p>}
    </section>
  );
}

function OriginalAdEvidence({ ad }: { ad: AdDetail }) {
  if (!ad.headline && !ad.body_text && !ad.cta) return null;
  const body = ad.body_text?.trim();
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-medium tracking-[-0.02em]">What the ad says</h2>
      {ad.headline && <p className="text-base font-semibold leading-snug">{ad.headline}</p>}
      {body && <p className="whitespace-pre-line text-[13px] leading-relaxed text-muted-foreground">{body}</p>}
      {ad.cta && <p className="text-xs font-medium text-foreground">Call to action: {ad.cta}</p>}
    </section>
  );
}

function Analyzing({ ad }: { ad: AdDetail }) {
  return (
    <div className="flex flex-col gap-6 pb-4">
      <OriginalAdEvidence ad={ad} />
      <div role="status" className="flex items-center gap-3 border-t border-border/70 pt-4 text-xs text-muted-foreground">
        <GeminiLogo className="size-5" />
        <span>{ad.format === "image" ? "Reading the image and ad copy…" : "Inspecting the available creative…"}</span>
        <Loader2 className="ml-auto size-4 shrink-0 animate-spin" />
      </div>
    </div>
  );
}

/** Agency-grade AI creative breakdown: takeaway, hook, sentence-by-sentence second-by-second script, persuasion mechanics. */
function Breakdown({ ad, info, seek }: { ad: AdDetail; info: Info; seek: (s: number) => void }) {
  const { a } = info;
  const [copiedScript, setCopiedScript] = useState(false);
  if (info.state === "running" && !a) return <Analyzing ad={ad} />;
  if (!a)
    return (
      <div className="flex flex-col items-start gap-4 text-sm">
        <OriginalAdEvidence ad={ad} />
        <Sparkles className="size-4 shrink-0 text-muted-foreground" />
        <span className="text-sm leading-relaxed text-muted-foreground">
          {info.aiError ?? "Analyze the available creative and explain its message."}
        </span>
        <button
          type="button"
          onClick={info.rerun}
          data-variant="primary" className="atria-btn"
        >
          {info.aiError ? "Try again" : "Decode this ad"}
        </button>
      </div>
    );

  const videoEvidence = a.media_basis === "video" && ad.format !== "image";
  const scriptLines = videoEvidence ? a.script_breakdown ?? [] : [];
  const imageObservations = a.media_basis === "image" ? a.script_breakdown ?? [] : [];
  const copyFullScript = async () => {
    const text = scriptLines.length
      ? scriptLines
          .map((s) => {
            const ts = `${fmtDuration(s.start_s)}–${fmtDuration(s.end_s)}`;
            const role = s.role ? ` [${s.role.toUpperCase()}]` : "";
            const line = s.voiceover ? `"${s.voiceover}"` : s.on_screen_text ? `[Text: ${s.on_screen_text}]` : "";
            return `${ts}${role} ${line}${s.visual ? ` (${s.visual})` : ""}`.trim();
          })
          .join("\n")
      : a.transcript ?? "";
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 1600);
      toast.success("Copied timestamped script");
    } catch {
      toast.error("Could not copy script.");
    }
  };

  return (
    <div className="flex flex-col gap-6 pb-5">
      {a.model && (
        <div className="inline-flex w-fit max-w-full items-center gap-2 text-xs font-medium text-muted-foreground" title={a.model}>
          {/gemini/i.test(a.model) ? <GeminiLogo className="size-4" /> : <Sparkles className="size-4 shrink-0" />}
          <span className="truncate">{/gemini/i.test(a.model) ? "Analyzed with Gemini" : `Analyzed with ${a.model}`}</span>
        </div>
      )}
      <p className="text-xs leading-relaxed text-muted-foreground">{videoEvidence ? "Video and audio were available for analysis." : a.media_basis === "image" ? (ad.format === "video" ? "Only the poster image and ad copy were available. No video or audio analysis." : "Static image and original ad copy analyzed.") : "Only original ad copy was available. Visuals and audio were not inspected."}</p>
      <OriginalAdEvidence ad={ad} />

      {imageObservations.length > 0 && (
        <section className="flex flex-col gap-3 border-t border-border/70 pt-5">
          <h2 className="text-sm font-medium tracking-[-0.02em]">{ad.format === "video" ? "What the poster shows" : "What the image shows"}</h2>
          <div className="flex flex-col divide-y divide-border/60">
            {imageObservations.map((observation, index) => (
              <div key={index} className="flex flex-col gap-1 py-3 first:pt-0">
                <span className="text-xs font-semibold">{observation.role || "Visible element"}</span>
                <p className="text-[13px] leading-relaxed text-muted-foreground">{observation.visual}</p>
                {observation.on_screen_text && <p className="text-xs leading-relaxed text-foreground">Visible text: {observation.on_screen_text}</p>}
              </div>
            ))}
          </div>
        </section>
      )}
      {/* 2. The Hook & Core Angle */}
      <section className="flex flex-col gap-2 border-t border-border/70 pt-5">
        <span className="flex items-center gap-1.5 tabular-nums text-xs font-semibold text-muted-foreground">
          <Zap className="size-3.5 text-foreground" /> How the ad persuades
        </span>
        {a.hook_text && <p className="text-[13px] leading-relaxed"><span className="font-semibold">{videoEvidence ? "Opening hook" : a.media_basis === "image" ? "Visible hook" : "Copy hook"}:</span> {a.hook_text}</p>}
        {a.angle && <p className="text-sm leading-relaxed font-medium text-foreground">{a.angle}</p>}
      </section>

      {/* 4. Why It Prints */}
      {info.whyList.length > 0 && (
        <section className="flex flex-col gap-3 border-t border-border/70 pt-5">
          <h2 className="text-sm font-medium tracking-[-0.02em]">Why it may persuade</h2>
          <ol className="flex flex-col gap-2">
            {info.whyList.map((w, k) => (
              <li key={k} className="flex gap-3 text-sm leading-snug text-foreground/95">
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center tabular-nums text-xs font-semibold text-muted-foreground">{k + 1}</span>
                <span>{w}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Video timeline: only when genuine video evidence is available. */}
      {scriptLines.length > 0 && (
        <section className="flex flex-col gap-3 border-t border-border/70 pt-5">
          <div className="flex items-center justify-between gap-2">
            <span className={LABEL}>
              {a.media_basis === "video" ? "Frame-by-frame script" : "Visual hierarchy"}
              {a.media_basis === "video" && <span className="ml-1.5 font-normal normal-case opacity-70">· tap time to jump</span>}
            </span>
            <button
              type="button"
              onClick={() => void copyFullScript()}
              className="ad-copy-button inline-flex items-center border font-medium text-muted-foreground"
            >
              {copiedScript ? <Check className="size-3 text-ok" /> : <Copy className="size-3" />}
              <span>{copiedScript ? "Copied" : "Copy script"}</span>
            </button>
          </div>
          <ol className="flex flex-col divide-y divide-border/60">
            {scriptLines.map((s, k) => {
              const hasRange = a.media_basis === "video" && (s.end_s > s.start_s || s.start_s > 0 || k === 0);
              return (
                <li key={k} className="py-2 first:pt-0 last:pb-0">
                  <button
                    type="button"
                    onClick={() => seek(s.start_s)}
                    disabled={a.media_basis !== "video"}
                    className="group flex w-full items-start gap-3 rounded-lg px-1.5 py-1 text-left transition-colors enabled:hover:bg-foreground/[0.05]"
                  >
                    {hasRange && (
                      <span className="mt-0.5 shrink-0 text-xs font-semibold text-muted-foreground tabular-nums">
                        {fmtDuration(s.start_s)}{s.end_s > s.start_s ? `–${fmtDuration(s.end_s)}` : ""}
                      </span>
                    )}
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        {s.role && (
                          <span className="tabular-nums text-xs font-semibold text-muted-foreground">
                            {s.role}
                          </span>
                        )}
                      </span>
                      {s.voiceover && (
                        <span className="text-sm leading-snug font-medium text-foreground">
                          &ldquo;{s.voiceover}&rdquo;
                        </span>
                      )}
                      {s.on_screen_text && (
                        <span className="text-xs font-medium text-foreground/80">
                          Text: {s.on_screen_text}
                        </span>
                      )}
                      <span className="text-xs leading-snug text-muted-foreground">{s.visual}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {/* 5. The Offer & Who Buys */}
      {(a.offer || a.target_audience) && (
        <section className="flex flex-col gap-4 border-t border-border/70 pt-5">
          {a.offer && (
            <div className="flex flex-col gap-1">
              <span className="block tabular-nums text-xs text-muted-foreground">The offer</span>
              <span className="mt-0.5 block text-[13px] font-medium text-foreground">{a.offer}</span>
            </div>
          )}
          {a.target_audience && (
            <div className="flex flex-col gap-1">
              <span className="block tabular-nums text-xs text-muted-foreground">Likely audience (inference)</span>
              <span className="mt-0.5 block text-[13px] font-medium text-foreground">{a.target_audience}</span>
            </div>
          )}
        </section>
      )}

      {/* 1. The Play — one crisp move to ship next */}
      {a.takeaway && (
        <section className="flex flex-col gap-2 border-l-2 border-foreground pl-4">
          <span className="mb-1.5 flex items-center justify-between gap-2 tabular-nums text-xs font-semibold text-foreground/75">
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="size-3.5" /> One idea to test
            </span>
            <span className="font-sans text-[11px] font-normal tracking-normal text-muted-foreground normal-case">
              Recommendation
            </span>
          </span>
          <p className="text-base leading-relaxed font-semibold tracking-tight text-foreground">{a.takeaway}</p>
        </section>
      )}

      {/* Lowest priority: tags & media basis */}
      <footer className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-3 text-xs text-muted-foreground">
        {a.awareness_level && <span className="capitalize">{a.awareness_level}</span>}
        {(a.format_tags ?? []).slice(0, 3).map((tag) => (
          <span key={tag}>· {tag}</span>
        ))}
        <span className="ml-auto inline-flex items-center gap-1 opacity-80">
          <Check className="size-3 shrink-0" />
          {videoEvidence ? "Video evidence" : a.media_basis === "image" ? "Image + copy" : "Copy only"}
        </span>
      </footer>
    </div>
  );
}

// ------------------------------------------------------------------ layouts

const DETAIL_TABS = [
  { id: "overview", label: "Overview", icon: FileText },
  { id: "analysis", label: "AI analysis", icon: Sparkles },
  { id: "details", label: "Details", icon: InfoIcon },
] as const;
type DetailTab = (typeof DETAIL_TABS)[number]["id"];

export function AdDetailView({ ad }: { ad: AdDetail }) {
  const [tab, setTab] = useState<DetailTab>("overview");
  const [creativeRatio, setCreativeRatio] = useState(() => creativeRatios.get(ad.media[0]?.url ?? ad.thumbnail_url ?? "") ?? 9 / 16);
  const info = useAdInfo(ad, tab === "analysis");
  const videoRef = useRef<HTMLVideoElement>(null);
  const seek = (s: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = s;
    void v.play().catch(() => undefined);
  };
  const mediaDownloadUrl = ad.video_url ?? ad.thumbnail_url ?? ad.media[0]?.url ?? null;
  const markets = (ad.countries.length ? ad.countries : ad.library_countries ?? []).slice(0, 8);
  const panelClass = "ad-reading-panel";
  return (
    <div data-popup-keep className="ad-workspace" style={{ "--creative-ratio": creativeRatio } as React.CSSProperties}>
      <div className="ad-detail-grid">
        {/* Left Stage: creative preview, Save and Download */}
        <section aria-label="Ad creative" className="ad-creative-column relative">
          <div className="absolute top-4 right-5 z-20 flex items-center gap-2">
            <div className="[&_button]:h-9 [&_button]:rounded-[10px] [&_button]:border [&_button]:border-border [&_button]:bg-card [&_button]:px-3 [&_button]:text-[12px] [&_button]:font-semibold [&_button]:text-foreground [&_button]:shadow-xs">
              <SaveButton adId={ad.id} />
            </div>
            {mediaDownloadUrl && (
              <a
                href={mediaDownloadUrl}
                target="_blank"
                rel="noreferrer noopener"
                download
                title="Download creative"
                aria-label="Download creative"
                className="grid size-9 place-items-center rounded-full border border-border bg-card text-foreground/75 shadow-xs transition-all hover:bg-surface hover:text-foreground active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/65 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                <Download className="size-3.5" />
              </a>
            )}
          </div>
          <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
            <Stage ad={ad} videoRef={videoRef} libraryUrl={info.libraryUrl} className="ad-stage" mediaClass="ad-stage-media" onRatio={setCreativeRatio} />
          </div>
        </section>

        {/* Right Inspector Panel (Image 4 exact layout) */}
        <aside aria-label="Ad copy and creative breakdown" className="ad-detail-sidebar">
          <div className="ad-tabs-wrap pt-6 pb-3">
            <div role="tablist" aria-label="Ad detail sections" className="ad-section-tabs" onKeyDown={(event) => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const current = DETAIL_TABS.findIndex(t => t.id === tab);
              const index = event.key === "Home" ? 0 : event.key === "End" ? DETAIL_TABS.length - 1 : (current + (event.key === "ArrowRight" ? 1 : -1) + DETAIL_TABS.length) % DETAIL_TABS.length;
              const next = DETAIL_TABS[index]!.id;
              setTab(next);
              event.currentTarget.querySelector<HTMLButtonElement>(`[data-section="${next}"]`)?.focus();
            }}>
              {DETAIL_TABS.map(({ id, label }) => {
                const isTikTokAd = ad.brand_platform === "tiktok" || ad.platforms.includes("tiktok");
                const TabLogo =
                  id === "overview"
                    ? <OverviewMark className="size-3.5" />
                    : id === "analysis"
                      ? <GeminiLogo className="size-4" />
                      : isTikTokAd
                        ? <TikTokLogo className="size-3.5" />
                        : <MetaLogo className="size-4" />;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    data-section={id}
                    id={`${ad.id}-${id}-tab`}
                    aria-selected={tab === id}
                    aria-controls={`${ad.id}-${id}`}
                    tabIndex={tab === id ? 0 : -1}
                    onClick={() => setTab(id)}
                    className="ad-section-tab"
                  >
                    {TabLogo}
                    {id === "details" ? `Ads (${info.versions})` : label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Overview Tab: Exact Image 4 "Creative details" Key-Value Spec Table */}
          <div id={`${ad.id}-overview`} role="tabpanel" tabIndex={0} aria-labelledby={`${ad.id}-overview-tab`} hidden={tab !== "overview"} className={`${panelClass} ad-overview-panel`}>
            <div className="flex flex-col gap-4 pt-1">
              <div>
                <h2 className="mb-3.5 text-[13px] font-medium tracking-[-0.02em] text-foreground">Creative details</h2>
                <dl className="flex flex-col gap-3 text-[13px]">
                  <div className="grid grid-cols-[120px_1fr] items-center gap-3">
                    <dt className="text-muted-foreground">Status</dt>
                    <dd className="inline-flex items-center gap-1.5 font-medium text-foreground">
                      <span className={cn("size-2 rounded-full", ad.is_active ? "bg-ok" : "bg-muted-foreground/50")} />
                      {ad.is_active ? "Active" : ad.end_date ? `Ended ${fmtDate(ad.end_date)}` : "Inactive"}
                    </dd>
                  </div>
                  <div className="grid grid-cols-[120px_1fr] items-center gap-3">
                    <dt className="text-muted-foreground">Runtime</dt>
                    <dd className="inline-flex items-center gap-1.5 font-medium text-foreground tabular-nums">
                      <Clock className="size-3.5 text-muted-foreground" />
                      {ad.days_running == null ? "—" : `${Math.max(0, ad.days_running)} day${ad.days_running === 1 ? "" : "s"}`}
                    </dd>
                  </div>
                  <div className="grid grid-cols-[120px_1fr] items-center gap-3">
                    <dt className="text-muted-foreground">First seen</dt>
                    <dd className="inline-flex items-center gap-1.5 font-medium text-foreground">
                      <Eye className="size-3.5 text-muted-foreground" />
                      {fmtDate(ad.start_date)}
                    </dd>
                  </div>
                  <div className="grid grid-cols-[120px_1fr] items-center gap-3">
                    <dt className="text-muted-foreground">Ad count</dt>
                    <dd className="inline-flex items-center gap-1.5 font-medium text-foreground tabular-nums">
                      {ad.brand_platform === "tiktok" || ad.platforms.includes("tiktok") ? (
                        <TikTokLogo className="size-3.5" />
                      ) : (
                        <MetaLogo className="size-4" />
                      )}
                      {info.versions}
                    </dd>
                  </div>
                  {ad.platforms.length > 0 && (
                    <div className="grid grid-cols-[120px_1fr] items-center gap-3">
                      <dt className="text-muted-foreground">Platforms</dt>
                      <dd><PlatformIcons platforms={ad.platforms.filter((p) => ["facebook", "instagram", "tiktok"].includes(p))} /></dd>
                    </div>
                  )}
                  {markets.length > 0 && (
                    <div className="grid grid-cols-[120px_1fr] items-center gap-3">
                      <dt className="text-muted-foreground">Target country</dt>
                      <dd className="flex flex-wrap items-center gap-1">
                        <Globe className="mr-0.5 size-3.5 text-muted-foreground" />
                        {markets.map((c) => (
                          <span key={c} className="inline-flex items-center gap-1 tabular-nums text-xs font-medium text-foreground after:mx-0.5 after:text-border after:content-['/'] last:after:content-none">
                            {c}
                          </span>
                        ))}
                      </dd>
                    </div>
                  )}
                  <div className="grid grid-cols-[120px_1fr] items-center gap-3">
                    <dt className="text-muted-foreground">Brand</dt>
                    <dd className="flex min-w-0 items-center justify-between gap-2">
                      {ad.brand_id ? (
                        <Link
                          href={`/brands/${ad.brand_id}`}
                          onClick={info.panel.close}
                          aria-label={`Open ${ad.brand_name ?? "advertiser"} brand page`}
                          title={`Open ${ad.brand_name ?? "advertiser"} brand page`}
                          className="inline-flex shrink-0 items-center rounded-md transition-opacity hover:opacity-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/65"
                        >
                          <BrandAvatar name={ad.brand_name} src={ad.brand_logo} fallbackSrc={ad.brand_logo_small} domain={ad.brand_website} preferFullSize className="h-11 w-12 text-sm" />
                        </Link>
                      ) : (
                        <BrandAvatar name={ad.brand_name} src={ad.brand_logo} fallbackSrc={ad.brand_logo_small} domain={ad.brand_website} preferFullSize className="h-11 w-12 text-sm" />
                      )}
                      {ad.brand_id && (
                        <TrackButton
                          brandId={ad.brand_id}
                          status={(ad.brand_status as "tracked" | "discovered" | "ignored") ?? "discovered"}
                          size="sm"
                          className="h-9! rounded-[10px]! px-3! font-semibold"
                        />
                      )}
                    </dd>
                  </div>
                  <div className="grid grid-cols-[120px_1fr] items-center gap-3">
                    <dt className="text-muted-foreground">Visual format</dt>
                    <dd>
                      <span className="inline-flex items-center gap-2 text-[13px] font-medium text-foreground">
                        {ad.format === "dco" ? <Layers3 className="size-4 text-muted-foreground" /> : ad.format === "carousel" ? <Images className="size-4 text-muted-foreground" /> : ad.format === "video" || ad.video_url ? <Film className="size-4 text-muted-foreground" /> : <ImageIcon className="size-4 text-muted-foreground" />}
                        {info.format}
                      </span>
                    </dd>
                  </div>
                  {info.destination && (
                    <div className="grid grid-cols-[120px_1fr] items-start gap-3">
                      <dt className="pt-0.5 text-muted-foreground">Landing page</dt>
                      <dd className="min-w-0">
                        <a
                          href={info.destination.url}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="inline-flex max-w-full items-center gap-1.5 text-[13px] font-medium text-foreground/90 hover:text-pink-ink hover:underline"
                        >
                          <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" />
                          <span className="truncate">{info.destination.domain ?? info.destination.url}</span>
                        </a>
                      </dd>
                    </div>
                  )}
                </dl>
              </div>
            </div>
          </div>

          <div id={`${ad.id}-analysis`} role="tabpanel" tabIndex={0} aria-labelledby={`${ad.id}-analysis-tab`} hidden={tab !== "analysis"} className={panelClass}>
            <section className="flex flex-col gap-4"><Breakdown ad={ad} info={info} seek={seek} /></section>
          </div>
          <div id={`${ad.id}-details`} role="tabpanel" tabIndex={0} aria-labelledby={`${ad.id}-details-tab`} hidden={tab !== "details"} className={panelClass}>
            <div className="flex flex-col gap-7 pb-5">
              <CopyText ad={ad} />
              <section className="flex flex-col gap-3 border-t border-border/70 pt-6">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-sm font-medium tracking-[-0.02em]">Ad instances <span className="ml-1 font-normal text-muted-foreground">{info.versions}</span></h2>
                  {ad.cta && <span className="text-xs font-medium text-muted-foreground">{ad.cta}</span>}
                </div>
                <div className="flex flex-col divide-y divide-border/65">
                  <div className="flex flex-col gap-2 py-3 first:pt-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                        <span className={cn("size-1.5 rounded-full", ad.is_active ? "bg-ok" : "bg-muted-foreground/50")} />
                        {ad.is_active ? "Active" : "Ended"} <span className="font-normal text-muted-foreground">{fmtDate(ad.start_date)}</span>
                      </span>
                      <span className="text-xs font-medium text-muted-foreground">Current ad</span>
                    </div>
                    {ad.library_ad_id && <span className="text-xs text-muted-foreground">Library ID {ad.library_ad_id}</span>}
                    <PlatformIcons platforms={ad.platforms} />
                  </div>
                  {ad.variant_list.slice(0, 8).map((v) => {
                    const vUrl = cleanLandingUrl(v.landing_url);
                    return (
                      <article key={v.id} className="flex flex-col gap-2 py-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                            <span className={cn("size-1.5 rounded-full", v.is_active ? "bg-ok" : "bg-muted-foreground/50")} />
                            {v.is_active ? "Active" : "Ended"}
                            {v.start_date && <span className="font-normal text-muted-foreground">{fmtDate(v.start_date)}</span>}
                          </span>
                          <button type="button" onClick={() => info.panel.open(v.id, [{ id: ad.id }, ...ad.variant_list.map(({ id }) => ({ id }))])} className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-semibold text-foreground transition-colors hover:text-pink-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/65">
                            View <ArrowUpRight className="size-3.5" />
                          </button>
                        </div>
                        {(v.headline || v.body_text) && <p className="line-clamp-2 text-[13px] leading-relaxed text-foreground">{v.headline || v.body_text}</p>}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          {v.cta && <span>{v.cta}</span>}
                          {v.countries.length > 0 && <span>{v.countries.slice(0, 3).join(", ")}</span>}
                          {vUrl && <a href={vUrl} target="_blank" rel="noreferrer noopener" className="inline-flex max-w-full items-center gap-1 text-foreground/80 hover:underline underline-offset-2"><ExternalLink className="size-3 shrink-0" /><span className="truncate">{hostOf(vUrl) ?? vUrl}</span></a>}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
              {info.destination && (
                <section className="flex flex-col gap-3 border-t border-border/70 pt-6">
                  <h2 className="text-sm font-medium tracking-[-0.02em]">Advertiser destination</h2>
                  <LandingAddressCard adId={ad.id} url={info.destination.url} domain={info.destination.domain} />
                </section>
              )}
              <section className="flex flex-col gap-2 border-t border-border/70 pt-6">
                <h2 className="text-sm font-medium tracking-[-0.02em]">Ad Library record</h2>
                <Facts ad={ad} info={info} />
                {info.libraryUrl && (
                  <a href={info.libraryUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-2 self-start py-2 text-[13px] font-semibold text-foreground hover:underline underline-offset-4">
                    {ad.brand_platform === "tiktok" || ad.platforms.includes("tiktok") ? <TikTokLogo className="size-4" /> : <MetaLogo className="size-4" />}
                    View original ad <ArrowUpRight className="size-3.5" />
                  </a>
                )}
              </section>
            </div>
          </div>

          {/* Sticky Bottom Actions: Prominent Landing Page CTA + Close */}
          <footer className="mt-auto flex flex-col gap-2 border-t border-border/70 px-6 py-4">
            {info.destination ? (
              <a
                href={info.destination.url}
                target="_blank"
                rel="noreferrer noopener"
                className="group mx-auto flex w-fit max-w-full min-h-12 items-center justify-center gap-4 rounded-lg px-1 py-1 text-left text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/65 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                <span className="flex min-w-0 max-w-[190px] flex-col gap-1">
                  <span className="text-xs font-medium text-muted-foreground">Landing page</span>
                  <span className="truncate text-[13px] font-semibold tracking-tight">{info.destination.domain ?? new URL(info.destination.url).hostname}</span>
                </span>
                <span data-variant="primary" className="atria-btn">
                  Visit site <ArrowUpRight className="size-4" />
                </span>
              </a>
            ) : info.libraryUrl ? (
              <a
                href={info.libraryUrl}
                target="_blank"
                rel="noreferrer noopener"
                className="group mx-auto flex w-fit max-w-full min-h-12 items-center justify-center gap-4 rounded-lg px-1 py-1 text-left text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/65 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                <span className="flex min-w-0 items-center gap-2">
                  {ad.brand_platform === "tiktok" || ad.platforms.includes("tiktok") ? <TikTokLogo className="size-6" /> : <MetaLogo className="size-6" />}
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="text-xs font-medium text-muted-foreground">Original ad</span>
                    <span className="truncate text-[13px] font-semibold">{ad.brand_platform === "tiktok" || ad.platforms.includes("tiktok") ? "TikTok" : "Meta"} Ad Library</span>
                  </span>
                </span>
                <span data-variant="primary" className="atria-btn">
                  Open ad <ArrowUpRight className="size-4" />
                </span>
              </a>
            ) : null}
            <button
              type="button"
              onClick={info.panel.close}
              className="h-9 rounded-lg text-center text-xs font-semibold text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/65 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              Close
            </button>
          </footer>
        </aside>
      </div>
    </div>
  );
}

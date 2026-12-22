"use client";

import { ArrowUpRight, Check, Copy, Globe, Loader2, Lock, Sparkles } from "@/components/icons";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { LandingPagePreview } from "@/lib/server/context-preview";
import { cn } from "@/lib/utils";

export function parseWebsiteDisplay(rawUrl?: string | null, rawDomain?: string | null): {
  href: string;
  host: string;
  path: string;
} | null {
  const candidate = rawUrl?.trim() || (rawDomain?.trim() ? `https://${rawDomain.trim().replace(/^https?:\/\//i, "")}` : "");
  if (!candidate) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const host = url.hostname.replace(/^www\./i, "").toLowerCase();
    const rawPath = url.pathname.replace(/\/+$/, "");
    const path = rawPath && rawPath !== "/" ? rawPath.slice(0, 48) + (rawPath.length > 48 ? "…" : "") : "";
    return { href: url.href, host, path };
  } catch {
    if (!rawDomain) return null;
    const clean = rawDomain.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/.*$/, "").toLowerCase();
    if (!clean || !clean.includes(".")) return null;
    return { href: `https://${clean}/`, host: clean, path: "" };
  }
}

/**
 * Refined SaaS website address display.
 * - `inline`: minimal globe + hostname for dense cards and rails
 * - `pill`: crisp warm-stone address chip with optional copy button
 * - `bar`: browser-style address bar for brand headers and ad detail views
 */
export function WebsiteAddress({
  url,
  domain,
  variant = "pill",
  showPath = false,
  showCopy = false,
  className,
}: {
  url?: string | null;
  domain?: string | null;
  variant?: "inline" | "pill" | "bar";
  showPath?: boolean;
  showCopy?: boolean;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const parsed = parseWebsiteDisplay(url, domain);
  if (!parsed) return null;

  const copy = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(parsed.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
      toast.success("Website address copied");
    } catch {
      toast.error("Could not copy address");
    }
  };

  if (variant === "inline") {
    return (
      <a
        href={parsed.href}
        target="_blank"
        rel="noreferrer noopener"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        title={parsed.href}
        className={cn(
          "group/addr inline-flex max-w-full items-center gap-1 tabular-nums text-xs text-muted-foreground transition-colors hover:text-foreground",
          className,
        )}
      >
        <Globe className="size-3 shrink-0 opacity-65 transition-opacity group-hover/addr:opacity-100" />
        <span className="truncate">{parsed.host}</span>
        {showPath && parsed.path && <span className="truncate opacity-60">{parsed.path}</span>}
        <ArrowUpRight className="size-2.5 shrink-0 opacity-0 transition-all group-hover/addr:translate-x-0.5 group-hover/addr:-translate-y-0.5 group-hover/addr:opacity-80" />
      </a>
    );
  }

  if (variant === "bar") {
    return (
      <div
        className={cn(
          "flex min-w-0 items-center gap-2 rounded-lg border border-border/80 bg-surface/80 px-3 py-1.5 text-xs transition-colors hover:border-foreground/20 dark:bg-card",
          className,
        )}
      >
        <span className="grid size-5 shrink-0 place-items-center rounded-md bg-card text-ok shadow-xs">
          <Lock className="size-2.5" strokeWidth={2.2} />
        </span>
        <a
          href={parsed.href}
          target="_blank"
          rel="noreferrer noopener"
          title={parsed.href}
          className="group/bar flex min-w-0 flex-1 items-baseline gap-0.5 tabular-nums text-xs"
        >
          <span className="truncate font-medium text-foreground group-hover/bar:underline group-hover/bar:underline-offset-2">{parsed.host}</span>
          {showPath && parsed.path && <span className="truncate text-muted-foreground/80">{parsed.path}</span>}
        </a>
        {showCopy && (
          <button
            type="button"
            onClick={copy}
            title="Copy website address"
            className="grid size-6 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-card hover:text-foreground"
          >
            {copied ? <Check className="size-3 text-ok" /> : <Copy className="size-3" />}
          </button>
        )}
        <a
          href={parsed.href}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-border/80 bg-card px-2 text-xs font-medium text-foreground transition-colors hover:border-foreground/25 hover:bg-surface-2"
        >
          Visit
          <ArrowUpRight className="size-3 text-muted-foreground" />
        </a>
      </div>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-md border border-border/80 bg-surface/85 px-2 py-0.5 text-xs transition-colors hover:border-foreground/25 hover:bg-card",
        className,
      )}
    >
      <a
        href={parsed.href}
        target="_blank"
        rel="noreferrer noopener"
        onClick={(e) => e.stopPropagation()}
        title={parsed.href}
        className="group/pill inline-flex min-w-0 items-center gap-1.5 tabular-nums text-foreground/85 hover:text-foreground"
      >
        <Globe className="size-3 shrink-0 text-muted-foreground transition-colors group-hover/pill:text-foreground" />
        <span className="truncate font-medium">{parsed.host}</span>
        {showPath && parsed.path && <span className="truncate text-muted-foreground">{parsed.path}</span>}
        <ArrowUpRight className="size-3 shrink-0 text-muted-foreground transition-transform group-hover/pill:translate-x-0.5 group-hover/pill:-translate-y-0.5 group-hover/pill:text-foreground" />
      </a>
      {showCopy && (
        <button
          type="button"
          onClick={copy}
          aria-label="Copy website address"
          title="Copy website address"
          className="ml-0.5 grid size-5 shrink-0 place-items-center rounded-sm text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
        >
          {copied ? <Check className="size-3 text-ok" /> : <Copy className="size-3" />}
        </button>
      )}
    </span>
  );
}

/**
 * Sleek browser-style landing destination card with on-demand Context.dev live page intelligence.
 */
export function LandingAddressCard({
  adId,
  url,
  domain,
}: {
  adId: string;
  url?: string | null;
  domain?: string | null;
}) {
  const [preview, setPreview] = useState<LandingPagePreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const parsed = parseWebsiteDisplay(url, domain);

  useEffect(() => {
    if (!url) return;
    let active = true;
    void fetch(`/api/ads/${adId}/landing-preview`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { preview?: LandingPagePreview | null } | null) => {
        if (active && data?.preview) setPreview(data.preview);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [adId, url]);

  if (!parsed) return null;

  const inspectWithContext = async () => {
    if (loading) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/ads/${adId}/landing-preview`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { preview?: LandingPagePreview; error?: string };
      if (!res.ok || !data.preview) throw new Error(data.error ?? "Could not inspect this landing page.");
      setPreview(data.preview);
      toast.success("Landing page scanned via Context.dev");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not inspect this landing page.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <a href={parsed.href} target="_blank" rel="noreferrer noopener" title={parsed.href} className="group flex min-w-0 flex-1 items-center gap-2 text-foreground hover:underline underline-offset-4">
          <Globe className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate text-[13px] font-semibold">{parsed.host}</span>
          <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" />
        </a>
        <button type="button" aria-label="Copy website address" title="Copy website address" onClick={async () => { try { await navigator.clipboard.writeText(parsed.href); setCopied(true); setTimeout(() => setCopied(false), 1600); toast.success("Website address copied"); } catch { toast.error("Could not copy address"); } }} className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/65">
          {copied ? <Check className="size-4 text-ok" /> : <Copy className="size-4" />}
        </button>
        {url && !preview && (
          <button type="button" onClick={() => void inspectWithContext()} disabled={loading} title="Inspect this destination page live with Context.dev" data-variant="outline" className="atria-btn">
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
            {loading ? "Scanning..." : "Inspect"}
          </button>
        )}
      </div>
      {parsed.path && <p className="-mt-2 truncate text-xs text-muted-foreground">{parsed.path}</p>}
      {preview && (preview.title || preview.description || preview.image) && (
        <a href={parsed.href} target="_blank" rel="noreferrer noopener" className="group flex items-start gap-3 border-t border-border/60 pt-3">
          {preview.image && (
            // eslint-disable-next-line @next/next/no-img-element -- Context.dev verified landing page image
            <img src={preview.image} alt="" referrerPolicy="no-referrer" loading="lazy" className="size-16 shrink-0 rounded-lg object-cover" />
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            {preview.title && <span className="text-[13px] font-semibold leading-snug group-hover:underline underline-offset-2">{preview.title}</span>}
            {preview.price && <span className="text-xs font-medium text-foreground">{preview.price}</span>}
            {preview.description && <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{preview.description}</p>}
          </div>
          <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" />
        </a>
      )}
    </div>
  );
}

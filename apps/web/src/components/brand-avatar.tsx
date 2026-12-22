"use client";

import { useCallback, useMemo, useState } from "react";
import { cn } from "@/lib/utils";

const MULTI_PART_TLDS = new Set([
  "co.uk", "org.uk", "com.au", "co.nz", "co.jp", "com.br", "com.mx", "co.kr", "co.in", "com.sg", "com.hk", "co.za",
]);

function extractRootDomain(raw?: string | null): string | null {
  if (!raw) return null;
  const host = raw.trim().replace(/^https?:\/\//i, "").split(/[/?#]/)[0]?.toLowerCase().replace(/\.$/, "") ?? "";
  const parts = host.split(".").filter(Boolean);
  if (parts.length < 2) return null;
  const lastTwo = parts.slice(-2).join(".");
  if (MULTI_PART_TLDS.has(lastTwo) && parts.length >= 3) return parts.slice(-3).join(".");
  return lastTwo;
}

/**
 * Uncropped, format-free brand logo: renders the logo cleanly as-is (object-contain, zero circle or square crop)
 * with automatic domain logo fallbacks so logos never go missing.
 */
export function BrandAvatar({
  name,
  src,
  fallbackSrc,
  domain,
  className,
  preferFullSize = false,
}: {
  name: string | null;
  src: string | null;
  fallbackSrc?: string | null;
  domain?: string | null;
  className?: string;
  preferFullSize?: boolean;
}) {
  const sources = useMemo(() => {
    const out: string[] = [];
    const push = (u?: string | null) => {
      if (u && u.trim() && !out.includes(u.trim())) out.push(u.trim());
    };
    const root = extractRootDomain(domain);
    // Prefer stored logo / Graph picture first, then Google high-res favicon fallback (never dead Clearbit).
    if (preferFullSize) {
      // Only request the larger rendition on the existing official Meta picture endpoint.
      try {
        const original = src ? new URL(src) : null;
        if (original?.hostname === "graph.facebook.com" && original.pathname.endsWith("/picture")) {
          original.searchParams.set("width", "1080");
          original.searchParams.set("height", "1080");
          push(original.toString());
        }
      } catch { /* Local or non-URL asset: use as-is. */ }
      push(src);
      if (root) push(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(root)}&sz=256`);
      push(fallbackSrc);
    } else {
      push(fallbackSrc);
      push(src);
      if (root) push(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(root)}&sz=128`);
    }
    return out;
  }, [src, fallbackSrc, domain, preferFullSize]);

  const [idx, setIdx] = useState(0);
  const initial = (name ?? "?").trim().slice(0, 2).toUpperCase();
  const current = sources[idx];
  const [loaded, setLoaded] = useState<string | null>(null);

  const isAcceptable = useCallback((image: HTMLImageElement) => image.naturalWidth > 1 && image.naturalHeight > 1 && (!preferFullSize || Math.max(image.naturalWidth, image.naturalHeight) >= 96 || idx >= sources.length - 1), [preferFullSize, idx, sources.length]);
  const imageRef = useCallback(
    (image: HTMLImageElement | null) => {
      if (!image?.complete) return;
      if (isAcceptable(image)) {
        setLoaded(current ?? null);
      } else if (current) {
        setIdx((i) => i + 1);
      }
    },
    [current, isAcceptable],
  );

  const ready = !!current && loaded === current;

  return (
    <span
      className={cn(
        "relative inline-flex size-8 shrink-0 items-center justify-center bg-transparent font-display text-xs font-medium tracking-[-0.02em] text-foreground/70",
        className,
      )}
    >
      {!ready && (
        <span aria-hidden className="inline-flex size-full items-center justify-center bg-transparent">
          {initial}
        </span>
      )}
      {current && (
        // eslint-disable-next-line @next/next/no-img-element -- remote uncropped brand logo
        <img
          key={current}
          ref={imageRef}
          src={current}
          alt={name ? `${name} logo` : ""}
          referrerPolicy="no-referrer"
          loading={preferFullSize ? "eager" : "lazy"}
          decoding="async"
          onError={() => setIdx((i) => i + 1)}
          onLoad={(e) => {
            const img = e.currentTarget;
            // Reject 1x1 blank placeholders (e.g. broken Facebook Graph silhouette redirects)
            if (!isAcceptable(img)) {
              setIdx((i) => i + 1);
            } else {
              setLoaded(current);
            }
          }}
          className={cn(
            "h-full w-auto max-w-full bg-transparent object-contain mix-blend-multiply transition-opacity duration-150 dark:mix-blend-normal dark:brightness-[0.95] dark:contrast-[1.04]",
            ready ? "opacity-100" : "opacity-0",
          )}
        />
      )}
    </span>
  );
}

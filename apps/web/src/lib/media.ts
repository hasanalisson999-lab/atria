/**
 * Fast ad image URL helper.
 * Meta's edge CDN (fbcdn.net / cdninstagram.com), Cloudflare R2, and local `/api/ads/...` endpoints
 * already serve HTTP/3 edge-cached images in ~150-350ms, whereas routing them through wsrv.nl adds
 * 800-1,600ms of proxy latency and occasional 403/429 rejections on dense brand grids.
 * Therefore direct CDN/R2/local URLs bypass the proxy completely for immediate first-paint loading.
 */
const RESIZER = "https://wsrv.nl/?url=";
const DIRECT_CDN_RE = /^https?:\/\/[^/]*(?:fbcdn\.net|facebook\.com|cdninstagram\.com|r2\.dev|r2\.adspo\.co|tiktokcdn\.com|supabase\.co)\//i;

export function sized(src: string | null | undefined, width: number): string | undefined {
  if (!src) return undefined;
  if (!/^https?:\/\//i.test(src) || src.startsWith(RESIZER) || DIRECT_CDN_RE.test(src)) return src;
  return `${RESIZER}${encodeURIComponent(src)}&w=${Math.round(width)}&we&output=webp&q=78`;
}

export function sizedSet(src: string | null | undefined, cssWidth: number): string | undefined {
  if (!src || !/^https?:\/\//i.test(src) || DIRECT_CDN_RE.test(src)) return undefined;
  return `${sized(src, cssWidth)} ${cssWidth}w, ${sized(src, cssWidth * 2)} ${cssWidth * 2}w`;
}

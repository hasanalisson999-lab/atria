import "server-only";
import { ANALYSIS_VERSION, FreeTierExhaustedError, NoFreeModelError, analyzeCreativeAny, keysFromEnv, saveAnalysis } from "@signal/shared/ai";
import { isCreativeBytes } from "@signal/shared";
import { fromPostgresJs } from "@signal/shared/db";
import { getSql, isUnavailable } from "./db";
import { r2FromEnv } from "@signal/shared/storage";

type ActionResult = { ok: true; message?: string } | { ok: false; error: string };
const UUID = /^[0-9a-f-]{36}$/i;
function sqlOrError() {
  const sql = getSql();
  if (isUnavailable(sql)) throw new Error(sql.reason);
  return sql;
}

// ---------------------------------------------------------------- AI breakdown (Gemini free tier)

// Allow real video creatives (up to 6 MB / 4s) so Gemini watches & transcribes every spoken second accurately.
const MAX_VIDEO_BYTES = 6 * 1024 * 1024;
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;

async function download(url: string, opts: { maxBytes?: number; timeoutMs?: number } = {}): Promise<{ mimeType: string; bytes: Uint8Array } | null> {
  const maxBytes = opts.maxBytes ?? MAX_IMAGE_BYTES;
  const timeoutMs = opts.timeoutMs ?? 3000;
  try {
    if (!url.startsWith("https://")) return null;
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), referrerPolicy: "no-referrer" });
    if (!res.ok) return null;
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > maxBytes) { await res.body?.cancel(); return null; }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength > maxBytes || bytes.byteLength < 500) return null;
    const mimeType = (res.headers.get("content-type") ?? "").split(";")[0] || (url.includes(".mp4") ? "video/mp4" : "image/jpeg");
    return { mimeType, bytes };
  } catch {
    return null;
  }
}

/** Smaller SD rendition when the scraper captured one (faster + fits inline). */
function sdVideoUrl(raw: unknown): string | null {
  const m = JSON.stringify(raw ?? {}).match(/"video_?[sS]d_?[uU]rl"\s*:\s*"(https:[^"]+)"/);
  return m ? m[1]!.replace(/\\u0026/g, "&").replace(/\\\//g, "/") : null;
}

/** AI breakdown of one ad (video when it fits, else the still + copy), saved to ad_analysis. */
export async function runAnalysis(adId: string): Promise<ActionResult> {
  try {
    if (!UUID.test(adId)) return { ok: false, error: "Invalid ad" };
    const keys = keysFromEnv();
    if (!keys.gemini && !keys.groq && !keys.openrouter) return { ok: false, error: "Add GEMINI_API_KEY, GROQ_API_KEY or OPENROUTER_API_KEY to .env" };
    const sql = sqlOrError();
    const [cached] = await sql`select an.ad_id from public.ad_analysis an join public.ads a on a.id=an.ad_id
      where an.version>=${ANALYSIS_VERSION} and a.id=${adId} limit 1`;
    if (cached) return { ok: true, message: "Saved analysis" };
    const [ad] = await sql<
      { id: string; format: string; headline: string | null; body_text: string | null; cta: string | null; landing_domain: string | null; video_url: string | null; thumbnail_url: string | null; raw: unknown; brand: string | null }[]
    >`select a.id, a.format::text as format, a.headline, a.body_text, a.cta, a.landing_domain, a.video_url, a.thumbnail_url, a.raw, b.name as brand
      from public.ads a left join public.brands b on b.id = a.brand_id where a.id = ${adId}`;
    if (!ad) return { ok: false, error: "Ad not found" };

    const profilePromise = sql<{ value: { name?: string } }[]>`select value from public.app_settings where key = 'brand_profile'`;
    const [manifest] = await sql<{ r2_key: string | null; thumbnail_r2_key: string | null; source_url: string; preview_url: string | null; type: string }[]>`select r2_key,thumbnail_r2_key,source_url,preview_url,type from public.ad_media where ad_id=${adId} order by position limit 1`;
    const object = async (key: string | null | undefined, fallback: string | null, mime: string, isVideo: boolean) => {
      const maxBytes = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
      const timeoutMs = isVideo ? 4000 : 2500;
      if (key) try {
        const result = await r2FromEnv().get(key, undefined, AbortSignal.timeout(timeoutMs));
        if (Number(result.ContentLength ?? 0) > maxBytes) return null;
        const bytes = await result.Body?.transformToByteArray();
        if (bytes && bytes.byteLength <= maxBytes && isCreativeBytes(bytes, isVideo ? "video" : "image")) {
          const mimeType = result.ContentType ?? mime;
          if (mimeType.startsWith(isVideo ? "video/" : "image/")) return { mimeType, bytes };
        }
      } catch { /* Refresh from the captured original URL when necessary. */ }
      const payload = fallback ? await download(fallback, { maxBytes, timeoutMs }) : null;
      return payload && payload.mimeType.startsWith(isVideo ? "video/" : "image/") && isCreativeBytes(payload.bytes, isVideo ? "video" : "image") ? payload : null;
    };
    const [video, thumb] = await Promise.all([
      (ad.format === "video" || (ad.format !== "image" && manifest?.type === "video")) ? object(manifest?.type === "video" ? manifest.r2_key : null, sdVideoUrl(ad.raw) ?? (manifest?.type === "video" ? manifest.source_url : ad.video_url), "video/mp4", true) : null,
      object(manifest?.type === "image" ? manifest.r2_key : manifest?.thumbnail_r2_key, (manifest?.type === "image" ? manifest.source_url : manifest?.preview_url ?? ad.thumbnail_url), "image/jpeg", false),
    ]);
    const media: { mimeType: string; bytes: Uint8Array }[] = video ? [video] : [];
    const still = thumb;
    if (!media.length && still) media.push(still);
    const profile = await profilePromise;

    const db = fromPostgresJs(sql);
    const { breakdown, model, provider, basis } = await analyzeCreativeAny(keys, db, {
      brand: ad.brand,
      headline: ad.headline,
      body: ad.body_text,
      cta: ad.cta,
      landingDomain: ad.landing_domain,
      format: ad.format,
      media,
      still,
      forBrand: profile[0]?.value?.name,
    });
    await saveAnalysis(db, adId, breakdown, model, basis);
    return { ok: true, message: media.length ? `Analyzed with ${model} (${provider}, free)` : "Media link expired; analyzed from the copy only" };
  } catch (e) {
    console.error("ad-analysis", adId, e instanceof Error ? e.message.slice(0, 300) : String(e));
    if (e instanceof FreeTierExhaustedError || e instanceof NoFreeModelError) return { ok: false, error: "AI analysis is temporarily at capacity. Your ad is saved; try again shortly." };
    return { ok: false, error: "The analysis service could not finish. Try again; the creative and its original details are still available." };
  }
}


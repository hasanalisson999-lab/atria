import "server-only";
import { cacheLife, cacheTag, revalidateTag } from "next/cache";
import { CATEGORIES } from "@signal/shared";
import { extractJson, generate, keysFromEnv } from "@signal/shared/ai";
import { fromPostgresJs } from "@signal/shared/db";
import { AD_STYLES } from "@/lib/ad-styles";
import { getSql, isUnavailable } from "./db";
import type { FeedFit } from "./ads";

export const AI_PERSONALIZATION_KEY = "ai-personalization-profile";

export interface AiPersonalizationProfile {
  enabled: boolean;
  preferredCategories: string[];
  preferredStyles: string[];
  keywords: string[];
  tasteSummary: string | null;
  visionScannedCount: number;
  updatedAt: number;
}

export const DEFAULT_PERSONALIZATION: AiPersonalizationProfile = {
  enabled: true,
  preferredCategories: [],
  preferredStyles: [],
  keywords: [],
  tasteSummary: null,
  visionScannedCount: 0,
  updatedAt: 0,
};

export async function readPersonalizationProfile(): Promise<AiPersonalizationProfile> {
  "use cache: remote";
  cacheLife({ stale: 120, revalidate: 120, expire: 3600 });
  cacheTag("brand-profile", "ad-library");
  const sql = getSql();
  if (isUnavailable(sql)) return DEFAULT_PERSONALIZATION;
  try {
    const [row] = await sql<{ value: Partial<AiPersonalizationProfile> }[]>`
      select value from public.app_settings where key = ${AI_PERSONALIZATION_KEY}
    `;
    if (!row?.value) return DEFAULT_PERSONALIZATION;
    return {
      enabled: row.value.enabled ?? true,
      preferredCategories: Array.isArray(row.value.preferredCategories) ? row.value.preferredCategories : [],
      preferredStyles: Array.isArray(row.value.preferredStyles) ? row.value.preferredStyles : [],
      keywords: Array.isArray(row.value.keywords) ? row.value.keywords : [],
      tasteSummary: typeof row.value.tasteSummary === "string" ? row.value.tasteSummary : null,
      visionScannedCount: typeof row.value.visionScannedCount === "number" ? row.value.visionScannedCount : 0,
      updatedAt: typeof row.value.updatedAt === "number" ? row.value.updatedAt : 0,
    };
  } catch {
    return DEFAULT_PERSONALIZATION;
  }
}

export async function savePersonalizationProfile(patch: Partial<AiPersonalizationProfile>): Promise<AiPersonalizationProfile> {
  const sql = getSql();
  if (isUnavailable(sql)) throw new Error(sql.reason);
  const current = await readPersonalizationProfile();
  const next: AiPersonalizationProfile = {
    ...current,
    ...patch,
    updatedAt: Date.now(),
  };
  await sql`
    insert into public.app_settings(key, value)
    values (${AI_PERSONALIZATION_KEY}, ${JSON.stringify(next)}::text::jsonb)
    on conflict(key) do update set value = excluded.value, updated_at = now()
  `;
  revalidateTag("brand-profile", { expire: 0 });
  revalidateTag("ad-library", { expire: 0 });
  return next;
}

export interface FollowedContext {
  followedIds: string[];
  followedNames: string[];
  followedCategories: string[];
  profile: AiPersonalizationProfile;
}

const ADJACENT_CATEGORIES: Record<string, string[]> = {
  apparel: ["footwear", "fitness", "accessories"],
  footwear: ["apparel", "fitness"],
  fitness: ["apparel", "footwear", "wellness", "supplements"],
  skincare: ["makeup", "haircare", "fragrance", "wellness"],
  makeup: ["skincare", "fragrance", "haircare"],
  haircare: ["skincare", "makeup", "wellness"],
  fragrance: ["skincare", "makeup", "accessories"],
  supplements: ["wellness", "fitness", "food"],
  wellness: ["supplements", "fitness", "skincare", "home"],
  accessories: ["apparel", "fragrance"],
  home: ["wellness", "tech"],
  food: ["supplements", "wellness"],
  pets: ["home", "wellness"],
  tech: ["fitness", "wellness", "home"],
};

/** Computes the user's followed brands, niches, and saved AI Vision personalization profile. */
export async function getFollowedContext(): Promise<FollowedContext> {
  "use cache: remote";
  cacheLife({ stale: 120, revalidate: 120, expire: 3600 });
  cacheTag("brand-profile", "brand-directory", "ad-library");
  const sql = getSql();
  const profilePromise = readPersonalizationProfile();
  if (isUnavailable(sql)) {
    const profile = await profilePromise;
    return { followedIds: [], followedNames: [], followedCategories: profile.preferredCategories, profile };
  }
  const [profile, rows] = await Promise.all([profilePromise, sql<{ id: string; name: string; category: string | null; categories: string[] | null }[]>`
    select id, name, category, categories
    from public.brands
    where status = 'tracked' and merged_into is null
    order by last_seen_at desc nulls last
    limit 40
  `]);
  const catCounts = new Map<string, number>();
  for (const r of rows) {
    for (const c of [r.category, ...(r.categories ?? [])]) {
      if (!c) continue;
      catCounts.set(c, (catCounts.get(c) ?? 0) + 1);
    }
  }
  const derivedCats = [...catCounts.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const combinedCats = [...new Set([...profile.preferredCategories, ...derivedCats])];
  return {
    followedIds: rows.map((r) => r.id),
    followedNames: rows.map((r) => r.name),
    followedCategories: combinedCats,
    profile,
  };
}

/** Builds a rich FeedFit combining followed brands, adjacent niches, AI Vision styles, and brand profile fit. */
export function buildPersonalizedFit(ctx: FollowedContext, baseFit?: FeedFit): FeedFit | undefined {
  if (!ctx.profile.enabled && !baseFit) return undefined;
  const brandIds = [...new Set([...(baseFit?.brandIds ?? []), ...ctx.followedIds])];
  const preferredCategories = ctx.followedCategories.length
    ? [...new Set([...ctx.followedCategories, ...ctx.followedCategories.flatMap((c) => ADJACENT_CATEGORIES[c] ?? [])])].slice(0, 6)
    : [];
  const preferredStyles = ctx.profile.enabled ? ctx.profile.preferredStyles : [];
  const rawTerms = [
    ...(baseFit?.terms ? [baseFit.terms] : []),
    ...(ctx.profile.enabled ? ctx.profile.keywords.slice(0, 6).map((w) => (w.includes(" ") ? `"${w}"` : w)) : []),
  ].filter(Boolean);
  if (!brandIds.length && !preferredCategories.length && !preferredStyles.length && !rawTerms.length) return baseFit;
  return {
    brandIds,
    priceMin: baseFit?.priceMin ?? 0,
    priceMax: baseFit?.priceMax ?? 100000,
    terms: rawTerms.length ? rawTerms.join(" OR ") : null,
    preferredCategories,
    preferredStyles,
  };
}

async function fetchThumbBase64(url: string): Promise<{ mimeType: string; data: string } | null> {
  try {
    if (!url.startsWith("https://")) return null;
    const res = await fetch(url, { signal: AbortSignal.timeout(3000), referrerPolicy: "no-referrer" });
    if (!res.ok) return null;
    const ct = (res.headers.get("content-type") ?? "image/jpeg").split(";")[0]!;
    if (!ct.startsWith("image/")) { await res.body?.cancel(); return null; }
    const buf = await res.arrayBuffer();
    if (buf.byteLength < 500 || buf.byteLength > 2 * 1024 * 1024) return null;
    return { mimeType: ct, data: Buffer.from(buf).toString("base64") };
  } catch {
    return null;
  }
}

/**
 * Vision-powered AI personalization pass:
 * 1) Uses multimodal Vision AI to visually inspect creatives from followed brands + unlabeled Discover ads.
 * 2) Tags unlabeled ads with canonical visual_formats (Lifestyle, Offer / Discount, Native, Animation, Expert / Authority, Reaction / Taste Test, Us vs Them, etc.).
 * 3) Builds & saves a personalized Visual Taste Profile for Discover ranking.
 */
export async function runAiVisionPersonalization(): Promise<{
  profile: AiPersonalizationProfile;
  taggedAds: number;
  usedVision: boolean;
  model: string;
}> {
  const sql = getSql();
  if (isUnavailable(sql)) throw new Error(sql.reason);
  const keys = keysFromEnv();
  if (!keys.gemini && !keys.groq && !keys.openrouter) {
    throw new Error("Configure GEMINI_API_KEY, GROQ_API_KEY, or OPENROUTER_API_KEY to enable AI Vision personalization.");
  }

  const ctx = await getFollowedContext();

  // Grab up to 6 representative ads from followed brands (or top active ads if none followed) to learn taste visually,
  // plus up to 6 unlabeled ads to visually tag with canonical visual_formats.
  const [tasteRows, unlabeledRows] = await Promise.all([
    sql<{ id: string; brand_name: string | null; category: string | null; headline: string | null; body_text: string | null; thumbnail_url: string | null; visual_formats: string[] | null }[]>`
      select a.id, b.name as brand_name, b.category, a.headline, left(a.body_text, 220) as body_text, a.thumbnail_url,
             coalesce(array(select jsonb_array_elements_text(case when jsonb_typeof(a.raw->'visual_formats') = 'array' then a.raw->'visual_formats' else '[]'::jsonb end)), '{}') as visual_formats
      from public.ads a join public.brands b on b.id = a.brand_id
      where b.merged_into is null and b.status <> 'ignored' and a.thumbnail_url is not null
        ${ctx.followedIds.length ? sql`and b.id = any(${ctx.followedIds}::uuid[])` : sql`and b.quality = 'brand'`}
      order by a.is_active desc, a.days_running desc nulls last, a.start_date desc nulls last
      limit 6
    `,
    sql<{ id: string; brand_name: string | null; headline: string | null; body_text: string | null; thumbnail_url: string | null }[]>`
      select a.id, b.name as brand_name, a.headline, left(a.body_text, 200) as body_text, a.thumbnail_url
      from public.ads a join public.brands b on b.id = a.brand_id
      where b.merged_into is null and b.quality = 'brand' and a.thumbnail_url is not null
        and (case when jsonb_typeof(a.raw->'visual_formats') = 'array' then jsonb_array_length(a.raw->'visual_formats') else 0 end) = 0
      order by a.is_active desc, a.start_date desc nulls last
      limit 6
    `,
  ]);

  const sampleForVision = [...tasteRows.slice(0, 4), ...unlabeledRows.slice(0, 4)];
  const downloaded = await Promise.all(
    sampleForVision.map(async (row) => ({
      row,
      img: row.thumbnail_url ? await fetchThumbBase64(row.thumbnail_url) : null,
    })),
  );
  const validImages = downloaded.filter((d): d is { row: typeof sampleForVision[number]; img: { mimeType: string; data: string } } => !!d.img).slice(0, 6);

  const validCategoryIds = CATEGORIES.map((c) => c.id);
  const validStyleLabels = AD_STYLES.map((s) => `${s.id} (${s.label})`);
  const validRawFormatNames = AD_STYLES.map((s) => s.rawFormats[0]!);

  const prompt = [
    "You are an AI Creative Director with vision. Study the attached ad creative images and metadata.",
    `User follows these brands: ${ctx.followedNames.length ? ctx.followedNames.join(", ") : "None yet (general ecommerce)"}.`,
    `Followed niches: ${ctx.followedCategories.length ? ctx.followedCategories.join(", ") : "General DTC"}.`,
    "",
    "Ads shown (in exact image order):",
    ...validImages.map((item, idx) =>
      `[Image ${idx + 1}] ad_id=${item.row.id} | brand=${item.row.brand_name ?? "unknown"} | headline=${item.row.headline ?? "-"} | copy=${item.row.body_text ?? "-"}`
    ),
    ...(unlabeledRows.length ? [
      "",
      "Unlabeled ads to classify into visual styles:",
      ...unlabeledRows.map((r) => `- ad_id=${r.id} | brand=${r.brand_name ?? "unknown"} | headline=${r.headline ?? "-"} | copy=${r.body_text ?? "-"}`),
    ] : []),
    "",
    `Allowed category IDs: ${validCategoryIds.join(", ")}`,
    `Allowed style IDs: ${validStyleLabels.join(", ")}`,
    `Allowed raw visual format labels for ad_tags: ${validRawFormatNames.join(", ")}`,
    "",
    "Return ONLY one valid JSON object:",
    "{",
    '  "tasteSummary": "One crisp sentence (max 22 words) summarizing the visual aesthetic, hooks, and ad styles tailored to this user.",',
    '  "preferredCategories": ["up to 3 allowed category IDs"],',
    '  "preferredStyles": ["up to 4 allowed style IDs"],',
    '  "keywords": ["up to 6 concise high-signal product/angle keywords"],',
    '  "adTags": [{"adId": "uuid", "formats": ["1-2 allowed raw visual format labels"]}]',
    "}",
  ].join("\n");

  const db = fromPostgresJs(sql);
  const res = await generate(keys, db, {
    operation: "ai-personalize",
    prompt,
    images: validImages.map((v) => v.img),
    json: true,
    temperature: 0.25,
    maxTokens: 900,
    timeoutMs: 12_000,
    maxAttempts: 3,
  });

  const parsed = extractJson(res.text) as {
    tasteSummary?: unknown;
    preferredCategories?: unknown;
    preferredStyles?: unknown;
    keywords?: unknown;
    adTags?: unknown;
  };

  const styleIdSet = new Set(AD_STYLES.map((s) => s.id));
  const catIdSet = new Set(validCategoryIds);
  const rawFormatSet = new Set(AD_STYLES.flatMap((s) => s.rawFormats));

  const preferredCategories = Array.isArray(parsed.preferredCategories)
    ? parsed.preferredCategories.filter((x): x is string => typeof x === "string" && catIdSet.has(x)).slice(0, 4)
    : ctx.followedCategories.slice(0, 3);
  const preferredStyles = Array.isArray(parsed.preferredStyles)
    ? parsed.preferredStyles.filter((x): x is string => typeof x === "string" && styleIdSet.has(x)).slice(0, 5)
    : [];
  const keywords = Array.isArray(parsed.keywords)
    ? parsed.keywords.filter((x): x is string => typeof x === "string" && x.trim().length > 1).map((x) => x.trim()).slice(0, 6)
    : [];
  const tasteSummary = typeof parsed.tasteSummary === "string" && parsed.tasteSummary.trim()
    ? parsed.tasteSummary.trim().slice(0, 220)
    : null;

  // Persist AI Vision visual_formats back onto unlabeled ads so Ad Style cards & filters get richer immediately!
  let taggedAds = 0;
  if (Array.isArray(parsed.adTags)) {
    const uuidRe = /^[0-9a-f-]{36}$/i;
    for (const item of parsed.adTags) {
      if (!item || typeof item !== "object") continue;
      const adId = (item as { adId?: unknown }).adId;
      const formats = (item as { formats?: unknown }).formats;
      if (typeof adId !== "string" || !uuidRe.test(adId) || !Array.isArray(formats)) continue;
      const clean = formats.filter((f): f is string => typeof f === "string" && rawFormatSet.has(f)).slice(0, 3);
      if (!clean.length) continue;
      await sql`
        update public.ads
        set raw = jsonb_set(coalesce(raw, '{}'::jsonb), '{visual_formats}', ${JSON.stringify(clean)}::jsonb, true)
        where id = ${adId}::uuid
      `;
      taggedAds++;
    }
  }

  const current = await readPersonalizationProfile();
  const profile = await savePersonalizationProfile({
    enabled: true,
    preferredCategories: preferredCategories.length ? preferredCategories : current.preferredCategories,
    preferredStyles: preferredStyles.length ? preferredStyles : current.preferredStyles,
    keywords,
    tasteSummary,
    visionScannedCount: current.visionScannedCount + validImages.length + taggedAds,
  });

  return { profile, taggedAds, usedVision: !!res.usedVision, model: res.model };
}

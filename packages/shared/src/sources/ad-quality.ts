import type { NormalizedAd } from "../types.ts";
import { arr, cleanUrl, isObj, isTemplateText, pick, str } from "./normalize/util.ts";

export type AdQualityReason =
  | "video"
  | "rich_static"
  | "offer_or_hook_static"
  | "discard_no_media"
  | "discard_dpa_catalog"
  | "discard_template_catalog"
  | "discard_empty_copy"
  | "discard_bare_product_card";

export interface AdQualityVerdict {
  useful: boolean;
  reason: AdQualityReason;
}

/** High-signal marketing/offer/benefit/social-proof patterns that make even a concise static ad genuinely useful. */
const VALUE_SIGNAL_RE =
  /\b(\d+\s*%\s*off|save\s+\$?\d+|save\s+big|free\s+(shipping|gift|trial|sample|returns|delivery)|flash\s+sale|black\s+friday|cyber\s+monday|bfcm|sale\s+ends|ending\s+soon|limited\s+time|use\s+code|promo\s+code|bogo|buy\s+\d|pick\s+\d|bundle|starter\s+kit|guarantee|money[\s-]back|clinically|dermatologist|podiatrist|doctor|proven|results|before\s+(&|and)\s+after|vs\.?\s+|reviews?|rated\s+\d|\d+[\.,]?\d*\s*stars?|thousand|million|why\s+you|how\s+to|secret\s+to|stop\s+\w+ing|tired\s+of|pain\s+relief|relief\s+from|built\s+for|designed\s+for|engineered|discount|deal|off\s+sitewide|sitewide|new\s+drop|restocked|back\s+in\s+stock|sold\s+out|bestseller|best[\s-]seller|compare|switch\s+to|upgrade\s+your)\b|⭐|★|🔥|✅|💰|%\s*off/i;

/** Generic store/nav/price-only headlines that carry zero real creative strategy or value. */
const BARE_TITLE_RE =
  /^(shop\s+now|learn\s+more|buy\s+now|order\s+now|get\s+offer|visit\s+store|new\s+arrivals?|shop\s+all|view\s+all|official\s+site|home|store|collection|men'?s?|women'?s?|unisex|kids?|\$?\d+(?:[.,]\d{2})?|[a-z0-9-]+\.(?:com|co|io|net|org|shop|store|uk|de|fr))$/i;

const PRODUCT_TEMPLATE_RE = /\{\{\s*product\.[a-z0-9_]+\s*\}\}/i;

function cleanMeaningfulText(raw: string | null | undefined, brandName?: string | null): string {
  if (!raw) return "";
  let text = raw
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(PRODUCT_TEMPLATE_RE, " ")
    .replace(/#[a-z0-9_]+/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text || isTemplateText(text)) return "";

  if (brandName && brandName.trim().length >= 2) {
    const escaped = brandName.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Strip pure brand-name echoes (e.g. "Nike" or "Shoes | Orthofeet") when measuring real copy substance
    const stripped = text
      .replace(new RegExp(`(^|[|\\-–—·•:]\\s*)${escaped}(\\s*[|\\-–—·•:]|$)`, "gi"), " ")
      .replace(/\s+/g, " ")
      .trim();
    if (stripped.length < text.length) text = stripped;
  }
  return text.replace(/^[|\-–—·•:\s]+|[|\-–—·•:\s]+$/g, "").trim();
}

function hasRawTemplateCatalog(raw: Record<string, unknown> | undefined): boolean {
  if (!raw) return false;
  const snap = isObj(raw.snapshot) ? (raw.snapshot as Record<string, unknown>) : raw;
  const fields: unknown[] = [
    pick(snap, "body"),
    pick(snap, "title"),
    pick(snap, "link_description", "linkDescription"),
    pick(snap, "caption"),
  ];
  for (const f of fields) {
    const s = str(f);
    if (s && PRODUCT_TEMPLATE_RE.test(s)) return true;
  }
  const cards = arr(pick(snap, "cards"));
  for (const c of cards.slice(0, 3)) {
    for (const k of ["body", "title", "link_description", "linkDescription"]) {
      const s = str(pick(c, k));
      if (s && PRODUCT_TEMPLATE_RE.test(s)) return true;
    }
  }
  return false;
}

function hasRawVideo(raw: Record<string, unknown> | undefined): boolean {
  if (!raw) return false;
  const snap = isObj(raw.snapshot) ? (raw.snapshot as Record<string, unknown>) : raw;
  const videos = arr(pick(snap, "videos"));
  for (const v of videos) {
    if (cleanUrl(pick(v, "video_hd_url", "videoHdUrl", "video_sd_url", "videoSdUrl", "video_hd", "video_sd"))) {
      return true;
    }
  }
  const cards = arr(pick(snap, "cards"));
  for (const c of cards) {
    if (cleanUrl(pick(c, "video_hd_url", "videoHdUrl", "video_sd_url", "videoSdUrl", "video_hd", "video_sd"))) {
      return true;
    }
  }
  return false;
}

function isCatalogProductGrid(raw: Record<string, unknown> | undefined, bodyLen: number): boolean {
  if (!raw || bodyLen >= 35) return false;
  const snap = isObj(raw.snapshot) ? (raw.snapshot as Record<string, unknown>) : raw;
  const cards = arr(pick(snap, "cards"));
  if (cards.length < 2) return false;
  // Shopify / Meta catalog feeds create multi-card carousels where cards have no real copy—only product titles & prices
  let emptyBodyCards = 0;
  for (const c of cards.slice(0, 8)) {
    const cb = str(pick(c, "body"))?.trim() ?? "";
    const cd = str(pick(c, "link_description", "linkDescription"))?.trim() ?? "";
    const priceOnlyDesc = !cd || /^[\s$€£¥₹0-9.,\-–—]+$/.test(cd);
    if (cb.length < 20 && priceOnlyDesc) emptyBodyCards++;
  }
  return emptyBodyCards >= Math.ceil(Math.min(cards.length, 8) * 0.6);
}

/**
 * Evaluates a normalized ad to ensure only genuinely useful creatives (videos, and static/carousel ads
 * carrying real marketing copy, hooks, offers, or educational info) are stored and displayed.
 * Bare product-image-only ads, Dynamic Product Ads (DPA), and template catalog feeds are discarded.
 */
export function evaluateAdQuality(ad: Pick<NormalizedAd, "format" | "bodyText" | "headline" | "description" | "media" | "raw" | "brand">): AdQualityVerdict {
  const raw = isObj(ad.raw) ? ad.raw : undefined;
  const snap = raw && isObj(raw.snapshot) ? (raw.snapshot as Record<string, unknown>) : raw;
  const displayFormat = str(pick(snap, "display_format", "displayFormat"))?.toUpperCase() ?? "";

  const hasVideo = ad.format === "video" || ad.media.some((m) => m.type === "video") || hasRawVideo(raw);
  if (hasVideo) {
    return { useful: true, reason: "video" };
  }

  const hasImage = ad.media.some((m) => m.type === "image");
  if (!hasImage) {
    return { useful: false, reason: "discard_no_media" };
  }

  // 1. Always discard non-video Meta Dynamic Product Ads (DPA) — automated product catalog image feeds
  if (displayFormat === "DPA") {
    return { useful: false, reason: "discard_dpa_catalog" };
  }

  // 2. Always discard non-video Dynamic Catalog Template ads ({{product.name}}, {{product.price}}, etc.)
  if (hasRawTemplateCatalog(raw)) {
    return { useful: false, reason: "discard_template_catalog" };
  }

  const brandName = ad.brand?.name ?? str(pick(raw, "page_name", "pageName") ?? pick(snap, "page_name", "pageName"));
  const body = cleanMeaningfulText(ad.bodyText, brandName);
  const headline = cleanMeaningfulText(ad.headline, brandName);
  const desc = cleanMeaningfulText(ad.description, brandName);

  // 3. Discard multi-card Advantage+ / Shopify catalog product-grid feeds without real ad copy
  if (isCatalogProductGrid(raw, body.length)) {
    return { useful: false, reason: "discard_dpa_catalog" };
  }

  // 4. Discard bare product images with zero/near-zero copy
  if (!body && (!headline || BARE_TITLE_RE.test(headline)) && desc.length < 20) {
    return { useful: false, reason: "discard_empty_copy" };
  }

  const combined = [headline, body, desc].filter(Boolean).join(" ");
  const hasValueSignal = VALUE_SIGNAL_RE.test(combined);

  // 5. Keep static ads with clear offer, promo, social proof, comparison, or hook signals
  if (hasValueSignal && combined.length >= 12) {
    return { useful: true, reason: "offer_or_hook_static" };
  }

  // 6. Keep static ads with genuine multi-word body copy (storytelling, benefits, product education)
  const wordCount = body ? body.split(/\s+/).filter((w) => w.length >= 2).length : 0;
  if (body.length >= 35 && wordCount >= 6) {
    return { useful: true, reason: "rich_static" };
  }

  // 7. Keep static ads whose headline + description together deliver real messaging (not just SKU/price)
  const combinedWords = combined.split(/\s+/).filter((w) => w.length >= 2).length;
  if (combined.length >= 50 && combinedWords >= 8) {
    return { useful: true, reason: "rich_static" };
  }

  return { useful: false, reason: "discard_bare_product_card" };
}

export function isUsefulAd(ad: Pick<NormalizedAd, "format" | "bodyText" | "headline" | "description" | "media" | "raw" | "brand">): boolean {
  return evaluateAdQuality(ad).useful;
}

/**
 * Fast raw-item pre-filter used right inside Context.dev HTML extraction BEFORE counting towards
 * seen targets, discovering brand keywords, or paying credits to subdivide catalog-only slices.
 */
export function isUsefulRawMetaItem(raw: Record<string, unknown>): boolean {
  const snap = isObj(raw.snapshot) ? (raw.snapshot as Record<string, unknown>) : raw;
  if (hasRawVideo(raw)) return true;

  const displayFormat = str(pick(snap, "display_format", "displayFormat"))?.toUpperCase() ?? "";
  if (displayFormat === "DPA" || displayFormat === "VIDEO") {
    return displayFormat === "VIDEO";
  }
  if (hasRawTemplateCatalog(raw)) return false;

  const cards = arr(pick(snap, "cards"));
  const firstCard = cards[0];
  const rawBody = str(pick(snap, "body")) ?? str(pick(firstCard, "body"));
  const rawHeadline = str(pick(snap, "title")) ?? str(pick(firstCard, "title"));
  const rawDesc = str(pick(snap, "link_description", "linkDescription")) ?? str(pick(firstCard, "link_description", "linkDescription"));
  const brandName = str(pick(raw, "page_name", "pageName") ?? pick(snap, "page_name", "pageName"));

  const body = cleanMeaningfulText(rawBody, brandName);
  const headline = cleanMeaningfulText(rawHeadline, brandName);
  const desc = cleanMeaningfulText(rawDesc, brandName);

  if (isCatalogProductGrid(raw, body.length)) return false;
  if (!body && (!headline || BARE_TITLE_RE.test(headline)) && desc.length < 20) return false;

  const combined = [headline, body, desc].filter(Boolean).join(" ");
  if (VALUE_SIGNAL_RE.test(combined) && combined.length >= 12) return true;
  if (body.length >= 35 && body.split(/\s+/).filter((w) => w.length >= 2).length >= 6) return true;
  if (combined.length >= 50 && combined.split(/\s+/).filter((w) => w.length >= 2).length >= 8) return true;
  return false;
}

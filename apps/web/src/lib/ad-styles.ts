/**
 * Canonical visual ad-style taxonomy (aligned with Adspo visual_formats + AI Vision classification).
 * Prioritizes verified visual_formats / AI format_tags first so ads are never misclassified by noisy copy words.
 */
export interface AdStyleDef {
  id: string;
  label: string;
  short: string;
  description: string;
  /** Exact Adspo API `visual_format` query parameter value for backfilling & daily refresh. */
  adspoFormat: string;
  /** Exact strings matched against `ads.raw->'visual_formats'` and `ad_analysis.format_tags`. */
  rawFormats: string[];
  /** High-precision case-insensitive regex used ONLY when visual_formats is absent (or for explicit Offer/Discount). */
  copyPattern: string;
}

export const AD_STYLES: readonly AdStyleDef[] = [
  {
    id: "lifestyle",
    label: "Lifestyle",
    short: "Lifestyle",
    description: "Real-world scenes, try-ons, and aspirational brand storytelling.",
    adspoFormat: "Lifestyle",
    rawFormats: ["Lifestyle", "Model / Try-on", "Cinematic B-Roll", "High Production"],
    copyPattern: "\\b(lifestyle|morning routine|everyday wear|wear everywhere|effortless style|on the go|weekend uniform)\\b",
  },
  {
    id: "offer",
    label: "Offer / Discount",
    short: "Offer / Discount",
    description: "Promotions, sales, bundles, free gifts, and urgency offers.",
    adspoFormat: "Offer / Discount",
    rawFormats: ["Offer / Discount", "Low Stock / Back in Stock", "Retail Announcement"],
    copyPattern: "(\\b\\d{1,2}%\\s*off\\b|save\\s+\\$\\d+|promo code|use code\\s+[a-z0-9]+|free gift|bogo|buy \\d+ get|black friday|cyber monday|flash sale|clearance sale|bundle & save|bundle and save)",
  },
  {
    id: "demo",
    label: "Product Demo",
    short: "Product Demo",
    description: "Close-up demonstrations highlighting features, fit, and mechanics.",
    adspoFormat: "Demo",
    rawFormats: ["Demo", "Product Features & Benefits", "Product Demo"],
    copyPattern: "\\b(watch how|how it works|see the difference|close-up|demonstration|step-by-step)\\b",
  },
  {
    id: "ugc",
    label: "UGC / Talking Head",
    short: "Talking Head",
    description: "Direct-to-camera creators, founder stories, and podcast clips.",
    adspoFormat: "Talking Head",
    rawFormats: ["Talking Head", "Founder Story", "Podcast", "UGC", "Spokesperson"],
    copyPattern: "\\b(as a founder|why i started|let me tell you|i tried this|my honest review|podcast)\\b",
  },
  {
    id: "product-shot",
    label: "Product Shot",
    short: "Product Shot",
    description: "Clean studio packshots, flatlays, and hero product showcases.",
    adspoFormat: "Product Shot",
    rawFormats: ["Product Shot", "Flatlay", "Studio", "Packshot"],
    copyPattern: "\\b(just dropped|new colorway|new shade|limited edition drop|introducing the new)\\b",
  },
  {
    id: "social-proof",
    label: "Social Proof",
    short: "Social Proof",
    description: "5-star reviews, press quotes, and customer testimonials.",
    adspoFormat: "Review / Social Proof",
    rawFormats: ["Review / Social Proof", "Customer Testimonial", "Testimonial", "Press"],
    copyPattern: "(★|5-star|five[- ]star|\\d+[,.]?\\d*\\+?\\s*(?:5-star\\s+)?reviews|rated #1|verified buyer|real customers love)",
  },
  {
    id: "native",
    label: "Native",
    short: "Native",
    description: "Organic-feeling phone-shot clips, POVs, and notes/screenshots.",
    adspoFormat: "Native",
    rawFormats: ["Native", "Organic", "POV", "Screenshot / Mockup"],
    copyPattern: "(\\bpov:|storytime|nobody talks about|unpopular opinion|tiktok made me buy|text message|notes app)",
  },
  {
    id: "us-vs-them",
    label: "Us vs Them",
    short: "Us vs Them",
    description: "Direct side-by-side comparisons against legacy alternatives.",
    adspoFormat: "Us vs Them",
    rawFormats: ["Us vs Them", "Comparison", "Listicle / Tier List"],
    copyPattern: "\\b(us vs\\.?|vs\\.?\\s+other|versus\\s+other|unlike other brands|stop buying|ditch your old|reasons to switch|better than regular)\\b",
  },
  {
    id: "reaction",
    label: "Reaction / Unboxing",
    short: "Reaction",
    description: "First-impression reactions, taste tests, and unboxings.",
    adspoFormat: "Reaction / Taste Test",
    rawFormats: ["Reaction / Taste Test", "Unboxing"],
    copyPattern: "\\b(first time trying|taste test|unboxing|my honest reaction|blown away)\\b",
  },
  {
    id: "expert",
    label: "Expert / Authority",
    short: "Expert / Authority",
    description: "Doctors, coaches, scientists, and clinical proof.",
    adspoFormat: "Expert / Authority",
    rawFormats: ["Expert / Authority", "Explainer", "Interview"],
    copyPattern: "\\b(dermatologist|clinically proven|clinical study|podiatrist|nutritionist|lab[- ]tested|doctor recommended)\\b",
  },
  {
    id: "before-after",
    label: "Before & After",
    short: "Before & After",
    description: "Transformation proof showing visible before-and-after outcomes.",
    adspoFormat: "Before & After",
    rawFormats: ["Before & After"],
    copyPattern: "\\b(before (?:&|and) after|visible transformation|results in \\d+ (?:days|weeks))\\b",
  },
  {
    id: "animation",
    label: "Animation",
    short: "Animation",
    description: "Motion graphics, illustrated explainers, and kinetic video ads.",
    adspoFormat: "Animation",
    rawFormats: ["Animation", "Illustration", "GIF / Static To Video"],
    copyPattern: "\\b(animated explainer|motion graphic|illustrated guide)\\b",
  },
] as const;

export const AD_STYLE_BY_ID = new Map(AD_STYLES.map((s) => [s.id, s]));

export function styleById(id: string | undefined | null): AdStyleDef | undefined {
  return id ? AD_STYLE_BY_ID.get(id) : undefined;
}

const OFFER_STYLE = AD_STYLES.find((s) => s.id === "offer")!;

/**
 * Accurate visual-first ad style classifier:
 * 1. If the ad has verified visual_formats or AI format_tags, trust those exact visual tags
 *    (plus unambiguous discount copy for Offer / Discount) — never pollute with loose keywords.
 * 2. Only fall back to strict copy regexes when visual_formats/format_tags are absent.
 */
export function classifyAdStyles(input: {
  visualFormats?: string[] | null;
  formatTags?: string[] | null;
  headline?: string | null;
  bodyText?: string | null;
}): string[] {
  const found = new Set<string>();
  const rawTags = [...(input.visualFormats ?? []), ...(input.formatTags ?? [])]
    .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    .map((x) => x.trim().toLowerCase());
  const rawSet = new Set(rawTags);

  for (const style of AD_STYLES) {
    if (style.rawFormats.some((rf) => rawSet.has(rf.toLowerCase()))) {
      found.add(style.id);
    }
  }

  const text = `${input.headline ?? ""} ${input.bodyText ?? ""}`.trim();
  if (!text) return [...found];

  // If visual tags already classified the creative accurately, only layer on explicit Offer / Discount from copy.
  if (found.size > 0) {
    if (!found.has("offer")) {
      try {
        if (new RegExp(OFFER_STYLE.copyPattern, "i").test(text)) found.add("offer");
      } catch { /* ignore */ }
    }
    return [...found];
  }

  // No visual tags present: fall back to strict high-precision copy classification (max 2 styles per ad).
  for (const style of AD_STYLES) {
    if (found.size >= 2) break;
    try {
      if (new RegExp(style.copyPattern, "i").test(text)) {
        found.add(style.id);
      }
    } catch { /* ignore */ }
  }
  return [...found];
}

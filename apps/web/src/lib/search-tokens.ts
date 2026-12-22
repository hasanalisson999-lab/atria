import { CATEGORIES } from "@signal/shared/catalog";
import { AD_STYLES } from "@/lib/ad-styles";

export type SearchTokenKind = "event" | "niche" | "brand" | "style" | "keyword";

export type TokenColorKey =
  | "amber"
  | "violet"
  | "emerald"
  | "blue"
  | "rose"
  | "sky"
  | "teal"
  | "orange"
  | "fuchsia"
  | "indigo"
  | "pink"
  | "lime"
  | "cyan";

export interface SearchToken {
  kind: SearchTokenKind;
  /** Category id for niche, brand UUID for brand, style id for style, normalized text for event/keyword. */
  id: string;
  label: string;
  color: TokenColorKey;
  avatar?: string | null;
  meta?: string | null;
}

export interface TokenColorStyle {
  name: string;
  pill: string;
  pillHover: string;
  dot: string;
  badge: string;
  lens: string;
  barBorder: string;
  barRing: string;
  barBg: string;
  heroSurface: string;
  cta: string;
}

export const TOKEN_COLORS: Record<TokenColorKey, TokenColorStyle> = {
  amber: {
    name: "Amber",
    pill: "bg-amber-500/14 text-amber-900 ring-1 ring-amber-500/35 dark:bg-amber-400/18 dark:text-amber-100 dark:ring-amber-400/35",
    pillHover: "hover:bg-amber-500/25",
    dot: "bg-amber-500",
    badge: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
    lens: "bg-amber-500/15 text-amber-700 dark:bg-amber-400/20 dark:text-amber-300",
    barBorder: "border-amber-500/55 dark:border-amber-400/50",
    barRing: "ring-4 ring-amber-500/14 dark:ring-amber-400/16",
    barBg: "bg-amber-50/55 dark:bg-amber-500/[0.08]",
    heroSurface: "bg-gradient-to-r from-amber-500/12 via-amber-500/6 to-transparent ring-1 ring-amber-500/25 dark:from-amber-400/16 dark:via-amber-400/8 dark:ring-amber-400/25",
    cta: "bg-amber-600 text-white hover:bg-amber-500 dark:bg-amber-500 dark:text-zinc-950",
  },
  violet: {
    name: "Violet",
    pill: "bg-violet-500/14 text-violet-900 ring-1 ring-violet-500/35 dark:bg-violet-400/18 dark:text-violet-100 dark:ring-violet-400/35",
    pillHover: "hover:bg-violet-500/25",
    dot: "bg-violet-500",
    badge: "bg-violet-500/15 text-violet-800 dark:text-violet-200",
    lens: "bg-violet-500/15 text-violet-700 dark:bg-violet-400/20 dark:text-violet-300",
    barBorder: "border-violet-500/55 dark:border-violet-400/50",
    barRing: "ring-4 ring-violet-500/14 dark:ring-violet-400/16",
    barBg: "bg-violet-50/55 dark:bg-violet-500/[0.08]",
    heroSurface: "bg-gradient-to-r from-violet-500/12 via-violet-500/6 to-transparent ring-1 ring-violet-500/25 dark:from-violet-400/16 dark:via-violet-400/8 dark:ring-violet-400/25",
    cta: "bg-violet-600 text-white hover:bg-violet-500 dark:bg-violet-500 dark:text-white",
  },
  emerald: {
    name: "Emerald",
    pill: "bg-emerald-500/14 text-emerald-900 ring-1 ring-emerald-500/35 dark:bg-emerald-400/18 dark:text-emerald-100 dark:ring-emerald-400/35",
    pillHover: "hover:bg-emerald-500/25",
    dot: "bg-emerald-500",
    badge: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
    lens: "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300",
    barBorder: "border-emerald-500/55 dark:border-emerald-400/50",
    barRing: "ring-4 ring-emerald-500/14 dark:ring-emerald-400/16",
    barBg: "bg-emerald-50/55 dark:bg-emerald-500/[0.08]",
    heroSurface: "bg-gradient-to-r from-emerald-500/12 via-emerald-500/6 to-transparent ring-1 ring-emerald-500/25 dark:from-emerald-400/16 dark:via-emerald-400/8 dark:ring-emerald-400/25",
    cta: "bg-emerald-600 text-white hover:bg-emerald-500 dark:bg-emerald-500 dark:text-zinc-950",
  },
  blue: {
    name: "Blue",
    pill: "bg-blue-500/14 text-blue-900 ring-1 ring-blue-500/35 dark:bg-blue-400/18 dark:text-blue-100 dark:ring-blue-400/35",
    pillHover: "hover:bg-blue-500/25",
    dot: "bg-blue-500",
    badge: "bg-blue-500/15 text-blue-800 dark:text-blue-200",
    lens: "bg-blue-500/15 text-blue-700 dark:bg-blue-400/20 dark:text-blue-300",
    barBorder: "border-blue-500/55 dark:border-blue-400/50",
    barRing: "ring-4 ring-blue-500/14 dark:ring-blue-400/16",
    barBg: "bg-blue-50/55 dark:bg-blue-500/[0.08]",
    heroSurface: "bg-gradient-to-r from-blue-500/12 via-blue-500/6 to-transparent ring-1 ring-blue-500/25 dark:from-blue-400/16 dark:via-blue-400/8 dark:ring-blue-400/25",
    cta: "bg-blue-600 text-white hover:bg-blue-500 dark:bg-blue-500 dark:text-white",
  },
  rose: {
    name: "Rose",
    pill: "bg-rose-500/14 text-rose-900 ring-1 ring-rose-500/35 dark:bg-rose-400/18 dark:text-rose-100 dark:ring-rose-400/35",
    pillHover: "hover:bg-rose-500/25",
    dot: "bg-rose-500",
    badge: "bg-rose-500/15 text-rose-800 dark:text-rose-200",
    lens: "bg-rose-500/15 text-rose-700 dark:bg-rose-400/20 dark:text-rose-300",
    barBorder: "border-rose-500/55 dark:border-rose-400/50",
    barRing: "ring-4 ring-rose-500/14 dark:ring-rose-400/16",
    barBg: "bg-rose-50/55 dark:bg-rose-500/[0.08]",
    heroSurface: "bg-gradient-to-r from-rose-500/12 via-rose-500/6 to-transparent ring-1 ring-rose-500/25 dark:from-rose-400/16 dark:via-rose-400/8 dark:ring-rose-400/25",
    cta: "bg-rose-600 text-white hover:bg-rose-500 dark:bg-rose-500 dark:text-white",
  },
  sky: {
    name: "Sky",
    pill: "bg-sky-500/14 text-sky-900 ring-1 ring-sky-500/35 dark:bg-sky-400/18 dark:text-sky-100 dark:ring-sky-400/35",
    pillHover: "hover:bg-sky-500/25",
    dot: "bg-sky-500",
    badge: "bg-sky-500/15 text-sky-800 dark:text-sky-200",
    lens: "bg-sky-500/15 text-sky-700 dark:bg-sky-400/20 dark:text-sky-300",
    barBorder: "border-sky-500/55 dark:border-sky-400/50",
    barRing: "ring-4 ring-sky-500/14 dark:ring-sky-400/16",
    barBg: "bg-sky-50/55 dark:bg-sky-500/[0.08]",
    heroSurface: "bg-gradient-to-r from-sky-500/12 via-sky-500/6 to-transparent ring-1 ring-sky-500/25 dark:from-sky-400/16 dark:via-sky-400/8 dark:ring-sky-400/25",
    cta: "bg-sky-600 text-white hover:bg-sky-500 dark:bg-sky-500 dark:text-zinc-950",
  },
  teal: {
    name: "Teal",
    pill: "bg-teal-500/14 text-teal-900 ring-1 ring-teal-500/35 dark:bg-teal-400/18 dark:text-teal-100 dark:ring-teal-400/35",
    pillHover: "hover:bg-teal-500/25",
    dot: "bg-teal-500",
    badge: "bg-teal-500/15 text-teal-800 dark:text-teal-200",
    lens: "bg-teal-500/15 text-teal-700 dark:bg-teal-400/20 dark:text-teal-300",
    barBorder: "border-teal-500/55 dark:border-teal-400/50",
    barRing: "ring-4 ring-teal-500/14 dark:ring-teal-400/16",
    barBg: "bg-teal-50/55 dark:bg-teal-500/[0.08]",
    heroSurface: "bg-gradient-to-r from-teal-500/12 via-teal-500/6 to-transparent ring-1 ring-teal-500/25 dark:from-teal-400/16 dark:via-teal-400/8 dark:ring-teal-400/25",
    cta: "bg-teal-600 text-white hover:bg-teal-500 dark:bg-teal-500 dark:text-zinc-950",
  },
  orange: {
    name: "Orange",
    pill: "bg-orange-500/14 text-orange-900 ring-1 ring-orange-500/35 dark:bg-orange-400/18 dark:text-orange-100 dark:ring-orange-400/35",
    pillHover: "hover:bg-orange-500/25",
    dot: "bg-orange-500",
    badge: "bg-orange-500/15 text-orange-800 dark:text-orange-200",
    lens: "bg-orange-500/15 text-orange-700 dark:bg-orange-400/20 dark:text-orange-300",
    barBorder: "border-orange-500/55 dark:border-orange-400/50",
    barRing: "ring-4 ring-orange-500/14 dark:ring-orange-400/16",
    barBg: "bg-orange-50/55 dark:bg-orange-500/[0.08]",
    heroSurface: "bg-gradient-to-r from-orange-500/12 via-orange-500/6 to-transparent ring-1 ring-orange-500/25 dark:from-orange-400/16 dark:via-orange-400/8 dark:ring-orange-400/25",
    cta: "bg-orange-600 text-white hover:bg-orange-500 dark:bg-orange-500 dark:text-zinc-950",
  },
  fuchsia: {
    name: "Fuchsia",
    pill: "bg-fuchsia-500/14 text-fuchsia-900 ring-1 ring-fuchsia-500/35 dark:bg-fuchsia-400/18 dark:text-fuchsia-100 dark:ring-fuchsia-400/35",
    pillHover: "hover:bg-fuchsia-500/25",
    dot: "bg-fuchsia-500",
    badge: "bg-fuchsia-500/15 text-fuchsia-800 dark:text-fuchsia-200",
    lens: "bg-fuchsia-500/15 text-fuchsia-700 dark:bg-fuchsia-400/20 dark:text-fuchsia-300",
    barBorder: "border-fuchsia-500/55 dark:border-fuchsia-400/50",
    barRing: "ring-4 ring-fuchsia-500/14 dark:ring-fuchsia-400/16",
    barBg: "bg-fuchsia-50/55 dark:bg-fuchsia-500/[0.08]",
    heroSurface: "bg-gradient-to-r from-fuchsia-500/12 via-fuchsia-500/6 to-transparent ring-1 ring-fuchsia-500/25 dark:from-fuchsia-400/16 dark:via-fuchsia-400/8 dark:ring-fuchsia-400/25",
    cta: "bg-fuchsia-600 text-white hover:bg-fuchsia-500 dark:bg-fuchsia-500 dark:text-white",
  },
  indigo: {
    name: "Indigo",
    pill: "bg-indigo-500/14 text-indigo-900 ring-1 ring-indigo-500/35 dark:bg-indigo-400/18 dark:text-indigo-100 dark:ring-indigo-400/35",
    pillHover: "hover:bg-indigo-500/25",
    dot: "bg-indigo-500",
    badge: "bg-indigo-500/15 text-indigo-800 dark:text-indigo-200",
    lens: "bg-indigo-500/15 text-indigo-700 dark:bg-indigo-400/20 dark:text-indigo-300",
    barBorder: "border-indigo-500/55 dark:border-indigo-400/50",
    barRing: "ring-4 ring-indigo-500/14 dark:ring-indigo-400/16",
    barBg: "bg-indigo-50/55 dark:bg-indigo-500/[0.08]",
    heroSurface: "bg-gradient-to-r from-indigo-500/12 via-indigo-500/6 to-transparent ring-1 ring-indigo-500/25 dark:from-indigo-400/16 dark:via-indigo-400/8 dark:ring-indigo-400/25",
    cta: "bg-indigo-600 text-white hover:bg-indigo-500 dark:bg-indigo-500 dark:text-white",
  },
  pink: {
    name: "Pink",
    pill: "bg-pink-500/14 text-pink-900 ring-1 ring-pink-500/35 dark:bg-pink-400/18 dark:text-pink-100 dark:ring-pink-400/35",
    pillHover: "hover:bg-pink-500/25",
    dot: "bg-pink-500",
    badge: "bg-pink-500/15 text-pink-800 dark:text-pink-200",
    lens: "bg-pink-500/15 text-pink-700 dark:bg-pink-400/20 dark:text-pink-300",
    barBorder: "border-pink-500/55 dark:border-pink-400/50",
    barRing: "ring-4 ring-pink-500/14 dark:ring-pink-400/16",
    barBg: "bg-pink-50/55 dark:bg-pink-500/[0.08]",
    heroSurface: "bg-gradient-to-r from-pink-500/12 via-pink-500/6 to-transparent ring-1 ring-pink-500/25 dark:from-pink-400/16 dark:via-pink-400/8 dark:ring-pink-400/25",
    cta: "bg-pink-600 text-white hover:bg-pink-500 dark:bg-pink-500 dark:text-white",
  },
  lime: {
    name: "Lime",
    pill: "bg-lime-500/15 text-lime-900 ring-1 ring-lime-600/35 dark:bg-lime-400/18 dark:text-lime-100 dark:ring-lime-400/35",
    pillHover: "hover:bg-lime-500/25",
    dot: "bg-lime-500",
    badge: "bg-lime-500/15 text-lime-800 dark:text-lime-200",
    lens: "bg-lime-500/15 text-lime-700 dark:bg-lime-400/20 dark:text-lime-300",
    barBorder: "border-lime-600/50 dark:border-lime-400/50",
    barRing: "ring-4 ring-lime-500/14 dark:ring-lime-400/16",
    barBg: "bg-lime-50/55 dark:bg-lime-500/[0.08]",
    heroSurface: "bg-gradient-to-r from-lime-500/12 via-lime-500/6 to-transparent ring-1 ring-lime-600/25 dark:from-lime-400/16 dark:via-lime-400/8 dark:ring-lime-400/25",
    cta: "bg-lime-600 text-white hover:bg-lime-500 dark:bg-lime-400 dark:text-zinc-950",
  },
  cyan: {
    name: "Cyan",
    pill: "bg-cyan-500/14 text-cyan-900 ring-1 ring-cyan-500/35 dark:bg-cyan-400/18 dark:text-cyan-100 dark:ring-cyan-400/35",
    pillHover: "hover:bg-cyan-500/25",
    dot: "bg-cyan-500",
    badge: "bg-cyan-500/15 text-cyan-800 dark:text-cyan-200",
    lens: "bg-cyan-500/15 text-cyan-700 dark:bg-cyan-400/20 dark:text-cyan-300",
    barBorder: "border-cyan-500/55 dark:border-cyan-400/50",
    barRing: "ring-4 ring-cyan-500/14 dark:ring-cyan-400/16",
    barBg: "bg-cyan-50/55 dark:bg-cyan-500/[0.08]",
    heroSurface: "bg-gradient-to-r from-cyan-500/12 via-cyan-500/6 to-transparent ring-1 ring-cyan-500/25 dark:from-cyan-400/16 dark:via-cyan-400/8 dark:ring-cyan-400/25",
    cta: "bg-cyan-600 text-white hover:bg-cyan-500 dark:bg-cyan-400 dark:text-zinc-950",
  },
};

/** Each niche/genre gets its own vibrant signature color + rich aliases so typing any related word suggests it. */
export const NICHE_COLOR: Record<string, TokenColorKey> = {
  footwear: "violet",
  apparel: "sky",
  supplements: "lime",
  skincare: "rose",
  makeup: "fuchsia",
  haircare: "indigo",
  fragrance: "pink",
  wellness: "teal",
  fitness: "orange",
  accessories: "cyan",
  home: "amber",
  food: "orange",
  pets: "emerald",
  tech: "blue",
};

const NICHE_ALIASES: Record<string, string[]> = {
  footwear: ["shoes", "sneakers", "running", "boots", "trail", "sandals", "trainers", "kicks", "barefoot"],
  apparel: ["clothing", "clothes", "activewear", "athleisure", "leggings", "jackets", "hoodies", "fashion", "wear", "gym wear"],
  supplements: ["vitamins", "protein", "creatine", "electrolytes", "nutrition", "greens", "collagen", "preworkout", "hydration"],
  skincare: ["beauty", "serum", "cleanser", "moisturizer", "spf", "sunscreen", "acne", "retinol", "glow", "face"],
  makeup: ["cosmetics", "lipstick", "mascara", "blush", "foundation", "concealer", "lip gloss", "beauty"],
  haircare: ["hair", "shampoo", "conditioner", "scalp", "curls", "styling", "hair oil"],
  fragrance: ["perfume", "cologne", "scent", "eau de parfum", "mist", "candle"],
  wellness: ["sleep", "recovery", "health", "mindfulness", "mental health", "meditation", "wearables", "longevity"],
  fitness: ["gym", "workout", "training", "equipment", "weights", "cardio", "sports", "strength"],
  accessories: ["jewelry", "bags", "luggage", "sunglasses", "eyewear", "watches", "wallets", "backpacks"],
  home: ["furniture", "bedding", "kitchen", "cookware", "rugs", "decor", "cleaning", "mattress", "living"],
  food: ["drinks", "beverage", "snacks", "coffee", "soda", "chocolate", "cereal", "matcha", "protein bar"],
  pets: ["dog", "cat", "puppy", "pet food", "treats", "collar", "vet"],
  tech: ["electronics", "gadgets", "headphones", "audio", "chargers", "earbuds", "smart", "camera"],
};

export interface NicheSuggestion {
  id: string;
  label: string;
  color: TokenColorKey;
  aliases: string[];
}

export const NICHE_ITEMS: NicheSuggestion[] = CATEGORIES.map((c) => ({
  id: c.id,
  label: c.label,
  color: NICHE_COLOR[c.id] ?? "violet",
  aliases: NICHE_ALIASES[c.id] ?? [],
}));

export interface EventPreset {
  id: string;
  label: string;
  color: TokenColorKey;
  aliases: string[];
  tag: string;
}

/** Seasonal campaigns, retail moments, and high-intent offer hooks — each color-coded. */
export const CAMPAIGN_EVENTS: EventPreset[] = [
  { id: "Black Friday", label: "Black Friday", color: "amber", aliases: ["bfcm", "black friday sale", "bf"], tag: "Seasonal" },
  { id: "Cyber Monday", label: "Cyber Monday", color: "orange", aliases: ["cm", "cyber week", "bfcm"], tag: "Seasonal" },
  { id: "Holiday Sale", label: "Holiday Sale", color: "rose", aliases: ["christmas", "xmas", "holiday", "festive", "gifting"], tag: "Seasonal" },
  { id: "Summer Sale", label: "Summer Sale", color: "amber", aliases: ["summer", "end of summer"], tag: "Seasonal" },
  { id: "Spring Sale", label: "Spring Sale", color: "lime", aliases: ["spring", "spring refresh"], tag: "Seasonal" },
  { id: "New Year", label: "New Year", color: "sky", aliases: ["new year sale", "january", "resolution"], tag: "Seasonal" },
  { id: "Valentine's Day", label: "Valentine's Day", color: "pink", aliases: ["valentine", "vday", "galentine"], tag: "Seasonal" },
  { id: "Mother's Day", label: "Mother's Day", color: "rose", aliases: ["mom", "mothers day"], tag: "Seasonal" },
  { id: "Father's Day", label: "Father's Day", color: "blue", aliases: ["dad", "fathers day"], tag: "Seasonal" },
  { id: "Back to School", label: "Back to School", color: "indigo", aliases: ["bts", "school", "campus"], tag: "Seasonal" },
  { id: "Flash Sale", label: "Flash Sale", color: "orange", aliases: ["24h sale", "limited time", "today only"], tag: "Offer" },
  { id: "Free Shipping", label: "Free Shipping", color: "teal", aliases: ["free delivery", "free returns"], tag: "Offer" },
  { id: "Bundle & Save", label: "Bundle & Save", color: "amber", aliases: ["bundle", "starter kit", "value pack"], tag: "Offer" },
  { id: "BOGO", label: "BOGO", color: "orange", aliases: ["buy one get one", "free gift"], tag: "Offer" },
  { id: "Gift Guide", label: "Gift Guide", color: "rose", aliases: ["gift", "gifts", "present"], tag: "Campaign" },
  { id: "Early Access", label: "Early Access", color: "violet", aliases: ["vip", "vip access", "waitlist"], tag: "Campaign" },
  { id: "New Drop", label: "New Drop", color: "cyan", aliases: ["new arrival", "just dropped", "limited edition", "launch"], tag: "Campaign" },
  { id: "Clearance", label: "Clearance", color: "amber", aliases: ["archive sale", "warehouse sale", "final sale"], tag: "Offer" },
];

export const SEARCH_RECIPES: { label: string; subtitle: string; accent: TokenColorKey; tokens: SearchToken[] }[] = [
  {
    label: "Black Friday + Footwear",
    subtitle: "Seasonal promo in Footwear",
    accent: "violet",
    tokens: [
      { kind: "event", id: "Black Friday", label: "Black Friday", color: "amber", meta: "Seasonal" },
      { kind: "niche", id: "footwear", label: "Footwear", color: "violet", meta: "Niche" },
    ],
  },
  {
    label: "Cyber Monday + Apparel",
    subtitle: "Cyber deals in Apparel",
    accent: "sky",
    tokens: [
      { kind: "event", id: "Cyber Monday", label: "Cyber Monday", color: "orange", meta: "Seasonal" },
      { kind: "niche", id: "apparel", label: "Apparel", color: "sky", meta: "Niche" },
    ],
  },
  {
    label: "Free Shipping + Skincare",
    subtitle: "Offer hook in Skincare",
    accent: "rose",
    tokens: [
      { kind: "event", id: "Free Shipping", label: "Free Shipping", color: "teal", meta: "Offer" },
      { kind: "niche", id: "skincare", label: "Skincare", color: "rose", meta: "Niche" },
    ],
  },
  {
    label: "Bundle & Save + Supplements",
    subtitle: "Value packs in Supplements",
    accent: "lime",
    tokens: [
      { kind: "event", id: "Bundle & Save", label: "Bundle & Save", color: "amber", meta: "Offer" },
      { kind: "niche", id: "supplements", label: "Supplements", color: "lime", meta: "Niche" },
    ],
  },
];

export function findEventPreset(text: string): EventPreset | null {
  const clean = text.trim().toLowerCase();
  if (!clean) return null;
  return (
    CAMPAIGN_EVENTS.find(
      (e) => e.label.toLowerCase() === clean || e.aliases.some((a) => a.toLowerCase() === clean),
    ) ?? null
  );
}

export function matchEvents(query: string, excludeIds: Set<string>): EventPreset[] {
  const q = query.trim().toLowerCase();
  if (!q) return CAMPAIGN_EVENTS.filter((e) => !excludeIds.has(e.id.toLowerCase())).slice(0, 6);
  const scored = CAMPAIGN_EVENTS.filter((e) => !excludeIds.has(e.id.toLowerCase()))
    .map((e) => {
      const l = e.label.toLowerCase();
      let score = 0;
      if (l === q) score = 100;
      else if (l.startsWith(q)) score = 85;
      else if (l.includes(q)) score = 65;
      else if (e.aliases.some((a) => a.toLowerCase() === q)) score = 90;
      else if (e.aliases.some((a) => a.toLowerCase().startsWith(q))) score = 70;
      else if (e.aliases.some((a) => a.toLowerCase().includes(q))) score = 50;
      return { e, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, 5).map((x) => x.e);
}

export function matchNiches(query: string, activeNicheId?: string | null): NicheSuggestion[] {
  const q = query.trim().toLowerCase();
  if (!q) return NICHE_ITEMS.filter((n) => n.id !== activeNicheId).slice(0, 8);
  const scored = NICHE_ITEMS.filter((n) => n.id !== activeNicheId)
    .map((n) => {
      const l = n.label.toLowerCase();
      const id = n.id.toLowerCase();
      let score = 0;
      if (l === q || id === q) score = 100;
      else if (l.startsWith(q) || id.startsWith(q)) score = 85;
      else if (l.includes(q) || id.includes(q)) score = 65;
      else if (n.aliases.some((a) => a === q)) score = 90;
      else if (n.aliases.some((a) => a.startsWith(q))) score = 70;
      else if (n.aliases.some((a) => a.includes(q))) score = 50;
      return { n, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, 5).map((x) => x.n);
}

export interface StyleSuggestion {
  id: string;
  label: string;
  color: TokenColorKey;
}

export function matchStyles(query: string, activeStyleId?: string | null): StyleSuggestion[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  return AD_STYLES.filter((s) => s.id !== activeStyleId)
    .filter((s) => s.label.toLowerCase().includes(q) || s.id.toLowerCase().includes(q))
    .slice(0, 3)
    .map((s) => ({ id: s.id, label: s.label, color: "fuchsia" as const }));
}

export function nicheTokenById(id: string | null | undefined): SearchToken | null {
  if (!id) return null;
  const item = NICHE_ITEMS.find((n) => n.id === id);
  if (!item) return null;
  return { kind: "niche", id: item.id, label: item.label, color: item.color, meta: "Niche" };
}

export function styleTokenById(id: string | null | undefined): SearchToken | null {
  if (!id) return null;
  const item = AD_STYLES.find((s) => s.id === id);
  if (!item) return null;
  return { kind: "style", id: item.id, label: item.label, color: "fuchsia", meta: "Style" };
}

export function keywordToken(raw: string): SearchToken {
  const label = raw.trim();
  const preset = findEventPreset(label);
  if (preset) {
    return { kind: "event", id: preset.id, label: preset.label, color: preset.color, meta: preset.tag };
  }
  return { kind: "keyword", id: label, label, color: "blue", meta: "Keyword" };
}

/** Delimiter used when multiple keyword/event chips are combined in `?q=`. */
export const KEYWORD_DELIMITER = " | ";

export function parseKeywordParam(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean);
}

export function serializeKeywordTokens(tokens: SearchToken[]): string | undefined {
  const parts = tokens
    .filter((t) => t.kind === "event" || t.kind === "keyword")
    .map((t) => t.label.trim())
    .filter(Boolean);
  if (!parts.length) return undefined;
  return parts.join(KEYWORD_DELIMITER);
}

/**
 * Expands well-known seasonal event phrases to equivalent patterns for Postgres search matching
 * while keeping custom keywords exact and accurate.
 */
export function expandKeywordPatterns(term: string): string[] {
  const lower = term.trim().toLowerCase();
  if (lower === "black friday") return ["black friday", "black-friday", "bfcm"];
  if (lower === "cyber monday") return ["cyber monday", "cyber-monday", "bfcm", "cyber week"];
  if (lower === "holiday sale") return ["holiday sale", "holiday", "christmas", "gifting"];
  if (lower === "bundle & save") return ["bundle", "starter kit", "value pack"];
  if (lower === "bogo") return ["bogo", "buy one get one", "buy 1 get 1"];
  return [term.trim()];
}

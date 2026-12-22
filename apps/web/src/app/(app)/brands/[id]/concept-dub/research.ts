import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { query } from "@/lib/server/db";
import store from "./store-observations.json";
import showcases from "@/lib/brand-showcases.json";
import { availableImage, type BrandShowcase } from "@/lib/brand-reference";

type Card = Record<string, unknown>;
type RecordRow = {
  id: string;
  start: string | null;
  days: number | null;
  active: boolean;
  format: string;
  url: string | null;
  headline: string | null;
  body: string | null;
  description: string | null;
  image: string | null;
  saved: string | null;
  cards: Card[] | null;
};
export type Evidence = {
  id: string;
  image: string | null;
  saved: string | null;
  days: number | null;
  active: boolean;
  format: string;
  headline: string | null;
};
export type Destination = { label: string; url: string; host: string; ads: Evidence[] };
export type Item = {
  observed?: string;
  archived?: boolean;
  listing?: { currency: string; amount: number };
  title: string;
  url: string | null;
  images: string[];
  source: "Catalog" | "Product page" | "Product card";
  price: string | null;
  ads: Evidence[];
};
export type Week = { week: string; end: string; n: number; active: number };
const day = 86400000;
function iso(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}
function link(value: unknown) {
  if (typeof value !== "string" || value.includes("{{")) return null;
  try {
    const u = new URL(value);
    return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u : null;
  } catch {
    return null;
  }
}
function nameFromPath(u: URL) {
  const slug = u.pathname.match(/\/(?:products?|p|pd|t)\/([^/]+)/i)?.[1];
  if (!slug || /^(all|shop|sale|collection|new|men|women)$/i.test(slug)) return null;
  try {
    return decodeURIComponent(slug)
      .replace(/\.html?$/i, "")
      .replace(/[-_]+/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .replace(/^(Men|Women)s /, "$1’s ");
  } catch {
    return null;
  }
}
function address(u: URL) {
  return u.host.replace(/^www\./, "") + (u.pathname.replace(/\/$/, "") || "/");
}
function tally(labels: string[]) {
  const counts = new Map<string, number>();
  labels.forEach((label) => counts.set(label, (counts.get(label) ?? 0) + 1));
  return Array.from(counts, ([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n);
}
const OFFER_RULES: { label: string; re: RegExp }[] = [
  { label: "Percent off", re: /\b(up to\s+)?\d{1,2}\s?%\s?off\b/i },
  { label: "Amount off", re: /[$£€]\s?\d+\s?off\b/i },
  { label: "Free shipping", re: /free (standard )?(shipping|delivery)/i },
  { label: "Free returns / exchanges", re: /free (returns?|exchanges?)/i },
  {
    label: "Risk-free trial / guarantee",
    re: /(risk[- ]free|money[- ]back|guarantee|\d+[- ]days? (trial|to (try|return)))/i,
  },
  { label: "Buy X get Y / BOGO", re: /(bogo|buy (one|1|2|two)[^.]{0,12}get)/i },
  { label: "Promo code", re: /\b(use )?(promo )?code[: ]+[A-Z0-9]{3,}/ },
  { label: "Black Friday / Cyber", re: /(black friday|cyber (monday|week)|bfcm)/i },
  {
    label: "Sale / limited time",
    re: /\b(sale|limited[- ]time|ends (soon|tonight|today)|last chance|while supplies last)\b/i,
  },
  { label: "Free gift / bonus", re: /free (gift|bonus|socks|sample)/i },
  { label: "Membership / rewards", re: /\b(memberships?|members?|rewards?|loyalty|join .{0,20}free)\b/i },
  { label: "Bundle / set", re: /\b(bundle|2[- ]pack|3[- ]pack|kit)\b/i },
];

// Require price context in prose. Dollar savings, shipping thresholds and percentage offers are not unit prices.
function priceOf(text: string, field = false) {
  const m = /(?:^|\s)([$£€])\s?(\d{1,5}(?:[.,]\d{2})?)(?![\d.,]\d)/.exec(text.trim());
  if (!m) return null;
  const before = text.trim().slice(0, m.index).trim(),
    after = text
      .trim()
      .slice(m.index + m[0].length)
      .trim();
  if (
    /^(?:off|discount|savings?|back|credit|gift|shipping|or more|\+|\/mo)\b/i.test(after) ||
    /save|orders?|shipping|spend|gift|discount|over|cashback/i.test(before)
  )
    return null;
  if (!field && !/(?:priced? at|price|only|now|from|starting at|retails? for|just|for)\s*:?$/i.test(before))
    return null;
  return { symbol: m[1]!, amount: Number(m[2]!.replace(",", ".")) };
}
function summarize(rows: RecordRow[], catalog: BrandShowcase | undefined) {
  const today = new Date(),
    now = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const monday = now - ((today.getUTCDay() + 6) % 7) * day;
  const cadence: Week[] = Array.from({ length: 26 }, (_, i) => {
    const start = monday - (25 - i) * day * 7;
    return { week: iso(start), end: iso(Math.min(now, start + 6 * day)), n: 0, active: 0 };
  });
  const pages = new Map<string, Destination>(),
    products = new Map<string, Item>();
  const offers = OFFER_RULES.map(({ label }) => ({ label, n: 0, examples: [] as { text: string; id: string }[] }));
  const proof = new Map<string, { id: string; text: string }>();
  const prices: { symbol: string; amount: number; text: string; id: string }[] = [],
    discounts: string[] = [];
  function product(
    title: string,
    u: URL | null,
    image: unknown,
    source: Item["source"],
    ad?: Evidence,
    price?: string,
  ) {
    const key = u ? address(u) : title.trim().toLowerCase();
    if (!title.trim() || title.includes("{{")) return;
    const item: Item = products.get(key) ?? { title, url: u?.href ?? null, images: [], ads: [], source, price: null };
    if (typeof image === "string" && availableImage(image) && !item.images.includes(image) && item.images.length < 4)
      item.images.push(image);
    if (ad && !item.ads.some((a) => a.id === ad.id)) item.ads.push(ad);
    if (price) item.price ??= price;
    products.set(key, item);
  }
  for (const item of catalog?.products ?? []) {
    const u = link(item.source);
    if (u) product(item.title, u, item.image, "Catalog");
  }
  for (const r of rows) {
    const { id, days, format, headline, active, saved } = r;
    const ad = { id, days, format, headline, active, saved, image: availableImage(r.image) ? r.image : null };
    const bucket = r.start && cadence.find((w) => w.week <= r.start! && r.start! <= w.end);
    if (bucket) {
      bucket.n++;
      if (active) bucket.active++;
    }
    const u = link(r.url);
    if (u) {
      const label = address(u),
        host = u.host.replace(/^www\./, "");
      const dest: Destination = pages.get(label) ?? { label, url: u.href, host, ads: [] };
      dest.ads.push(ad);
      pages.set(label, dest);
      const title = nameFromPath(u);
      if (title || products.has(label)) product(title ?? label, u, ad.image ?? saved, "Product page", ad);
    }
    const copy = [r.body, r.headline, r.description].filter((v): v is string => !!v);
    const fields = new Set<string>();
    if (Array.isArray(r.cards))
      for (const c of r.cards) {
        if (!c) continue;
        const desc = String(c.link_description ?? c.linkDescription ?? "").trim();
        if (desc) fields.add(desc);
        for (const v of [c.title, c.body, desc]) if (typeof v === "string" && v) copy.push(v);
        const card = link(c.link_url ?? c.linkUrl ?? c.link);
        const title = card && nameFromPath(card),
          price = priceOf(desc, true);
        const label = title ?? (price && typeof c.title === "string" ? c.title : null);
        if (label)
          product(
            label,
            card,
            c.original_image_url ??
              c.originalImageUrl ??
              c.original_image ??
              c.resized_image_url ??
              c.resizedImageUrl ??
              c.imageUrl,
            "Product card",
            ad,
            price ? price.symbol + price.amount.toFixed(2) : undefined,
          );
      }
    const values = new Set<string>();
    const levels = new Set<string>();
    for (const text of new Set(copy)) {
      const price = priceOf(text, fields.has(text));
      if (price && !values.has(price.symbol + price.amount)) {
        prices.push({ ...price, text, id });
        values.add(price.symbol + price.amount);
      }
      for (const match of text.matchAll(/\b(\d{1,2})\s?%\s?off\b/gi)) {
        const key = match[1] + "% off";
        levels.add(key);
        if (!proof.has(key) || proof.get(key)!.text.length < 32) proof.set(key, { id, text });
      }
    }
    discounts.push(...levels);
    OFFER_RULES.forEach(({ re }, i) => {
      const text = copy.find((t) => re.test(t));
      if (!text) return;
      const offer = offers[i]!;
      offer.n++;
      if (offer.examples.length < 4 && !offer.examples.some((e) => e.text === text)) offer.examples.push({ text, id });
    });
  }
  // Enrich only exact product paths, preserving the original destination and evidence.
  // A store observation never counts as a mention in an ad.
  for (const observation of store.items) {
    const item = products.get(address(new URL(observation.href)));
    if (!item) continue;
    item.observed = store.observed;
    if (observation.unavailable) {
      item.archived = true;
      continue;
    }
    const { amount, currency, title, image } = observation;
    if (amount == null || !currency || !title || !image) continue;
    item.title = title;
    item.images.unshift(image);
    item.listing = { amount, currency };
    item.price = currency + " " + amount.toFixed(2);
  }
  const dated = rows.filter((r) => r.start && r.start <= iso(now)),
    days = rows.flatMap((r) => (r.days == null ? [] : [r.days]));
  const recent = (start: number) =>
    dated.filter((r) => r.start! >= iso(now - (start + 27) * day) && r.start! <= iso(now - start * day)).length;
  const longest = days.length ? Math.max(...days) : null;
  const ranges = [0, 7, 30, 90, 180, 365];
  const formatLabel = (format: string) =>
    format === "dco" ? "Dynamic" : format.charAt(0).toUpperCase() + format.slice(1);
  const index = rows
    .map(({ id, days, format, active }) => ({
      id,
      days,
      format: formatLabel(format),
      active,
      runtime: days === null ? -1 : ranges.findLastIndex((start) => days >= start),
    }))
    .sort((a, b) => (b.days ?? -1) - (a.days ?? -1));
  return {
    index,
    all: rows.length,
    active: rows.filter((r) => r.active).length,
    longest,
    longestStart: rows.find((row) => row.days === longest)?.start ?? null,
    dated: dated.length,
    recent: recent(0),
    previous: recent(28),
    cadence,
    formats: tally(index.map((row) => row.format)),
    runtime: ["Under 7 days", "7–29 days", "30–89 days", "90–179 days", "180–364 days", "365+ days"].map(
      (label, i) => ({ label, n: days.filter((d) => d >= ranges[i]! && d < (ranges[i + 1] ?? Infinity)).length }),
    ),
    pages: [...pages.values()].sort((a, b) => b.ads.length - a.ads.length),
    products: [...products.values()].sort((a, b) => b.ads.length - a.ads.length),
    offers: offers.filter((o) => o.n).sort((a, b) => b.n - a.n),
    discounts: tally(discounts).map((d) => ({ ...d, example: proof.get(d.label) })),
    prices,
  };
}
export type Research = ReturnType<typeof summarize>;

// Preview-only projection. Match getBrandAdCounts eligibility and source identity without
// changing the shared feed or fetching full media records for every creative.
// Meta CDN links carry their expiry in the hexadecimal oe query parameter.
function liveMediaUrl(column: string) {
  return `(nullif(${column}, '') is not null and coalesce(lower(substring(${column} from '(?i)[?&]oe=([0-9a-f]{8})(?:&|$)')), 'ffffffff') > to_hex(extract(epoch from now())::bigint))`;
}
const visualAd = `${liveMediaUrl("a.thumbnail_url")} or ${liveMediaUrl("a.video_url")} or exists (
  select 1 from public.ad_media m where m.ad_id=a.id and (m.r2_key is not null or m.thumbnail_r2_key is not null))`;

/** Creative Quality Gate (SQL read guard, zero TOAST reads): keep all videos + informative static/carousel ads; hide bare product-only cards. */
const usefulAdSql = `(
  a.format = 'video'
  or nullif(trim(a.video_url), '') is not null
  or length(trim(coalesce(a.body_text, ''))) >= 30
  or (length(trim(coalesce(a.headline, ''))) >= 12 and concat_ws(' ', a.headline, a.body_text) ~* '(%\\s*off|save|free|sale|bundle|black\\s+friday|cyber\\s+monday|guarantee|trial|review|stars?|clinically|doctor|proven|results|before|after|vs\\.?|why|how\\s+to|limited|code|bogo|discount|deal|gift|relief|bestseller|compare|upgrade|pick\\s+[0-9]|buy\\s+[0-9]|⭐|★)')
  or length(trim(concat_ws(' ', a.headline, a.body_text))) >= 55
)`;

export async function getResearch(brandId: string, name: string) {
  "use cache: remote";
  cacheTag("ad-library", "brand-directory");
  cacheLife({ stale: 300, revalidate: 300, expire: 3600 });
  return query(async (sql) => {
    const rows = await sql<RecordRow[]>`
 select distinct on (a.source,a.source_ad_id) a.id,a.start_date::date::text as start,a.days_running as days,a.is_active as active,
 a.format::text as format,a.landing_url as url,a.headline,a.body_text as body,a.description,a.thumbnail_url as image,
 (select '/api/ads/' || m.ad_id || '/media/' || m.position || case when m.thumbnail_r2_key is not null then '?poster=1' else '' end
 from public.ad_media m where m.ad_id=a.id and (m.thumbnail_r2_key is not null or (m.type='image' and m.r2_key is not null)) order by m.position limit 1) as saved,
 case when a.format in ('carousel','dco') then coalesce(a.raw->'snapshot'->'cards',a.raw->'cards') end as cards
 from public.ads a join public.brands b on b.id=a.brand_id
 where a.brand_id=${brandId} and coalesce(b.status::text,'') <> 'ignored' and b.merged_into is null
 and (${sql.unsafe(visualAd)}) and (${sql.unsafe(usefulAdSql)})
 and a.source in ('meta_ad_library','tiktok_ad_library')
 and (cardinality(a.platforms)=0 or a.platforms && array['facebook','instagram','tiktok']::text[])
 order by a.source,a.source_ad_id,a.is_active desc,a.start_date desc nulls last,a.days_running desc nulls last,a.id`;
    const saved = (showcases as Record<string, BrandShowcase>)[name.toLowerCase().replace(/[^a-z0-9]/g, "")];
    const catalog =
      saved ??
      (
        await sql<
          { result: BrandShowcase }[]
        >`select result from public.search_cache where key=${"brand-showcase:" + brandId}`
      )[0]?.result;
    return summarize(rows, catalog);
  });
}

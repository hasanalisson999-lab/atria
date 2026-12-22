import products from "./brand-products.json";

export interface WebsiteReference {
  title: string;
  source: string;
  image: string | null;
  kind: "website" | "product";
  description?: string;
}

export interface ProductReference { title: string; source: string; image: string }
export interface BrandShowcase { products: ProductReference[]; source: string; description?: string; logo?: string | null }

/** Locales, sizes and alternate views cannot turn one product into multiple banner slots. */
export function productIdentity(source: string): string {
  const url = new URL(source);
  const path = url.pathname;
  const item = /\/t\/([^/]+)/i.exec(path)?.[1] ?? /\/products?\/([^/]+)\/(?:womens?|mens?)\//i.exec(path)?.[1] ?? /([^/]+)\.html$/i.exec(path)?.[1];
  return (item ?? path.replace(/^\/[a-z]{2}(?:-[a-z]{2}|_[a-z]{2})?\//i, '/')).toLowerCase();
}

export function readableProductTitle(title: string): boolean {
  return !!title.trim() && !/gift ?card|voucher|test product/i.test(title) && !/^[A-Z0-9]+(?:[_-][A-Z0-9]+){2,}$/.test(title.trim());
}

const references = new Map(Object.entries(products).map(([brand, product]) => [brand.toLowerCase(), product]));

export function savedProduct(name: string): WebsiteReference | null {
  const product = references.get(name.trim().toLowerCase());
  return product ? { ...product, kind: "kind" in product && product.kind === "website" ? "website" : "product" } : null;
}

export function publicHttps(value: unknown): URL | null {
  if (typeof value !== "string") return null;
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" || u.username || u.password || u.port || !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname) || /\.(?:local|localhost|internal|test|invalid)$/i.test(u.hostname)) return null;
    return u;
  } catch { return null; }
}

export function sameWebsite(u: URL, domain: string): boolean {
  return u.hostname === domain || u.hostname.endsWith(`.${domain}`);
}

/** Meta signs some thumbnail URLs with an expiry time. Skip dead candidates before making the request. */
export function availableImage(src: string | null | undefined, now = Date.now()): src is string {
  if (!src) return false;
  if (/^\/(?:brand-products\/|brand-showcases\/|api\/ads\/)/.test(src)) return true;
  const u = publicHttps(src);
  if (!u) return false;
  const expires = /[?&]oe=([a-f0-9]{8})(?:&|$)/i.exec(u.search)?.[1];
  return !expires || parseInt(expires, 16) * 1000 > now;
}

const PACKSHOT_SIGNAL = /(?:packshot|cutout|transparent|flat[-_]?lay|ghost|isolated|solo|still[-_]?life|product[-_]?only|white[-_]?bg|no[-_]?bg|ecomm?|silo|front[-_]?view|bottle|jar|tube|pouch|tin|canister|swatch|sku)/i;
const LIFESTYLE_SIGNAL = /(?:on[-_]?model|on[-_]?body|model|wearing|worn|lifestyle|lookbook|editorial|campaign|portrait|woman|women[-_]?wearing|man[-_]?wearing|female|male|girl|boy|face|skin[-_]?close|hand|holding|applying|hero|banner|blog|article|ugc|creator|influencer|in[-_]?use|action|athlete|gym|outdoor|street|run(?:ner|ning)[-_]?(?:man|woman|photo)|swatch[-_]?arm|before[-_]?after)/i;

/** Score product imagery so clean product-only packshots outrank model/lifestyle shots. */
export function scoreProductImage(imageUrl: string, alt?: string | null): number {
  const hay = `${imageUrl} ${alt ?? ""}`;
  let score = 0;
  if (/\.png(?:\?|$)/i.test(imageUrl)) score += 3;
  if (PACKSHOT_SIGNAL.test(hay)) score += 5;
  if (LIFESTYLE_SIGNAL.test(hay)) score -= 8;
  if (/(?:_0?2|_0?3|-2|-3|alt|back|detail)\.(?:jpg|jpeg|webp|png)(?:\?|$)/i.test(imageUrl) && !LIFESTYLE_SIGNAL.test(hay)) {
    score += 1;
  }
  return score;
}

export function isLikelyLifestyleImage(imageUrl: string, alt?: string | null): boolean {
  return LIFESTYLE_SIGNAL.test(`${imageUrl} ${alt ?? ""}`) && !PACKSHOT_SIGNAL.test(`${imageUrl} ${alt ?? ""}`);
}

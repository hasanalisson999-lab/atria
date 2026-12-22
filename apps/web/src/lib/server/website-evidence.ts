import { publicHttps, sameWebsite, productIdentity, readableProductTitle, scoreProductImage, type WebsiteReference, type BrandShowcase, type ProductReference } from "@/lib/brand-reference";

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function description(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function imageUrl(value: unknown, base: string): string | null {
  if (Array.isArray(value)) return value.map(item => imageUrl(item, base)).find(Boolean) ?? null;
  const text = typeof value === "string" ? value : object(value).url;
  if (typeof text !== "string" || !text.trim()) return null;
  try { return publicHttps(new URL(text, base).href)?.href ?? null; } catch { return null; }
}

function schemaNodes(value: unknown, depth = 0): Record<string, unknown>[] {
  if (depth > 8) return [];
  if (Array.isArray(value)) return value.slice(0, 200).flatMap(item => schemaNodes(item, depth + 1));
  const node = object(value);
  return [node, ...[node["@graph"], node.hasVariant, node.mainEntity, node.itemListElement, node.item].flatMap(item => item ? schemaNodes(item, depth + 1) : [])];
}

/** Product banners use publisher product records and product-card links, never ad or social-preview images. */
export function parseBrandShowcase(payload: unknown, requested: string, domain: string): BrandShowcase | null {
  const response = object(payload);
  const metadata = object(response.metadata);
  const final = publicHttps(response.url ?? requested);
  const canonical = publicHttps(metadata.canonicalUrl ?? final?.href);
  if (!final || !canonical || !sameWebsite(final, domain) || !sameWebsite(canonical, domain)
    || /access denied|just a moment|captcha|page not found/i.test(description(metadata.title, 140))) return null;
  const candidates: ProductReference[] = [];
  const add = (titleValue: unknown, sourceValue: unknown, imageValue: unknown, structured = true) => {
    const title = description(titleValue, 120);
    if (!readableProductTitle(title) || /^(shop( now)?|view all|read more|learn more|new arrivals|best ?sellers)$/i.test(title)) return;
    let source: URL | null = null;
    try { source = publicHttps(new URL(typeof sourceValue === "string" ? sourceValue : canonical.href, final.href).href); } catch { return; }
    if (!source || !sameWebsite(source, domain)) return;
    if (!structured && (!/\/(products?|pd|p|t|shop)\/[^/]+|\.html(?:$|\/)/i.test(source.pathname) || /\/(blogs?|news|articles?|pages|about)\//i.test(source.pathname))) return;
    const resolvedImages = [imageValue]
      .flat()
      .map((item) => imageUrl(item, final.href))
      .filter((img): img is string => !!img && !/\b(logo|favicon|sprite|badge|pixel|avatar)\b/i.test(new URL(img).pathname))
      .sort((a, b) => scoreProductImage(b) - scoreProductImage(a));
    for (const image of resolvedImages) {
      if (!candidates.some((candidate) => candidate.image === image)) candidates.push({ title, source: source.href, image });
    }
  };
  for (const product of schemaNodes(metadata.jsonLd).filter(node => [node["@type"]].flat().some(type => type === "Product" || type === "ProductGroup"))) {
    const offer = object(Array.isArray(product.offers) ? product.offers[0] : product.offers);
    const source = product.url ?? product["@id"] ?? offer.url;
    if (!source && !/\/(products?|pd|p|t)\/[^/]+|\.html(?:$|\/)/i.test(canonical.pathname)) continue;
    add(product.name, source, product.image);
  }
  const fields = object(object(response.parsed).data);
  const pdp=/\/(products?|pd|p|t)\/[^/]+|\.html(?:$|\/)/i.test(canonical.pathname)
    && !/\/(blogs?|news|collections|articles?|about)\//i.test(canonical.pathname);
  if(pdp&&typeof fields.heading==='string'&&fields.heading.trim()&&!/^(shop|new arrivals|sale|collection|home)/i.test(fields.heading.trim())) {
    add(fields.heading,canonical.href,imageUrl(fields.productImage,final.href)??imageUrl(metadata.image,final.href));
  }
  for (const tile of Array.isArray(fields.products) ? fields.products.slice(0, 100) : []) {
    const product = object(tile);
    add(product.title || product.imageTitle, product.source, imageUrl(product.image, final.href) ?? imageUrl(product.lazyImage, final.href), false);
  }
  if (!candidates.length) return null;
  // A strip represents distinct products, never alternate photos or size variants.
  const unique = new Set<string>();
  const first = candidates.filter(product => {
    const key = productIdentity(product.source);
    const title = product.title.toLowerCase();
    if (unique.has(key) || unique.has(title)) return false;
    unique.add(key); unique.add(title); return true;
  });
  const copy = description(metadata.description, 220);
  return { source: canonical.href, products: first.slice(0, 12),
    description: copy && !/black friday|\d+%|free shipping|cookie|privacy policy/i.test(copy) ? copy : undefined,
    logo: imageUrl(metadata.favicon, final.href) };
}

/** Parse documented Scrape metadata and publisher-supplied schema.org Product records. */
export function parseWebsiteReference(payload: unknown, requested: string, domain: string): WebsiteReference | null {
  const response = object(payload);
  const metadata = object(response.metadata);
  const finalUrl = publicHttps(response.url ?? requested);
  const canonical = publicHttps(metadata.canonicalUrl ?? finalUrl?.href);
  if (!finalUrl || !sameWebsite(finalUrl, domain) || !canonical || !sameWebsite(canonical, domain)) return null;
  if (object(response.parsed).success === false) return null;
  const nodes = schemaNodes(metadata.jsonLd);
  const products = nodes.filter(node => [node["@type"]].flat().some(type => type === "Product" || type === "ProductGroup") && typeof node.name === "string");
  const product = products.find(node => imageUrl(node.image, finalUrl.href)) ?? products[0];
  const fields = object(object(response.parsed).data);
  const title = description(product?.name ?? metadata.title ?? fields.heading, 140);
  if (!title || /access denied|just a moment|page not found|captcha|error 40[34]|access to this page has been denied/i.test(title)) return null;
  return { title, kind: product ? "product" : "website", source: canonical.href, image: imageUrl(product?.image, finalUrl.href) ?? imageUrl(metadata.image, finalUrl.href)
      ?? imageUrl(fields.productImage, finalUrl.href) ?? imageUrl(fields.lazyProductImage, finalUrl.href) ?? imageUrl(fields.socialImage, finalUrl.href),
    description: description(product?.description ?? metadata.description, 320) || undefined };
}

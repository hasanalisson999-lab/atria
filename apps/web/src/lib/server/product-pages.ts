import { publicHttps, sameWebsite, productIdentity, type BrandShowcase } from '../brand-reference';
import { parseBrandShowcase } from './website-evidence';
import { PRODUCT_CATALOGS } from '../brand-product-catalogs';

const productPath = /\/(products?|pd|p|t|item|buy)\/[^/]+|\.html(?:$|\/)/i;
const excludedPath = /\/(blogs?|news|articles?|support|help|about|legal|privacy|terms)\//i;
const decode = (value: string) => value.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'");

/** Only publisher Product schema or an identified product page can supply imagery. */
export function parseProductHtml(html: string, url: string, domain: string): BrandShowcase | null {
  const jsonLd: unknown[] = [];
  for (const match of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { jsonLd.push(JSON.parse(match[1]!)); } catch { /* Malformed publisher records are unusable. */ }
  }
  const meta = (name: string) => {
    for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
      if (!match[0].includes(name)) continue;
      const content = /\bcontent\s*=\s*["']([^"']*)["']/i.exec(match[0])?.[1];
      if (content) return decode(content);
    }
    return undefined;
  };
  const heading = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]?.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return parseBrandShowcase({ url, metadata: { jsonLd, title: meta('og:title'), image: meta('og:image'), description: meta('description') }, parsed: { data: { heading } } }, url, domain);
}

export function officialProductLinks(text: string, base: string, domain: string): string[] {
  const links = new Set<string>();
  for (const match of text.matchAll(/(?:href\s*=\s*["']([^"']+)["']|<loc>([^<]+)<\/loc>)/gi)) {
    try {
      const url = publicHttps(new URL(decode((match[1] ?? match[2])!), base).href);
      if (!url || !sameWebsite(url, domain) || !productPath.test(url.pathname) || excludedPath.test(url.pathname)) continue;
      url.search = ''; url.hash = ''; links.add(url.href);
    } catch { /* Invalid links never leave the publisher site. */ }
  }
  return [...links].slice(0, 80);
}

async function read(url: string, domain: string): Promise<{ text: string; url: string } | null> {
  try {
    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(5000), headers: { Accept: 'text/html,application/xml,text/plain' } });
    const final = publicHttps(response.url);
    if (!response.ok || !final || !sameWebsite(final, domain)) return null;
    const text = await response.text();
    return text.length <= 5_000_000 ? { text, url: final.href } : null;
  } catch { return null; }
}

/** Public canonical product URLs supplement stores without a public JSON catalog. */
export async function findOfficialProductPages(domain: string): Promise<{ showcase: BrandShowcase | null; links: string[] }> {
  const base = `https://${domain}/`;
  const [home, robots, catalog] = await Promise.all([read(base, domain), read(base + 'robots.txt', domain), PRODUCT_CATALOGS[domain]?.[0] ? read(PRODUCT_CATALOGS[domain][0], domain) : null]);
  const links = home ? officialProductLinks(home.text, home.url, domain) : [];
  if(catalog)links.unshift(...officialProductLinks(catalog.text,catalog.url,domain));
  const sitemapUrls = [...(robots?.text.matchAll(/^Sitemap:\s*(https:\/\/\S+)/gim) ?? [])].map(match => match[1]!);
  if (!sitemapUrls.length) sitemapUrls.push(base + 'sitemap.xml');
  const maps = await Promise.all(sitemapUrls.slice(0, 2).filter(value => { const url = publicHttps(value); return url && sameWebsite(url, domain); }).map(value => read(value, domain)));
  for (const map of maps) {
    if (!map) continue;
    links.push(...officialProductLinks(map.text, map.url, domain));
    if (/<sitemapindex/i.test(map.text)) {
      const children = [...map.text.matchAll(/<loc>([^<]+)<\/loc>/gi)].map(match => decode(match[1]!))
        .filter(value => /product|item/i.test(value) && !/image|video/i.test(value)).slice(0, 2);
      for (const child of children) {
        const url = publicHttps(child);
        if (!url || !sameWebsite(url, domain)) continue;
        const data = await read(url.href, domain);
        if (data) links.push(...officialProductLinks(data.text, data.url, domain));
      }
    }
  }
  const seen = new Set<string>();
  const unique = [...new Set(links)].filter(source => {
    const identity=productIdentity(source);
    if(seen.has(identity))return false;
    seen.add(identity);return true;
  }).slice(0, 30);
  const result: BrandShowcase = { source: base, products: [] };
  const pages = await Promise.all(unique.slice(0, 4).map(url => read(url, domain)));
  for (const data of [catalog, home, ...pages]) {
    if (!data) continue;
    const gallery = parseProductHtml(data.text, data.url, domain);
    if (!gallery) continue;
    for (const product of gallery.products) if (!result.products.some(item => item.source === product.source || item.title === product.title)) result.products.push(product);
    result.description ??= gallery.description;
  }
  return { showcase: result.products.length ? result : null, links: unique };
}

import "server-only";
import { publicHttps, sameWebsite, scoreProductImage, type BrandShowcase } from "@/lib/brand-reference";

export function parsePublicProducts(payload: unknown, domain: string): BrandShowcase | null {
  const rows = (payload as { products?: unknown[] } | null)?.products;
  if (!Array.isArray(rows)) return null;
  const candidates: (BrandShowcase["products"][number] & { score: number })[] = [];
  const types = new Set<string>();
  for (const item of rows.slice(0, 40)) {
    const row = item as { title?: unknown; handle?: unknown; images?: { src?: unknown; alt?: unknown }[]; product_type?: unknown };
    if (typeof row.title !== "string" || typeof row.handle !== "string" || !row.handle || /gift ?card|voucher|test product/i.test(row.title)) continue;
    const source = publicHttps(`https://${domain}/products/${encodeURIComponent(row.handle)}`);
    if (!source || !sameWebsite(source, domain)) continue;
    // Prefer clean product-only packshots over on-model lifestyle hero shots (often images[0] on apparel/beauty stores).
    const scoredImages = (row.images ?? [])
      .map((img, idx) => {
        const parsed = publicHttps(img.src);
        if (!parsed) return null;
        const alt = typeof img.alt === "string" ? img.alt : null;
        return { url: parsed.href, score: scoreProductImage(parsed.href, alt) - idx * 0.05 };
      })
      .filter((x): x is { url: string; score: number } => !!x)
      .sort((a, b) => b.score - a.score);
    const best = scoredImages[0];
    if (!best) continue;
    candidates.push({ title: row.title.replace(/<[^>]*>/g, "").trim().slice(0, 120), source: source.href, image: best.url, score: best.score });
    if (typeof row.product_type === "string" && row.product_type.trim()) types.add(row.product_type.trim().slice(0, 50));
  }
  const products = candidates
    .sort((a, b) => b.score - a.score)
    .map(({ title, source, image }) => ({ title, source, image }))
    .slice(0, 12);
  return products.length ? { source: `https://${domain}/`, products, description: [...types].slice(0, 3).join(" · ") || undefined } : null;
}

/** Public store catalogs contain published product facts and require no scraper credits. */
export async function readPublicProducts(domain: string): Promise<BrandShowcase | null> {
  try {
    const response=await fetch(`https://${domain}/products.json?limit=40`,{cache:'no-store',signal:AbortSignal.timeout(6000),headers:{Accept:'application/json'}});
    const final=publicHttps(response.url);
    if(!response.ok||!final||!sameWebsite(final,domain)||!response.headers.get('content-type')?.includes('json'))return null;
    return parsePublicProducts(await response.json(),domain);
  }catch{return null;}
}

import { SEED_BRANDS, normName } from "../../../../packages/shared/src/discovery/brands-seed";
import products from "./brand-products.json";
import { publicHttps } from "./brand-reference";

const OFFICIAL_DOMAINS: Record<string, string> = {
  Bellroy: "bellroy.com",
  Merrell: "merrell.com",
  Redken: "redken.com",
  "Garden of Life": "gardenoflife.com",
  "YSL Beauty": "yslbeautyus.com",
  "Flux Footwear": "fluxfootwear.com",
  "Altra Running": "altrarunning.com",
  Altra: "altrarunning.com",
  "Mount to Coast": "mounttocoast.com",
  "On Running": "on.com",
  On: "on.com",
  HOKA: "hoka.com",
  Allbirds: "allbirds.com",
  Vans: "vans.com",
  Vuori: "vuoriclothing.com",
  Glossier: "glossier.com",
  Brooklinen: "brooklinen.com",
  Oura: "ouraring.com",
  Rhone: "rhone.com",
  Tracksmith: "tracksmith.com",
  Nobull: "nobullproject.com",
  Kizik: "kizik.com",
  Ciele: "cieleathletics.com",
  "Ciele Athletics": "cieleathletics.com",
  Satisfy: "satisfyrunning.com",
};

const domains = new Map<string, string>();
for (const [name, domain] of Object.entries(OFFICIAL_DOMAINS)) domains.set(normName(name), domain);
for (const brand of SEED_BRANDS) if (brand.domain) for (const name of brand.aliases) domains.set(normName(name), brand.domain);
for (const [name, product] of Object.entries(products)) {
  const url = publicHttps(product.source);
  if (url && !domains.has(normName(name))) domains.set(normName(name), url.hostname.replace(/^www\./, ""));
}

/** Catalog and saved product evidence take priority over unverified advertiser landing domains. */
export function officialDomain(name: string, stored?: string | null): string | null {
  const known = domains.get(normName(name));
  if (known) return known;
  const url = publicHttps(`https://${(stored ?? "").trim().replace(/^www\./, "")}/`);
  if (!url) return null;
  const stem = normName(url.hostname.split(".").slice(0, -1).join(""));
  const brand = normName(name);
  return brand.length >= 3 && (stem.includes(brand) || brand.includes(stem) && stem.length >= 4) ? url.hostname : null;
}

export function brandSearchQuery(raw: string): { text: string; domain: string | null } {
  const text = raw.trim().slice(0, 80);
  const url = publicHttps(/^https?:\/\//i.test(text) ? text.replace(/^http:/i, "https:") : `https://${text}`);
  if (!url) return { text, domain: null };
  const domain = url.hostname.replace(/^www\./, "");
  const name = [...domains].find(([, known]) => domain === known || domain.endsWith(`.${known}`))?.[0];
  const seed = SEED_BRANDS.find(brand => normName(brand.name) === name || brand.aliases.some(alias => normName(alias) === name));
  const product = Object.keys(products).find(brand => normName(brand) === name);
  return { text: seed?.query ?? product ?? domain.split(".")[0]!, domain };
}

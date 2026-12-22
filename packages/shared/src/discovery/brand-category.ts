import { CATEGORIES, CATEGORY_IDS } from "./catalog.ts";
import { SEED_BRANDS, normName } from "./brands-seed.ts";

const primary = new Map<string, string>();
for (const category of CATEGORIES) for (const brand of category.brands) {
  const name = normName(brand.name);
  if (!primary.has(name)) primary.set(name, category.id);
}
for (const brand of SEED_BRANDS) for (const alias of brand.aliases) primary.set(normName(alias), brand.niche);
// Primary businesses override catalog entries that describe only one product line.
for (const [name, category] of Object.entries({
  Apple: "tech", Garmin: "tech", Dyson: "home", Quince: "apparel", Comfrt: "apparel",
  "Bandit Running": "apparel", Splits59: "apparel", "Craft Sportswear": "apparel",
  "Columbia Sportswear": "apparel", "Under Armour": "apparel", TYR: "apparel",
  "Brilliant Earth": "accessories", "Javy Coffee": "food", Celsius: "food", Huel: "food",
  Rhode: "skincare", "Function Health": "wellness", "Eight Sleep": "home", Hatch: "home",
  "Manta Sleep": "home", Bearaby: "home", "Glossier You": "makeup",
})) primary.set(normName(name), category);

export function knownBrandCategory(name: string): string | null {
  return primary.get(normName(name)) ?? null;
}

/** Directory navigation describes the business; individual ad topics never override it. */
export function brandCategory(name: string, stored: string | null, tags: string[] = []): string | null {
  return knownBrandCategory(name) ?? (stored && CATEGORY_IDS.includes(stored) ? stored : tags.find(tag => CATEGORY_IDS.includes(tag)) ?? null);
}

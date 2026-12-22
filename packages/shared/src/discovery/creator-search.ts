import { categoryById } from "./catalog.ts";

const categoryTerms: Record<string, string> = {
  footwear: "shoes",
  apparel: "clothing",
  fitness: "fitness gear",
  food: "food and drink",
};

function tokens(text: string): string[] {
  return text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

export function creatorSearchScope(brand: string, categoryId?: string | null) {
  const name = brand.trim();
  const category = categoryById(categoryId);
  if (!category) return { query: name, match: name };

  const normalized = tokens(name).join(" ");
  if (category.id === "footwear" && ["on", "on running"].includes(normalized)) {
    return { query: "On Running", match: "On Running" };
  }

  const catalogQuery = category.brands.find(entry => tokens(entry.name).join(" ") === normalized)?.query;
  if (catalogQuery && tokens(catalogQuery).join(" ") !== normalized) {
    return { query: catalogQuery, match: name };
  }

  const categoryTerm = categoryTerms[category.id] ?? category.label.toLowerCase();
  const describesCategory = [categoryTerm, category.label].some(term => mentionsCreatorBrand(name, term));
  const query = describesCategory ? name : `${name} ${categoryTerm}`;
  return { query: query.length <= 100 ? query : name, match: name };
}

export function mentionsCreatorBrand(caption: string, brand: string): boolean {
  const words = tokens(brand);
  if (!words.length) return false;
  const mentions = tokens(caption);
  if (words.join(" ") === "on running") {
    return mentions.includes("onrunning") ||
      /(?<![\p{L}\p{N}])On\s+Running(?![\p{L}\p{N}])/u.test(caption) ||
      /(?<![\p{L}\p{N}])on\s+running\s+(?:shoes?|sneakers?)(?![\p{L}\p{N}])/iu.test(caption);
  }

  const joined = words.join("");
  return mentions.some((word, index) =>
    word === joined || words.every((part, offset) => mentions[index + offset] === part),
  );
}

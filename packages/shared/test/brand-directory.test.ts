import { describe, expect, it } from "vitest";
import { brandCategory } from "../src/discovery/brand-category.ts";
import { brandCounts, matchesBrandTab } from "../../../apps/web/src/lib/brand-library.ts";
import { brandSearchQuery, officialDomain } from "../../../apps/web/src/lib/official-brand-domain.ts";
import type { DirectoryBrand } from "../../../apps/web/src/lib/brand-library.ts";

describe("Brand directory categories and website search", () => {
  it.each([
    ["HOKA", "apparel", "footwear"], ["HOKA ONE ONE", "apparel", "footwear"],
    ["Apple", "fitness", "tech"], ["Dyson", "haircare", "home"],
    ["Function Health", "supplements", "wellness"], ["Ritual", "wellness", "supplements"],
    ["Bandit Running", "footwear", "apparel"], ["L'Oréal Paris", "supplements", "haircare"],
    ["Under Armour", "footwear", "apparel"], ["Brilliant Earth", "tech", "accessories"],
  ])("%s uses its primary business instead of the stored %s tag", (name, wrong, expected) => {
    const category = brandCategory(name, wrong, [wrong]);
    expect(category).toBe(expected);
    const brand = { name, category, quality: "brand", status: "tracked" } as DirectoryBrand;
    expect(matchesBrandTab(brand, expected)).toBe(true);
    expect(matchesBrandTab(brand, wrong)).toBe(false);
    expect(brandCounts([brand])).toMatchObject({ [expected]: 1, brands: 1, tracked: 1 });
    expect(brandCounts([brand])[wrong] ?? 0).toBe(0);
  });

  it("preserves non-catalog brands' valid category and ignores unknown category IDs", () => {
    expect(brandCategory("A small clothing shop", "apparel", ["tech"])).toBe("apparel");
    expect(brandCategory("A small shop", "invalid", ["invalid"])).toBeNull();
  });

  it("finds the same official brand by URL, www hostname and bare domain", () => {
    for (const query of ["hoka.com", "www.hoka.com", "https://www.hoka.com/products/shoe", "http://hoka.com/"]) {
      expect(brandSearchQuery(query)).toEqual({ text: "HOKA", domain: "hoka.com" });
    }
    expect(brandSearchQuery("Alo Yoga")).toEqual({ text: "Alo Yoga", domain: null });
    expect(officialDomain("HOKA", "retailer.example.com")).toBe("hoka.com");
    expect(officialDomain("Unknown Brand", "facebook.com")).toBeNull();
    expect(officialDomain("Unknown Brand", "localhost")).toBeNull();
  });
});

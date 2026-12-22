import { describe, expect, it } from "vitest";
import { creatorSearchScope, mentionsCreatorBrand } from "../src/discovery/creator-search.ts";

describe("organic TikTok creator search", () => {
  it("disambiguates short brand names with their category or catalog term", () => {
    expect(creatorSearchScope("On", "footwear")).toEqual({ query: "On Running", match: "On Running" });
    expect(creatorSearchScope("Coach", "accessories")).toEqual({ query: "Coach accessories", match: "Coach" });
    expect(creatorSearchScope("Karhu", "footwear")).toEqual({ query: "karhu running", match: "Karhu" });
  });

  it("keeps the saved name when it already describes the category or no category is set", () => {
    expect(creatorSearchScope("Flux Footwear", "footwear").query).toBe("Flux Footwear");
    expect(creatorSearchScope("On", null).query).toBe("On");
  });

  it("requires a brand mention and rejects ordinary uses of on and running", () => {
    expect(mentionsCreatorBrand("Training tips on running a marathon", "On Running")).toBe(false);
    expect(mentionsCreatorBrand("Went on a run this morning #running", "On Running")).toBe(false);
    expect(mentionsCreatorBrand("My On Running review", "On Running")).toBe(true);
    expect(mentionsCreatorBrand("New Cloudsurfers #onrunning", "On Running")).toBe(true);
    expect(mentionsCreatorBrand("I wore these on running shoes all week", "On Running")).toBe(true);
    expect(mentionsCreatorBrand("Best footwear for Flux fans", "Flux Footwear")).toBe(false);
    expect(mentionsCreatorBrand("Thoughts on #fluxfootwear", "Flux Footwear")).toBe(true);
  });
});

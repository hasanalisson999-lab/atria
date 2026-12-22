import { describe, expect, it } from "vitest";
import { collectionKey, collectionScope, resumeCreativePages } from "../src/discovery/collection.ts";

describe("Scoped creative continuation", () => {
  it("isolates collection checkpoints by category, exact brand, and country", () => {
    const brandId = "ab000000-0000-4000-8000-000000000001";
    const inputs = [
      collectionKey("creatives", "footwear"),
      collectionKey("creatives", "footwear", { country: "DE" }),
      collectionKey("creatives", "footwear", { country: "FR" }),
      collectionKey("creatives", "footwear", { country: "DE", brandId }),
      collectionKey("creatives", "skincare", { country: "DE", brandId }),
      collectionKey("category", "footwear", { country: "DE" }),
    ];
    expect(new Set(inputs).size).toBe(inputs.length);
    expect(inputs[0]).toBe("ingest:creatives:footwear");
    expect(collectionKey("creatives", "footwear", { country: "de", brandId: brandId.toUpperCase() })).toBe(inputs[3]);
    expect(() => collectionScope({ country: "Germany" })).toThrow("country");
    expect(() => collectionScope({ brandId: "-".repeat(36) })).toThrow("brand");
  });
  it("preserves provider cursors and rotation while excluding removed and exhausted pages", () => {
    const pending = { id: "42", cursor: "second-page", provider: "atria" };
    expect(resumeCreativePages<{ id: string; cursor?: string; provider?: string }>([{ id: "43" }, { id: "42" }, { id: "44" }], {
      pages: [pending, { id: "99", cursor: "removed" }], completedPages: ["43"],
    })).toEqual([pending, { id: "44" }]);
  });
  it("does not restart exhausted pages when the saved pending list is empty", () => {
    expect(resumeCreativePages([{ id: "42" }], { pages: [], completedPages: ["42"] })).toEqual([]);
    expect(resumeCreativePages([{ id: "42" }, { id: "43" }], { pages: [], completedPages: ["42"] })).toEqual([{ id: "43" }]);
    expect(resumeCreativePages([{ id: "42" }])).toEqual([{ id: "42" }]);
  });
});

import { describe, expect, it } from "vitest";
import { parseWebsiteReference } from "../../../apps/web/src/lib/server/website-evidence.ts";

const url = "https://hoka.com/products/shoe";
describe("Context.dev website evidence", () => {
  it("extracts official product details and resolves relative product images", () => {
    const evidence = parseWebsiteReference({ url, parsed: { success: true }, metadata: { canonicalUrl: url, title: "HOKA", jsonLd: [{ "@graph": [{ "@type": "Product", name: "Clifton", image: "/images/clifton.jpg", description: "<p>Running shoe</p>" }] }] } }, url, "hoka.com");
    expect(evidence).toEqual({ title: "Clifton", kind: "product", source: url, image: "https://hoka.com/images/clifton.jpg", description: "Running shoe" });
  });
  it("keeps verified website evidence when no product schema is available", () => {
    expect(parseWebsiteReference({ url, parsed: { success: true, data: { heading: "Running shoes" } }, metadata: { image: "https://cdn.example.com/hero.jpg" } }, url, "hoka.com"))
      .toMatchObject({ title: "Running shoes", kind: "website", image: "https://cdn.example.com/hero.jpg" });
  });
  it("uses the selected product gallery image when social metadata has no picture", () => {
    expect(parseWebsiteReference({ url, parsed: { success: true, data: { heading: "Clifton", productImage: "/images/clifton.jpg" } } }, url, "hoka.com"))
      .toMatchObject({ title: "Clifton", image: "https://hoka.com/images/clifton.jpg" });
  });
  it("reads product images nested in a publisher's ProductGroup variants", () => {
    expect(parseWebsiteReference({ url, metadata: { title: "Store", jsonLd: [{ "@type": "ProductGroup", name: "1080v15", hasVariant: [{ "@type": "Product", name: "1080v15", image: "https://cdn.example.com/shoe.jpg" }] }] } }, url, "hoka.com"))
      .toMatchObject({ title: "1080v15", kind: "product", image: "https://cdn.example.com/shoe.jpg" });
  });
  it.each([
    { url: "https://wrong-brand.com", metadata: { title: "Store" } },
    { url, metadata: { title: "Store", canonicalUrl: "https://wrong-brand.com" } },
    { url, parsed: { success: false }, metadata: { title: "Store" } },
    { url, metadata: { title: "Just a moment" } },
    { url, metadata: {} },
  ])("rejects redirects, blocked pages and failed outputs", payload => {
    expect(parseWebsiteReference(payload, url, "hoka.com")).toBeNull();
  });
});

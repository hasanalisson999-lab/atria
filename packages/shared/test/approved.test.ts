import { describe, expect, it } from "vitest";
import { approvedProductAd } from "../src/discovery/approved.ts";
import { normalizeAdLibraryItem } from "../src/sources/normalize/adLibrary.ts";

const ad = (name: string, domain: string, pageId="123") => normalizeAdLibraryItem({ ad_archive_id:"990123",page_id:pageId,page_name:name,snapshot:{body:{text:"Unsere neue Kollektion"},link_url:`https://${domain}/product`,images:[{original_image_url:"https://scontent.xx.fbcdn.net/ad.jpg"}]}},{source:"meta_ad_library"})!;
describe("verified brand discovery",()=>{
  it("accepts catalog brands on their own domain and rejects lookalikes and unrelated products",()=>{
    expect(approvedProductAd(ad("Nike","nike.com"),new Set(),"footwear")).toBe(true);
    expect(approvedProductAd(ad("Nike","random-shop.com"),new Set(),"footwear")).toBe(false);
    expect(approvedProductAd(ad("Nike Outlet Mega Sale","nike.com"),new Set(),"footwear")).toBe(false);
    expect(approvedProductAd(ad("Nike","nike.com"),new Set(),"skincare")).toBe(false);
    expect(approvedProductAd(ad("Nike","nike.random-shop.com"),new Set(),"footwear")).toBe(false);
    expect(approvedProductAd(ad("Nike","nike.myshopify.com"),new Set(),"footwear")).toBe(false);
    expect(approvedProductAd(ad("Nike","www.nike.co.uk"),new Set(),"footwear")).toBe(true);
  });
  it("does not treat product keywords, Shopify domains, or popularity as verification",()=>{
    const shop=ad("Comfort Miracle Shoes","best-shoes.myshopify.com");shop.brand!.likes=1000000;
    expect(approvedProductAd(shop,new Set(),"footwear")).toBe(false);
  });
  it("keeps deliberately tracked small brands and translated copy without a follower threshold",()=>{
    const small=ad("Small local maker","maker.de","456");small.brand!.likes=12;small.landingDomain=null;
    expect(approvedProductAd(small,new Set(["456"]),"footwear")).toBe(true);
  });
});

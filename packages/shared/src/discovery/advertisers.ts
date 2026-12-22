import type { NormalizedAd } from "../types.ts";

/** Public-library searches also include publishers and service businesses. */
export const NON_PRODUCT_PAGE_CATEGORY = /(education|school|college|university|tv |television|tv show|tv channel|artist|musician|band|media|news|magazine|entertainment|advertising|marketing agency|agency|public figure|politician|government|community|personal blog|video creator|gamer|athlete|church|religious|movie|film|medical service|hospital|medical cent(?:er|re))/i;
const UNRELATED_BEAUTY_PAGE = /(clothing|apparel|maternity|footwear|restaurant|beverage|software|financial service)/i;
const CATEGORY_CONTENT: Record<string, RegExp> = {
  footwear: /shoe|sneaker|footwear|boot|sandal|slipper|foot pain|running/i,
  apparel: /apparel|clothing|dress|shirt|jeans|pants|jacket|hoodie|leggings|activewear|fashion|bra\b|underwear|swimwear|wear/i,
  supplements: /supplement|vitamin|mineral|probiotic|nutrition|gumm|capsule|magnesium|collagen|protein|creatine|omega|digest|gut health/i,
  skincare: /skincare|skin care|serum|moisturi|cleanser|sunscreen|retinol|acne|eczema|wrinkle|dark spot|dry skin|skin barrier|skin health|redness|blemish|toner/i,
  makeup: /makeup|make.up|foundation|concealer|mascara|lipstick|lip gloss|blush|eyeliner|eyeshadow|cosmetic|beauty/i,
  haircare: /hair|shampoo|conditioner|scalp|dandruff|frizz|curl|haircare/i,
  fragrance: /fragrance|perfume|scent|cologne|parfum/i,
  wellness: /wellness|sleep|stress|relax|health|meditation|recovery|relief|anxiety|calm|pain/i,
  fitness: /fitness|exercise|workout|training|gym|sport|strength|muscle|recovery|running|yoga/i,
  accessories: /accessor|jewel|watch|bag|eyewear|sunglass|necklace|bracelet|earring|ring|wallet|belt/i,
  home: /home|furniture|kitchen|decor|garden|bed|mattress|pillow|cookware|cleaning|vacuum|sofa|chair|light|lamp/i,
  food: /food|beverage|drink|grocery|coffee|tea|snack|chocolate|meal|sauce|water|juice/i,
  pets: /pet|animal|dog|cat\b|kitten|puppy|litter|kibble|paw/i,
  tech: /tech|electronic|computer|software|headphone|earbud|wireless|app\b|phone|laptop|charger|smart|device|camera/i,
};

export function isProductAdvertiser(ad: NormalizedAd, categoryId?: string): boolean {
  if (!ad.brand?.name.trim() || !ad.landingDomain || !ad.media.length) return false;
  if (NON_PRODUCT_PAGE_CATEGORY.test(ad.brand.category ?? "")) return false;
  if (["skincare", "makeup", "haircare", "fragrance"].includes(categoryId ?? "") && UNRELATED_BEAUTY_PAGE.test(ad.brand.category ?? "")) return false;
  if (/^(amazon|alibaba|aliexpress|banggood|ebay|voghion)([\s._-]|$)/i.test(ad.brand.name)) return false;
  if (/\b(blog|diary|journey|clinic|medspa|med spa|news|magazine|guide|ratgeber|tips|tipps)\b/i.test(ad.brand.name)) return false;
  if (categoryId && CATEGORY_CONTENT[categoryId] && !CATEGORY_CONTENT[categoryId].test([ad.brand.name, ad.bodyText, ad.headline, ad.landingUrl].join(" "))) return false;
  return !/(^|\.)(facebook|fb|instagram|tiktok|youtube|amazon|alibaba|aliexpress|linktr|blogspot|wordpress)\./i.test(ad.landingDomain);
}

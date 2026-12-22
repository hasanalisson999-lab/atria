/** Product searches, not a finite list of brand names. Each is searched across several markets. */
export const DISCOVERY_TERMS: Record<string, string[]> = {
  footwear: ["running shoes", "walking shoes", "training shoes", "sneakers", "barefoot shoes", "trail shoes", "sandals", "boots", "recovery shoes", "tennis shoes"],
  apparel: ["activewear", "leggings", "gym shorts", "sports bra", "running clothing", "streetwear", "swimwear", "outdoor clothing", "denim", "t shirts"],
  supplements: ["protein powder", "creatine", "vitamins", "collagen", "electrolytes", "pre workout", "probiotics", "magnesium", "greens powder", "omega 3"],
  skincare: ["acne", "dark spots", "dry skin", "wrinkles", "sensitive skin", "eczema", "rosacea", "hyperpigmentation", "skin barrier", "retinol", "sunscreen", "skin care"],
  makeup: ["foundation makeup", "lipstick", "mascara", "concealer", "blush", "eyeshadow", "lip gloss", "makeup brushes", "setting spray", "brow gel"],
  haircare: ["shampoo", "conditioner", "hair serum", "hair mask", "curly hair", "hair growth", "scalp care", "hair dryer", "hair oil", "hair color"],
  fragrance: ["perfume", "cologne", "eau de parfum", "body mist", "unisex fragrance", "solid perfume", "niche fragrance", "perfume oil", "fragrance discovery set"],
  wellness: ["sleep tracker", "meditation", "sleep mask", "wellness", "red light therapy", "massage gun", "weighted blanket", "earplugs", "stress relief"],
  fitness: ["home gym", "dumbbells", "resistance bands", "treadmill", "exercise bike", "rowing machine", "yoga mat", "weight bench", "fitness tracker"],
  accessories: ["jewelry", "sunglasses", "backpack", "wallet", "handbag", "luggage", "watches", "earrings", "phone case"],
  home: ["bedding", "cookware", "sofa", "rugs", "home decor", "kitchen tools", "mattress", "furniture", "cleaning products", "coffee maker"],
  food: ["healthy snacks", "sparkling water", "coffee", "protein bars", "non alcoholic beer", "meal delivery", "olive oil", "cereal", "energy drink"],
  pets: ["dog food", "cat food", "pet toys", "dog treats", "pet supplements", "dog bed", "cat litter", "pet camera", "dog harness"],
  tech: ["headphones", "wireless earbuds", "smart home", "portable charger", "phone accessories", "keyboards", "speakers", "smartwatch", "projector"],
};
export const DISCOVERY_MARKETS = ["US", "GB", "DE", "FR", "CA", "AU", "NL", "IT", "ES", "ALL"];

export const CATEGORY_PROBLEMS: Record<string, string[]> = {
  skincare: ["Acne", "Dark spots", "Dry skin", "Wrinkles", "Sensitive skin"],
  supplements: ["Low energy", "Gut health", "Sleep", "Recovery", "Focus"],
  haircare: ["Hair loss", "Frizz", "Dandruff", "Damaged hair", "Dry scalp"],
  makeup: ["Coverage", "Long lasting", "Sensitive skin", "Dark circles"],
  fragrance: ["Long lasting", "Sensitive skin", "Natural", "Discovery set"],
  wellness: ["Sleep", "Stress", "Pain relief", "Recovery", "Focus"],
  footwear: ["Foot pain", "Plantar fasciitis", "Wide feet", "Cushioning", "Recovery"],
  apparel: ["Chafing", "Sweat", "Comfort", "Support", "Fit"],
  fitness: ["Back pain", "Recovery", "Strength", "Mobility", "Home workout"],
  accessories: ["Comfort", "Durable", "Travel", "Organization"],
  home: ["Better sleep", "Back pain", "Non toxic", "Small spaces", "Cleaning"],
  food: ["Gut health", "Low sugar", "High protein", "Healthy snacks"],
  pets: ["Anxiety", "Allergies", "Digestion", "Joint health", "Dental"],
  tech: ["Noise cancelling", "Battery life", "Productivity", "Sleep", "Comfort"],
};

export function discoveryQuery(category: string, index: number): { q: string; country: string } | null {
  const terms = DISCOVERY_TERMS[category] ?? [];
  if (index >= terms.length * DISCOVERY_MARKETS.length) return null;
  return { q: terms[index % terms.length]!, country: DISCOVERY_MARKETS[Math.floor(index / terms.length)]! };
}

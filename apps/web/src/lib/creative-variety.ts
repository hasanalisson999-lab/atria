import type { FeedAd } from "@/lib/server/ads";

/**
 * Lossless creative variety interleaver for Discover, Brand Pages, and Tracking Dossiers.
 * Reorders a batch so consecutive tiles vary across:
 *   - visual format / style (Lifestyle, Talking Head, Product Shot, Offer, Demo, etc.)
 *   - media format (video, image, carousel, dynamic)
 *   - campaign / headline cluster (spreads out same-campaign variations across the scroll)
 *   - brand (in multi-brand Discover feeds)
 * Never drops any ad: output.length === input.length always.
 */
export function interleaveCreativeVariety(
  ads: readonly FeedAd[],
  opts: { multiBrand?: boolean } = {},
): FeedAd[] {
  if (ads.length <= 2) return [...ads];
  const multiBrand = opts.multiBrand ?? true;

  type Meta = {
    ad: FeedAd;
    brand: string;
    format: string;
    style: string;
    campaign: string;
    day: string;
  };

  const pool: Meta[] = ads.map((ad) => {
    const headlineStem = (ad.headline || ad.body_text || "")
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, " ")
      .trim()
      .split(/\s+/)
      .slice(0, 4)
      .join(" ");
    const format = ad.format === "video" || ad.video_url ? "video" : ad.format || "image";
    const style = (ad.visual_format || format).toLowerCase();
    return {
      ad,
      brand: ad.brand_id ?? ad.brand_name ?? ad.id,
      format,
      style,
      campaign: headlineStem || (ad.landing_domain ?? "") || ad.id,
      day: (ad.start_date ?? "").slice(0, 10),
    };
  });

  const out: Meta[] = [];
  // Lookahead window keeps O(n * W) fast even on 1,000+ ad pools while preserving rough rank order.
  const WINDOW = 28;

  while (pool.length > 0) {
    const scanLimit = Math.min(pool.length, WINDOW);
    let bestIdx = 0;
    let bestScore = Infinity;

    const r1 = out[out.length - 1];
    const r2 = out[out.length - 2];
    const r3 = out[out.length - 3];
    const r4 = out[out.length - 4];

    for (let i = 0; i < scanLimit; i++) {
      const cand = pool[i]!;
      // Slight preference for earlier items so sort order stays natural while eliminating streaks.
      let penalty = i * 0.45;

      if (multiBrand) {
        if (r1 && cand.brand === r1.brand) penalty += 60;
        if (r2 && cand.brand === r2.brand) penalty += 32;
        if (r3 && cand.brand === r3.brand) penalty += 16;
        if (r4 && cand.brand === r4.brand) penalty += 8;
      }

      // Strongly spread out same-campaign / same-headline clones
      if (r1 && cand.campaign === r1.campaign) penalty += 45;
      if (r2 && cand.campaign === r2.campaign) penalty += 24;
      if (r3 && cand.campaign === r3.campaign) penalty += 12;

      // Interleave visual styles (Lifestyle, Offer, Talking Head, Product Shot, Demo, etc.)
      if (r1 && cand.style === r1.style) penalty += 22;
      if (r2 && cand.style === r2.style) penalty += 10;

      // Interleave media format (video vs image vs carousel) — avoid 3+ of the same format in a row
      if (r1 && cand.format === r1.format) penalty += 10;
      if (r1 && r2 && cand.format === r1.format && cand.format === r2.format) penalty += 26;

      // Mildly spread same-day batch uploads inside single-brand views
      if (!multiBrand && cand.day && r1 && cand.day === r1.day) penalty += 6;

      if (penalty < bestScore) {
        bestScore = penalty;
        bestIdx = i;
        if (penalty === 0) break;
      }
    }

    out.push(pool.splice(bestIdx, 1)[0]!);
  }

  return out.map((m) => m.ad);
}

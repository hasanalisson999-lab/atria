import { CATEGORIES, FALLBACK_PROVIDERS, fetchWithFallback, normName, storeAtriaAds } from "@signal/shared";
import { fromPostgresJs } from "@signal/shared/db";
import { revalidatePath, revalidateTag } from "next/cache";
import { after } from "next/server";
import { officialDomain } from "@/lib/official-brand-domain";
import { scraperAccess } from "@/lib/server/request-access";
import { refreshBrandMetrics } from "@/lib/server/brand-metrics";
import { collectBrandShowcase } from "@/lib/server/brand-showcase";
import { findPages } from "@/lib/server/brand-sync";
import { enrichBrandWebsite } from "@/lib/server/context-preview";
import { getSql, isUnavailable } from "@/lib/server/db";

export const maxDuration = 60;

interface CandidateBrand {
  name: string;
  category: string;
  domain: string | null;
}

/**
 * Rapidly discovers 4–5 fresh challenger/rising brands (not yet in the library) across categories
 * in parallel, pulls their latest real active ads immediately, and enriches their official websites
 * with Context.dev in the background.
 */
export async function POST(req: Request) {
  if (!(await scraperAccess(req))) return Response.json({ error: "Request not allowed" }, { status: 403 });
  const sql = getSql();
  if (isUnavailable(sql)) return Response.json({ error: sql.reason }, { status: 503 });

  const body = (await req.json().catch(() => ({}))) as { category?: string; count?: number };
  const requestedCategory = CATEGORIES.some((c) => c.id === body.category) ? body.category! : null;
  const targetCount = Math.min(Math.max(Number(body.count ?? 5) || 5, 1), 6);

  const existing = await sql<{ name: string; platform_page_id: string }[]>`
    select name, platform_page_id from public.brands`;
  const existingNorms = new Set(existing.map((b) => normName(b.name)));
  const existingPages = new Set(existing.map((b) => b.platform_page_id));

  // Build a fresh diverse pool prioritizing challenger brands not yet in the library.
  const pool: CandidateBrand[] = [];
  if (requestedCategory) {
    const cat = CATEGORIES.find((c) => c.id === requestedCategory)!;
    const challengers = cat.brands.filter((b) => b.tier === "challenger" && !existingNorms.has(normName(b.name)));
    const majors = cat.brands.filter((b) => b.tier !== "challenger" && !existingNorms.has(normName(b.name)));
    for (const b of [...challengers, ...majors]) {
      pool.push({ name: b.name, category: cat.id, domain: officialDomain(b.name) });
    }
  } else {
    // Interleave 1 challenger per distinct category so Discover always surfaces varied brands across niches.
    const catLists = CATEGORIES.map((cat) => ({
      id: cat.id,
      brands: cat.brands.filter((b) => b.tier === "challenger" && !existingNorms.has(normName(b.name))),
    })).filter((c) => c.brands.length > 0);
    // Rotate starting offset by minute/count so every click picks brand-new brands.
    const shift = Math.floor(Date.now() / 60_000) % Math.max(1, catLists.length);
    const ordered = [...catLists.slice(shift), ...catLists.slice(0, shift)];
    for (let round = 0; round < 3 && pool.length < targetCount * 3; round++) {
      for (const c of ordered) {
        const b = c.brands[round];
        if (b) pool.push({ name: b.name, category: c.id, domain: officialDomain(b.name) });
      }
    }
  }

  // Pick a wider batch to resolve in parallel (some brands may not be indexed on Adspo)
  const picks = pool.slice(0, Math.min(pool.length, targetCount + 3));
  if (!picks.length) {
    return Response.json({ ok: true, added: [], totalAds: 0, message: "All rising catalog brands in this category are already in your library." });
  }

  const db = fromPostgresJs(sql);
  const fastOrder = ["adspo", "foreplay", "adyntel", "apish", "scrappa"];
  const fastProviders = FALLBACK_PROVIDERS
    .filter((p) => fastOrder.includes(p.id))
    .sort((a, b) => fastOrder.indexOf(a.id) - fastOrder.indexOf(b.id));

  const addedBrands: { id: string; name: string; category: string; ads: number; domain: string | null }[] = [];
  let reservedSlots = 0;

  await Promise.allSettled(
    picks.map(async (candidate) => {
      if (reservedSlots >= targetCount) return;
      const lookup = await findPages(sql, candidate.name, { fastOnly: true, domain: candidate.domain }).catch(() => null);
      const page = lookup?.pages.find((p) => /^\d{3,25}$/.test(p.page_id) && !existingPages.has(p.page_id));
      if (!page) return;
      const domain = page.domain?.trim().replace(/^www\./i, "").toLowerCase() || candidate.domain || officialDomain(page.name);

      // Fetch first fast batch of real ads (~12-24 creatives) in parallel with other brands.
      const res = await fetchWithFallback(
        db,
        { pageId: page.page_id, brandName: page.name, domain, limit: 18, singlePage: true, deadline: Date.now() + 14_000 },
        { jobId: `fresh-discover:${page.page_id}`, providers: fastProviders },
      ).catch(() => null);
      if (!res?.ads.length) return;
      if (reservedSlots >= targetCount) return;
      reservedSlots++;

      const [brandRow] = await sql<{ id: string }[]>`
        insert into public.brands (platform, platform_page_id, name, logo_url, page_likes, page_category, quality, is_curated, status, category, categories, aliases, website_domain, tier, ads_synced_at)
        values ('meta', ${page.page_id}, ${page.name}, ${page.image}, ${page.likes}, ${page.category}, 'brand', true, 'discovered', ${candidate.category}, ${[candidate.category]}, ${[page.name, candidate.name]}, ${domain}, 'challenger', now())
        on conflict (platform, platform_page_id) do update set
          name = excluded.name,
          logo_url = coalesce(excluded.logo_url, public.brands.logo_url),
          quality = 'brand',
          is_curated = true,
          category = coalesce(public.brands.category, excluded.category),
          categories = array(select distinct unnest(coalesce(public.brands.categories, '{}') || array[${candidate.category}::text])),
          website_domain = coalesce(excluded.website_domain, public.brands.website_domain),
          ads_synced_at = now()
        returning id`;
      if (!brandRow) return;
      const stored = await storeAtriaAds(db, res.ads, { pageId: page.page_id, category: candidate.category });
      const count = stored.inserted + stored.updated;
      if (count > 0) {
        existingPages.add(page.page_id);
        addedBrands.push({ id: brandRow.id, name: page.name, category: candidate.category, ads: count, domain });
      }
    }),
  );

  if (addedBrands.length) {
    await refreshBrandMetrics(true).catch(() => undefined);
    revalidateTag("ad-library", { expire: 0 });
    revalidateTag("brand-directory", { expire: 0 });
    revalidatePath("/discover");
    revalidatePath("/brands", "layout");

    // Proactively enrich every newly discovered brand's official website & product showcase using Context.dev!
    const enrichIds = addedBrands.map((b) => b.id);
    after(async () => {
      await Promise.allSettled(
        enrichIds.map(async (id) => {
          try {
            await collectBrandShowcase(id);
          } catch {
            await enrichBrandWebsite(id).catch(() => undefined);
          }
        }),
      );
      revalidateTag("brand-directory", { expire: 0 });
    });
  }

  const totalAds = addedBrands.reduce((s, b) => s + b.ads, 0);
  return Response.json({
    ok: true,
    added: addedBrands,
    totalAds,
    message: addedBrands.length
      ? `Added ${addedBrands.length} fresh ${addedBrands.length === 1 ? "brand" : "brands"} (${totalAds} ads)`
      : "No new brands could be pulled right now. Try again shortly.",
  });
}

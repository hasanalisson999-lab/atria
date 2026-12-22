import "server-only";
import { createHash } from "node:crypto";
import { availableImage, publicHttps, sameWebsite, savedProduct, type WebsiteReference } from "@/lib/brand-reference";
import { officialDomain } from "@/lib/official-brand-domain";
import { getSql, isUnavailable } from "./db";
import { parseWebsiteReference } from "./website-evidence";
import { contextAccounts, contextCreditLimit, contextDailyLimit, scrapeContextAccounts, type ContextAccount } from "./context-accounts";

type Cached = { evidence?: WebsiteReference; state?: "pending" | "error" | "done" };

export async function readWebsiteReference(id: string): Promise<WebsiteReference | null> {
  const sql = getSql();
  if (isUnavailable(sql)) return null;
  const [row] = await sql<{ result: Cached }[]>`select result from public.search_cache where key = ${"context-preview:" + id}`;
  return row?.result.evidence ?? null;
}

export async function enrichBrandWebsite(id: string, requestedAccount?: 1 | 2): Promise<WebsiteReference> {
  const accounts = contextAccounts(process.env, requestedAccount);
  if (!accounts.length) throw new Error("Context.dev is not configured.");
  const sql = getSql();
  if (isUnavailable(sql)) throw new Error("The library is unavailable.");
  const [brand] = await sql<{ name: string; website_domain: string | null }[]>`
    select name, website_domain from public.brands where id = ${id} and merged_into is null and quality = 'brand'`;
  const domain = brand && officialDomain(brand.name, brand.website_domain);
  if (!domain) throw new Error("This brand needs a verified website first.");
  const key = "context-preview:" + id;
  // Reserve a single billable page visit under a shared lock before starting the external request.
  const cached = await sql.begin(async tx => {
    await tx`select pg_advisory_xact_lock(hashtext('context-preview-budget'))`;
    const [row] = await tx<{ result: Cached; age: number }[]>`
      select result, extract(epoch from (now()-created_at))::int as age from public.search_cache where key = ${key}`;
    if (row?.result.evidence && row.age < 30 * 86400) return row.result.evidence;
    if (row && row.age < 600) throw new Error("This website was requested recently. Try again in a few minutes.");
    await tx`insert into public.search_cache(key,provider,result) values (${key},'context-preview','{"state":"pending"}')
      on conflict (key) do update set result = search_cache.result || '{"state":"pending"}'::jsonb, created_at = now()`;
    return null;
  });
  if (cached) return cached;
  try {
    const links = await sql<{ url: string }[]>`select distinct split_part(a.landing_url,'?',1) as url
      from public.ads a where a.brand_id=${id} and (a.landing_domain=${domain} or a.landing_domain like ${"%." + domain})
      and a.landing_url ~* '/(products?|p|pd)/[^/?]+|/[^/]+[.]html' order by url limit 15`;
    const savedSource = publicHttps(savedProduct(brand!.name)?.source);
    const source = (savedSource && sameWebsite(savedSource, domain) ? savedSource.href : null)
      ?? links.map(row => publicHttps(row.url)).find(u => u && sameWebsite(u, domain))?.href ?? `https://${domain}/`;
    const exhaustionKey = (account: ContextAccount) => `context-exhausted:${account.provider}:${createHash("sha256").update(account.apiKey).digest("hex").slice(0, 12)}`;
    const { payload, account } = await scrapeContextAccounts(accounts, { url: source, formats: { parse: true }, parseParams: { rules: {
        heading: "h1",
        productImage: { selector: '[itemprop="image"], .primary-images img, .product-gallery img, .product-image img, .pdp-primary-image img, [data-testid="product-image"] img', output: "@src" },
        lazyProductImage: { selector: '.primary-images img[data-src], .product-gallery img[data-src], .product-image img[data-src]', output: "@data-src" },
        socialImage: { selector: 'meta[property="og:image"], meta[name="twitter:image"]', output: "@content" },
      } }, timeoutOpts: { milliseconds: 35000, behavior: "return-partial" } }, {
      reserve: account => sql.begin(async tx => {
        await tx`select pg_advisory_xact_lock(hashtext(${'context-budget:' + account.provider}))`;
        const [state] = await tx<{ used: number; exhausted: boolean }[]>`select
          (select coalesce(sum(units),0)::int from public.cost_ledger where provider=${account.provider}
            and created_at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC') as used,
          exists(select 1 from public.search_cache where key=${exhaustionKey(account)}
            and created_at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC') as exhausted`;
        if (state?.exhausted || (state?.used ?? 0) >= contextCreditLimit(account.id)) return false;
        const [reservation] = await tx`insert into public.search_cache(key,provider,result)
          values (${account.id === 1 ? 'context-budget:' : 'context-budget:2:'} || (now() at time zone 'utc')::date,'context-budget','{"requests":1}')
          on conflict(key) do update set result=jsonb_build_object('requests',(search_cache.result->>'requests')::int+1)
          where (search_cache.result->>'requests')::int<${contextDailyLimit()} returning key`;
        return !!reservation;
      }),
      billed: async (account, units) => { await sql`insert into public.cost_ledger(provider,operation,units,usd,meta)
        values (${account.provider},'website-preview',${units},0,${JSON.stringify({ brandId: id, source, account: account.id })}::jsonb)`; },
      exhausted: async account => { await sql`insert into public.search_cache(key,provider,result) values (${exhaustionKey(account)},'context-account','{"exhausted":true}')
        on conflict(key) do update set created_at=now()`; },
    });
    const evidence = parseWebsiteReference(payload, source, domain);
    if (!evidence) throw new Error("The official website did not return usable details.");
    if (evidence.image && !availableImage(evidence.image)) evidence.image = null;
    await sql.begin(async tx => {
      await tx`update public.search_cache set result=${JSON.stringify({ state: "done", evidence, account: account.id })}::jsonb,created_at=now() where key=${key}`;
      await tx`update public.brands set website_domain=${domain} where id=${id}`;
    });
    return evidence;
  } catch (err) {
    await sql`update public.search_cache set result = result || '{"state":"error"}'::jsonb where key=${key}`;
    throw err;
  }
}

export interface LandingPagePreview {
  url: string;
  domain: string;
  path: string;
  title: string | null;
  description: string | null;
  price: string | null;
  image: string | null;
  account: 1 | 2;
  scrapedAt: string;
}

function cleanText(v: unknown, max = 180): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/\s+/g, " ").trim();
  return s.length >= 2 ? s.slice(0, max) : null;
}

function extractPrice(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const m = raw.match(/(?:US|CA|AU)?[$€£]\s?\d{1,4}(?:[.,]\d{2})?/);
  return m ? m[0].replace(/\s+/g, "") : null;
}

function parseLandingPayload(payload: unknown, url: URL, account: 1 | 2): LandingPagePreview {
  const p = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
  const data = (p.data && typeof p.data === "object" ? p.data : p) as Record<string, unknown>;
  const meta = (data.metadata && typeof data.metadata === "object" ? data.metadata : p.metadata && typeof p.metadata === "object" ? p.metadata : {}) as Record<string, unknown>;
  const parsed = (data.parse && typeof data.parse === "object" ? data.parse : data.parsed && typeof data.parsed === "object" ? data.parsed : p.parse && typeof p.parse === "object" ? p.parse : {}) as Record<string, unknown>;

  const title =
    cleanText(parsed.heading, 120) ??
    cleanText(meta.title, 120) ??
    cleanText(meta.ogTitle, 120) ??
    cleanText(data.title, 120);
  const description =
    cleanText(meta.description, 220) ??
    cleanText(meta.ogDescription, 220) ??
    cleanText(parsed.metaDescription, 220);
  const rawImg =
    cleanText(parsed.productImage, 500) ??
    cleanText(parsed.socialImage, 500) ??
    cleanText(meta.ogImage, 500) ??
    cleanText(meta.image, 500);
  let image: string | null = null;
  if (rawImg) {
    try {
      const resolved = new URL(rawImg, url.href).href;
      if (availableImage(resolved)) image = resolved;
    } catch {
      image = null;
    }
  }
  const price =
    extractPrice(parsed.price) ??
    extractPrice(parsed.heading) ??
    extractPrice(description);

  const cleanPath = url.pathname === "/" ? "" : url.pathname.replace(/\/+$/, "").slice(0, 80);
  return {
    url: url.href,
    domain: url.hostname.replace(/^www\./i, ""),
    path: cleanPath,
    title,
    description,
    price,
    image,
    account,
    scrapedAt: new Date().toISOString(),
  };
}

export async function readLandingPagePreview(rawUrl: string): Promise<LandingPagePreview | null> {
  const safe = publicHttps(rawUrl);
  if (!safe) return null;
  const sql = getSql();
  if (isUnavailable(sql)) return null;
  const cleanUrl = `${safe.origin}${safe.pathname}`;
  const key = "context-landing:" + createHash("sha256").update(cleanUrl).digest("hex").slice(0, 24);
  const [row] = await sql<{ result: { preview?: LandingPagePreview } }[]>`
    select result from public.search_cache where key = ${key} and created_at > now() - interval '30 days'`;
  return row?.result?.preview ?? null;
}

/** Scrape an ad's landing page via Context.dev (auto-failover across Account 1 & 2, 30-day cached). */
export async function scrapeLandingPageWithContext(rawUrl: string, adId?: string): Promise<LandingPagePreview> {
  const safe = publicHttps(rawUrl);
  if (!safe) throw new Error("This ad does not have a valid public landing URL.");
  const accounts = contextAccounts(process.env);
  if (!accounts.length) throw new Error("Context.dev is not configured.");
  const sql = getSql();
  if (isUnavailable(sql)) throw new Error("The library is unavailable.");

  const cleanUrl = `${safe.origin}${safe.pathname}`;
  const key = "context-landing:" + createHash("sha256").update(cleanUrl).digest("hex").slice(0, 24);
  const existing = await readLandingPagePreview(cleanUrl);
  if (existing) return existing;

  const exhaustionKey = (account: ContextAccount) =>
    `context-exhausted:${account.provider}:${createHash("sha256").update(account.apiKey).digest("hex").slice(0, 12)}`;

  const { payload, account } = await scrapeContextAccounts(
    accounts,
    {
      url: cleanUrl,
      formats: { parse: true },
      parseParams: {
        rules: {
          heading: "h1",
          metaDescription: { selector: 'meta[name="description"], meta[property="og:description"]', output: "@content" },
          price: '[itemprop="price"], .price, .product-price, [data-product-price], [class*="price"]',
          productImage: {
            selector: '[itemprop="image"], .primary-images img, .product-gallery img, .product-image img, [data-testid="product-image"] img',
            output: "@src",
          },
          socialImage: { selector: 'meta[property="og:image"], meta[name="twitter:image"]', output: "@content" },
        },
      },
      timeoutOpts: { milliseconds: 22_000, behavior: "return-partial" },
    },
    {
      deadline: Date.now() + 26_000,
      reserve: (acc) =>
        sql.begin(async (tx) => {
          await tx`select pg_advisory_xact_lock(hashtext(${"context-budget:" + acc.provider}))`;
          const [state] = await tx<{ used: number; exhausted: boolean }[]>`select
            (select coalesce(sum(units),0)::int from public.cost_ledger where provider=${acc.provider}
              and created_at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC') as used,
            exists(select 1 from public.search_cache where key=${exhaustionKey(acc)}
              and created_at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC') as exhausted`;
          if (state?.exhausted || (state?.used ?? 0) >= contextCreditLimit(acc.id)) return false;
          const [reservation] = await tx`insert into public.search_cache(key,provider,result)
            values (${acc.id === 1 ? "context-budget:" : "context-budget:2:"} || (now() at time zone 'utc')::date,'context-budget','{"requests":1}')
            on conflict(key) do update set result=jsonb_build_object('requests',(search_cache.result->>'requests')::int+1)
            where (search_cache.result->>'requests')::int<${contextDailyLimit()} returning key`;
          return !!reservation;
        }),
      billed: async (acc, units) => {
        await sql`insert into public.cost_ledger(provider,operation,units,usd,meta)
          values (${acc.provider},'landing-preview',${units},0,${JSON.stringify({ adId: adId ?? null, url: cleanUrl, account: acc.id })}::jsonb)`;
      },
      exhausted: async (acc) => {
        await sql`insert into public.search_cache(key,provider,result) values (${exhaustionKey(acc)},'context-account','{"exhausted":true}')
          on conflict(key) do update set created_at=now()`;
      },
    },
  );

  const preview = parseLandingPayload(payload, safe, account.id);
  await sql`insert into public.search_cache(key,provider,result) values (${key},'context-landing',${JSON.stringify({ preview })}::jsonb)
    on conflict(key) do update set result=excluded.result,created_at=now()`;
  return preview;
}

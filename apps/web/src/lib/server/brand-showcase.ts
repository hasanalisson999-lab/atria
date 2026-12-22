import "server-only";
import { createHash } from "node:crypto";
import { officialDomain } from "@/lib/official-brand-domain";
import { savedProduct, publicHttps, sameWebsite, productIdentity, readableProductTitle, type BrandShowcase } from "@/lib/brand-reference";
import { contextAccounts, contextCreditLimit, contextDailyLimit, scrapeContextAccounts, type ContextAccount } from "./context-accounts";
import { getSql, isUnavailable } from "./db";
import { parseBrandShowcase } from "./website-evidence";
import { readPublicProducts } from "./public-products";
import { findOfficialProductPages } from "./product-pages";
import { PRODUCT_CATALOGS } from "../brand-product-catalogs";

export async function collectBrandShowcase(id: string, requestedAccount?: 1 | 2): Promise<BrandShowcase> {
  const sql = getSql();
  if (isUnavailable(sql)) throw new Error("The library is unavailable.");
  const accounts = contextAccounts(process.env, requestedAccount);
  if (!accounts.length) throw new Error("Context.dev is not configured.");
  const [brand] = await sql<{ name: string; website_domain: string | null }[]>`select name,website_domain from public.brands where id=${id} and quality='brand' and merged_into is null`;
  if (!brand) throw new Error("Brand not found.");
  const key = 'brand-showcase:' + id;
  const [existing] = await sql<{ result: BrandShowcase }[]>`select result from public.search_cache where key=${key} and created_at>now()-interval '30 days'`;
  const domains = await sql<{ domain: string }[]>`select landing_domain as domain from public.ads where brand_id=${id} and landing_domain is not null group by landing_domain order by count(*) desc limit 15`;
  const domain = officialDomain(brand.name, brand.website_domain) ?? domains.map(row => officialDomain(brand.name,row.domain)).find(Boolean);
  if (!domain) throw new Error("This brand needs a verified website first.");
  if (existing?.result.products?.length >= 3 && existing.result.products.every(item=>readableProductTitle(item.title) && sameWebsite(new URL(item.source),domain) && !/\/shop\/(?:mens|womens)\/shoes\/?$/.test(new URL(item.source).pathname)) && new Set(existing.result.products.map(item => productIdentity(item.source))).size >= 3) return existing.result;
  const [claim] = await sql`insert into public.search_cache as c(key,provider,result) values (${'showcase-lock:' + id},'context','{}')
    on conflict(key) do update set created_at=now() where c.created_at<now()-interval '3 minutes' returning key`;
  if (!claim) throw new Error("Products are already being refreshed.");
  try {
    const collectionDeadline=Date.now()+100_000;
    let publicCatalog=await readPublicProducts(domain);
    const discovered = publicCatalog && publicCatalog.products.length >= 3 ? null : await findOfficialProductPages(domain);
    if (discovered?.showcase) publicCatalog = { ...discovered.showcase, products: [...(publicCatalog?.products ?? []), ...discovered.showcase.products] };
    if(publicCatalog&&publicCatalog.products.length>=3){
      await sql`insert into public.search_cache(key,provider,result) values (${key},'official-products',${JSON.stringify(publicCatalog)}::jsonb)
        on conflict(key) do update set result=excluded.result,created_at=now()`;
      await sql`update public.brands set website_domain=${domain} where id=${id}`;
      return publicCatalog;
    }
    const request = async (url: string) => scrapeContextAccounts(accounts, { url, formats: { parse: true }, parseParams: { rules: {
      heading:'h1',
      productImage:{selector:'[itemprop="image"], .primary-images img, .product-gallery img, .product-image img, img.product-image, #product-image, [data-testid="product-image"] img',output:'@src'},
      products: { selector: '.product-card, .product-tile, .product-item, [data-product-card], .card-wrapper, [class*="productCard"], .facets-item-cell-grid, .product-grid__item, .product', type: 'list', output: {
        title: 'h3, h2, [itemprop="name"], .product-title, .product-card__title, .product-name, .pdp-link', source: 'a@href', image: 'img@src', lazyImage: 'img@data-src', imageTitle: 'img@alt',
      } },
    } }, timeoutOpts: { milliseconds: 35000, behavior: 'return-partial' } }, {
      deadline: collectionDeadline,
      reserve: account => sql.begin(async tx => {
        await tx`select pg_advisory_xact_lock(hashtext(${'context-budget:' + account.provider}))`;
        const [usage] = await tx<{ used: number; exhausted: boolean }[]>`select
          (select coalesce(sum(units),0)::int from public.cost_ledger where provider=${account.provider} and created_at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC') as used,
          exists(select 1 from public.search_cache where key=${exhaustionKey(account)} and created_at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC') as exhausted`;
        if (usage?.exhausted || (usage?.used ?? 0)>=contextCreditLimit(account.id)) return false;
        const [reservation] = await tx`insert into public.search_cache(key,provider,result) values (${account.id===1?'context-budget:':'context-budget:2:'} || (now() at time zone 'utc')::date,'context-budget','{"requests":1}')
          on conflict(key) do update set result=jsonb_build_object('requests',(search_cache.result->>'requests')::int+1)
          where (search_cache.result->>'requests')::int<${contextDailyLimit()} returning key`;
        return !!reservation;
      }),
      billed: async (account, units) => { await sql`insert into public.cost_ledger(provider,operation,units,usd,meta) values (${account.provider},'product-showcase',${units},0,${JSON.stringify({brandId:id,source:url})}::jsonb)`; },
      exhausted: async account => { await sql`insert into public.search_cache(key,provider,result) values (${exhaustionKey(account)},'context-account','{"exhausted":true}') on conflict(key) do update set created_at=now()`; },
    });
    const exhaustionKey = (account: ContextAccount) => `context-exhausted:${account.provider}:${createHash('sha256').update(account.apiKey).digest('hex').slice(0,12)}`;
    const result: BrandShowcase = publicCatalog??{ source: `https://${domain}/`, products: [] };
    const failures:string[]=[];
    const links = await sql<{ source: string }[]>`select distinct split_part(landing_url,'?',1) as source from public.ads where brand_id=${id}
      and (landing_domain=${domain} or landing_domain like ${'%.' + domain}) and landing_url ~* '/(products?|pd|p|t)/[^/]+|[.]html' order by source limit 8`;
    const saved = savedProduct(brand.name);
    for (const source of [...(PRODUCT_CATALOGS[domain] ?? []), ...(discovered?.links ?? []).slice(0,3), `https://${domain}/`, (saved?.kind==='product' ? saved.source : null) ?? links[0]?.source,links[1]?.source].filter((value): value is string => !!value).slice(0,5)) {
      const safe = publicHttps(source);
      if (!safe || !sameWebsite(safe, domain) || result.products.length >= 6) continue;
      if(Date.now()+5000>=collectionDeadline)break;
      try {
        const { payload } = await request(safe.href);
        const gallery = parseBrandShowcase(payload, safe.href, domain);
        if (!gallery) continue;
        result.description ??= gallery.description;
        result.logo ??= gallery.logo;
        for (const product of gallery.products) if (!result.products.some(item => item.image===product.image || productIdentity(item.source)===productIdentity(product.source) || item.title===product.title)) result.products.push(product);
      } catch (error) { if (error instanceof Error) { failures.push(error.message); if(/allowance|not configured/.test(error.message))throw error; } }
    }
    if (!result.products.length) throw new Error(failures[0]??"The official website did not return verified products.");
    result.products = result.products.slice(0,12);
    await sql`insert into public.search_cache(key,provider,result) values (${key},'context',${JSON.stringify(result)}::jsonb)
      on conflict(key) do update set result=excluded.result,created_at=now()`;
    await sql`update public.brands set website_domain=${domain} where id=${id}`;
    return result;
  } finally { await sql`delete from public.search_cache where key=${'showcase-lock:' + id}`; }
}

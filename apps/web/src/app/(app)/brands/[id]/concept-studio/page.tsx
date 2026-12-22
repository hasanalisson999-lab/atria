import { ArrowUpRight, BadgeCheck, CalendarClock, Clock3, Film, Layers, Megaphone, Package, Quote, UsersRound } from "lucide-react";
import { creatorSearchScope } from "@signal/shared";
import Link from "next/link";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BrandAvatar } from "@/components/brand-avatar";
import { AdGrid } from "@/components/feed/ad-grid";
import { EmptyState, ErrorState, SkeletonBlock } from "@/components/states";
import { WebsiteAddress } from "@/components/website-address";
import { getBrand, getBrandAdCounts, getFeed } from "@/lib/server/ads";
import { getBrandProfile, type BrandProfile, type Counted } from "@/lib/server/brand-profile";
import { PreviewActions } from "./preview-actions";
import { BrandAds } from "./preview-ads";
import { ProfileTabs } from "./preview-tabs";
import { HookExplorer } from "./studio-hooks";
import { CreatorSearch } from "./studio-creators";
import { DisplayNumber } from "./display-number";
import "./preview.css";

export const metadata = { title: "Brand profile · Studio concept", robots: { index: false, follow: false } };
const fmt = (n: number) => Intl.NumberFormat("en").format(n);
function Chapter({ index, title, copy, children }: { index: string; title: string; copy?: string; children?: React.ReactNode }) {
  return <div className="studio-chapter"><div className="studio-chapter-main"><span className="studio-index">SECTION {index}</span><h2>{title}</h2>{copy && <p>{copy}</p>}</div>{children && <div className="studio-chapter-extra">{children}</div>}</div>;
}
function Panel({ title, hint, children, className = "" }: { title: string; hint?: string; children: React.ReactNode; className?: string }) {
  return <section className={"studio-panel " + className}><header><h3>{title}</h3>{hint && <p>{hint}</p>}</header>{children}</section>;
}
function NoData({ children }: { children: React.ReactNode }) { return <p className="studio-no-data">{children}</p>; }
function CapsuleBars({ items, unit = "" }: { items: Counted[]; unit?: string }) {
  const max = Math.max(1, ...items.map(i => i.n));
  if (!items.length) return <NoData>Not enough data yet.</NoData>;
  return <ul className="studio-rank-bars">{items.map((item, i) => <li key={item.label}>
    <span className="studio-rank-index"><DisplayNumber value={String(i+1).padStart(2,"0")} size="mini"/></span>
    <div><div className="studio-rank-name"><span>{item.label}</span><strong><DisplayNumber value={item.n} size="mini"/>{unit}</strong></div><div className="studio-rank-track"><i data-rank={i} style={{ width: Math.min(100, item.n / max * 100) + "%" }} /></div></div>
  </li>)}</ul>;
}
function Cadence({ data }: { data: BrandProfile["cadence"] }) {
  const max = Math.max(1, ...data.map(d => d.n));
  const total = data.reduce((a, d) => a + d.n, 0);
  if (!data.length) return <NoData>Not enough launch history yet.</NoData>;
  return <div className="studio-cadence">
    <strong><DisplayNumber value={total} size="medium" compact/><span> launches recorded</span></strong>
    <div className="studio-capsule-chart" aria-label="Weekly new creatives">{data.map((d, i) => <div key={d.week} title={new Date(d.week).toLocaleDateString("en-GB") + ": " + d.n + " creatives"}><span data-peak={d.n === max} data-recent={i >= data.length - 4} style={{ height: Math.max(3, d.n / max * 100) + "%" }} /></div>)}</div>
    <div className="studio-chart-foot"><span>{new Date(data[0]!.week).toLocaleDateString("en-GB", { month: "short", year: "numeric" })}</span><span><i /> All weeks <i /> Recent <i /> Peak</span><span>This week</span></div>
  </div>;
}
function story(name: string, p: BrandProfile, month: number) {
  const format = p.formats[0];
  return name + " is running " + fmt(p.active) + " active creatives. " + (month ? fmt(month) + " were launched in the last four weeks. " : "") + (format ? "The leading format is " + format.label.toLowerCase() + ". " : "") + (p.offers[0] ? "Its most repeated offer is " + p.offers[0].label.toLowerCase() + "." : "");
}
async function Body({ params }: { params: Promise<{id:string}> }) {
  await connection();
  const { id } = await params;
  const brand = await getBrand(id);
  if (!brand.ok) return <ErrorState reason={brand.reason}/>;
  if (!brand.data) return <ErrorState title="Brand not found" reason="It may have been removed." />;
  const b = brand.data;
  const [profileR, feed, winnerR, counts] = await Promise.all([
    getBrandProfile(b.id, b.name),
    getFeed({niche:"everything", brandId:id, sort:"newest",limit:60}),
    getFeed({niche:"everything",brandId:id, sort:"longest",active:true,limit:10}),
    getBrandAdCounts(b.id),
  ]);
  const p = profileR.ok ? profileR.data : null;
  const winners = winnerR.ok ? winnerR.data.ads : [];
  const newThisMonth = p?.cadence.slice(-4).reduce((a,d)=>a+d.n,0) ?? 0;
  const all = counts?.all ?? p?.creatives ?? b.ads;
  const active = p?.active ?? b.active_ads;
  const cadence = p?.cadence.slice(-8) ?? [];
  const maxRecent = Math.max(1,...cadence.map(d=>d.n));
  const insights = p ? [
    {k:"Dominant message",v:p.hooks[0]?.text ?? "No hooks observed",s:p.hooks[0] ? p.hooks[0].maxDays + " days running" : ""},
    {k:"Offer",v:p.offers[0]?.label ?? "No explicit offers",s:p.offers[0] ? fmt(p.offers[0].n) + " creatives" : ""},
    {k:"Call to action",v:p.ctas[0]?.label ?? "Not detected",s:p.ctas[0] ? fmt(p.ctas[0].n) + " creatives" : ""},
    {k:"Leading format",v:p.formats[0]?.label ?? "Not detected",s:p.formats[0] ? Math.round(p.formats[0].n / Math.max(1,p.creatives)*100) + "% of creatives" : ""},
    {k:"Market reach",v:p.countries.slice(0,4).map(c=>c.label).join(" · ") || "Not recorded",s:p.countries.length + " markets seen"},
    {k:"Copy style",v:p.copy.avgWords + " words on average",s:p.copy.shortShare + "% short · " + p.copy.longShare + "% long-form"},
    {k:"Emoji in copy",v:p.copy.emojiShare + "%",s:p.copy.questionShare + "% open with a question"},
    {k:"Price range",v:p.prices ? p.prices.currency + p.prices.min + " – " + p.prices.currency + p.prices.max : "Not shown",s:p.prices ? "Median " + p.prices.currency + p.prices.median : ""},
  ] : [];
  return <div className="studio-preview">
    <div className="studio-topline"><Link href="/brands">← Brands</Link><span>BRAND INTELLIGENCE / 03</span><span className="studio-preview-tag">Studio edition · local preview</span></div>
    <header className="studio-cover">
      <div className="studio-identity">
        <div className="studio-identity-top"><BrandAvatar name={b.name} src={b.logo_url} fallbackSrc={b.logo_small} domain={b.domain} className="studio-avatar size-14 sm:size-16"/><BadgeCheck className="size-4" /></div>
        <div className="studio-field-label">The brand file</div>
        <h1>{b.name}<span>.</span></h1>
        <div className="studio-profile-meta">
          {b.category && <span className="capitalize">{b.category}</span>}{b.domain && <WebsiteAddress domain={b.domain} variant="inline" />}
          {!!b.page_likes && <span><UsersRound className="size-3.5" /><DisplayNumber value={b.page_likes} size="mini" compact/> followers</span>}
          {b.pages > 1 && <span>{b.pages} regional pages</span>}
        </div>
        <div className="studio-cover-footer"><PreviewActions status={b.status}/>{b.ads_synced_at && <span>Updated {new Date(b.ads_synced_at).toLocaleDateString("en-GB",{day:"numeric",month:"short"})}</span>}</div>
      </div>
      <div className="studio-metric-board" aria-label="Advertising at a glance">
        <section className="studio-metric studio-metric-dark"><div><Layers className="size-4"/><span>Unique creatives</span><ArrowUpRight className="size-3.5 studio-arrow"/></div><DisplayNumber value={all} compact/><p>{fmt(all)} across platforms</p></section>
        <section className="studio-metric studio-metric-lilac"><div><Megaphone className="size-4"/><span>Active now</span></div><strong><DisplayNumber value={active} compact/></strong><div className="studio-active-meter"><i style={{width:Math.min(100, active / Math.max(1,all)*100)+"%"}} /></div><p>{Math.round(active / Math.max(1, all)*100)}% of unique creatives</p></section>
        <section className="studio-metric studio-metric-coral"><div><CalendarClock className="size-4"/><span>New · 4 weeks</span></div><strong><DisplayNumber value={newThisMonth} compact/></strong><div className="studio-sparkline" aria-label="Eight-week creative history">{cadence.map(d=><i key={d.week} title={d.n+" creatives"} style={{height:Math.max(7,d.n/maxRecent*100)+"%"}}/>)}</div><p>New launches recorded</p></section>
        <section className="studio-metric studio-metric-white"><div><Clock3 className="size-4"/><span>Longest running</span></div><strong><DisplayNumber value={b.longest_days ?? 0}/><small>days</small></strong><p>Longest observed runtime</p></section>
      </div>
    </header>
    {!p ? <ErrorState reason={profileR.ok ? "" : profileR.reason}/> : <ProfileTabs tabs={[
      {id:"ads",label:"Creatives",count:all,content:feed.ok && feed.data.ads.length ? <BrandAds key={b.id} ads={feed.data.ads} brandId={b.id} total={feed.data.total} counts={counts}/> : <EmptyState icon={Megaphone} title="No cached creatives" description="This preview does not start ad collection."/>},
      {id:"overview",label:"Creative insights",content:<div className="studio-stack">
        <Chapter index="02" title="The creative strategy." copy="What the library reveals about launch rhythm, formats, and the brand’s playbook."/>
        <div className="studio-story-grid"><div className="studio-story"><span>THE SIGNAL</span><h3>{story(b.name,p,newThisMonth)}</h3><span className="studio-story-foot">Observed library activity · no inferred spend</span></div><Panel title="Launch rhythm" hint="Unique creatives per week"><Cadence data={p.cadence}/></Panel></div>
        <div className="studio-insight-grid"><Panel title="How long ads run" hint="Distribution of observed runtimes" className="studio-panel-lilac"><CapsuleBars items={p.longevity}/></Panel><Panel title="Formats that lead" hint="Counted unique creatives"><CapsuleBars items={p.formats}/></Panel></div>
        <div className="studio-insight-cells">{insights.map((x,i)=><div key={x.k} data-accent={i}><span>{x.k}</span><strong>{/^[0-9.]+%$/.test(x.v) ? <DisplayNumber value={x.v} size="medium"/> : x.v}</strong>{x.s && <small>{x.s}</small>}</div>)}</div>
        <Panel title="Proven winners" hint="Active, longest running" className="studio-winners">{winners.length ? <AdGrid ads={winners} layout="row"/> : <NoData>No active ads right now.</NoData>}</Panel>
      </div>},
      {id:"hooks",label:"Hooks",count:p.hooks.length,content:<div className="studio-stack">
        <Chapter index="03" title="Words that stop the scroll." copy={p.hooks.length+" opening lines ranked by observed lifespan. "+(p.analyzed ? p.analyzed+" ads analyzed with AI." : "Opening ads adds AI-detected hooks.")}>
          {counts.video > 0 && <Link href={"/brands/"+b.id+"/concept-studio?tab=ads&format=video"} className="bp-secondary"><Film className="size-4"/> Videos only <span>{counts.video}</span></Link>}
        </Chapter>
        {p.hooks.length ? <HookExplorer hooks={p.hooks} brandId={b.id} brandName={b.name}/> : <EmptyState icon={Quote} title="No hooks yet" description="Hooks appear once the brand’s ads are collected."/>}
      </div>},
      {id:"messaging",label:"Messaging",content:<div className="studio-stack">
        <Chapter index="04" title="The brand’s vocabulary." copy="Recurring language, copy length and calls to action distilled from the ad library."/>
        <div className="studio-story-grid"><div className="studio-message-hero"><span>MOST REPEATED HEADLINE</span><h3>{p.headlines[0] ? "“"+p.headlines[0].label+"”" : "No repeated headline observed."}</h3><small>{p.headlines[0] ? fmt(p.headlines[0].n) + " creatives" : "Waiting on more copy"}</small></div><Panel title="Copy fingerprint" hint="Observed across unique creatives"><div className="studio-copy-stats">{[{label:"Words avg.",v:p.copy.avgWords},{label:"Short copy",v:p.copy.shortShare+"%"},{label:"Emoji usage",v:p.copy.emojiShare+"%"},{label:"Question-led",v:p.copy.questionShare+"%"}].map(x=><div key={x.label}><strong><DisplayNumber value={x.v} size="medium"/></strong><span>{x.label}</span></div>)}</div></Panel></div>
        <Panel title="Words they repeat" hint="Frequency in ad copy">{p.keywords.length ? <div className="studio-tag-cloud">{p.keywords.map((k,i)=><span key={k.label} data-leading={i<3}>{k.label}<b><DisplayNumber value={k.n} size="mini"/></b></span>)}</div> : <NoData>Not enough copy yet.</NoData>}</Panel>
        <div className="studio-insight-grid"><Panel title="Signature phrases"><CapsuleBars items={p.phrases.slice(0,12)}/></Panel><Panel title="Headlines"><CapsuleBars items={p.headlines.slice(0,14)}/></Panel></div>
        {(p.aiAngles.length>0 || p.aiAudiences.length>0) && <div className="studio-insight-grid"><Panel title="AI-detected angles"><CapsuleBars items={p.aiAngles}/></Panel><Panel title="AI-detected audiences" className="studio-panel-lilac"><CapsuleBars items={p.aiAudiences}/></Panel></div>}
      </div>},
      {id:"offers",label:"Offers & pricing",count:p.offers.length,content:<div className="studio-stack">
        <Chapter index="05" title="The commercial playbook." copy="Offers, price points and sale mechanics, grounded in observed ad copy and product cards."/>
        <div className="studio-offer-top"><div className="studio-price-hero"><span>PRICE RANGE</span>{p.prices ? <><div className="studio-price-value"><DisplayNumber value={p.prices.currency+String(p.prices.min)} size="medium"/><span>–</span><DisplayNumber value={p.prices.currency+String(p.prices.max)} size="medium"/></div><span>Median {p.prices.currency}{p.prices.median} · {p.prices.count} prices detected</span></>:<><strong>Not shown</strong><span>No prices found in sampled ads.</span></>}</div><Panel title="Discount levels" hint="Percentage discounts mentioned">{p.discounts.length ? <div className="studio-discounts">{p.discounts.map(d=><div key={d}><strong><DisplayNumber value={String(d)+"%"} size="medium"/></strong><span>off</span></div>)}</div>:<NoData>No percentage discounts used.</NoData>}</Panel></div>
        <Panel title="Offer patterns" hint="Share of unique creatives">
          {p.offers.length ? <div className="studio-offer-grid">{p.offers.map((o,i)=><article key={o.label}><div className="studio-offer-n"><span>{String(i+1).padStart(2,"0")}</span><strong><DisplayNumber value={String(Math.round(o.n/Math.max(1,p.creatives)*100))+"%"} size="medium"/></strong></div><h4>{o.label}</h4><div className="studio-rank-track"><i style={{width:Math.min(100,o.n/Math.max(1,p.creatives)*100)+"%"}} /></div><small><DisplayNumber value={o.n} size="mini"/> creatives</small>{o.examples.slice(0,2).map((e,j)=><blockquote key={o.label + "-" + j}>“{e}”</blockquote>)}</article>)}</div>:<NoData>No explicit offers detected.</NoData>}
        </Panel>
      </div>},
      {id:"products",label:"Products",count:p.products.length,content:<div className="studio-stack">
        <Chapter index="06" title="What they’re selling." copy="Products surfaced in catalog and product-card ads. Ranked by observed creative mentions."><span className="studio-count-chip"><Package className="size-4"/><DisplayNumber value={p.products.length} size="small"/> products</span></Chapter>
        {p.products.length ? <div className="studio-product-grid">{p.products.map((pr,i)=><a key={pr.title} href={pr.link ?? undefined} target={pr.link?"_blank":undefined} rel="noreferrer noopener" className="studio-product"><div className="studio-product-image"><span><DisplayNumber value={String(i+1).padStart(2,"0")} size="mini"/></span>{pr.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={pr.image} alt="" referrerPolicy="no-referrer" loading="lazy"/>):<Package className="size-12 opacity-25"/>}</div><div className="studio-product-meta"><div><span className="studio-product-price">{pr.price ?? "Price not shown"}</span><h3>{pr.title}</h3></div>{pr.link && <ArrowUpRight className="size-4 shrink-0"/>}</div><div className="studio-product-count">Featured in <DisplayNumber value={pr.ads} size="mini"/> ad{pr.ads===1?"":"s"}</div></a>)}</div> : <EmptyState icon={Package} title="No product cards" description="This brand’s ads don't use catalog or product cards."/>}
      </div>},
      {id:"landing",label:"Landing pages",count:p.landingPages.length,content:<div className="studio-stack">
        <Chapter index="07" title="Follow the click." copy="Where the brand sends people after they see a creative."/>
        <div className="studio-destination-hero"><span>TOP DESTINATION</span>{p.landingPages[0] ? <><h3>{p.landingPages[0].label}</h3><div><strong><DisplayNumber value={p.landingPages[0].n} size="medium"/> creatives</strong><WebsiteAddress domain={p.landingPages[0].label} variant="inline" showPath/></div></>:<h3>No destinations observed yet.</h3>}</div>
        <Panel title="Destination index" hint={p.landingPages.length+" unique pages"}>
          {p.landingPages.length ? <div className="studio-dest-table"><div className="studio-dest-head"><span>Rank / destination</span><span>Relative activity</span><span>Creatives</span></div>{p.landingPages.map((l,i)=><div className="studio-dest-row" key={l.label}><span className="studio-dest-label"><b><DisplayNumber value={String(i+1).padStart(2,"0")} size="mini"/></b><WebsiteAddress domain={l.label} variant="inline" showPath/></span><div className="studio-rank-track"><i data-rank={i} style={{width:Math.min(100,l.n/Math.max(1,p.landingPages[0]!.n)*100)+"%"}}/></div><strong><DisplayNumber value={l.n} size="small"/></strong></div>)}</div>:<NoData>No destinations in the ad copy.</NoData>}
        </Panel><Panel title="Top domains"><CapsuleBars items={p.domains}/></Panel>
      </div>},
      {id:"creators",label:"Creators",content:<div className="studio-stack"><Chapter index="08" title="People behind the content." copy="Search for brand and product mentions on creator platforms. This local preview searches only when you choose."/><CreatorSearch brand={b.name} domain={b.domain} scope={creatorSearchScope(b.name,b.category)}/></div>},
    ]}/>}
  </div>;
}
export default function BrandStudioPage({params}: {params:Promise<{id:string}>}) {
  if(process.env.NODE_ENV==="production") notFound();
  return <Suspense fallback={<div className="flex flex-col gap-5"><SkeletonBlock className="h-52 rounded-[24px]"/><SkeletonBlock className="h-14 rounded-[18px]"/><SkeletonBlock className="h-96 rounded-[24px]"/></div>}><Body params={params}/></Suspense>;
}

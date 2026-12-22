/* eslint-disable @next/next/no-img-element */
import { Activity, ArrowUpRight, BadgeCheck, CalendarClock, ChevronRight, Clock3, Film, Flame, Globe, Layers, Megaphone, MousePointerClick, Package, Quote, Sparkles, Tag, UsersRound, Zap } from "lucide-react";
import { creatorSearchScope } from "@signal/shared";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AnimatedNumber } from "@/components/animated-number";
import { BrandAvatar } from "@/components/brand-avatar";
import { AdGrid } from "@/components/feed/ad-grid";
import { ErrorState, EmptyState } from "@/components/states";
import { WebsiteAddress } from "@/components/website-address";
import { getBrand, getBrandAdCounts, getFeed } from "@/lib/server/ads";
import { getBrandProfile, type BrandProfile, type Counted } from "@/lib/server/brand-profile";
import { PreviewActions } from "./preview-actions";
import { BrandAds } from "./preview-ads";
import { ProfileTabs } from "./preview-tabs";
import { GlassHooks } from "./glass-hooks";
import { CreatorSearch } from "./creator-search";
import "./preview.css";

export const metadata = { title: "Brand profile · Aurora concept", robots: { index: false, follow: false } };
const compact = (n: number) => Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const pct = (n: number, d: number) => Math.round(n / Math.max(1, d) * 100);
const fmtDate = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function Intro({ eyebrow, title, description, aside }: { eyebrow: string; title: string; description: string; aside?: React.ReactNode }) {
  return <div className="gl-intro"><div><p className="gl-kicker">{eyebrow}</p><h2>{title}</h2><p>{description}</p></div>{aside && <div className="gl-intro-extra">{aside}</div>}</div>;
}
function Panel({ title, icon: Icon, hint, children, className = "" }: { title: string; icon: React.ElementType; hint?: string; children: React.ReactNode; className?: string }) {
  return <section className={"gl-panel "+className}><div className="gl-panel-head"><div className="gl-panel-icon"><Icon size={17} /></div><div><h3>{title}</h3>{hint && <p>{hint}</p>}</div></div>{children}</section>;
}
function Ranked({ items, unit = "ads" }: { items: Counted[]; unit?: string }) {
  const max = Math.max(1,...items.map(x=>x.n));
  return items.length ? <ol className="gl-ranked">{items.map((x,i)=><li key={x.label}><span className="gl-rank">{(i+1).toString().padStart(2,"0")}</span><div className="gl-rank-main"><span>{x.label}</span><div className="gl-rail"><i style={{width: pct(x.n,max)+"%"}} /></div></div><b>{x.n.toLocaleString()} <small>{unit}</small></b></li>)}</ol> : <p className="gl-muted">Not enough data yet.</p>;
}
function Cadence({ data }: { data: BrandProfile["cadence"] }) {
  const max = Math.max(1,...data.map(x=>x.n)); const sum = data.reduce((a,x)=>a+x.n,0);
  return <><div className="gl-chart-title"><strong>{sum.toLocaleString()}</strong><span>new creatives in the observed period</span></div><div className="gl-chart" role="img" aria-label="Weekly new creative counts">{data.map((d,i)=><div className="gl-chart-col" key={d.week} title={fmtDate(d.week)+": "+d.n+" creatives"}><span style={{height: Math.max(2,pct(d.n,max))+"%"}} data-last={i===data.length-1} /><small>{i%5===0?fmtDate(d.week):""}</small></div>)}</div></>;
}
function Fact({ label, value, note }: {label:string;value:React.ReactNode;note?:string}) {
  return <div className="gl-fact"><span>{label}</span><b>{value}</b>{note&&<small>{note}</small>}</div>
}
async function Body({ params }: { params: PageProps<"/brands/[id]">["params"] }) {
  await connection(); const {id}=await params; const brand=await getBrand(id);
  if(!brand.ok) return <ErrorState reason={brand.reason}/>;
  if(!brand.data) return <ErrorState title="Brand not found" reason="It may have been removed." />;
  const b=brand.data;
  const [profileR,feed,winnersR,counts]=await Promise.all([getBrandProfile(b.id,b.name), getFeed({niche:"everything",brandId:id,sort:"newest",limit:60}),getFeed({niche:"everything",brandId:id,sort:"longest",active:true,limit:10}),getBrandAdCounts(b.id)]);
  const p=profileR.ok?profileR.data:null; const winners=winnersR.ok?winnersR.data.ads:[];
  const newest=p?.cadence.slice(-4).reduce((a,d)=>a+d.n,0)??0;
  const total=counts?.all??p?.creatives??b.ads; const active=p?.active??b.active_ads;
  const cadence=p?.cadence.slice(-10)??[]; const maximum=Math.max(1,...cadence.map(d=>d.n));
  const topHook=p?.hooks[0]; const longest=b.longest_days??0;
  return <main className="gl-preview">
    <nav className="gl-crumb" aria-label="Breadcrumb"><Link href="/brands">Brands</Link><ChevronRight size={14}/><span>Brand profile</span><span className="gl-preview-tag">01 / Aurora · Local concept</span></nav>
    <div className="gl-identity">
      <BrandAvatar name={b.name} src={b.logo_url} fallbackSrc={b.logo_small} domain={b.domain} className="gl-avatar size-[76px] shrink-0 text-2xl"/>
      <div className="min-w-0 flex-1"><div className="gl-kicker">BRAND INTELLIGENCE</div><div className="flex items-center gap-2"><h1>{b.name}</h1><BadgeCheck className="size-5 text-emerald-500"/></div><div className="gl-brand-meta">{b.category&&<span className="capitalize">{b.category}</span>}{b.domain&&<WebsiteAddress domain={b.domain} variant="inline" className="gl-website"/>}{!!b.page_likes&&<span><UsersRound size={14}/>{compact(b.page_likes)} followers</span>}{b.pages>1&&<span>{b.pages} regional pages</span>}</div></div>
      <div className="gl-ident-actions"><PreviewActions status={b.status}/>{b.ads_synced_at&&<small>Library updated {fmtDate(b.ads_synced_at)}</small>}</div>
    </div>
    <div className="gl-summary-head"><div><p className="gl-kicker">01 / LIVE SNAPSHOT</p><h2>Advertising at a glance</h2></div><span className="gl-live"><i/> Cached library</span></div>
    <section className="gl-metrics" aria-label="Advertising metrics"><article className="gl-hero"><div className="gl-hero-top"><span><Layers size={17}/> Unique creatives</span><span className="gl-hero-orb"><ArrowUpRight size={16}/></span></div><h3><AnimatedNumber value={total}/></h3><div className="gl-hero-bottom"><span>Across all platforms</span><span>{pct(active,total)}% active</span></div><div className="gl-hero-meter"><i style={{width:Math.min(100,pct(active,total))+"%"}}/></div></article>
      <article className="gl-metric"><div><span>Active now</span><span className="gl-metric-icon gl-green"><Activity size={18}/></span></div><strong><AnimatedNumber value={active}/></strong><div className="gl-status"><i/> LIVE CREATIVES</div></article>
      <article className="gl-metric"><div><span>New (4 weeks)</span><span className="gl-metric-icon"><CalendarClock size={18}/></span></div><strong><AnimatedNumber value={newest}/></strong><div className="gl-mini-chart" aria-label="Recent weekly activity">{cadence.map(d=><i key={d.week} title={fmtDate(d.week)+": "+d.n} style={{height:Math.max(3,pct(d.n,maximum))+"%"}}/>)}</div></article>
      <article className="gl-metric"><div><span>Longest running</span><span className="gl-metric-icon"><Clock3 size={18}/></span></div><strong><AnimatedNumber value={longest}/><small>d</small></strong><p>Longest observed runtime</p></article>
    </section>
    {!p?<ErrorState reason={profileR.ok?"":profileR.reason}/>:<ProfileTabs tabs={[
      {id:"ads",label:"Creatives",count:total,content:feed.ok&&feed.data.ads.length?<BrandAds key={b.id} ads={feed.data.ads} brandId={b.id} total={feed.data.total} counts={counts}/>:<EmptyState icon={Megaphone} title="No cached creatives" description="This local concept does not start ad collection."/>},
      {id:"overview",label:"Creative insights",content:<div className="gl-section"><Intro eyebrow="02 / PERFORMANCE" title="The signal behind the creative." description="Understand cadence, format mix and the ideas that appear repeatedly."/><div className="gl-overview-grid"><div className="gl-insight-hero"><p>THE CREATIVE STORY</p><h3>{b.name} has {p.active.toLocaleString()} live ads.</h3><span>{newest.toLocaleString()} new creatives in the past four weeks. {p.formats[0]?pct(p.formats[0].n,p.creatives)+"% "+p.formats[0].label.toLowerCase()+" creatives.":""} {p.ctas[0]?"Common CTA: "+p.ctas[0].label+".":""}</span><div className="gl-fact-pills"><span><Zap size={14}/> {p.ctas[0]?.label??"No CTA data"}</span><span><Tag size={14}/> {p.offers[0]?.label??"No explicit offer"}</span></div></div><Panel title="Format distribution" icon={Film} hint="Unique creatives"><Ranked items={p.formats}/></Panel><Panel title="Launch cadence" icon={CalendarClock} className="gl-wide"><Cadence data={p.cadence}/></Panel><Panel title="Creative longevity" icon={Clock3} hint="Runtime by bucket"><Ranked items={p.longevity}/></Panel></div><Panel title="Proven winners" icon={Flame} hint="Longest-running active ads">{winners.length?<AdGrid ads={winners} layout="row"/>:<p className="gl-muted">No active ads right now.</p>}</Panel><div className="gl-fact-grid"><Fact label="Top opening line" value={topHook?.text??"—"} note={topHook?topHook.maxDays+"d longest run":undefined}/><Fact label="Typical CTA" value={p.ctas[0]?.label??"—"}/><Fact label="Price range" value={p.prices?p.prices.currency+p.prices.min+" – "+p.prices.currency+p.prices.max:"—"}/><Fact label="Markets" value={p.countries.slice(0,4).map(c=>c.label).join(" · ")||"Global"} note={p.countries.length+" countries seen"}/></div></div>},
      {id:"hooks",label:"Hooks",count:p.hooks.length,content:<div className="gl-section"><Intro eyebrow="03 / ATTENTION" title="What stops the scroll?" description="Opening lines ranked by the time they kept running." aside={<Link className="gl-secondary" href={"/brands/"+b.id+"/concept-glass?tab=ads&format=video"}><Film size={16}/>Videos only<ArrowUpRight size={14}/></Link>}/><GlassHooks hooks={p.hooks} analyzed={p.analyzed}/></div>},
      {id:"messaging",label:"Messaging",content:<div className="gl-section"><Intro eyebrow="04 / LANGUAGE" title="The words they sell with." description="Recurring copy, signature phrases, angles and audiences from the actual ads."/><div className="gl-copy-top"><Fact label="Average copy length" value={p.copy.avgWords+" words"}/><Fact label="Short-form copy" value={p.copy.shortShare+"%"}/><Fact label="Opens with a question" value={p.copy.questionShare+"%"}/><Fact label="Includes emoji" value={p.copy.emojiShare+"%"}/></div><div className="gl-message-grid"><Panel title="Recurring vocabulary" icon={Quote} hint="Most repeated words" className="gl-word-panel"><div className="gl-wordcloud">{p.keywords.length?p.keywords.map((w,i)=><span key={w.label} data-rank={i} style={{fontSize:Math.min(29,13+16*w.n/Math.max(1,p.keywords[0]!.n))}}>{w.label}<small>{w.n}</small></span>):<p className="gl-muted">No copy available.</p>}</div></Panel><Panel title="Signature phrases" icon={Sparkles}><Ranked items={p.phrases}/></Panel><Panel title="Headline library" icon={Megaphone}><ol className="gl-headlines">{p.headlines.map((h,i)=><li key={h.label}><span>{(i+1).toString().padStart(2,"0")}</span><q>{h.label}</q><b>×{h.n}</b></li>)}</ol></Panel>{(p.aiAngles.length>0||p.aiAudiences.length>0)&&<Panel title="AI-detected angles & audiences" icon={Sparkles} className="gl-wide"><div className="gl-two-cols"><Ranked items={p.aiAngles}/><Ranked items={p.aiAudiences}/></div></Panel>}</div></div>},
      {id:"offers",label:"Offers & pricing",count:p.offers.length,content:<div className="gl-section"><Intro eyebrow="05 / CONVERSION" title="Their offer playbook." description="The commercial promises and price points observed in this brand’s creatives."/><div className="gl-offer-grid"><div className="gl-price-hero"><div className="flex justify-between"><span>TYPICAL PRICE</span><Tag size={18}/></div><strong>{p.prices?p.prices.currency+p.prices.median:"—"}</strong><p>{p.prices?p.prices.count+" observed prices":"No advertised prices detected"}</p>{p.prices&&<><div className="gl-price-range"><i/><i/><i/></div><div className="gl-price-labels"><span>Min {p.prices.currency}{p.prices.min}</span><span>Max {p.prices.currency}{p.prices.max}</span></div></>}</div><Panel title="Discount levels" icon={Tag} hint="Percentage discounts found"><div className="gl-discounts">{p.discounts.length?p.discounts.map(d=><span key={d}>{d}%<small>OFF</small></span>):<p className="gl-muted">No percentage discounts.</p>}</div></Panel></div><section className="gl-offer-list">{p.offers.length?p.offers.map(o=><article key={o.label}><div className="gl-offer-top"><div className="gl-panel-icon"><Tag size={17}/></div><div><h3>{o.label}</h3><p>{o.n} creatives</p></div><strong>{pct(o.n,p.creatives)}%</strong></div><div className="gl-rail"><i style={{width:Math.min(100,pct(o.n,p.creatives))+"%"}}/></div>{o.examples.slice(0,2).map(e=><blockquote key={e}>“{e}”</blockquote>)}</article>):<div className="gl-panel">No explicit promotional offers observed.</div>}</section></div>},
      {id:"products",label:"Products",count:p.products.length,content:<div className="gl-section"><Intro eyebrow="06 / CATALOG" title="Products in the spotlight." description="Products repeatedly seen in the brand’s ads and catalog cards." aside={<span className="gl-library-count">{p.products.length} products</span>}/>{p.products.length?<div className="gl-product-grid">{p.products.map(pr=><a key={pr.title} className="gl-product" href={pr.link??undefined} target="_blank" rel="noreferrer noopener"><div className="gl-product-image">{pr.image?(<img src={pr.image} alt="" loading="lazy" referrerPolicy="no-referrer"/>):<Package size={32}/>}<span>{pr.ads} ads</span></div><div className="gl-product-info"><h3>{pr.title}</h3><strong>{pr.price??"Price not shown"}</strong><span>{pr.link?"View product":"No product link"} <ArrowUpRight size={13}/></span></div></a>)}</div>:<EmptyState icon={Package} title="No product cards" description="No catalog or product cards were found in its ads."/>}</div>},
      {id:"landing",label:"Landing pages",count:p.landingPages.length,content:<div className="gl-section"><Intro eyebrow="07 / DESTINATIONS" title="Where the clicks go." description="Destinations ranked by how frequently they appear in unique creatives."/><div className="gl-landing-summary"><Fact label="Distinct landing pages" value={p.landingPages.length}/><Fact label="Domains observed" value={p.domains.length}/><Fact label="Most shared destination" value={p.landingPages[0]?.n??0} note="Unique creatives"/></div><Panel title="Destination library" icon={Globe} hint="Most frequently advertised"><ul className="gl-landing-list">{p.landingPages.map((l,i)=><li key={l.label}><div className="gl-rank">{(i+1).toString().padStart(2,"0")}</div><div className="gl-panel-icon"><MousePointerClick size={16}/></div><div className="gl-landing-url"><WebsiteAddress domain={l.label} variant="inline" showPath/><small>Landing destination</small></div><div className="gl-rail"><i style={{width:pct(l.n,p.landingPages[0]?.n??1)+"%"}}/></div><span className="gl-landing-count"><b>{l.n}</b> ads</span></li>)}</ul>{!p.landingPages.length&&<p className="gl-muted">No landing pages identified.</p>}</Panel></div>},
      {id:"creators",label:"Creators",content:<div className="gl-section"><Intro eyebrow="08 / PEOPLE" title="Find the people behind the brand." description="Explore organic creator content and ads across platforms. Search on demand."/><CreatorSearch brand={b.name} domain={b.domain} scope={creatorSearchScope(b.name,b.category)}/></div>}
    ]}/>}
  </main>;
}
export default function BrandPage({params}:PageProps<"/brands/[id]">) {
  if(process.env.NODE_ENV==="production") notFound();
  return <Suspense fallback={<div className="gl-preview gl-loading"><p>Loading Aurora concept…</p></div>}><Body params={params}/></Suspense>;
}

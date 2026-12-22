import { Activity, ArrowUpRight, CalendarClock, ChevronRight, Clock3, Film, Layers, Megaphone, Package, Quote, UsersRound } from "lucide-react";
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
import { HookExplorer } from "./notebook-hooks";
import { CreatorSearch } from "./notebook-creators";
import "./preview.css";

export const metadata = { title: "Brand research notebook · Atria", robots: { index: false, follow: false } };
const compact = (n: number) => Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);

function Heading({ n, title, caption }: { n: string; title: string; caption: string }) {
  return <div className="nb-section-heading"><span className="nb-section-num">{n}.</span><div><h2>{title}</h2><p>{caption}</p></div><span className="nb-annotation" aria-hidden>✦ field notes</span></div>;
}
function Note({ title, children, className = "", tone = "plain", hint }: { title: string; children: React.ReactNode; className?: string; tone?: string; hint?: string }) {
  return <section className={"nb-note " + className} data-tone={tone}><div className="nb-note-heading"><h3>{title}</h3>{hint && <span>{hint}</span>}</div>{children}</section>;
}
function Bars({ items }: { items: Counted[] }) {
  const max = Math.max(1, ...items.map(i => i.n));
  return items.length ? <ul className="nb-bars">{items.map((item, i) => <li key={item.label}><div><span>{item.label}</span><b>{item.n}</b></div><div className="nb-bar-track"><span data-color={i % 4} style={{width: item.n / max * 100 + "%"}} /></div></li>)}</ul> : <p className="nb-empty-line">Nothing recorded yet.</p>;
}
function Cadence({ data }: { data: BrandProfile["cadence"] }) {
  const max = Math.max(1, ...data.map(d => d.n));
  return data.length ? <><div className="nb-cadence" role="img" aria-label="Weekly new creative counts">{data.map((d,i)=><div key={d.week} title={new Date(d.week).toLocaleDateString("en-GB") + ": " + d.n + " creatives"}><span data-latest={i >= data.length - 4} style={{height: Math.max(3, d.n / max * 100) + "%"}}/><small>{i % 4 === 0 ? new Date(d.week).toLocaleDateString("en-GB",{month:"short"}) : ""}</small></div>)}</div><div className="nb-chart-footer"><span>Each bar = 1 week</span><strong>{data.reduce((a,d)=>a+d.n,0)} new creatives in 6 months</strong></div></> : <p className="nb-empty-line">No launches recorded yet.</p>;
}
function insightSummary(name:string, p:BrandProfile, newCount:number) {
  const parts=[name+" runs "+p.active+" live creative"+(p.active===1?"":"s")];
  if(newCount) parts.push("launched "+newCount+" in the last four weeks");
  if(p.formats[0]&&p.creatives)parts.push(Math.round(p.formats[0].n/p.creatives*100)+"% "+p.formats[0].label.toLowerCase());
  return parts.join(", ")+".";
}
async function Body({params}:{params:Promise<{id:string}>}) {
  await connection();
  const {id}=await params;
  const brand=await getBrand(id);
  if(!brand.ok)return <ErrorState reason={brand.reason}/>;
  if(!brand.data)return <ErrorState title="Brand not found" reason="It may have been removed."/>;
  const b=brand.data;
  const [profileR,feed,winnersR,counts]=await Promise.all([
    getBrandProfile(b.id,b.name),
    getFeed({niche:"everything",brandId:id,sort:"newest",limit:60}),
    getFeed({niche:"everything",brandId:id,sort:"longest",active:true,limit:10}),
    getBrandAdCounts(b.id)
  ]);
  const p=profileR.ok?profileR.data:null;
  const winners=winnersR.ok?winnersR.data.ads:[];
  const fresh=p?p.cadence.slice(-4).reduce((a,d)=>a+d.n,0):0;
  const kpis=[{icon:Layers,label:"Unique creatives",value:counts?.all??p?.creatives??b.ads,caption:"In the library",color:"yellow"},{icon:Megaphone,label:"Active now",value:p?.active??b.active_ads,caption:"Live campaigns",color:"mint"},{icon:CalendarClock,label:"New (4 weeks)",value:fresh,caption:"Recent launches",color:"pink"},{icon:Clock3,label:"Longest running",value:b.longest_days??0,caption:"Observed runtime",color:"blue",suffix:"d"}];
  const last=b.ads_synced_at?new Date(b.ads_synced_at).toLocaleDateString("en-GB",{day:"numeric",month:"short"}):null;
  return <div className="nb-preview">
    <header className="nb-header">
      <div className="nb-topline"><span>RESEARCH BOOK / BRAND FILE</span><span className="nb-preview-tag">Concept 04 • Local preview</span></div>
      <div className="nb-brand-identity">
        <div className="nb-brand-photo"><BrandAvatar name={b.name} src={b.logo_url} fallbackSrc={b.logo_small} domain={b.domain} className="nb-avatar size-20 text-3xl sm:size-24" /></div>
        <div className="nb-brand-title">
          <div className="nb-brand-kicker">today we&apos;re studying...</div>
          <h1>{b.name}<span aria-hidden>✳</span></h1>
          <div className="nb-brand-meta">{b.category && <span className="nb-sticker" data-color="mint">{b.category}</span>}{b.domain&&<WebsiteAddress domain={b.domain} variant="inline" className="nb-website"/>}{b.page_likes?<span className="inline-flex items-center gap-1"><UsersRound className="size-4"/>{compact(b.page_likes)} followers</span>:null}{b.pages>1&&<span>{b.pages} regional pages</span>}</div>
        </div>
        <div className="nb-brand-actions"><PreviewActions status={b.status}/>{last&&<span>Updated {last}</span>}</div>
      </div>
      <div className="nb-metrics-heading"><h2>Advertising at a glance</h2><span><Activity className="size-4"/> Observed in the library</span></div>
      <dl className="nb-metric-grid">{kpis.map(k=><div key={k.label} className="nb-metric" data-tone={k.color}><dt><k.icon className="size-4"/>{k.label}</dt><dd>{k.value.toLocaleString()}<small>{k.suffix}</small></dd><span>{k.caption}</span></div>)}</dl>
    </header>
    {!p?<ErrorState reason={profileR.ok?"":profileR.reason}/>:<ProfileTabs tabs={[
      {id:"ads",label:"Creatives",count:counts?.all??(feed.ok?feed.data.total:undefined),content:feed.ok&&feed.data.ads.length?<BrandAds key={b.id} ads={feed.data.ads} brandId={b.id} total={feed.data.total} counts={counts}/>:<EmptyState icon={Megaphone} title="No cached creatives" description="This design preview does not start ad collection."/>},
      {id:"overview",label:"Creative insights",content:<div className="nb-tab-content">
        <Heading n="02" title="What's working?" caption="A visual field report on the brand's advertising patterns."/>
        <div className="nb-overview-grid">
          <Note title="01 / Quick read" tone="yellow" className="nb-overview-lead"><p className="nb-summary">{insightSummary(b.name,p,fresh)}</p><p className="nb-hand-note">Pay attention to what keeps showing up.</p><div className="nb-note-facts"><span>Top CTA <b>{p.ctas[0]?.label??"—"}</b></span><span>Offer <b>{p.offers[0]?.label??"Not observed"}</b></span><span>Format <b>{p.formats[0]?.label??"—"}</b></span></div></Note>
          <Note title="02 / Launch rhythm" hint="new creatives/week" className="nb-overview-cadence"><Cadence data={p.cadence}/></Note>
          <Note title="03 / Proven winners" hint="active, longest running" className="nb-wide"><p className="nb-note-intro">Pin these ads to your research board. They have been observed running the longest.</p>{winners.length?<AdGrid ads={winners} layout="row"/>:<p className="nb-empty-line">No active ads right now.</p>}</Note>
          <Note title="04 / Longevity" tone="blue"><Bars items={p.longevity}/></Note>
          <Note title="05 / Creative mix" tone="mint"><Bars items={p.formats}/></Note>
          <Note title="06 / A few things to remember" className="nb-wide"><div className="nb-facts-grid">{[
            ["Top hook",p.hooks[0]?.text??"—",p.hooks[0]?p.hooks[0].maxDays+"d longest run":""],
            ["Pricing",p.prices?p.prices.currency+p.prices.min+" – "+p.prices.currency+p.prices.max:"—",p.prices?"Median "+p.prices.currency+p.prices.median:""],
            ["Copy length",p.copy.avgWords+" words avg",p.copy.shortShare+"% short · "+p.copy.longShare+"% long-form"],
            ["Questions & emoji",p.copy.questionShare+"% questions",p.copy.emojiShare+"% use emoji"],
            ["Markets",p.countries.slice(0,4).map(c=>c.label).join(" · ")||"Global",p.countries.length+" countries seen"],
            ["Main offer",p.offers[0]?.label??"No explicit offers",p.offers[0]?p.offers[0].n+" creatives":""]
          ].map(([label,value,detail],i)=><article key={label} data-color={i%4}><span>{label}</span><strong>{value}</strong><small>{detail}</small></article>)}</div></Note>
        </div>
      </div>},
      {id:"hooks",label:"Hooks",count:p.hooks.length,content:<div className="nb-tab-content"><Heading n="03" title="Opening lines" caption="Collect the first words that make people stop scrolling."/><div className="nb-tab-note-row"><p>{p.hooks.length} recorded hooks • {p.analyzed} ads analyzed</p>{!!counts.video&&<Link className="nb-secondary" href={"/brands/"+b.id+"/concept-notebook?tab=ads&format=video"}><Film className="size-4"/> Videos only ({counts.video})</Link>}</div>{p.hooks.length?<HookExplorer hooks={p.hooks} brandId={b.id} brandName={b.name}/>:<EmptyState icon={Quote} title="No hooks yet" description="Hooks appear once the brand's ads are collected."/>}</div>},
      {id:"messaging",label:"Messaging",content:<div className="nb-tab-content"><Heading n="04" title="Words worth circling" caption="Find the phrases this brand uses again and again."/><div className="nb-message-grid"><Note title="01 / The vocabulary wall" tone="yellow" className="nb-wide"><div className="nb-word-cloud">{p.keywords.length?p.keywords.map((k,i)=><span className="nb-word" key={k.label} data-color={i%4}>{k.label}<small>{k.n}</small></span>):<p className="nb-empty-line">Not enough copy yet.</p>}</div></Note><Note title="02 / Phrases they repeat"><Bars items={p.phrases.slice(0,12)}/></Note><Note title="03 / Headlines in the wild" tone="pink"><ol className="nb-headlines">{p.headlines.slice(0,14).map((h,i)=><li key={h.label}><span>{String(i+1).padStart(2,"0")}</span><b>{h.label}</b><small>×{h.n}</small></li>)}</ol>{!p.headlines.length&&<p className="nb-empty-line">No headlines yet.</p>}</Note>{(p.aiAngles.length>0||p.aiAudiences.length>0)&&<Note title="04 / AI field notes" className="nb-wide"><div className="nb-messaging-ai"><div><h4>Angles</h4><Bars items={p.aiAngles}/></div><div><h4>Audiences</h4><Bars items={p.aiAudiences}/></div></div></Note>}</div></div>},
      {id:"offers",label:"Offers & pricing",count:p.offers.length,content:<div className="nb-tab-content"><Heading n="05" title="The offer playbook" caption="How the brand frames value and encourages action."/><div className="nb-offer-layout"><div><div className="nb-offer-grid">{p.offers.length?p.offers.map((o,i)=><article key={o.label} className="nb-ticket" data-color={i%4}><span>OFFER / {String(i+1).padStart(2,"0")}</span><h3>{o.label}</h3><div className="nb-ticket-score">{Math.round(o.n/Math.max(1,p.creatives)*100)}%<small>of creatives</small></div><div className="nb-ticket-examples">{o.examples.slice(0,2).map((e,index)=><p key={index+':'+e}>“{e}”</p>)}</div></article>):<Note title="No explicit offers"><p className="nb-empty-line">No offer patterns found in the library.</p></Note>}</div></div><aside className="nb-price-side"><Note title="Price points" tone="yellow">{p.prices?<><dl className="nb-price-list">{(["min","median","max"] as const).map(k=><div key={k}><dt>{k}</dt><dd>{p.prices!.currency}{p.prices![k]}</dd></div>)}</dl><p className="nb-note-intro">{p.prices.count} prices observed</p></>:<p className="nb-empty-line">No prices shown in these ads.</p>}</Note><Note title="Discount stickers" tone="mint">{p.discounts.length?<div className="nb-discounts">{p.discounts.map((d,i)=><span key={d} data-color={i%4}>{d}% OFF</span>)}</div>:<p className="nb-empty-line">No percentage discounts recorded.</p>}</Note></aside></div></div>},
      {id:"products",label:"Products",count:p.products.length,content:<div className="nb-tab-content"><Heading n="06" title="The product contact sheet" caption="Products advertised by the brand, catalogued as research clippings."/>{p.products.length?<div className="nb-product-grid">{p.products.map((pr,i)=><a key={pr.title} className="nb-polaroid" href={pr.link??undefined} target="_blank" rel="noreferrer noopener"><span className="nb-polaroid-no">CLIP {String(i+1).padStart(2,"0")}</span><div className="nb-polaroid-image">{pr.image?(
        // eslint-disable-next-line @next/next/no-img-element
        <img src={pr.image} alt="" referrerPolicy="no-referrer" loading="lazy" className="max-h-full max-w-full object-contain"/>
      ):<Package className="size-8 opacity-40"/>}</div><h3>{pr.title}</h3><div><b>{pr.price??"Price not shown"}</b><span>{pr.ads} ad{pr.ads===1?"":"s"}</span>{pr.link&&<ArrowUpRight className="size-4"/>}</div></a>)}</div>:<EmptyState icon={Package} title="No product cards" description="This brand's ads do not use catalog / product cards."/>}</div>},
      {id:"landing",label:"Landing pages",count:p.landingPages.length,content:<div className="nb-tab-content"><Heading n="07" title="Where the clicks go" caption="Trace the path from ad creative to its destination."/><Note title="Destination index" hint="unique creatives per page"><div className="nb-destination-head"><span>#</span><span>Destination</span><span>Creative share</span><span>Ads</span></div><ol className="nb-destinations">{p.landingPages.map((l,i)=><li key={l.label}><span className="nb-destination-no">{String(i+1).padStart(2,"0")}</span><WebsiteAddress domain={l.label} variant="inline" showPath/><span className="nb-bar-track"><span data-color={i%4} style={{width:l.n/Math.max(1,p.landingPages[0]!.n)*100+"%"}}/></span><b>{l.n}</b></li>)}</ol>{!p.landingPages.length&&<p className="nb-empty-line">No landing pages recorded.</p>}</Note>{p.domains.length>0&&<Note title="Domains in the margins" tone="blue"><Bars items={p.domains}/></Note>}</div>},
      {id:"creators",label:"Creators",content:<div className="nb-tab-content"><Heading n="08" title="Creator discoveries" caption="Go beyond paid ads and research the people talking about this brand."/><CreatorSearch brand={b.name} domain={b.domain} scope={creatorSearchScope(b.name,b.category)}/></div>}
    ]}/>}
  </div>;
}
export default function BrandPage({params}:{params:Promise<{id:string}>}) {
  if(process.env.NODE_ENV==="production") notFound();
  return <><nav aria-label="Breadcrumb" className="-mb-2 flex items-center gap-1.5 text-[12.5px] text-muted-foreground"><Link href="/brands" className="font-medium transition-colors hover:text-foreground">Brands</Link><ChevronRight className="size-3.5 opacity-60"/><span>Research notebook</span></nav><Suspense fallback={<div className="flex flex-col gap-6"><SkeletonBlock className="h-52 rounded-md"/><SkeletonBlock className="h-12 rounded-md"/><SkeletonBlock className="h-96 rounded-md"/></div>}><Body params={params}/></Suspense></>;
}

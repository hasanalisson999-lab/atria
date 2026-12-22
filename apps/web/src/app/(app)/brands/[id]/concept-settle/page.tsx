import { Activity, ArrowUpRight, BadgeCheck, BadgeDollarSign, CalendarClock, ChevronRight, Clock3, Film, Flame, Globe, Layers, Megaphone, MousePointerClick, Package, Quote, Sparkles, UsersRound } from "lucide-react";
import { creatorSearchScope } from "@signal/shared";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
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
import { HookExplorer } from "./settle-hooks";
import { CreatorSearch } from "./settle-creators";
import "./preview.css";

export const metadata = { title: "Brand · Settle concept", robots: { index: false, follow: false } };
const compact = (n: number) => Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const fraction = (n: number, max: number) => Math.min(100, n / Math.max(1, max) * 100);
const date = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

const glyphs: Record<string, string[]> = {
  "0": ["01110","11011","11011","11011","11011","11011","01110"],
  "1": ["00100","01100","00100","00100","00100","00100","01110"],
  "2": ["01110","10001","00001","00110","01000","10000","11111"],
  "3": ["11110","00001","00001","01110","00001","00001","11110"],
  "4": ["00010","00110","01010","10010","11111","00010","00010"],
  "5": ["11111","10000","10000","11110","00001","00001","11110"],
  "6": ["01110","10000","10000","11110","10001","10001","01110"],
  "7": ["11111","00001","00010","00100","01000","01000","01000"],
  "8": ["01110","10001","10001","01110","10001","10001","01110"],
  "9": ["01110","10001","10001","01111","00001","00001","01110"],
  ",": ["00000","00000","00000","00000","00000","00100","01000"],
};
function DotNumber({ value }: { value: number }) {
  const str = value.toLocaleString("en-US");
  return <svg className="st-dot-number" viewBox={"0 0 "+(str.length*30-5)+" 35"} role="img" aria-label={str}>
    {str.split("").flatMap((char,i) => (glyphs[char] ?? glyphs["0"]!).flatMap((row,y)=>row.split("").map((on,x)=><circle key={i+"-"+y+"-"+x} cx={i*30+x*5+2.5} cy={y*5+2.5} r={1.85} fill="currentColor" opacity={on==="1"?1:0.11}/>)))}
  </svg>;
}
function SectionIntro({ eyebrow,title,detail,side }: { eyebrow:string;title:string;detail:string;side?:React.ReactNode }) {
  return <div className="st-section-intro"><div><span className="st-kicker">{eyebrow}</span><h2>{title}</h2><p>{detail}</p></div>{side}</div>;
}
function Card({ title, hint, icon: Icon, children,className="" }: { title:string;hint?:string;icon?:React.ElementType; children:React.ReactNode;className?:string }) {
  return <section className={"st-panel "+className}><div className="st-card-heading"><div><h3>{title}</h3>{hint&&<p>{hint}</p>}</div>{Icon&&<span className="st-icon"><Icon size={17}/></span>}</div>{children}</section>;
}
function Rows({ items, unit="" }: {items:Counted[];unit?:string}) {
  const max=Math.max(1,...items.map(x=>x.n));
  if(!items.length)return <p className="st-note">Not enough data yet.</p>;
  return <ul className="st-rows">{items.map((x,i)=><li key={x.label}><div><span>{x.label}</span><strong>{x.n}{unit}</strong></div><div className="st-row-track"><span data-rank={i===0?"primary":i===1?"second":"other"} style={{width:fraction(x.n,max)+"%"}}/></div></li>)}</ul>;
}
function Cadence({ data }: { data: BrandProfile["cadence"] }) {
  const recent=data.slice(-12); const peak=Math.max(1,...recent.map(x=>x.n)); const peakAt=recent.findIndex(x=>x.n===peak);
  return <div className="st-cadence">
    <div className="st-cadence-key"><span><i/> New creatives</span><span><i/> Peak week</span><span><i/> Current week</span></div>
    <div className="st-capsules">{recent.map((d,i)=><div className="st-capsule-col" key={d.week} title={date(d.week)+": "+d.n+" creatives"}><div className="st-capsule-track"><span data-state={i===peakAt?"peak":i===recent.length-1?"current":"past"} style={{height:Math.max(3, fraction(d.n,peak))+"%"}}><b>{d.n}</b></span></div><small>{i%2===0||i===recent.length-1?date(d.week):""}</small></div>)}</div>
    <p className="st-note">{recent.reduce((a,d)=>a+d.n,0).toLocaleString()} new creatives over {recent.length} weeks.</p>
  </div>;
}
function Words({ items }: {items:Counted[]}) {
  return <div className="st-word-cloud">{items.length?items.map((x,i)=><span key={x.label} data-tone={i%4}><b>{x.label}</b><small>{x.n}</small></span>):<p className="st-note">No repeated copy collected.</p>}</div>;
}
function Percent({value,label}:{value:number;label:string}) {
  return <div className="st-percent"><span>{label}</span><strong>{value}%</strong><div><i style={{width:Math.min(100,Math.max(0,value))+"%"}}/></div></div>;
}
async function Body({ params }: { params: PageProps<"/brands/[id]">["params"] }) {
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
    getBrandAdCounts(b.id),
  ]);
  const p=profileR.ok?profileR.data:null;
  const winners=winnersR.ok?winnersR.data.ads:[];
  const total=counts?.all??p?.creatives??b.ads;
  const active=p?.active??b.active_ads;
  const cadence=p?.cadence.slice(-4)??[];
  const newCount=cadence.reduce((a,d)=>a+d.n,0);
  const recent=p?.cadence.slice(-10)??[];
  const recentMax=Math.max(1,...recent.map(d=>d.n));
  const liveShare=Math.round(fraction(active,total));
  const topHook=p?.hooks[0];
  const videoLink="/brands/"+b.id+"/concept-settle?tab=ads&format=video";
  return <div className="st-preview">
    <header className="st-header">
      <div className="st-identity">
        <div className="st-brand"><BrandAvatar name={b.name} src={b.logo_url} fallbackSrc={b.logo_small} domain={b.domain} className="st-avatar size-[76px] shrink-0 text-3xl"/>
          <div className="min-w-0"><span className="st-kicker">Brand intelligence <i/> {b.category||"Profile"}</span><div className="st-brand-title"><h1>{b.name}</h1><BadgeCheck size={19}/></div>
          <div className="st-brand-meta">{b.domain&&<WebsiteAddress domain={b.domain} variant="inline" className="st-website"/>}{b.pages>1&&<span>{b.pages} regional pages</span>}{b.page_likes?<span><UsersRound size={14}/>{compact(b.page_likes)} followers</span>:null}</div></div>
        </div>
        <div className="st-actions"><PreviewActions status={b.status}/>{b.ads_synced_at&&<small>Library updated {date(b.ads_synced_at)}</small>}</div>
      </div>
      <div className="st-overview-caption"><span>Advertising at a glance</span><small><Activity size={13}/> Observed library data</small></div>
      <dl className="st-metric-grid">
        <div className="st-hero"><dt><span><Layers size={15}/> Unique creatives</span><ArrowUpRight size={15}/></dt><dd><DotNumber value={total}/></dd>
        <div className="st-hero-track"><span style={{width:liveShare+"%"}}/><span style={{width:(100-liveShare)+"%"}}/></div>
        <div className="st-hero-legend"><span><i/> {active.toLocaleString()} active</span><span><i/> {Math.max(0,total-active).toLocaleString()} other</span></div></div>
        <div className="st-metric"><dt><span><Megaphone size={15}/> Active now</span><ArrowUpRight size={15}/></dt><dd>{active.toLocaleString()}</dd><div className="st-dot-meter" aria-hidden>{Array.from({length:36},(_,i)=><i key={i} data-active={i<Math.round(liveShare*.36)}/>)}</div><small>{liveShare}% of observed library</small></div>
        <div className="st-metric"><dt><span><CalendarClock size={15}/> New (4 weeks)</span><ArrowUpRight size={15}/></dt><dd>{newCount.toLocaleString()}</dd><div className="st-small-bars" aria-label="Recent weekly launches">{recent.map((d,i)=><i key={d.week} title={date(d.week)+": "+d.n} data-last={i===recent.length-1} style={{height:Math.max(4,fraction(d.n,recentMax))+"%"}}/>)}</div><small>Past 28 days</small></div>
        <div className="st-metric st-lavender"><dt><span><Clock3 size={15}/> Longest running</span><ArrowUpRight size={15}/></dt><dd>{b.longest_days??0}<sup>d</sup></dd><div className="st-longest"><span/><span/><span/></div><small>Longest observed runtime</small></div>
      </dl>
    </header>
    {!p?<ErrorState reason={profileR.ok?"":profileR.reason}/>:<ProfileTabs tabs={[
      {id:"ads",label:"Creatives",count:counts?.all??(feed.ok?feed.data.total:undefined),content:feed.ok&&feed.data.ads.length?<BrandAds key={b.id} ads={feed.data.ads} brandId={b.id} total={feed.data.total} counts={counts}/>:<EmptyState icon={Megaphone} title="No cached creatives" description="This preview does not start ad collection."/>},
      {id:"overview",label:"Creative insights",content:<div className="st-view">
        <SectionIntro eyebrow="01 / Pattern report" title="How they advertise" detail="Observed signals, not guessed performance."/>
        <div className="st-insight-lead"><div><span className="st-kicker">The bigger picture</span><h3>{b.name} has {p.active.toLocaleString()} live ads, with {newCount.toLocaleString()} new creatives in the last four weeks.</h3><p>{p.formats[0]?"Most common format: "+p.formats[0].label+". ":""}{p.ctas[0]?"Most repeated call to action: "+p.ctas[0].label+".":""}</p></div><div className="st-insight-lead-value"><span>New creative activity</span><strong>{newCount}</strong><small>Past 4 weeks</small></div></div>
        <div className="st-bento-2"><Card title="Launch cadence" hint="12-week view" icon={CalendarClock}><Cadence data={p.cadence}/></Card><Card title="How long ads run" hint="Creatives by runtime" icon={Clock3}><Rows items={p.longevity}/></Card></div>
        <Card title="Proven winners" hint="Active, longest running" icon={Flame}>{winners.length?<AdGrid ads={winners} layout="row"/>:<p className="st-note">No active ads right now.</p>}</Card>
        <div className="st-facts">{[
          ["Top hook",topHook?'"'+topHook.text+'"':"No hook found",topHook?topHook.maxDays+"d longest run":""],
          ["Main offer",p.offers[0]?.label??"No explicit offer",p.offers[0]?p.offers[0].n+" creatives":""],
          ["Go-to CTA",p.ctas[0]?.label??"-",p.ctas[0]?p.ctas[0].n+" creatives":""],
          ["Price range",p.prices?p.prices.currency+p.prices.min+" – "+p.prices.currency+p.prices.max:"Not observed",p.prices?"Median "+p.prices.currency+p.prices.median:""],
          ["Main format",p.formats[0]?.label??"-",p.formats[0]?Math.round(fraction(p.formats[0].n,p.creatives))+"% of creatives":""],
          ["Copy length",p.copy.avgWords+" avg words",p.copy.shortShare+"% short · "+p.copy.longShare+"% long"],
          ["Emoji in copy",p.copy.emojiShare+"%",p.copy.questionShare+"% open with a question"],
          ["Markets",p.countries.slice(0,4).map(x=>x.label).join(" · ")||"Global",p.countries.length+" countries seen"],
        ].map(([label,value,info])=><div key={label} className="st-fact"><span>{label}</span><b>{value}</b><small>{info}</small></div>)}</div>
      </div>},
      {id:"hooks",label:"Hooks",count:p.hooks.length,content:<div className="st-view"><SectionIntro eyebrow="02 / Opening library" title="What stops the scroll" detail={p.hooks.length+" opening lines ranked by observed runtime."} side={counts?.video?<Link className="st-secondary" href={videoLink}><Film size={15}/> Video creatives <ArrowUpRight size={14}/></Link>:undefined}/>{p.hooks.length?<HookExplorer hooks={p.hooks} brandId={b.id} brandName={b.name}/>:<EmptyState icon={Quote} title="No hooks yet" description="Hooks appear once the brand's ads are collected."/>}</div>},
      {id:"messaging",label:"Messaging",content:<div className="st-view">
        <SectionIntro eyebrow="03 / Language patterns" title="What they say" detail="Repeated words, phrases and headlines from the creative library."/>
        <div className="st-message-top"><Card title="Words they repeat" hint="Across unique creatives" icon={Quote}><Words items={p.keywords}/></Card><Card title="Copy texture" hint={p.copy.avgWords+" words on average"} icon={Sparkles} className="st-copy-card"><Percent label="Short-form" value={p.copy.shortShare}/><Percent label="Long-form" value={p.copy.longShare}/><Percent label="Emoji used" value={p.copy.emojiShare}/><Percent label="Question openers" value={p.copy.questionShare}/></Card></div>
        <div className="st-bento-even"><Card title="Signature phrases" icon={Sparkles}><Rows items={p.phrases.slice(0,12)}/></Card><Card title="Headlines" hint="Ranked by frequency" icon={Megaphone}><ul className="st-headlines">{p.headlines.slice(0,14).map((h,i)=><li key={h.label}><small>{String(i+1).padStart(2,"0")}</small><span>{h.label}</span><b>{h.n}</b></li>)}</ul></Card></div>
        {(p.aiAngles.length>0||p.aiAudiences.length>0)&&<div className="st-bento-even"><Card title="AI-detected angles" icon={Sparkles}><Rows items={p.aiAngles}/></Card><Card title="AI-detected audiences" icon={UsersRound}><Rows items={p.aiAudiences}/></Card></div>}
      </div>},
      {id:"offers",label:"Offers & pricing",count:p.offers.length,content:<div className="st-view">
        <SectionIntro eyebrow="04 / Commercial signals" title="What they offer" detail="Pricing and promotional language observed in their actual ads."/>
        <div className="st-price-grid"><div className="st-price-hero"><span>Typical advertised price</span><strong>{p.prices?p.prices.currency+p.prices.median:"—"}</strong>{p.prices?<><div className="st-price-scale"><i/><i/><i/></div><div className="st-price-range"><span>Low {p.prices.currency}{p.prices.min}</span><span>High {p.prices.currency}{p.prices.max}</span></div><small>{p.prices.count} price observations</small></>:<small>No advertised prices observed yet.</small>}</div><Card title="Discount levels" hint="Explicit percentages" icon={BadgeDollarSign}>{p.discounts.length?<div className="st-discount-grid">{p.discounts.map(d=><span key={d}><b>{d}%</b> off</span>)}</div>:<p className="st-note">No percentage discounts seen.</p>}</Card></div>
        <div className="st-offer-stack">{p.offers.length?p.offers.map((o,i)=><article key={o.label} className="st-offer"><div className="st-offer-num">{String(i+1).padStart(2,"0")}</div><div><h3>{o.label}</h3>{o.examples.slice(0,2).map(e=><p key={e}>“{e}”</p>)}</div><div className="st-offer-share"><strong>{Math.round(fraction(o.n,p.creatives))}%</strong><span>{o.n} creatives</span><div className="st-row-track"><i style={{width:fraction(o.n,p.creatives)+"%"}}/></div></div></article>):<Card title="Offer playbook" icon={BadgeDollarSign}><p className="st-note">No explicit offers found in the library.</p></Card>}</div>
      </div>},
      {id:"products",label:"Products",count:p.products.length,content:<div className="st-view"><SectionIntro eyebrow="05 / Product library" title="Products in their ads" detail={p.products.length+" products observed in creative and catalog cards."}/>{p.products.length?<div className="st-product-grid">{p.products.map((pr,i)=><a key={pr.title} className="st-product" href={pr.link??undefined} target="_blank" rel="noreferrer noopener"><div className="st-product-image">{pr.image?(
          // eslint-disable-next-line @next/next/no-img-element
          <img src={pr.image} alt="" referrerPolicy="no-referrer" loading="lazy"/>):<Package size={36}/>}<span>{String(i+1).padStart(2,"0")}</span></div><div className="st-product-caption"><h3>{pr.title}</h3><div><b>{pr.price??"—"}</b><small>{pr.ads} ad{pr.ads===1?"":"s"}</small><ArrowUpRight size={15}/></div></div></a>)}</div>:<EmptyState icon={Package} title="No product cards" description="This brand's ads don't use catalog or product cards."/>}</div>},
      {id:"landing",label:"Landing pages",count:p.landingPages.length,content:<div className="st-view"><SectionIntro eyebrow="06 / Destination report" title="Where they send traffic" detail="The observed destination URLs across unique creatives."/><div className="st-destination-top"><div className="st-dest-hero"><span>Top landing page</span><strong>{p.landingPages[0]?.n??0}</strong><span>creatives</span>{p.landingPages[0]&&<WebsiteAddress domain={p.landingPages[0].label} variant="inline" showPath/>}</div><Card title="Domains" hint="Frequency in library" icon={Globe}><Rows items={p.domains.slice(0,5)}/></Card></div><Card title="All destinations" hint="Ranked by creative count" icon={MousePointerClick}><ol className="st-destination-list">{p.landingPages.map((l,i)=><li key={l.label}><span className="st-rank">{String(i+1).padStart(2,"0")}</span><div className="min-w-0"><WebsiteAddress domain={l.label} variant="inline" showPath/></div><div className="st-row-track"><i style={{width:fraction(l.n,p.landingPages[0]?.n??1)+"%"}}/></div><strong>{l.n}</strong></li>)}</ol>{!p.landingPages.length&&<p className="st-note">No landing pages observed.</p>}</Card></div>},
      {id:"creators",label:"Creators",content:<div className="st-view"><SectionIntro eyebrow="07 / Creator discovery" title="Find the people behind it" detail="Search TikTok, YouTube and the ads transparency library. Searches run only when you choose."/><CreatorSearch brand={b.name} domain={b.domain} scope={creatorSearchScope(b.name,b.category)}/></div>},
    ]}/>}
  </div>;
}
export default function BrandPage({params}:PageProps<"/brands/[id]">) {
  if(process.env.NODE_ENV==="production")notFound();
  return <><nav aria-label="Breadcrumb" className="st-breadcrumb"><Link href="/brands">Brands</Link><ChevronRight size={13}/><span>Brand profile</span><span className="st-concept-tag">Concept 02 / Settle · Local test</span></nav><Suspense fallback={<div className="flex flex-col gap-6"><SkeletonBlock className="h-52 rounded-[24px]"/><SkeletonBlock className="h-12 rounded-[18px]"/><SkeletonBlock className="h-96 rounded-[24px]"/></div>}><Body params={params}/></Suspense></>;
}

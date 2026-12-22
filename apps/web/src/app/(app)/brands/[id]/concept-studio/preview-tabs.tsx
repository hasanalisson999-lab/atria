"use client";
import { DisplayNumber } from "./display-number";
import { useUrlState } from "@/lib/url-state";
import { LayoutGrid, ChartNoAxesCombined, Quote, MessageSquare, Tag, Package, Globe, UsersRound } from "lucide-react";
const icons:Record<string, React.ElementType>={ads:LayoutGrid,overview:ChartNoAxesCombined,hooks:Quote,messaging:MessageSquare,offers:Tag,products:Package,landing:Globe,creators:UsersRound};
export interface ProfileTab{id:string;label:string;count?:number;content:React.ReactNode}
export function ProfileTabs({tabs}:{tabs:ProfileTab[]}){
const [active,setActive]=useUrlState("tab",tabs[0]?.id??"",tabs.map(t=>t.id));
const current=tabs.find(t=>t.id===active)??tabs[0];
return <div className="flex flex-col gap-5">
  <div className="bp-tab-wrap"><nav className="bp-tabs" role="tablist" aria-label="Brand profile sections">{tabs.map((t,i)=>{
    const Icon=icons[t.id]??LayoutGrid;
    return <button key={t.id} type="button" className={"bp-tab"+(t.id===active?" bp-tab-active":"")} role="tab" aria-selected={t.id===active} onClick={()=>{setActive(t.id);window.scrollTo({top:Math.min(window.scrollY,230),behavior:"smooth"});}}>
      <span className="bp-tab-upper"><span className="bp-tab-num"><DisplayNumber value={String(i+1).padStart(2,"0")} size="mini"/></span><Icon className="size-4"/></span>
      <span className="bp-tab-label">{t.label} {t.count!==undefined && <span className="bp-tab-count"><DisplayNumber value={t.count} size="mini" compact/></span>}</span>
    </button>
  })}</nav></div>
  <div className="animate-enter min-w-0" key={current?.id} role="tabpanel">{current?.content}</div>
</div>}

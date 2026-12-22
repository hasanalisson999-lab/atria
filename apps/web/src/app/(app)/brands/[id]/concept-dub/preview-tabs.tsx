"use client";
import { useEffect, useRef } from "react";
import { useUrlState } from "@/lib/url-state";
import { LayoutGrid, ChartNoAxesCombined, Quote, MessageSquare, Tag, Package, Globe, UsersRound } from "@/components/icons";
const icons: Record<string, React.ElementType> = {
  ads: LayoutGrid,
  overview: ChartNoAxesCombined,
  hooks: Quote,
  messaging: MessageSquare,
  offers: Tag,
  products: Package,
  landing: Globe,
  creators: UsersRound,
};
export interface ProfileTab {
  id: string;
  label: string;
  count?: number;
  content: React.ReactNode;
}
export function ProfileTabs({ tabs }: { tabs: ProfileTab[] }) {
  const [active, setActive] = useUrlState(
    "tab",
    tabs[0]?.id ?? "",
    tabs.map((t) => t.id),
  );
  const nav = useRef<HTMLElement>(null);
  const current = tabs.find((t) => t.id === active) ?? tabs[0];
  useEffect(() => {
    const row = nav.current,
      item = row?.querySelector<HTMLElement>("[aria-selected=true]");
    if (row && item)
      row.scrollTo({
        left: item.offsetLeft - (row.clientWidth - item.offsetWidth) / 2,
        behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "instant" : "smooth",
      });
  }, [active]);
  function select(i: number) {
    const tab = tabs[i];
    if (!tab) return;
    setActive(tab.id);
    const top = nav.current?.parentElement?.parentElement?.getBoundingClientRect().top;
    if (top != null && top < 64) window.scrollBy(0, top - 64);
  }
  return (
    <div className="dub-sections flex flex-col gap-5">
      <div className="bp-tab-wrap">
        <nav ref={nav} className="bp-tabs" role="tablist" aria-label="Brand profile sections">
          {tabs.map((t, i) => {
            const Icon = icons[t.id] ?? LayoutGrid;
            return (
              <button
                key={t.id}
                id={"dub-" + t.id}
                aria-controls="dub-content"
                type="button"
                className={"bp-tab" + (t.id === active ? " bp-tab-active" : "")}
                role="tab"
                tabIndex={t.id === active ? 0 : -1}
                aria-selected={t.id === active}
                onClick={() => select(i)}
                onKeyDown={(e) => {
                  const j = (
                    {
                      ArrowRight: (i + 1) % tabs.length,
                      ArrowLeft: (i + tabs.length - 1) % tabs.length,
                      Home: 0,
                      End: tabs.length - 1,
                    } as Record<string, number>
                  )[e.key];
                  if (j == null) return;
                  e.preventDefault();
                  select(j);
                  nav.current?.querySelectorAll("button")[j]?.focus({ preventScroll: true });
                }}
              >
                <Icon size={15} />
                {t.label}
                {t.count !== undefined && <span className="bp-tab-count">{t.count.toLocaleString("en")}</span>}
              </button>
            );
          })}
        </nav>
      </div>
      <div
        className="dub-enter min-w-0"

        id="dub-content"
        aria-labelledby={"dub-" + active}
        role="tabpanel"
      >
        {active !== "creators" && current?.content}
        <div hidden={active !== "creators"}>{tabs.find((t) => t.id === "creators")?.content}</div>
      </div>
    </div>
  );
}

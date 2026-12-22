"use client";
/* eslint-disable @next/next/no-img-element -- signed media, stored previews and platform favicons */
import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Globe,
  Package,
  ArrowDownWideNarrow,
  X,
  ArrowLeft,
  ImageOff,
} from "@/components/icons";

import { useUrlState } from "@/lib/url-state";
import type { LandingPagePreview } from "@/lib/server/context-preview";
import type { Destination, Evidence, Item } from "./research";
import { Ranks, percent } from "./charts";
import { SearchField } from "./controls";
import { Panel, DiscoverResults } from "./analysis";

export function Picture({ urls, alt = "" }: { urls: (string | null | undefined)[]; alt?: string }) {
  const [index, setIndex] = useState(0);
  const src = urls.filter(Boolean)[index];
  return src ? (
    <img src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" onError={() => setIndex(index + 1)} />
  ) : (
    <ImageOff aria-label="Image unavailable" size={22} opacity={0.35} />
  );
}
function titleOf(item: Item) {
  return item.url ? new URL(item.url).host.replace(/^www\./, "") : "";
}
function Source({ url, label }: { url: string; label: string }) {
  return (
    <a className="dub-source" href={url} target="_blank" rel="noopener noreferrer">
      {label}
      <ArrowUpRight size={15} />
    </a>
  );
}
function useSelection(key: string) {
  const [picked, select] = useUrlState<string>(key, "");
  const area = useRef<HTMLDivElement>(null);
  const lastIndex = useRef(0);
  function show(id: string, button?: HTMLButtonElement) {
    if (button && area.current)
      lastIndex.current = Array.from(area.current.querySelectorAll(".dub-record")).indexOf(button);
    select(id);
    requestAnimationFrame(() => {
      const target = id
        ? area.current
        : (area.current?.querySelectorAll<HTMLButtonElement>(".dub-record")[lastIndex.current] ?? area.current);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: id ? "start" : "center" });
    });
  }
  return { picked, show, area };
}
function active(ads: Evidence[]) {
  return ads.filter((ad) => ad.active).length;
}
function Samples({ ads }: { ads: Evidence[] }) {
  return (
    <span className="dub-samples">
      {ads.slice(0, 3).map((a) => (
        <span key={a.id}>
          <Picture urls={[a.image, a.saved]} />
        </span>
      ))}
      <b>{ads.length}</b>
    </span>
  );
}
function Related({ ads, brandId }: { ads: Evidence[]; brandId: string }) {
  const [live, setLive] = useState(false);
  const sorted = ads.filter((a) => !live || a.active).sort((a, b) => (b.days ?? -1) - (a.days ?? -1));
  if (!ads.length) return <p className="dub-empty">No creatives in this library link to this item.</p>;
  return (
    <>
      <div className="dub-between dub-discover">
        <div>
          <h2>
            Linked creatives <span>{sorted.length}</span>
          </h2>
          <p>Longest run first</p>
        </div>
        <div role="group" aria-label="Linked creatives" className="dub-switch">
          <button aria-pressed={!live} onClick={() => setLive(false)}>
            All <small>{ads.length}</small>
          </button>
          <button aria-pressed={live} onClick={() => setLive(true)}>
            Active <small>{active(ads)}</small>
          </button>
        </div>
      </div>
      <DiscoverResults key={String(live)} initial={[]} ids={sorted.map((a) => a.id)} brandId={brandId} />
    </>
  );
}
function Back({ label, back }: { label: string; back: () => void }) {
  return (
    <button className="dub-return" onClick={back}>
      <ArrowLeft size={16} /> {label}
    </button>
  );
}
function PriceNote({ item }: { item: Item }) {
  return (
    <p>
      {item.archived
        ? "Store page unavailable on " + item.observed
        : item.listing
          ? "Store price observed " + item.observed
          : item.source === "Product page"
            ? "Image from a linked creative"
            : item.source === "Catalog"
              ? "Saved store listing"
              : "Observed in a product card"}
    </p>
  );
}
export function Products({ items, brandId }: { items: Item[]; brandId: string }) {
  const [q, setQ] = useState(""),
    [filter, setFilter] = useState("all"),
    [sort, setSort] = useState("ads");
  const { picked, show, area } = useSelection("product");
  const results = items.filter(
    (i) =>
      (i.title + " " + titleOf(i)).toLowerCase().includes(q.trim().toLowerCase()) &&
      (filter === "all" ||
        (filter === "linked"
          ? i.ads.length
          : filter === "priced"
            ? i.price
            : filter === "active"
              ? active(i.ads)
              : i.source === "Catalog")),
  );
  if (sort === "name") results.sort((a, b) => a.title.localeCompare(b.title));
  if (sort === "active") results.sort((a, b) => active(b.ads) - active(a.ads));
  const item = items.find((i) => (i.url ?? i.title) === picked);
  return (
    <div ref={area} tabIndex={-1} className="dub-stack dub-research">
      {item ? (
        <>
          <Back label="All products" back={() => show("")} />
          <div className="dub-showcase dub-enter">
            <div className="dub-product-image">
              <Picture urls={item.images} alt={item.title} />
            </div>
            <div>
              <span className="dub-tools">
                <Package size={16} /> {item.source}
              </span>
              <h2>{item.title}</h2>
              <strong>{item.price ?? "Price unavailable"}</strong>
              <PriceNote item={item} />
              {item.url && <Source url={item.url} label={titleOf(item) + new URL(item.url).pathname} />}
            </div>
          </div>
          <Related ads={item.ads} brandId={brandId} />
        </>
      ) : (
        <>
          <div className="dub-between">
            <div className="dub-subnav" role="group" aria-label="Filter products">
              {(
                [
                  ["all", "All products", items.length],
                  ["linked", "With creatives", items.filter((i) => i.ads.length).length],
                  ["active", "Active ads", items.filter((i) => active(i.ads)).length],
                  ["priced", "Priced", items.filter((i) => i.price).length],
                  ["store", "Store catalog", items.filter((i) => i.source === "Catalog").length],
                ] as const
              ).map(([v, label, count]) => (
                <button key={v} aria-pressed={filter === v} onClick={() => setFilter(v)}>
                  {label}
                  <small>{count}</small>
                </button>
              ))}
            </div>
            <div className="dub-tools">
              <SearchField placeholder="Search products" value={q} onChange={setQ} />
              <label className="dub-filter">
                <ArrowDownWideNarrow size={16} />
                <select aria-label="Sort products" value={sort} onChange={(e) => setSort(e.target.value)}>
                  <option value="ads">Most creatives</option>
                  <option value="active">Most active</option>
                  <option value="name">Name A–Z</option>
                </select>
                <ChevronDown size={14} />
              </label>
            </div>
          </div>
          {!results.length ? (
            <p className="dub-empty">
              {items.length ? "No products match these filters." : "No product links or saved catalog items."}
            </p>
          ) : (
            <div className="dub-merch">
              <div className="dub-row-head">
                <span>Product · {results.length}</span>
                <span>Observed price</span>
                <span>Creatives</span>
                <span>Active</span>
                <span>Destination</span>
              </div>
              {results.map((i) => (
                <div key={i.url ?? i.title} className="dub-line">
                  <button className="dub-record" onClick={(e) => show(i.url ?? i.title, e.currentTarget)}>
                    <span className="dub-item-name">
                      <span className="dub-shot">
                        <Picture urls={i.images} />
                      </span>
                      <span>
                        {i.title}
                        <small>{i.archived ? "Archived listing" : i.source}</small>
                      </span>
                    </span>
                    <span>{i.price ?? "—"}</span>
                    <Samples ads={i.ads} />
                    <span className="dub-live-count" data-live={!!active(i.ads)}>
                      {active(i.ads)}
                    </span>
                    <ChevronRight className="dub-open" size={16} />
                  </button>
                  {i.url && <Source url={i.url} label={titleOf(i)} />}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
function SiteIcon({ domain }: { domain: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <Globe size={16} />
  ) : (
    <img
      width={16}
      height={16}
      alt=""
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(true)}
      src={"https://www.google.com/s2/favicons?sz=64&domain=" + encodeURIComponent(domain)}
    />
  );
}
function SavedPreview({ page }: { page: Destination }) {
  const id = page.ads[0]!.id;
  const [preview, setPreview] = useState<LandingPagePreview | null | undefined>();
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/ads/" + id + "/landing-preview", { signal: controller.signal })
      .then((r) => r.json())
      .then((data) => setPreview(data.preview ?? null))
      .catch(() => {
        if (!controller.signal.aborted) setPreview(null);
      });
    return () => controller.abort();
  }, [id]);
  return preview ? (
    <div className="dub-saved">
      {preview.image && <Picture urls={[preview.image]} />}
      <h3>{preview.title}</h3>
      <p>{preview.description}</p>
      {preview.price && <p>{preview.price}</p>}
    </div>
  ) : preview === null ? (
    <div className="dub-format-list">
      <h3>Creative formats</h3>
      {[...new Set(page.ads.map((a) => a.format))].map((format) => (
        <span key={format}>
          {format} <b>{page.ads.filter((a) => a.format === format).length}</b>
        </span>
      ))}
    </div>
  ) : (
    <p>Checking saved previews…</p>
  );
}
function pageType(page: Destination) {
  const path = new URL(page.url).pathname;
  if (path === "/") return "Homepage";
  if (/\/(products?|p|pd|t)\/[^/]+/i.test(path)) return "Product";
  if (/\/(collections?|categories|category)\//i.test(path)) return "Collection";
  if (/\/blogs?\//i.test(path)) return "Blog";
  return "Other pages";
}
function groups(pages: Destination[], by: (p: Destination) => string) {
  const counts = new Map<string, number>();
  pages.forEach((p) => counts.set(by(p), (counts.get(by(p)) ?? 0) + p.ads.length));
  return Array.from(counts, ([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n);
}
export function Landing({ pages, brandId, items }: { pages: Destination[]; brandId: string; items: Item[] }) {
  const [q, setQ] = useState(""),
    [host, setHost] = useState(""),
    [kind, setKind] = useState(""),
    [sort, setSort] = useState("all");
  const { picked, show, area } = useSelection("destination");
  const domains = groups(pages, (p) => p.host),
    types = groups(pages, pageType);
  const total = domains.reduce((sum, d) => sum + d.n, 0);
  const shown = pages.filter(
    (p) =>
      (!host || host === p.host) &&
      (!kind || kind === pageType(p)) &&
      p.label.toLowerCase().includes(q.trim().toLowerCase()),
  );
  if (sort === "active") shown.sort((a, b) => active(b.ads) - active(a.ads));
  const page = pages.find((p) => p.label === picked);
  const product =
    page &&
    items.find(
      (i) => i.url && titleOf(i) === page.host && new URL(i.url).pathname === new URL(page.url).pathname && i.listing,
    );
  if (!pages.length) return <p className="dub-empty">No landing URLs recorded.</p>;
  return (
    <div ref={area} tabIndex={-1} className="dub-stack dub-research">
      {page ? (
        <>
          <Back label="All destinations" back={() => show("")} />
          <div className="dub-page-focus dub-enter">
            <div>
              <span className="dub-tools">
                <SiteIcon domain={page.host} />
                {page.host} · {pageType(page)}
              </span>
              <h2>{page.label}</h2>
              <p>
                {page.ads.length} of {total} linked creatives · {percent(page.ads.length, total)}
              </p>
              <Source url={page.url} label="Open landing page" />
            </div>
            {product ? (
              <div className="dub-page-item">
                <Picture urls={product.images} />
                <div>
                  <h3>{product.title}</h3>
                  {product.price}
                  <PriceNote item={product} />
                </div>
              </div>
            ) : (
              <SavedPreview page={page} />
            )}
          </div>
          <Related ads={page.ads} brandId={brandId} />
        </>
      ) : (
        <>
          <div className="dub-pair">
            <Panel title="Top domains" hint={total + " linked creatives · Select a domain to filter URLs"}>
              <Ranks
                items={domains}
                total={total}
                selected={host}
                onPick={(s) => setHost(s === host ? "" : s)}
                icon={(s) => <SiteIcon domain={s} />}
                limit={4}
              />
            </Panel>
            <Panel title="Page types" hint="Grouped by URL path · Select a type to filter URLs">
              <Ranks
                items={types}
                total={total}
                tone="green"
                selected={kind}
                onPick={(s) => setKind(s === kind ? "" : s)}
                limit={4}
              />
            </Panel>
          </div>
          <div className="dub-between">
            <div className="dub-tools">
              <h2>Destinations · {shown.length}</h2>
              {host && (
                <button className="dub-more" onClick={() => setHost("")}>
                  {host}
                  <X size={14} />
                </button>
              )}
              {kind && (
                <button className="dub-more" onClick={() => setKind("")}>
                  {kind}
                  <X size={14} />
                </button>
              )}
            </div>
            <div className="dub-tools">
              <SearchField placeholder="Search URLs" value={q} onChange={setQ} />
              <label className="dub-filter">
                <ArrowDownWideNarrow size={16} />
                <select aria-label="Sort destinations" value={sort} onChange={(e) => setSort(e.target.value)}>
                  <option value="all">Most creatives</option>
                  <option value="active">Most active</option>
                </select>
                <ChevronDown size={14} />
              </label>
            </div>
          </div>
          {!shown.length ? (
            <p className="dub-empty">No matching URLs.</p>
          ) : (
            <div className="dub-urls">
              <div className="dub-row-head">
                <span>Domain and path</span>
                <span>Page type</span>
                <span>Creatives</span>
                <span>Active</span>
                <span>Share of linked creatives</span>
              </div>
              {shown.map((p) => (
                <div key={p.label} className="dub-line">
                  <button className="dub-record" onClick={(e) => show(p.label, e.currentTarget)}>
                    <span className="dub-item-name">
                      <SiteIcon domain={p.host} />
                      <span title={p.label}>
                        {pageType(p) === "Homepage" ? "Homepage" : new URL(p.url).pathname}
                        <small>{p.host}</small>
                      </span>
                    </span>
                    <span>{pageType(p)}</span>
                    <Samples ads={p.ads} />
                    <span className="dub-live-count" data-live={!!active(p.ads)}>
                      {active(p.ads)}
                    </span>
                    <span className="dub-share">
                      <span>
                        <i style={{ width: (p.ads.length / total) * 100 + "%" }} />
                      </span>
                      {percent(p.ads.length, total)}
                    </span>
                  </button>
                  <a
                    className="dub-source"
                    href={p.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={"Open " + p.label}
                  >
                    <ArrowUpRight size={17} />
                  </a>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

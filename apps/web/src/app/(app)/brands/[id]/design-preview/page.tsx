import {
  BadgeCheck,
  ArrowUpRight,
  UsersRound,
  Activity,
  BadgeDollarSign,
  CalendarClock,
  ChevronRight,
  Clock3,
  Film,
  Flame,
  Layers,
  Megaphone,
  MousePointerClick,
  Package,
  Quote,
  Sparkles,
} from "lucide-react";
import { creatorSearchScope } from "@signal/shared";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { AnimatedNumber } from "@/components/animated-number";
import { BrandAvatar } from "@/components/brand-avatar";
import { notFound } from "next/navigation";
import { PreviewActions } from "./preview-actions";
import "./preview.css";
import { BrandAds } from "./preview-ads";

import { CreatorSearch } from "@/components/brands/creator-search";
import { HookExplorer } from "@/components/brands/hook-explorer";
import { ProfileTabs } from "./preview-tabs";

import { AdGrid } from "@/components/feed/ad-grid";
import { EmptyState, ErrorState, SkeletonBlock } from "@/components/states";
import { WebsiteAddress } from "@/components/website-address";
import { getBrand, getBrandAdCounts, getFeed } from "@/lib/server/ads";
import { getBrandProfile, type BrandProfile, type Counted } from "@/lib/server/brand-profile";
import { cn } from "@/lib/utils";

export const metadata = { title: "Brand design preview", robots: { index: false, follow: false } };

const compact = (n: number) => Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);

/** Borderless Tracking-style Bento Card */
function Card({
  title,
  icon: Icon,
  children,
  className,
  hint,
}: {
  title: string;
  icon?: React.ElementType;
  children: React.ReactNode;
  className?: string;
  hint?: string;
}) {
  return (
    <section
      className={cn(
        "bp-panel flex min-w-0 flex-col gap-5 p-5 sm:p-6",
        className,
      )}
    >
      <div className="flex items-center gap-2.5">
        {Icon && <span className="bp-panel-icon"><Icon className="size-4" /></span>}
        <h3 className="text-[13.5px] font-semibold tracking-tight text-foreground">{title}</h3>
        {hint && <span className="ml-auto text-[11.5px] text-muted-foreground">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

function Bars({ items, unit = "" }: { items: Counted[]; unit?: string }) {
  const max = Math.max(1, ...items.map((i) => i.n));
  if (!items.length) return <p className="text-sm text-muted-foreground">Not enough data yet.</p>;
  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((i, k) => (
        <li key={i.label} className="flex flex-col gap-1">
          <div className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="truncate font-medium capitalize text-foreground">{i.label}</span>
            <span className="shrink-0 font-mono text-[11.5px] text-muted-foreground tabular-nums">
              {i.n}
              {unit}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]">
            <div
              className={cn(
                "h-full origin-left animate-[grow_900ms_var(--ease-out-quart)_both] rounded-full",
                k === 0 ? "bg-blue-600 dark:bg-blue-400" : "bg-foreground/65",
              )}
              style={{ width: `${(i.n / max) * 100}%`, animationDelay: `${k * 50}ms` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Cadence({ data }: { data: BrandProfile["cadence"] }) {
  const max = Math.max(1, ...data.map((d) => d.n));
  const total = data.reduce((a, d) => a + d.n, 0);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex h-36 items-end gap-1.5 rounded-[16px] bg-white p-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] dark:bg-[#1a1a22]">
        {data.map((d, i) => (
          <div key={d.week} className="group/bar relative flex h-full flex-1 items-end">
            <div
              className={cn(
                "w-full origin-bottom animate-[growy_800ms_var(--ease-out-quart)_both] rounded-t-md transition-colors",
                d.n
                  ? "bg-gradient-to-t from-sky-400/85 to-blue-600/95 group-hover/bar:from-sky-500 group-hover/bar:to-blue-600"
                  : "bg-slate-200/80 dark:bg-white/[0.08]",
              )}
              style={{ height: `${Math.max(5, (d.n / max) * 100)}%`, animationDelay: `${i * 18}ms` }}
            />
            <span className="pointer-events-none absolute -top-7 left-1/2 z-10 -translate-x-1/2 rounded-md bg-foreground px-2 py-0.5 font-mono text-[10.5px] whitespace-nowrap text-background opacity-0 shadow-md transition-opacity group-hover/bar:opacity-100">
              {d.n} · {new Date(d.week).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
            </span>
          </div>
        ))}
      </div>
      <div className="flex justify-between font-mono text-[11px] text-muted-foreground">
        <span>{new Date(data[0]!.week).toLocaleDateString("en-GB", { month: "short", year: "2-digit" })}</span>
        <span>{total.toLocaleString()} new creatives in 6 months</span>
        <span>this week</span>
      </div>
    </div>
  );
}

function Chips({ items, max }: { items: Counted[]; max: number }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((k) => {
        const w = k.n / max;
        return (
          <span
            key={k.label}
            className={cn(
              "rounded-full px-3 py-1 transition-colors",
              w > 0.66
                ? "bg-foreground text-[13px] font-semibold text-background"
                : w > 0.33
                  ? "bg-blue-500/12 text-[13px] font-medium text-blue-700 dark:text-blue-300"
                  : "bg-white text-[12px] text-foreground shadow-2xs dark:bg-[#1c1c25]",
            )}
          >
            {k.label} <span className="font-mono text-[11px] opacity-65">{k.n}</span>
          </span>
        );
      })}
    </div>
  );
}

async function Body({ params }: { params: PageProps<"/brands/[id]">["params"] }) {
  await connection();
  const { id } = await params;
  const brand = await getBrand(id);
  if (!brand.ok) return <ErrorState reason={brand.reason} />;
  if (!brand.data) return <ErrorState title="Brand not found" reason="It may have been removed." />;
  const b = brand.data;
  const [profileR, feed, winnersR, platformCounts] = await Promise.all([
    getBrandProfile(b.id, b.name),
    getFeed({ niche: "everything", brandId: id, sort: "newest", limit: 60 }),
    getFeed({ niche: "everything", brandId: id, sort: "longest", active: true, limit: 10 }),
    getBrandAdCounts(b.id),
  ]);
  const p = profileR.ok ? profileR.data : null;
  const winners = winnersR.ok ? winnersR.data.ads : [];
  const newThisMonth = p ? p.cadence.slice(-4).reduce((a, d) => a + d.n, 0) : 0;
  const topHook = p?.hooks[0];
  const cadence = p?.cadence.slice(-12) ?? [];
  const cadenceMax = Math.max(1, ...cadence.map(d => d.n));

  const kpis: { icon: React.ElementType; label: string; value: number; suffix?: string; accent?: string }[] = [
    { icon: Layers, label: "Unique creatives", value: platformCounts?.all ?? p?.creatives ?? b.ads },
    { icon: Megaphone, label: "Active now", value: p?.active ?? b.active_ads, accent: "text-emerald-600 dark:text-emerald-400" },
    { icon: CalendarClock, label: "New (4 weeks)", value: newThisMonth, accent: "text-sky-600 dark:text-sky-400" },
    { icon: Clock3, label: "Longest running", value: b.longest_days ?? 0, suffix: "d" },
  ];

  return (
    <div className="bp-preview flex flex-col gap-7 pb-10">
      <header className="bp-header">
        <div className="bp-identity">
          <div className="flex min-w-0 flex-1 items-center gap-5">
            <BrandAvatar name={b.name} src={b.logo_url} fallbackSrc={b.logo_small} domain={b.domain} className="bp-avatar size-20 shrink-0 text-3xl sm:size-24" />
            <div className="min-w-0 flex-1">
              <div className="bp-eyebrow">Brand intelligence <span className="bp-live-dot" /> Profile</div>
              <div className="mt-1 flex flex-wrap items-center gap-2.5">
                <h1 className="font-display text-[36px] font-semibold leading-none tracking-[-0.06em] sm:text-[44px]">{b.name}</h1>
                <BadgeCheck className="size-5 shrink-0 text-blue-600" />
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-muted-foreground">
                {b.category && <span className="capitalize">{b.category}</span>}
                {b.domain && <WebsiteAddress domain={b.domain} variant="inline" className="bp-website" />}
                {b.pages > 1 && <span>{b.pages} regional pages</span>}
                {b.page_likes ? <span className="inline-flex items-center gap-1.5"><UsersRound className="size-3.5" />{compact(b.page_likes)} followers</span> : null}
              </div>
            </div>
          </div>
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <PreviewActions status={b.status} />
            {b.ads_synced_at && <span className="text-[11px] text-muted-foreground">Last updated {new Date(b.ads_synced_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>}
          </div>
        </div>
        <div className="bp-metrics-heading"><span>Advertising at a glance</span><span className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground"><Activity className="size-3.5" /> Library data</span></div>
        <dl className="bp-metric-grid">
          {kpis.map((k, index) => (
            <div key={k.label} className="bp-metric" data-tone={index}>
              <dt className="flex items-center justify-between gap-2 text-[13px] font-medium">
                <span className="flex items-center gap-2"><k.icon className="size-[17px]" />{k.label}</span>
                <ArrowUpRight className="size-4 opacity-45" />
              </dt>
              <dd className="mt-2 font-display text-[42px] leading-none font-semibold tracking-[-0.055em] tabular-nums">
                <AnimatedNumber value={k.value} />{k.suffix && <span className="ml-1 text-[24px]">{k.suffix}</span>}
              </dd>
              {index === 2 && cadence.length > 0 ? <div className="bp-mini-chart" aria-label="Recent weekly creative launches">{cadence.map(d => <span key={d.week} title={d.n + " creatives"} style={{height: Math.max(7, d.n / cadenceMax * 100) + "%"}} />)}</div>
                : index === 1 ? <div className="bp-meter"><span style={{width: Math.min(100,k.value / Math.max(1,kpis[0]!.value)*100)+"%"}} /></div>
                : <div className="bp-metric-spacer" />}
              <span className="bp-metric-caption">{["Across all platforms","Currently running","Past 28 days","Longest observed runtime"][index]}</span>
            </div>
          ))}
        </dl>
      </header>

      {!p ? (
        <ErrorState reason={profileR.ok ? "" : profileR.reason} />
      ) : (
        <ProfileTabs
          tabs={[
            {
              id: "ads",
              label: "Creatives",
              count: platformCounts?.all ?? (feed.ok ? feed.data.total : undefined),
              content:
                feed.ok && feed.data.ads.length ? (
                  <BrandAds
                    key={b.id}
                    ads={feed.data.ads}
                    brandId={b.id}
                    total={feed.data.total}
                    counts={platformCounts}
                  />
                ) : (
                  <EmptyState icon={Megaphone} title="No cached creatives" description="This design preview does not start ad collection." />
                ),
            },
            {
              id: "overview",
              label: "Creative insights",
              content: (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                  <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground lg:col-span-3">
                    {summary(b.name, p, newThisMonth)}
                  </p>
                  <Card title="Proven winners" icon={Flame} hint="Active, longest running" className="lg:col-span-3">
                    {winners.length ? (
                      <AdGrid ads={winners} layout="row" />
                    ) : (
                      <p className="text-sm text-muted-foreground">No active ads right now.</p>
                    )}
                  </Card>
                  <Card title="Launch cadence" icon={CalendarClock} hint="New creatives per week" className="lg:col-span-2">
                    <Cadence data={p.cadence} />
                  </Card>
                  <Card title="How long ads run" icon={Clock3}>
                    <Bars items={p.longevity} />
                  </Card>
                  <Card title="At a glance" icon={Sparkles} className="lg:col-span-3">
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      {[
                        {
                          k: "Top hook",
                          v: topHook ? `“${topHook.text}”` : "—",
                          sub: topHook ? `${topHook.maxDays}d longest run` : "",
                        },
                        {
                          k: "Main offer",
                          v: p.offers[0]?.label ?? "No explicit offers",
                          sub: p.offers[0] ? `${p.offers[0].n} creatives` : "",
                        },
                        {
                          k: "Go-to CTA",
                          v: p.ctas[0]?.label ?? "—",
                          sub: p.ctas[0] ? `${p.ctas[0].n} creatives` : "",
                        },
                        {
                          k: "Price range",
                          v: p.prices ? `${p.prices.currency}${p.prices.min} – ${p.prices.currency}${p.prices.max}` : "—",
                          sub: p.prices ? `median ${p.prices.currency}${p.prices.median}` : "",
                        },
                        {
                          k: "Main format",
                          v: p.formats[0]?.label ?? "—",
                          sub: p.formats[0]
                            ? `${Math.round((p.formats[0].n / Math.max(1, p.creatives)) * 100)}% of creatives`
                            : "",
                        },
                        {
                          k: "Copy length",
                          v: `${p.copy.avgWords} words avg`,
                          sub: `${p.copy.shortShare}% short · ${p.copy.longShare}% long-form`,
                        },
                        {
                          k: "Emoji in copy",
                          v: `${p.copy.emojiShare}%`,
                          sub: `${p.copy.questionShare}% open with a question`,
                        },
                        {
                          k: "Markets",
                          v: p.countries.slice(0, 4).map((c) => c.label).join(" ") || "Global",
                          sub: `${p.countries.length} countries seen`,
                        },
                      ].map((x) => (
                        <div
                          key={x.k}
                          className="flex flex-col gap-1 bp-insight-cell p-4"
                        >
                          <span className="text-[11.5px] text-muted-foreground">{x.k}</span>
                          <span className="line-clamp-2 text-[13.5px] font-semibold text-foreground">{x.v}</span>
                          {x.sub && <span className="text-[11.5px] text-muted-foreground">{x.sub}</span>}
                        </div>
                      ))}
                    </div>
                  </Card>
                </div>
              ),
            },
            {
              id: "hooks",
              label: "Hooks",
              count: p.hooks.length,
              content: p.hooks.length ? (
                <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm text-muted-foreground">
                      Every opening line {b.name} uses, ranked by how long it kept running.{" "}
                      {p.analyzed
                        ? `${p.analyzed} come from AI video breakdowns.`
                        : "Opening ads adds AI-detected video hooks here."}
                    </p>
                    {platformCounts.video > 0 && (
                      <Link
                        href={`/brands/${b.id}/design-preview?tab=ads&format=video`}
                        className="inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-full bg-[#f5f6f9] px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-[#ecedf2] dark:bg-[#14141a] dark:hover:bg-[#1e1e28]"
                      >
                        <Film className="size-3.5 text-muted-foreground" />
                        Videos only
                        <span className="font-mono text-[11px] text-muted-foreground">{platformCounts.video}</span>
                      </Link>
                    )}
                  </div>
                  <HookExplorer hooks={p.hooks} brandId={b.id} brandName={b.name} />
                </div>
              ) : (
                <EmptyState icon={Quote} title="No hooks yet" description="Hooks appear once the brand's ads are collected." />
              ),
            },
            {
              id: "messaging",
              label: "Messaging",
              content: (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <Card title="Words they repeat" icon={Quote} hint="Across unique creatives" className="lg:col-span-2">
                    {p.keywords.length ? (
                      <Chips items={p.keywords} max={p.keywords[0]!.n} />
                    ) : (
                      <p className="text-sm text-muted-foreground">Not enough copy yet.</p>
                    )}
                  </Card>
                  <Card title="Signature phrases" icon={Sparkles}>
                    <Bars items={p.phrases.slice(0, 12)} />
                  </Card>
                  <Card title="Headlines" icon={Megaphone}>
                    <ul className="flex flex-col gap-1.5">
                      {p.headlines.slice(0, 14).map((h) => (
                        <li
                          key={h.label}
                          className="flex items-center justify-between gap-3 bp-data-row px-1 py-3 text-[13px]"
                        >
                          <span className="line-clamp-1 font-medium text-foreground">{h.label}</span>
                          <span className="shrink-0 font-mono text-[11.5px] text-muted-foreground">×{h.n}</span>
                        </li>
                      ))}
                    </ul>
                  </Card>
                  {(p.aiAngles.length > 0 || p.aiAudiences.length > 0) && (
                    <Card title="AI-detected angles & audiences" icon={Sparkles} className="lg:col-span-2">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <ul className="flex flex-col gap-2 text-sm">
                          {p.aiAngles.map((a) => (
                            <li key={a.label} className="rounded-xl bg-white p-3 shadow-2xs dark:bg-[#1a1a22]">
                              {a.label}
                            </li>
                          ))}
                        </ul>
                        <ul className="flex flex-col gap-2 text-sm">
                          {p.aiAudiences.map((a) => (
                            <li key={a.label} className="rounded-xl bg-blue-500/10 p-3 text-foreground">
                              {a.label}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </Card>
                  )}
                </div>
              ),
            },
            {
              id: "offers",
              label: "Offers & pricing",
              count: p.offers.length,
              content: (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                  <Card title="Offer playbook" icon={BadgeDollarSign} hint="Share of unique creatives" className="lg:col-span-2">
                    {p.offers.length ? (
                      <ul className="grid gap-2.5 sm:grid-cols-2">
                        {p.offers.map((o) => (
                          <li
                            key={o.label}
                            className="flex flex-col gap-2 bp-insight-cell p-4"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-sm font-semibold text-foreground">{o.label}</span>
                              <span className="rounded-full bg-foreground px-2 py-0.5 font-mono text-[11px] font-semibold text-background">
                                {Math.round((o.n / Math.max(1, p.creatives)) * 100)}%
                              </span>
                            </div>
                            {o.examples.slice(0, 2).map((e) => (
                              <p key={e} className="line-clamp-2 text-xs text-muted-foreground">
                                “…{e}…”
                              </p>
                            ))}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        No explicit offers found: this brand sells on product, not discounts.
                      </p>
                    )}
                  </Card>
                  <div className="flex flex-col gap-4">
                    <Card title="Price points" icon={BadgeDollarSign}>
                      {p.prices ? (
                        <div className="flex flex-col gap-3">
                          <div className="flex items-end justify-between bp-insight-cell p-4">
                            {(["min", "median", "max"] as const).map((k) => (
                              <div key={k} className="flex flex-col">
                                <span className="text-[11px] text-muted-foreground capitalize">{k}</span>
                                <span className="font-display text-2xl font-bold tracking-[-0.04em] text-foreground">
                                  {p.prices!.currency}
                                  {p.prices![k]}
                                </span>
                              </div>
                            ))}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {p.prices.count} prices seen in ads and product cards.
                          </p>
                        </div>
                      ) : (
                        <p className="text-sm text-muted-foreground">No prices shown in their ads.</p>
                      )}
                    </Card>
                    <Card title="Discount levels" icon={BadgeDollarSign}>
                      {p.discounts.length ? (
                        <div className="flex flex-wrap gap-1.5">
                          {p.discounts.map((d) => (
                            <span
                              key={d}
                              className="rounded-full bg-blue-600 px-3 py-1 font-mono text-xs font-semibold text-white"
                            >
                              {d}% off
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-sm text-muted-foreground">No percentage discounts used.</p>
                      )}
                    </Card>
                  </div>
                </div>
              ),
            },
            {
              id: "products",
              label: "Products",
              count: p.products.length,
              content: p.products.length ? (
                <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                  {p.products.map((pr, i) => (
                    <a
                      key={pr.title}
                      href={pr.link ?? undefined}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="group/p flex flex-col overflow-hidden rounded-[20px] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03),0_0_0_1px_rgba(0,0,0,0.045)] transition-all hover:-translate-y-0.5 hover:shadow-md dark:bg-[#14141a] dark:shadow-[0_0_0_1px_rgba(255,255,255,0.06)]"
                      style={{ animation: "var(--animate-enter)", animationDelay: `${Math.min(i, 18) * 30}ms` }}
                    >
                      <div className="flex aspect-square items-center justify-center overflow-hidden bg-[#f5f6f9] p-3 dark:bg-[#101016]">
                        {pr.image && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={pr.image}
                            alt=""
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            className="max-h-full max-w-full object-contain transition-transform duration-500 group-hover/p:scale-105"
                          />
                        )}
                      </div>
                      <div className="flex flex-1 flex-col gap-1 p-3">
                        <span className="line-clamp-2 text-[13px] font-medium text-foreground">{pr.title}</span>
                        <span className="mt-auto flex items-center justify-between text-xs text-muted-foreground">
                          <span className="font-semibold text-foreground">{pr.price ?? ""}</span>
                          <span>
                            in {pr.ads} ad{pr.ads === 1 ? "" : "s"}
                          </span>
                        </span>
                      </div>
                    </a>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={Package}
                  title="No product cards"
                  description="This brand's ads don't use catalog / product cards."
                />
              ),
            },
            {
              id: "landing",
              label: "Landing pages",
              count: p.landingPages.length,
              content: (
                <Card title="Where the ads send people" icon={MousePointerClick} hint="Unique creatives per page">
                  <ul className="flex flex-col gap-2">
                    {p.landingPages.map((l) => (
                      <li
                        key={l.label}
                        className="flex items-center gap-3 bp-data-row px-1 py-3 text-sm"
                      >
                        <div className="min-w-0 flex-1">
                          <WebsiteAddress domain={l.label} variant="inline" showPath />
                        </div>
                        <div className="hidden h-1.5 w-40 overflow-hidden rounded-full bg-black/[0.06] sm:block dark:bg-white/[0.08]">
                          <div
                            className="h-full rounded-full bg-blue-500/85"
                            style={{ width: `${(l.n / Math.max(1, p.landingPages[0]!.n)) * 100}%` }}
                          />
                        </div>
                        <span className="w-10 text-right font-mono text-xs font-semibold text-muted-foreground tabular-nums">
                          {l.n}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Card>
              ),
            },
            {
              id: "creators",
              label: "Creators",
              content: <CreatorSearch brand={b.name} domain={b.domain} scope={creatorSearchScope(b.name, b.category)} />,
            },
          ]}
        />
      )}
    </div>
  );
}

/** One plain sentence on how this brand advertises, built from the numbers (no AI, never wrong). */
function summary(name: string, p: BrandProfile, newThisMonth: number): string {
  const parts = [`${name} runs ${p.active} live ad${p.active === 1 ? "" : "s"}`];
  if (newThisMonth) parts.push(`launched ${newThisMonth} new in the last 4 weeks`);
  const fmt = p.formats[0];
  if (fmt && p.creatives) parts.push(`${Math.round((fmt.n / p.creatives) * 100)}% ${fmt.label.toLowerCase()}`);
  let s = parts.join(", ") + ".";
  const leans = [p.ctas[0] && `“${p.ctas[0].label}”`, p.offers[0] && `${p.offers[0].label.toLowerCase()} offers`].filter(Boolean);
  if (leans.length) s += ` Leans on ${leans.join(" and ")}.`;
  if (p.prices) {
    s +=
      p.prices.min === p.prices.max
        ? ` Shows prices around ${p.prices.currency}${p.prices.min}.`
        : ` Prices shown ${p.prices.currency}${p.prices.min}–${p.prices.currency}${p.prices.max}.`;
  }
  return s;
}

export default function BrandPage({ params }: PageProps<"/brands/[id]">) {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <>
      <nav aria-label="Breadcrumb" className="-mb-2 flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
        <Link href="/brands" className="font-medium transition-colors hover:text-foreground">
          Brands
        </Link>
        <ChevronRight className="size-3.5 opacity-60" />
        <span className="text-foreground/80">Brand profile</span><span className="ml-auto bp-preview-tag">Design preview · local only</span>
      </nav>
      <Suspense
        fallback={
          <div className="flex flex-col gap-6">
            <SkeletonBlock className="h-52 rounded-[24px]" />
            <SkeletonBlock className="h-12 rounded-[18px]" />
            <SkeletonBlock className="h-96 rounded-[24px]" />
          </div>
        }
      >
        <Body params={params} />
      </Suspense>
    </>
  );
}

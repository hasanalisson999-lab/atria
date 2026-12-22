"use client";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Copy, ArrowUpRight, Quote, ScanText, Tags, Sparkles, ChartNoAxesCombined } from "@/components/icons";
import type { FeedAd } from "@/lib/server/ads";
import { AdGrid } from "@/components/feed/ad-grid";
import { loadInsightAds } from "./insight-actions";
import { useAdPanel } from "@/components/ad/ad-panel";
import type { BrandProfile } from "@/lib/server/brand-profile";
import type { Research } from "./research";
import { Ranks, Timeline, percent } from "./charts";

export function Panel({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="dub-panel">
      <header>
        <h2>{title}</h2>
        {hint && <p>{hint}</p>}
      </header>
      {children}
    </section>
  );
}
export function Insights({
  r,
  name,
  brandId,
  winners,
}: {
  brandId: string;
  winners: FeedAd[];
  r: Pick<Research, "index" | "all" | "formats" | "runtime" | "dated" | "cadence" | "recent" | "previous">;
  name: string;
}) {
  const [duration, setDuration] = useState(""),
    [format, setFormat] = useState(""),
    [status, setStatus] = useState("active");
  const bucket = r.runtime.findIndex((b) => b.label === duration);
  const matched = r.index.filter((a) => (!format || a.format === format) && (bucket < 0 || bucket === a.runtime));
  const live = matched.filter((a) => a.active).length;
  const filtered = matched.filter((a) => status === "all" || a.active === (status === "active"));
  const reset = () => {
    setFormat("");
    setDuration("");
    setStatus("active");
  };
  const top = r.formats[0],
    known = r.runtime.reduce((a, b) => a + b.n, 0);
  return (
    <>
      <div className="dub-callout">
        <ChartNoAxesCombined size={19} />
        <div>
          <h2>
            {r.dated
              ? name +
                " launched " +
                r.recent +
                " creative" +
                (r.recent === 1 ? "" : "s") +
                " in the last 28 days, " +
                (r.recent === r.previous
                  ? "matching the previous 28 days."
                  : Math.abs(r.recent - r.previous) +
                    (r.recent > r.previous ? " more" : " fewer") +
                    " than the previous 28 days.")
              : "Launch dates are unavailable."}
          </h2>
          <p>
            {top &&
              top.label + " accounts for " + percent(top.n, r.all) + " of the " + r.all + " creatives in the library. "}
            Select a format or a day range to explore the ads behind the numbers.
          </p>
        </div>
      </div>
      <Timeline data={r.cadence} dated={r.dated} />
      <div className="dub-pair">
        <Panel title="Creative formats" hint={"All " + r.all + " creatives, grouped by media format."}>
          <Ranks
            items={r.formats}
            total={r.all}
            selected={format}
            onPick={(label) => {
              setFormat(format === label ? "" : label);
              setStatus("all");
            }}
          />
        </Panel>
        <Panel
          title="Days in market"
          hint="How many days each ad was seen running, including ads that have stopped. Select a range below."
        >
          <Ranks
            tone="violet"
            total={known}
            items={r.runtime}
            selected={duration}
            onPick={(label) => {
              setDuration(duration === label ? "" : label);
              setStatus("all");
            }}
          />
        </Panel>
      </div>
      <div className="dub-between dub-discover">
        <div aria-live="polite">
          <h2>
            {status === "active"
              ? "Longest-running active creatives"
              : status === "inactive"
                ? "Inactive creatives"
                : "Matching creatives"}{" "}
            <span>{filtered.length.toLocaleString("en")}</span>
          </h2>
          <p>{[format, duration, "Longest run first"].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="dub-tools">
          {(duration || format || status !== "active") && (
            <button className="dub-more" onClick={reset}>
              Reset filters
            </button>
          )}
          <div className="dub-switch" role="group" aria-label="Creative status">
            {[
              ["all", "All", matched.length],
              ["active", "Active", live],
              ["inactive", "Inactive", matched.length - live],
            ].map(([key, label, n]) => (
              <button key={key} aria-pressed={status === key} onClick={() => setStatus(String(key))}>
                {label} <small>{n}</small>
              </button>
            ))}
          </div>
        </div>
      </div>
      <DiscoverResults
        key={JSON.stringify([duration, format, status])}
        brandId={brandId}
        initial={!duration && !format && status === "active" ? winners : []}
        ids={filtered.map((a) => a.id)}
      />
    </>
  );
}
export function DiscoverResults({ brandId, initial, ids }: { brandId: string; initial: FeedAd[]; ids: string[] }) {
  const [ads, setAds] = useState(initial);
  const [take, setTake] = useState(16);
  const [failed, setFailed] = useState(false);
  const available = new Map(ads.map((a) => [a.id, a]));
  const pending = ids
    .slice(0, take)
    .filter((id) => !available.has(id))
    .slice(0, 16);
  const batch = pending.join(",");
  useEffect(() => {
    if (!batch || failed) return;
    let alive = true;
    const t = setTimeout(() => {
      void loadInsightAds(brandId, batch.split(","))
        .then((next) => {
          if (!alive) return;
          if (!next.length) {
            setFailed(true);
            return;
          }
          setAds((old) => [...old, ...next]);
        })
        .catch(() => {
          if (alive) setFailed(true);
        });
    }, 50);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [brandId, batch, failed]);
  const shown = ids
    .slice(0, take)
    .flatMap((id) => available.get(id) ?? [])
    .map((ad) => ({ ...ad, dedupe_key: ad.id }));
  if (!ids.length) return <p className="dub-empty">No creatives match these filters. Try another range or status.</p>;
  return (
    <>
      {!!shown.length && <AdGrid ads={shown} />}
      {failed ? (
        <button className="bp-secondary self-center" onClick={() => setFailed(false)}>
          Retry loading creatives
        </button>
      ) : batch ? (
        <p className="dub-empty" role="status">
          Loading matching creatives…
        </p>
      ) : take < ids.length ? (
        <button className="bp-secondary self-center" onClick={() => setTake((n) => n + 16)}>
          Show more creatives · {shown.length} of {ids.length}
        </button>
      ) : null}
    </>
  );
}
function CopyLine({ text, label = "Copy" }: { text: string; label?: string }) {
  return (
    <button
      className="dub-copy-line"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          toast.success("Copied to clipboard");
        } catch {
          toast.error("Copy unavailable");
        }
      }}
    >
      <Copy size={14} />
      {label}
    </button>
  );
}
type CopyProfile = Pick<
  BrandProfile,
  "ads" | "creatives" | "headlines" | "keywords" | "phrases" | "ctas" | "copy" | "aiAngles" | "aiAudiences" | "analyzed"
>;
export function Messaging({ p }: { p: CopyProfile }) {
  const [headline, setHeadline] = useState("");
  const selected = p.headlines.find((h) => h.label === headline) ?? p.headlines[0];
  return (
    <div className="dub-stack">
      <div className="dub-pair">
        <div className="dub-copy">
          <div className="dub-between">
            <Quote size={22} />
            {selected && <CopyLine text={selected.label} label="Copy headline" />}
          </div>
          <p>{headline ? "Selected headline" : "Most frequent headline"}</p>
          <blockquote>{selected ? "“" + selected.label + "”" : "No headlines recorded"}</blockquote>
          {selected && (
            <p>
              {selected.n} of {p.ads} sampled ads · {percent(selected.n, p.ads)}
            </p>
          )}
        </div>
        <Panel title="Headlines" hint="Select a line to read it in full">
          <Ranks
            items={p.headlines}
            selected={selected?.label}
            onPick={setHeadline}
            total={p.ads}
            unit="ads"
            limit={5}
          />
        </Panel>
      </div>
      <div className="dub-between">
        <div>
          <h2>Language in the ads</h2>
          <p>Counted once per creative across the sampled copy. English takes priority when available.</p>
        </div>
      </div>
      <div className="dub-pair">
        <Panel title="Recurring words">
          <Ranks items={p.keywords} tone="green" limit={8} />
        </Panel>
        <Panel title="Signature phrases">
          <Ranks items={p.phrases} tone="violet" limit={8} />
        </Panel>
        <Panel title="Calls to action" hint={p.creatives + " sampled creatives"}>
          <Ranks
            items={p.ctas.map((c) => ({ ...c, label: c.label.replaceAll("_", " ") }))}
            total={p.creatives}
            tone="orange"
          />
        </Panel>
        <Panel title="Copy style" hint="Based on ads with body text">
          <div className="dub-facts">
            {[
              ["Average length", p.copy.avgWords + " words"],
              ["20 words or fewer", p.copy.shortShare + "%"],
              ["80 words or more", p.copy.longShare + "%"],
              ["Uses emoji", p.copy.emojiShare + "%"],
              ["Opens with a question", p.copy.questionShare + "%"],
            ].map(([label, v]) => (
              <div key={label}>
                {label}
                <b>{v}</b>
              </div>
            ))}
          </div>
        </Panel>
      </div>
      <div className="dub-tools">
        <Sparkles size={16} />
        <h2>Creative interpretations</h2>
        <p>Based on saved AI analysis</p>
      </div>
      <div className="dub-pair">
        <Panel title="Creative angles">
          <Ranks items={p.aiAngles} unit="ads" tone="violet" empty="No saved angle analysis." />
        </Panel>
        <Panel title="Inferred audiences">
          <Ranks items={p.aiAudiences} unit="ads" empty="No saved audience analysis." />
        </Panel>
      </div>
    </div>
  );
}

type Commercial = Pick<Research, "offers" | "discounts" | "prices" | "all"> & {
  listings: { amount: number; currency: string; date: string; url: string; title: string }[];
};
export function Offers({ r }: { r: Commercial }) {
  const [chosen, setChosen] = useState("");
  const [discount, setDiscount] = useState("");
  const example = (r.discounts.find((d) => d.label === discount) ?? r.discounts[0])?.example;
  const offer = r.offers.find((o) => o.label === chosen) ?? r.offers[0];
  const panel = useAdPanel();
  return (
    <div className="dub-stack">
      <div className="dub-pair">
        <section className="dub-copy dub-prices">
          <Tags size={22} />
          <h2>{r.listings.length ? "Store prices" : "Observed prices"}</h2>
          {!!r.listings.length && (
            <>
              {[...new Set(r.listings.map((l) => l.currency))].map((currency) => {
                const points = r.listings.filter((l) => l.currency === currency).sort((a, b) => a.amount - b.amount),
                  last = points.length - 1;
                const median = (points[Math.floor(last / 2)]!.amount + points[Math.ceil(last / 2)]!.amount) / 2;
                return (
                  <div key={currency}>
                    <strong>
                      {currency} {points[0]!.amount.toFixed(2)}
                      {points[last]!.amount !== points[0]!.amount && " – " + points[last]!.amount.toFixed(2)}
                    </strong>
                    <p>
                      Median {median.toFixed(2)} · {points.length} product{points.length === 1 ? "" : "s"} linked from
                      ads
                    </p>
                    <details className="dub-listing">
                      <summary>View {currency} prices</summary>
                      {points.map((p) => (
                        <a key={p.url} href={p.url} target="_blank" rel="noreferrer">
                          {p.title} · {p.amount.toFixed(2)} <ArrowUpRight size={13} />
                        </a>
                      ))}
                    </details>
                  </div>
                );
              })}
              <p>Product pages checked {r.listings[0]!.date}.</p>
            </>
          )}
          {r.prices.length ? (
            [...new Set(r.prices.map((p) => p.symbol))].map((symbol) => {
              const prices = r.prices.filter((p) => p.symbol === symbol).sort((a, b) => a.amount - b.amount),
                last = prices.length - 1;
              const money = (n: number) => symbol + n.toLocaleString("en", { maximumFractionDigits: 2 });
              return (
                <div key={symbol}>
                  <strong>
                    {money(prices[0]!.amount)}
                    {prices[last]!.amount !== prices[0]!.amount && " – " + money(prices[last]!.amount)}
                  </strong>
                  <p>
                    Median {money((prices[Math.floor(last / 2)]!.amount + prices[Math.ceil(last / 2)]!.amount) / 2)} ·{" "}
                    {prices.length} observations
                  </p>
                  <button
                    className="dub-more"
                    onClick={() =>
                      panel.open(
                        prices[0]!.id,
                        prices.map(({ id }) => ({ id })),
                      )
                    }
                  >
                    See source ads <ArrowUpRight size={14} />
                  </button>
                </div>
              );
            })
          ) : (
            <>
              {!r.listings.length && <strong>No listed prices</strong>}
              <p>No explicit prices found in the ad copy or product cards.</p>
            </>
          )}
        </section>
        <Panel title="Discount levels" hint="Creatives mentioning each percentage, including “up to” offers">
          <Ranks
            items={r.discounts}
            selected={discount || r.discounts[0]?.label}
            onPick={setDiscount}
            tone="orange"
            total={r.all}
            empty="No percentage discounts recorded."
          />
          {example && (
            <article className="dub-example">
              <blockquote>{example.text}</blockquote>
              <div className="dub-tools">
                <button
                  className="dub-more"
                  onClick={() => {
                    panel.open(example.id, [{ id: example.id }]);
                  }}
                >
                  View discount in ad <ArrowUpRight size={14} />
                </button>
                <CopyLine text={example.text} />
              </div>
            </article>
          )}
        </Panel>
      </div>
      <div className="dub-split">
        <Panel
          title="Offer types"
          hint="Choose an offer to inspect the copy. A creative can contain more than one offer."
        >
          <Ranks
            tone="green"
            items={r.offers}
            total={r.all}
            selected={offer?.label}
            onPick={setChosen}
            limit={12}
            empty="No explicit offers found."
          />
        </Panel>
        {offer && (
          <section key={offer.label} className="dub-panel dub-enter">
            <div className="dub-tools">
              <ScanText size={17} />
              <h2>{offer.label}</h2>
            </div>
            {offer.examples.map((e) => (
              <article className="dub-example" key={e.id}>
                <blockquote>{e.text}</blockquote>
                <div className="dub-tools">
                  <button
                    className="dub-more"
                    onClick={() =>
                      panel.open(
                        e.id,
                        offer.examples.map(({ id }) => ({ id })),
                      )
                    }
                  >
                    View creative <ArrowUpRight size={14} />
                  </button>
                  <CopyLine text={e.text} />
                </div>
              </article>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}

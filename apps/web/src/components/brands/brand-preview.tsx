"use client";

import { useState } from "react";
import { availableImage, isLikelyLifestyleImage, savedProduct, scoreProductImage, productIdentity, readableProductTitle, type BrandShowcase, type WebsiteReference } from "@/lib/brand-reference";
import { cn } from "@/lib/utils";

interface PreviewProps {
  name: string;
  domain?: string | null;
  showcase?: BrandShowcase | null;
  reference?: WebsiteReference | null;
  thumbs?: string[] | null;
  verified?: boolean;
  className?: string;
}

export function BrandPreview({ name, domain, showcase, reference, thumbs, verified = true, className }: PreviewProps) {
  const [failed, setFailed] = useState<string[]>([]);
  const reject = (src: string) => setFailed((current) => (current.includes(src) ? current : [...current, src]));

  const saved = verified ? savedProduct(name) : null;
  const fallback = [reference, saved].find((item) => item?.kind === "product" && availableImage(item.image));
  const seen = new Set<string>();
  const rawProducts = (verified && showcase?.products?.length ? showcase.products : fallback?.image ? [{ title: fallback.title, source: fallback.source, image: fallback.image }] : [])
    .filter((item) => {
      const identity = productIdentity(item.source);
      if (!readableProductTitle(item.title) || !availableImage(item.image) || failed.includes(item.image) || seen.has(identity)) return false;
      seen.add(identity);
      return true;
    })
    .sort((a, b) => scoreProductImage(b.image, b.title) - scoreProductImage(a.image, a.title));
  const cleanPackshots = rawProducts.filter((item) => !isLikelyLifestyleImage(item.image, item.title));
  const showcaseProducts = (cleanPackshots.length ? cleanPackshots : rawProducts).slice(0, 3);
  const creativeFallbacks = showcaseProducts.length
    ? []
    : (thumbs ?? [])
        .filter((url) => !!url && !failed.includes(url))
        .slice(0, 3)
        .map((image, idx) => ({ title: "", source: `${name}-ad-${idx}`, image }));
  const products = showcaseProducts.length ? showcaseProducts : creativeFallbacks;

  return (
    <div
      data-brand-banner
      data-has-products={products.length ? "true" : "false"}
      data-count={products.length}
      className={cn("brand-product-strip", className)}
      style={{ gridTemplateColumns: products.length ? `repeat(${products.length}, minmax(0, 1fr))` : "1fr" }}
    >
      {products.length ? (
        products.map((product) => {
          const shortTitle = product.title
            .replace(/^(?:men['’]s|women['’]s)\s+/i, "")
            .split(/\s+[|–]\s+|\s+-\s+/)[0]
            ?.replace(/\s+(?:men['’]s|women['’]s)\s.*$/i, "");
          return (
            <figure key={product.image} data-product-source={product.source} className="ed-prod">
              <div className="ed-prod-media">
                {/\.(mp4|webm|mov)(?:[?#]|$)/i.test(product.image) ? (
                  <video
                    src={`${product.image}#t=0.3`}
                    muted
                    playsInline
                    preload="metadata"
                    onError={() => reject(product.image)}
                    className="size-full object-contain"
                  />
                ) : (
                  /* eslint-disable-next-line @next/next/no-img-element -- verified publisher product imagery or brand creative fallback */
                  <img
                    src={product.image}
                    alt={`${name}: ${product.title}`}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => reject(product.image)}
                    onLoad={(e) => {
                      const img = e.currentTarget;
                      const ratio = img.naturalWidth / Math.max(1, img.naturalHeight);
                      // Reject tiny low-res icons or extreme stretched banners
                      if (img.naturalWidth < 160 || img.naturalHeight < 120 || ratio > 3.2 || ratio < 0.3) {
                        reject(product.image);
                      }
                    }}
                  />
                )}
              </div>
              {shortTitle && <figcaption title={product.title}>{shortTitle}</figcaption>}
            </figure>
          );
        })
      ) : (
        <div className="ed-poster">
          {domain && <span className="ed-poster-domain">{domain}</span>}
          <span className="ed-poster-title">{name}</span>
        </div>
      )}
    </div>
  );
}

/** Product cards keep their caption and evidence link when the advertiser's product image has expired. */
export function ProductImage({ title, src }: { title: string; src: string | null }) {
  const [failed, setFailed] = useState(false);
  if (failed || !availableImage(src)) return null;
  // eslint-disable-next-line @next/next/no-img-element -- product-specific remote image
  return <img src={src} alt={title} referrerPolicy="no-referrer" loading="lazy" decoding="async" onError={() => setFailed(true)} className="aspect-[4/3] w-full bg-surface object-contain p-4 dark:bg-card dark:brightness-[0.86] dark:contrast-[1.03]" />;
}

"use client";
import { useEffect, useRef, useState, type ReactNode, type CSSProperties } from "react";
import { brandAccent } from "@/components/brands/accent";

// Keep a small, saturated detail in a mostly white or black wordmark (e.g. the lime in OOFOS).
// Discard transparent and neutral pixels before scoring hue clusters by chroma.
function logoAccent(image: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  const side = 160;
  canvas.width = canvas.height = side;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.drawImage(image, 0, 0, side, side);
  const pixels = ctx.getImageData(0, 0, side, side).data;
  const bins = Array.from({ length: 24 }, () => ({ sum: 0, count: 0, r: 0, g: 0, b: 0 }));
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i]!,
      g = pixels[i + 1]!,
      b = pixels[i + 2]!,
      a = pixels[i + 3]!;
    const high = Math.max(r, g, b),
      delta = high - Math.min(r, g, b);
    if (a < 155 || delta < 48 || high < 72) continue;
    const hue = high === r ? (g - b) / delta : high === g ? 2 + (b - r) / delta : 4 + (r - g) / delta;
    const bin = bins[(Math.round(hue * 4) + 24) % 24]!;
    const weight = delta ** 2;
    bin.sum += weight;
    bin.count++;
    bin.r += r * weight;
    bin.g += g * weight;
    bin.b += b * weight;
  }
  const best = bins.sort((a, b) => b.sum - a.sum)[0]!;
  if (best.count < 14) return;
  return "rgb(" + [best.r, best.g, best.b].map((n) => Math.round(n / best.sum)).join(" ") + ")";
}

function fallback(name: string, category: string | null) {
  if (name.toLowerCase() === "oofos") return "#92c716";
  if (/beauty|skincare|cosmetic/i.test(category ?? "")) return "#e17299";
  if (/outdoor|fitness|wellness/i.test(category ?? "")) return "#16b67f";
  if (/tech|software|electronic/i.test(category ?? "")) return "#4679e8";
  if (/food|drink/i.test(category ?? "")) return "#f98330";
  return brandAccent(name);
}
export function BrandSurface({
  name,
  category,
  children,
}: {
  name: string;
  category: string | null;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [accent, setAccent] = useState(() => fallback(name, category));
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    let current = "";
    function sample() {
      const img = root?.querySelector<HTMLImageElement>(".dub-avatar img");
      if (!img?.complete || !img.naturalWidth || current === img.currentSrc) return;
      current = img.currentSrc;
      const copy = new Image();
      copy.crossOrigin = "anonymous";
      copy.referrerPolicy = "no-referrer";
      copy.src = current;
      void copy
        .decode()
        .then(() => {
          if (current !== copy.src) return;
          const color = logoAccent(copy);
          if (color) setAccent(color);
        })
        .catch(() => {
          /* Non-CORS logos keep the category or brand fallback. */
        });
    }
    root.addEventListener("load", sample, true);
    sample();
    return () => {
      current = "";
      root.removeEventListener("load", sample, true);
    };
  }, []);
  return (
    <div ref={ref} className="dub-preview" style={{ "--identity": accent } as CSSProperties}>
      {children}
    </div>
  );
}

export const isAtriaMediaUrl = (url: string): boolean => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.username && !u.password && (!u.port || u.port === "443") && /(^|\.)(fbcdn\.net|fbsbx\.com|facebook\.com)$/.test(u.hostname);
  } catch {
    return false;
  }
};

export function isCreativeBytes(bytes: Uint8Array, type: "image" | "video"): boolean {
  const ascii = (a: number, b: number) => String.fromCharCode(...bytes.slice(a, b));
  const ftyp = ascii(4, 8) === "ftyp";
  if (type === "video") return (ftyp && /isom|iso[2-9]|mp4[12]|avc1|dash|M4V |qt  /.test(ascii(8, 64)) && !/avif|avis|heic|heix/.test(ascii(8, 12))) || (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3);
  return (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) || (bytes[0] === 0x89 && ascii(1, 4) === "PNG") || ascii(0, 3) === "GIF" || (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") || (ftyp && /avif|avis|heic|heix|mif1/.test(ascii(8, 32)));
}

/** Fetch only known Meta creative CDNs. Redirects are checked before sending the next request. */
export async function fetchAtriaMedia(url: string, opts: { range?: string; signal?: AbortSignal } = {}): Promise<Response> {
  let current = url;
  if (opts.range && !/^bytes=\d*-\d*$/.test(opts.range)) throw new Error("Invalid byte range");
  const signal = opts.signal ?? AbortSignal.timeout(30_000);
  for (let redirects = 0; redirects < 4; redirects++) {
    if (!isAtriaMediaUrl(current)) throw new Error("This is not a supported Meta creative URL");
    const res = await fetch(current, { redirect: "manual", headers: opts.range ? { Range: opts.range } : {}, signal });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      await res.body?.cancel();
      const location = res.headers.get("location");
      if (!location) throw new Error("Creative redirect has no destination");
      current = new URL(location, current).toString();
      continue;
    }
    if (![200, 206].includes(res.status) || !/^(image|video)\//i.test(res.headers.get("content-type") ?? "")) {
      await res.body?.cancel();
      throw new Error(`Creative is unavailable (HTTP ${res.status}). Refresh the brand to update expired media links.`);
    }
    return res;
  }
  throw new Error("Creative redirected too many times");
}

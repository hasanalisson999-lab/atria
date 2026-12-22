import { getBrandAdCounts, getFeed, type FeedSort } from "@/lib/server/ads";

export async function GET(req: Request, ctx: RouteContext<"/api/brands/[id]/ads">) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "Invalid brand" }, { status: 400 });
  const p = new URL(req.url).searchParams;
  const offset = Number(p.get("offset") ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0) return Response.json({ error: "Invalid offset" }, { status: 400 });
  const rawLimit = Number(p.get("limit") ?? 100);
  const limit = Number.isSafeInteger(rawLimit) && rawLimit > 0 ? Math.min(200, rawLimit) : 100;
  const sort = p.get("sort"), platform = p.get("platform"), format = p.get("format"), status = p.get("status"), style = p.get("style")?.trim() || undefined, q = p.get("q")?.trim() || undefined;
  const [r, counts] = await Promise.all([
    getFeed({
      niche: "everything",
      brandId: id,
      q,
      style,
      limit,
      offset,
      diverse: false,
      seed: p.get("seed") ?? "initial",
      sort: ["newest", "longest", "fresh"].includes(sort ?? "") ? sort as FeedSort : "newest",
      platform: platform === "meta" || platform === "tiktok" ? platform : undefined,
      format: format === "video" || format === "image" || format === "carousel" ? format : undefined,
      status: status === "active" || status === "inactive" ? status : undefined,
    }),
    getBrandAdCounts(id),
  ]);
  return Response.json(r.ok ? { ...r.data, counts } : { error: r.reason }, { status: r.ok ? 200 : 503 });
}

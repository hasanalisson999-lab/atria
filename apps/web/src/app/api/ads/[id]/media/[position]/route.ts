import { z } from "zod";
import { fetchAtriaMedia } from "@signal/shared";
import { browsingAccess } from "@/lib/server/request-access";
import { getSql, isUnavailable } from "@/lib/server/db";
import { r2FromEnv } from "@signal/shared/storage";

export const maxDuration = 60;
export async function GET(req: Request, ctx: { params: Promise<{ id: string; position: string }> }) {
  if (!await browsingAccess(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { id, position } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success || !/^\d{1,4}$/.test(position)) return Response.json({ error: "Invalid creative" }, { status: 400 });
  const range = req.headers.get("range") ?? undefined;
  if (range && !/^bytes=\d*-\d*$/.test(range)) return Response.json({ error: "Invalid range" }, { status: 416 });
  const sql = getSql();
  if (isUnavailable(sql)) return Response.json({ error: sql.reason }, { status: 503 });
  const [media] = await sql<{ source_url: string; preview_url: string | null; r2_key: string | null; thumbnail_r2_key: string | null; type: string; source_ad_id: string }[]>`select m.source_url,m.preview_url,m.r2_key,m.thumbnail_r2_key,m.type,a.source_ad_id from public.ad_media m join public.ads a on a.id=m.ad_id where m.ad_id=${id} and m.position=${Number(position)} and (m.source_url is not null or m.r2_key is not null or m.thumbnail_r2_key is not null) limit 1`;
  if (!media) return Response.json({ error: "Creative not found" }, { status: 404 });
  try {
    const poster = new URL(req.url).searchParams.get("poster") === "1";
    const key = poster ? media.thumbnail_r2_key : media.r2_key;
    let response: Response;
    if (key) {
      const [reserved] = await sql<{ allowed: boolean }[]>`select public.reserve_atria_cloud_view() as allowed`;
      if (!reserved?.allowed) return Response.json({ error: "Cloud creative viewing allowance reached" }, { status: 429 });
      const object = await r2FromEnv().get(key, range);
      const stream = object.Body?.transformToWebStream();
      if (!stream) throw new Error("Cloud creative has no bytes");
      const objectHeaders = new Headers({ "content-type": object.ContentType ?? `${poster ? "image" : media.type}/octet-stream`, "accept-ranges": "bytes" });
      if (object.ContentLength != null) objectHeaders.set("content-length", String(object.ContentLength));
      if (object.ContentRange) objectHeaders.set("content-range", object.ContentRange);
      response = new Response(stream, { status: object.ContentRange ? 206 : 200, headers: objectHeaders });
    } else {
      const url = poster ? media.preview_url : media.source_url;
      if (!url) return Response.json({ error: "Creative poster not found" }, { status: 404 });
      response = await fetchAtriaMedia(url, { range });
    }
    const type = response.headers.get("content-type")!;
    if (!type.startsWith(`${poster ? "image" : media.type}/`)) { await response.body?.cancel(); return Response.json({ error: "Unexpected creative type" }, { status: 502 }); }
    const headers = new Headers({ "Content-Type": type, "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" });
    for (const name of ["content-length", "content-range", "accept-ranges"]) { const value = response.headers.get(name); if (value) headers.set(name, value); }
    const extension = type.split(";")[0]!.split("/")[1]!.replace(/[^a-z0-9]/gi, "").slice(0, 10);
    headers.set("Content-Disposition", `inline; filename="atria-${media.source_ad_id.replace(/[^a-z0-9]/gi, "")}-${position}.${extension}"`);
    return new Response(response.body, { status: response.status, headers });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Creative unavailable" }, { status: 502 });
  }
}

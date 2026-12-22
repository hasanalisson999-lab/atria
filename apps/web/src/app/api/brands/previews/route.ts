import { getBrandEvidence } from "@/lib/server/ads";

export async function GET(request: Request) {
  const ids = [...new Set(new URL(request.url).searchParams.get("ids")?.split(",") ?? [])].sort();
  if (!ids.length || ids.length > 40 || ids.some(id => !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id))) {
    return Response.json({ error: "Invalid brand IDs" }, { status: 400 });
  }
  const result = await getBrandEvidence(ids);
  return result.ok ? Response.json(result.data, { headers: { "Cache-Control": "private, max-age=120" } })
    : Response.json({ error: "Brand previews are temporarily unavailable" }, { status: 503 });
}

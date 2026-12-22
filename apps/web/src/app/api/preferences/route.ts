import { cookies } from "next/headers";
import { AD_FORMAT_COOKIE, isAdFormatPreference } from "@/lib/ad-format";

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  const requestHost = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? new URL(req.url).host;
  if (origin && new URL(origin).host !== requestHost) return Response.json({ error: "Invalid origin" }, { status: 403 });
  const body = await req.json().catch(() => null);
  if (!isAdFormatPreference(body?.format)) return Response.json({ error: "Unknown ad format" }, { status: 400 });
  (await cookies()).set(AD_FORMAT_COOKIE, body.format, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
  return Response.json({ format: body.format });
}

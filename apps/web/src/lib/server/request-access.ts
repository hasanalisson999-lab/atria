import "server-only";
import { AUTH_COOKIE, authToken } from "@/lib/session";

function cookie(req: Request, name: string): string | undefined {
  return req.headers
    .get("cookie")
    ?.split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  return (!origin || origin === new URL(req.url).origin) && req.headers.get("sec-fetch-site") !== "cross-site";
}

export async function browsingAccess(req: Request): Promise<boolean> {
  const appPassword = process.env.APP_PASSWORD;
  const cronSecret = process.env.CRON_SECRET;
  if (!appPassword) return true;
  if (cronSecret && req.headers.get("authorization") === `Bearer ${cronSecret}`) return true;
  return cookie(req, AUTH_COOKIE) === (await authToken(appPassword));
}

export async function scraperAccess(req: Request): Promise<boolean> {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && req.headers.get("authorization") === `Bearer ${cronSecret}`) return true;
  if (!sameOrigin(req)) return false;
  return browsingAccess(req);
}

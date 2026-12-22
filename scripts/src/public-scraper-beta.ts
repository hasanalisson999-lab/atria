import { parseArgs } from "node:util";
import { loadRootEnv } from "@signal/shared/env-file";

// Operational scraping stays in Vercel; this CLI only controls the protected cloud route.
const { values } = parseArgs({ options: {
  action: { type: "string", default: "probe" },
  platform: { type: "string", default: "meta" },
  query: { type: "string", default: "skincare" },
  country: { type: "string", default: "DE" },
  import: { type: "boolean", default: false },
} });
loadRootEnv();
if (!process.env.CRON_SECRET) throw new Error("CRON_SECRET is required for cloud beta control.");
if (values.platform !== "meta") throw new Error("TikTok import is not verified; only Meta is enabled for the cloud beta.");
const action = values.import ? "collect" : values.action;
if (!["status", "probe", "collect", "enable", "disable"].includes(action)) throw new Error("Use --action status|probe|collect|enable|disable.");
if (["probe", "collect"].includes(action) && (values.country !== "DE" || !["skincare", "fragrance"].includes(values.query))) throw new Error("The cloud pilot supports skincare and fragrance in DE.");
const body = action === "status" ? null : action === "probe"
  ? { query: values.query, country: values.country }
  : { action, query: values.query, country: values.country };
const started = Date.now();
const response = await fetch("https://atria-ads.vercel.app/api/cron/scraper-beta", {
  method: body ? "POST" : "GET",
  headers: { Authorization: `Bearer ${process.env.CRON_SECRET}`, ...(body ? { "Content-Type": "application/json" } : {}) },
  body: body ? JSON.stringify(body) : undefined,
  signal: AbortSignal.timeout(100_000),
});
const result = await response.json().catch(() => ({ error: "Cloud returned an unreadable response" }));
// Status metadata only: no local ad payload, media download, browser profile or export file.
console.log(JSON.stringify({ status: response.status, elapsedMs: Date.now() - started,
  ok: result.ok, enabled: result.enabled, ads: result.ads, stored: result.stored,
  provider: result.provider, partial: result.partial, readyForLimitedUse: result.readyForLimitedUse,
  checks: Array.isArray(result.checks) ? result.checks.length : undefined,
  error: result.error,
}, null, 2));
if (!response.ok || result.ok === false) process.exitCode = 1;

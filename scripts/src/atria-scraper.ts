import { parseArgs } from "node:util";
import { loadRootEnv } from "@signal/shared/env-file";

// Cloud control only: no browser, DB connection, media bytes, or filesystem exports on this PC.
const { values } = parseArgs({ options: {
  action: { type: "string", default: "status" },
  "page-id": { type: "string" }, query: { type: "string" },
  country: { type: "string", default: "ALL" }, "active-status": { type: "string", default: "all" },
  category: { type: "string" }, id: { type: "string" }, help: { type: "boolean" },
} });
if (values.help) {
  console.log("Atria cloud scraper controller\n--action status|start|tick|verify|retry|stop|fallback-check\n--page-id <exact advertiser ID> OR --query <keyword> (start/fallback-check)\n--country ALL|DE|US|...\n--active-status all|active|inactive\n--category <catalog category>\n--id <cloud job ID> (verify/retry/stop), or prior fallback check ID to check continuation\nAll collection, media storage and scheduled continuation run in the cloud.");
  process.exit(0);
}
loadRootEnv();
if (!process.env.CRON_SECRET) throw new Error("CRON_SECRET is required for protected cloud control.");
if (!["status", "start", "tick", "verify", "retry", "stop", "fallback-check"].includes(values.action)) throw new Error("Unsupported cloud action.");
const base = process.env.ATRIA_CLOUD_URL ?? "https://atria-ads.vercel.app";
const url = new URL("/api/cron/atria-scraper", base);
if (url.protocol !== "https:" || !/\.vercel\.app$/.test(url.hostname)) throw new Error("Use the deployed HTTPS Vercel app URL.");
let body: unknown = null;
if (values.action === "status") url.searchParams.set("action", "status");
else if (values.action === "start" || values.action === "fallback-check") body = { action: values.action, query: { ...(values["page-id"] ? { pageId: values["page-id"] } : { query: values.query }), country: values.country, activeStatus: values["active-status"] }, ...(values.action === "start" && values.category ? { category: values.category } : {}), ...(values.action === "fallback-check" && values.id ? { id: values.id } : {}) };
else body = { action: values.action, ...(values.id ? { id: values.id } : {}) };
const response = await fetch(url, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${process.env.CRON_SECRET}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(180_000) });
const result = await response.json().catch(() => ({ error: "Unreadable cloud response" }));
console.log(JSON.stringify({ status: response.status, ...result }, null, 2));
if (!response.ok || result.ok === false) process.exitCode = 1;

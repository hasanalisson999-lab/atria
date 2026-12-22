# Atria cloud scraper

Atria collects exact advertiser records through available synchronous sources and its own ephemeral Meta browser in Vercel. Supabase stores ads and independent collection checkpoints, Supabase Cron resumes work, and Cloudflare R2 stores verified creative copies. Collection runs in hosted workers. See [Collection recovery and speed](collection-recovery.md) for the latest behavior, deployment and measurements; verification below retains earlier native/media results.

## Coverage and identity

- Brand collections use an exact numeric Meta advertiser page ID. Name matches and keyword mentions never assign ads to a requested brand.
- Keyword discovery preserves each record's actual advertiser ID/name. Product-advertiser checks determine which new pages enter Discover; other advertisers remain available for review.
- Original body, headline, description, CTA, destination, ad status, dates, placements, text-only ads, carousel/dynamic cards, images, videos and video posters are retained. Archive IDs remain separate records even when the feed groups similar creatives.
- Active and inactive ads, across all countries, are requested by default. Search country is not treated as evidence of targeting.
- Pagination captures the public library's current browser request and follows its returned cursor. Saved continuations are bound to advertiser/search and filters and contain no browser credentials.
- Jobs have no total ad cap. Bounded cloud batches continue from saved checkpoints. Only explicit `has_next_page: false` means complete; blocked, malformed, missing or repeated cursors cannot claim full coverage.

"All available ads" means all records the public library returns for the selected filters. Public availability and historical retention determine coverage. Deleted, private and otherwise unavailable ads cannot be recovered. TikTok collection is not included because stable advertiser identity has not been verified.

## Cloud operation

The general provider chain keeps its configured suppliers and enabled Atria fallback. Creative collection prioritizes Adspo, then Atria, then asynchronous suppliers. Supplier errors, unavailable keys and depleted allowances can reach Atria. A supplier task still collecting keeps its saved task handle. Switching sources starts a fresh provider cursor; saved ads remain and retries never pass supplier cursors to Atria.

Discover includes catalog brands and advertisers deliberately tracked by the user, across brand sizes. Broad discovery requires a catalog name and matching branded domain; known exact advertiser IDs also accept non-English ads and ads without landing pages. Creative collection uses exact verified pages, rather than category keywords, and carries the selected brand and country into both its request and durable checkpoint. Search availability is stored as `library_countries`, separately from any reported delivery countries.

Open **Settings > Atria scraper** to collect directly by advertiser ID or keyword. **Use Atria only** is optional. Turning it off keeps Atria enabled as a fallback. Migration `0020_atria_fallback.sql` applies the requested default to the hosted settings.

Brand pages have an **atria scrape** button beside **Fetch all ads**. It collects directly from that brand's saved Meta advertiser ID. Discover has the same button beside collection controls and offers a search term/country form. Collections and progress polling work directly without a scraper password, sign-in or scraper session cookie. Old `/login/scraper` links return straight to the app, preserving their requested filters and any recent pending collection intent. Buttons show unique-ad counts, pages, errors, Stop and Resume. Explicit collections wait for your source choice; normal scheduled freshness refresh remains enabled.

Imports use real Meta archive IDs when suppliers provide them. The database unique keys prevent the same native ad being inserted twice. Migration `0021_native_ad_identity.sql` reconciles legacy synthetic supplier IDs and preserves board notes, media, analysis, embeddings, job observations and old ad links. Distinct native ads using identical complete creatives are retained as records and grouped into one visible tile. Cloud media fingerprints cover the entire ordered creative manifest. Grid guards remove overlapping rows, native IDs and creative keys while advancing pagination by fetched rows.

Direct collections and normal brand/discovery ingestion run in Vercel and resume from Supabase every minute, including after the tab or coding agent closes. Temporary browser closures and database timeouts retry from saved progress after one, two and four minutes. After three unsuccessful transient retries, collections retain their checkpoint for explicit Resume. Meta's rate-limit error 1675004, including inside HTTP 200 responses, instead schedules automatic 5, 10, 20 and capped 30-minute retries with a shared source cooldown; it preserves ads and native cursors. Public access challenges and invalid cursors require review. Stopping retains saved ads. Database leases serialize browser and archive work across cloud instances.

Creative downloads stay in bounded cloud memory and are checked for actual image/video file signatures before upload. Three workers process up to 24 records per archive batch, prioritizing images and recent native observations. Concurrent identical content shares one upload. Original files and video posters use SHA-256 object keys. Media plays through the app's R2 streaming route with video byte-range support. Source links remain available while a cloud copy is pending; expired links require a brand refresh.

The app caps its archive at 1 GiB, 50,000 upload attempts/month, 100,000 media reads/month and 100 MiB/file. Limits can be reduced with `ATRIA_MEDIA_MAX_BYTES` and `ATRIA_MEDIA_MONTHLY_PUTS`. Failed uploads count toward the cap. When capacity is reached, archival pauses for an hour without marking healthy creatives as failed or repeatedly downloading them; metadata and original source links remain available. The production archive reached this configured limit during verification. Database reservations serialize accounting. These caps cover Atria's archive; other R2 account usage and Vercel/Supabase usage still consume the accounts' normal allowances. No supplier credits or paid plan upgrades are required. Unlimited storage or permanently free hosting is not guaranteed.

## Hosted setup

Production requires the existing `DATABASE_URL`, `CRON_SECRET`, R2 account/key/bucket variables, and traced Linux Chromium/Playwright packages. Manual collection and progress polling are password-free and reject cross-site control requests. `SCRAPER_PASSWORD` is no longer used. `APP_PASSWORD`, if separately set, retains the existing optional whole-app login. The cron endpoint always requires `CRON_SECRET`. Raw browser payloads and credentials are never returned by the controller.

1. Apply hosted migrations, including `0017_atria_scraper.sql`, `0018_atria_cloud_media.sql`, `0019_atria_cloud_allowances.sql`, `0020_atria_fallback.sql` and `0021_native_ad_identity.sql`. The last migration consolidates duplicate native ad records while retaining references and snapshots:

   ```powershell
   npm.cmd run db:migrate
   ```

2. Deploy the linked Vercel project with a remote production build. No local scraper or production browser is needed.

3. Install the cloud scheduler after deployment:

   ```powershell
   npm.cmd run scraper:cloud-setup -w @signal/scripts
   ```

   This controller enables hosted `pg_cron`, `pg_net` and Supabase Vault, stores the bearer credential in Vault and installs `supabase/atria-cloud-scheduler.sql`. The cron command contains no secret. It queues protected cloud requests only while runnable collection or archival work exists.

4. Use the cloud controller for status and verification:

   ```powershell
   npm.cmd run scraper:atria -w @signal/scripts -- --action status
   npm.cmd run scraper:atria -w @signal/scripts -- --action fallback-check --page-id 15087023444
   npm.cmd run scraper:atria -w @signal/scripts -- --action fallback-check --page-id 15087023444 --id <PREVIOUS_CHECK_ID>
   npm.cmd run scraper:atria -w @signal/scripts -- --action start --page-id 15087023444 --category footwear
   npm.cmd run scraper:atria -w @signal/scripts -- --action tick
   npm.cmd run scraper:atria -w @signal/scripts -- --action verify --id <CLOUD_JOB_ID>
   npm.cmd run scraper:atria -w @signal/scripts -- --action stop --id <CLOUD_JOB_ID>
   ```

   Commands send HTTPS requests to `ATRIA_CLOUD_URL` (default `https://atria-ads.vercel.app`) and print status metadata only. `fallback-check` exercises the production chain with supplier credentials omitted for that check, collects one real Atria page, copies its originals to R2, and verifies advertiser IDs and actual media bytes in Vercel. Passing the returned check ID verifies continuation from the saved cursor. It incurs no supplier calls. Pagination completion is reported separately from media/identity verification.

## Verification evidence

Hosted migrations through `0023_analysis_evidence.sql` were applied on 16 November 2026. Production deployment `dpl_7qqrxUMYThS54rokkYJFqv98SLWv` is READY at **https://atria-ads.vercel.app**. `atria.vercel.app` belongs to another Vercel team. The old `atria-swart.vercel.app` returns a permanent 308 redirect to the canonical address. The scraper password was removed from the Vercel project configuration. The legacy status endpoint reports `requiresSignIn:false` and old login links return directly to the app.

The latest shared suite passed **207 tests in 28 files**, including cookie-free manual collection access and protected scheduler endpoints. Web TypeScript, lint and the remote production build passed. Live desktop/mobile checks cover the popup, native creative proportions without canvas padding, vertical centering, selected white/near-black theme, orange accents, transparent right-side CTA, keyboard navigation, save-picker focus, playback, seeking and no page errors. See `ad-popup-design.md` for the current design. Supabase's minute scheduler targets the canonical URL; inspected `net._http_response` records returned HTTP 200 without timeouts. The local development server was stopped before hosted collection checks.

A fresh production browser session had no scraper authentication cookie. Scraper controls opened without sign-in, an expired legacy cookie did not block access, old login links returned directly to Discover, and unauthenticated scheduler requests still returned HTTP 401. A real exact-brand Nike/US collection returned HTTP 202 and added **12 new ads in 8.2 seconds**. Evidence is saved in `reports/password-free-production.json`; the explicit visit to the old login URL in that report tests its compatibility redirect.

Native job `6f740cb6-0be0-45d2-b433-611d9f6bd3e5` saved **29 Nike ads observed in Germany**. Hosted verification returned `ok:true`, zero advertiser mismatches and a verified 4096-byte R2 image sample. This is first-page identity/media proof, not full library completion: Meta still rate-limits later public pagination from the hosted service. Its native cursor remains saved for scheduled retries.

Two successive scoped Nike/US creative collections added **10 new ads in 5.6 seconds** and **12 more in 7.6 seconds**, using Adspo and advancing the stored source cursor. The scope contained the exact Nike brand ID and US country; 24 ads recorded that library observation. An exact HOKA/Germany collection returned a recognized empty final page and correctly imported zero unrelated ads.

Observed production timings from the desktop check: initial Discover **5.4-7.0 seconds**, repeat Discover **2.4-5.4 seconds**, New batch **2.6-2.7 seconds** with one feed request, fully prefetched popup **185-289 ms**, new video analysis **9.0 seconds**, copy-only fallback analysis **16.2 seconds**, cached analysis **367 ms**. These are individual measurements, not guarantees. Analysis version 3 records whether the model received video, image or copy; fallback prompts and saved fields do not invent video evidence. AI generation shares a 20-second fallback budget. Opening/hovering an ad prefetches its details without launching AI.

Library cleanup moved noncatalog/nontracked advertisers into review without deleting ads or boards; a later audit found all 171 visible advertisers in the catalog or explicitly tracked. Backups are retained in `app_settings`. 638 legacy ads attached to a different advertiser were restored to their original saved advertiser ID; their records and board references are retained. Ingestion now preserves that exact advertiser even when the directory entry was previously merged by name.

Fixture tests cover advertiser identity, scoped cursor persistence, exhausted-page preservation, shared rate-limit cooldowns, explicit pagination completion, checkpoint/stop behavior, original creative preservation, bounded parallel archival and upload reuse, byte signatures, allowance stops, refreshed URLs, AI evidence grounding and fallback deadlines. They use synthetic records and an in-process database; they do not collect ads locally.





The last production country-filter check displayed 17 grouped Nike creatives for Germany, with zero wrong-advertiser or wrong-country rows and no page errors. Opening Tracking after the final identity fix did not recreate advertiser mismatches. Archive status reported allowanceReached=true and failed=0 after clearing capacity-only errors; original files, ads and boards were retained.


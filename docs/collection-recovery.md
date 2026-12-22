# Collection recovery and speed

The Brands page previously disabled both collection buttons during a scheduled Meta retry. Atria could wait for that retry even when an API source could provide the exact advertiser's ads. Separately, the grid kept its initial client state when a server refresh supplied newly collected ads.

Brand sync and Atria now try bounded synchronous sources first. Each source keeps its own pagination cursor; a supplier cursor never replaces the Atria job's native continuation. Native creative checkpoints are retained when ordinary creative collection changes suppliers. The global browser lease applies only to native collection. Social Fetch receives its documented country, status and media filters. Library country observations remain separate from reported delivery countries.

Lightweight handlers dispatch protected hosted workers after returning progress. Wake leases prevent duplicate workers. Supabase's minute scheduler also starts fast-source work for legacy jobs waiting on Meta. Progress survives closed tabs and local coding processes. Meta's actual native cooldown remains enforced.

Polling started before a new collection cannot replace its status. The grid re-fetches when refreshed server props arrive and rejects pagination responses from an older query. Both brand buttons permit another available-source check during a long retry wait, with a one-minute minimum between completed fast checks. The directory incorporates refreshed brand rows.

Initial Discover uses a cached batch with a matching infinite-scroll seed; explicit New batch requests remain fresh. Saved reads can refresh in the background. Local production traces contain no Chromium binaries in Discover, scraper controls or category controls. These traces measure 18.0 MB for Discover and 17.1 MB for collection handlers, excluding approximately 70 MB of browser binaries. Hosting may group functions separately from these local traces.

Production checks on 16–17 November 2026 verified Mount to Coast. Its brand page opened in 1.5 seconds, sync showed a first batch in six seconds and added 17 new ads during the browser check. Atria's start response took 1.6 seconds and its first fast-source batch arrived in about 20 seconds. After the test browser closed, sync reached 194 new ads and Atria reached 196 unique ads. These are individual measurements; external sources can respond more slowly or exhaust their available credit.

Find new brands returned verified saved matches in 1.8 seconds, with feedback in 229 ms. Seven matches included Allbirds and KURU Footwear. That initial response uses saved evidence; external discovery continues in the background.

Validation includes 221 distinct regression tests across 30 files, web/shared TypeScript, web lint and the remote production build. Browser checks cover stale responses, refreshed grids and usable retry controls. The final deployment is `dpl_5Y24SyuMkzRzkqsRfSpLHJfyhFNc`, READY at https://atria-ads.vercel.app.

Evidence: `reports/brand-buttons-before.json`, `reports/brand-ui-regression.json`, `reports/brand-collection-production.json`, `reports/brand-speed-production.json`, `reports/startup-bundle-check.json`, and `reports/final-collection-check.json`.

The final hosted country check collected 21 active Mount to Coast ads observed in Germany in 12.9 seconds. The start response took 1.5 seconds. The audit found zero wrong advertisers, missing Germany observations or inactive ads. Three recent scheduler responses were HTTP 200 without timeouts.

The final fresh-browser check displayed Discover ads in 6.1 seconds, repeat Discover in 2.4 seconds and the larger Mount to Coast page in 2.7 seconds. No page errors or scraper sign-in were observed. Test browsers and the local server were closed. Automatic review rejected removal of the local `.next` and Vitest generated cache directories with “blocked by policy”; those caches remain.

# Public ad library scraper beta

The operational beta runs bundled Chromium in a Vercel Node function and reads the ordinary logged-out Meta Ad Library. It closes the browser after each run, creates no screenshots or persistent browser profile, and stores imported ads and brand identities in the existing hosted Postgres database. Production does not require a browser worker on a user's PC.

There are no supplier API credits for this source. Vercel execution, network and storage still consume the hosting account's allowance. Public-library access and CDN media availability can change; no access challenges are bypassed.

## Cloud command

The command controls the protected Vercel route. It does not launch a local browser, download media or write a local scrape export.

From the repository root:

```powershell
npm.cmd run scraper:beta -w @signal/scripts -- --action status
npm.cmd run scraper:beta -w @signal/scripts -- --query skincare --country DE
npm.cmd run scraper:beta -w @signal/scripts -- --action collect --query fragrance --country DE
```

`--import` is an alias for cloud collection. Local `--output` exports have been removed. `CRON_SECRET` is required in the development configuration and is never printed. TikTok remains disabled because public search results do not provide a verified stable advertiser ID.

Earlier local development checks established collection and playable sample media, but did not qualify as production proof. Operational verification now runs in Vercel. The connection checker no longer writes `.vercel/verified-*.json`; source benchmarks store results and reports in hosted Postgres and no longer generate raw local exports or live test fixtures.

## Limited cloud rollout

Activation is disabled by default. The database setting `public-scraper-beta` must contain at least three successful cloud checks, covering both skincare and fragrance in Germany. Each qualifying check requires at least five matching product ads and a sample creative that returns actual image/video bytes. Local browser results do not qualify.

When enabled, the source is eligible only for Meta keyword searches in Germany in those two categories. Brand Fetch All, other markets and continuation cursors stay with established suppliers. The provider order is Adspo, the eligible beta, Apify, Bright Data and the remaining sources. Unsupported searches skip the beta without launching a browser.

Collection filters product advertisers and category relevance before applying the 24-ad result limit. It permits one bounded scroll for sparse results. Publisher, personal-journal, marketplace and unrelated ads are rejected. Failed or empty beta results continue to the next source. Media downloads are blocked during browser collection; creative URLs come from the returned records.

A shared database lease prevents concurrent beta browsers. Reservations count failed attempts and verification probes toward limits of **6 browser runs per day** and **30 per calendar month**. The cost ledger records these under `public_beta` at zero supplier cost. Two consecutive collection failures produce a 30-minute cooldown. Settings displays the current rollout status.

## Protected cloud control

`/api/cron/scraper-beta` requires the configured `CRON_SECRET` as a bearer token. Credentials stay on the server; this is not a public scraper API.

| Method | JSON body | Purpose |
| --- | --- | --- |
| GET | None | Read rollout state and recent results. |
| POST | `{"query":"skincare","country":"DE"}` | Verify actual cloud collection and sample media. Fragrance is also supported. |
| POST | `{"action":"enable"}` | Enable the limited scope after the proof gate passes. |
| POST | `{"action":"collect","query":"fragrance","country":"DE"}` | Collect through the real beta provider and persist matching ads and brand categories. |
| POST | `{"action":"disable"}` | Stop beta use immediately. |

TikTok import remains disabled until the beta can verify stable advertiser identities. Public search results alone do not establish reliable brand associations.

## Verification

Initial Vercel checks on 15 November 2026 returned four matching skincare ads and 17 matching fragrance ads, with working sample media, in about 10–11 seconds per request. The skincare result did not satisfy the five-ad proof requirement. Collection was subsequently adjusted to filter before the result limit and allow one bounded scroll.

Two subsequent Vercel skincare checks each returned nine matching ads with working sample media, satisfying the repeated-check gate. A later fragrance run encountered a closed browser while reading page scripts. The collector now retains complete verified records received before a renderer closure, marks the result partial, and still requires the caller to validate media before counting a proof. Empty failures continue to established sources.

A real collection through `public_beta` imported nine ads and advertiser pages into hosted Postgres in 11.8 seconds. A subsequent quality audit excluded four guide/service/unrelated advertisers from skincare, retaining five product advertisers. The stricter filter now rejects guide pages, social-only landing links, medical services and beauty ads published under unrelated clothing categories. The relevant records appeared in deployed Discover with working creative media and brand navigation. The six-run daily reservation cap and released browser lease were confirmed in the hosted ledger; supplier usage was $0. The limited Meta pilot is enabled; TikTok remains disabled.

Generated local inspection copies in `.vercel` and `reports/benchmark-raw` could not be removed because execution policy rejected the cleanup command. These pre-existing copies remain; operational collection and the supported scripts no longer create local scrape exports. Application source, configuration and required test fixtures are retained for development.

The full shared suite passed 117 tests across 19 files. Rollout checks cover activation gates, supported scopes, actual database budget reservations, lease release, cooldowns, preserved verification history and fallback after an empty partial result. Deployed popup checks passed for full image and video proportions, controls, mobile layout, tabs, keyboard focus and close behavior. These checks create no screenshots.

# Fast brand discovery

“Find new brands” returns verified saved brands in its initial response, then collects more ads in the hosted background queue. The browser refreshes immediately when that response contains additions. Polls started before the click cannot overwrite the new status.

Saved candidates must match the category catalog, their actual native advertiser ID, and the existing product-brand/domain rules. Ignored advertisers and legacy rows containing ads from other advertiser IDs are excluded. A country selection requires saved ad observations for that country; discovery does not invent targeting or country evidence. Existing ads are counted as saved data, rather than newly scraped creatives.

Background discovery searches missing catalog brands. A bounded advertiser lookup on Adspo resolves an exact matching page before collecting its ads; ad copy does not need to mention the brand name. Positive page lookups share the existing 30-day cache. Empty fast lookups have a separate 10-minute cache and do not interfere with ordinary page search. The normal supplier fallback applies when the fast provider is unavailable.

Each brand/country search has its own provider cursor and resolved page ID. Legacy keyword cursors remain saved. Discovery no longer disables Adspo after two pages without new brands. A repeat click resumes the durable job; expired leases and source cooldowns retain the existing recovery behavior. A finished pass reports when no more matching catalog brands were available instead of searching indefinitely for an unreachable target.

The first live speed check on 16 November 2026 returned five verified brands—PUMA, Bandit Running, ASICS, Reebok and Salomon—in **1.8 seconds**, with visible feedback after **200 ms**. The initial saved-data query took **1.1 seconds** in a rolled-back preview. An audit found zero advertiser mismatches in those brands' saved ads. These are individual measurements; additional external results depend on provider availability.

The current regression checks cover **221 distinct tests across 30 files**. Web/shared TypeScript and web lint passed. Tests cover immediate saved results, country evidence, rejection of lookalikes and mismatched advertiser IDs, cursor/lease preservation, fast collection during native cooldowns, protected workers and request filters. Browser checks cover immediate feedback, stale polling and refreshed grids. See [Collection recovery and speed](collection-recovery.md) for the current deployment and production measurements.

Evidence: `reports/brand-speed-initial-production.json`, `reports/brand-speed-production.json`, `reports/brand-speed-audit.json`, and `reports/brand-speed-cleanup.json`.

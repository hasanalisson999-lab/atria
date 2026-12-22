import "server-only";
import { query } from "@/lib/server/db";
import type { CreatorPage } from "@/app/api/creators/route";

export type Channel = "youtube" | "youtube_ads" | "tiktok";
export type SavedSearches = Partial<Record<Channel, CreatorPage & { savedAt: string }>>;

// Use the same keys as /api/creators. Only read saved results, never start a provider run.
export async function savedCreators(
  scope: { query: string; match: string },
  domain: string | null,
): Promise<SavedSearches> {
  const channels: Channel[] = ["youtube", "youtube_ads", "tiktok"];
  const keys = channels.map(
    (channel) =>
      "organic-" +
      channel +
      ":v5:" +
      JSON.stringify([scope.query.toLowerCase(), scope.match.toLowerCase(), domain ?? "", null]),
  );
  const rows = await query(
    async (sql) => sql<{ key: string; result: CreatorPage; saved_at: string }[]>`
 select key,result,created_at::text as saved_at from public.search_cache where key in ${sql(keys)}
 and created_at > now()-interval '30 days'`,
  );
  const saved: SavedSearches = {};
  if (rows.ok)
    for (const row of rows.data) {
      const channel = channels[keys.indexOf(row.key)];
      if (!channel || !row.result?.posts?.length) continue;
      const posts = row.result.posts.filter(
        (post) =>
          post.source === ({ youtube: "youtube", youtube_ads: "youtube_ad", tiktok: "tiktok" } as const)[channel],
      );
      if (posts.length) saved[channel] = { ...row.result, posts, savedAt: new Date(row.saved_at).toISOString() };
    }
  return saved;
}

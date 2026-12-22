-- Cover the per-brand creative counts without reading the much larger ad records.
create index if not exists ads_brand_counts_cover_idx on public.ads (brand_id)
  include (creative_group, media_fingerprint, creative_hash, source, source_ad_id, is_active);

create index if not exists ads_group_id_idx on public.ads (creative_group, id)
  where creative_group is not null;

-- The feed ranks these ads on every fresh batch. Keep the qualifying IDs in an index.
create index if not exists ads_problem_visual_idx on public.ads (id)
  where (raw->'visual_formats') ?| array['Before & After','Demo','Product Features & Benefits','Explainer'];

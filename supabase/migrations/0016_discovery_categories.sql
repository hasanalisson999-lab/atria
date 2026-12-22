-- Brands can advertise in more than one niche (e.g. Nike footwear and apparel).
alter table public.brands add column if not exists categories text[] not null default '{}';
update public.brands set categories = array[category] where category is not null and categories = '{}';
create index if not exists brands_categories_idx on public.brands using gin (categories);

-- Per-batch history preserves pagination when the same creative is shown again.
create table if not exists public.feed_history (
  seed text not null,
  grp text not null,
  brand_id uuid references public.brands(id) on delete cascade,
  shown_at timestamptz not null default now(),
  primary key (seed, grp)
);
create index if not exists feed_history_grp_idx on public.feed_history (grp, shown_at desc);
create index if not exists feed_history_brand_idx on public.feed_history (brand_id, shown_at desc);
alter table public.feed_history enable row level security;

-- Preserve the existing viewing history when switching to immutable batch records.
insert into public.feed_history (seed, grp, brand_id, shown_at)
select 'legacy', fi.grp, (select a.brand_id from public.ads a where coalesce(a.creative_group, a.id::text) = fi.grp limit 1), fi.shown_at
from public.feed_impressions fi on conflict (seed, grp) do nothing;

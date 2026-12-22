-- Reconcile verified Meta ad IDs across supplier creatives and public-library records.
-- Keep external UUID links, saved boards, analysis, media, and job observations.
create table if not exists public.ad_aliases (
  old_ad_id uuid primary key,
  canonical_ad_id uuid not null references public.ads(id) on delete cascade,
  legacy_record jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.ad_aliases enable row level security;
create index if not exists ad_aliases_canonical_idx on public.ad_aliases(canonical_ad_id);
alter table public.ads add column if not exists media_fingerprint text;
create index if not exists ads_media_fingerprint_idx on public.ads(brand_id,media_fingerprint) where media_fingerprint is not null;

alter table public.ads add column if not exists library_ad_id text generated always as (
  case when source='meta_ad_library' then
    case when raw->>'adspo_creative_id' is not null then
      case when raw->>'library_ad_id' ~ '^[0-9]+$' then raw->>'library_ad_id' end
    else case when source_ad_id ~ '^[0-9]+$' then source_ad_id end end
  end
) stored;
create index if not exists ads_native_identity_lookup on public.ads(source,library_ad_id) where library_ad_id is not null;

do $$
declare identity_row record; old_row record; keep_id uuid;
begin
  for identity_row in select source,library_ad_id from public.ads where library_ad_id is not null group by source,library_ad_id having count(*)>1 loop
    select id into keep_id from public.ads where source=identity_row.source and library_ad_id=identity_row.library_ad_id
      order by (source_ad_id=identity_row.library_ad_id) desc,(raw->>'adspo_creative_id' is null) desc,first_seen_at,id limit 1;
    for old_row in select * from public.ads where source=identity_row.source and library_ad_id=identity_row.library_ad_id and id<>keep_id loop
      insert into public.ad_aliases(old_ad_id,canonical_ad_id,legacy_record) values(old_row.id,keep_id,to_jsonb(old_row)||jsonb_build_object(
        'media_records',(select coalesce(jsonb_agg(to_jsonb(m)),'[]'::jsonb) from public.ad_media m where m.ad_id=old_row.id),
        'analysis_record',(select to_jsonb(m) from public.ad_analysis m where m.ad_id=old_row.id),
        'embedding_record',(select to_jsonb(m) from public.ad_embeddings m where m.ad_id=old_row.id)
      )) on conflict(old_ad_id) do update set canonical_ad_id=excluded.canonical_ad_id;
      update public.ad_aliases set canonical_ad_id=keep_id where canonical_ad_id=old_row.id;
      insert into public.board_items(board_id,ad_id,note,added_at)
        select board_id,keep_id,note,added_at from public.board_items where ad_id=old_row.id
        on conflict(board_id,ad_id) do update set note=case when public.board_items.note is not distinct from excluded.note then public.board_items.note else nullif(concat_ws(E'\n',public.board_items.note,excluded.note),'') end,added_at=least(public.board_items.added_at,excluded.added_at);
      insert into public.ad_media select (jsonb_populate_record(null::public.ad_media,to_jsonb(m)||jsonb_build_object('id',gen_random_uuid(),'ad_id',keep_id))).*
        from public.ad_media m where m.ad_id=old_row.id on conflict(ad_id,type,position) do update set
          r2_key=case when split_part(public.ad_media.source_url,'?',1) is not distinct from split_part(excluded.source_url,'?',1) or public.ad_media.source_url is null then coalesce(public.ad_media.r2_key,excluded.r2_key) else public.ad_media.r2_key end,
          thumbnail_r2_key=case when split_part(public.ad_media.preview_url,'?',1) is not distinct from split_part(excluded.preview_url,'?',1) then coalesce(public.ad_media.thumbnail_r2_key,excluded.thumbnail_r2_key) else public.ad_media.thumbnail_r2_key end,
          source_url=coalesce(public.ad_media.source_url,excluded.source_url),preview_url=coalesce(public.ad_media.preview_url,excluded.preview_url);
      insert into public.ad_analysis select (jsonb_populate_record(null::public.ad_analysis,to_jsonb(m)||jsonb_build_object('ad_id',keep_id))).*
        from public.ad_analysis m where m.ad_id=old_row.id on conflict(ad_id) do nothing;
      insert into public.ad_embeddings select (jsonb_populate_record(null::public.ad_embeddings,to_jsonb(m)||jsonb_build_object('ad_id',keep_id))).*
        from public.ad_embeddings m where m.ad_id=old_row.id on conflict(ad_id) do nothing;
      insert into public.scraper_job_ads(job_id,ad_id,first_seen_at) select job_id,keep_id,first_seen_at from public.scraper_job_ads where ad_id=old_row.id
        on conflict(job_id,ad_id) do update set first_seen_at=least(public.scraper_job_ads.first_seen_at,excluded.first_seen_at);
      update public.ads set creative_group=keep_id::text where creative_group=old_row.id::text;
      insert into public.feed_history(seed,grp,brand_id,shown_at) select seed,keep_id::text,brand_id,shown_at from public.feed_history where grp=old_row.id::text
        on conflict(seed,grp) do update set shown_at=greatest(public.feed_history.shown_at,excluded.shown_at);
      delete from public.feed_history where grp=old_row.id::text;
      insert into public.feed_impressions(grp,shown_at,times) select keep_id::text,shown_at,times from public.feed_impressions where grp=old_row.id::text
        on conflict(grp) do update set shown_at=greatest(public.feed_impressions.shown_at,excluded.shown_at),times=public.feed_impressions.times+excluded.times;
      delete from public.feed_impressions where grp=old_row.id::text;
      update public.ads set first_seen_at=least(first_seen_at,old_row.first_seen_at),last_seen_at=greatest(last_seen_at,old_row.last_seen_at),
        body_text=coalesce(body_text,old_row.body_text),headline=coalesce(headline,old_row.headline),description=coalesce(description,old_row.description),
        thumbnail_url=coalesce(thumbnail_url,old_row.thumbnail_url),video_url=coalesce(video_url,old_row.video_url) where id=keep_id;
      delete from public.ads where id=old_row.id;
    end loop;
  end loop;
end;
$$;
update public.ads set source_ad_id=library_ad_id where library_ad_id is not null and source_ad_id<>library_ad_id;
create unique index if not exists ads_native_identity_unique on public.ads(source,library_ad_id) where library_ad_id is not null;
drop index if exists public.ads_native_identity_lookup;

create or replace function public.ensure_native_meta_ad_id() returns trigger language plpgsql as $$
begin
  if new.source='meta_ad_library' and new.raw->>'adspo_creative_id' is not null and new.raw->>'library_ad_id' ~ '^[0-9]+$' then
    new.source_ad_id=new.raw->>'library_ad_id';
  end if;
  return new;
end;
$$;
drop trigger if exists ads_native_identity on public.ads;
create trigger ads_native_identity before insert or update on public.ads for each row execute function public.ensure_native_meta_ad_id();

-- Serialize reservations across function instances so concurrent requests cannot overrun caps.
create or replace function public.reserve_atria_cloud_object(
  p_key text, p_bytes bigint, p_type text, p_byte_limit bigint, p_put_limit bigint
) returns text language plpgsql set search_path=pg_catalog as $$
declare object_status text;
begin
  perform pg_advisory_xact_lock(194872031);
  select status into object_status from public.cloud_media_objects where object_key=p_key;
  if object_status='ready' then return 'ready'; end if;
  if p_bytes<=0 or p_byte_limit<=0 or p_put_limit<=0
     or (select coalesce(sum(byte_size),0) from public.cloud_media_objects where object_key<>p_key)+p_bytes>least(p_byte_limit,1073741824)
     or (select coalesce(sum(units),0) from public.cost_ledger where provider='atria_r2' and created_at>=date_trunc('month',now()))>=least(p_put_limit,50000) then
    return 'allowance';
  end if;
  insert into public.cloud_media_objects(object_key,byte_size,content_type,status)
    values(p_key,p_bytes,p_type,'reserved')
    on conflict(object_key) do update set status='reserved',byte_size=excluded.byte_size,content_type=excluded.content_type,updated_at=now();
  insert into public.cost_ledger(provider,operation,units,usd,meta)
    values('atria_r2','archive-put',1,0,jsonb_build_object('objectKey',p_key,'bytes',p_bytes,'allowance_limited',true));
  return 'reserved';
end;
$$;

create or replace function public.reserve_atria_cloud_view() returns boolean
language plpgsql set search_path=pg_catalog as $$
begin
  perform pg_advisory_xact_lock(194872032);
  if (select coalesce(sum(units),0) from public.cost_ledger where provider='atria_r2_get' and created_at>=date_trunc('month',now()))>=100000 then return false; end if;
  insert into public.cost_ledger(provider,operation,units,usd) values('atria_r2_get','creative-view',1,0);
  return true;
end;
$$;
revoke all on function public.reserve_atria_cloud_object(text,bigint,text,bigint,bigint) from public,anon,authenticated;
revoke all on function public.reserve_atria_cloud_view() from public,anon,authenticated;
grant execute on function public.reserve_atria_cloud_object(text,bigint,text,bigint,bigint) to postgres;
grant execute on function public.reserve_atria_cloud_view() to postgres;

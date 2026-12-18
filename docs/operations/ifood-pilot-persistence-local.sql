-- ISOLATED REVIEW SCRIPT ONLY. NOT A MIGRATION OR AUTHORIZATION TO APPLY.
-- Run against disposable local Postgres/Supabase only after checking URL and credentials.
begin;
create table public.ifood_pilot_poll_guard (
  merchant_id text primary key,
  restaurant_id uuid not null,
  token uuid,
  lease_until timestamptz not null default '-infinity',
  retry_not_before timestamptz not null default '-infinity'
);
create table public.ifood_pilot_commands (
  merchant_id text not null,
  restaurant_id uuid not null,
  local_order_id uuid not null,
  ifood_order_id text not null,
  operation text not null check (operation in ('ready','dispatch')),
  state text not null default 'requested' check (state in ('requested','reserved','submitted','uncertain','observed')),
  token uuid,
  created_at timestamptz not null default clock_timestamp(),
  primary key (merchant_id, ifood_order_id, operation)
);
alter table public.ifood_pilot_poll_guard enable row level security;
alter table public.ifood_pilot_commands enable row level security;
revoke all on public.ifood_pilot_poll_guard, public.ifood_pilot_commands from public, anon, authenticated;
grant select, insert, update on public.ifood_pilot_poll_guard, public.ifood_pilot_commands to service_role;
-- Provider event evidence must not be writable by a tenant JWT. Existing reads remain.
revoke insert, update, delete, truncate on public.ifood_order_events from public, anon, authenticated;

create function public.ifood_pilot_claim_poll(p_restaurant uuid,p_merchant text,p_token uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if not exists(select 1 from public.ifood_integrations i where i.restaurant_id=p_restaurant and i.merchant_id=p_merchant and i.order_sync_enabled) then return false; end if;
  insert into public.ifood_pilot_poll_guard as g (restaurant_id,merchant_id,token,lease_until)
  values(p_restaurant,p_merchant,p_token,clock_timestamp()+interval '120 seconds')
  on conflict (merchant_id) do update set token=excluded.token,lease_until=excluded.lease_until
  where g.restaurant_id=excluded.restaurant_id and g.lease_until<=clock_timestamp() and g.retry_not_before<=clock_timestamp();
  return found;
end $$;

create function public.ifood_pilot_finish_poll(p_restaurant uuid,p_merchant text,p_token uuid,p_retry_ms bigint,p_keep_lease boolean)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  update public.ifood_pilot_poll_guard set token=null,lease_until=case when p_keep_lease then lease_until else '-infinity'::timestamptz end,
    retry_not_before=greatest(retry_not_before,clock_timestamp()+greatest(p_retry_ms,0)*interval '1 millisecond')
  where restaurant_id=p_restaurant and merchant_id=p_merchant and token=p_token and lease_until>clock_timestamp();
  return found;
end $$;

-- Only persisted, processed provider events can authorize the next command.
-- Local optimistic status alone is insufficient. Unknown delivery type fails closed.
create function public.ifood_pilot_stage(p_restaurant uuid,p_merchant text,p_local uuid,p_order text)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  order_status text;
  payload jsonb;
  confirmed boolean;
  ready boolean;
  dispatched boolean;
  terminal boolean;
begin
  if not exists(select 1 from public.ifood_integrations i where i.restaurant_id=p_restaurant and i.merchant_id=p_merchant and i.order_sync_enabled) then return 'blocked'; end if;
  select o.status,o.external_payload into order_status,payload from public.orders o
    where o.id=p_local and o.restaurant_id=p_restaurant and o.external_source='ifood' and o.external_order_id=p_order;
  if not found or payload->'merchant'->>'id' is distinct from p_merchant
    or payload->>'id' is distinct from p_order or payload->>'orderType' is distinct from 'DELIVERY'
    or payload->'delivery'->>'deliveredBy' is distinct from 'MERCHANT' then return 'blocked'; end if;
  select
    coalesce(bool_or(processed_at is not null and (upper(event_code) in ('CFM','CONFIRMED') or upper(event_full_code) in ('CFM','CONFIRMED'))),false),
    coalesce(bool_or(processed_at is not null and (upper(event_code) in ('RTP','READY_TO_PICKUP') or upper(event_full_code) in ('RTP','READY_TO_PICKUP'))),false),
    coalesce(bool_or(processed_at is not null and (upper(event_code) in ('DSP','DISPATCHED') or upper(event_full_code) in ('DSP','DISPATCHED'))),false),
    coalesce(bool_or(upper(event_code) in ('CAN','CANCELLED','CANCELED','CON','CONCLUDED') or upper(event_full_code) in ('CAN','CANCELLED','CANCELED','CON','CONCLUDED')),false)
    into confirmed,ready,dispatched,terminal from public.ifood_order_events
    where restaurant_id=p_restaurant and merchant_id=p_merchant and local_order_id=p_local and ifood_order_id=p_order;
  if dispatched then return 'dispatched'; end if;
  if terminal or order_status in ('canceled','done','delivering') then return 'blocked'; end if;
  if order_status <> 'preparing' then return 'waiting'; end if;
  if ready then return 'ready'; end if;
  if confirmed then return 'confirmed'; end if;
  return 'waiting';
end $$;

create function public.ifood_pilot_request_command(p_restaurant uuid,p_merchant text,p_local uuid,p_order text,p_dispatch boolean)
returns text language plpgsql security invoker set search_path = '' as $$
declare stage text;
begin
  stage:=public.ifood_pilot_stage(p_restaurant,p_merchant,p_local,p_order);
  if stage not in ('confirmed','ready','dispatched') then return 'blocked'; end if;
  if stage='dispatched' then return 'observed'; end if;
  insert into public.ifood_pilot_commands (restaurant_id,merchant_id,local_order_id,ifood_order_id,operation,state)
  values(p_restaurant,p_merchant,p_local,p_order,'ready',case when stage='ready' then 'observed' else 'requested' end)
  on conflict do nothing;
  if p_dispatch then
    insert into public.ifood_pilot_commands (restaurant_id,merchant_id,local_order_id,ifood_order_id,operation)
    values(p_restaurant,p_merchant,p_local,p_order,'dispatch') on conflict do nothing;
  end if;
  return 'pending';
end $$;

-- Reconcile any uncertain/submitted/reserved commands with observed provider events.
-- Return only eligible requests; permanently ambiguous ready commands are not retried.
create function public.ifood_pilot_work(p_restaurant uuid,p_merchant text)
returns table(local_order_id uuid,ifood_order_id text,operation text)
language plpgsql security invoker set search_path = '' as $$
begin
  update public.ifood_pilot_commands c set state='observed',token=null
  where c.restaurant_id=p_restaurant and c.merchant_id=p_merchant and c.state<>'observed'
    and (public.ifood_pilot_stage(c.restaurant_id,c.merchant_id,c.local_order_id,c.ifood_order_id)='dispatched'
      or (c.operation='ready' and public.ifood_pilot_stage(c.restaurant_id,c.merchant_id,c.local_order_id,c.ifood_order_id)='ready'));
  return query select c.local_order_id,c.ifood_order_id,c.operation
    from public.ifood_pilot_commands c where c.restaurant_id=p_restaurant and c.merchant_id=p_merchant and c.state='requested'
    and ((c.operation='ready' and public.ifood_pilot_stage(c.restaurant_id,c.merchant_id,c.local_order_id,c.ifood_order_id)='confirmed')
      or (c.operation='dispatch' and public.ifood_pilot_stage(c.restaurant_id,c.merchant_id,c.local_order_id,c.ifood_order_id)='ready'))
    order by c.created_at,c.operation limit 10;
end $$;

-- Atomic reservation: never expires/reclaims a provider mutation. A crash after
-- reservation is indistinguishable from a sent request; reconcile via events.
create function public.ifood_pilot_claim_command(p_restaurant uuid,p_merchant text,p_local uuid,p_order text,p_operation text,p_token uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  update public.ifood_pilot_commands c set state='reserved',token=p_token
  where c.restaurant_id=p_restaurant and c.merchant_id=p_merchant and c.local_order_id=p_local
    and c.ifood_order_id=p_order and c.operation=p_operation and c.state='requested'
    and ((p_operation='ready' and public.ifood_pilot_stage(p_restaurant,p_merchant,p_local,p_order)='confirmed')
      or (p_operation='dispatch' and public.ifood_pilot_stage(p_restaurant,p_merchant,p_local,p_order)='ready'));
  return found;
end $$;

create function public.ifood_pilot_finish_command(p_restaurant uuid,p_merchant text,p_local uuid,p_order text,p_operation text,p_token uuid,p_submitted boolean)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  update public.ifood_pilot_commands c set state=case when p_submitted then 'submitted' else 'uncertain' end
  where c.restaurant_id=p_restaurant and c.merchant_id=p_merchant and c.local_order_id=p_local and c.ifood_order_id=p_order
    and c.operation=p_operation and c.token=p_token and c.state='reserved';
  return found;
end $$;

revoke all on function public.ifood_pilot_claim_poll(uuid,text,uuid), public.ifood_pilot_finish_poll(uuid,text,uuid,bigint,boolean),
  public.ifood_pilot_stage(uuid,text,uuid,text), public.ifood_pilot_request_command(uuid,text,uuid,text,boolean),
  public.ifood_pilot_work(uuid,text), public.ifood_pilot_claim_command(uuid,text,uuid,text,text,uuid),
  public.ifood_pilot_finish_command(uuid,text,uuid,text,text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.ifood_pilot_claim_poll(uuid,text,uuid), public.ifood_pilot_finish_poll(uuid,text,uuid,bigint,boolean),
  public.ifood_pilot_stage(uuid,text,uuid,text), public.ifood_pilot_request_command(uuid,text,uuid,text,boolean),
  public.ifood_pilot_work(uuid,text), public.ifood_pilot_claim_command(uuid,text,uuid,text,text,uuid),
  public.ifood_pilot_finish_command(uuid,text,uuid,text,text,uuid,boolean) to service_role;
commit;

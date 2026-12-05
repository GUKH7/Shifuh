-- Local demo only. Not a production migration.
create table if not exists public.finance_local_snapshots (
 restaurant_id uuid not null references public.restaurants(id) on delete cascade,
 revision integer not null check (revision between 1 and 10000),
 created_by uuid not null default auth.uid() references auth.users(id),
 created_at timestamptz not null default now(),
 payload jsonb not null check (jsonb_typeof(payload)='object' and payload->>'version'='1' and payload ?& array['ledger','plan','assumptions','orders','closings'] and octet_length(payload::text)<=2000000),
 primary key (restaurant_id,revision)
);
alter table public.finance_local_snapshots enable row level security;
revoke all on public.finance_local_snapshots from public, anon, authenticated;
grant select on public.finance_local_snapshots to authenticated;
grant insert (restaurant_id,revision,payload) on public.finance_local_snapshots to authenticated;
drop policy if exists finance_local_read on public.finance_local_snapshots;
create policy finance_local_read on public.finance_local_snapshots for select to authenticated using (
 exists (select 1 from public.restaurant_members m where m.restaurant_id=finance_local_snapshots.restaurant_id and m.user_id=(select auth.uid()) and m.role='owner')
);
drop policy if exists finance_local_append on public.finance_local_snapshots;
create policy finance_local_append on public.finance_local_snapshots for insert to authenticated with check (
 created_by=(select auth.uid()) and exists (select 1 from public.restaurant_members m where m.restaurant_id=finance_local_snapshots.restaurant_id and m.user_id=(select auth.uid()) and m.role='owner')
);
create or replace function public.finance_local_next_revision() returns trigger language plpgsql security invoker set search_path='' as $$
declare expected integer;
begin
  if current_user='authenticated' and not exists(select 1 from public.restaurant_members m where m.restaurant_id=new.restaurant_id and m.user_id=auth.uid() and m.role='owner') then raise exception 'unauthorized' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.restaurant_id::text,0));
  select coalesce(max(revision),0)+1 into expected from public.finance_local_snapshots where restaurant_id=new.restaurant_id;
  if new.revision<>expected then raise exception 'revision conflict' using errcode='40001'; end if;
  return new;
end $$;
revoke all on function public.finance_local_next_revision() from public, anon, authenticated;
drop trigger if exists finance_local_revision on public.finance_local_snapshots;
create trigger finance_local_revision before insert on public.finance_local_snapshots for each row execute function public.finance_local_next_revision();
notify pgrst, 'reload schema';

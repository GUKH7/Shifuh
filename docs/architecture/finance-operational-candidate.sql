-- CANDIDATE ONLY. Apply via local homologation script; do not apply to hosted database.
begin;
create schema if not exists finance_operational_private;
revoke all on schema finance_operational_private from public,anon,authenticated;
grant usage on schema finance_operational_private to authenticated;
create table finance_operational_private.activation (
 restaurant_id uuid primary key references public.restaurants(id) on delete restrict,
 enabled boolean not null default false,
 start_month date not null check(extract(day from start_month)=1 and start_month between date '2000-01-01' and date '2098-12-01'),
 configured_at timestamptz not null default now()
);
alter table finance_operational_private.activation enable row level security;
revoke all on finance_operational_private.activation from public,anon,authenticated;
create table finance_operational_private.revisions (
 restaurant_id uuid not null references public.restaurants(id) on delete cascade,
 revision integer not null check(revision between 1 and 10000),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 primary key(restaurant_id,revision)
);
create table finance_operational_private.accounts (
 restaurant_id uuid not null, revision integer not null,
 "id" text not null check ("id" ~ '^[a-zA-Z0-9_-]{1,80}$'),
 "name" text not null check (length(btrim("name")) between 1 and 120),
 "kind" text not null check ("kind" in ('cash','bank','platform')),
 "openingCents" bigint not null check ("openingCents" between 0 and 100000000),
 primary key(restaurant_id,revision,"id"),
 foreign key(restaurant_id,revision) references finance_operational_private.revisions(restaurant_id,revision) on delete cascade
);
create table finance_operational_private.categories (
 restaurant_id uuid not null, revision integer not null,
 "id" text not null check ("id" ~ '^[a-zA-Z0-9_-]{1,80}$'),
 "name" text not null check (length(btrim("name")) between 1 and 120),
 "kind" text not null check ("kind" in ('income','expense')),
 primary key(restaurant_id,revision,"id"),
 foreign key(restaurant_id,revision) references finance_operational_private.revisions(restaurant_id,revision) on delete cascade
);
create table finance_operational_private.rules (
 restaurant_id uuid not null, revision integer not null,
 "id" text not null check ("id" ~ '^[a-zA-Z0-9_-]{1,80}$'),
 "description" text not null check (length(btrim("description")) between 1 and 120),
 "kind" text not null check ("kind" in ('income','expense')),
 "nature" text not null check ("nature" in ('fixed','variable','occasional')),
 "categoryId" text not null check ("categoryId" ~ '^[a-zA-Z0-9_-]{1,80}$'),
 "estimate" bigint not null check ("estimate" between 0 and 100000000),
 "firstMonth" text not null check ("firstMonth" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 "dueDay" integer not null check ("dueDay" between 1 and 31),
 "recurring" boolean not null,
 primary key(restaurant_id,revision,"id"),
 foreign key(restaurant_id,revision) references finance_operational_private.revisions(restaurant_id,revision) on delete cascade,
 foreign key (restaurant_id,revision,"categoryId") references finance_operational_private.categories(restaurant_id,revision,"id"),
 check (nature<>'occasional' or not recurring)
);
create table finance_operational_private.bills (
 restaurant_id uuid not null, revision integer not null,
 "id" text not null check ("id" ~ '^[a-zA-Z0-9_-]{1,80}$'),
 "ruleId" text not null check ("ruleId" ~ '^[a-zA-Z0-9_-]{1,80}$'),
 "month" text not null check ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 "due" date not null check ("due" between date '2000-01-01' and date '2099-12-31'),
 "description" text not null check (length(btrim("description")) between 1 and 120),
 "kind" text not null check ("kind" in ('income','expense')),
 "nature" text not null check ("nature" in ('fixed','variable','occasional')),
 "categoryId" text not null check ("categoryId" ~ '^[a-zA-Z0-9_-]{1,80}$'),
 "estimate" bigint not null check ("estimate" between 0 and 100000000),
 "actual" bigint check ("actual" between 0 and 100000000),
 "settled" boolean not null,
 "paid" bigint not null check ("paid" between 0 and 100000000),
 "locked" boolean not null,
 primary key(restaurant_id,revision,"id"),
 foreign key(restaurant_id,revision) references finance_operational_private.revisions(restaurant_id,revision) on delete cascade,
 foreign key (restaurant_id,revision,"ruleId") references finance_operational_private.rules(restaurant_id,revision,"id"),
 foreign key (restaurant_id,revision,"categoryId") references finance_operational_private.categories(restaurant_id,revision,"id"),
 unique(restaurant_id,revision,"ruleId",month),
 check (paid<=coalesce(actual,0) and (not settled or actual is not null and paid=actual) and (actual is null or actual=0 or settled=(paid=actual)))
);
create table finance_operational_private.movements (
 restaurant_id uuid not null, revision integer not null,
 "id" text not null check ("id" ~ '^[a-zA-Z0-9_-]{1,80}$'),
 "date" date not null check ("date" between date '2000-01-01' and date '2099-12-31'),
 "accountId" text not null check ("accountId" ~ '^[a-zA-Z0-9_-]{1,80}$'),
 "categoryId" text not null check ("categoryId" ~ '^[a-zA-Z0-9_-]{1,80}$'),
 "kind" text not null check ("kind" in ('income','expense')),
 "cents" bigint not null check ("cents" between 1 and 100000000),
 "description" text not null check (length(btrim("description")) between 1 and 120),
 "billId" text,
 "reversalOf" text,
 primary key(restaurant_id,revision,"id"),
 foreign key(restaurant_id,revision) references finance_operational_private.revisions(restaurant_id,revision) on delete cascade,
 foreign key (restaurant_id,revision,"accountId") references finance_operational_private.accounts(restaurant_id,revision,"id"),
 foreign key (restaurant_id,revision,"categoryId") references finance_operational_private.categories(restaurant_id,revision,"id"),
 foreign key (restaurant_id,revision,"billId") references finance_operational_private.bills(restaurant_id,revision,"id"),
 foreign key (restaurant_id,revision,"reversalOf") references finance_operational_private.movements(restaurant_id,revision,"id"),
 unique(restaurant_id,revision,"reversalOf")
);
create table finance_operational_private.orders (
 restaurant_id uuid not null, revision integer not null,
 "id" text not null check ("id" ~ '^[a-zA-Z0-9_-]{1,80}$'),
 "month" text not null check ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 "gross" bigint not null check ("gross" between 1 and 100000000),
 "fees" bigint not null check ("fees" between 0 and 100000000),
 "net" bigint not null check ("net" between 0 and 100000000),
 "dueDay" integer not null check ("dueDay" between 1 and 31),
 primary key(restaurant_id,revision,"id"),
 foreign key(restaurant_id,revision) references finance_operational_private.revisions(restaurant_id,revision) on delete cascade,
 check (fees<gross and net=gross-fees)
);
create table finance_operational_private.assumptions (
 restaurant_id uuid not null, revision integer not null,
 "month" text not null check ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 "budgetRevenue" bigint not null check ("budgetRevenue" between 0 and 100000000),
 "salesToDate" bigint not null check ("salesToDate" between 0 and 100000000),
 "elapsedDays" integer not null check ("elapsedDays" between 0 and 31),
 "operatingDays" integer not null check ("operatingDays" between 1 and 31),
 "targetMargin" double precision not null check ("targetMargin">=0 and "targetMargin"<100),
 "ticketCents" bigint not null check ("ticketCents" between 0 and 100000000),
 primary key(restaurant_id,revision,"month"),
 foreign key(restaurant_id,revision) references finance_operational_private.revisions(restaurant_id,revision) on delete cascade,
 check ("elapsedDays"<="operatingDays" and ("elapsedDays">0 or "salesToDate"=0))
);
create table finance_operational_private.closings (
 restaurant_id uuid not null, revision integer not null,
 "month" text not null check ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
 "revenue" bigint not null check ("revenue" between 0 and 100000000),
 "expenses" bigint not null check ("expenses">=0),
 "fees" bigint not null check ("fees">=0),
 "result" bigint not null,
 "margin" double precision,
 "budgetRevenue" bigint not null check ("budgetRevenue" between 0 and 100000000),
 "budgetExpense" bigint not null check ("budgetExpense">=0),
 "budgetResult" bigint not null,
 primary key(restaurant_id,revision,"month"),
 foreign key(restaurant_id,revision) references finance_operational_private.revisions(restaurant_id,revision) on delete cascade
);
alter table finance_operational_private.revisions enable row level security;
revoke all on finance_operational_private.revisions from public,anon,authenticated;
create policy owner_read on finance_operational_private.revisions for select to authenticated using (exists (select 1 from public.restaurant_members m where m.restaurant_id=revisions.restaurant_id and m.user_id=(select auth.uid()) and m.role='owner'));
alter table finance_operational_private.accounts enable row level security;
revoke all on finance_operational_private.accounts from public,anon,authenticated;
create policy owner_read on finance_operational_private.accounts for select to authenticated using (exists (select 1 from public.restaurant_members m where m.restaurant_id=accounts.restaurant_id and m.user_id=(select auth.uid()) and m.role='owner'));
alter table finance_operational_private.categories enable row level security;
revoke all on finance_operational_private.categories from public,anon,authenticated;
create policy owner_read on finance_operational_private.categories for select to authenticated using (exists (select 1 from public.restaurant_members m where m.restaurant_id=categories.restaurant_id and m.user_id=(select auth.uid()) and m.role='owner'));
alter table finance_operational_private.rules enable row level security;
revoke all on finance_operational_private.rules from public,anon,authenticated;
create policy owner_read on finance_operational_private.rules for select to authenticated using (exists (select 1 from public.restaurant_members m where m.restaurant_id=rules.restaurant_id and m.user_id=(select auth.uid()) and m.role='owner'));
alter table finance_operational_private.bills enable row level security;
revoke all on finance_operational_private.bills from public,anon,authenticated;
create policy owner_read on finance_operational_private.bills for select to authenticated using (exists (select 1 from public.restaurant_members m where m.restaurant_id=bills.restaurant_id and m.user_id=(select auth.uid()) and m.role='owner'));
alter table finance_operational_private.movements enable row level security;
revoke all on finance_operational_private.movements from public,anon,authenticated;
create policy owner_read on finance_operational_private.movements for select to authenticated using (exists (select 1 from public.restaurant_members m where m.restaurant_id=movements.restaurant_id and m.user_id=(select auth.uid()) and m.role='owner'));
alter table finance_operational_private.orders enable row level security;
revoke all on finance_operational_private.orders from public,anon,authenticated;
create policy owner_read on finance_operational_private.orders for select to authenticated using (exists (select 1 from public.restaurant_members m where m.restaurant_id=orders.restaurant_id and m.user_id=(select auth.uid()) and m.role='owner'));
alter table finance_operational_private.assumptions enable row level security;
revoke all on finance_operational_private.assumptions from public,anon,authenticated;
create policy owner_read on finance_operational_private.assumptions for select to authenticated using (exists (select 1 from public.restaurant_members m where m.restaurant_id=assumptions.restaurant_id and m.user_id=(select auth.uid()) and m.role='owner'));
alter table finance_operational_private.closings enable row level security;
revoke all on finance_operational_private.closings from public,anon,authenticated;
create policy owner_read on finance_operational_private.closings for select to authenticated using (exists (select 1 from public.restaurant_members m where m.restaurant_id=closings.restaurant_id and m.user_id=(select auth.uid()) and m.role='owner'));
create function finance_operational_private.prevent_start_change() returns trigger language plpgsql security invoker set search_path='' as $finance_start$
begin
 if new.start_month is distinct from old.start_month and exists(select 1 from finance_operational_private.revisions r where r.restaurant_id=old.restaurant_id) then raise exception 'finance start month immutable'; end if;
 return new;
end;
$finance_start$;
revoke all on function finance_operational_private.prevent_start_change() from public,anon,authenticated;
create trigger finance_start_immutable before update on finance_operational_private.activation for each row execute function finance_operational_private.prevent_start_change();
create function finance_operational_private.require_owner(p_restaurant uuid) returns void language plpgsql security definer set search_path='' as $finance_owner$
begin
 if auth.uid() is null or not exists(select 1 from public.restaurant_members m where m.restaurant_id=p_restaurant and m.user_id=auth.uid() and m.role='owner') then raise exception 'finance owner required' using errcode='42501'; end if;
 if not exists(select 1 from finance_operational_private.activation a where a.restaurant_id=p_restaurant and a.enabled) then raise exception 'finance disabled' using errcode='42501'; end if;
end;
$finance_owner$;
revoke all on function finance_operational_private.require_owner(uuid) from public,anon,authenticated;
-- Read-only aggregate of existing orders. No trigger, update or payment inference.
create function finance_operational_private.sales(p_restaurant uuid,p_month text) returns jsonb language plpgsql stable security definer set search_path='' as $finance_sales$
declare first_day date; next_day date; cents bigint; n bigint; refs jsonb;
begin
 perform finance_operational_private.require_owner(p_restaurant);
 if p_month is null or p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then raise exception 'invalid month' using errcode='22023'; end if;
 first_day:=(p_month||'-01')::date; next_day:=(first_day+interval '1 month')::date;
 if exists(select 1 from public.orders o where o.restaurant_id=p_restaurant and o.status='done' and o.is_test is distinct from true and o.created_at>=(first_day::timestamp at time zone 'America/Sao_Paulo') and o.created_at<(next_day::timestamp at time zone 'America/Sao_Paulo') and o.created_at<=statement_timestamp() and (o.total is null or o.total<0 or o.total::text in ('NaN','Infinity','-Infinity'))) then raise exception 'invalid source total' using errcode='23514'; end if;
 select coalesce(sum(round(o.total::numeric*100)),0)::bigint,count(*) into cents,n from public.orders o where o.restaurant_id=p_restaurant and o.status='done' and o.is_test is distinct from true and o.created_at>=(first_day::timestamp at time zone 'America/Sao_Paulo') and o.created_at<(next_day::timestamp at time zone 'America/Sao_Paulo') and o.created_at<=statement_timestamp();
 if cents>100000000 then raise exception 'source total outside pilot limit'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'gross',q.gross,'day',q.order_day) order by q.created_at desc,q.id),'[]'::jsonb) into refs from (select o.id,round(o.total::numeric*100)::bigint as gross,(o.created_at at time zone 'America/Sao_Paulo')::date as order_day,o.created_at from public.orders o where o.restaurant_id=p_restaurant and o.status='done' and o.is_test is distinct from true and round(o.total::numeric*100)>0 and o.created_at>=(first_day::timestamp at time zone 'America/Sao_Paulo') and o.created_at<(next_day::timestamp at time zone 'America/Sao_Paulo') and o.created_at<=statement_timestamp() order by o.created_at desc,o.id limit 100) q;
 return jsonb_build_object('cents',cents,'count',n,'orders',refs);
end;
$finance_sales$;
revoke all on function finance_operational_private.sales(uuid,text) from public,anon,authenticated;
create function finance_operational_private.save_revision(p_restaurant uuid,p_expected integer,p_payload jsonb) returns integer language plpgsql security definer set search_path='' as $finance_save$
declare previous integer; next_revision integer; first_month date; today date; last_month date;
begin
 perform finance_operational_private.require_owner(p_restaurant);
 select a.start_month into first_month from finance_operational_private.activation a where a.restaurant_id=p_restaurant and a.enabled for share;
 today:=(statement_timestamp() at time zone 'America/Sao_Paulo')::date;
 last_month:=(date_trunc('month',today)+interval '1 month')::date;
 if first_month is null or first_month>today or last_month>=first_month+interval '24 months' then raise exception 'invalid pilot window'; end if;
 if p_expected is null or p_expected<0 or p_payload is null or octet_length(p_payload::text)>2000000 or p_payload->>'version' is distinct from '1' or jsonb_typeof(p_payload->'assumptions') is distinct from 'object' then raise exception 'invalid finance payload' using errcode='22023'; end if;
 if jsonb_typeof(p_payload#>'{ledger,accounts}') is distinct from 'array' or jsonb_array_length(p_payload#>'{ledger,accounts}')>100 then raise exception 'invalid accounts' using errcode='22023'; end if;
 if jsonb_typeof(p_payload#>'{ledger,categories}') is distinct from 'array' or jsonb_array_length(p_payload#>'{ledger,categories}')>100 then raise exception 'invalid categories' using errcode='22023'; end if;
 if jsonb_typeof(p_payload#>'{plan,rules}') is distinct from 'array' or jsonb_array_length(p_payload#>'{plan,rules}')>300 then raise exception 'invalid rules' using errcode='22023'; end if;
 if jsonb_typeof(p_payload#>'{plan,bills}') is distinct from 'array' or jsonb_array_length(p_payload#>'{plan,bills}')>900 then raise exception 'invalid bills' using errcode='22023'; end if;
 if jsonb_typeof(p_payload#>'{ledger,movements}') is distinct from 'array' or jsonb_array_length(p_payload#>'{ledger,movements}')>10000 then raise exception 'invalid movements' using errcode='22023'; end if;
 if jsonb_typeof(p_payload->'orders') is distinct from 'array' or jsonb_array_length(p_payload->'orders')>150 then raise exception 'invalid orders' using errcode='22023'; end if;
 if jsonb_typeof(p_payload->'closings') is distinct from 'array' or jsonb_array_length(p_payload->'closings')>24 then raise exception 'invalid closings' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('finance-operational:'||p_restaurant::text,0));
 select coalesce(max(revision),0) into previous from finance_operational_private.revisions where restaurant_id=p_restaurant;
 if previous<>p_expected then raise exception 'finance revision conflict' using errcode='40001'; end if;
 next_revision:=previous+1;
 insert into finance_operational_private.revisions(restaurant_id,revision,created_by) values(p_restaurant,next_revision,auth.uid());
 insert into finance_operational_private.accounts(restaurant_id,revision,"id","name","kind","openingCents") select p_restaurant,next_revision,"id","name","kind","openingCents" from jsonb_to_recordset(p_payload#>'{ledger,accounts}') as x("id" text,"name" text,"kind" text,"openingCents" bigint);
 insert into finance_operational_private.categories(restaurant_id,revision,"id","name","kind") select p_restaurant,next_revision,"id","name","kind" from jsonb_to_recordset(p_payload#>'{ledger,categories}') as x("id" text,"name" text,"kind" text);
 insert into finance_operational_private.rules(restaurant_id,revision,"id","description","kind","nature","categoryId","estimate","firstMonth","dueDay","recurring") select p_restaurant,next_revision,"id","description","kind","nature","categoryId","estimate","firstMonth","dueDay","recurring" from jsonb_to_recordset(p_payload#>'{plan,rules}') as x("id" text,"description" text,"kind" text,"nature" text,"categoryId" text,"estimate" bigint,"firstMonth" text,"dueDay" integer,"recurring" boolean);
 insert into finance_operational_private.bills(restaurant_id,revision,"id","ruleId","month","due","description","kind","nature","categoryId","estimate","actual","settled","paid","locked") select p_restaurant,next_revision,"id","ruleId","month","due","description","kind","nature","categoryId","estimate","actual","settled","paid","locked" from jsonb_to_recordset(p_payload#>'{plan,bills}') as x("id" text,"ruleId" text,"month" text,"due" date,"description" text,"kind" text,"nature" text,"categoryId" text,"estimate" bigint,"actual" bigint,"settled" boolean,"paid" bigint,"locked" boolean);
 insert into finance_operational_private.movements(restaurant_id,revision,"id","date","accountId","categoryId","kind","cents","description","billId","reversalOf") select p_restaurant,next_revision,"id","date","accountId","categoryId","kind","cents","description","billId","reversalOf" from jsonb_to_recordset(p_payload#>'{ledger,movements}') as x("id" text,"date" date,"accountId" text,"categoryId" text,"kind" text,"cents" bigint,"description" text,"billId" text,"reversalOf" text);
 insert into finance_operational_private.orders(restaurant_id,revision,"id","month","gross","fees","net","dueDay") select p_restaurant,next_revision,"id","month","gross","fees","net","dueDay" from jsonb_to_recordset(p_payload->'orders') as x("id" text,"month" text,"gross" bigint,"fees" bigint,"net" bigint,"dueDay" integer);
 insert into finance_operational_private.assumptions(restaurant_id,revision,"month","budgetRevenue","salesToDate","elapsedDays","operatingDays","targetMargin","ticketCents") select p_restaurant,next_revision,"month","budgetRevenue","salesToDate","elapsedDays","operatingDays","targetMargin","ticketCents" from jsonb_to_recordset((select coalesce(jsonb_agg(value || jsonb_build_object('month',key)),'[]'::jsonb) from jsonb_each(p_payload->'assumptions'))) as x("month" text,"budgetRevenue" bigint,"salesToDate" bigint,"elapsedDays" integer,"operatingDays" integer,"targetMargin" double precision,"ticketCents" bigint);
 insert into finance_operational_private.closings(restaurant_id,revision,"month","revenue","expenses","fees","result","margin","budgetRevenue","budgetExpense","budgetResult") select p_restaurant,next_revision,"month","revenue","expenses","fees","result","margin","budgetRevenue","budgetExpense","budgetResult" from jsonb_to_recordset(p_payload->'closings') as x("month" text,"revenue" bigint,"expenses" bigint,"fees" bigint,"result" bigint,"margin" double precision,"budgetRevenue" bigint,"budgetExpense" bigint,"budgetResult" bigint);
 if exists(select 1 from finance_operational_private.rules x where x.restaurant_id=p_restaurant and x.revision=next_revision and (x."firstMonth"<to_char(first_month,'YYYY-MM') or x."firstMonth">to_char(last_month,'YYYY-MM'))) or exists(select 1 from finance_operational_private.bills x where x.restaurant_id=p_restaurant and x.revision=next_revision and (x."month"<to_char(first_month,'YYYY-MM') or x."month">to_char(last_month,'YYYY-MM'))) or exists(select 1 from finance_operational_private.orders x where x.restaurant_id=p_restaurant and x.revision=next_revision and (x."month"<to_char(first_month,'YYYY-MM') or x."month">to_char(last_month,'YYYY-MM'))) or exists(select 1 from finance_operational_private.assumptions x where x.restaurant_id=p_restaurant and x.revision=next_revision and (x."month"<to_char(first_month,'YYYY-MM') or x."month">to_char(last_month,'YYYY-MM'))) or exists(select 1 from finance_operational_private.closings x where x.restaurant_id=p_restaurant and x.revision=next_revision and (x."month"<to_char(first_month,'YYYY-MM') or x."month">to_char(last_month,'YYYY-MM')))  or exists(select 1 from finance_operational_private.movements m where m.restaurant_id=p_restaurant and m.revision=next_revision and (m.date<first_month or m.date>today)) then raise exception 'finance date outside enabled window' using errcode='23514'; end if;
 -- New links must match eligible source orders; old links are immutable.
 if exists(select 1 from finance_operational_private.orders f where f.restaurant_id=p_restaurant and f.revision=next_revision and not exists(select 1 from finance_operational_private.orders old where old.restaurant_id=p_restaurant and old.revision=previous and old.id=f.id) and not exists(select 1 from public.orders o where o.id::text=f.id and o.restaurant_id=p_restaurant and o.status='done' and o.is_test is distinct from true and o.created_at<=statement_timestamp() and to_char(o.created_at at time zone 'America/Sao_Paulo','YYYY-MM')=f.month and round(o.total::numeric*100)=f.gross)) then raise exception 'source order mismatch' using errcode='23514'; end if;
 -- Revalidate source revenue at new closing; never silently rewrite a prior closing.
 if exists(select 1 from finance_operational_private.closings c where c.restaurant_id=p_restaurant and c.revision=next_revision and not exists(select 1 from finance_operational_private.closings old where old.restaurant_id=p_restaurant and old.revision=previous and old.month=c.month) and (c.month>=to_char(today,'YYYY-MM') or c.revenue<>(finance_operational_private.sales(p_restaurant,c.month)->>'cents')::bigint or exists(select 1 from finance_operational_private.orders f where f.restaurant_id=p_restaurant and f.revision=next_revision and f.month=c.month and not exists(select 1 from public.orders o where o.id::text=f.id and o.restaurant_id=p_restaurant and o.status='done' and o.is_test is distinct from true and to_char(o.created_at at time zone 'America/Sao_Paulo','YYYY-MM')=f.month and round(o.total::numeric*100)=f.gross)))) then raise exception 'source sales changed or month still open' using errcode='23514'; end if;
 -- Validate references, recurring bills and all materialized periods.
 if exists(select 1 from finance_operational_private.rules r join finance_operational_private.categories c on (c.restaurant_id,c.revision,c.id)=(r.restaurant_id,r.revision,r."categoryId") where r.restaurant_id=p_restaurant and r.revision=next_revision and r.kind<>c.kind)
 or exists(select 1 from finance_operational_private.movements m join finance_operational_private.categories c on (c.restaurant_id,c.revision,c.id)=(m.restaurant_id,m.revision,m."categoryId") where m.restaurant_id=p_restaurant and m.revision=next_revision and m.kind<>c.kind)
 or exists(select 1 from finance_operational_private.bills b join finance_operational_private.rules r on (r.restaurant_id,r.revision,r.id)=(b.restaurant_id,b.revision,b."ruleId") where b.restaurant_id=p_restaurant and b.revision=next_revision and (b.id<>r.id||'-'||b.month or not (b.month=r."firstMonth" or r.recurring and b.month>r."firstMonth") or (b.kind,b.nature,b."categoryId",b.estimate,b.description) is distinct from (r.kind,r.nature,r."categoryId",r.estimate,r.description) or b.due<>(b.month||'-01')::date+least(r."dueDay",extract(day from ((b.month||'-01')::date+interval '1 month - 1 day'))::integer)-1))
 or exists(select 1 from finance_operational_private.rules r cross join lateral (select to_char(g.month_start,'YYYY-MM') as period_month from generate_series(first_month::timestamp,last_month::timestamp,interval '1 month') as g(month_start)) as mm where r.restaurant_id=p_restaurant and r.revision=next_revision and (mm.period_month=r."firstMonth" or r.recurring and mm.period_month>r."firstMonth") and not exists(select 1 from finance_operational_private.bills b where (b.restaurant_id,b.revision,b."ruleId",b.month)=(r.restaurant_id,r.revision,r.id,mm.period_month)))
 then raise exception 'invalid finance relationships' using errcode='23514'; end if;
 -- A retained fee is not a cash payment. Only a real linked simulated order can justify it.
 if exists(select 1 from finance_operational_private.orders o where o.restaurant_id=p_restaurant and o.revision=next_revision and (
 not exists(select 1 from finance_operational_private.bills b where b.restaurant_id=p_restaurant and b.revision=next_revision and b."ruleId"='order-'||o.id and b.month=o.month and b.kind='income' and b.locked and b.actual=o.net and b.estimate=o.net and b."categoryId"='sales')
 or (o.fees>0 and not exists(select 1 from finance_operational_private.bills b where b.restaurant_id=p_restaurant and b.revision=next_revision and b."ruleId"='fee-'||o.id and b.month=o.month and b.kind='expense' and b.locked and b.actual=o.fees and b.estimate=o.fees and b.paid=o.fees and b.settled and b."categoryId"='fees'))))
 or exists(select 1 from finance_operational_private.bills b where b.restaurant_id=p_restaurant and b.revision=next_revision and b.locked and not exists(select 1 from finance_operational_private.orders o where o.restaurant_id=p_restaurant and o.revision=next_revision and o.month=b.month and (b."ruleId"='order-'||o.id or (o.fees>0 and b."ruleId"='fee-'||o.id))))
 then raise exception 'invalid order or retained fee' using errcode='23514'; end if;
 if exists(select 1 from finance_operational_private.movements m join finance_operational_private.bills b on (b.restaurant_id,b.revision,b.id)=(m.restaurant_id,m.revision,m."billId") where m.restaurant_id=p_restaurant and m.revision=next_revision and ((m.kind,m."categoryId") is distinct from (b.kind,b."categoryId") or b.locked and b.kind='expense'))
 or exists(select 1 from finance_operational_private.movements m join finance_operational_private.movements o on (o.restaurant_id,o.revision,o.id)=(m.restaurant_id,m.revision,m."reversalOf") where m.restaurant_id=p_restaurant and m.revision=next_revision and (m.id=o.id or o."reversalOf" is not null or m.date<o.date or (m."billId",m."accountId",m."categoryId",m.kind,m.cents) is distinct from (o."billId",o."accountId",o."categoryId",o.kind,o.cents)))
 or exists(select 1 from finance_operational_private.bills b where b.restaurant_id=p_restaurant and b.revision=next_revision and not (b.locked and b.kind='expense') and b.paid<>coalesce((select sum(case when m."reversalOf" is null then m.cents else -m.cents end) from finance_operational_private.movements m where (m.restaurant_id,m.revision,m."billId")=(b.restaurant_id,b.revision,b.id)),0))
 then raise exception 'invalid settlement or reversal' using errcode='23514'; end if;
 -- Validate closing against confirmed accrual data, not cash or net payouts.
 if exists(select 1 from finance_operational_private.assumptions a where a.restaurant_id=p_restaurant and a.revision=next_revision and a."operatingDays">extract(day from ((a.month||'-01')::date+interval '1 month - 1 day')))
 or exists(select 1 from finance_operational_private.closings c left join finance_operational_private.assumptions a on (a.restaurant_id,a.revision,a.month)=(c.restaurant_id,c.revision,c.month) where c.restaurant_id=p_restaurant and c.revision=next_revision and (
 a.month is null or a."elapsedDays"<>a."operatingDays" or c.revenue<>a."salesToDate" or c."budgetRevenue"<>a."budgetRevenue"
 or c.revenue<coalesce((select sum(o.gross) from finance_operational_private.orders o where o.restaurant_id=p_restaurant and o.revision=next_revision and o.month=c.month),0)
 or c.fees<>coalesce((select sum(o.fees) from finance_operational_private.orders o where o.restaurant_id=p_restaurant and o.revision=next_revision and o.month=c.month),0)
 or exists(select 1 from finance_operational_private.bills b where b.restaurant_id=p_restaurant and b.revision=next_revision and b.month=c.month and b.kind='expense' and b.actual is null)
 or c.expenses<>coalesce((select sum(b.actual) from finance_operational_private.bills b where b.restaurant_id=p_restaurant and b.revision=next_revision and b.month=c.month and b.kind='expense'),0)
 or c."budgetExpense"<>coalesce((select sum(b.estimate) from finance_operational_private.bills b where b.restaurant_id=p_restaurant and b.revision=next_revision and b.month=c.month and b.kind='expense'),0)
 or c.result<>c.revenue-c.expenses or c."budgetResult"<>c."budgetRevenue"-c."budgetExpense"
 or (c.revenue=0 and c.margin is not null) or (c.revenue>0 and (c.margin is null or not (abs(c.margin-100.0*c.result/c.revenue)<0.000001)))))
 then raise exception 'invalid monthly closing' using errcode='23514'; end if;
 -- Prior revision is immutable. No deleting or rewriting confirmed cash, source rules, orders or closings.
 if exists(select 1 from finance_operational_private.accounts old where old.restaurant_id=p_restaurant and old.revision=previous and not exists(select 1 from finance_operational_private.accounts n where n.restaurant_id=p_restaurant and n.revision=next_revision and n."id"=old."id" and (to_jsonb(n)-'revision')=(to_jsonb(old)-'revision'))) then raise exception 'immutable accounts' using errcode='23514'; end if;
 if exists(select 1 from finance_operational_private.categories old where old.restaurant_id=p_restaurant and old.revision=previous and not exists(select 1 from finance_operational_private.categories n where n.restaurant_id=p_restaurant and n.revision=next_revision and n."id"=old."id" and (to_jsonb(n)-'revision')=(to_jsonb(old)-'revision'))) then raise exception 'immutable categories' using errcode='23514'; end if;
 if exists(select 1 from finance_operational_private.rules old where old.restaurant_id=p_restaurant and old.revision=previous and not exists(select 1 from finance_operational_private.rules n where n.restaurant_id=p_restaurant and n.revision=next_revision and n."id"=old."id" and (to_jsonb(n)-'revision')=(to_jsonb(old)-'revision'))) then raise exception 'immutable rules' using errcode='23514'; end if;
 if exists(select 1 from finance_operational_private.movements old where old.restaurant_id=p_restaurant and old.revision=previous and not exists(select 1 from finance_operational_private.movements n where n.restaurant_id=p_restaurant and n.revision=next_revision and n."id"=old."id" and (to_jsonb(n)-'revision')=(to_jsonb(old)-'revision'))) then raise exception 'immutable movements' using errcode='23514'; end if;
 if exists(select 1 from finance_operational_private.orders old where old.restaurant_id=p_restaurant and old.revision=previous and not exists(select 1 from finance_operational_private.orders n where n.restaurant_id=p_restaurant and n.revision=next_revision and n."id"=old."id" and (to_jsonb(n)-'revision')=(to_jsonb(old)-'revision'))) then raise exception 'immutable orders' using errcode='23514'; end if;
 if exists(select 1 from finance_operational_private.closings old where old.restaurant_id=p_restaurant and old.revision=previous and not exists(select 1 from finance_operational_private.closings n where n.restaurant_id=p_restaurant and n.revision=next_revision and n."month"=old."month" and (to_jsonb(n)-'revision')=(to_jsonb(old)-'revision'))) then raise exception 'immutable closings' using errcode='23514'; end if;
 if exists(select 1 from finance_operational_private.bills old join finance_operational_private.closings c on (c.restaurant_id,c.revision,c.month)=(old.restaurant_id,old.revision,old.month) where old.restaurant_id=p_restaurant and old.revision=previous and not exists(select 1 from finance_operational_private.bills n where n.restaurant_id=p_restaurant and n.revision=next_revision and n.id=old.id and (to_jsonb(n)-'revision'-'paid'-'settled')=(to_jsonb(old)-'revision'-'paid'-'settled')))
 or exists(select 1 from finance_operational_private.bills n join finance_operational_private.closings c on c.restaurant_id=n.restaurant_id and c.revision=previous and c.month=n.month where n.restaurant_id=p_restaurant and n.revision=next_revision and not exists(select 1 from finance_operational_private.bills old where old.restaurant_id=p_restaurant and old.revision=previous and old.id=n.id))
 or exists(select 1 from finance_operational_private.assumptions old join finance_operational_private.closings c on (c.restaurant_id,c.revision,c.month)=(old.restaurant_id,old.revision,old.month) where old.restaurant_id=p_restaurant and old.revision=previous and not exists(select 1 from finance_operational_private.assumptions n where n.restaurant_id=p_restaurant and n.revision=next_revision and n.month=old.month and (to_jsonb(n)-'revision')=(to_jsonb(old)-'revision')))
 then raise exception 'closed competence immutable' using errcode='23514'; end if;
 return next_revision;
end;
$finance_save$;
create function finance_operational_private.load_revision(p_restaurant uuid) returns jsonb language plpgsql security definer set search_path='' as $finance_load$
declare latest integer;
begin
 perform finance_operational_private.require_owner(p_restaurant);
 select max(revision) into latest from finance_operational_private.revisions where restaurant_id=p_restaurant;
 if latest is null then return null; end if;
 return jsonb_build_object('revision',latest,'payload',jsonb_build_object('version',1,'ledger',jsonb_build_object('accounts',(select coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(x)-'restaurant_id'-'revision') order by x."id"),'[]'::jsonb) from finance_operational_private.accounts x where x.restaurant_id=p_restaurant and x.revision=latest),'categories',(select coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(x)-'restaurant_id'-'revision') order by x."id"),'[]'::jsonb) from finance_operational_private.categories x where x.restaurant_id=p_restaurant and x.revision=latest),'movements',(select coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(x)-'restaurant_id'-'revision') order by x."id"),'[]'::jsonb) from finance_operational_private.movements x where x.restaurant_id=p_restaurant and x.revision=latest)), 'plan',jsonb_build_object('rules',(select coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(x)-'restaurant_id'-'revision') order by x."id"),'[]'::jsonb) from finance_operational_private.rules x where x.restaurant_id=p_restaurant and x.revision=latest),'bills',(select coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(x)-'restaurant_id'-'revision') || jsonb_build_object('actual',x.actual) order by x."id"),'[]'::jsonb) from finance_operational_private.bills x where x.restaurant_id=p_restaurant and x.revision=latest)), 'assumptions',(select coalesce(jsonb_object_agg(x.month,to_jsonb(x)-'restaurant_id'-'revision'-'month'),'{}'::jsonb) from finance_operational_private.assumptions x where x.restaurant_id=p_restaurant and x.revision=latest),'orders',(select coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(x)-'restaurant_id'-'revision') order by x."id"),'[]'::jsonb) from finance_operational_private.orders x where x.restaurant_id=p_restaurant and x.revision=latest),'closings',(select coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(x)-'restaurant_id'-'revision') || jsonb_build_object('margin',x.margin) order by x."month"),'[]'::jsonb) from finance_operational_private.closings x where x.restaurant_id=p_restaurant and x.revision=latest)));
end;
$finance_load$;
revoke all on function finance_operational_private.save_revision(uuid,integer,jsonb),finance_operational_private.load_revision(uuid) from public,anon,authenticated;
grant execute on function finance_operational_private.save_revision(uuid,integer,jsonb) to authenticated;
create function public.finance_operational_save(p_restaurant uuid,p_expected integer,p_payload jsonb) returns integer language sql security invoker set search_path='' as $$ select finance_operational_private.save_revision(p_restaurant,p_expected,p_payload) $$;
create function finance_operational_private.context(p_restaurant uuid) returns jsonb language plpgsql security definer set search_path='' as $finance_context$
declare first_month date; today date; last_month date; sales jsonb;
begin
 perform finance_operational_private.require_owner(p_restaurant);
 select a.start_month into first_month from finance_operational_private.activation a where a.restaurant_id=p_restaurant and a.enabled for share;
 today:=(statement_timestamp() at time zone 'America/Sao_Paulo')::date;
 last_month:=(date_trunc('month',today)+interval '1 month')::date;
 if first_month is null or first_month>today or last_month>=first_month+interval '24 months' then raise exception 'invalid pilot window'; end if;
 select jsonb_object_agg(to_char(g,'YYYY-MM'),finance_operational_private.sales(p_restaurant,to_char(g,'YYYY-MM'))) into sales from generate_series(first_month::timestamp,last_month::timestamp,interval '1 month') g;
 return jsonb_build_object('startMonth',to_char(first_month,'YYYY-MM'),'today',today,'sales',sales,'saved',finance_operational_private.load_revision(p_restaurant));
end;
$finance_context$;
revoke all on function finance_operational_private.context(uuid) from public,anon,authenticated;
grant execute on function finance_operational_private.context(uuid) to authenticated;
create function public.finance_operational_context(p_restaurant uuid) returns jsonb language sql security invoker set search_path='' as $$ select finance_operational_private.context(p_restaurant) $$;
revoke all on function public.finance_operational_save(uuid,integer,jsonb),public.finance_operational_context(uuid) from public,anon,authenticated;
grant execute on function public.finance_operational_save(uuid,integer,jsonb),public.finance_operational_context(uuid) to authenticated;
notify pgrst,'reload schema';
commit;

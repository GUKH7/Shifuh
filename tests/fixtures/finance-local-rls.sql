-- Run against seeded disposable local database only.
begin;
select set_config('finance_test.owner',(select user_id::text from public.restaurant_members where restaurant_id='11111111-1111-4111-8111-111111111111'),true);
select set_config('finance_test.payload','{"version":1,"ledger":{},"plan":{},"assumptions":{},"orders":[],"closings":[]}',true);
insert into public.finance_local_snapshots(restaurant_id,revision,created_by,payload) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',1,current_setting('finance_test.owner')::uuid,current_setting('finance_test.payload')::jsonb);
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('finance_test.owner'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('finance_test.owner'),'role','authenticated')::text,true);
insert into public.finance_local_snapshots(restaurant_id,revision,payload) values ('11111111-1111-4111-8111-111111111111',1,current_setting('finance_test.payload')::jsonb);
do $$ begin
 if (select count(*) from public.finance_local_snapshots)<>1 then raise exception 'tenant read isolation failed'; end if;
 begin insert into public.finance_local_snapshots(restaurant_id,revision,payload) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',2,current_setting('finance_test.payload')::jsonb); raise exception 'foreign write allowed'; exception when insufficient_privilege then null; end;
 begin insert into public.finance_local_snapshots(restaurant_id,revision,payload) values ('11111111-1111-4111-8111-111111111111',3,current_setting('finance_test.payload')::jsonb); raise exception 'skipped revision allowed'; exception when serialization_failure then null; end;
 begin update public.finance_local_snapshots set payload='{}'; raise exception 'update allowed'; exception when insufficient_privilege then null; end;
 begin delete from public.finance_local_snapshots; raise exception 'delete allowed'; exception when insufficient_privilege then null; end;
end $$;
insert into public.finance_local_snapshots(restaurant_id,revision,payload) values ('11111111-1111-4111-8111-111111111111',2,current_setting('finance_test.payload')::jsonb);
do $$ begin
 if (select max(revision) from public.finance_local_snapshots)<>2 then raise exception 'append failed'; end if;
 begin insert into public.finance_local_snapshots(restaurant_id,revision,payload) values ('11111111-1111-4111-8111-111111111111',2,current_setting('finance_test.payload')::jsonb); raise exception 'stale revision allowed'; exception when serialization_failure then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
do $$ begin if exists(select 1 from public.finance_local_snapshots) then raise exception 'nonmember read allowed'; end if; end $$;
reset role;
set local role anon;
do $$ begin begin perform count(*) from public.finance_local_snapshots; raise exception 'anon read allowed'; exception when insufficient_privilege then null; end; end $$;
rollback;

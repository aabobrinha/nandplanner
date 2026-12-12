-- Execute no SQL Editor após a migração. Tudo é revertido, inclusive os usuários.
begin;
insert into auth.users(id) values
 ('f740a9b2-ff50-4c19-854d-83ad3cb86701'), ('f740a9b2-ff50-4c19-854d-83ad3cb86702');
set local role authenticated;
select set_config('request.jwt.claim.sub','f740a9b2-ff50-4c19-854d-83ad3cb86701',true);
select public.np_import_legacy('[
 {"collection":"tasks","id":"isolation-task","data":{"id":"isolation-task","title":"temporary"}},
 {"collection":"reminders","id":"isolation-reminder","data":{"id":"isolation-reminder","lastFired":null,"snoozedUntil":null}}
]'::jsonb);
do $$ declare denied boolean:=false; begin
 begin perform public.np_import_legacy('[]'::jsonb); exception when others then denied:=true; end;
 if not denied then raise exception 'Import overwrote existing account'; end if;
 if not public.np_claim_reminder('isolation-reminder','{"id":"isolation-reminder","lastFired":null,"snoozedUntil":null}'::jsonb,'2026-12-12T12:00',false) then raise exception 'First alarm claim failed'; end if;
 if public.np_claim_reminder('isolation-reminder','{"id":"isolation-reminder","lastFired":null,"snoozedUntil":null}'::jsonb,'2026-12-12T12:00',false) then raise exception 'Duplicate alarm claim'; end if;
 perform public.np_snooze_reminder('isolation-reminder','2026-12-12T12:05');
 if not exists(select 1 from public.np_records where id='isolation-reminder' and data->>'snoozedUntil'='2026-12-12T12:05') then raise exception 'Snooze failed'; end if;
end $$;
insert into storage.objects(bucket_id,name) values('np-assets','f740a9b2-ff50-4c19-854d-83ad3cb86701/isolation.txt');
select set_config('request.jwt.claim.sub','f740a9b2-ff50-4c19-854d-83ad3cb86702',true);
do $$ declare denied boolean:=false; n integer; begin
 if exists(select 1 from public.np_records where id='isolation-task') then raise exception 'Cross-account read'; end if;
 if exists(select 1 from storage.objects where bucket_id='np-assets' and name='f740a9b2-ff50-4c19-854d-83ad3cb86701/isolation.txt') then raise exception 'Cross-account file read'; end if;
 begin insert into public.np_records(user_id,collection,id,data) values('f740a9b2-ff50-4c19-854d-83ad3cb86701','tasks','forbidden','{"id":"forbidden"}'); exception when insufficient_privilege then denied:=true; end;
 if not denied then raise exception 'Cross-account insert'; end if;
 update public.np_records set data='{"id":"isolation-task"}' where id='isolation-task'; get diagnostics n=row_count;
 if n<>0 then raise exception 'Cross-account update'; end if;
 delete from public.np_records where id='isolation-task'; get diagnostics n=row_count;
 if n<>0 then raise exception 'Cross-account delete'; end if;
 denied:=false;
 begin insert into storage.objects(bucket_id,name) values('np-assets','f740a9b2-ff50-4c19-854d-83ad3cb86701/forbidden.txt'); exception when insufficient_privilege then denied:=true; end;
 if not denied then raise exception 'Cross-account upload'; end if;
end $$;
reset role;
do $$ begin
 if exists(select 1 from storage.buckets where id='np-assets' and public) then raise exception 'Public bucket'; end if;
 if has_table_privilege('anon','public.np_records','SELECT') then raise exception 'Anonymous read grant'; end if;
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and tablename='np_records') then raise exception 'Realtime missing'; end if;
end $$;
rollback;
select 'PASS: isolamento de contas/arquivos, importacao, alarmes e Realtime; dados temporarios revertidos' as verification;

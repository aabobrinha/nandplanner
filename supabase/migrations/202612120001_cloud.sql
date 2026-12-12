-- Dados do aplicativo: JSON preserva o formato compartilhado entre React e Rust.
begin;
create table public.np_records (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  collection text not null check (collection in ('boards','elements','tasks','tags','events','reminders','sounds','settings')),
  id text not null check (length(id) between 1 and 200),
  parent text,
  data jsonb not null check (jsonb_typeof(data) = 'object' and data->>'id' is not null and data->>'id' = id),
  updated_at timestamptz not null default now(),
  primary key (user_id, collection, id)
);
create index np_records_parent on public.np_records(user_id, collection, parent);
alter table public.np_records enable row level security;
create policy "Somente o dono" on public.np_records for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.np_records from anon;
grant select, insert, update, delete on public.np_records to authenticated;

create function public.np_touch_record() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end;
$$;
create trigger np_touch_record before update on public.np_records
  for each row execute function public.np_touch_record();

-- O importador só preenche uma conta vazia, numa única transação.
create function public.np_import_legacy(rows jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Entre na sua conta'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  if exists(select 1 from public.np_records where user_id = auth.uid()) then
    raise exception 'A conta já possui dados. A importação exige uma conta vazia.';
  end if;
  insert into public.np_records(user_id, collection, id, parent, data)
    select auth.uid(), r->>'collection', r->>'id', r->>'parent', r->'data'
    from jsonb_array_elements(rows) r;
end;
$$;
revoke all on function public.np_import_legacy(jsonb) from public, anon;
grant execute on function public.np_import_legacy(jsonb) to authenticated;

-- Um único dispositivo registra cada disparo. O teste do JSON impede gravar por
-- cima de um lembrete editado em outro dispositivo durante o cálculo do alarme.
create function public.np_claim_reminder(reminder_id text, expected jsonb, fired_at text, snooze boolean)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare changed integer;
begin
  update public.np_records set data = case when snooze
    then jsonb_set(data, '{snoozedUntil}', 'null'::jsonb)
    else jsonb_set(data, '{lastFired}', to_jsonb(fired_at)) end
    where user_id = auth.uid() and collection = 'reminders' and id = reminder_id and data = expected;
  get diagnostics changed = row_count;
  return changed = 1;
end;
$$;
revoke all on function public.np_claim_reminder(text,jsonb,text,boolean) from public, anon;
grant execute on function public.np_claim_reminder(text,jsonb,text,boolean) to authenticated;

create function public.np_snooze_reminder(reminder_id text, until_at text)
returns void language sql security invoker set search_path = '' as $$
  update public.np_records set data = jsonb_set(data, '{snoozedUntil}', to_jsonb(until_at))
    where user_id = auth.uid() and collection = 'reminders' and id = reminder_id;
$$;
revoke all on function public.np_snooze_reminder(text,text) from public, anon;
grant execute on function public.np_snooze_reminder(text,text) to authenticated;

create function public.np_delete_board_elements() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if old.collection = 'boards' then
    delete from public.np_records where user_id = old.user_id and collection = 'elements' and parent = old.id;
  end if;
  return old;
end;
$$;
create trigger np_delete_board_elements after delete on public.np_records
  for each row execute function public.np_delete_board_elements();

-- Os arquivos nunca são públicos. Cada conta usa uma pasta com seu UUID.
insert into storage.buckets(id, name, public, file_size_limit)
  values ('np-assets', 'np-assets', false, 52428800);
create policy "Arquivos privados do nandplanner" on storage.objects for all to authenticated
  using (bucket_id = 'np-assets' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'np-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Realtime é um aviso para reler os registros; exclusões também são reconciliadas.
alter publication supabase_realtime add table public.np_records;
commit;

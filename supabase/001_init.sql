-- Shine Shop: облачные сохранения.
-- Выполнить один раз в своём проекте Supabase: Dashboard → SQL Editor → вставить файл целиком → Run.

-- Одна строка на игрока: сохранение без лога событий (он остаётся на устройстве).
create table if not exists public.saves (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  -- номер ревизии: запись проходит, только если в базе та ревизия, от которой игра шла дальше (src/cloud/store.ts)
  rev        text not null,
  version    integer not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  -- защита от раздувания: сохранение игры — это несколько килобайт
  constraint saves_data_size check (pg_column_size(data) < 64000)
);

-- Доступ к таблице через API — только вошедшим игрокам (в новых проектах права не выдаются сами). Гостям — ничего.
revoke all on table public.saves from anon;
grant usage on schema public to authenticated;
grant select, insert, update on table public.saves to authenticated;

-- Row Level Security: каждый видит и меняет только свою строку.
alter table public.saves enable row level security;

drop policy if exists "saves: read own" on public.saves;
create policy "saves: read own" on public.saves
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "saves: insert own" on public.saves;
create policy "saves: insert own" on public.saves
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "saves: update own" on public.saves;
create policy "saves: update own" on public.saves
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

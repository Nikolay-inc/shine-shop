-- Shine Shop: удаление аккаунта самим игроком («Профиль → Удалить аккаунт», этого требуют App Store и Google Play).
-- Выполнить один раз после 001_init.sql: Dashboard → SQL Editor → вставить файл целиком → Run.

-- Удаляет того, кто вызвал, и никого больше: чужой id передать нельзя. Сохранение уходит вместе с ним (on delete cascade).
create or replace function public.delete_account()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from auth.users where id = (select auth.uid());
$$;

-- Вызывать могут только вошедшие.
revoke all on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;

# Аккаунт и облако: как подключить

Без ключей игра работает как обычно, а карточки аккаунта в профиле нет. Чтобы включить вход и облако:

1. **Проект.** На supabase.com создать отдельный проект (не Glowtrail и не Tinker Stack).
2. **Таблица.** Dashboard → SQL Editor → вставить `001_init.sql` целиком → Run. Потом так же `002_delete_account.sql`:
   кнопка «Удалить аккаунт» в профиле стирает аккаунт и сохранение в облаке. App Store и Google Play требуют её от
   любой игры со входом; без этого файла кнопка покажет ошибку.
3. **Письмо с кодом.** Authentication → Emails → шаблоны «Magic Link» и «Confirm signup»: в тексте должен быть код
   `{{ .Token }}`, без ссылки. Например: «Твой код для Shine Shop: {{ .Token }}». Первый шаблон уходит тем, кто уже
   входил, второй — новым.
4. **Почта.** Встроенная почта Supabase — только для проверки: письма уходят лишь участникам проекта и по нескольку в
   час. Для игроков — свой SMTP (Authentication → Emails → SMTP Settings).
5. **Ключи.** Project Settings → API: адрес проекта и публичный ключ (anon / publishable). Секретный ключ
   (service_role / secret) игре не нужен, его никуда не вставлять.
   - на своей машине — файл `.env.local` в корне (в git не попадает):

     ```
     VITE_SUPABASE_URL=https://….supabase.co
     VITE_SUPABASE_ANON_KEY=…
     ```
   - для сайта — GitHub → Settings → Secrets and variables → Actions → Variables: те же два имени.
6. **Apple и Google** — только в приложении, пока не сделано: включить провайдеров в Authentication → Providers, а оболочка
   приложения кладёт свои окна входа в `appSignIn` (`src/cloud/account.ts`). В браузере этих кнопок нет.

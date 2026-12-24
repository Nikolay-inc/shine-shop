# Чек-лист релиза

Сначала закрытая бета, потом выпуск. Готовность проверяют две команды, они же говорят, чего не хватает:

```bash
npm run ios:check
```

```bash
npm run android:check
```

Без флага они проверяют сборку для беты, с `-- --store` — для выпуска. Отличия:

| | Бета | Выпуск |
| --- | --- | --- |
| Реклама | тестовая, `VITE_ADMOB_TEST` не задан | боевая, `VITE_ADMOB_TEST=0` |
| `VITE_SENTRY_ENV` | `testflight` или `closed-test` | `production` |
| Отладочное меню | можно, `VITE_DEBUG_MENU=1`: нужно для «Benchmark» | нет |

Боевую рекламу тестировщикам не показывай: за нажатия на неё AdMob закрывает аккаунт.

## 1. Один раз: аккаунты и ключи

- [ ] Apple Developer Program и Google Play Console.
- [ ] AdMob и RevenueCat, товары в обоих магазинах — [MONETIZATION.md](MONETIZATION.md).
- [ ] Firebase и Sentry — [ANALYTICS.md](ANALYTICS.md). Для приложения нужны ещё два файла из Firebase:
  - `GoogleService-Info.plist` — перетащить в Xcode в папку App, отметить цель App;
  - `google-services.json` — положить в `android/app/`.
- [ ] Supabase, оба файла SQL — [supabase/README.md](../supabase/README.md). Без него игра выйдет без аккаунтов.
- [ ] Файл `.env.app` в корне проекта (в git не попадает):

  ```
  VITE_SENTRY_DSN=
  VITE_SENTRY_ENV=testflight
  VITE_SUPABASE_URL=
  VITE_SUPABASE_ANON_KEY=
  VITE_REVENUECAT_IOS_KEY=appl_…
  VITE_REVENUECAT_ANDROID_KEY=goog_…
  ADMOB_ANDROID_APP_ID=ca-app-pub-…~…
  VITE_ADMOB_IOS_REWARDED=ca-app-pub-…/…
  VITE_ADMOB_IOS_INTERSTITIAL=ca-app-pub-…/…
  VITE_ADMOB_ANDROID_REWARDED=ca-app-pub-…/…
  VITE_ADMOB_ANDROID_INTERSTITIAL=ca-app-pub-…/…
  ```
- [ ] ID приложения AdMob для iOS — в `ios/App/App/Info.plist`, ключ `GADApplicationIdentifier`.
- [ ] Команда Apple: Xcode → цель App → Signing & Capabilities → Team.
- [ ] Ключ загрузки Google Play. Команда спросит пароль, сохрани файл и пароль в менеджере паролей:

  ```bash
  mkdir -p android/keystore && keytool -genkeypair -v -keystore android/keystore/upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
  ```

  Рядом — `android/keystore.properties` (в git не попадает):

  ```
  storeFile=keystore/upload.jks
  storePassword=
  keyAlias=upload
  keyPassword=
  ```

## 2. Перед каждой сборкой

- [ ] Все проверки из CLAUDE.md зелёные, `main` запушен, CI зелёный.
- [ ] Версия в `package.json` — та, что увидят игроки. Номер сборки растёт сам, он общий у iOS и Android.
- [ ] В `.env.app` окружение и реклама — для беты или для выпуска, по таблице выше.

## 3. iOS

- [ ] `npm run cap:sync` — номер сборки +1, игра внутри приложения.
- [ ] `npm run ios:check` зелёный. Он сам запускает Release на чистых симуляторах iPhone и iPad. Приложение только для
  iPhone, на iPad оно открывается в окне-телефоне, но проверяющие Apple запускают его и там.
- [ ] Xcode → Product → Archive → Distribute App → App Store Connect.
- [ ] Первый раз в App Store Connect:
  - название «Shine Shop: Restore & Relax», bundle id `com.severgames.shineshop`;
  - политика: `https://nikolay-inc.github.io/shine-shop/privacy.html`;
  - App Privacy: почта, ID пользователя, игровой прогресс, действия в игре, ID устройства, примерное место, сбои. Для
    слежения (Tracking) — ID устройства и рекламные данные: это AdMob после разрешения игрока;
  - кадры из `artifacts/store/iphone` (6,9 дюйма). Для iPad кадры не нужны.
- [ ] Окружение `testflight` перед отправкой в App Store сменить на `production` и собрать заново.

После релиза с падениями загрузи символы, иначе стеки в Sentry не прочитать: Xcode → Organizer → архив → Show in Finder,
внутри `dSYMs`, потом `npx @sentry/cli debug-files upload <папка>`. Сама сборка этого пока не делает.

## 4. Android

- [ ] `npm run android:bundle` — подписанный AAB в `artifacts/android/`. Номер сборки не меняет: если iOS в этот раз не
  собирали, сначала `npm run version:bump`.
- [ ] `npm run android:check` зелёный.
- [ ] Без ключа загрузки ту же сборку можно попробовать на телефоне: `npm run android:bundle -- --try` делает APK с
  отладочной подписью.
- [ ] Первый раз в Play Console:
  - пакет `com.severgames.shineshop`, игра, бесплатно, есть реклама и покупки;
  - политика — та же ссылка; удаление аккаунта — `https://nikolay-inc.github.io/shine-shop/delete-account.html`;
  - рекламный идентификатор — да; Data safety — то же, что в App Privacy;
  - возраст: игра не «для детей». Если выбрать возраст до 13 лет, начнут действовать правила Families и для рекламы;
  - иконка `artifacts/store/icon-google-512.png`, обложки `cover-<язык>.png`, кадры `artifacts/store/phone`.
- [ ] Play предупредит, что у нативной библиотеки Sentry нет отладочных символов. Это не ошибка, их неоткуда взять.

Картинки для обоих сторов делают `npm run icons` и `npm run store-shots`.

## 5. На настоящих телефонах

На iPhone и на Android, в сборке для беты:

- [ ] Игра открывается без сети, все предметы на месте.
- [ ] Свернуть на минуту и на час, позвонить во время игры: картинка и звук возвращаются.
- [ ] Вибрация при отклеивании наклейки и на финише. На симуляторе её не проверить.
- [ ] Напоминание: включить в профиле, свернуть, дождаться. Выключить — больше не приходит.
- [ ] «Назад» на Android закрывает окно, лист, потом сворачивает игру.
- [ ] Реклама: ×2 к продаже, ×2 к офлайн-доходу, ускорение; межстраничная — с 20-го предмета. Без сети награда не теряется.
- [ ] Согласие: с европейским адресом сети спрашивает и статистика, и AdMob. Оба ответа меняются в профиле.
- [ ] Покупки в песочнице: каждый товар, отмена, «Восстановить покупки» после переустановки.
- [ ] Вход по коду, прогресс на втором телефоне, удаление аккаунта.
- [ ] Ошибка доходит до Sentry с нужным окружением, события — до Firebase (DebugView).
- [ ] «Benchmark» на слабом Android, среднем Android и iPhone, таблицы — в [REPORT.md](REPORT.md).

## 6. Закрытая бета

- [ ] TestFlight: внешние тестировщики, первую сборку проверяет Apple.
- [ ] Google Play: закрытое тестирование. Личному аккаунту разработчика, созданному после ноября 2023 года, нужно не меньше 12
  тестировщиков 14 дней подряд, иначе выпуск не откроют.
- [ ] 10+ человек на неделю или дольше. Попросить играть как обычно и писать через «Написать в поддержку»: в письме будет
  id игрока, по нему его находят в Sentry и Firebase.

Через неделю разобрать и записать в [REPORT.md](REPORT.md):

| Вопрос | Где смотреть | Тревога |
| --- | --- | --- |
| Сколько времени уходит на предмет | `item_done`, параметр `seconds`, по предметам | вдвое дольше, чем в `npm run sim` |
| Где бросают | последний `item_done` у тех, кто не вернулся; `session_start` на 2-й и 7-й день | много ушедших на одном предмете |
| Понятны ли новые слои | `seconds` на 12, 20, 35 и 50-м предмете | заметно дольше соседних |
| Темп покупок | `buy_tool`, `buy_helper` в первые 15 минут | реже раза в 3 минуты |
| Смотрят ли ролики | `ad_reward`, `ad_failed` | больше 10 % не загрузилось |
| Падения | Sentry, окружение беты | больше 1 % сессий |

## 7. Выпуск

- [ ] Замечания беты исправлены.
- [ ] `.env.app`: `VITE_ADMOB_TEST=0`, `VITE_SENTRY_ENV=production`, строки `VITE_DEBUG_MENU` нет. Собрать заново.
- [ ] `npm run ios:check -- --store` и `npm run android:check -- --store` зелёные.
- [ ] Товары в обоих магазинах одобрены вместе со сборкой.
- [ ] Выпускать по частям: в App Store — phased release, в Google Play — с 10–20 %. Два дня смотреть Sentry.
- [ ] После отправки вернуть в `.env.app` настройки беты.

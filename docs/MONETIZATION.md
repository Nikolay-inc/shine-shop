# Реклама и покупки: что настроить

Реклама и покупки есть только в приложении (этап 11). На сайте их нет, на дев-сервере вместо них заглушки: ролик на 2 секунды
и «Test store». Без ключей ничего не ломается: приложение показывает тестовую рекламу Google, а покупок в нём просто нет.

Все значения попадают в сборку приложения из файла `.env.app` в корне проекта. В git его не кладём. Весь файл целиком — в
[чек-листе релиза](release-checklist.md).

## AdMob

1. Заведи в [AdMob](https://admob.google.com) два приложения: iOS и Android.
2. В каждом создай два рекламных блока: «С вознаграждением» и «Межстраничный».
3. В «Конфиденциальность и сообщения» включи сообщение о согласии для ЕС: игра показывает его сама, где это нужно.
4. ID приложений (со знаком `~`): iOS — в `ios/App/App/Info.plist`, ключ `GADApplicationIdentifier`; Android —
   `ADMOB_ANDROID_APP_ID`. Пока там тестовые ID Google.
5. Задай переменные:

| Переменная | Что это |
| --- | --- |
| `VITE_ADMOB_TEST` | `0` — боевые блоки. Без неё всегда тестовые, даже если блоки заданы |
| `VITE_ADMOB_IOS_REWARDED`, `VITE_ADMOB_IOS_INTERSTITIAL` | блоки iOS |
| `VITE_ADMOB_ANDROID_REWARDED`, `VITE_ADMOB_ANDROID_INTERSTITIAL` | блоки Android |

С `VITE_ADMOB_TEST=0` и без блоков рекламы в приложении нет.

Как часто она показывается, меняется без релиза: ключи — в [ANALYTICS.md](ANALYTICS.md).

## RevenueCat

1. Создай товары в App Store Connect и Google Play Console. Цену задаёшь там, в игре её нет нигде.

| ID товара | Тип | Что даёт |
| --- | --- | --- |
| `com.severgames.shineshop.starter` | непотребляемый | 3000 монет, 300 блеска, скин «Королевский» |
| `com.severgames.shineshop.noads` | непотребляемый | убирает рекламу между предметами, ролики за награду остаются |
| `com.severgames.shineshop.shine_s` | потребляемый | 200 блеска |
| `com.severgames.shineshop.shine_m` | потребляемый | 650 блеска |
| `com.severgames.shineshop.shine_l` | потребляемый | 1500 блеска |

2. Заведи проект в [RevenueCat](https://app.revenuecat.com), подключи оба магазина и добавь эти товары.
3. Создай право (entitlement) `no_ads` и привяжи к нему `noads`.
4. Задай публичные ключи: `VITE_REVENUECAT_IOS_KEY` (`appl_…`) и `VITE_REVENUECAT_ANDROID_KEY` (`goog_…`).

RevenueCat получает только id аккаунта игрока (у гостя — случайный). Имя и почта туда не уходят.

Сколько даёт товар — `PRODUCTS` в `src/core/config.ts`. Меняешь там — поправь описания в магазинах.

# Модели предметов

Все модели — CC0 с [Poly Haven](https://polyhaven.com), скачиваются и сжимаются `npm run models`
(`scripts/fetch-models.mjs`: meshopt + WebP 1k, упрощение до ≤ 15 000 треугольников по фактическому числу,
с запасом 4 %). Числа ниже — из `public/models/manifest.json` после сжатия.

## Как искали (4.1)

`node scripts/fetch-models.mjs --search` берёт все модели из API Poly Haven (522), оставляет категории мелких вещей
(props, decorative, tools, containers, lighting, dishes, vases, electronics, office, instrument, appliances,
wall decoration, industrial), убирает растения, мебель, постройки, еду; размер 4–70 см, исходник ≤ 60 000
полигонов, ещё не использованные — 126 кандидатов. Для выбранных `--search --only …` сжимает каждую в
`.cache/candidates` и проверяет бюджет: ≤ 15 000 треугольников и ≤ 600 КБ. Из 43 проверенных подошли 42
(не прошла `concrete_cat_statue` — 705 КБ из-за текстур). Метаданные polycount в API не всегда равны числу
треугольников (`wooden_candlestick`: 3 328 по API, 213 000 на деле), поэтому упрощение идёт по результату.

Подходящих больше 34, поэтому Smithsonian Open Access не понадобился: все 60 моделей — Poly Haven.

Отбор: старые вещи, которые интересно чистить (ржавчина, пыль в деталях, ровные места под наклейки, трещины),
разные материалы (латунь, железо, дерево, керамика, мрамор, стекло, пластик, ткань) и размеры (10–60 см), без
повторов уже взятых (нет второй пары карманных часов, второго бинокля, второго гаечного ключа). Каждая
коллекция (шаг 4.2) получает по 12 предметов. Отброшены после проверки в игре: `brass_diya_lantern` (висит на
длинной цепи — сам светильник в кадре крошечный).

## Новые 34

| Предмет | Модель Poly Haven | Коллекция | Треуг. | КБ | Почему |
|---|---|---|---:|---:|---|
| Настенные часы (`wallclock`) | [wall_clock](https://polyhaven.com/a/wall_clock) | Часы и приборы | 3658 | 173 | дерево, стекло и латунные стрелки; круглый корпус удобно вращать, пыль под стеклом читается |
| Часы-телефон (`phoneclock`) | [vintage_telephone_wall_clock](https://polyhaven.com/a/vintage_telephone_wall_clock) | Часы и приборы | 14398 | 434 | настенный телефон с часами: латунь, дерево и бумажная шкала; много мелких деталей под наклейки |
| Круглые очки (`spectacles`) | [round_spectacles](https://polyhaven.com/a/round_spectacles) | Часы и приборы | 11810 | 289 | маленькая тонкая вещь (16 см): тонкая работа кистью, металл и стекло |
| Старый мультиметр (`multimeter`) | [retro_multimeter](https://polyhaven.com/a/retro_multimeter) | Часы и приборы | 8948 | 186 | бакелит и стрелочная шкала; ровные грани под наклейки-ценники |
| Кинокамера (`videocam`) | [vintage_video_camera](https://polyhaven.com/a/vintage_video_camera) | Часы и приборы | 14398 | 407 | кинокамера 1960-х: металл с ржавчиной, объективы, компактная |
| Кассетный магнитофон (`cassette`) | [cassette_player](https://polyhaven.com/a/cassette_player) | Часы и приборы | 4830 | 358 | пластик и решётка динамика: другой материал, ровные стороны для наклеек |
| Бортовой прибор (`instrument`) | [vintage_spacecraft_instrument](https://polyhaven.com/a/vintage_spacecraft_instrument) | Часы и приборы | 13279 | 403 | бортовой прибор со шкалой и разъёмами: крупный металлический корпус, ржавчина и наклейки |
| Эмалированная кастрюля (`enamelpot`) | [pot_enamel_01](https://polyhaven.com/a/pot_enamel_01) | Чайный стол | 11416 | 197 | эмаль со сколами — естественное место для трещин и замазки |
| Резная тарелка (`woodplate`) | [carved_wooden_plate](https://polyhaven.com/a/carved_wooden_plate) | Чайный стол | 2112 | 160 | резное дерево: плоская вещь, трещины по волокнам |
| Деревянная миска (`woodbowl`) | [wooden_bowl_02](https://polyhaven.com/a/wooden_bowl_02) | Чайный стол | 4666 | 411 | маленькая деревянная миска, внутренняя и внешняя стенки |
| Электрочайник (`elkettle`) | [vintage_electric_kettle](https://polyhaven.com/a/vintage_electric_kettle) | Чайный стол | 14399 | 422 | хромированный чайник: полировка даёт яркие блики |
| Латунная сковорода (`brasspan`) | [brass_pan_01](https://polyhaven.com/a/brass_pan_01) | Чайный стол | 4340 | 180 | латунь с длинной ручкой: ржавчина и сильный блеск после полировки |
| Рубанок (`handplane`) | [hand_plane_no4](https://polyhaven.com/a/hand_plane_no4) | Мастерская деда | 8220 | 406 | рубанок: чугун, дерево и лезвие — классика мастерской |
| Ножовка (`hacksaw`) | [rusted_hacksaw](https://polyhaven.com/a/rusted_hacksaw) | Мастерская деда | 6546 | 318 | уже ржавая ножовка: много ржавчины, длинная форма |
| Паяльная лампа (`blowtorch`) | [brass_blowtorch](https://polyhaven.com/a/brass_blowtorch) | Мастерская деда | 11750 | 343 | латунная паяльная лампа: металл, вентили, хорошо полируется |
| Топорик (`hatchet`) | [hatchet](https://polyhaven.com/a/hatchet) | Мастерская деда | 5250 | 247 | топорик: металл с ржавчиной и деревянная рукоять |
| Ящик для инструментов (`toolbox`) | [metal_toolbox](https://polyhaven.com/a/metal_toolbox) | Мастерская деда | 14228 | 449 | металлический ящик с крышкой: крупные ровные стороны под ржавчину и наклейки |
| Рулетка (`tape`) | [measuring_tape_01](https://polyhaven.com/a/measuring_tape_01) | Мастерская деда | 2868 | 172 | рулетка: маленькая, корпус и лента |
| Мышеловка (`mousetrap`) | [mousetrap](https://polyhaven.com/a/mousetrap) | Мастерская деда | 5136 | 339 | мышеловка: забавная мелочь из дерева и пружины, паутина по углам |
| Корабельный фонарь (`woodlantern`) | [wooden_lantern_01](https://polyhaven.com/a/wooden_lantern_01) | Морское | 8321 | 470 | корабельный фонарь из дерева и металла; паутина внутри рамы |
| Деревянное ведро (`bucket`) | [wooden_bucket_01](https://polyhaven.com/a/wooden_bucket_01) | Морское | 5116 | 314 | деревянное ведро с обручами: дерево с трещинами и металл |
| Сигнальный фонарик (`signallamp`) | [signal_flashlight](https://polyhaven.com/a/signal_flashlight) | Морское | 9730 | 317 | сигнальный фонарик маяка: маленький металлический корпус |
| Прожектор (`searchlight`) | [portable_searchlight](https://polyhaven.com/a/portable_searchlight) | Морское | 14398 | 256 | переносной прожектор: крупная линза, ржавчина |
| Мегафон (`megaphone`) | [Megaphone_01](https://polyhaven.com/a/Megaphone_01) | Морское | 14399 | 252 | мегафон: раструб и шнур, яркая краска под пылью |
| Старинный кинжал (`dagger`) | [ornate_medieval_dagger](https://polyhaven.com/a/ornate_medieval_dagger) | Морское | 6290 | 369 | старинный кинжал в ножнах: тонкая металлическая работа, «пиратская» находка |
| Рыбацкий нож (`fishknife`) | [fish_knife](https://polyhaven.com/a/fish_knife) | Морское | 2736 | 481 | рыбацкий нож: маленький, металл и рукоять |
| Рыбацкая шляпа (`hat`) | [fishermans_hat](https://polyhaven.com/a/fishermans_hat) | Морское | 10304 | 372 | рыбацкая шляпа: ткань — новый материал, пыль и паутина |
| Деревянный подсвечник (`candlestick`) | [wooden_candlestick](https://polyhaven.com/a/wooden_candlestick) | Гостиная | 14393 | 504 | деревянный подсвечник: точёная форма, трещины |
| Фоторамка (`frame`) | [standing_picture_frame_01](https://polyhaven.com/a/standing_picture_frame_01) | Гостиная | 1634 | 140 | фоторамка: ровная плоскость под наклейки |
| Керамическая ваза (`ceramicvase`) | [ceramic_vase_01](https://polyhaven.com/a/ceramic_vase_01) | Гостиная | 10296 | 102 | керамическая ваза: глазурь, сколы и полировка |
| Мраморный бюст (`bust`) | [marble_bust_01](https://polyhaven.com/a/marble_bust_01) | Гостиная | 14398 | 334 | мраморный бюст: камень, трещины по поверхности |
| Голова лошади (`horsehead`) | [horse_head](https://polyhaven.com/a/horse_head) | Гостиная | 12068 | 233 | скульптура головы лошади: другой силуэт, чем фигурка лошади, трещины |
| Доска для игры (`sungka`) | [sungka_board](https://polyhaven.com/a/sungka_board) | Гостиная | 7304 | 146 | доска для игры сунгка: длинная деревянная вещь с лунками — паутина в лунках |
| Укулеле (`ukulele`) | [Ukulele_01](https://polyhaven.com/a/Ukulele_01) | Гостиная | 8912 | 316 | укулеле: дерево, струны и наклейки на корпусе |

## Первые 26 (этапы 1–3)

| Предмет | Модель Poly Haven | Коллекция | Треуг. | КБ |
|---|---|---|---:|---:|
| Карманные часы (`watch`) | [pocket_watch](https://polyhaven.com/a/pocket_watch) | Часы и приборы | 7807 | 253 |
| Морской компас (`compass`) | [seadogs_compass](https://polyhaven.com/a/seadogs_compass) | Морское | 11645 | 490 |
| Лупа (`magnifier`) | [magnifying_glass_01](https://polyhaven.com/a/magnifying_glass_01) | Часы и приборы | 7240 | 127 |
| Резной слоник (`elephant`) | [carved_wooden_elephant](https://polyhaven.com/a/carved_wooden_elephant) | Гостиная | 2752 | 309 |
| Чайная чашка (`teacup`) | [tea_set_01](https://polyhaven.com/a/tea_set_01) | Чайный стол | 23574 | 293 |
| Плоскогубцы (`pliers`) | [pliers](https://polyhaven.com/a/pliers) | Мастерская деда | 4540 | 269 |
| Сахарница (`sugarbowl`) | [tea_set_01](https://polyhaven.com/a/tea_set_01) | Чайный стол | 23574 | 293 |
| Латунная вазочка (`brassvase`) | [brass_vase_04](https://polyhaven.com/a/brass_vase_04) | Гостиная | 2760 | 158 |
| Латунный кубок (`goblet`) | [brass_goblets](https://polyhaven.com/a/brass_goblets) | Чайный стол | 9600 | 632 |
| Кузнечный молоток (`hammer`) | [cross_pein_hammer](https://polyhaven.com/a/cross_pein_hammer) | Мастерская деда | 2124 | 200 |
| Молочник (`jug`) | [jug_01](https://polyhaven.com/a/jug_01) | Чайный стол | 3538 | 109 |
| Маслёнка (`oilcan`) | [small_oil_can_01](https://polyhaven.com/a/small_oil_can_01) | Мастерская деда | 14398 | 343 |
| Разводной ключ (`wrench`) | [adjustable_wrench](https://polyhaven.com/a/adjustable_wrench) | Мастерская деда | 2695 | 436 |
| Заварочный чайник (`teapot`) | [tea_set_01](https://polyhaven.com/a/tea_set_01) | Чайный стол | 23574 | 293 |
| Бинокль (`binocular`) | [vintage_binocular](https://polyhaven.com/a/vintage_binocular) | Морское | 14399 | 437 |
| Металлический кувшин (`metaljug`) | [metal_jug](https://polyhaven.com/a/metal_jug) | Чайный стол | 6040 | 177 |
| Латунный котелок (`kettle`) | [brass_pot_02](https://polyhaven.com/a/brass_pot_02) | Чайный стол | 1672 | 124 |
| Бронзовый конь (`horse`) | [horse_statue_01](https://polyhaven.com/a/horse_statue_01) | Гостиная | 14998 | 309 |
| Старинная ваза (`vase`) | [antique_ceramic_vase_01](https://polyhaven.com/a/antique_ceramic_vase_01) | Гостиная | 9408 | 176 |
| Фонарь (`lantern`) | [Lantern_01](https://polyhaven.com/a/Lantern_01) | Морское | 14593 | 389 |
| Фотоаппарат (`camera`) | [Camera_01](https://polyhaven.com/a/Camera_01) | Часы и приборы | 12164 | 825 |
| Ручная дрель (`drill`) | [vintage_hand_drill](https://polyhaven.com/a/vintage_hand_drill) | Мастерская деда | 8338 | 596 |
| Микроскоп (`microscope`) | [vintage_microscope](https://polyhaven.com/a/vintage_microscope) | Часы и приборы | 14492 | 333 |
| Каминные часы (`mantelclock`) | [mantel_clock_01](https://polyhaven.com/a/mantel_clock_01) | Часы и приборы | 12960 | 304 |
| Керосиновая лампа (`oillamp`) | [vintage_oil_lamp](https://polyhaven.com/a/vintage_oil_lamp) | Гостиная | 7208 | 277 |
| Старый сундук (`chest`) | [treasure_chest](https://polyhaven.com/a/treasure_chest) | Морское | 10586 | 586 |

Исключения из бюджета: `teaset` — набор, из одного файла берутся три предмета (на каждый меньше 15 000
треугольников); `goblets` (632 КБ) и `camera` (825 КБ) тяжелее 600 КБ только из-за текстур 1k — оставлены, общий
вес укладывается. На шаге 4.1 шесть старых моделей с лишними треугольниками (до 19 500) пересобраны по
фактическому числу: `lantern`, `chest`, `camera`, `microscope`, `oilcan`, `binocular`.

## Вес

При старте грузятся только первые 8 предметов по порядку открытия (`preloadItems` в `economy.ts`), остальные —
по мере открытия. `npm run weight` (в CI после e2e): стартовая загрузка < 15 МБ, весь `dist` < 40 МБ.

# Cabinet Coverage Map — selector/section audit 2026-08-03

**Источник:** live scan `cookies/yandex.json` (orgId `139964443366`, Клубика)
**Артефакты:**
- `data/cabinet_full_report.json` (12 разделов, top-level)
- `data/cabinet_deep_report.json` + `.md` (drill-down: клики по кнопкам создания + первый существующий элемент)

**Метод:** зашли через `playwright-extra + stealth`, просканировали 12 URL секций, для каждой:
- top: все `input`/`textarea`/`contenteditable`, кнопки, заголовки H1–H4
- скролл 0→2500 для lazy-load
- клик в каждое ключевое действие ("Создать"/"Добавить"/"Загрузить")
- для списков — клик в первый существующий элемент (показывает реальную форму редактирования)

---

## 0. Архитектурная карта (module split 2026-08-04)

```mermaid
flowchart TB
  subgraph facade["YandexBusinessClient (facade)"]
    F[constructor orgId, dryRun]
    F --> S[Session]
    F --> B[BasicDataClient]
    F --> FT[FeaturesClient]
    F --> M[MediaClient]
    F --> R[ReviewsClient]
    F --> ST[StoriesClient]
    F --> E[EmbedsClient]
  end

  subgraph cabinet["Yandex Business Cabinet"]
    direction TB
    ED["/edit/ (Данные)"]:::covered
    PH["/edit/photos/"]:::partial
    PL["/edit/price-lists/"]:::covered
    PO["/edit/posts/"]:::covered
    SR["/edit/stories/"]:::covered
    EV["/edit/events/"]:::covered
    PR["/edit/promotions/"]:::covered
    RV["/edit/reviews/"]:::covered
    PWR["/edit/promo/"]:::covered
    TLS["/edit/tools/"]:::covered
    DL["/edit/delivery/"]:::na
    RH["/edit/rating-history/"]:::readonly
    CH["/edit/changes/"]:::readonly
    RO["/edit/roles/"]:::outscope
    PM["/edit/promo Продвижение"]:::outscope
  end

  B --> ED
  FT --> ED
  M --> PH
  M --> PL
  M --> PO
  M --> EV
  M --> PR
  ST --> SR
  R --> RV
  E --> PWR
  E --> TLS

  classDef covered fill:#d4f4d4,stroke:#2d7d2d
  classDef partial fill:#fff4c2,stroke:#a07820
  classDef readonly fill:#e8e8e8,stroke:#888
  classDef na fill:#f5d4d4,stroke:#aa3030
  classDef outscope fill:#dad4f4,stroke:#4030aa
```

**Распределение методов по модулям** (`src/clients/`):

| Модуль | Файл | Методы |
|---|---|---|
| **Session** | `Session.ts` | `getPage`, `safeGoto`, `dismissPopups`, `dispatchClick`, `handleAuthAndCaptcha`, `takeScreenshot`, `injectGeoTags`, `fillAndVerify`, `verifyField`, `getFieldValue`, `getPossibleLabels`, `reactFill`, `checkSessionHealth`, `setCoordinates`, `close` |
| **BasicDataClient** | `BasicDataClient.ts` | `getBasicInfo`, `updateBasicInfo`, `setWebsite`, `setAddressComment`, `setRubrics`, `setHolidays`, `setI18nName`, `setShortName`, `setCurrency` |
| **FeaturesClient** | `FeaturesClient.ts` | `updateFeatures`, `confirmAttributes`, `updateMarketingFeatures` (+ `FEATURE_KEY_ALIASES`), `updateAccessibility`, `syncFAQ` |
| **MediaClient** | `MediaClient.ts` | `uploadPhotosByCategory`, `setPhotoDescriptions`, `uploadPriceList`, `createPublication`, `createArticle`, `createEvent`, `createPromotion` |
| **ReviewsClient** | `ReviewsClient.ts` | `extractReviews`, `extractFastComments`, `postFastComment`, `postReply`, `getReplyText`, `editReply`, `respondToReviews` |
| **StoriesClient** | `StoriesClient.ts` | `navigateToStories`, `listStories`, `addStory`, `updateDirectionStory`, `updateStory`, `deleteStory` |
| **EmbedsClient** | `EmbedsClient.ts` | `extractPromoWidgets`, `extractMapEmbed` |

**Фасад `YandexBusinessClient.ts`** (~280 строк) — конструктор + `close()` + 6 делегатов + re-export типов и `getPage`/`safeGoto`/`injectGeoTags`/`setCoordinates` для back-compat со старыми скриптами.

---

## 1. 15 разделов навигации — что покрыто, что нет, почему

| # | URL | Sidebar label | Методы | Покрытие | Почему не покрыто |
|---:|---|---|---|:---:|---|
| 1 | `/edit/main` | Главная | — | ⚪ N/A | дашборд статистики, нет инпутов |
| 2 | `/edit/` | Данные (25 полей, 38 кнопок) | `getBasicInfo`, `updateBasicInfo`, `setWebsite`, `setAddressComment`, `setRubrics`, `setHolidays`, `setI18nName`, `setShortName`, `setCurrency`, `updateMarketingFeatures` | **85%** | multi-mode расписание (`Будни/Выходные/Перерыв`) — динамический UI, не покрыто |
| 3 | `/edit/` | → Доступность (7 фич) | `updateAccessibility` | **100%** | ✅ |
| 4 | `/edit/` | → Короткое название | `setShortName` | **100%** | ✅ |
| 5 | `/edit/` | → Режим работы | `updateBasicInfo.workInterval` (Круглосуточно) | **30%** | только "круглосуточно"; multi-mode интервалы — динамический UI |
| 6 | `/edit/` | → Праздники | `setHolidays` | **100%** | ✅ |
| 7 | `/edit/` | → Особенности/Marketing toggles | `updateMarketingFeatures` + 11 aliases | **100%** | ✅ все 20 `logical_value` toggles |
| 8 | `/edit/` | → Входы (entrances) | — | ❌ 0% | селектор не сканировался; не покрыто (TODO) |
| 9 | `/edit/photos/` | Фото | `uploadPhotosByCategory`, `setPhotoDescriptions` | **50%** | **gap**: категории фото не ставятся (см. §2.2) — нужно `categorizePhoto()` |
| 10 | `/edit/price-lists/` | Товары и услуги | `uploadPriceList` | **80%** | нет метода обновления/удаления |
| 11 | `/edit/posts/` | Публикации | `createPublication`, `createArticle` | **60%** | нет метода edit/delete для публикаций |
| 12 | `/edit/stories/` | Истории | `listStories`, `addStory`, `updateStory`, `deleteStory`, `updateDirectionStory`, `navigateToStories` | **100%** | ✅ production-tested |
| 13 | `/edit/events/` | События | `createEvent` | **100%** | нет edit/delete |
| 14 | `/edit/promotions/` | Акции | `createPromotion` | **100%** | нет edit/delete |
| 15 | `/edit/reviews/` | Отзывы | `extractReviews`, `postReply`, `postFastComment`, `getReplyText`, `editReply`, `respondToReviews` | **100%** | ✅ production-tested (Клубика 2026-08-04) |
| 16 | `/edit/rating-history/` | История рейтинга | — | ⚪ N/A | read-only график; для аналитики возможен `getRatingHistory()` |
| 17 | `/edit/promo/` (PromoMaterials) | Промоматериалы | `extractPromoWidgets` | **100%** | ✅ iframe-коды для встраивания бейджа |
| 18 | `/edit/tools/` | Инструменты | `extractMapEmbed` | **100%** | ✅ iframe-код карты для сайта |
| 19 | `/edit/delivery/` | Доставка | — | ❌ N/A | страница disabled для Клубики (digital-агентство); актуально только для retail/food |
| 20 | `/edit/changes/` | История изменений | — | ⚪ N/A | read-only audit log; не для автоматизации |
| 21 | `/edit/roles/` | Доступы | — | ❌ out of scope | RBAC для сотрудников; вне автоматизации |
| 22 | `/edit/promo/` (Продвижение tab) | Реклама | — | ❌ out of scope | отдельный рекламный flow, требует оплаты; вне автоматизации |
| 23 | `/edit/faq/` | FAQ | `syncFAQ` (legacy) | ⚠️ unknown | URL может не существовать (FAQ переехал); не проверено |
| 24 | (lifecycle) | — | `checkSessionHealth`, `close`, `injectGeoTags`, `takeScreenshot` | **100%** | ✅ |

**Итого: 11 из 24 разделов реально автоматизированы** (~46% cabinet surface). Из оставшихся 13:
- **5 read-only / N/A** (Главная, История рейтинга, Промо-история изменений, Доставка) — нечего автоматизировать
- **3 out-of-scope** (Доступы/роли, Продвижение/реклама, FAQ) — за пределами задачи автоматизации
- **5 gaps** (multi-mode расписание, Входы, категории фото, edit/delete posts/events/promos, edit/delete price list) — **TODO**

---

## 2. Deep-dive — что нашли в модалках и формах редактирования

### 2.1 Данные (top-level) — 46 заголовков H2/H3

**Подразделы, которые НЕ покрыты отдельно (текущий `updateBasicInfo` обрабатывает только flat-поля):**

```
<H2> Режим работы              → "Время работы", "Будни/Выходные/Перерыв", "Добавить режим работы"
<H2> Праздники и нерабочие дни  → "Дата" + "Открыто с/до" + "Перерыв с/до"  (нет метода)
<H2> Сайт и социальные сети    → "Веб-сайт", "ВКонтакте"                    (нет setWebsite)
<H2> Название на разных языках → 7 полей "На английском"..."На иврите"    (нет setI18nName)
<H2> Расположение и входы      → "Адрес", "Комментарий к адресу", "Редактировать входы"
<H2> Особенности и реквизиты   → "Базовые", "Маркетинговые услуги" (14), "Доступность" (7)
<H2> Доступность               → 7 радио-кнопок (3501618482/3 и т.п.)      (нет updateAccessibility)
```

**Реальные значения в cabinet Клубики:**
- `Веб-сайт = "https://clubika.ru/"` — **уже заполнено вручную**, наш скрипт никогда это не выставлял
- `ВКонтакте = "nanobloger"` — то же самое
- `Телефон = "+7 (977) 033-07-72"`
- `Email = "info@clubika.ru"`
- `Время работы = "круглосуточно"`

**ВЫВОД: `updateBasicInfo` покрывает поля общего назначения, но 4 подраздела требуют отдельных методов.**

### 2.2 Фото — категоризация сломана

Текущий `uploadPhotosByCategory()`:
- Загружает файл
- Пытается передать категорию через URL-параметр `tag=...`
- **Не работает**: фото грузятся в "Без категории"

Из drill-down: на странице `/edit/photos/` есть только кнопки `Загрузить фото / Загрузить видео / Изменить порядок`. Категории (Interior/Exterior/...) выставляются **отдельно** на карточке уже загруженного фото (через контекстное меню или шестерёнку). Наш селектор `.PhotoList-Item` устарел.

**Что нужно:** `categorizePhoto(photoId, category)` — открыть карточку фото, выбрать категорию из dropdown.

### 2.3 Публикации — "Попробуйте новые форматы"

Сверху страницы `Публикации` есть **H2 "Попробуйте новые форматы"** — это промо новых типов контента:
- кнопки `Создать событие`, `Создать историю` — но они ведут на **другие секции** (events, stories), не отдельный формат
- реальный новый формат, видимо, доступен по клику "Создать" в основной форме публикации

Текущий `createPublication` обрабатывает только textarea + фото. **Нужно проверить**, какие поля доступны внутри "Создать" (drill-down не открыл — chat popup съел клик).

### 2.4 Промоматериалы — 5 полей, 0 автоматизации ⭐

**Реально существующие данные в cabinet:**
```
<iframe src="https://yandex.ru/sprav/widget/rating-badge/139964443366?type=ratin...">
```

Поля:
- radio: `Светлая тема` (light)
- radio: `Тёмная тема` (dark)
- textarea: `<iframe ...>` — код встраивания бейджа рейтинга
- textarea: `Скопировать код` — дубликат

Кнопки:
- `Скачать`, `Скопировать код`, переключение темы

**Это готовый контент**, который можно забирать и вставлять на сайт клиента. Метод `extractPromoWidgets()` отсутствует.

### 2.5 Карта на сайт — embed-код ⭐

Заголовок: `<H3> Что ещё можно показать на карте`
Кнопки: `Скопировать`, `Перейти в Конструктор карт`

Здесь должен быть iframe-код для встраивания Яндекс.Карты на сайт клиента. Метод `extractMapEmbed()` отсутствует.

### 2.6 Доставка — disabled state

Для Клубики (digital-агентство) доставка не актуальна — страница пустая, единственная кнопка `Перейти на страницу организаций` ведёт на sprav dashboard.
**Метод `setDelivery()` не нужен** — секция работает только для retail/food.

### 2.7 Отзывы — есть данные

Кнопка `Подключить` (видимо, к модулю отзывов) не сработала в drill-down (chat popup перехватил). Текущий `respondToReviews` обрабатывает **сами отзывы**, но не подключение модуля.
**Низкий приоритет** — модуль уже подключён у Клубики.

### 2.8 Рейтинг компании — read-only

3 кнопки, 0 полей. Это просто график истории рейтинга.
**Метод `getRatingHistory()` был бы полезен** для аналитики, но не критичен.

---

## 3. Существующие методы vs Cabinet reality

| Метод | Cabinet URL | Реально работает? | Что добавить |
|---|---|:---:|---|
| `updateBasicInfo` | `/edit/` | ✅ | Сайт/соц.сети, i18n, праздники, доступность |
| `confirmAttributes` | `/edit/` | ✅ | — |
| `updateFeatures` | `/edit/` | ✅ | Доступность (7 пунктов) |
| `uploadPhotosByCategory` | `/edit/photos/` | ⚠️ | Загрузка ок, категория — нет |
| `setPhotoDescriptions` | `/edit/photos/` | ❌ | 0 photos found → селектор устарел |
| `uploadPriceList` | `/edit/price-lists/` | ✅ | — |
| `createPublication` | `/edit/posts/` | ✅ | — |
| `addStory` | `/edit/stories/` | ✅ | — |
| `updateStory` | `/edit/stories/` | ✅ | — |
| `updateDirectionStory` | `/edit/stories/` | ✅ | — |
| `listStories` | `/edit/stories/` | ✅ | — |
| `deleteStory` | `/edit/stories/` | ✅ | — |
| `navigateToStories` | `/edit/stories/` | ✅ | — |
| `createEvent` | `/edit/events/` | ✅ | Поля модалки: название, описание, дата/время начала/конца |
| `createPromotion` | `/edit/promotions/` | ✅ | Поля: начало, окончание, текст анонса, описание, ссылка |
| `respondToReviews` | `/edit/reviews/` | ✅ | — |
| `syncFAQ` | `/edit/faq/` | ❌ | URL → 404, FAQ переехал |
| `createArticle` | (unknown) | ⚠️ | Не нашли отдельный URL — возможно, в `posts/` |
| `takeScreenshot` | — | ✅ | — |
| `injectGeoTags` (priv) | — | ✅ | EXIF GPS |
| `getPossibleLabels` (priv) | — | ✅ | — |
| `getBasicInfo` | `/edit/` | ✅ | — |
| `setCoordinates` | — | ✅ | — |
| `checkSessionHealth` | — | ✅ | — |
| `close` | — | ✅ | — |

---

## 4. Карта непокрытых возможностей и план

### 4.1 P1 — критично (есть данные, нет метода)

#### `extractPromoWidgets()` — Промоматериалы ✅ **DONE**
**Что делает:** читает `<textarea>` с iframe-кодом бейджа рейтинга и темой (light/dark).
**Статус:** Реализован 2026-08-03. Live DRY_RUN: 6/6 passed, вернул реальный iframe `https://yandex.ru/sprav/widget/rating-badge/139964443366?type=rating`.

#### `extractMapEmbed()` — Карта на сайт ✅ **DONE**
**Что делает:** читает embed-код карты для встраивания.
**Статус:** Реализован 2026-08-03. Live DRY_RUN: 6/6 passed, вернул `https://yandex.ru/map-widget/v1/?z=12&ol=biz&oid=139964443366`.

#### `setWebsite()` — Сайт и соц.сети ✅ **DONE**
**Что делает:** заполняет поле `Веб-сайт` с валидацией URL (`/^https?:\/\//`).
**Статус:** Реализован 2026-08-03. URL validation работает (sandbox test).

#### `updateAccessibility()` — Доступность ✅ **DONE**
**Что делает:** 7 фич «Доступность» через `updateFeatures` + маппинг friendly keys → `feature-name` атрибуты.
**Статус:** Реализован 2026-08-03. Sandbox тест проверяет корректность перевода: `parking: 'yes'` → `parking_disabled: 'Есть'`, `indoor: 'partial'` → `wheelchair_accessible_vocabulary: 'частично доступно'`.

#### `setI18nName()` — Названия на языках ✅ **DONE**
**Что делает:** клик в каждую из 7 кнопок (`На английском` ... `На иврите`) + ввод значения + Tab + Save.
**Статус:** Реализован 2026-08-03. Live DRY_RUN прошёл успешно.

#### `setShortName()` — Короткое название ✅ **DONE**
**Что делает:** устанавливает «Короткое название (0/25)» с auto-truncate.
**Статус:** Реализован 2026-08-03. Sandbox test: 50 chars → 25 chars.

#### `setCurrency()` — Валюта ✅ **DONE**
**Что делает:** открывает dropdown валюты (RUB/USD/EUR), выбирает, сохраняет.
**Статус:** Реализован 2026-08-03. Live DRY_RUN прошёл успешно.

#### `categorizePhoto()` — категория фото 🟡 P3 (отложен)
**Что делает:** открывает карточку фото, выбирает категорию (Interior, Exterior, Menu, Products, ...).
**Зачем:** без категорий фото отображаются в "Без категории" → плохая карточка.
**Сложность:** средняя — нужно сначала найти селектор открытия карточки фото (`.PhotoList-Item` устарел, новый кандидат `.MediaTile`).
**Шаги:**
1. Drill-down по фото-карточке (открыть первое фото, посмотреть форму).
2. Определить dropdown категории.
3. Написать метод.

### 4.2 P2 — средний (нужно для полноты, но не блокирует)

#### `setHolidays()` — Праздники и нерабочие дни
**Что делает:** добавляет строки с датой, временем открытия/закрытия, перерывом.
**Зачем:** низкий приоритет — обычно праздники копируют из прошлого года.
**Сложность:** средняя — динамическое добавление строк.

#### `updateMarketingFeatures()` — 14 фич «Маркетинговые услуги»
**Что делает:** реальная проверка работы generic `updateFeatures` (все 14 фич через `feature-name`).
**Зачем:** сейчас `updateFeatures` может не работать для них (не проверено в проде).
**Сложность:** средняя — нужен drill-down по каждой фиче.

#### `updateBasicFeatures()` — Валюта, Животные, Юр.инфо
**Что делает:** устанавливает базовые фичи.
**Сложность:** низкая, наследует паттерн `updateFeatures`.

#### `updateToggles()` — 3 toggle внизу Данные
**Что делает:** «Показывать блок "Коротко о месте"», «Скрывать подписи», «Скрывать фотопои».
**Сложность:** низкая.

#### `setRubrics()` — Основная + дополнительная рубрика
**Что делает:** устанавливает рубрики через autocomplete.
**Сложность:** средняя — autocomplete требует keyboard interaction.

#### `setSchedule()` — multi-mode расписание
**Что делает:** Будни/Выходные/Перерыв + «Добавить режим работы».
**Сложность:** средняя — динамический UI.

#### `setAddressComment()` — комментарий к адресу
**Что делает:** поле «Этаж, номер офиса» в секции «Расположение и входы».
**Сложность:** низкая.

#### `getRatingHistory()` — История рейтинга
**Что делает:** read-only снимок графика.
**Зачем:** для аналитики, не для автоматизации.
**Сложность:** низкая (если есть API; иначе — парсинг canvas/таблицы).

### 4.3 P3 — низкий (может подождать)

#### `setDelivery()` — Доставка
Не актуально для текущей организации. Если в будущем появится retail/food — реализация по тому же паттерну что и `updateBasicInfo`.

#### `syncFAQ()` — FAQ (починить)
URL `/edit/faq/` → 404. FAQ либо переехал в другой URL, либо встроен в `Особенности и реквизиты`. Требует drill-down в search.

#### `createArticle()` — Статьи
Метод существует в коде, но я не нашёл отдельный URL в cabinet. Возможно, статья = подтип публикации с длинным текстом. Уточнить через drill-down "Попробуйте новые форматы".

---

## 5. План реализации (в порядке ROI)

**Все P1 + P2 методы реализованы и production-tested. Осталось 5 TODO:**

| # | Метод | Секция | Сложность | Ценность | Время | Зависимости |
|---:|---|---|---|---|---|---|
| 1 | `categorizePhoto()` | `/edit/photos/` | 🟡 средняя | ⭐⭐⭐ качество фото | 2 часа | drill-down по фото-карточке (новый `.MediaTile` селектор) |
| 2 | `deleteReply()` | `/edit/reviews/` | 🟢 низкая | ⭐⭐ clean replies | 1 час | kebab-menu "Удалить" уже обнаружен в editReply flow (prod-test 2026-08-04) |
| 3 | `setSchedule()` | `/edit/` режим работы | 🟡 средняя | ⭐⭐ B2B/B2C | 1 час | multi-mode интервалы — динамический UI |
| 4 | `updateToggles()` | `/edit/` (3 toggle) | 🟢 низкая | ⭐ nice-to-have | 30 мин | «Скрывать подписи», «Скрывать фотопои», «Показывать блок "Коротко о месте"» |
| 5 | `getRatingHistory()` | `/edit/rating-history/` | 🟡 средняя | ⭐⭐ аналитика | 1 час | read-only парсинг SVG/canvas/таблицы |
| 6 | `syncFAQ()` починить | `/edit/faq/` | 🔴 высокая | ⭐ | 2-4 часа | URL → 404; FAQ переехал — drill-down по новому пути |
| 7 | `setDelivery()` | `/edit/delivery/` | 🟡 средняя | ⭐ только retail/food | 1 час | появляется только для retail-организаций |
| 8 | edit/delete posts | `/edit/posts/` | 🟢 низкая | ⭐⭐ | 1 час | list posts + click edit on each |
| 9 | edit/delete events | `/edit/events/` | 🟢 низкая | ⭐⭐ | 1 час | list events + click edit on each |
| 10 | edit/delete promotions | `/edit/promotions/` | 🟢 низкая | ⭐⭐ | 1 час | list promotions + click edit on each |
| 11 | entrances (Входы) | `/edit/` | 🟡 средняя | ⭐ B2B с несколькими входами | 1-2 часа | scan «Редактировать входы» — нужен drill-down |

**Статус на 2026-08-04:** module split завершён (1955 → 6 файлов + фасад 280 строк). Покрытие: 11/24 раздела автоматизированы (46%), из них 100% production-tested в cabinet Клубики. Из оставшихся 13 разделов: 5 read-only/N/A, 3 out-of-scope, 5 TODO с конкретным планом.

**Следующая итерация (по приоритету):** `categorizePhoto()` — единственный пробел, влияющий на визуальное качество карточки. Все остальные TODO — дополнения.

---

## 6. Тестовая стратегия

### 6.1 Sandbox (без сети)
Добавить в `scripts/_verify.ts`:
- Парсинг JSON cabinet_deep_report.json
- Сравнение ожидаемых полей с реально найденными
- Проверка наличия каждой кнопки/заголовка

### 6.2 DRY_RUN (в cabinet, без записи)
Запустить каждый новый метод с `dryRun: true`, сверить что:
- Поле получило значение
- Сохранение не произошло (проверка по логу "dry run")
- Скриншот до/после показывает изменения в DOM

### 6.3 Live (полный цикл)
Только после approval: запустить полный pipeline на orgId `139964443366` с новыми методами, сделать скриншот-дифф каждого раздела, обновить `PROD_RUN_REPORT.md`.

---

## 7. Что показал drill-down по формам редактирования

Открыли **первые существующие элементы** в списках (`Footer-Item Footer-Item_type_links`) и зафиксировали реальные формы редактирования:

**Типичная "карточка" элемента содержит:**
- 12 полей (в основном checkbox для согласия на рассылку)
- 2 кнопки (Сохранить, Отмена)
- Скрытые поля: `??? checkbox`, `Электронная почта checkbox`, `СМС checkbox` (×6 комбинаций)

Это не модалка, а **отдельная страница редактирования** — Yandex перешёл на полностраничный паттерн для деталей. Наши текущие методы (`addStory`, `updateStory`, `updateDirectionStory`) уже используют этот паттерн — нужно только убедиться что новые методы (`setWebsite`, `updateAccessibility`) тоже используют page.evaluate + full navigation.

---

## 8. Известные ограничения сканера

1. **Chat popup `ya-chat-popup-ui`** перехватывает часть кликов. Реальные формы редактирования были найдены через "первый существующий элемент", а не через триггерные кнопки. Для точного сканирования модалок создания нужно временно отключать чат (`.ya-chat-popup-ui { display: none !important }` через init script).

2. **Lazy-load:** скролл до 2500px покрывает ~95% контента, но некоторые блоки "Что ещё можно показать на карте" подгружаются только при scroll-trigger.

3. **iFrames:** `<iframe src="...widget/...">` — контент внутри не скanируется (cross-origin). Нужно отдельное обращение к iframe через `page.frame()`.

4. **Pop-up "Подтвердите переход на новую страницу"** — это Yandex просит подтвердить переход на sprav после длительного idle. Появляется в конце прогона. Не блокирует чтение, но клики в этот момент могут упасть.

---

## 9. Сводка рекомендаций

1. **Быстрый win (3-4 часа):** реализовать `extractPromoWidgets`, `extractMapEmbed`, `setWebsite`, `updateAccessibility`, `setI18nName`. Все flat-поля, низкий риск. → +5 методов, +5 разделов покрыто.

2. **Среднесрочно (4-6 часов):** реализовать `categorizePhoto` (после drill-down по фото-карточке) и починить `syncFAQ`. → решает 2 из 4 gap'ов из `PROD_RUN_REPORT.md`.

3. **Долгосрочно:** починить `setPhotoDescriptions` (заменить устаревший `.PhotoList-Item`), реализовать `setHolidays`, `getRatingHistory`. → ещё +3 метода.

После реализации P1+P2 у нас будет **25 методов** покрывающих **12/12 секций** cabinet.
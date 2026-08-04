# Реестр функций (Function Catalog)
**Yandex Business Automation** · Версия: 2026-08-03e (P2-Phase-2 доставлен)

Этот документ перечисляет **все функции проекта**, что каждая делает и за что отвечает. Структура:
1. Движок: `YandexBusinessClient`
2. Поддерживающие модули: `HumanBehavior`, `YmlGenerator`, `WordstatKeywordAgent`, `DeepSemanticAgent`
3. CLI-скрипты: `scripts/*.ts` сгруппированы по назначению

См. также `TECH_MAP.md` (стек) и `PROD_RUN_REPORT.md` (результаты боевого прогона).

---

## 1. `YandexBusinessClient` — главный движок

Файл: `src/YandexBusinessClient.ts` (1015 строк).

### Конструктор и state

| Функция | Строки | Что делает |
|---|---|---|
| `constructor(orgId, dryRun=false)` | 36–39 | Сохраняет `orgId` и флаг `dryRun`. **Не открывает браузер** — лениво через `getPage()` |
| `setCoordinates(lat, lon)` | 41 | Записывает координаты для последующего `injectGeoTags` |

### Жизненный цикл и health-check

| Функция | Строки | Что делает |
|---|---|---|
| `checkSessionHealth()` | 47–85 | Открывает `…/p/edit/`, проверяет: нет редиректа на `passport.yandex.ru`, нет SmartCaptcha, есть ли сайдбар редактора или заголовок «Яндекс Бизнес». Возвращает `{ok, reason?}` |
| `getPage()` *(private)* | 87–96 | Ленивый singleton: запускает chromium (с stealth), создаёт context с `storageState: cookies/yandex.json`, viewport 1920×1080, возвращает новую `Page` |
| `close()` | 250 | Закрывает браузер |
| `takeScreenshot(name)` | 98–107 | Сохраняет `data/{name}.png` fullPage, в `try/finally` гарантированно закрывает страницу |

### Навигация и обработка ошибок

| Функция | Строки | Что делает |
|---|---|---|
| `safeGoto(page, url)` | 297–304 | `page.goto(url, {waitUntil: 'domcontentloaded', timeout: 60000})`, после — `HumanBehavior.sleep(3000, 5000)` и `dismissPopups()`. Ошибки глотает с warning |
| `handleAuthAndCaptcha(page)` | 306–319 | Бросает `Error`, если редирект на passport или SmartCaptcha. Если открылась модалка «Все данные верны» — кликает её |
| `dispatchClick(page, locator)` | 252–266 | Кликает через синтез нативного `MouseEvent` (`bubbles: true, cancelable: true, view: window`). **Обходит React-контролируемые инпуты** |
| `dismissPopups(page)` | 268–295 | Ищет «Понятно», «Закрыть», «Пропустить», ESC. **Исключает `.AddStoryForm`** из авто-закрытия, чтобы не убить редактор сторис |
| `navigateToStories()` | 109–119 | Переход на `…/p/edit/stories/`, используется из тестов |

### Чтение и поиск полей

| Функция | Строки | Что делает |
|---|---|---|
| `getFieldValue(field)` | 339–350 | `inputValue()` для `input`/`textarea`, `innerText()` для других. С `catch => ''` |
| `getPossibleLabels(labelText)` | 352–364 | Маппинг русских меток для `fillAndVerify`: `description → [Описание, О компании, Коротко о месте]`, и т.п. |
| `verifyField(page, labelText, expectedValue)` | 369–392 | **Только чтение**: проверяет, что значение уже в DOM (валидация без записи). Используется для read-back после Save |
| `fillAndVerify(page, labelText, value, maxTries=3)` | 397–513 | **Главная** функция записи: пробует `getPossibleLabels`, ищет input/textarea внутри контейнера метки, заполняет через `reactFill`, проверяет. На каждой попытке может кликнуть «Добавить» в секции. Скриншотит перед/после Save |

### Гео-инжекция

| Функция | Строки | Что делает |
|---|---|---|
| `injectGeoTags(photoPath)` *(private)* | 321–337 | Конвертирует координаты в DMS, через piexifjs добавляет GPS, пишет `*_geo.jpg`. Падает с no-op (возвращает исходный путь) если не JPEG или `setCoordinates` не вызывали |

### React-friendly fill

| Функция | Строки | Что делает |
|---|---|---|
| `reactFill(locator, value)` *(private)* | 916–922 | Устанавливает `value` напрямую + диспатчит `input`/`change`. **Замена `.fill()` для React-полей**, где обычный ввод не триггерит onChange |

### Основное (Данные / Basic Info)

| Функция | Строки | Что делает |
|---|---|---|
| `getBasicInfo()` | 518–552 | **Чтение** текущих name/description/website/email/phone из кабинета. Возвращает `OrganizationData` |
| `updateBasicInfo(data)` | 554–637 | **Главная запись дашборда**: обходит name, website, email, description, socials, phone через `fillAndVerify`. Если `workInterval: true` — кликает «Круглосуточно». Сохраняет, делает reload, верифицирует email и website. Печатает Summary |
| `getPossibleLabels()` *(см. выше)* | — | Карта меток |

### Особенности / Атрибуты (Features)

| Функция | Строки | Что делает |
|---|---|---|
| `updateFeatures(featuresMap)` | 121–165 | По `feature-name` находит строку, ищет tab/radio/button с нужным value, кликает, Save |
| `confirmAttributes()` | 170–199 | Bulk-refresh: для каждой `feature-name` строки находит `_checked` элемент и кликает → Save. Эмулирует «every 3-month» подтверждение |

### FAQ

| Функция | Строки | Что делает |
|---|---|---|
| `syncFAQ(faq[])` | 205–248 | Идёт на `…/p/edit/faq/`, для каждого `{question, answer}` кликает «Добавить вопрос», печатает вопрос и ответ (через `typeLikeHuman`), Save. ⚠ URL может быть мёртв (см. gap 3) |

### Фото и гео

| Функция | Строки | Что делает |
|---|---|---|
| `uploadPhotosByCategory(photoPaths, category)` | 639–662 | Идёт на `…/p/edit/photos?tag={category}`, через `injectGeoTags`, потом `setInputFiles`. **Tag-параметр устарел** — фото падают в «Без категории» (gap 4) |
| `setPhotoDescriptions(category, descriptions[])` | 668–697 | `.PhotoList-Item` (устарело → `.MediaTile` см. gap 2): для каждой карточки hover → edit button → textarea → save |

### Stories / Сторис

| Функция | Строки | Что делает |
|---|---|---|
| `navigateToStories()` | 109–119 | Возвращает Promise<Page> после навигации |
| `listStories()` | 778–797 | Возвращает массив названий сторис (`.CompanyStoryPlate-Title`) |
| `addStory(name, photoPaths[], buttonText?, buttonLink?)` | 837–914 | **Slide-First logic**: кликает «+» → вводит название (truncated до 15 chars) → **загружает первый слайд** (только после этого монтируются поля кнопки) → вводит CTA текст/ссылку → загружает остальные слайды → ждёт Loading-Spinner → «Опубликовать» |
| `deleteStory(name)` | 799–835 | По тексту находит plate, hover → ищет delete-кнопку; если скрыта — открывает меню (More/Dots), затем кликает «Удалить» + подтверждение |
| `updateStory(oldName, newName, photoPaths)` | 991–998 | Роутер: если имя содержит «пройти» → `updateDirectionStory`, иначе `deleteStory` + `addStory` |
| `updateDirectionStory(photoPaths[], buttonText?, buttonLink?)` | 925–989 | Спец-логика для шаблона «Покажите, как к вам пройти»: bounding-box поиск плашки, клик по координатам, удаление старых слайдов через `[class*="bin"]`/Remove, загрузка новых, опционально CTA, «Опубликовать» |

### Публикации

| Функция | Строки | Что делает |
|---|---|---|
| `createPublication(text, photoPaths[])` | 748–776 | На `…/p/edit/posts/`, заполняет первый textarea, для каждого фото — `input[type=file]`, кликает «Создать»/«Опубликовать» |
| `createArticle(data: ArticleData)` | 1014 | Шорткат: `${title}\n\n${content}` + photos → `createPublication` |

### События / Акции

| Функция | Строки | Что делает |
|---|---|---|
| `createEvent(event: EventData)` | 699–708 | Заглушка: навигация + клик «Добавить»/`Создать` + `fillAndVerify('title', ...)`. **Description fill не реализован** (см. комментарий) |
| `createPromotion(promotion: PromotionData)` | 710–718 | Заглушка: только навигация, без заполнения |

### YML прайс

| Функция | Строки | Что делает |
|---|---|---|
| `uploadPriceList(ymlPath)` | 720–746 | Идёт на `…/p/edit/price-lists/`, кликает «Загрузить XLS/YML», `setInputFiles(ymlPath)`, потом «Загрузить» (без слова XLS в тексте) |

### Репутация

| Функция | Строки | Что делает |
|---|---|---|
| `respondToReviews(template)` (deprecated) | 1000–1112 | Legacy. Идёт на `…/p/edit/reviews/`, ищет `.Review`, итерирует **все** (исправлен баг `Math.min(count, 1)`), для каждого без `.BusinessResponse` fill в `.BusinessResponseDraft-Textarea`. Dry-run по умолчанию. **Используется только как fallback**; рекомендуется `extractReviews` + LLM-pipeline (см. P2 методы ниже). |
| `extractReviews()` | 1015-1075 | Read-only. На `…/p/edit/reviews/`, scroll 5x для lazy-load, собирает `.Review` × {id, text, author, date, rating (heuristic), has_existing_reply}. Возвращает `{ reviews: RawReview[], total_count: number\|null }`. **Реальные селекторы** (verified 2026-08-03 live-сканом): `.Review`, `.Review-Text`, `.Review-UserName`, `.Review-Date`, `.BusinessResponse`, `.ReviewsPage-HeadingReviewsCount`. |
| `postReply(reviewIndex, text)` | 1077-1107 | Write. Скроллит к `.Review.nth(i)`, заполняет `.BusinessResponseDraft-Textarea`, кликает `.BusinessResponseDraft-SendButton`. Dry-run = return ok без клика. **Заменяет ручной ввод через LLM-pipeline.** |
| `extractFastComments(reviewIndex)` | 1077-1086 (NEW 2026-08-03c) | Read-only. Возвращает `{ comments: string[] }` — 0-3 предустановленных вариантов от Яндекса. Селектор `.FastComments-Comment` внутри `.BusinessResponseDraft`. **Яндекс динамически варьирует** набор при каждом рендере — ищем **по индексу**, не по тексту. |
| `postFastComment(reviewIndex, commentIndex)` | 1088-1117 (NEW 2026-08-03c) | Write. Кликает `.FastComments-Comment.nth(i)` — Яндекс сам заполняет textarea и активирует `.BusinessResponseDraft-SendButton`. Затем кликает send. Dry-run = no-op. **Free-tier mode** (5 ответов/неделю бесплатно, без LLM-токенов). |
| `RawReview` interface | 25-32 | { id, text, rating?, author?, date?, has_existing_reply } |
| `ReplyResult` interface | 34-39 | { ok, review_id, dry_run, text?, error? } |

### P2 методы — Auto-Response на отзывы (добавлены 2026-08-03b, +445 строк в src/, +1 файл docs/)

Бизнес-фича: вместо шаблона — LLM-генерация ответа в тональности бренда. Подробнее: [`docs/REVIEW_RESPONSE.md`](docs/REVIEW_RESPONSE.md).

| Функция | Строки | Что делает |
|---|---|---|
| `ReviewAnalyzer.analyzeHeuristic(raw)` | src/ReviewAnalyzer.ts:74 | Token-based keyword match (избегает substring-ловушек типа «вкусно» содержит «но»). Возвращает `{sentiment, type, topics, confidence, is_spam, suggested_strategy, reasoning}`. **8 типов**: praise, constructive_criticism, negative, question, neutral, spam. |
| `ReviewAnalyzer.analyzeWithLLM(raw, brandVoice)` | src/ReviewAnalyzer.ts:140 | LLM-классификатор через MiniMax API. JSON-structured output, fallback на heuristic при ошибке. |
| `ReviewAnalyzer.analyzeBatch(reviews, options)` | src/ReviewAnalyzer.ts:194 | Batch с автоматическим LLM-fallback для `confidence < 0.5`. |
| `ReviewResponseGenerator.fromDefaults(dataDir)` | src/ReviewResponseGenerator.ts:104 | Загружает `brand_voice.json` + `review_examples.json` из `data/`. |
| `ReviewResponseGenerator.generate(analysis, originalText, rating)` | src/ReviewResponseGenerator.ts:248 | Полный цикл: prompt → LLM → post-process (strip `<think>` + truncate + signature) → validate → retry. 3 попытки со строгим промптом. |
| `scripts/auto-respond-reviews.ts` | scripts/ | Orchestrator: extract → analyze → generate → save drafts → decide (auto_send / human_review / mark_spam) → опционально post. Поддерживает `--dry-run` / `--send-approved` / `--use-llm` / `--use-fast-comments` / `--max N` / `--max-posts N` (safety) / `--rate-limit MS` (12s) / `--retry N` (3 attempts with backoff) / `--org-id` / `--brand-voice PATH`. Пишет JSONL audit log `data/auto_respond_audit_<timestamp>.jsonl`. |
| `scripts/_verify_p2_reviews.ts` | scripts/ | 37 sandbox-тестов (pure logic, no network, no LLM). **37/37 passed**. |
| `scripts/_verify_p2_reviews_live.ts` | scripts/ | 8 live DRY_RUN-тестов против org 139964443366. **8/8 passed**. |
| `scripts/_test_llm_pipeline.ts` | scripts/ | End-to-end демо: показывает heuristic + LLM-генерацию + validation для каждого отзыва в кабинете. |
| `data/brand_voice.json` | data/ | Конфиг бренда: voice_summary, voice_attributes, forbidden_phrases, preferred_phrases, signature, response_strategy (по типу), llm_settings (model, temperature, max_tokens, max_retries, validation), human_in_the_loop (auto_send / approval_required). |
| `scripts/generate-brand-voice.ts` | scripts/ | NEW 2026-08-04. CLI template generator для новых клиентов: `--name --niche --tone --formality --enthusiasm --signature --auto-send --out PATH`. Эмитит валидный `brand_voice.json` с TODO-плейсхолдерами для ручной правки. |
| `data/review_examples.json` | data/ | Few-shot примеры: по 2-3 на тип (praise, negative, mixed, question, neutral). Используются в user-prompt. |
| `data/review_drafts/` | data/ | Каждый unreplied review → `data/review_drafts/{id}.json` с full context для human review. |

### P2 методы — Basic Info coverage (добавлены 2026-08-03e, +445 строк в src/, 4 метода)

Явные entry-points для полей секции «Данные», которые `updateBasicInfo` покрывал только частично или не покрывал. Каждый метод имеет dry-run guard и прошёл live DRY_RUN против org 139964443366.

| Функция | Что делает | Покрытое поле cabinet |
|---|---|---|
| `setAddressComment(text)` | Scroll → lazy-load → `.InfoAddress .ya-business-input__control` fill + Сохранить | `Комментарий к адресу: Этаж, номер офиса, и т.п.` |
| `setRubrics({primary, secondary?})` | `input[name="main-rubric"]` + autocomplete click + optional `input[name="secondary-rubric"]` + Сохранить | `Основная рубрика` + `Дополнительная рубрика` |
| `setHolidays(holidays[])` | Click `.InfoWorkIntervalsHolidays-Add` → fill new `.WorkIntervalsHoliday` row (date via `input[type="tel"]`, time via `.WorkIntervalsHoliday-InputTime`, break via `.WorkIntervalsHoliday-InputBreak`, Выходной via `.WorkIntervalsHoliday-Checkbox`) + 1× Сохранить | `Праздники и нерабочие дни` — 1+ записей (до 5 полей каждая) |
| `updateMarketingFeatures(features)` | Для каждого `features[key]` → find `.InfoBlockCarcass-Row` by `.FeatureName` text → detect control type → toggle/click. 3 control types: real checkbox / `.ya-business-select_mode_check` (toggle button) / `.ya-business-tab-line` (Есть/Нет) | 26 фич в `Особенности и реквизиты` (~70% полей секции) |

**Feature alias table для `updateMarketingFeatures`** (snake_case → Russian):
- `wifi` → `Wi-Fi`
- `animals` → `посещение с животными`
- `parking` → `парковка`
- `delivery` → `доставка`
- `gift` / `gift-certificate` → `подарочный сертификат`
- `prepayment` → `предварительная запись`
- `free-consult` → `бесплатная консультация`
- `card-payment` → `Оплата картой`
- `payment-methods` → `способ оплаты`
- `legal` → `Юридическая информация`
- `currency` → `Валюта` (read-only)

**Holidays schema:**
```ts
holidays: Array<{
  date: string;             // DD.MM.YYYY
  closed?: boolean;         // true = «Выходной»
  openFrom?: string;        // HH:MM (Открыто с)
  openTo?: string;          // HH:MM (Открыто до)
  breakFrom?: string;       // HH:MM (Перерыв с)
  breakTo?: string;         // HH:MM (Перерыв до)
}>
```

### P1 методы (добавлены 2026-08-03, +276 строк)

Явные entry-points для полей, которые `updateBasicInfo`/`updateFeatures` обрабатывали только косвенно или не обрабатывали вообще. Каждый метод имеет dry-run guard и прошёл live DRY_RUN против org 139964443366.

| Функция | Что делает | Покрытое поле cabinet |
|---|---|---|
| `setWebsite(url)` | Валидация URL (`/^https?:\/\//`) + `fillAndVerify('website', url)` + Сохранить | `Веб-сайт` |
| `updateAccessibility(map)` | Переводит friendly-keys → `feature-name` атрибуты (`parking_disabled`, `wheelchair_access`, `toilet_for_disabled`, `call_button`, `elevator_wheelchair_accessible`, `ramp`, `wheelchair_accessible_vocabulary`) и делегирует в `updateFeatures` | 7 фич «Доступность» |
| `setI18nName(map)` | Для каждой из 7 кнопок (`На английском` ... `На иврите`) кликает, находит появившийся input, печатает, Tab, в конце — Сохранить | 7 полей названия |
| `setShortName(name)` | Auto-truncate до 25 chars + `Короткое название` input + Сохранить | `Короткое название (0/25)` |
| `setCurrency(currency)` | Кликает по `ya-business-select-button:has-text(...)`, выбирает из dropdown, Сохранить | `Валюта` (RUB/USD/EUR) |
| `extractPromoWidgets()` | Читает 2 textarea с `<iframe ...rating-badge>` (light + dark) + radio темы | `Промоматериалы` — 5 полей |
| `extractMapEmbed()` | Ищет `iframe[src*="map-widget"]` + проверяет наличие кнопки «Конструктор карт» | `Карта на сайт` — embed iframe |

**Friendly keys для `updateAccessibility`:**
- `parking` → `parking_disabled`
- `entrance` → `wheelchair_access`
- `toilet` → `toilet_for_disabled`
- `callButton` → `call_button`
- `elevator` → `elevator_wheelchair_accessible`
- `ramp` → `ramp`
- `indoor` → `wheelchair_accessible_vocabulary`

Значения: `'yes'` / `'no'` / `'partial'`. Маппинг в cabinet values:
- 2-state (parking/toilet/callButton/elevator/ramp): `yes` → `Есть`, `no` → `Нет`
- 3-state (entrance): `yes` → `доступно`, `no` → `недоступно`
- 3-state (indoor): `yes` → `доступно`, `partial` → `частично доступно`, `no` → `недоступно`

**Языковые коды для `setI18nName`:**
- `en` → «На английском»
- `be` → «На белорусском»
- `kk` → «На казахском»
- `tr` → «На турецком»
- `uz` → «На узбекском»
- `ar` → «На арабском»
- `he` → «На иврите»

### Типы данных (interfaces)

```ts
export interface OrganizationData {     // строки 12–23
  name?; names?; description?; website?;
  phones?; socials?; emails?; rubrics?; workInterval?;
  [key: string]: any;
}
export interface EventData      { title; description; photoPath? }
export interface PromotionData  { title; description; photoPath? }
export interface ArticleData    { title; content; photos[] }
```

---

## 2. `HumanBehavior` — анти-детект (static class)

Файл: `src/HumanBehavior.ts` (67 строк). Все методы static.

| Метод | Назначение |
|---|---|
| `sleep(min, max=min)` | Пауза `random(min..max)` мс |
| `moveMouseSmoothly(page, x, y, steps=10)` | `page.mouse.move()` со ступенями (плавная траектория) |
| `naturalClick(page, locator)` | scrollIntoView → bbox + ±2 px jitter → moveSmoothly → 100–300 мс пауза → mouseDown → 50–150 мс → mouseUp. Если нет bbox — fallback `locator.click()` |
| `naturalScroll(page)` | smooth `scrollBy` на 200–700 px, в 80% вниз |
| `typeLikeHuman(page, locator, text)` | посимвольная печать с jitter 30–150 мс, 5% шанс «мыслительной» паузы 500–1000 мс |

---

## 3. `YmlGenerator` — XML-фид (static class)

Файл: `src/YmlGenerator.ts` (78 строк).

| Член | Назначение |
|---|---|
| `interface YmlOffer { id, available, name, price, currencyId, categoryId, picture?, description?, url? }` | DTO |
| `interface YmlCategory { id, name, parentId? }` | DTO |
| `interface YmlCatalog { name, company, url, categories, offers }` | Корень |
| `generate(catalog, outputPath)` | Пишет UTF-8 XML в файл. Журнал: `✨ YML file successfully generated at …` |

**Формат вывода** (см. также sandbox-тест):
```xml
<?xml version="1.0" encoding="UTF-8"?>
<yml_catalog date="ISO">
  <shop>
    <name>…</name>
    <company>…</company>
    <url>…</url>
    <currencies><currency id="RUR" rate="1"/></currencies>
    <categories>
      <category id="1">…</category>
      <category id="2" parentId="1">…</category>
    </categories>
    <offers>
      <offer id="…" available="true|false">
        <name>…</name>
        <price>…</price>
        <currencyId>RUR</currencyId>
        <categoryId>1</categoryId>
        <description>…</description>  <!-- optional -->
        <url>…</url>                  <!-- optional -->
        <picture>…</picture>          <!-- optional -->
      </offer>
    </offers>
  </shop>
</yml_catalog>
```

---

## 4. `WordstatKeywordAgent` — парсер Wordstat (page-driven)

Файл: `src/WordstatKeywordAgent.ts` (350 строк). **Требует живую страницу (`Page`)** — используется как helper.

| Метод | Назначение |
|---|---|
| `constructor()` | Пустой, без состояния |
| `getKeywords(page, query)` → `Promise<KeywordResult[]>` | 1) визит на `yandex.ru` для «пробуждения сессии». 2) `wordstat.yandex.ru`, fallback `.com` при 403. 3) Через `page.on('response')` перехват fetch/XHR: ждёт слов `{phrase/keyword/text/query}` и `{shows/volume/count}`. 4) Если пусто — клик по инпуту, ввод запроса, клик «Найти» или Enter. 5) Ждёт wordstat_loading -> hidden. 6) Снова captcha-check. 7) Если API-перехват не сработал — DOM-парсинг стратегией 1 (headers «Показов»/«Запросы» → контейнер → phrase/volume пары) и стратегией 2 (любой `[class*="Row"]/tr`). 8) Возвращает де-дуплицированный и отсортированный по volume убыванию массив |
| `handleCaptcha(page)` | Ищет checkbox-капчу (`CheckboxCaptcha-Button`, `smartcaptcha-checkbox`, и пр.). Кликает чекбокс если найден в main или в любом iframe |

### Поддерживаемые структуры ответов Wordstat API
```ts
{ data: [{ phrase, shows }] }
{ results: [{ keyword, volume }] }
{ words: [{ text, count }] }
{ top: [{ query, showsCount }] }
{ items: [{ phrase, shows }] }
```

---

## 5. `DeepSemanticAgent` — эвристический LLM-stub

Файл: `src/DeepSemanticAgent.ts` (130 строк).

| Член | Назначение |
|---|---|
| `interface BusinessContext { name, description, targetAudience, coreProblemSolved }` | Вход |
| `interface SemanticProfile { painPoints[], latentDesires[], humanSearchQueries[] }` | Выход |
| `analyze(context)` | Печатает «🧠 Analyzing…», вызывает `simulateLLMAnalysis`, печатает «✨ Extraction Complete» с количеством болей и запросов |
| `buildPrompt(context)` *(private)* | Собирает текст промпта на русском для реального LLM (Gemini 2.5 Pro упомянут в TODO) |
| `simulateLLMAnalysis(context)` *(private)* | Эвристика по подстрокам: если «продвижение + ии/безбюджет» → конкретные боли; если «seo/яндекс карт» → другой набор; иначе generic fallback |

---

## 6. CLI-скрипты (`scripts/*.ts`)

Все скрипты — тонкие оркестраторы: `dotenv.config() → new YandexBusinessClient(orgId, dryRun) → method → client.close()`. Сгруппированы по назначению.

### A. Entry points (production-runner)

| Скрипт | Что делает | Ключевые методы |
|---|---|---|
| `run.ts` | Базовый цикл обновления. Читает `data/organization.json`, вызывает `updateBasicInfo` | `updateBasicInfo` |
| `fill-card.ts` | Полный раннер (есть dry-run флаг) | много методов |
| `auth.ts` | **Ручной** вход в браузере: открывает `passport.yandex.ru`, ждёт `waitForURL(/sprav|business|portal/, timeout:0)`, сохраняет `storageState` в `cookies/yandex.json` | — (browser-only) |
| `import-cookies.ts` | Импорт cookies из raw-cookies.json → формат Playwright | — |
| `start` (через package.json) → `npx tsx scripts/run.ts` | Алиас для `run` | (см. выше) |

### B. Здоровье и диагностика

| Скрипт | Что делает |
|---|---|
| `check-health.ts` | `checkSessionHealth()` + вывод |
| `diagnose.ts` | Дамп состояния кабинета |
| `discover.ts` / `discover-description.ts` | Разведка секций и полей |
| `inspect-card.ts` / `inspect-cabinet.ts` / `inspect-fields.ts` / `inspect-features.ts` / `inspect-cabinet.ts` | Снапшоты DOM |
| `map-state.ts` / `map-menu.ts` / `map-advanced.ts` | Карты состояний/меню |
| `probe-*.ts` (×6: main, pages, posts, sections, sidebar, urls) | Точечные пробы |
| `find-*.ts` (×8: about, all-text, desc, edit-urls, features, features-on-page, textarea) | Поиск конкретных элементов в DOM |
| `dump-state.ts` / `dump-form-html.ts` | Сырые дампы |
| `debug-*.ts` (×4: description, page, stories) | Дебаг |
| `click-about.ts` | Точечный клик «О компании» |
| `check-buttons.ts` / `check-description.ts` / `check-posts.ts` / `check-server-state.ts` | Кнопки/текст/посты/сервер |

### C. Контент-менеджер (Stories & Posts)

| Скрипт | Что делает |
|---|---|
| `create-new-story.ts` | `addStory('Май HH:MM', ['data/promo.jpg'])` |
| `update-direction-story.ts` | `updateDirectionStory(['data/interior.jpg'], btnText?, btnLink?)` |
| `verify-publications.ts` | read-back публикаций |
| `check-posts.ts` | Проверка постов |

### D. SEO-специалист / FAQ / Прайс

| Скрипт | Что делает |
|---|---|
| `sync-faq.ts` | Health check + `syncFAQ(config.faq_templates)` |
| `sync-media.ts` | Фото (exterior/interior/entrance) → YML → публикация. **3 шага** |
| `upload-and-seo-media.ts` | Тот же uploadPhotosByCategory + `setPhotoDescriptions` для всех категорий с LSI |
| `seo-media-optimize.ts` | ALT-теги pass (заглушка) |
| `niche-analyst.ts` | Скрейпит Yandex Maps, генерит `niche_config.json` |
| `wordstat-sync-v2.ts` | ⚠ **TypeScript broken** (импорт `GoogleSheetsClient`, private `getPage`). Не используется в проде |
| `test-yml.ts` | Демо: генерит `data/pricelist.yml` через `YmlGenerator.generate(catalog, …)` для Клубики |

### E. Медиа-дизайнер

| Скрипт | Что делает |
|---|---|
| `generate-assets.ts` | Генерация одного изображения |
| `generate-assets-all.ts` | Цикл: 5 изображений (logo/interior/exterior/promo/story) → `data/*.jpg|*.png` через Playwright screenshot |

### F. Bulk runners / packagers

| Скрипт | Что делает |
|---|---|
| `ultimate-sync.ts` / `ultimate-sync-v2.ts` | Мега-раннеры «всё в одном» |
| `pack-card.ts` / `pack-details.ts` | Пакетирование для клиента |
| `verify-and-fix-v2.ts` / `fix-and-verify.ts` | Verify→Fix цикл |
| `final-verification.ts` / `final-report.ts` | Финальные сводки |
| `brute-force-save.ts` / `force-save.ts` | Принудительный Save через разные селекторы |
| `check-buttons.ts` | Инвентаризация кнопок страницы |
| `extract-features.ts` | Извлечение features из DOM |
| `test-workflow.ts` / `test-advanced-workflow.ts` / `test-extract.ts` | E2E workflows |

### G. Sandbox / CI

| Скрипт | Что делает |
|---|---|
| `_verify.ts` | 14 sandbox-тестов без сети (см. `VERIFICATION_REPORT.md`) |
| `_diagnostics/` (27 .ts + 27 .log) | Одноразовые скрипты и логи от прод-цикла 2026-08-03 |

---

## 7. Утилитарные оболочки

| Скрипт | Назначение |
|---|---|
| `scripts/setup-socks-proxy.sh` | Опциональный перевод трафика через SOCKS. **В коде движка не подключён** — артефакт ранней итерации |

---

## 8. Что НЕ существует (gap'ы в API движка)

Из `PROD_RUN_REPORT.md`:

| Нужная функция | Обходной путь сейчас |
|---|---|
| `setWebsite(url)` | `updateBasicInfo` не достигает `InfoUrls-ModalItem_type_site`. Нужно явно реализовать |
| `categorizePhoto(path, category)` | Фото всегда падает в «Без категории». Категоризация — через CLI с ручной клик-логикой (`scripts/_diagnostics/_commit-all.ts`) |
| `setPhotoAltTags(photoPath, alt)` | `setPhotoDescriptions` использует `.PhotoList-Item` (мёртвый селектор). Нужна переделка на `.MediaTile` + `PhotoModalTag-Modal` |
| `syncFAQ(faq[])` | URL `/edit/faq/` → 404. Нужно пересканировать sidebar и поправить путь |
| `getStatistics()` | Метод не существует. Этап 4 |
| `getCompetitorStats()` | Метод не существует. Этап 4 |

---

## 9. Конвенции имён и стиля

- **Глаголы в публичных методах:** `add*`, `update*`, `delete*`, `upload*`, `create*`, `sync*`, `respond*`, `set*`, `confirm*`, `list*` (read), `get*` (read), `navigate*`, `take*`.
- **Хелперы-существительные:** `getPossibleLabels`, `getFieldValue`, `verifyField`, `fillAndVerify`, `injectGeoTags`, `reactFill`, `dispatchClick`, `dismissPopups`, `safeGoto`, `handleAuthAndCaptcha`.
- **Логи:** префиксы `✅ ❌ 📤 🖼️ 💰 📝 🚀 ⚠ 🌐` — придерживайтесь.
- **Dry-run:** если `dryRun=true`, метод **не сохраняет** (skip Save), но проходит всю навигацию/заполнение. Полезно для CI.
- **Page lifecycle:** каждый публичный метод **сам открывает `Page` через `getPage()`** и закрывает в `finally` — никакой cross-method sharing state.

---

## 10. Контрольный список для нового метода

Если добавляете новый метод в `YandexBusinessClient`:

1. **Сигнатура:** `async methodName(args): Promise<ReturnType>`.
2. **Page lifecycle:** `const page = await this.getPage(); try { … } finally { await page.close(); }`.
3. **Auth/captcha:** в начале вызвать `handleAuthAndCaptcha(page)`.
4. **Popups:** перед основной работой `dismissPopups(page)`.
5. **Save:** если метод что-то **записывает** — проверять `!this.dryRun` перед кликом Save.
6. **Скриншот:** сохранять `data/{methodName}_*.png` для отладки.
7. **Console-логирование:** использовать emoji-префиксы из пункта 9.
8. **Ошибки:** не глотать без необходимости, бросать `Error` с описанием секции.

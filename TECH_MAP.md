# Технологическая карта проекта (Technology Map)
**Yandex Business Automation 2026** · Версия документа: 2026-08-03

Этот документ описывает каждый слой стека, его назначение, версии и границы применимости. После него — `FUNCTION_CATALOG.md` с реестром функций.

---

## 0. Архитектура на одном экране

```
                ┌─────────────────────────────────────────────┐
                │            Скрипт-оркестратор               │
                │     (scripts/*.ts — тонкий CLI-вход)        │
                └────────────────────┬────────────────────────┘
                                     │  new YandexBusinessClient(orgId)
                                     ▼
┌──────────────────────────────────────────────────────────────────┐
│                       YandexBusinessClient                       │
│   (src/YandexBusinessClient.ts, 1015 строк, единый driver)       │
│                                                                  │
│   ┌─────────────┐ ┌──────────────┐ ┌───────────────────┐         │
│   │ Persistence │ │ Anti-Detect  │ │  DOM-автоматизация │         │
│   │ cookies/    │ │ HumanBehavior│ │  Playwright API    │         │
│   └──────┬──────┘ └──────┬───────┘ └─────────┬─────────┘         │
│          │               │                   │                    │
│          ▼               ▼                   ▼                    │
│   ┌─────────────────────────────────────────────────────┐        │
│   │     Playwright-extra + puppeteer-extra-stealth      │        │
│   │     chromium с stealth-плагином поверх               │        │
│   └─────────────────────────────────────────────────────┘        │
└──────────────────────────────────────────────────────────────────┘
        │                       │                       │
        ▼                       ▼                       ▼
┌──────────────┐     ┌─────────────────────┐    ┌──────────────────┐
│   piexifjs   │     │      xmlbuilder2    │    │  AI-агенты       │
│   EXIF GPS   │     │      YML-фиды       │    │  Wordstat, Deep  │
└──────────────┘     └─────────────────────┘    └──────────────────┘
        │                       │                       │
        ▼                       ▼                       ▼
   *.jpg с GPS          Каталог-фиды для         Семантический
   метаданными          Яндекс Бизнеса          разбор ниши
```

**Основной поток:**
1. `scripts/run.ts` (или другой CLI-скрипт) → создаёт `YandexBusinessClient(orgId)`.
2. Клиент поднимает Chromium через `playwright-extra` с stealth-плагином.
3. Грузит `cookies/yandex.json` (storageState) → авторизованная сессия Яндекс ID.
4. Выполняет метод (например `addStory`) — Playwright открывает страницу `yandex.ru/sprav/{orgId}/p/edit/...`, имитирует поведение человека, делает скриншот, возвращается.
5. Для фото: к каждой гео-метке применяется `injectGeoTags()` (piexifjs) до `setInputFiles`.

---

## 1. Язык и транспилятор

| Компонент | Версия | Назначение |
|---|---|---|
| **TypeScript** | `6.0.3` | Весь исходный код. ESM-only (`"module": "NodeNext"`) |
| **moduleResolution** | `NodeNext` | Импорты с `.js` расширением, как требует Node 22+ |
| **target** | `ESNext` | Современный синтаксис, native optional chaining и top-level await |
| **strict** | `true` | TS-диагностика включена в `tsc --noEmit` |
| **skipLibCheck** | `true` | Не валидирует `.d.ts` нодмодулей |
| **tsc** | `typescript@6.0.3` | Используется только через `npm run build`. Прямой запуск через `tsx` |
| **tsx** | `^4.21.0` | JIT-раннер для TypeScript. Запускает `.ts` напрямую без сборки |

**Конвенции:**
- Все импорты — `from '../src/Foo.js'` (с расширением) согласно `NodeNext`.
- `private`/`public` модификаторы обязательны, `readonly` где возможно.
- Любой новый файл в `src/` сразу попадает под `tsc --noEmit` (через `include` в `tsconfig.json`).

**Артефакты сборки:** `dist/` (в `.gitignore`). В репозитории рядом с `.ts` лежат и `.js`/`.d.ts` — это, видимо, артефакты предыдущих инкрементальных сборок, в рантайме они не используются.

---

## 2. Runtime и пакетный менеджер

| Компонент | Версия | Назначение |
|---|---|---|
| **Node.js** | `v24.16.0` | Runtime (тестируется) |
| **npm** | идёт в комплекте Node | Менеджер зависимостей |
| **package-lock.json** | есть | Зафиксирован lockfile (зависимости стабильны) |
| **.nvmrc / engines** | нет | Жёсткого пина версии нет — добавьте при желании |

---

## 3. Браузерная автоматизация

| Компонент | Версия | Роль |
|---|---|---|
| **playwright** | `^1.60.0` | Основная библиотека. Управление chromium: открыть страницу, кликнуть, заполнить, скриншот |
| **playwright-extra** | `^4.3.6` | Расширяемая обёртка над Playwright, позволяет подключать плагины (stealth) |
| **puppeteer-extra-plugin-stealth** | `^2.11.2` | Плагин маскировки автоматизации: убирает `navigator.webdriver`, подменяет WebGL/Canvas fingerprints, делает правдоподобные user-agent |

**Принцип:**
```ts
// src/YandexBusinessClient.ts (строки 1–10)
import { chromium } from 'playwright-extra';
import stealth from 'puppeteer-extra-plugin-stealth';
chromium.use(stealth());
```

Stealth применяется **глобально** — все `chromium.launch()` подхватывают его автоматически.

**Аргументы запуска (см. `getPage()` строки 87–96):**
```ts
headless: true,
args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-http2']
```
- `--no-sandbox` / `--disable-setuid-sandbox` — обязательны для запуска в Linux-контейнерах. На Windows не нужны, но не мешают.
- `--disable-http2` — обход редких багов с HTTP/2 на Yandex.

**Viewport:** `1920×1080` (хватает для десктоп-кабинета).

---

## 4. Конфигурация и persistence

| Файл | Назначение | Gitignore |
|---|---|---|
| `cookies/yandex.json` | Playwright `storageState` — массив cookies + origins. Результат ручного входа через `scripts/auth.ts` | ✅ да |
| `cookies/raw-cookies.json` | Альтернативный импорт (видимо, от cookie-export расширений). Не используется движком напрямую | ✅ да |
| `.env` | `YANDEX_ORG_ID=139964443366`. Загружается через `dotenv.config()` в каждом скрипте | ✅ да |
| `.env.example` | Шаблон с `your_org_id_here` | ❌ нет |
| `data/organization.json` | Боевые данные Клубики: `name`, `description`, `website`, `phones`, `socials` | ✅ да |
| `data/organization-template.json` | Шаблон для первой инициализации (заполни и переименуй) | ❌ нет |
| `data/niche_config.json` | Генерируется `niche-analyst.ts`: `lsi_keywords`, `faq_templates`, `competitor_hooks`, `media_standards` | ❌ нет |
| `data/*.yml` / `data/*.jpg` | Сгенерированные медиа и прайсы | ✅ для png/jpg, ❌ для yml |
| `tsconfig.json` | См. секцию 1 | ❌ нет |

**Где секреты живут:** cookies в `cookies/yandex.json` (~3-10 KB), org ID в `.env` — оба не коммитятся. Для CI замените эти файлы секретами в vault.

**Flow загрузки конфигурации в скрипте:**
```ts
import * as dotenv from 'dotenv';
dotenv.config();
const orgId = process.env.YANDEX_ORG_ID || '139964443366';
```

---

## 5. Анти-детекция (anti-fingerprinting)

Полностью инкапсулирована в `src/HumanBehavior.ts` (статический класс, 67 строк).

| Метод | Что делает |
|---|---|
| `HumanBehavior.sleep(min, max)` | Случайная пауза в диапазоне мс |
| `HumanBehavior.moveMouseSmoothly(page, x, y, steps=10)` | `page.mouse.move()` с шагами (плавная траектория) |
| `HumanBehavior.naturalClick(page, locator)` | Прокрутить в видимость → взять bbox → сместить цель на ±2 px → двигать мышь ступенчато → пауза → mouseDown/Up |
| `HumanBehavior.naturalScroll(page)` | Плавный scrollBy на 200–700 px в случайную сторону (80% вниз) |
| `HumanBehavior.typeLikeHuman(page, locator, text)` | Посимвольный ввод с jitter 30–150 мс + 5% вероятность «осмысления» 500–1000 мс |

**Дополнительный уровень:** `dispatchClick()` (строки 252–266) синтезирует нативный `MouseEvent` через `el.dispatchEvent()` — обход React-контролируемых `<input>`, где обычный `.click()` не вызывает onChange.

---

## 6. EXIF / гео-привязка

**Библиотека:** `piexifjs@1.0.6`. CommonJS-пакет, импортируется через `// @ts-ignore`.
Алгоритм (`injectGeoTags()` в `YandexBusinessClient.ts:321–337`):

1. Прочитать JPEG в бинарном виде (`fs.readFileSync → 'binary'`).
2. Проверить расширение — пропустить, если не `.jpg`/`.jpeg`.
3. Конвертировать `lat/lon` в DMS (degrees-minutes-seconds):
   ```
   56.294876 → 56° 17′ 41.55″
   43.998914 → 43° 59′ 56.09″
   ```
4. Сформировать EXIF dict `GPS` с `GPSLatitudeRef`/`GPSLongitudeRef` (N/S/E/W).
5. `piexif.dump()` → EXIF bytes.
6. `piexif.insert(exifBytes, jpeg)` → новый JPEG.
7. Сохранить рядом как `*_geo.jpg`.

**Конфигурация координат:** через `client.setCoordinates(lat, lon)`. Координаты Клубики `56.294876, 43.998914` (ул. Шорина, Нижний Новгород).

**Граница применимости:** работает только с JPEG. PNG/WebP/HEIC пройдут без изменений (для них нужен `sharp` или `exiftool`).

---

## 7. YML-генерация прайс-листа

**Библиотека:** `xmlbuilder2@4.0.3` (ESM-only, поддерживает цепочные `.ele().txt().up()`).

**Интерфейс (`src/YmlGenerator.ts`):**
- `YmlOffer`: `id`, `available`, `name`, `price`, `currencyId`, `categoryId`, опционально `picture`/`description`/`url`.
- `YmlCategory`: `id`, `name`, опционально `parentId`.
- `YmlCatalog`: корень `yml_catalog/shop/{name, company, url, currencies, categories, offers}`.
- `YmlGenerator.generate(catalog, outputPath)` — пишет файл.

**Известная хрупкость** (см. `YmlGenerator.ts:53`): после построения `<categories>` через `.ele().txt().up()` цепочку, обратный подъём делается через `root.up()`. Работает, но при добавлении новой секции **обязательно надо держать явные ссылки на узлы `shop`/`categories`/`offers`**, иначе `.up()` может указать не туда. Зафиксировано в `VERIFICATION_REPORT.md` caveat 3.

**Прецендент кода:** `scripts/test-yml.ts` для Клубики выдаёт 2 категории и 2 офера (`Продвижение в Яндекс Картах (SEO)` 15000 RUR, `Создание и оформление Сторис` 5000 RUR).

---

## 8. AI / семантические агенты

### `src/WordstatKeywordAgent.ts`

Парсит `wordstat.yandex.ru` через Playwright + network interception. Извлекает XHR/fetch JSON ответы со структурой:
```ts
{ keyword: string, volume: number }
```
Если API ответ не перехвачен — fallback на DOM-парсинг таблицы. Поддерживает `.ru`/`.com` fallback при 403 и автоматический клик по SmartCaptcha `handleCaptcha()`.

**Использование:** нигде в `scripts/` не запускается. Кандидат на `Этап 3` (LSI на отзывы) или `Этап 4` (аналитика конкурентов).

### `src/DeepSemanticAgent.ts`

Алгоритмический «LLM-эмулятор» для генерации человеческих поисковых запросов. Содержит `analyze(context: BusinessContext)` → `SemanticProfile { painPoints, latentDesires, humanSearchQueries }`.

**Хитрость:** класс написан так, словно есть приватный `buildPrompt()` для реального LLM, но `analyze()` вызывает `simulateLLMAnalysis()` — захардкоженные эвристики по ключевым словам «продвижение»/«seo»/«яндекс карт». **TODO: подключить реальный LLM** (Gemini 2.5 Pro в комментарии).

Использование: нигде в скриптах нет, но `WordstatKeywordAgent` ссылается на интерфейс `KeywordResult` — это единственная cross-file зависимость.

### `src/ReviewAnalyzer.ts` + `src/ReviewResponseGenerator.ts` (NEW 2026-08-03b)

**Бизнес-фича:** LLM-pipeline для ответов на отзывы в тональности бренда. Документация: [`docs/REVIEW_RESPONSE.md`](docs/REVIEW_RESPONSE.md).

#### ReviewAnalyzer
- **analyzeHeuristic(raw)** — token-based keyword classification (6 типов: praise, negative, mixed, question, neutral, spam). Без substring-ловушек (важно: «вкусно» содержит «но»).
- **analyzeWithLLM(raw, brandVoice)** — OpenAI-compatible API call (MiniMax), JSON-structured output, fallback на heuristic.
- **analyzeBatch(reviews, options)** — batch с авто-LLM для `confidence < 0.5`.

#### ReviewResponseGenerator
- **brand_voice.json** — конфиг: voice_summary, voice_attributes, forbidden_phrases, preferred_phrases, signature, response_strategy (по типу), llm_settings, human_in_the_loop.
- **review_examples.json** — few-shot (2-3 на тип).
- **buildSystemPrompt()** — без forbidden_phrases (LLM регургитирует); с preferred_phrases, signature, length rules, strategy.
- **buildUserPrompt()** — инжектит few-shot + review + rating.
- **generate(analysis, originalText, rating)** — цикл 0..maxRetries, каждый retry со строгим промптом.
- **postProcess(text)** — strip `<think>...</think>` (M2.7-highspeed leak), code fences, префиксы; truncate до max_length по последнему пробелу; добавить signature.
- **validate(text)** — length / no banned phrases / has signature.

#### LLM provider setup
```bash
# ~/.graphify-minimax.env (создать один раз)
unset GEMINI_API_KEY
unset ANTHROPIC_API_KEY
export OPENAI_BASE_URL="https://api.minimax.io/v1"
export OPENAI_API_KEY="sk-cp-..."
export OPENAI_MODEL="MiniMax-M3"

# Запуск:
source ~/.graphify-minimax.env
npx tsx scripts/auto-respond-reviews.ts --dry-run
```

Подробности по моделям: skill `~/.agents/skills/graphify-minimax/SKILL.md`.
- M2.7-highspeed: bulk, быстрый, без thinking-overhead
- M3: для сложных negative-отзывов (low confidence)

---

## 9. Networking и API стратегия

**Подход:** у Яндекса нет публичного API для большинства разделов кабинета (Business Cabinet использует закрытое SPA-API), поэтому весь движок идёт через **UI automation**.

**Используемые сетевые endpoints (только для просмотра):**
- `https://yandex.ru/sprav/{orgId}/p/edit/` — корень кабинета (Главная/Данные)
- `…/p/edit/photos` — фото-менеджер
- `…/p/edit/photos?tag={exterior|interior|…}` — параметр устарел, но движок его шлёт
- `…/p/edit/stories/` — сторис
- `…/p/edit/posts/` — публикации
- `…/p/edit/faq/` — **404** в текущем UI (см. gap 3)
- `…/p/edit/price-lists/` — загрузка YML
- `…/p/edit/reviews/` — отзывы (нет FAQ тут)
- `https://passport.yandex.ru/auth` — логин (см. `scripts/auth.ts`)
- `https://wordstat.yandex.ru/` — парсинг ключей

**Network interception:** в `WordstatKeywordAgent` через `page.on('response', handler)` ловятся fetch/XHR ответы от Wordstat.

---

## 10. Персонная архитектура (Persona Layer)

Архитектурно движок не разделяет персоны по классам, но проектная документация (`GEMINI.md`, `ALGORITHM.md`, `MASTER_PLAN_2026.md`, `TASK_SCHEDULE.md`) фиксирует **5 персон** и их типичные операции:

| Персона | Запуск | Скрипты | Методы движка |
|---|---|---|---|
| **SEO Specialist** | Monthly Updater | `run.ts`, `niche-analyst.ts`, `uploadPriceList` (через `sync-media.ts`) | `updateBasicInfo`, `uploadPriceList` |
| **Media Designer** | Foundation + Bi-Weekly | `generate-assets-all.ts`, `upload-and-seo-media.ts`, `_commit-all.ts` (remediation) | `uploadPhotosByCategory`, `injectGeoTags`, `setPhotoDescriptions` |
| **Content Manager** | Daily (stories), Weekly (publications) | `create-new-story.ts`, `sync-media.ts` (post-creation), `update-direction-story.ts` | `addStory`, `updateStory`, `updateDirectionStory`, `createPublication`, `createArticle` |
| **Reputation Manager** | Daily (отзывы) | `respondToReviews` (нет CI-скрипта) | `respondToReviews` |
| **Niche Analyst** | Run-once foundation | `niche-analyst.ts` | (внешний к движку — Yandex Maps scrape) |
| **Tech Director** | Setup once | `setup-socks-proxy.sh`, `import-cookies.ts` | (инфраструктура) |

---

## 11. Файловая система проекта

```
yandexmap/
├── .env                                ← YANDEX_ORG_ID (gitignored)
├── .env.example
├── .gitignore
├── package.json                       ← npm-скрипты (start/auth/fill/diagnose/discover/inspect/build)
├── package-lock.json
├── tsconfig.json
│
├── README.md                          ← общее описание
├── GEMINI.md                          ← персоны и инструкции (только для AI-агентов)
├── AGENTS.md                          ← персональные инструкции пользователя
│
├── MASTER_PLAN_2026.md                ← 4 этапа, текущий статус
├── TASK_SCHEDULE.md                   ← who/when/why (Tier 1/2)
├── ALGORITHM.md                       ← методология деконструкции ниши
├── GUIDE_2026.md                      ← чеклист органического ранжирования
├── TEST_PLAN.md                       ← gatekeepers для каждого раздела
│
├── src/                               ← движок (4 .ts + компилированные .js/.d.ts рядом)
│   ├── YandexBusinessClient.ts        ← 1015 строк, единственный driver
│   ├── HumanBehavior.ts               ← 67 строк, anti-detection
│   ├── YmlGenerator.ts                ← 78 строк, XML
│   ├── WordstatKeywordAgent.ts        ← 350 строк, LSI-парсер Wordstat
│   ├── DeepSemanticAgent.ts           ← 130 строк, эвристический LLM-stub
│   └── *.js / *.d.ts.map / *.js.map   ← артефакты предыдущих сборок
│
├── scripts/                           ← ~50 CLI-скриптов + скомпилированные .js
│   ├── run.ts                         ← entry point: name/description/vk из organization.json
│   ├── auth.ts                        ← ручной вход → cookies/yandex.json
│   ├── check-health.ts                ← session validator
│   ├── fill-card.ts / fill:dry        ← главный раннер с dry-run
│   ├── sync-media.ts                  ← фото + YML + пост одной командой
│   ├── sync-faq.ts                    ← FAQ из niche_config
│   ├── create-new-story.ts            ← новая сторис
│   ├── upload-and-seo-media.ts        ← фото + SEO ALT-теги
│   ├── update-direction-story.ts      ← перезапись шаблона «как пройти»
│   ├── generate-assets.ts / ...-all.ts ← генератор медиа через Playwright
│   ├── niche-analyst.ts               ← конкурентная разведка
│   ├── wordstat-sync-v2.ts            ← ⚠ TypeScript broken, не используется
│   ├── seo-media-optimize.ts          ← ALT-теги pass
│   ├── check-description.ts / check-posts.ts / check-server-state.ts / check-buttons.ts
│   ├── brute-force-save.ts / force-save.ts / fix-and-verify.ts
│   ├── click-about.ts / dump-state.ts / dump-form-html.ts / extract-features.ts
│   ├── discover.ts / discover-description.ts / map-state.ts / map-menu.ts / map-advanced.ts
│   ├── find-*.ts (×8) / probe-*.ts (×6) / debug-*.ts (×4) / inspect-*.ts (×3)
│   ├── verify-and-fix-v2.ts / verify-publications.ts / final-report.ts / final-verification.ts
│   ├── pack-card.ts / pack-details.ts ← packaging для клиента
│   ├── test-workflow.ts / test-yml.ts / test-extract.ts / test-advanced-workflow.ts
│   ├── ultimate-sync.ts / ultimate-sync-v2.ts ← мега-раннеры (legacy)
│   ├── _verify.ts                     ← sandbox CI (14 тестов)
│   └── _diagnostics/                  ← одноразовые скрипты + 27 логов от прод-цикла
│
├── data/
│   ├── organization.json              ← боевые данные Клубики
│   ├── organization-template.json     ← болванка
│   ├── niche_config.json              ← сгенерированный конфиг ниши
│   ├── pricelist.yml / ultimate_pricelist.yml ← YML-фид
│   ├── test_photo.jpg                 ← 207 байт stub
│   ├── exterior.jpg / interior.jpg / promo.jpg / story.jpg ← регенерируемые ассеты
│   ├── logo.png                       ← 33 KB
│   ├── *_geo.jpg                      ← инжектированные гео-версии
│   ├── debug_*.html / inspect_*.html  ← DOM-снимки
│   └── fill_*.png / discover_*.png / diag_*.png / _final_*.png  ← скриншоты
│
├── cookies/
│   ├── yandex.json                    ← storageState (23 cookies)
│   └── raw-cookies.json               ← backup
│
└── open-antigravity-patcher/          ← отдельный подпроект (не относится)
```

---

## 12. CI / Dev workflow

**Скрипты в `package.json`:**
```json
{
  "start": "npx tsx scripts/run.ts",         // базовый цикл обновления
  "auth": "npx tsx scripts/auth.ts",         // перевыпуск cookies
  "import-cookies": "npx tsx scripts/import-cookies.ts",  // импорт из raw-cookies.json
  "fill": "npx tsx scripts/fill-card.ts",   // полный раннер
  "fill:dry": "npx tsx scripts/fill-card.ts --dry-run",  // без записи
  "diagnose": "npx tsx scripts/diagnose.ts", // дамп состояния
  "discover": "npx tsx scripts/discover.ts", // разведка секций
  "inspect": "npx tsx scripts/inspect-card.ts",
  "build": "npx tsc",                       // полный tsc-build в dist/
  "test": "echo no tests && exit 1"         // ⚠ нет автотестов
}
```

**Минимальный CI-signals (можно поставить в CI без живого Yandex):**
- `npx tsc --noEmit` — статика (29 ошибок в legacy/scripts)
- `npx tsx scripts/_verify.ts` — 14 sandbox-тестов без сети
- `npx tsc --noEmit | wc -l` — счётчик ошибок как метрика здоровья

**End-to-end тесты:** отсутствуют. Замена — ручной read-back через скриншоты (см. `TEST_PLAN.md` gatekeepers).

---

## 13. Изоляция окружения и проблемные зоны

| Зона | Проблема | Решение |
|---|---|---|
| **HTTP/2** | Playwright с Yandex иногда даёт connection-reset | `--disable-http2` уже стоит ✅ |
| **Sandbox в Linux** | Chrome не стартует без `--no-sandbox` | стоит, но в Windows/CI-контейнере проверить |
| **HTTP-only сессия** | Cookies обновляются при выходе | `scripts/auth.ts` для реавторизации |
| **HTTP captcha** | Яндекс периодически показывает SmartCaptcha | `WordstatKeywordAgent.handleCaptcha()` кликает чекбокс; для остального — падение с ошибкой |
| **DOM дрейф** | Селекторы устаревают (см. `PROD_RUN_REPORT.md` gaps 1–4) | Нужен регрессионный набор скриншотов для каждого раздела |
| **`tsx` + esbuild quirk** | `__name is not defined` в `page.evaluate()` callback-ах с внутренними функциями | Использовать только анонимные `() =>` без function-declaration |

---

## 14. Известные ограничения и gap'ы

Из `VERIFICATION_REPORT.md` и `PROD_RUN_REPORT.md`:

1. **TS-ошибки в `scripts/`** — 29 штук, все в legacy/debug-скриптах. `src/` чист.
2. **Селектор фото-карточек устарел** — `.PhotoList-Item` → `.MediaTile`. ALT-теги не проставляются.
3. **FAQ URL мёртв** — `…/p/edit/faq/` → 404. Нужно пересканировать sidebar.
4. **Tag-параметр при аплоаде фото игнорируется** — все фото падают в «Без категории». Категоризация возможна только через клик по `MediaTile` + модалку `PhotoModalTag-Modal`.
5. **Поле «Сайт» (website)** живёт в `InfoUrls-ModalItem` и не достигается текущим `getPossibleLabels`/`fillAndVerify`.

Это **приоритетный бэклог** для следующей итерации.

---

## 15. Куда развивать (согласно MASTER_PLAN_2026.md)

| Этап | Что | Готовность |
|---|---|---|
| **Stage 1** Core & Anti-Detection | Cookies, Health Check, HumanBehavior | ✅ 100% |
| **Stage 2** Advanced Profile | Attributes, ALT-фото (gap!), YML, Stories, FAQ (gap!), SEO About | 🟡 80% |
| **Stage 3** AI & Automation | LSI на отзывы, weekly scheduler | ⏳ 0% |
| **Stage 4** Analytics | Statistics parser, Competitor Benchmark, Local SEO Sync | ⏳ 0% |

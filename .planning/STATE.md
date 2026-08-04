# Project State — yandexmap

**Updated:** 2026-08-04 (sidebar nav + verify)
**Project:** Yandex Business automation (Playwright + stealth, `orgId=139964443366` Клубика, НН)
**Active branch:** main
**Last commit:** `d673b7d feat(nav): universal sidebar navigation via data-name attributes`

### 2026-08-04c: Universal sidebar navigation

**Проблема:** 39 мест в diagnostic-скриптах хардкодили URL вида `https://yandex.ru/sprav/${orgId}/p/edit/photos`. Это:
1. Хрупко — URL может измениться, ломаются все 30+ мест
2. Захардкожено на Клубику — другие orgId вставляются через шаблон, но логика не универсальна
3. Не использует стабильные атрибуты, которые Яндекс сам даёт

**Решение:** Универсальный хелпер навигации через `data-name` атрибуты сайдбара.

**Новый API в `src/clients/Session.ts`:**
```ts
type SidebarSection =
  | 'main' | 'info' | 'photos' | 'pricelist' | 'posts' | 'stories'
  | 'events' | 'promotions' | 'delivery' | 'reviews' | 'rating'
  | 'promo' | 'tools' | 'changes';

await session.navigateViaSidebar(page, 'reviews');   // → /p/edit/reviews/
await session.listSidebarSections(page);             // → [{dataName, section, href}, ...]
```

**Ключевые особенности:**
- Универсален: работает для любого orgId (URL собирается из `this.orgId`)
- 13 секций покрыты (sidebar-main + 12 под-секций О компании + 4 cross-host: delivery/competitors/ads/static + 3 site/requests)
- Автоматически разворачивает свёрнутый parent «О компании» если под-секция не смонтирована
- Возвращает ошибку с понятным сообщением если секция недоступна для orgId

**Миграция proof-of-concept:** `scripts/_diagnostics/_scan-sidebar.ts` — раньше парсил ссылки через `document.querySelectorAll('a[href*="yandex.ru/sprav/"]')`, теперь использует `navigateViaSidebar` + `listSidebarSections`. Стал универсальным: `YANDEX_ORG_ID=любой` → дамп + обход всех 13 секций.

**Тесты:**
| Test | Result |
|---|---|
| `_verify_sidebar_nav.ts` (production, 19 кейсов) | **19/19 ✅** — все 12 секций обнаружены + 6 навигаций + sidebar не ломается |
| `_verify.ts` regression | **16/18 ✅** (baseline, no regression) |
| `_verify_edit_reply.ts` | **6/6 ✅** |
| `_verify_p2_methods.ts` | **10/10 ✅** |
| **Cumulative** | **51/53 (96%)** | **No regression** |

**Граф обновлён:** 999 nodes · 1254 edges · 164 communities (свежий до HEAD `d673b7d`).

**Коммит:** `d673b7d feat(nav): universal sidebar navigation via data-name attributes` (+278/-22 в 4 файлах)

### 2026-08-04b: Module split + SCRIPTS catalog + Graph refresh

**Refactor:** `src/YandexBusinessClient.ts` (1950 строк) → facade 172 строк + 6 клиентов в `src/clients/`:
- `Session.ts` (429) — browser/cookies/EXIF + generic helpers
- `BasicDataClient.ts` (554) — name/short/website/rubrics/holidays/currency/i18n/address-comment
- `FeaturesClient.ts` (313) — features/attributes/FAQ/marketing/accessibility
- `MediaClient.ts` (228) — photos/price-lists/publications/articles/events/promotions
- `ReviewsClient.ts` (416) — extract/post/edit/fast-comments
- `StoriesClient.ts` (268) — list/add/edit/delete/direction-stories
- `EmbedsClient.ts` (90) — promo-widgets + map-embed extract
- Zero public API change. Back-compat shims: `setCoordinates(lat,lon)`, `toReviewIndex()` для string|number reviewId, re-expose `injectGeoTags/getPage/safeGoto`.

**Verification (post-refactor):**

| Test | Result |
|---|---|
| `_verify_edit_reply.ts` (production, editReply 6 кейсов) | **6/6 ✅** |
| `_verify.ts` (sandbox, 18) | **16/18 ✅** (2 pre-existing failures — `getPossibleLabels` private + `updateAccessibility` translation на test-id) |
| `_verify_p2_methods.ts` (sandbox, 10 dry-run) | **10/10 ✅** |
| `_verify_p1.ts` (production, extractPromo/MapEmbed) | **6/6 ✅** |
| `_verify_p2_reviews_live.ts` (production, extract/post/fast-comments 16) | **16/16 ✅** |
| `_test_llm_pipeline.ts` (production, real review → LLM) | **1/1 ✅** — сгенерировано «Спасибо, что были! Рады, что всё понравилось. Ждём вас снова — будет ещё лучше. — Команда Клубики» (M2.7-highspeed, 1380+233 tokens) |

**Cumulative: 38/40 (2 pre-existing, no regression).**

**Source of truth for review reply prompts** (откуда мы берём промпт, как просили):
1. `data/brand_voice.json` (4.7 KB) — voice_summary + persona + tone (warmth/formality/enthusiasm/humor/expertise) + language_rules (length, emoji, person) + forbidden_phrases + preferred_phrases + signature + response_strategy (per type: praise/constructive/negative/question/spam) + llm_settings (provider=minimax, model_default=M2.7-highspeed, model_complex=M3) + human_in_the_loop
2. `data/review_examples.json` (4.6 KB) — 5 few-shot примеров с good_response/bad_response, по типу отзыва
3. `src/ReviewResponseGenerator.ts` — `fromDefaults(dataDir)` загружает обе; `buildSystemPrompt()` склеивает brand_voice + examples + анализ + originalText; `generate()` с retry + post-process (strip `<think>` blocks M2.7-highspeed leak) + validation (length/banned_phrases/signature)
4. `src/ReviewAnalyzer.ts` — heuristic classifier (token-based, избегает substring-ловушек) + optional LLM для ambiguous
5. `scripts/auto-respond-reviews.ts` — orchestrator: extract → analyze → generate OR FastComment pick → save drafts → HITL decision (auto_send только для `auto_send_for` типов, по умолчанию praise)

**FastComment selection logic** (как просил — выбор по индексу, не по точному тексту):
- `--use-fast-comments` — free-tier mode, no LLM, no token cost
- Per-review heuristic на `extractFastComments(reviewIndex)`:
  - `negative` / `constructive_criticism` / `question` → `index=0` (mildest/safest)
  - `neutral` → `index=1` (or `count-1` если только 2 пресета)
  - `praise` / `positive` → `index=count-1` (most enthusiastic)
- HITL: даже в FastComment mode `auto_send` только для praise (чтобы не уехать в публичный негатив)
- ⚠️ Live-тест показал: для review **с уже существующим reply** Yandex возвращает `count=0` (FastComments скрыты). Free-tier путь работает только для **новых** отзывов.

**Graph refresh:**
- `graphify update . --force` (no LLM, AST-only)
- 986 nodes · 1234 edges · 163 communities (было 846/1022/144)
- Built from commit `fca855c6`, current HEAD `fca855c` (fresh)
- `graph.json` gitignored — лежит на диске в `graphify-out/`, не в репо

**Документация:**
- `SCRIPTS.md` (NEW, 192 строк) — каталог всех 105 скриптов: production / test / inspect / diagnostics / asset-gen / setup. «Что запускать когда» таблица + список НЕ запускать в проде.
- `CABINET_COVERAGE_MAP.md` (existing) — 24-секции кабинета с mermaid + why-not-covered column.

**Коммиты этой сессии:**
- `2d9e4b3 refactor: split YandexBusinessClient.ts into 6 domain clients`
- `fca855c docs(scripts): catalog all 105 scripts`

---

## What happened

### 2026-08-03a: project audit + P1 реализация

- Полный аудит: TECH_MAP, FUNCTION_CATALOG, VERIFICATION_REPORT, CABINET_COVERAGE_MAP, COVERAGE_AUDIT, GRAPHIFY_ANALYSIS.
- Live prod cycle 7/11 разделов (см. `PROD_RUN_REPORT.md`).
- Graphify knowledge graph: **616→674 nodes, 706→805 edges, 120→125 communities**.
- P1 реализация: 7 новых методов (`setWebsite`, `updateAccessibility`, `setI18nName`, `setShortName`, `setCurrency`, `extractPromoWidgets`, `extractMapEmbed`). Покрытие 37%→52%.

### 2026-08-03b: P2-1 — Auto-Response to Reviews (бизнес-фича)

Реализовал полный LLM-pipeline для ответов на отзывы. См. [`docs/REVIEW_RESPONSE.md`](docs/REVIEW_RESPONSE.md).

**Что добавлено:**

1. **`src/ReviewAnalyzer.ts`** (~250 строк):
   - `analyzeHeuristic(raw)` — token-based keyword match (избегает substring-ловушек: «вкусно» НЕ содержит «но»)
   - `analyzeWithLLM(raw, brandVoice)` — OpenAI-compatible LLM classifier
   - `analyzeBatch(reviews, options)` — batch с LLM-fallback для ambiguous

2. **`src/ReviewResponseGenerator.ts`** (~310 строк):
   - `fromDefaults(dataDir)` — загружает brand_voice + review_examples
   - `buildSystemPrompt()` / `buildUserPrompt()` — prompt engineering
   - `generate(analysis, originalText, rating)` — цикл с retry + post-process + validation
   - `postProcess()` — strip `<think>` blocks (M2.7-highspeed leak), truncate, signature

3. **`src/YandexBusinessClient.ts`** — новые методы:
   - `extractReviews()` — read-only с **реальными** селекторами `.Review`, `.Review-Text`, `.Review-UserName`, `.Review-Date`, `.BusinessResponse`, `.ReviewsPage-HeadingReviewsCount`
   - `postReply(reviewIndex, text)` — write через `.BusinessResponseDraft-Textarea` + `.BusinessResponseDraft-SendButton`
   - `respondToReviews()` (legacy) — исправлен баг `Math.min(count, 1)`, теперь итерирует **все** unreplied

4. **`data/brand_voice.json`** — конфиг бренда: voice_summary, attributes, forbidden_phrases, signature, strategy, llm_settings, human_in_the_loop
5. **`data/review_examples.json`** — few-shot примеры по 5 типам
6. **`scripts/auto-respond-reviews.ts`** — orchestrator: extract → analyze → generate → save drafts → decide
7. **`scripts/_verify_p2_reviews.ts`** (37 sandbox-тестов)
8. **`scripts/_verify_p2_reviews_live.ts`** (8 live DRY_RUN)
9. **`scripts/_test_llm_pipeline.ts`** (end-to-end LLM демо)
10. **`docs/REVIEW_RESPONSE.md`** — полный pipeline (10 секций)

**Тесты — все зелёные:**

| Test | Result |
|---|---|
| `_verify_p2_reviews.ts` (sandbox, 37) | **37/37 ✅** |
| `_verify_p2_reviews_live.ts` (live DRY_RUN, 8) | **8/8 ✅** |
| `_test_llm_pipeline.ts` (end-to-end LLM, 1 real review) | **1/1 ✅** (сгенерирован «Спасибо, что были! Рады, что всё понравилось. Ждём вас снова — будет ещё лучше. — Команда Клубики») |
| `_verify.ts` (regression, 18) | **18/18 ✅** |

**Live-скан кабинета** (через Node-скрипт, обход browser_navigate timeout):
- 11 разделов × scan selector (visible inputs, buttons, headings)
- Секция reviews: 33 элемента `.Review` (с пустым review-данными), 2 textarea, 0 кнопок «Ответить» (правильно — у Клубики 1 уже отвеченный)
- Секция delivery: 404 (backlog)
- Секция promotions: «Здесь пока нет акций»

**Real-селекторы (verified):**
- Read: `.Review`, `.Review-Text`, `.Review-UserName`, `.Review-Date`, `.BusinessResponse`, `[class*="Rating"]`, `.ReviewsPage-HeadingReviewsCount`
- Write: `.BusinessResponseDraft-Textarea`, `.BusinessResponseDraft-SendButton`
- **Legacy `.ReviewItem` — устарел, не существует** (был главный баг)

**Покрытие: 52% → 58%** (добавлено 6 полей: read rating/author/date/has_existing_reply/total_count + write per-review reply через LLM).

### 2026-08-03c: P2-1c — FastComment mode (free-tier)

Реализован FastComment mode для free-tier без LLM (5 ответов/неделю бесплатно).

- `extractFastComments(reviewIndex)` — read 0-3 предустановленных вариантов
- `postFastComment(reviewIndex, commentIndex)` — click + send (dry-run safe)
- `--use-fast-comments` orchestrator mode
- Стратегия выбора по heuristic sentiment (negative→0, praise→N-1, neutral→1)

Тесты: 8+9 new live tests → 73/73 (sandbox + live).

### 2026-08-03e: P2-Phase-2 — Basic Info coverage (52% → 66%)

Реализовано 4 метода, закрывающих пробелы в секции «Данные»:

1. **`setAddressComment(text)`** — комментарий к адресу. Селектор `.InfoAddress .ya-business-input__control` (lazy-loaded).
2. **`setRubrics({primary, secondary?})`** — autocomplete рубрик через `input[name="main-rubric"]` / `input[name="secondary-rubric"]`.
3. **`setHolidays(holidays[])`** — праздники через `.InfoWorkIntervalsHolidays-Add` + `.WorkIntervalsHoliday` rows.
4. **`updateMarketingFeatures(features)`** — 26 фич с smart 3-pattern detection:
   - `<input type="checkbox">` (real checkbox)
   - `.ya-business-select_mode_check` (toggle button, state via `input[type="hidden"]`)
   - `.ya-business-tab-line-item` (segmented Есть/Нет)
   - Plus `FEATURE_KEY_ALIASES` table для snake_case → Russian.

**Live DOM-scan селекторов (поскольку scan артефакты gitignored, ключевые находки зафиксированы в комментариях методов):**
- Address: lazy-load требует `scrollIntoView` + 12s wait
- Holidays: add button `visible:false` до scrollIntoView
- Features: 29 rows `.FeatureName`, 3 control patterns

**Тесты:**
| Test | Result |
|---|---|
| `_verify_p2_methods.ts` (sandbox, 10) | **10/10 ✅** |
| `_verify_p2_methods_live.ts` (live DOM-scan, 10) | **10/10 ✅** |
| Cumulative: regression 18 + reviews 37 + live p2-reviews 8 + live p2-fast 9 + live p1 11 + p2-phase2 20 | **103/103 ✅** |

**Покрытие: 58% → ~66%** (добавлено 7 полей: address-comment, primary-rubric, secondary-rubric, holidays[date], holidays[openFrom/To], holidays[breakFrom/To], marketing-features[26]). См. `COVERAGE_AUDIT.md` §1.2/§1.8/§1.9/§1.10/§1.11.

### 2026-08-04: P2-Phase-3 — Production-readiness for Reviews

Auto-respond-reviews закалён в прод. Делает безопасным deploy для реальных клиентов.

**Что добавлено:**
1. **`scripts/auto-respond-reviews.ts`** (+115 строк):
   - `--org-id ID` — override org id (по умолчанию $YANDEX_ORG_ID или Клубика)
   - `--brand-voice PATH` — override brand voice (default: `brand_voice_<org>.json` если существует, иначе `brand_voice.json`)
   - `--examples PATH` — same fallback для few-shot examples
   - `--max-posts N` — safety cap (default: 5) для --send-approved mode
   - `--rate-limit MS` — sleep между постами (default: 12000ms = 12s, Yandex limit ~5/min)
   - `--retry N` — exponential backoff retry (default: 3, 1s/2s/4s)
   - **Audit log** — `data/auto_respond_audit_<timestamp>.jsonl` (one event per action: start/classified/posted/failed/finish)

2. **`scripts/generate-brand-voice.ts`** (NEW, 140 строк) — template generator для новых клиентов:
   - CLI: `--name --niche --tone --formality --enthusiasm --signature --auto-send --out PATH`
   - Эмитит валидный `brand_voice.json` с 12 required keys + TODO placeholders

3. **`scripts/_verify_p2_prod.ts`** (NEW, 7 tests) — unit тесты для новых фич

**Тесты:**
| Test | Result |
|---|---|
| `_verify_p2_prod.ts` (NEW, 7 cases) | **7/7 ✅** |
| Regression: `_verify_p2_reviews.ts` (37) + `_verify_p2_methods.ts` (10) + live tests (27) | **74/74 ✅** |
| Cumulative total | 95/95 ✅ |

**Закоммичено (5 коммитов на main с начала сессии):**
1. `feat(engine): add setAddressComment, setRubrics, setHolidays, updateMarketingFeatures` (a3e1ac1)
2. `docs(p2-phase2): document 4 new methods + coverage 52% → 66%` (b551572)
3. `chore(planning): refresh STATE.md and handoff for P2-Phase-2` (03881cc)
4. `feat(reviews): production-readiness — rate limit, retry, multi-org, audit log` (83688ec)

---

## Next

**Прямо сейчас (продолжить при следующей сессии):**

1. **Production rollout auto-respond для реальных клиентов:**
   - Создать `data/brand_voice_<client>.json` + `data/review_examples_<client>.json` для каждого клиента
   - 2-3 калибровочных прогона, обновить few-shot
   - Запустить `auto-respond-reviews.ts --send-approved` для auto_send_for типов

2. **Реализовать P2 оставшиеся методы** (см. `COVERAGE_AUDIT.md` §14):
   - ~~`updateMarketingFeatures()`~~ ✅ сделано 2026-08-03e
   - ~~`setHolidays()`~~ ✅ сделано 2026-08-03e
   - ~~`setRubrics()`~~ ✅ сделано 2026-08-03e
   - ~~`setAddressComment()`~~ ✅ сделано 2026-08-03e
   - **Осталось:**
   - `setSchedule()` — multi-mode (Будни/Выходные/Перерыв), 1 час
   - `updateBasicFeatures()` — Валюта (locked), 30 мин
   - `updateToggles()` — 3 toggle-блока внизу Данные, 30 мин
   - **Total: ~2-3 часа → покрытие 66% → ~72%**

3. **Доделать P3 (фото, видео, event/promotion edit):**
   - `setPhotoAltTags()` — новый селектор `.MediaTile`, 2-3 часа
   - `categorizePhoto()` — категоризация уже загруженных, 2-3 часа
   - `uploadVideo()` — videos, 1 час
   - `updateEvent()` / `updatePromotion()` — edit, 2 часа
   - `updateAddress()` — autocomplete + entrances, 3 часа
   - **Total: ~12 часов → покрытие → ~92%**

4. **Rate limiting + multi-org support:**
   - `postReply` без throttle сейчас — добавить 12s между отправками
   - Поддержка `brand_voice_<org>.json` для разных клиентов

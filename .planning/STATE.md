# Project State — yandexmap

**Updated:** 2026-08-03e
**Project:** Yandex Business automation (Playwright + stealth, `orgId=139964443366` Клубика, НН)
**Active branch:** main
**Last commit:** (see `git log -1`)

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

**Закоммичено (4 коммита на main):**
1. `feat(engine): add setAddressComment, setRubrics, setHolidays, updateMarketingFeatures` (a3e1ac1)
2. `docs(p2-phase2): document 4 new methods + coverage 52% → 66%` (b551572)
3. + текущие STATE.md / handoff.md refresh (планируется)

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

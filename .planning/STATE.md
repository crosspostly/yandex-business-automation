# Project State — yandexmap

**Updated:** 2026-08-03
**Project:** Yandex Business automation (Playwright + stealth, `orgId=139964443366` Клубика, НН)
**Active branch:** main
**Last commit:** d660154 `docs: mark P1 done in coverage maps, add function catalog entries`

---

## What happened

### 2026-08-03: полный аудит кабинета + Graphify knowledge graph

**В этой сессии (3 итерации через контекстный handoff):**

1. **Project audit** — изучена структура yandexmap, написаны TECH_MAP.md, FUNCTION_CATALOG.md, VERIFICATION_REPORT.md.
2. **Live prod cycle** — `npx tsx scripts/run.ts` против org 139964443366 (Клубика). 7/11 разделов модифицированы, 4 gap'а задокументированы (website field, photo alt-tags, FAQ 404, photo categorization). PROD_RUN_REPORT.md.
3. **Graphify knowledge graph** — extract через `MiniMax-M2.7-highspeed`: **616 узлов, 706 рёбер, 120 сообществ** (обновлено `graphify update .` после добавления скриптов), $0.055. Артефакты в `graphify-out/` (gitignored). GRAPHIFY_ANALYSIS.md.
4. **Cabinet deep scan** — drill-down сканер `_scan_cabinet_deep.ts` прошёл по 12 секциям × клики в "Создать/Добавить" + первый существующий элемент. CABINET_COVERAGE_MAP.md + TEST_PLAN_NEW_METHODS.md.
5. **End-of-session closeout** (этот шаг) — `STATE.md`, `handoff.md`, .gitignore, логические коммиты.

### 2026-08-03b: реализация P1 методов (после аудита)

После честного ответа «нет, покрыто только 37%» — реализовал 7 P1 методов из `CABINET_COVERAGE_MAP.md` §5 в `src/YandexBusinessClient.ts`. Engine 1015 → 1291 строк (+276).

**Что добавлено:**
- `setWebsite(url)` — URL validation + write
- `updateAccessibility(map)` — 7 фич Доступности через `updateFeatures` + маппинг friendly keys → `feature-name`
- `setI18nName(map)` — 7 кнопок «На английском» ... «На иврите»
- `setShortName(name)` — auto-truncate до 25 chars
- `setCurrency(currency)` — RUB/USD/EUR через `ya-business-select-button`
- `extractPromoWidgets()` — read-only iframe rating-badge + theme
- `extractMapEmbed()` — read-only map-widget iframe

**Тесты:**
- Sandbox `scripts/_verify.ts`: **18/18 passed** (было 14/14, +4 новых)
- Live read-only `scripts/_verify_p1.ts`: **6/6 passed**
- Live write DRY_RUN `scripts/_verify_p1_write.ts`: **5/5 passed**

**Документация обновлена:**
- `FUNCTION_CATALOG.md` — добавлена секция «P1 методы» с таблицей всех 7 методов и маппингом keys → feature-name / language code
- `COVERAGE_AUDIT.md` — 37% → 52% (~47 из ~91 поля)
- `CABINET_COVERAGE_MAP.md` — P1 отмечен как ✅ DONE, остаётся P2 (8 методов)
- `VERIFICATION_REPORT.md` — добавлена §8 с таблицей новых методов и тестов

**Коммиты (4 логических):**
- `d50ec23 feat(engine): add 7 P1 methods for cabinet field coverage`
- `511a819 test(verify): add 4 sandbox tests for P1 methods`
- `a0185c2 test(p1): add live read-only and write DRY_RUN verification`
- `d660154 docs: mark P1 done in coverage maps, add function catalog entries`

**Артефакты в репо:**

| Файл | Назначение |
|---|---|
| `TECH_MAP.md` (28 KB) | Стек, зависимости, runtime, anti-detection, EXIF, YML, AI-агенты |
| `FUNCTION_CATALOG.md` (24 KB) | Каждая функция в `src/*.ts` и ~67 `scripts/*.ts` |
| `VERIFICATION_REPORT.md` (14 KB) | Sandbox 14/14 tests pass + 29 TS ошибок в legacy |
| `PROD_RUN_REPORT.md` (9 KB) | Live прогон, 7/11 PASS, 4 gap'а |
| `GRAPHIFY_ANALYSIS.md` (14 KB) | Knowledge graph: hyperedges, communities, god nodes |
| `CABINET_COVERAGE_MAP.md` (22 KB) | 12 разделов × покрытие × план новых методов |
| `TEST_PLAN_NEW_METHODS.md` (7 KB) | Тест-планы для 6 новых методов (P1+P2) |
| `data/cabinet_full_report.json` | Top-level скан всех 12 секций |
| `data/cabinet_deep_report.{json,md}` | Drill-down: модалки + первый существующий элемент |
| `scripts/_verify.ts` | Sandbox test harness (14/14 PASS) |
| `scripts/_scan_cabinet_deep.ts` | Cabinet drill-down сканер |
| `scripts/_probe.ts` | Quick smoke-test для скомпилированных scripts |
| `graphify-out/*` | Knowledge graph артефакты (gitignored) |

---

## Next

**Прямо сейчас (порекомендовано):**

✅ **P1 выполнен** (7 методов, ~2 часа). Покрытие 37% → 52%.

1. **Реализовать P2 из CABINET_COVERAGE_MAP.md §5:**
   - `setHolidays()` — динамические строки, 1 час
   - `updateMarketingFeatures()` — 14 фич, проверить в проде, 1 час
   - `updateBasicFeatures()` — Животные, Юр.инфо, 30 мин
   - `updateToggles()` — 3 toggle, 30 мин
   - `setRubrics()` — autocomplete, 1.5 часа
   - `setSchedule()` — multi-mode UI, 1 час
   - `setAddressComment()` — простое поле, 15 мин
   - `getRatingHistory()` — read-only аналитика, 1 час

   Всего ~6 часов → +8 методов, покрытие 52% → ~75%.

2. **Drill-down по фото-карточке** — найти dropdown категории для `categorizePhoto()`. Без этого метод не имеет точного селектора.

3. **Починить `syncFAQ()`** — найти куда переехал FAQ (URL `/edit/faq/` → 404).

**После P2:**

4. `scripts/run.ts` дополнить вызовами новых методов → следующий prod-цикл должен показать ~10/11 PASS.
5. `_verify.ts` дополнить coverage-проверками.
6. Обновить `PROD_RUN_REPORT.md` после live-цикла.

---

## Key facts

- **Ключ MiniMax:** `~/.graphify-minimax.env` (`OPENAI_API_KEY=sk-cp-...`, `OPENAI_BASE_URL=https://api.minimax.io/v1`). Использовать `MiniMax-M2.7-highspeed` для graphify (не M3).
- **BASH_ENV:** `HKCU\Environment\BASH_ENV → C:\Users\varsm\.graphify-minimax.env` (auto-source).
- **Cookies:** `cookies/yandex.json` (gitignored) — 23 cookies для org 139964443366. Если истекли — переавторизоваться.
- **Playwright + stealth:** `chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-http2'] })`.
- **EXIF GPS:** `piexifjs` + `src/YandexBusinessClient.ts::injectGeoTags` (private), coords = `56.29, 43.99` (Нижний Новгород).
- **DeepSemanticAgent** — TODO `Replace with actual LLM call`. Сейчас stub `simulateLLMAnalysis()`.
- **Wordstat captcha** — SmartCaptcha clickable, `WordstatKeywordAgent.handleCaptcha()` автоматический.
- **DRY_RUN** — `YandexBusinessClient.dryRun` флаг. Использовать для sandbox-проверки.

---

## Open issues (not blocking)

1. **29 TS ошибок** в legacy/debug scripts/ (не в src/). Engine чистый.
2. **tsx + esbuild** баг: `__name is not defined` при `page.evaluate` callback с internal function decl. Workaround: arrow functions only.
3. **Открытый AI-агент** (`DeepSemanticAgent`) — не подключён к реальному LLM.
4. **chat popup** `ya-chat-popup-ui` перехватывает клики в cabinet — нужен init script `{ display: none }` для сканеров.
5. **open-antigravity-patcher/** — случайно попал в репо (639 KB), теперь gitignored. Заслуживает отдельного репо.
6. **scripts/_diagnostics/** — 218 KB архив one-shot диагностик (49 файлов). Gitignored в прошлой сессии, оставлен на диске для справки.
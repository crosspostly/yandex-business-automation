# Handoff — yandexmap session 2026-08-03 (continuation b)

## TL;DR

**P1 fully delivered**: 7 new methods in `src/YandexBusinessClient.ts`, coverage **37% → 52%**, 4 logical commits, all tests pass (18/18 sandbox + 6/6 live read-only + 5/5 live write DRY_RUN). Next session should pick up by implementing **P2** from `CABINET_COVERAGE_MAP.md` §5.2.

## What changed this session (continuation b, P1)

**Engine** (`src/YandexBusinessClient.ts` +276 lines, 1015 → 1291):
- `setWebsite(url)` — URL validation + write
- `updateAccessibility(map)` — 7 фич Доступности (friendly keys → feature-name)
- `setI18nName(map)` — 7 кнопок «На английском» ... «На иврите»
- `setShortName(name)` — auto-truncate 25
- `setCurrency(currency)` — RUB/USD/EUR
- `extractPromoWidgets()` — read-only iframe rating-badge
- `extractMapEmbed()` — read-only map-widget iframe

**Tests** (all passing):
- `scripts/_verify.ts` — **18/18 sandbox** (was 14/14, +4)
- `scripts/_verify_p1.ts` — **6/6 live read-only** (new)
- `scripts/_verify_p1_write.ts` — **5/5 live write DRY_RUN** (new)
- `scripts/_explore_new_fields.ts`, `scripts/_probe_radio.ts`, `scripts/_probe_acc.ts` — exploration/probes (new)
- `data/_explore_new_fields.json` — scan artifact (new)

**Docs updated**:
- `FUNCTION_CATALOG.md` — секция «P1 методы» с таблицей 7 методов
- `COVERAGE_AUDIT.md` — 37% → 52%
- `CABINET_COVERAGE_MAP.md` — P1 отмечен DONE, P2 список из 8 методов
- `VERIFICATION_REPORT.md` — добавлена §8 с таблицей новых методов и тестов
- `.planning/STATE.md`, `.planning/handoff.md` — обновлены

**4 logical commits** (all on `main`):
- `d50ec23 feat(engine): add 7 P1 methods for cabinet field coverage`
- `511a819 test(verify): add 4 sandbox tests for P1 methods`
- `a0185c2 test(p1): add live read-only and write DRY_RUN verification`
- `d660154 docs: mark P1 done in coverage maps, add function catalog entries`

**Coverage after P1**: ~47 из ~91 поля, **52%** (12/12 разделов кабинета).

## Next session — first 3 steps (P2 implementation)

1. **Implement `setHolidays()`** in `src/YandexBusinessClient.ts`.
   Section «Праздники и нерабочие дни» at `/edit/`. Динамическое добавление строк.
   Estimated: 1 hour. Pattern: см. `setSchedule`/`setAddressComment` test plan in `TEST_PLAN_NEW_METHODS.md`.

2. **Implement `updateMarketingFeatures()`**.
   14 фич «Маркетинговые услуги» через generic `updateFeatures`. Сначала drill-down по секции.
   Estimated: 1 hour (depends on `updateFeatures` actually working for these feature-name attrs).

3. **Implement `setRubrics()`** (autocomplete) и `setAddressComment()` (простое поле).
   Estimated: 1.5 + 0.25 hour. Самые полезные для SEO.

**Total P2 estimate: ~6 hours** → +8 методов, покрытие 52% → ~75%.

## Open gaps (post-P1)

- `setWebsite()` — ✅ done в этой сессии
- `updateAccessibility()` — ✅ done в этой сессии
- `setI18nName()` — ✅ done в этой сессии
- `extractPromoWidgets()` — ✅ done в этой сессии
- `extractMapEmbed()` — ✅ done в этой сессии
- `setShortName()` — ✅ done в этой сессии
- `setCurrency()` — ✅ done в этой сессии
- `categorizePhoto()` — photos land in "Без категории" (P3)
- `syncFAQ()` — `/edit/faq/` returns 404 (open bug)
- `setPhotoDescriptions()` — selector `.PhotoList-Item` outdated, finds 0 photos (P3)
- `setHolidays()`, `updateMarketingFeatures()`, `setRubrics()`, `setSchedule()`, `setAddressComment()`, `getRatingHistory()` — P2 backlog
- `updateBasicFeatures()`, `updateToggles()` — P2 backlog

## Key paths

- Working dir: `C:\Users\varsm\OneDrive\Desktop\projects\yandexmap`
- Cookies: `cookies/yandex.json` (gitignored, 23 cookies, valid as of 2026-08-03)
- Org: `YANDEX_ORG_ID=139964443366` (Клубика, НН)
- Graph: `graphify-out/graph.json` (stale — добавлены 7 методов, нужен `graphify update .`). Обновляется без API cost.

## What NOT to do

- Don't re-run `graphify extract` unless new code in `src/` — incremental updates via `graphify update .` are free.
- Don't run `npx tsx scripts/run.ts` without reading `PROD_RUN_REPORT.md` first — it's a LIVE cabinet cycle.
- Don't delete `scripts/_diagnostics/` — gitignored but preserved for reference.
- Don't change `OPENAI_MODEL` to `MiniMax-M3` for graphify — it truncates JSON. Use `MiniMax-M2.7-highspeed`.
- Don't duplicate `dryRun` guard in wrapper methods (e.g. `updateAccessibility`). `updateFeatures` already has it. Delegate.
- Don't push to `origin/main` without reviewing — there are 12 unpushed commits. Use `git push --force-with-lease` only after audit.

## Reference docs (read in this order)

1. `STATE.md` — project state, recent changes, next steps
2. `TECH_MAP.md` — stack & architecture
3. `FUNCTION_CATALOG.md` — every method in `src/` and `scripts/`
4. `CABINET_COVERAGE_MAP.md` — current coverage + plan for new methods
5. `PROD_RUN_REPORT.md` — what the live cycle actually modified
6. `TEST_PLAN_NEW_METHODS.md` — test plans for the 6 new methods
7. `GRAPHIFY_ANALYSIS.md` — knowledge graph summary (use `graphify query` for live queries)
8. `VERIFICATION_REPORT.md` — sandbox test results, 29 TS errors in legacy

## If something breaks

- **Cookies expired:** `npx tsx scripts/auth.ts` (login flow) → writes new `cookies/yandex.json`.
- **TS errors in `src/`:** engine should be clean. If not, `npx tsc --noEmit` to see what's broken.
- **Graphify API error:** check `source ~/.graphify-minimax.env && echo $OPENAI_API_KEY | head -c 6` (expect `sk-cp-`).
- **Cabinet 401:** check `cookies/yandex.json` mtime (must be <24h).
- **Captcha encountered:** `YandexBusinessClient.checkSessionHealth()` throws → reduce rate, switch session.
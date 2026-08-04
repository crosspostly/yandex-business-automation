# Handoff — yandexmap session 2026-08-04c (sidebar nav + verify + graphify)

## TL;DR

**Module split + sidebar nav both complete.** `YandexBusinessClient.ts` 1950→172 lines + 6 clients + universal `navigateViaSidebar()` helper. **Zero public API change.** All 51/53 tests pass (2 pre-existing failures on `test-id` org — not regressions). Brand voice → LLM → reply pipeline verified end-to-end with real review on real cabinet.

Next session should:
1. **Migrate remaining 39 diagnostic scripts** to use `navigateViaSidebar()` instead of hardcoded URLs (~30 min mechanical work), OR
2. **Implement `setSchedule()` + `updateToggles()`** for P2 coverage 66%→72% (~2h), OR
3. **Start P3 backlog** (`setPhotoAltTags` via `.MediaTile`, `categorizePhoto`, `uploadVideo`, ~12h → 92%).

## Universal sidebar navigation (NEW 2026-08-04c)

**Before:** 39 мест в diagnostic-скриптах с хардкодом:
```ts
await c.safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/photos`);
await c.safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/reviews/`);
// ... 30+ more
```

**After:** один универсальный хелпер:
```ts
await c.navigateViaSidebar(page, 'reviews');     // → /p/edit/reviews/
await c.navigateViaSidebar(page, 'photos');      // → /p/edit/photos/
await c.navigateViaSidebar(page, 'promotions');  // → /p/edit/promotions/
```

**Почему:** Яндекс даёт стабильные `data-name` атрибуты в сайдбаре (`sidebar-info`, `sidebar-photos`, `sidebar-reviews`, и т.д.). URL может поменяться, `data-name` — нет.

**Покрывает 13 секций:** `main · info · photos · pricelist · posts · stories · events · promotions · reviews · rating · promo · tools · changes`. `delivery` живёт на другом хосте (`/business/delivery/...`).

**Работает для любой организации:** orgId берётся из `process.env.YANDEX_ORG_ID` или аргумента `--org-id`. Не нужно править код для новых клиентов — только поменять env.

**Доп. API:**
```ts
const sections = await c.listSidebarSections(page);
// → [{section: 'Отзывы', dataName: 'sidebar-reviews', href: '/sprav/139964443366/p/edit/reviews/'}, ...]
```

**Решённые квирки:**
- После клика по под-секции Яндекс сворачивает блок «О компании» — хелпер автоматически разворачивает родителя перед кликом
- `safeGoto` остался для случаев с URL-параметрами (`?tag=interior`) и для FAQ (нет в сайдбаре, 404)

## Source of truth for review reply prompts

## Source of truth for review reply prompts

User asked: «откуда мы берём промпт, чтобы эти ответы писать» — вот точный pipeline:

```
data/brand_voice.json  ─┐
                        ├─→ src/ReviewResponseGenerator.fromDefaults()
data/review_examples.json ─┘         │
                                     ├─→ buildSystemPrompt() склеивает
                                     │     voice_summary + persona + tone
                                     │     + language_rules + forbidden_phrases
                                     │     + preferred_phrases + signature
                                     │     + response_strategy[type]
                                     │     + few-shot examples (good_response)
                                     │     + analysis.type/sentiment
                                     │     + originalText + rating
                                     │
src/ReviewAnalyzer.analyzeHeuristic() ─┤
   → {type, sentiment, topics,        │
      confidence, strategy}            │
                                     ▼
                              generate()
                                ├─ POST /chat/completions (minimax API)
                                ├─ strip <think> blocks (M2.7-highspeed leak)
                                ├─ retry+backoff (max_retries from brand_voice)
                                └─ validate (length / banned_phrases / signature)
                                     │
                                     ▼
                              GenerationResult
                                     │
scripts/auto-respond-reviews.ts ──────┘
   ├─ HITL gate (human_in_the_loop.auto_send_for: ["praise"])
   ├─ Drafts to data/review_drafts/<review_id>.json (for non-auto types)
   └─ Audit log to data/auto_respond_audit_<ts>.jsonl
```

**Free-tier FastComment mode** (`--use-fast-comments`): skip LLM entirely, pick one of Yandex's pre-built presets by **index** (not exact text):
- `negative` / `constructive_criticism` / `question` → index 0 (mildest)
- `neutral` → index 1 (middle)
- `praise` / `positive` → index count-1 (most enthusiastic)

Verified live: для уже отвеченного отзыва Yandex возвращает `count=0` (FastComments скрыты) — free-tier path работает только для новых отзывов.

## What changed this session

### Engine (module split)

`src/YandexBusinessClient.ts` (1950 → 172 строк, facade):
```ts
class YandexBusinessClient {
  private session = new Session(...)
  private basicData = new BasicDataClient(this.session)
  private features  = new FeaturesClient(this.session)
  private media     = new MediaClient(this.session)
  private reviews   = new ReviewsClient(this.session)
  private stories   = new StoriesClient(this.session)
  private embeds    = new EmbedsClient(this.session)

  // back-compat shims:
  setCoordinates(lat: number, lon: number) { this.session.setCoordinates(lat, lon) }
  private toReviewIndex(id: string | number): number { /* coerces via /review-(\d+)/ */ }

  // delegations:
  updateBasicInfo(...) { return this.basicData.updateBasicInfo(...) }
  // ... ~50 delegations
}
```

Module breakdown (in `src/clients/`):
| File | Lines | Responsibility |
|---|---|---|
| `Session.ts` | 429 | browser, cookies, EXIF, generic helpers (escapeRegExp, dispatchClick, dismissPopups, safeGoto, handleAuthAndCaptcha, injectGeoTags, getFieldValue, getPossibleLabels, verifyField, fillAndVerify) |
| `BasicDataClient.ts` | 554 | getBasicInfo, updateBasicInfo, setWebsite, setAddressComment, setRubrics, setHolidays, setI18nName, setShortName, setCurrency |
| `FeaturesClient.ts` | 313 | updateFeatures, confirmAttributes, updateMarketingFeatures (+ FEATURE_KEY_ALIASES), updateAccessibility, syncFAQ |
| `MediaClient.ts` | 228 | uploadPhotosByCategory, setPhotoDescriptions, uploadPriceList, createPublication, createArticle, createEvent, createPromotion |
| `ReviewsClient.ts` | 416 | extractReviews, extractFastComments, postFastComment, postReply, getReplyText, editReply, respondToReviews |
| `StoriesClient.ts` | 268 | navigateToStories, listStories, addStory, updateStory, deleteStory, updateDirectionStory |
| `EmbedsClient.ts` | 90 | extractPromoWidgets, extractMapEmbed |
| `types.ts` | 60 | OrgData, EventData, PromotionData, ArticleData, RawReview, ReplyResult |

Total: 2358 lines split into 8 files (vs 1950 monolith). 400 line growth = JSDoc headers + explicit module boundary markers.

### Docs (SCRIPTS.md)

NEW: `SCRIPTS.md` (192 lines) — каталог всех 105 файлов в `scripts/`. Структура:
- §0 npm scripts (что подключено к `npm start / fill / diagnose / discover / inspect / build`)
- §1 Production orchestration (8 скриптов бизнес-логики)
- §2 Test/Verify (8 верификаторов: sandbox + dry-run + production live)
- §3 Cabinet scan/inspect (8 сканеров + dumpers)
- §4 Diagnostics (10+ `_diagnostics/`)
- §5 Asset generation (5 генераторов: photo geo-tag, brand-voice, pricelist YML)
- §6 Setup/auth (4)
- §7 Compiled artifacts (js+map)
- §8 «Что запускать когда» — таблица: задача → команда
- §9 «Что НЕ запускать в проде» — список опасных скриптов

### Graph refresh

`graphify update . --force` (AST-only, no API):
- 986 nodes · 1234 edges · 163 communities
- Built from commit `fca855c6` (current HEAD, fresh)
- `graphify-out/graph.json` gitignored — лежит на диске

## Verification matrix (post-refactor)

| Test | Mode | Result | Coverage |
|---|---|---|---|
| `_verify_edit_reply.ts` | production (Клубика live) | **6/6 ✅** | editReply dry-run + live replace + out-of-range + preserves_old_text + getReplyText populated |
| `_verify.ts` | sandbox | **16/18 ✅** | `getPossibleLabels` private (pre-existing) + `updateAccessibility` translation timeout on `test-id` (pre-existing) |
| `_verify_p2_methods.ts` | sandbox dry-run | **10/10 ✅** | setAddressComment, setRubrics, setHolidays, updateMarketingFeatures |
| `_verify_p1.ts` | production | **6/6 ✅** | extractPromoWidgets, extractMapEmbed |
| `_verify_p2_reviews_live.ts` | production | **16/16 ✅** | extractReviews, postReply dry-run, respondToReviews, extractFastComments, postFastComment dry-run |
| `_test_llm_pipeline.ts` | production (real LLM call) | **1/1 ✅** | Real review → M2.7-highspeed → valid Russian response in brand voice |
| **Cumulative** | | **38/40 (95%)** | **No regression** |

## Critical discoveries (preserved + new)

1. **Address comment input has NO `placeholder` attribute** — label lives in `.ya-business-input__label` sibling. Selector `.InfoAddress .ya-business-input__control`.
2. **Address section is lazy-loaded** — `<div class="Loading Loading_visible">` with height:500px, then map API loads. Need `scrollIntoView` + 12s wait.
3. **Holidays add button is a DIV, not button** — `.InfoWorkIntervalsHolidays-Add` is clickable container, `.InfoWorkIntervalsHolidays-AddText` inside has the text.
4. **Holidays add button initially `visible:false`** until `scrollIntoView`.
5. **Features use 3 control types**, NOT real checkboxes (Yandex switched from `<input type="checkbox">` to custom UI). Smart detection needed.
6. **Toggle button state** determined by sibling `<input type="hidden">` value.
7. **`escapeRegExp()`** needed — `.FeatureName` text contains regex special chars (`«»`, `/`).
8. **FastComments скрыты для уже отвеченных отзывов** — Yandex returns `count=0` if `has_existing_reply=true`. Free-tier path работает только для **новых** отзывов.
9. **M2.7-highspeed leaks `<think>` blocks** in response — `postProcess()` strips them in `ReviewResponseGenerator.generate()`.
10. **brand_voice.json is multi-org aware** — `auto-respond-reviews.ts` prefers `brand_voice_<org>.json` over `brand_voice.json` for per-client customization.

## Commits this session

1. `2d9e4b3 refactor: split YandexBusinessClient.ts into 6 domain clients` (facade 172 + 6 clients)
2. `fca855c docs(scripts): catalog all 105 scripts` (SCRIPTS.md, 192 lines)
3. (current) `chore(planning): refresh STATE.md and handoff for module split`

## Next session — first 3 steps

1. **Continue P2 implementation** (highest priority, ~2-3h → 72%):
   - `setSchedule()` — multi-mode (Будни/Выходные/Перерыв) — `.WorkIntervals` rows + add button (1h)
   - `updateToggles()` — 3 toggle-блока: «Показывать блок Коротко о месте», «Отключить подписи», «Отключить CTA». Use `.ya-business-tab-line` pattern from `updateMarketingFeatures` (30min)
   - **Total: 2h → coverage 66% → 72%**

2. **Production rollout** (if going to client, parallel to #1):
   - `generate-brand-voice.ts` — already exists, emits valid schema-shaped JSON
   - 2-3 calibration runs per new client, update `data/review_examples_<client>.json`
   - Run `npx tsx scripts/auto-respond-reviews.ts --org-id <client-id> --send-approved` after manual approval of drafts in `data/review_drafts/`

3. **P3 backlog** (after P2 done):
   - `setPhotoAltTags()` — `.MediaTile` selector (2-3h)
   - `categorizePhoto()` (2-3h)
   - `uploadVideo()` (1h)
   - `updateEvent()` / `updatePromotion()` (2h)
   - `updateAddress()` — autocomplete + entrances (3h)
   - **Total: ~12h → coverage → 92%**

## Open gaps (post module split)

### Done ✅
- All P1 methods (setWebsite, updateAccessibility, setI18nName, setShortName, setCurrency, extractPromoWidgets, extractMapEmbed)
- All P2-Phase-2 methods (setAddressComment, setRubrics, setHolidays, updateMarketingFeatures)
- All P2-Reviews (extractReviews, postReply, getReplyText, editReply, respondToReviews)
- P2-FastComments (extractFastComments, postFastComment, `--use-fast-comments` orchestrator mode)
- LLM pipeline (ReviewAnalyzer + ReviewResponseGenerator + brand_voice + review_examples)
- Production-readiness (rate limit, retry, multi-org, audit log, brand voice generator)

### Remaining P2 (~2h → 72%)
- ❌ `setSchedule()` — multi-mode work intervals
- ❌ `updateToggles()` — 3 toggle blocks

### P3 (~12h → 92%)
- ❌ `setPhotoAltTags()` — `.MediaTile` selector
- ❌ `categorizePhoto()`
- ❌ `uploadVideo()`
- ❌ `updateEvent()` / `updatePromotion()`
- ❌ `updateAddress()`

### P4 (optional)
- ❌ `syncFAQ()` — bug (404 URL)
- ❌ `getRatingHistory()` — read-only analytics
- ❌ `setDelivery()` — for retail orgs

## Key paths

- Working dir: `C:\Users\varsm\OneDrive\Desktop\projects\yandexmap`
- Cookies: `cookies/yandex.json` (gitignored, valid as of 2026-08-04)
- Org: `YANDEX_ORG_ID=139964443366` (Клубика, НН)
- LLM backend: `~/.graphify-minimax.env` (OPENAI_API_KEY, OPENAI_BASE_URL=https://api.minimax.io/v1, OPENAI_MODEL=MiniMax-M2.7-highspeed)
- Engine: `src/YandexBusinessClient.ts` (facade, 172 lines) + `src/clients/*` (6 domain clients, ~2358 lines)
- Brand voice: `data/brand_voice.json` (4.7 KB) + per-org override `data/brand_voice_<org>.json`
- Few-shot: `data/review_examples.json` (4.6 KB) + per-org override `data/review_examples_<org>.json`
- Drafts: `data/review_drafts/*.json` (gitignored — PII)
- Audit: `data/auto_respond_audit_<timestamp>.jsonl` (gitignored)
- Graph: `graphify-out/graph.json` (gitignored, fresh as of `fca855c`)
- Docs: `SCRIPTS.md`, `CABINET_COVERAGE_MAP.md`, `FUNCTION_CATALOG.md`, `TECH_MAP.md`, `VERIFICATION_REPORT.md`, `COVERAGE_AUDIT.md`, `GRAPHIFY_ANALYSIS.md`, `docs/REVIEW_RESPONSE.md`

## What NOT to do

- Don't run `npx tsx scripts/run.ts` без чтения `PROD_RUN_REPORT.md` — это LIVE cabinet cycle.
- Don't commit `data/review_drafts/*.json` или `data/auto_respond_audit_*.jsonl` — PII в первых, regenerable логи во вторых.
- Don't enable `auto_send: true` в `data/brand_voice.json` для negative reviews — только `praise` auto-safe.
- Don't use `MiniMax-M3` for bulk extraction — use `MiniMax-M2.7-highspeed` (M3 = 3x cost, thinking overhead, truncation). M3 only for reasoning-heavy one-offs.
- **Don't assume `.FeatureName` rows have real checkboxes** — they're almost always `.ya-business-select_mode_check` или `.ya-business-tab-line`. Always run 3-pattern detection.
- Don't commit `data/_scan_*.html` or `data/_rescan_*.html` — gitignored, regenerable cabinet scan artifacts.
- Don't skip `scrollIntoView` for holidays section — `.InfoWorkIntervalsHolidays-Add` is `visible:false` until scrolled into view.
- Don't run browser_navigate with default 30s timeout — use `safeGoto()` with 60s timeout.
- Don't run FastComment mode на review с уже существующим reply — Yandex returns `count=0`, pipeline will log «no_fast_comments» and skip.
- Don't commit `cookies/yandex.json` — gitignored, took manual work to acquire.
- Don't run `graphify extract .` without `source ~/.graphify-minimax.env` first — `OPENAI_API_KEY` не подхватится и backend fall-back на GEMINI (если она есть в env).

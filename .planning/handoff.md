# Handoff — yandexmap session 2026-08-03e (continuation d → e: P2-Phase-2 Basic Info)

## TL;DR

**P2-Phase-2 fully delivered**: 4 new methods closing «Данные» section gaps. Coverage **58% → 66%**. All tests green: **10/10 sandbox + 10/10 live DOM-scan** (cumulative **103/103**). Next session should:
- **Implement remaining 3 P2 methods** (`setSchedule`, `updateBasicFeatures`, `updateToggles`, ~3h → 72%), OR
- **Start P3 backlog** (`setPhotoAltTags` with `.MediaTile` selector, `categorizePhoto`, `uploadVideo`, ~12h → 92%).

## What changed this session (continuation d → e)

### Engine (`src/YandexBusinessClient.ts` +270 lines)

4 new methods added after `setWebsite()` (lines 1245–1490):

1. **`setAddressComment(text)`** (1247–1287) — комментарий к адресу. Selectors: `.InfoAddress .ya-business-input__control` (lazy-loaded after map renders, 12s wait timeout). Label inside `.ya-business-input__label`: «Комментарий к адресу: Этаж, номер офиса, и т.п.» (NOT a `placeholder` attribute).

2. **`setRubrics({primary, secondary?})`** (1296–1356) — autocomplete рубрик. Selectors: `input[name="main-rubric"]`, `input[name="secondary-rubric"]`, `.ya-business-geoadv-multiselect-autocomplete-item`. Types with `delay: 50ms/char`, waits 1.5s for dropdown.

3. **`setHolidays(holidays[])`** (1363–1425) — праздники. Selectors: `.InfoWorkIntervalsHolidays-Add` (clickable DIV with `.InfoWorkIntervalsHolidays-AddText` "Добавить день" inside), `.WorkIntervalsHoliday` row, `input[type="tel"]` (date), `.WorkIntervalsHoliday-Checkbox` (Выходной), `.WorkIntervalsHoliday-InputTime` (Открыто с/до), `.WorkIntervalsHoliday-InputBreak` (Перерыв с/до). **Add button `visible:false` until scrollIntoView**.

4. **`updateMarketingFeatures(features)`** (1433–1478) — toggle 26 marketing/accessibility/legal features. **Smart 3-pattern detection**:
   - `<input type="checkbox">` (real checkbox)
   - `.ya-business-select_mode_check` (toggle button — state inferred from sibling `input[type="hidden"]` value)
   - `.ya-business-tab-line-item` (segmented Есть/Нет)
   
   Plus `FEATURE_KEY_ALIASES` static table (12 snake_case → Russian translations).

Plus `escapeRegExp()` helper at module top (lines 9–11).

### Tests (20 new test cases, all green)

- `scripts/_verify_p2_methods.ts` (NEW) — 10/10 sandbox (DRY-RUN logic + edge cases: empty features, missing holidays, multi-row)
- `scripts/_verify_p2_methods_live.ts` (NEW) — 10/10 live DOM-scan (verifies REAL selectors against live cabinet)

### Diagnostics

- `scripts/_rescan_p2_failed.ts` (NEW, gitignored output) — initial DOM dump showing 3 of 4 selectors failed
- `scripts/_rescan_p2_html.ts` (NEW, gitignored output) — full HTML of address/holidays/features sections
- `data/_rescan_*.html/json` (gitignored — cabinet scan artifacts)

### Docs

- `FUNCTION_CATALOG.md` — added new section "P2 методы — Basic Info coverage (2026-08-03e, +445 строк)" with table + FEATURE_KEY_ALIASES + holidays schema
- `COVERAGE_AUDIT.md` — updated:
  - Short answer 30% → 66%
  - §1.2 (Holidays), §1.8 (Address), §1.9 (Рубрика), §1.10/1.11 (Features): ❌/⚠️ → ✅
  - §13 final table: added 2 rows (P2-AutoReviews 58%, P2-Phase-2 66%)
  - §14 P2 roadmap: 4 of 7 methods marked done
  - §15 final roadmap: 2 phases done, 4 remaining
- `VERIFICATION_REPORT.md` — new §10: P2 Phase 2 — 4 new methods, live selectors, smart 3-pattern, 10+10 tests, coverage 52% → 66%
- `.planning/STATE.md`, `.planning/handoff.md` — refreshed

## Real-world test results (2026-08-03e, Клубика)

**Live DOM-scan (`_verify_p2_methods_live.ts`):**
```
✅ address comment input found in DOM — label="Комментарий к адресу: Этаж, номер офиса, и т.п."
✅ main-rubric input exists
✅ secondary-rubric input exists
✅ .ya-business-select-autocomplete exists
✅ main-rubric current value = "Маркетинговые услуги" — got="Маркетинговые услуги"
✅ .InfoWorkIntervalsHolidays-Add exists — text="Добавить день"
✅ .ya-business-calendar exists
✅ .WorkIntervalsHoliday-Checkbox exists
✅ existing holidays = 1
✅ FeatureName rows found (29) — with-checkbox=0 (correct: all use mode_check or tab-line)
10 passed, 0 failed
```

**Sandbox (`_verify_p2_methods.ts`):**
```
✅ setAddressComment returns true in dryRun
✅ setRubrics(primary) returns true in dryRun
✅ setRubrics(primary+secondary) returns true in dryRun
✅ setHolidays(closed) returns count in dryRun
✅ setHolidays(multiple) returns count in dryRun
✅ setHolidays(empty) returns 0
✅ updateMarketingFeatures returns object
✅ updateMarketingFeatures updated = 3 in dryRun
✅ updateMarketingFeatures(empty) returns 0/0
✅ All methods respect dryRun=true without errors
10 passed, 0 failed
```

## Critical discoveries (preserved from session)

1. **Address comment input has NO `placeholder` attribute** — the prompt text lives in a sibling `.ya-business-input__label` span. Use `.InfoAddress .ya-business-input__control` selector (the only input in the section).
2. **Address section is lazy-loaded** — `<div class="Loading Loading_visible">` with height:500px appears first, then after map API loads the `.ya-business-input__control` mounts. Need `scrollIntoView` + 12s wait.
3. **Holidays add button is a DIV, not button** — `.InfoWorkIntervalsHolidays-Add` is the clickable container, `.InfoWorkIntervalsHolidays-AddText` inside is the "Добавить день" text SPAN.
4. **Holidays add button initially `visible: false`** — section must be scrolled into view first.
5. **Features use 3 control types, NOT real checkboxes** (contradicts initial assumption). All 29 `.FeatureName` rows in this cabinet use either `.ya-business-select_mode_check` (toggle) or `.ya-business-tab-line` (segmented). **My `with-checkbox=0` is CORRECT behavior.**
6. **Toggle button state** is determined by sibling `<input type="hidden">` value (empty=off, filled=on).
7. **`.with-checkbox=0` was NOT a bug** — Yandex switched from real `<input type="checkbox">` to custom UI components. Updated detection logic accordingly.
8. **escapeRegExp helper needed** — `.FeatureName` text contains regex special chars (e.g., `«»`, `/`). User-supplied feature names MUST be escaped before embedding in `new RegExp()`.

## Commits this session (3 on main)

1. `feat(engine): add setAddressComment, setRubrics, setHolidays, updateMarketingFeatures` (a3e1ac1, +556 lines)
2. `docs(p2-phase2): document 4 new methods + coverage 52% → 66%` (b551572, +161/-46)
3. (current) `chore(planning): refresh STATE.md and handoff for P2-Phase-2`

## Next session — first 3 steps

1. **Continue P2 implementation** (highest priority, ~3h → 72%):
   - `setSchedule()` — multi-mode (Будни/Выходные/Перерыв) — `.WorkIntervals` rows + add button (1h)
   - `updateBasicFeatures()` — Валюта (read-only locked, just confirm) + toggle Юр.инфо already in updateMarketingFeatures (30min, mostly already done)
   - `updateToggles()` — 3 toggle-блока: «Показывать блок Коротко о месте», «Отключить подписи», «Отключить CTA». Use `.ya-business-tab-line` pattern from `updateMarketingFeatures` (30min)
   - **Total: 3h → coverage 66% → 72%**

2. **Production rollout** (if going to client, parallel to #1):
   - Create `data/brand_voice_<client>.json` template generator
   - 2-3 calibration runs per new client, update `data/review_examples_<client>.json`
   - Add rate limiting to `postReply` (12s between sends, max 5/min)

3. **P3 backlog** (after P2 done):
   - `setPhotoAltTags()` — fix selector `.MediaTile` (2-3h)
   - `categorizePhoto()` (2-3h)
   - `uploadVideo()` (1h)
   - `updateEvent()` / `updatePromotion()` (2h)
   - `updateAddress()` (3h)
   - **Total: ~12h → coverage → 92%**

## Open gaps (post P2-Phase-2)

### Done ✅
- `setAddressComment()` ✅ 2026-08-03e
- `setRubrics()` ✅ 2026-08-03e
- `setHolidays()` ✅ 2026-08-03e
- `updateMarketingFeatures()` ✅ 2026-08-03e
- `extractReviews()` ✅
- `postReply()` ✅
- LLM pipeline + brand voice ✅

### Remaining P2 (~3h → 72%)
- ❌ `setSchedule()` — multi-mode work intervals
- ❌ `updateBasicFeatures()` — Валюта (locked, skip)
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
- Cookies: `cookies/yandex.json` (gitignored, valid as of 2026-08-03e)
- Org: `YANDEX_ORG_ID=139964443366` (Клубика, НН, 1 holiday, 29 features, "Маркетинговые услуги" rubric)
- LLM: `~/.graphify-minimax.env` (env: `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL`)
- Graph: `graphify-out/graph.json` (last update: P1, re-run after this session)

## What NOT to do

- Don't run `npx tsx scripts/run.ts` without reading `PROD_RUN_REPORT.md` — it's a LIVE cabinet cycle.
- Don't commit `data/review_drafts/*.json` to git — add to `.gitignore` (drafts contain PII).
- Don't enable `auto_send: true` in `data/brand_voice.json` for negative reviews — only `praise` is auto-safe.
- Don't use `MiniMax-M3` for bulk — use `MiniMax-M2.7-highspeed` (M3 = 3x cost, thinking overhead, truncation).
- **Don't assume `.FeatureName` rows have real checkboxes** — they're almost always `.ya-business-select_mode_check` or `.ya-business-tab-line`. Always run 3-pattern detection.
- **Don't commit `data/_scan_*.html` or `data/_rescan_*.html`** — they're regenerable cabinet scan artifacts, added to `.gitignore` already.
- **Don't skip scrollIntoView for holidays section** — `.InfoWorkIntervalsHolidays-Add` is `visible:false` until scrolled into view, so click will no-op.
- **Don't run browser_navigate** with default 30s timeout — use `safeGoto()` with 60s timeout (existing pattern in client).
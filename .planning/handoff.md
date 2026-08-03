# Handoff — yandexmap session 2026-08-03 (continuation c → d: Auto-Respond Reviews)

## TL;DR

**P2-1 fully delivered**: complete LLM pipeline for auto-responding to Yandex Business reviews in brand voice, with human-in-the-loop for negative reviews. Coverage **52% → 58%**. All tests green: **37/37 sandbox + 8/8 live DRY_RUN + 1/1 end-to-end LLM + 18/18 regression**. Next session should pick up by either:
- **rolling out auto-respond to real clients** (productionizing), OR
- **implementing remaining P2 methods** (6 methods, ~6h → 78% coverage).

## What changed this session (continuation c → d)

### Engine + new module (+605 lines src/, +445 in scripts/)

- `src/ReviewAnalyzer.ts` (NEW, ~250 lines) — heuristic + LLM sentiment/type classifier
- `src/ReviewResponseGenerator.ts` (NEW, ~310 lines) — LLM generator with validation + retry + post-processing
- `src/YandexBusinessClient.ts` (+105 lines) — new methods: `extractReviews()`, `postReply()`, fixed `respondToReviews()`

### Configs

- `data/brand_voice.json` (NEW) — brand voice for Клубика: tone, forbidden phrases, signature, strategy, llm_settings, human_in_the_loop
- `data/review_examples.json` (NEW) — few-shot examples (2-3 per type)
- `data/review_drafts/` (auto-created) — drafts for human review

### Scripts

- `scripts/auto-respond-reviews.ts` (NEW, ~150 lines) — orchestrator
- `scripts/_verify_p2_reviews.ts` (NEW) — 37 sandbox tests
- `scripts/_verify_p2_reviews_live.ts` (NEW) — 8 live DRY_RUN tests
- `scripts/_test_llm_pipeline.ts` (NEW) — end-to-end LLM demo
- `scripts/_scan_cabinet_deep2.ts` (NEW) — comprehensive cabinet scan (11 sections)

### Docs

- `docs/REVIEW_RESPONSE.md` (NEW) — full pipeline (10 sections: architecture, components, config, selectors, usage, testing, edge cases, security, improvements)
- `FUNCTION_CATALOG.md` — added "P2 методы — Auto-Response" section
- `COVERAGE_AUDIT.md` — updated roadmap, 52% → 58%
- `VERIFICATION_REPORT.md` — added §9 "P2 Phase 1 — Auto-Response"
- `TECH_MAP.md` — added §8 sub-section on LLM-pipeline
- `.planning/STATE.md`, `.planning/handoff.md` — refreshed

## Real-world test results (2026-08-03, Клубика, 1 real review)

**Input:** "были! классно! хвалим!" (rating=?, author=Pavel Shekhov, has_existing_reply=true)

**Pipeline:**
1. `extractReviews()` → 1 review, total_count=0
2. `analyzeHeuristic` → sentiment=positive, type=praise, topics=[other], strategy=auto_send_praise
3. `ReviewResponseGenerator.generate()`:
   - 1 attempt (no retry needed)
   - model: MiniMax-M2.7-highspeed
   - tokens: 1380 prompt + 201 completion ≈ $0.0004
   - validation: passed=true
4. **Output:** "Спасибо, что были! Рады, что всё понравилось. Ждём вас снова — будет ещё лучше. — Команда Клубики"

✅ On-brand, has signature, 85 chars, no banned phrases.

## Key technical findings (worth preserving)

1. **Real cabinet selector** for review card is `.Review` (not legacy `.ReviewItem`)
2. **Yandex uses AI-draft pattern** — `.BusinessResponseDraft` is always present, even for unreplied reviews. The composer `.BusinessResponseDraft-Textarea` and `.BusinessResponseDraft-SendButton` are the write selectors.
3. **M2.7-highspeed generates `<think>` blocks in output** — must be stripped in post-processing
4. **M2.7-highspeed reguritates forbidden phrases** if listed in system prompt — keep forbidden_phrases in validation only, not in prompt
5. **Substring-ловушка в keyword match**: «вкусно» contains «но» as substring — must use token-based match (`text.match(/[а-яёa-z]+/gi)`)
6. **LLM max_length is not enforced by token limits alone** — must explicitly truncate in post-processing

## Cost estimate (for client offering)

- 1 review, 1 attempt: ~$0.0004
- 100 reviews/day: ~$0.04/day = ~$1.20/month
- With LLM classify for ambiguous + retries (avg 1.3x): ~$2/month per 100 reviews/day

## Next session — first 3 steps

1. **Production rollout prep** (if going to client):
   - Create `data/brand_voice_<client>.json` template generator
   - 2-3 calibration runs per new client, update `data/review_examples_<client>.json`
   - Add rate limiting to `postReply` (12s between sends, max 5/min)

2. **Continue P2 implementation** (if improving coverage):
   - `updateMarketingFeatures()` — 14 фич (1h)
   - `setHolidays()` — динамические строки (1h)
   - `setRubrics()` — autocomplete (1.5h)
   - `setSchedule()` — multi-mode (1h)
   - `setAddressComment()` — simple (15min)
   - `updateBasicFeatures()` — Валюта/Животные/Юр.инфо (30min)
   - `updateToggles()` — 3 toggles (30min)
   - **Total: ~6h → coverage 58% → ~78%**

3. **P3 backlog (если есть время):**
   - `setPhotoAltTags()` — fix selector `.MediaTile` (2-3h)
   - `categorizePhoto()` (2-3h)
   - `uploadVideo()` (1h)
   - `updateEvent()` / `updatePromotion()` (2h)
   - `updateAddress()` (3h)
   - **Total: ~12h → coverage → ~92%**

## Open gaps (post P2-1)

- ✅ `extractReviews()` — done
- ✅ `postReply()` — done
- ✅ LLM pipeline + brand voice — done
- ❌ `updateMarketingFeatures()` — P2 backlog
- ❌ `setHolidays()` — P2 backlog
- ❌ `setRubrics()` — P2 backlog
- ❌ `setSchedule()` — P2 backlog
- ❌ `setAddressComment()` — P2 backlog
- ❌ `updateBasicFeatures()` — P2 backlog
- ❌ `updateToggles()` — P2 backlog
- ❌ `setPhotoAltTags()` — P3 (selector `.MediaTile`)
- ❌ `categorizePhoto()` — P3
- ❌ `uploadVideo()` — P3
- ❌ `updateEvent()` / `updatePromotion()` — P3
- ❌ `updateAddress()` — P3
- ❌ `syncFAQ()` — bug (404 URL)

## Key paths

- Working dir: `C:\Users\varsm\OneDrive\Desktop\projects\yandexmap`
- Cookies: `cookies/yandex.json` (gitignored, valid as of 2026-08-03)
- Org: `YANDEX_ORG_ID=139964443366` (Клубика, НН, 1 review)
- LLM: `~/.graphify-minimax.env` (env: `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL`)
- Graph: `graphify-out/graph.json` (last update: P1, re-run after this session)

## What NOT to do

- Don't run `npx tsx scripts/run.ts` without reading `PROD_RUN_REPORT.md` — it's a LIVE cabinet cycle.
- Don't commit `data/review_drafts/*.json` to git — add to `.gitignore` (drafts contain PII)
- Don't enable `auto_send: true` in `data/brand_voice.json` for negative reviews — only `praise` is auto-safe.
- Don't use `MiniMax-M3` for bulk — use `MiniMax-M2.7-highspeed` (M3 = 3x cost, thinking overhead, truncation).

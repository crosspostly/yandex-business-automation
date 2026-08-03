# Handoff — yandexmap session 2026-08-03

## TL;DR

End-of-session closeout. Project state captured in `STATE.md`. Next session should pick up by implementing **P1 methods** from `CABINET_COVERAGE_MAP.md` §5.

## What changed this session

- `TECH_MAP.md`, `FUNCTION_CATALOG.md`, `VERIFICATION_REPORT.md`, `PROD_RUN_REPORT.md`, `GRAPHIFY_ANALYSIS.md`, `CABINET_COVERAGE_MAP.md`, `TEST_PLAN_NEW_METHODS.md` (7 новых doc deliverables)
- `data/cabinet_full_report.json`, `data/cabinet_deep_report.{json,md}` (3 scan artifacts)
- `scripts/_verify.ts` (sandbox harness, 14/14 PASS)
- `scripts/_scan_cabinet_deep.ts` (cabinet drill-down scanner)
- `scripts/_probe.ts` (quick smoke test)
- `data/exterior.jpg`, `data/exterior_geo.jpg`, `data/interior.jpg`, `data/interior_geo.jpg`, `data/promo.jpg`, `data/promo_geo.jpg`, `data/story.jpg` (regenerated media)
- `data/ultimate_pricelist.yml` (regenerated YML)
- `data/niche_config.json`, `data/pricelist.yml` (modified)
- `scripts/_diagnostics/` (archived 49 legacy scripts)
- `.gitignore` (added `graphify-out/`, `open-antigravity-patcher/`)
- `.planning/STATE.md`, `.planning/handoff.md`

## Next session — first 3 steps

1. **Implement `extractPromoWidgets()`** in `src/YandexBusinessClient.ts`.
   Read `data/cabinet_deep_report.json` → секция "Промоматериалы" → 5 полей (light/dark theme radio + 2 iframes + button).
   Test plan: `TEST_PLAN_NEW_METHODS.md` §extractPromoWidgets.

2. **Implement `extractMapEmbed()`** similarly.
   Read `CABINET_COVERAGE_MAP.md` §2.5 → embedHtml + hasConstructorLink.
   Test plan: same doc.

3. **Implement `setWebsite(url)`**.
   Field `Веб-сайт` at `/edit/`, H2 "Сайт и социальные сети".
   Test plan: same doc, §setWebsite.

## Open gaps from prior session

- `setWebsite()` — never automated (manually filled `https://clubika.ru/`)
- `categorizePhoto()` — photos land in "Без категории"
- `syncFAQ()` — `/edit/faq/` returns 404
- `setPhotoDescriptions()` — selector `.PhotoList-Item` outdated, finds 0 photos

## Key paths

- Working dir: `C:\Users\varsm\OneDrive\Desktop\projects\yandexmap`
- Cookies: `cookies/yandex.json` (gitignored, 23 cookies, valid as of 2026-08-03)
- Org: `YANDEX_ORG_ID=139964443366` (Клубика, НН)
- Graph: `graphify-out/graph.json` (616 nodes / 706 edges / 120 communities, $0.055). Updated via `graphify update .` (no API cost).

## What NOT to do

- Don't re-run `graphify extract` unless new code in `src/` — incremental updates via `graphify update .` are free.
- Don't run `npx tsx scripts/run.ts` without reading `PROD_RUN_REPORT.md` first — it's a LIVE cabinet cycle.
- Don't delete `scripts/_diagnostics/` — gitignored but preserved for reference.
- Don't change `OPENAI_MODEL` to `MiniMax-M3` for graphify — it truncates JSON. Use `MiniMax-M2.7-highspeed`.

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
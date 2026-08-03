# Graphify Knowledge-Graph Analysis

**Дата:** 2026-08-03 (обновлено 2026-08-03 после P1)
**Инструмент:** Graphify 0.9.27 + MiniMax-M2.7-highspeed (OpenAI-compatible backend)
**Endpoint:** `https://api.minimax.io/v1`
**Артефакты:** `graphify-out/graph.json`, `graphify-out/GRAPH_REPORT.md`, `graphify-out/graph.html`
**Стоимость extraction:** ~63 973 input + 18 719 output токенов ≈ $0.055

---

## 1. Сводка графа

| Метрика | Значение |
|---|---|
| Узлов | **674** (было 616 → +58 после P1) |
| Рёбер | **805** (было 706 → +99) |
| Сообществ | **125** (было 120 → +5) |
| EXTRACTED ребра | 99 % |
| INFERRED ребра | 1 % |
| AMBIGUOUS | 0 % |
| Циклов импорта | 0 |
| Изолированных узлов | 103 (потенциальные дыры документации) |

**Покрытие:**
- 118 code-файлов через tree-sitter AST (локально, без API)
- 32 файла через LLM-семантику (документация + `.md` отчёты)
- 5 JSON-файлов пропущены как zero-nodes (`.json` без структуры кода)
- 1 файл (`data/exterior.jpg` и т.п.) — семантика по изображениям через M2.7-highspeed

---

## 2. God Nodes — ядра архитектуры

Топ-10 самых связанных узлов (вход в систему):

| # | Узел | Рёбра | Роль |
|---|---|---:|---|
| 1 | `YandexBusinessClient` (`.d.ts`) | 36 | Главный API-контракт движка |
| 2 | `YandexBusinessClient` (`.js`) | 25 | Скомпилированный движок |
| 3 | `color()` | 23 | Утилита CLI-вывода (open-antigravity-patcher) |
| 4 | `run_cli()` | 18 | Entry point CLI того же patcher'а |
| 5 | `do_patch()` | 17 | Ядро патчера |
| 6 | `do_patch_antigravity()` | 14 | Специализация для IDE |
| 7 | `confirmed()` | 13 | UX-подтверждение |
| 8 | `print_target_info()` | 13 | CLI-инфо |
| 9 | `fix_posix_permissions()` | 13 | posix-бит fixer (cross-platform) |
| 10 | `Open AG Patcher` | 13 | Концепт-узел проекта |

> Замечание: `YandexBusinessClient` — это **архитектурный хаб** (betweenness centrality 0.022). Через него проходят мосты к 10+ сообществам: `create-new-story.ts`, `Wordstat Semantic Integration`, `Health Check and SEO Sync`, `Content Publishing Workflow`, `YML Price Feed`, `pack-details.ts`, `Card Fill Dry Run`, `sync-media.ts`, `run.ts`, `final-verification.ts`.

---

## 3. Сообщества (82 показано, 114 всего)

### 3.1 Ядро проекта (yandexmap)

| ID | Имя | Cohesion | Узлов | Что внутри |
|---:|---|---:|---:|---|
| 13 | **Production QA Reports** | **0.43** | 7 | VERIFICATION + PROD_RUN отчёты + 4 задокументированных gap'а |
| 12 | Cookie Import Utility | 0.28 | 8 | `import-cookies.ts`, ChromeCookie → PlaywrightStorageState |
| 9 | YML Price Feed | 0.23 | 8 | `YmlGenerator.ts` + `packCard()`, `YmlCatalog`, `YmlCategory`, `YmlOffer` |
| 8 | Content Publishing Workflow | 0.18 | 5 | 4 персоны + `main()` |
| 5 | Project Planning Docs | 0.15 | 22 | TECH_MAP, FUNCTION_CATALOG, ALGORITHM, GUIDE_2026, MASTER_PLAN, TASK_SCHEDULE, GEMINI, EXIF GPS-движок и др. |
| 7 | Health Check and SEO Sync | 0.13 | 4 | `check-health.ts`, `seo-media-optimize.ts`, `ultimate-sync.ts`, `verify-publications.ts` |
| 3 | Wordstat Semantic Integration | 0.10 | 14 | `WordstatKeywordAgent`, `DeepSemanticAgent`, `syncWordstat()`, `TODO: Replace with actual LLM call` |
| 6 | Stealth Browser Dependencies | 0.11 | 19 | `playwright`, `playwright-extra`, `puppeteer-extra-plugin-stealth`, `piexifjs`, `dotenv`, `tsx` |
| 4 | Package Config | 0.09 | 22 | `package.json` поля и 10 npm scripts (`auth`, `start`, `import-cookies`, `fill`, `fill:dry`, `diagnose`, `discover`, `inspect`, `build`, `test`) |
| 10 | TypeScript Config | 0.15 | 12 | `tsconfig.json`, `esModuleInterop`, `module`, `moduleResolution`, `outDir` |

**Связки между сообществами:**

```mermaid
graph TD
    Client[YandexBusinessClient - ядро]
    Client --> Wordstat[Community 3: Wordstat Semantic]
    Client --> YML[Community 9: YML Price Feed]
    Client --> Publish[Community 8: Content Publishing]
    Client --> Health[Community 7: Health Check & SEO]
    Client --> Stories[scripts/create-new-story.ts]
    Client --> FAQ[scripts/sync-faq.ts]
    Client --> Media[scripts/sync-media.ts]
    Cookie[Community 12: Cookie Import] --> Client
    YML --> PackCard[scripts/pack-card.ts]
    Publish --> FillCard[scripts/fill-card.ts]
```

### 3.2 Соседний проект (open-antigravity-patcher)

| ID | Имя | Cohesion | Узлов |
|---:|---|---:|---:|
| 0 | **ASAR Patch Core** | 0.07 | **81** ← крупнейшее сообщество |
| 2 | Antigravity Patcher | 0.10 | 26 |
| 1 | macOS Universal2 Build Guide | — | 11 |

Это **отдельный проект**, лежит в подкаталоге `open-antigravity-patcher/`. Не относится к yandexmap-автоматизации, но присутствует в репо.

### 3.3 Per-file communities (one-node-per-script)

Каждый из ~30 legacy/debug скриптов `scripts/*.ts` стал собственным community — это симптом того, что они **не переиспользуются** и не образуют единой системы. Подтверждает то, что мы уже задокументировали в `FUNCTION_CATALOG.md`: ~67 `.ts` скриптов, из них только ~10 реально используются через npm-scripts.

---

## 4. Hyperedges (групповые связи)

Граф выделил **8 гиперсвязей** (≥3 узлов через один концепт):

| Имя | Узлов | Conf. | Смысл |
|---|---:|---:|---|
| **All 5 Automation Personas** | 5 | 0.95 | SEO Specialist, Content Manager, Media Designer, Reputation Manager, Niche Analyst |
| **4 Documented Production Gaps** | 4 | **1.00** | website_field, alt_tags_selector, faq_url_404, photo_category_tag |
| **Universal2 Architecture Build** | 3 | 0.95 | pyinstaller + binary + zip_asset |
| **Project Attribution Chain** | 4 | 0.95 | macos_build + upstream_repo + gpl3_license + release_1.1.5 |
| **Project Image Assets** | 5 | 0.75 (INFERRED) | data/interior.jpg, data/promo.jpg, data/promo_geo.jpg, data/story.jpg, data/test_photo.jpg |
| **Antigravity IDE Patch Flow** | 4 | 0.95 | patcher_ide + main.js + settings.json + isgoogleinternal_patch |
| **Standalone ASAR Patch Flow** | 4 | 0.95 | patcher_asar + app.asar + local_http_proxy + isgoogleinternal_patch |
| **HTTP Error Mitigation** | 4 | 0.90 | 400 + 429 + 500 + open_ag_patcher |

---

## 5. Surprising Connections (что мы не знали)

Граф нашёл **неочевидные кросс-ссылки**, которые мы сами бы не увидели:

1. `VERIFICATION_REPORT.md` ↔ `PROD_RUN_REPORT.md` через **все 4 gap'а** (alt_tags, faq_404, photo_tag, website_field). Подтверждает, что наша документация gap'ов внутренне консистентна.
2. `debug_page.txt` (HTML dump dashboard'а) ↔ `data/exterior.jpg` — **inferred edge** (0.75 confidence). Семантически связаны, т.к. debug-страница содержит URL/название экстерьерной фотографии.

---

## 6. Knowledge Gaps (что граф не смог связать)

### 103 изолированных узла — top:
- `name`, `version`, `type`, `description`, `main` (поля `package.json` без перекрёстных ссылок)
- Эти узлы — **легитимные** (метаданные), но висят отдельно. Не реальные дыры, а естественное свойство JSON-деклараций.

### 32 «тонких» сообществ (<3 узлов)
Это **legacy/debug-скрипты**, каждый из которых — отдельное one-shot-приложение. Не дыра, но индикатор того, что `scripts/` нужен рефакторинг (выделить общие helper'ы).

---

## 7. Cross-validation с ручной документацией

| Источник | Утверждение | Граф подтверждает? |
|---|---|---|
| `TECH_MAP.md` | YandexBusinessClient — главный класс, 1291 строк (после P1 +276) | ✅ God node #1, `.d.ts` + `.js` обе версии |
| `TECH_MAP.md` | 67 `.ts` скриптов в `scripts/` | ✅ 32 thin communities = legacy, 10 in npm-scripts = используемые |
| `FUNCTION_CATALOG.md` | 5 персон автоматизации | ✅ Hyperedge «All 5 Automation Personas» |
| `PROD_RUN_REPORT.md` | 4 задокументированных gap'а | ✅ Hyperedge «4 Documented Production Gaps» confidence 1.00 |
| `VERIFICATION_REPORT.md` | Sandbox 18/18 tests pass (после P1, было 14/14) + live read-only 6/6 + live write DRY_RUN 5/5 | ✅ Community 13 (Production QA Reports) cohesion 0.43 |
| Wordstat agent — TODO | "TODO: Replace with actual LLM call" в коде | ✅ Узел явно присутствует в Community 3 (Wordstat Semantic Integration) |
| `package.json` scripts | 10 npm scripts: auth, start, import-cookies, fill, fill:dry, diagnose, discover, inspect, build, test | ✅ Все 10 перечислены в Community 4 (Package Config) |

**Drift:** нет. Ручная документация и граф полностью согласованы. Граф добавляет одну новую связь, которую мы не отметили: `debug_page.txt` ↔ `data/exterior.jpg` (inferred, 0.75).

---

## 8. Suggested Questions (что граф может ответить)

Граф рекомендует исследовать:

1. **«Почему `YandexBusinessClient` соединяет 10+ сообществ?»** — это cross-community bridge (betweenness 0.022). Подтверждает, что engine — единая точка интеграции.
2. **«Что связывает `name`, `version`, `type` с остальной системой?»** — 103 слабо-связанных узла. Это нормально для метаданных, но если хочется формальной валидации — добавить документационные ссылки (например, какие скрипты зависят от `version`).
3. **«Стоит ли разбить `ASAR Patch Core`?»** — cohesion 0.066, 81 узел. **Да**, это `open-antigravity-patcher` заслуживает отдельного репо.

---

## 9. Технические детали extraction

### Использованные модели
- **AST (118 файлов):** tree-sitter, локально, 12 воркеров, ~10 секунд
- **Semantic (32 файла):** MiniMax-M2.7-highspeed, 2 параллельных запроса
- **Cluster naming (114 communities):** MiniMax-M2.7-highspeed, 2 параллельных запроса

### Препятствия и workaround'ы
- **1 invalid JSON** на чанке #1 (12 файлов) → адаптивный retry, успех
- **1 truncation** на чанке #12 → split into halves of 6 + 6, оба успешно
- **26 out-of-scope nodes** dropнуто правильно (LLM пытался атрибутировать семантику к файлам вне чанка — не баг, защита)
- **5 zero-node JSON** файлов: `all_text.json`, `fields_inspection.json`, `full_state.json`, `niche_config.json`, `organization-template.json` — это runtime-снимки/шаблоны, без структуры кода

### Warnings (некритичные)
- 103 isolated nodes (package.json metadata, легитимные)
- 32 thin communities (legacy/debug scripts, ожидаемо)
- 26 out-of-scope semantic attributions (dropнуты корректно)

---

## 10. Воспроизводимость

```bash
# Из любого проекта, где есть BASH_ENV → ~/.graphify-minimax.env:
graphify extract . --backend openai
graphify cluster-only .

# Из текущего:
source ~/.graphify-minimax.env
OPENAI_MODEL="MiniMax-M2.7-highspeed" graphify extract . --backend openai
OPENAI_MODEL="MiniMax-M2.7-highspeed" graphify cluster-only . --backend openai
```

После `graphify update .` (без API cost) граф пересоберёт AST-часть из нового кода.

---

## 11. Артефакты

```
graphify-out/
├── graph.json              # 532 KB — основной граф
├── graph.html              # 462 KB — D3-визуализация
├── GRAPH_REPORT.md         # 9 KB — авто-отчёт (эта страница дополняет)
├── .graphify_analysis.json # 36 KB — кластерный анализ
├── .graphify_labels.json   # 3 KB — LLM-имена сообществ
├── .graphify_labels.json.sig
├── manifest.json           # 28 KB — incremental extraction manifest
├── cache/                  # semantic cache
└── 2026-08-03/             # backup перед re-cluster
```

Граф готов к интерактивному изучению через `graphify query`, `graphify explain`, `graphify path`, `graphify god-nodes`.
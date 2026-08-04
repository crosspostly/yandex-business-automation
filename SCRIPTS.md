# SCRIPTS.md — каталог скриптов проекта

**Каталог:** все 105 файлов в `scripts/`, сгруппированные по назначению. Помогает найти «что запустить» без чтения каждого `.ts`.

## 0. Запуск из package.json (npm scripts)

| npm script | Что делает |
|---|---|
| `npm start` | `scripts/run.ts` — обновляет базовую информацию организации из `data/organization.json` |
| `npm run auth` | `scripts/auth.ts` — первичная авторизация через Playwright (один раз, для свежего `cookies/yandex.json`) |
| `npm run import-cookies` | `scripts/import-cookies.ts` — импорт cookies из браузерного профиля в `cookies/yandex.json` |
| `npm run fill` | `scripts/fill-card.ts` — мастер-скрипт, заполняет карточку из `data/organization.json` |
| `npm run fill:dry` | `scripts/fill-card.ts --dry-run` — то же, без записи в cabinet |
| `npm run diagnose` | `scripts/diagnose.ts` — sanity-check состояния кабинета |
| `npm run discover` | `scripts/discover.ts` — скан полей и кнопок на `/edit/` |
| `npm run inspect` | `scripts/inspect-card.ts` — извлекает текущие значения полей карточки |
| `npm run build` | `tsc` — компилирует `src/` в `dist/` (production build) |

---

## 1. Production orchestration (главные скрипты бизнес-логики)

Эти скрипты выполняют реальные действия в кабинете. Перед запуском в production — обязательно проверь в dry-run.

| Скрипт | Назначение | Кто отвечает |
|---|---|---|
| `run.ts` | Базовый entrypoint: читает `data/organization.json`, вызывает `updateBasicInfo`. Самый простой pipeline. | Developer |
| `fill-card.ts` | **Мастер-скрипт**: заполняет карточку из `data/organization.json` (включая рубрики, соц.сети, расписание, описание). Поддерживает `--dry-run`. | Developer / SEO |
| `auto-respond-reviews.ts` | **Авто-ответы на отзывы** (production feature). Pipeline: extract → classify → LLM-generate → post. Modes: `--dry-run` (default), `--send-approved`, `--use-llm`, `--use-fast-comments`, `--max N`, `--rate-limit MS`. | Reputation Manager |
| `upload-and-seo-media.ts` | **Media Designer**: загружает фото + проставляет ALT-теги (SEO) + инжектит GPS EXIF координаты Клубики (56.294876, 43.998914). | Media Designer |
| `ultimate-sync.ts` | **Ультимативный sync**: YML-прайс + Photo ALT + Photos upload + Features. Полный пайплайн для ежедневного использования. | Developer |
| `ultimate-sync-v2.ts` | V2 ультимативного sync (исправления/улучшения от v1). | Developer |
| `sync-media.ts` | Только медиа: фото + описания + категории. | Media Designer |
| `sync-faq.ts` | FAQ через UI (`syncFAQ`). | Content Manager |
| `seo-media-optimize.ts` | SEO-оптимизация: keyword injection в ALT/description/title. | SEO Specialist |
| `update-direction-story.ts` | Обновить шаблонную историю «Как к вам пройти». | Content Manager |
| `create-new-story.ts` | Создать новую историю (вручную указывается файл с конфигом). | Content Manager |
| `pack-card.ts` | Полная упаковка карточки: установить все базовые поля, фотографии, фичи. | Developer |
| `pack-details.ts` | Упаковка деталей: phone, email, website, socials. | Developer |
| `verify-and-fix-v2.ts` | Верифицирует что поля установлены, и фиксит если нет. | Developer |
| `verify-publications.ts` | Верифицирует что публикации созданы успешно. | Developer |
| `fix-and-verify.ts` | Исправляет + верифицирует. | Developer |
| `final-verification.ts` | Финальная верификация всех полей карточки. | Developer |
| `final-report.ts` | Генерирует финальный отчёт о состоянии. | Developer |
| `wordstat-sync-v2.ts` | Синхронизация ключевых слов из Яндекс.Вордстат → Google Sheets. | SEO Specialist |

---

## 2. Test / Verify (production-test, sandbox)

**Сначала запускай sandbox (без браузера), потом live dry-run.**

### 2.1 Sandbox (без cabinet, без сети)
| Скрипт | Что проверяет |
|---|---|
| `_verify.ts` | Полный sandbox: 18 проверок — модуль загружается, `injectGeoTags` пишет GPS EXIF, `setWebsite` валидирует URL, `setShortName` обрезает до 25 символов, `updateAccessibility` переводит friendly keys в feature-name, `YmlGenerator` валиден, env vars на месте. |
| `_verify_p1.ts` | Sandbox P1-методов (валидация, трансляция). |
| `_verify_p1_write.ts` | Sandbox записи P1-методов (без браузера). |

### 2.2 Live DRY_RUN (в cabinet, без записи)
| Скрипт | Что проверяет |
|---|---|
| `_verify_p2_methods.ts` | Все P2-методы в dry-run: `setWebsite`, `setAddressComment`, `setRubrics`, `setHolidays`, `setI18nName`, `setShortName`, `setCurrency`, `updateMarketingFeatures`, `updateAccessibility`. |
| `_verify_p2_methods_live.ts` | То же, но в live-режиме (требует валидных cookies). |
| `_verify_p2_reviews.ts` | Reviews flow в dry-run: `extractReviews`, `postReply`, `editReply`, `getReplyText`. |
| `_verify_p2_reviews_live.ts` | То же, live. |
| `_verify_p2_prod.ts` | Production-верификация P2 пайплайна (комбинирует методы). |
| `_verify_edit_reply.ts` | **Ключевой тест**: postReply + editReply + getReplyText — 6/6 passed в проде 2026-08-04. |

### 2.3 Production-test (запись в cabinet, ⚠️ осторожно)
| Скрипт | Что делает |
|---|---|
| `_prod_test_post.ts` | **Реальный production-тест**: создаёт пост в Клубике, читает обратно. Использовать на тестовых организациях! |
| `_prod_test_edit.ts` | **Реальный production-тест**: редактирует существующий пост. |
| `_test_fast_comment_strategy.ts` | Тестирует стратегию выбора FastComments (бесплатные шаблоны). |
| `_test_llm_pipeline.ts` | Тестирует LLM-пайплайн классификации отзывов. |

---

## 3. Cabinet scan / inspect (одноразовые, для разведки)

Эти скрипты выполняют разовый скан кабинета и пишут артефакты в `data/`. **После использования — не нужны**.

| Скрипт | Что делает |
|---|---|
| `inspect-card.ts` | Извлекает текущие значения полей карточки → JSON. |
| `inspect-cabinet.ts` | Извлекает структуру всего кабинета (sidebar + секции). |
| `inspect-features.ts` | Извлекает список всех фич «Особенности и реквизиты». |
| `inspect-fields.ts` | Извлекает все видимые поля в cabinet. |
| `extract-features.ts` | Экспортирует фичи в отдельный JSON/YML. |
| `map-state.ts` | Снимок состояния страницы (поля + кнопки + заголовки). |
| `map-menu.ts` | Карта sidebar menu. |
| `map-advanced.ts` | Расширенная карта кабинета (drill-down в модалки). |
| `probe-main.ts` | Drill-down по `/edit/main`. |
| `probe-pages.ts` | Probe всех страниц cabinet. |
| `probe-posts.ts` | Drill-down публикаций. |
| `probe-sections.ts` | Drill-down по секциям `/edit/`. |
| `probe-sidebar.ts` | Полный скан sidebar + URL всех ссылок. |
| `probe-urls.ts` | Проверяет какие URL существуют в cabinet. |
| `discover.ts` | Находит все input/textarea в `/edit/`. |
| `find-*`, `dump-*`, `debug-*`, `click-*`, `check-*` | Узкоспециализированные утилиты для отладки конкретных полей (всего ~30 штук). |
| `diagnose.ts` | Sanity-check: cookies, orgId, доступность cabinet. |
| `force-save.ts` | Принудительный save (для отладки). |
| `brute-force-save.ts` | Брутфорс-сохранение (если обычный save не работает). |

---

## 4. Cabinet scan — диагностика в `scripts/_diagnostics/`

49 файлов одноразовой диагностики (drill-down по конкретным проблемам). **Архивировано**, не использовать в production.

Подпапки:
- `_alt-only.ts`, `_cat3.ts`, `_categorize*.ts` — drill-down по категориям фото
- `_check-reviews.ts` — snapshot отзывов для отладки
- `_commit-*.ts` — точечные коммиты значений
- `_diag-photos.ts` — диагностика фото
- `_find-faq.ts`, `_grep-faq.ts` — поиск FAQ URL
- `_fix-website.ts` — починка вебсайта
- `_probe-*.ts` — точечные probe'ы
- `_recategorize.ts`, `_recount.ts` — перекатегоризация/пересчёт

Все эти скрипты имеют `// @ts-ignore` или TS-ошибки — **это нормально**. Они писались одноразово под конкретный drill-down и не должны компилироваться.

---

## 5. Asset generation (генерация данных)

| Скрипт | Что делает |
|---|---|
| `generate-assets.ts` | Генерация медиа-ассетов (фото, видео) через LLM. |
| `generate-assets-all.ts` | Все ассеты сразу. |
| `generate-brand-voice.ts` | Генерация brand voice для LLM-агента (стиль ответов на отзывы). |
| `niche-analyst.ts` | Анализ ниши + LSI-слова через Wordstat. |

---

## 6. Setup / Auth

| Скрипт | Что делает |
|---|---|
| `auth.ts` | Первичная авторизация: Playwright открывает passport.yandex.ru, ждёт ручного ввода (или использует сохранённые cookies), пишет `cookies/yandex.json`. **Один раз** при свежем проекте. |
| `import-cookies.ts` | Импорт cookies из браузерного профиля (exportcookies extension → JSON). |
| `setup-socks-proxy.sh` | (Legacy) Bash-скрипт для настройки SOCKS-прокси. |

---

## 7. Compiled artifacts (не трогать!)

Эти файлы `.d.ts`, `.d.ts.map`, `.js`, `.js.map` — **артефакты TypeScript-компиляции**. Появляются при `npm run build`. **НЕ редактировать вручную** — будут перезаписаны.

- `auth.d.ts`, `auth.d.ts.map`, `auth.js`, `auth.js.map`
- `run.d.ts`, `run.d.ts.map`, `run.js`, `run.js.map`

---

## 8. Какой скрипт запускать в какой ситуации

| Задача | Команда |
|---|---|
| **Заполнить карточку с нуля** | `npm run fill:dry` (сначала dry-run) → `npm run fill` (production) |
| **Обновить только базовую инфу** | `npm start` |
| **Ответить на отзывы (auto)** | `npx tsx scripts/auto-respond-reviews.ts --dry-run` → `--send-approved --max 5` |
| **Загрузить фото + SEO** | `npx tsx scripts/upload-and-seo-media.ts` |
| **Полный sync (YML + фото + фичи)** | `npx tsx scripts/ultimate-sync-v2.ts` |
| **Изменить FAQ** | `npx tsx scripts/sync-faq.ts` |
| **Создать историю** | `npx tsx scripts/create-new-story.ts` |
| **Обновить историю «Как пройти»** | `npx tsx scripts/update-direction-story.ts` |
| **Тест: проверить всё работает** | `npx tsx scripts/_verify.ts` (sandbox) + `npx tsx scripts/_verify_edit_reply.ts` (live prod) |
| **Свежая авторизация** | `npm run auth` |

---

## 9. Что НЕ запускать

- `scripts/_diagnostics/*` — одноразовая диагностика, не для production
- `force-save.ts`, `brute-force-save.ts` — отладка, ломает логику
- Любой скрипт с префиксом `debug-`, `dump-`, `inspect-`, `probe-`, `find-`, `discover-`, `map-` — разовый скан, не идемпотентный
- `scripts/_prod_test_*.ts` — реальная запись в cabinet! Только на тестовых orgId.

---

## 10. Жизненный цикл скрипта

```
1. Разведка    → probe-* / inspect-* / discover-* / map-*
2. Dry-run     → npm run fill:dry / _verify_p2_methods.ts
3. Production  → npm run fill / _prod_test_post.ts
4. Verify      → final-verification.ts / verify-publications.ts
5. Фиксация    → fix-and-verify.ts / verify-and-fix-v2.ts
```

Все production-скрипты пишут аудит-лог в `data/audit.log.jsonl` (если включено через env `AUDIT_LOG=1`).
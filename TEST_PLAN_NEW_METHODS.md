# TEST_PLAN addendum — новые методы из CABINET_COVERAGE_MAP.md

Дата: 2026-08-03. Применим после реализации методов из §5 CABINET_COVERAGE_MAP.

## Базовый test harness

Все новые методы пишутся по одному шаблону:

```ts
async newMethod(...args) {
  // 1. DRY_RUN guard
  if (this.dryRun) { console.log('[DRY] newMethod skipped'); return; }

  // 2. Navigation (если требуется)
  await this.page.goto(`https://yandex.ru/sprav/${this.orgId}/p/edit/SECTION/`);

  // 3. Find field by label
  const field = await this.findFieldByLabel('Метка поля', ['input[type=text]', 'textarea']);

  // 4. Set value
  await field.fill(value);

  // 5. Click save
  await this.page.click('button:has-text("Сохранить")');

  // 6. Read-back verification (критично!)
  await this.page.waitForTimeout(2000);
  const actual = await field.inputValue();
  assert(actual === value, `Expected "${value}", got "${actual}"`);
}
```

## Тест-планы по методам

### `extractPromoWidgets()` — промо-материалы
| Шаг | Проверка |
|---|---|
| Sandbox | парсит `cabinet_deep_report.json` секции "Промоматериалы", проверяет что есть 5 полей |
| DRY_RUN | метод возвращает объект `{ lightEmbed: string, darkEmbed: string, theme: 'light'\|'dark' }` |
| Read-back | значение `lightEmbed` совпадает со строкой в textarea |
| Live | после вызова ничего не меняется (read-only), скриншот promo/ не отличается |

### `extractMapEmbed()` — карта на сайт
| Шаг | Проверка |
|---|---|
| Sandbox | парсит JSON секции "Карта на сайт", проверяет кнопки `Скопировать`, `Перейти в Конструктор карт` |
| DRY_RUN | возвращает `{ embedHtml: string, hasConstructorLink: boolean }` |
| Read-back | embed содержит `yandex.ru/sprav/widget/map/` или аналогичный URL |
| Live | read-only, не ломает страницу |

### `setWebsite(url: string)` — Веб-сайт
| Шаг | Проверка |
|---|---|
| Sandbox | известен селектор `.InfoUrls-ModalItem_type_site` (нужно верифицировать) |
| DRY_RUN | выводит в лог `[DRY] would set website to: ${url}` |
| Read-back | после `Сохранить изменения`, переход на `/edit/`, поле "Веб-сайт" содержит `url` |
| Валидация | URL начинается с `http://` или `https://` (Yandex требует) |
| Negative | невалидный URL → console.error, нет записи |

### `updateAccessibility(map: Record<string, 'yes'\|'no'\|'partial'>)`
| Шаг | Проверка |
|---|---|
| Sandbox | проверить что 7 радио-кнопок доступны (значения 3501618482/3 и т.п.) |
| DRY_RUN | логирует intent для каждой фичи |
| Read-back | после сохранения, GET на `/edit/` показывает правильные radio |
| Маппинг | `парковка → id=3501618482/3`, `вход → 3502132401/2/3`, и т.д. — нужно уточнить по скану |

### `setI18nName(map: { en?, be?, kk?, tr?, uz?, ar?, he? })`
| Шаг | Проверка |
|---|---|
| Sandbox | flat-поля, простые input[type=text] |
| DRY_RUN | показывает план |
| Read-back | каждое поле сохраняется отдельно |
| Unicode | арабский/иврит не ломаются (проверить `page.fill()` с RTL) |

### `categorizePhoto(photoId: string, category: 'interior'|'exterior'|...)`
| Шаг | Проверка |
|---|---|
| **Pre-step** | drill-down по фото-карточке (открыть первое фото, посмотреть dropdown категории) |
| Sandbox | парсит cabinet_deep_report.json секции "Фото", проверяет кнопки "Загрузить фото/видео" |
| DRY_RUN | логирует что фото X будет в категории Y |
| Read-back | после перезагрузки фильтр по категории показывает фото |
| Negative | несуществующий category → throw, нет изменений |

### `getRatingHistory()` — аналитика (опционально)
| Шаг | Проверка |
|---|---|
| Sandbox | парсит секцию "Рейтинг компании" (1 field, 3 buttons — почти пусто) |
| Live | если есть canvas/chart — делает screenshot + OCR (или читает underlying data) |
| Fallback | если только визуализация — вернуть null + скриншот |

## Smoke-test runner

Добавить в `scripts/_verify.ts` секцию `coverage`:

```ts
// _verify.ts (дополнение)
const COVERAGE_REQUIREMENTS = {
  extractPromoWidgets: { fields: ['lightEmbed', 'darkEmbed'], minChars: 50 },
  extractMapEmbed: { fields: ['embedHtml'], minChars: 30 },
  setWebsite: { fields: ['Веб-сайт'], urlPattern: /^https?:\/\// },
  updateAccessibility: { radioCount: 7 },
  setI18nName: { fieldsCount: 7 },
  categorizePhoto: { categories: ['interior', 'exterior', 'entrance', 'products', 'team', 'other'] },
};
```

## Чеклист перед live-циклом

- [ ] sandbox-проверка парсинга cabinet_deep_report.json — все требуемые поля присутствуют
- [ ] DRY_RUN без ошибок
- [ ] все новые методы экспортированы из `YandexBusinessClient.ts`
- [ ] `scripts/run.ts` (или новый orchestration-скрипт) вызывает методы в правильном порядке
- [ ] `scripts/_verify.ts` обновлён, 14/14 → 20/20 (или больше) tests pass
- [ ] TS-компиляция чистая (без warning)
- [ ] скриншоты до/после каждого метода

## Live-цикл после approval

1. `npx tsx scripts/sync-all.ts` (или текущий run-скрипт) с новыми методами
2. Проверить `data/FINAL_PROOF.png`
3. Обновить `PROD_RUN_REPORT.md` — добавить секцию "Промоматериалы" и "Карта на сайт" с PASS
4. Если gap'ы закрыты — должно быть 11/11 разделов PASS (Доставка не в скоупе для digital-агентства)
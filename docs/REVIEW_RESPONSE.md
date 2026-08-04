# Auto-Response to Reviews — Business Pipeline

**Status:** Production-ready (LLM + FastComment validated against real cabinet)
**Last updated:** 2026-08-03c (added FastComment mode)
**Org (test):** `139964443366` Клубика, НН
**Models:** `MiniMax-M2.7-highspeed` (bulk) → `MiniMax-M3` (complex negative)

---

## 1. Бизнес-задача

Предлагаем клиентам (бизнесу с карточкой в Яндекс Бизнесе) услугу:
**автоматические ответы на отзывы в их тональности бренда, с human-approve для негатива**.

Раньше: примитивный `respondToReviews(template)` — один шаблон, без понимания отзыва, без брендового голоса, **с багом `Math.min(count, 1)`**.

Сейчас: 3-стадийный pipeline — **классификация → генерация → валидация**, с human-in-the-loop для спорных случаев.

---

## 2. Архитектура

```
┌──────────────────────────────────────────────────────────┐
│ 1. extractReviews()                                     │
│    Кабинет /edit/reviews/  →  массив RawReview          │
│    Селекторы: .Review, .Review-Text, .Review-UserName,  │
│               .Review-Date, .BusinessResponse           │
└────────────────┬─────────────────────────────────────────┘
                 │
                 ▼
┌──────────────────────────────────────────────────────────┐
│ 2. ReviewAnalyzer.analyzeHeuristic()                     │
│    sentiment / type / topics / strategy                 │
│    token-based keyword match (без substring-ловушек)     │
│    LLM fallback для неоднозначных (--use-llm)           │
└────────────────┬─────────────────────────────────────────┘
                 │
                 ▼
┌──────────────────────────────────────────────────────────┐
│ 3. ReviewResponseGenerator.generate()                   │
│    prompt: brand_voice.json + few-shot examples         │
│    модель: M2.7-highspeed (или M3 для negative < 0.4)   │
│    post-process: <think> strip + length truncate + sig  │
│    validate: length / banned / signature                │
│    retry: 3 попытки со строгим промптом                 │
└────────────────┬─────────────────────────────────────────┘
                 │
                 ▼
┌──────────────────────────────────────────────────────────┐
│ 4. Решение:                                             │
│    - praise + passed validation  → auto_send            │
│    - negative / mixed            → human_review          │
│    - spam                        → mark_spam             │
│    Все черновики → data/review_drafts/{id}.json          │
└──────────────────────────────────────────────────────────┘
```

---

## 3. Компоненты

| Файл | Назначение |
|---|---|
| `src/ReviewAnalyzer.ts` | Эвристика + LLM-классификатор (sentiment/type/topics) |
| `src/ReviewResponseGenerator.ts` | LLM-генератор + validation + post-processing |
| `src/YandexBusinessClient.ts` | `extractReviews()`, `postReply()` — низкоуровневый I/O |
| `scripts/auto-respond-reviews.ts` | Orchestrator (analyze → generate → decide → post) |
| `data/brand_voice.json` | Тональность бренда, запрещённые фразы, стратегии по типам |
| `data/review_examples.json` | Few-shot примеры (2-3 на каждый тип) |
| `data/review_drafts/` | Черновики для human review (создаётся автоматически) |
| `scripts/_verify_p2_reviews.ts` | 37 sandbox-тестов (pure logic, no network) |
| `scripts/_verify_p2_reviews_live.ts` | 8 live DRY_RUN-тестов против реального кабинета |
| `scripts/_test_llm_pipeline.ts` | End-to-end LLM демо-тест |

---

## 4. Конфигурация бренда (`data/brand_voice.json`)

```json
{
  "name": "Клубика",
  "voice_summary": "Дружелюбно-экспертный голос локального комьюнити",
  "voice_attributes": ["эмпатичный", "конкретный", "благодарный"],
  "forbidden_phrases": ["уникальное предложение", "гарантируем 100%", ...],
  "preferred_phrases": ["Благодарим", "Поможем разобраться", ...],
  "signature": "— Команда Клубики",
  "response_strategy": {
    "praise":   { "goal": "Подтвердить, укрепить", "structure": "..." },
    "negative": { "goal": "Признать, дать канал связи", "structure": "..." },
    ...
  },
  "llm_settings": {
    "model_default": "MiniMax-M2.7-highspeed",
    "model_complex": "MiniMax-M3",
    "temperature": 0.4,
    "max_retries": 2,
    "validation": { "min_length": 60, "max_length": 400, "signature_required": true }
  },
  "human_in_the_loop": {
    "auto_send": false,
    "auto_send_for": ["praise"],
    "approval_required_for": ["negative", "constructive_criticism"]
  }
}
```

**Как адаптировать под нового клиента:**
1. Скопировать `data/brand_voice.json` → `data/brand_voice_<client>.json`
2. Заполнить: name, niche, voice_summary, voice_attributes, signature
3. Обновить forbidden_phrases и preferred_phrases под голос клиента
4. Обновить response_strategy под специфику бизнеса
5. Провести 2-3 калибровочных прогона, обновить `data/review_examples.json`

---

## 5. Real-world valid селекторы (verified 2026-08-03)

Получены в `data/_scan_deep2_reviews.html` путём live-скана кабинета:

| Селектор | Что |
|---|---|
| `.Review` | карточка отзыва (с модификатором `_unread`) |
| `.Review-Text` | тело отзыва |
| `.Review-UserName` | имя автора |
| `.Review-Date` | дата |
| `.Review-Header`, `.Review-Icons`, `.Review-Info` | структура |
| `.Review-Icon_type_complaint` | «Пожаловаться» |
| `.Review-Icon_type_read` | «Прочитано» |
| `.BusinessResponse` / `.Review-BusinessResponse` | существующий ответ (presence = skip) |
| `.BusinessResponseDraft-Textarea` | поле для нового ответа |
| `.BusinessResponseDraft-SendButton` | кнопка отправки |
| `.ReviewsPage-HeadingReviewsCount` | счётчик отзывов |
| `.ReviewsPage-ReviewsList` | контейнер списка |

⚠️ **Устаревший селектор `.ReviewItem`** (в первоначальном `respondToReviews`) **не существует** в текущем кабинете. Это была главная причина, почему старая функция не работала.

---

## 6. Как использовать

### 6.1. Dry-run (анализ + генерация, без отправки)

```bash
source ~/.graphify-minimax.env
npx tsx scripts/auto-respond-reviews.ts --dry-run
```

Поведение:
- extractReviews()
- analyze + generate каждый unreplied
- сохраняет черновики в `data/review_drafts/{id}.json`
- печатает summary в `data/auto_respond_summary.json`
- **не отправляет ничего**

### 6.2. Live (отправка одобренных)

```bash
npx tsx scripts/auto-respond-reviews.ts --send-approved
```

⚠️ **Только после** проверки черновиков в `data/review_drafts/`!
Сейчас auto-send разрешён только для типа `praise`. Негатив и mixed — только human review.

### 6.3. С LLM-классификацией (для неоднозначных)

```bash
npx tsx scripts/auto-respond-reviews.ts --dry-run --use-llm
```

Использует LLM (M2.7-highspeed, 200 max_tokens) для отзывов с `confidence < 0.5`.
Стоимость: ~$0.0001 за классификацию.

### 6.4. Ограничить количество

```bash
npx tsx scripts/auto-respond-reviews.ts --dry-run --max 5
```

### 6.5. End-to-end демо-тест

```bash
npx tsx scripts/_test_llm_pipeline.ts
```

Показывает heuristic + LLM генерацию для каждого отзыва (включая уже отвеченные — для демо).

### 6.6. Free-tier режим: `--use-fast-comments` (NEW 2026-08-03c)

**Проблема:** LLM-генерация стоит денег (~$0.0004/отзыв). На бесплатном тарифе Яндекса (5 ответов/неделю) хочется сэкономить.

**Решение:** Яндекс рендерит **3 готовых варианта ответа** в `.FastComments-Comment` (внутри `.BusinessResponseDraft`). Это **предустановленные формулировки** от Яндекса, подобранные под тип отзыва. Клик на любой → Яндекс сам заполняет textarea и активирует кнопку отправки.

**Ключевая деталь:** Яндекс **динамически варьирует** набор FastComments при каждом рендере страницы (3 запуска → 3 разных набора на тех же индексах). Поэтому **ищем по индексу (0/1/2)**, не по точному тексту.

**Стратегия выбора:**

| Тип / sentiment | Index | Логика |
|---|---|---|
| `negative`, `constructive_criticism`, `question` | **0** (первый) | Самый мягкий/безопасный |
| `praise`, `positive` | **N-1** (последний) | Самый энтузиазмный |
| `neutral` | **1** (средний) | Сбалансированный |

**Команды:**

```bash
# Dry-run с FastComment (без затрат на LLM)
npx tsx scripts/auto-respond-reviews.ts --dry-run --use-fast-comments

# Реальная отправка (расходует бесплатную квоту 5/неделю)
npx tsx scripts/auto-respond-reviews.ts --send-approved --use-fast-comments
```

**Реальные FastComments для Клубики (run #3):**
```
[0] "Благодарим за ваш отзыв"
[1] "Спасибо, мы старались"
[2] "Спасибо за приятный отклик"
```

**Методы в `YandexBusinessClient`:**
- `extractFastComments(reviewIndex)` — read-only, возвращает массив 0-3 строк
- `postFastComment(reviewIndex, commentIndex)` — write, клик + send

**Когда использовать `--use-fast-comments` vs `--use-llm`:**
- `use-fast-comments`: бесплатная квота, быстро, официальные формулировки Яндекса. Подходит для neutral/positive отзывов.
- `use-llm`: кастомный brand voice, специфическая интонация клиента. Подходит для premium-клиентов с настроенным `brand_voice.json`.
- Можно комбинировать: first-pass `--use-fast-comments` для 5 бесплатных, fallback на `--use-llm` для остальных.

---

## 7. Тестирование

### Sandbox (37 тестов, pure logic, no network, no LLM)

```bash
npx tsx scripts/_verify_p2_reviews.ts
```

Покрывает:
- Heuristic classification: praise / negative / mixed / question / spam / neutral
- Brand voice loading
- Validation: good / banned / no-signature / too-short / too-long
- System prompt construction (бренд, signature, length, strategy, без forbidden_phrases)
- User prompt: few-shot injection, review + rating

### Live DRY_RUN (8 тестов, real cabinet)

```bash
npx tsx scripts/_verify_p2_reviews_live.ts
```

Покрывает:
- `extractReviews()` корректно работает (включая 0 отзывов)
- `postReply(dryRun)` не имеет side-effects
- Legacy `respondToReviews` (исправленный) корректно итерирует все

### End-to-end LLM (1 реальный отзыв Клубики)

```bash
source ~/.graphify-minimax.env
npx tsx scripts/_test_llm_pipeline.ts
```

Результат на текущий момент (2026-08-03, отзыв: "были! классно! хвалим!"):
- heuristic: type=praise, strategy=auto_send_praise ✓
- LLM (M2.7-highspeed, 1 попытка): "Спасибо, что были! Рады, что всё понравилось. Ждём вас снова — будет ещё лучше. — Команда Клубики" ✓
- validation: passed=true, length=85, no banned phrases, has signature ✓

---

## 8. Edge cases и известные ограничения

### 8.1. M2.7-highspeed генерирует thinking blocks
Первые прогоны показали, что модель включает `<think>...</think>` прямо в output.
**Решение:** post-processing в `ReviewResponseGenerator.postProcess()` — strip regex.

### 8.2. M2.7-highspeed превышает max_length
Модель генерирует 500-1000 символов при лимите 400.
**Решение:** post-processing обрезает до max_length - signature.length, удаляя хвост по последнему пробелу.

### 8.3. LLM регургитирует forbidden phrases
Если дать модели список «не используй X, Y, Z» в system prompt — она вставляет их в ответ.
**Решение:** forbidden_phrases НЕ передаются в LLM, проверяются только в validation.

### 8.4. Rating не парсится
В текущем кабинете `.Review-Date` показывает «03 августа 2026», но `[class*="Rating"]` элемент не имеет ни aria-label, ни заполненных SVG-звёзд (видимо Яндекс использует иконки в background-image).
**Workaround:** пока rating остаётся undefined для большинства отзывов; sentiment выводится из text + rating. LLM может определить rating из текста ("отлично" → 5).

### 8.5. 0 отзывов у Клубики
На момент сессии 2026-08-03 у Клубики 1 отзыв (от владельца, для теста). Реальный production-rollout ждёт органических отзывов или использует другой org для калибровки.

### 8.6. Rate limit на отправку
Яндекс может ограничивать частоту отправки ответов. Не отправлять больше 5 в минуту. `postReply` сейчас без throttle — добавить `await page.waitForTimeout(12_000)` между отправками при необходимости.

---

## 9. Безопасность и комплаенс

1. **Не отправляем без human review** для негативных и смешанных отзывов.
2. **Dry-run по умолчанию** — orchestrator требует явного `--send-approved` для отправки.
3. **Brand voice привязан к клиенту** — каждый клиент получает свой `data/brand_voice_<client>.json` + свой `data/review_examples_<client>.json`.
4. **Аудит-лог** — все drafts сохраняются с timestamp, validation, attempts, model, cost.
5. **Fail-safe** — если LLM упал или не прошёл validation, оркестратор помечает как `human_review`, не пытается retry сверх лимита.

---

## 10. Дальнейшие улучшения (P2+ backlog)

| Что | Зачем | Effort |
|---|---|---|
| `extractReviewMetadata` — автор, дата, фото, ссылка | Полная карточка | 1ч |
| A/B-тест разных prompt'ов | Оптимизация brand voice | 2ч |
| Bulk mode с rate-limit (5/мин) | Production rollout | 30мин |
| Web UI для review drafts | Удобство human-approve | 4ч |
| Telegram-уведомление о новом отзыве | Real-time | 1ч |
| Калибровочный скрипт (1-2 примера вручную → fine-tune) | Качество | 3ч |
| Multi-language support (i18n brand voice) | Другие рынки | 2ч |

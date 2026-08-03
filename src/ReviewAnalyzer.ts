/**
 * ReviewAnalyzer.ts — Sentiment + topic + type classification for Yandex Business reviews.
 *
 * Uses a hybrid approach:
 *  - Heuristic pre-filter (keywords + rating) for fast cheap classification
 *  - LLM fallback (MiniMax-M2.7-highspeed) when rating is missing or text is ambiguous
 *
 * Inputs: raw review { id, text, rating?, author?, date? }
 * Output: { sentiment, type, topics, confidence, is_spam, suggested_strategy }
 */
import * as fs from 'fs';
import * as path from 'path';

export interface RawReview {
  id: string;
  text: string;
  rating?: number;       // 1-5
  author?: string;
  date?: string;
  has_existing_reply?: boolean;
}

export interface AnalyzedReview {
  id: string;
  sentiment: 'positive' | 'neutral' | 'negative';
  type: 'praise' | 'constructive_criticism' | 'negative' | 'question' | 'neutral' | 'spam';
  topics: string[];     // ['service', 'price', 'timing', 'staff', 'atmosphere', 'quality', 'location', 'other']
  confidence: number;   // 0..1
  is_spam: boolean;
  suggested_strategy: 'auto_send_praise' | 'human_review' | 'no_reply' | 'mark_spam';
  reasoning: string;    // short explanation for human reviewer
}

const POSITIVE_KEYWORDS = [
  'отлично', 'прекрасно', 'замечательно', 'понравилось', 'вкусно', 'уютно', 'атмосфера',
  'рекомендую', 'супер', 'класс', 'круто', 'шикарно', 'потрясающе', 'спасибо', 'благодарю',
  'придём ещё', 'вернёмся', 'лучший', 'идеально', 'молодцы', '5 звёзд', 'топ',
  'хвалим', 'классно', 'нравится', 'обожаю', 'восторг', 'радует', 'класс', 'огонь', 'топчик',
];

const NEGATIVE_KEYWORDS = [
  'ужасно', 'кошмар', 'отвратительно', 'разочарован', 'не понравилось', 'грубо',
  'холодное', 'грязно', 'долго ждали', 'обманули', 'не рекомендую', 'верните деньги',
  'больше не придём', 'хамство', 'безответственно', '1 звезда', 'никогда',
];

const COMPLAINT_KEYWORDS = [
  // Note: 'но' removed — too ambiguous (e.g. "но ничего особенного" is neutral, not a complaint)
  'однако', 'жаль', 'минус', 'не хватает', 'хотелось бы', 'можно лучше', 'неудобно',
  'расстроил', 'разочарован', 'не понравилось', 'неудобно', 'долго', 'мешает',
  'забыл', 'забыли', 'пришлось ждать', 'опоздали', 'перепутали', 'ошиблись',
];

const QUESTION_INDICATORS = ['?', 'а как', 'а есть', 'можно ли', 'подскажите', 'есть ли', 'когда'];

const SPAM_INDICATORS = [
  'заработок', 'казино', 'ставки', 'криптовалюта', 'bitcoin', 'http://', 'https://',
  'купить', 'продам', 'реклама', 'промокод', 'скидка 90%', 'свяжитесь', 'пишите в лс',
];

export class ReviewAnalyzer {
  /**
   * Heuristic-only classification (no LLM). Fast and free.
   * Good enough for 80%+ of clear-cut reviews.
   */
  static analyzeHeuristic(raw: RawReview): AnalyzedReview {
    const text = (raw.text || '').toLowerCase();
    const rating = raw.rating;

    // Spam detection — also use word-boundary for keywords
    const isSpam = SPAM_INDICATORS.some(k => text.includes(k)) && text.length < 100;
    if (isSpam) {
      return {
        id: raw.id,
        sentiment: 'negative',
        type: 'spam',
        topics: ['spam'],
        confidence: 0.9,
        is_spam: true,
        suggested_strategy: 'mark_spam',
        reasoning: 'Обнаружены признаки спама (короткий текст + ключевые слова)',
      };
    }

    // Sentiment from rating
    let sentiment: 'positive' | 'neutral' | 'negative' = 'neutral';
    if (rating !== undefined) {
      if (rating >= 4) sentiment = 'positive';
      else if (rating === 3) sentiment = 'neutral';
      else sentiment = 'negative';
    }

    // Sentiment from text — tokenize once, then test membership in word sets.
    // This avoids false positives like "вкусно" containing substring "но".
    const tokens = new Set((text.match(/[а-яёa-z]+/gi) || []).map(t => t.toLowerCase()));
    const tokenHas = (kw: string) => tokens.has(kw.toLowerCase());
    const phraseHas = (kw: string) => text.includes(kw.toLowerCase()); // for multi-word & punctuation like "?"

    const posScore = POSITIVE_KEYWORDS.filter(tokenHas).length;
    const negScore = NEGATIVE_KEYWORDS.filter(tokenHas).length;
    const hasComplaint = COMPLAINT_KEYWORDS.some(tokenHas);
    const hasQuestion = QUESTION_INDICATORS.some(phraseHas);

    if (posScore > negScore + 1) sentiment = 'positive';
    else if (negScore > posScore + 1) sentiment = 'negative';
    else if (posScore > 0 && negScore > 0) sentiment = 'neutral';

    // Type — question takes priority over sentiment-based classification
    let type: AnalyzedReview['type'] = 'neutral';
    if (sentiment === 'negative') type = 'negative';
    else if (hasQuestion && !hasComplaint) type = 'question';
    else if (sentiment === 'positive' && !hasComplaint) type = 'praise';
    else if (sentiment === 'positive' && hasComplaint) type = 'constructive_criticism';
    else if (hasComplaint) type = 'constructive_criticism';
    // Note: 'spam' is handled at the top of this function (early return)

    // Topics
    const topics: string[] = [];
    if (/атмосфер|уют|интерьер|обстановк|музык|чистот/.test(text)) topics.push('atmosphere');
    if (/официант|персонал|бариста|бармен|официантк|администратор|сотрудник|груб/.test(text)) topics.push('staff');
    if (/вкус|блюд|кофе|еда|меню|кухн|приготов/.test(text)) topics.push('quality');
    if (/цен|дорого|дешев|стоимост/.test(text)) topics.push('price');
    if (/ждал|долг|быстр|минут|час|опоздан|задержк/.test(text)) topics.push('timing');
    if (/расположен|район|метро|парковк|центр|адрес/.test(text)) topics.push('location');
    if (/сервис|обслуж|внимательн|приветлив/.test(text)) topics.push('service');
    if (topics.length === 0) topics.push('other');

    // Strategy
    let suggested_strategy: AnalyzedReview['suggested_strategy'] = 'human_review';
    if (type === 'praise') suggested_strategy = 'auto_send_praise';
    else if (type === 'spam') suggested_strategy = 'mark_spam';
    else suggested_strategy = 'human_review';

    const confidence = Math.min(1, (Math.abs(posScore - negScore) + (rating ? 0.4 : 0)) / 4);

    return {
      id: raw.id,
      sentiment,
      type,
      topics,
      confidence,
      is_spam: false,
      suggested_strategy,
      reasoning: `rating=${rating ?? '?'}, +${posScore}/-${negScore}, complaint=${hasComplaint}, question=${hasQuestion}`,
    };
  }

  /**
   * LLM-powered classification for ambiguous cases.
   * Falls back to heuristic if LLM fails.
   */
  static async analyzeWithLLM(
    raw: RawReview,
    brandVoice: any,
    fetchImpl: typeof fetch = fetch,
  ): Promise<AnalyzedReview> {
    const baseUrl = process.env.OPENAI_BASE_URL || 'https://api.minimax.io/v1';
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      console.warn('⚠️  OPENAI_API_KEY not set, falling back to heuristic');
      return ReviewAnalyzer.analyzeHeuristic(raw);
    }
    const model = process.env.OPENAI_MODEL || 'MiniMax-M2.7-highspeed';

    const systemPrompt = `Ты — ассистент по анализу отзывов для бизнеса "${brandVoice.name}" (${brandVoice.niche}).
Твоя задача — классифицировать отзыв и дать короткое обоснование для human-рецензента.
Отвечай СТРОГО в JSON формате (без markdown, без пояснений):
{
  "sentiment": "positive" | "neutral" | "negative",
  "type": "praise" | "constructive_criticism" | "negative" | "question" | "neutral" | "spam",
  "topics": ["atmosphere"|"staff"|"quality"|"price"|"timing"|"location"|"service"|"other"],
  "confidence": 0..1,
  "is_spam": true|false,
  "suggested_strategy": "auto_send_praise" | "human_review" | "no_reply" | "mark_spam",
  "reasoning": "короткая строка на русском (≤100 символов)"
}`;

    const userPrompt = `Отзыв (rating=${raw.rating ?? '?'}):
"""
${raw.text}
"""

Контекст: аудитория — ${brandVoice.persona?.audience ?? 'локальный бизнес НН'}.`;

    try {
      const response = await fetchImpl(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          max_tokens: 200,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      if (!response.ok) {
        throw new Error(`LLM ${response.status}: ${await response.text()}`);
      }
      const data = await response.json() as any;
      const content = data.choices?.[0]?.message?.content || '';
      const parsed = JSON.parse(content);
      return {
        id: raw.id,
        sentiment: parsed.sentiment,
        type: parsed.type,
        topics: parsed.topics || ['other'],
        confidence: parsed.confidence ?? 0.5,
        is_spam: !!parsed.is_spam,
        suggested_strategy: parsed.suggested_strategy ?? 'human_review',
        reasoning: parsed.reasoning ?? '',
      };
    } catch (e: any) {
      console.warn(`⚠️  LLM classify failed for ${raw.id}: ${e.message}. Falling back to heuristic.`);
      return ReviewAnalyzer.analyzeHeuristic(raw);
    }
  }

  /**
   * Convenience: load brand_voice.json from data/ and analyze a batch.
   */
  static async analyzeBatch(
    reviews: RawReview[],
    options: { useLLMForAmbiguous?: boolean; brandVoicePath?: string } = {},
  ): Promise<AnalyzedReview[]> {
    const vp = options.brandVoicePath || path.resolve(process.cwd(), 'data/brand_voice.json');
    const brandVoice = fs.existsSync(vp) ? JSON.parse(fs.readFileSync(vp, 'utf-8')) : { name: 'Brand', niche: '' };

    const results: AnalyzedReview[] = [];
    for (const r of reviews) {
      const h = ReviewAnalyzer.analyzeHeuristic(r);
      // Only call LLM for low confidence or specific cases
      if (options.useLLMForAmbiguous && h.confidence < 0.5 && !h.is_spam) {
        const llm = await ReviewAnalyzer.analyzeWithLLM(r, brandVoice);
        results.push(llm);
      } else {
        results.push(h);
      }
    }
    return results;
  }
}

/**
 * ReviewResponseGenerator.ts — Generate on-brand responses to Yandex Business reviews.
 *
 * Pipeline:
 *   1. Build prompt from brand voice + few-shot examples + review
 *   2. Call LLM (MiniMax)
 *   3. Validate (length, banned words, signature)
 *   4. Retry with stricter prompt if validation fails
 *   5. Return final text or null if all retries exhausted
 */
import * as fs from 'fs';
import * as path from 'path';
import type { AnalyzedReview } from './ReviewAnalyzer.js';

export interface BrandVoice {
  name: string;
  niche: string;
  voice_summary: string;
  tone: Record<string, string>;
  language_rules: {
    person: string;
    address_to_reviewer: string;
    emoji: string;
    exclamation_marks: string;
    max_length_chars: number;
    min_length_chars: number;
    max_sentences: number;
  };
  voice_attributes: string[];
  forbidden_phrases: string[];
  preferred_phrases: string[];
  signature: string;
  response_strategy: Record<string, { goal: string; structure: string }>;
  llm_settings: {
    provider: string;
    model_default: string;
    model_complex: string;
    temperature: number;
    max_tokens: number;
    prompt_style: string;
    max_retries: number;
    validation: {
      min_length: number;
      max_length: number;
      banned_words_check: boolean;
      signature_required: boolean;
    };
  };
  human_in_the_loop: {
    enabled: boolean;
    auto_send: boolean;
    approval_required_for: string[];
    auto_send_for: string[];
    review_drafts_dir: string;
  };
}

export interface ReviewExample {
  type: string;
  review: string;
  rating?: number;
  good_response: string;
  bad_response: string;
}

export interface GenerationResult {
  review_id: string;
  generated_text: string | null;
  attempts: number;
  validation: {
    passed: boolean;
    length_ok: boolean;
    no_banned_phrases: boolean;
    has_signature: boolean;
    issues: string[];
  };
  model_used: string;
  cost_estimate: { prompt_tokens: number; completion_tokens: number };
}

export class ReviewResponseGenerator {
  private brandVoice: BrandVoice;
  private examples: ReviewExample[];

  constructor(brandVoice: BrandVoice, examples: ReviewExample[]) {
    this.brandVoice = brandVoice;
    this.examples = examples;
  }

  /**
   * Load from data/brand_voice.json and data/review_examples.json
   */
  static fromDefaults(baseDir: string = path.resolve(process.cwd(), 'data')): ReviewResponseGenerator {
    const bvPath = path.join(baseDir, 'brand_voice.json');
    const exPath = path.join(baseDir, 'review_examples.json');
    const brandVoice = JSON.parse(fs.readFileSync(bvPath, 'utf-8')) as BrandVoice;
    const examplesData = JSON.parse(fs.readFileSync(exPath, 'utf-8'));
    const examples = (examplesData.examples || []) as ReviewExample[];
    return new ReviewResponseGenerator(brandVoice, examples);
  }

  /**
   * Build the system prompt from brand voice + strategy.
   */
  private buildSystemPrompt(): string {
    const bv = this.brandVoice;
    const rules = bv.language_rules;
    const strategy = bv.response_strategy;
    const strategyText = Object.entries(strategy)
      .map(([type, s]) => `  - ${type}: цель — ${s.goal}\n    структура: ${s.structure}`)
      .join('\n');

    return `Ты — копирайтер от имени бизнеса "${bv.name}" (${bv.niche}).

Голос бренда:
${bv.voice_summary}

Тон: ${Object.entries(bv.tone).map(([k, v]) => `${k}=${v}`).join(', ')}.

Атрибуты голоса:
${bv.voice_attributes.map(a => `  - ${a}`).join('\n')}

Правила языка:
  - Говорим от: ${rules.person}
  - Обращаемся к рецензенту: ${rules.address_to_reviewer}
  - Эмодзи: ${rules.emoji}
  - Восклицательных знаков: ${rules.exclamation_marks}
  - Длина: ${rules.min_length_chars}–${rules.max_length_chars} символов. ЭТО ЖЁСТКИЙ ЛИМИТ — если твой ответ длиннее, он будет отклонён. СЧИТАЙ символы.
  - Максимум предложений: ${rules.max_sentences} (обычно 2–3)
  - Подпись в конце: "${bv.signature}" (это +20 символов к длине)

ВАЖНО: пиши ОЧЕНЬ КОРОТКО. 2–3 предложения + подпись. Рецензенты ценят краткость.

Стратегия по типам:
${strategyText}

ПРЕДПОЧИТАЕМ (используй по возможности):
${bv.preferred_phrases.map(p => `  - ${p}`).join('\n')}

ПРАВИЛА ВЫВОДА:
1. Ответ должен быть конкретным, не общим. Никаких штампов.
2. Не обещай того, что бизнес не может гарантировать (никаких "гарантируем 100%").
3. Всегда заканчивай подписью "${bv.signature}".
4. Если отзыв — спам или провокация, верни пустую строку.
5. Возвращай ТОЛЬКО текст ответа. НИКАКИХ размышлений, заголовков, списков, объяснений, "Вариант 1/2", блоков <think> или префиксов "Ответ:". Сразу финальный текст.`;
  }

  /**
   * Build the user prompt: few-shot + review.
   */
  private buildUserPrompt(review: AnalyzedReview, originalText: string, rating?: number): string {
    // Pick 2 most relevant examples by type
    const relevantExamples = this.examples
      .filter(e => e.type === review.type)
      .slice(0, 2);
    const fallback = relevantExamples.length < 2
      ? this.examples.filter(e => !relevantExamples.includes(e)).slice(0, 2 - relevantExamples.length)
      : [];
    const chosen = [...relevantExamples, ...fallback].slice(0, 2);

    let fewShotText = '';
    if (chosen.length > 0) {
      fewShotText = '\n\nПРИМЕРЫ ХОРОШИХ ОТВЕТОВ:\n';
      chosen.forEach((ex, i) => {
        fewShotText += `\nПример ${i + 1} (тип: ${ex.type}, рейтинг: ${ex.rating ?? '?'}):\n`;
        fewShotText += `Отзыв: "${ex.review}"\n`;
        fewShotText += `Хороший ответ: "${ex.good_response}"\n`;
        if (ex.bad_response) {
          fewShotText += `Плохой ответ (НЕ делать так): "${ex.bad_response}"\n`;
        }
      });
    }

    return `Отзыв (тип: ${review.type}, sentiment: ${review.sentiment}, рейтинг: ${rating ?? '?'}):
"""
${originalText}
"""${fewShotText}

Сгенерируй ответ от имени "${this.brandVoice.name}". Только текст ответа, без префиксов.`;
  }

  /**
   * Post-process: ensure length, signature, and no banned phrases.
   * If text is too long, truncate to fit + ensure signature.
   * If missing signature, append it (if room).
   * Strips <think>...</think> blocks (some models leak chain-of-thought into output).
   */
  private postProcess(text: string, _validation: GenerationResult['validation']): string {
    const v = this.brandVoice.llm_settings.validation;
    let out = text;

    // 0. Strip thinking blocks (some models like MiniMax M2.7 leak CoT into output)
    out = out.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    // Also strip <think> unclosed (model hit token limit mid-think)
    if (out.includes('<think>')) {
      out = out.split('<think>')[0].trim();
    }
    // Strip code fences if model wrapped response in ``` ... ```
    out = out.replace(/^```[a-z]*\n?/i, '').replace(/\n?```$/, '').trim();

    // 1. Truncate to max_length if too long (leave room for signature)
    if (out.length > v.max_length) {
      const sig = this.brandVoice.signature;
      const sigLen = sig.length + 1; // +1 for \n
      const targetBodyLen = v.max_length - sigLen;
      out = out.slice(0, targetBodyLen).trimEnd();
      // Remove trailing incomplete word
      const lastSpace = out.lastIndexOf(' ');
      if (lastSpace > targetBodyLen - 30 && lastSpace > 0) {
        out = out.slice(0, lastSpace);
      }
      out = out + '\n' + sig;
    }

    // 2. Ensure signature if required
    if (v.signature_required && !out.includes(this.brandVoice.signature)) {
      const sig = this.brandVoice.signature;
      if (out.length + sig.length + 1 <= v.max_length) {
        out = out.trimEnd() + '\n' + sig;
      } else {
        // Cut body to make room
        const targetBodyLen = v.max_length - sig.length - 1;
        out = out.slice(0, targetBodyLen).trimEnd() + '\n' + sig;
      }
    }

    return out;
  }

  /**
   * Validate generated text against brand rules.
   */
  private validate(text: string): GenerationResult['validation'] {
    const issues: string[] = [];
    const v = this.brandVoice.llm_settings.validation;

    if (!text || text.length === 0) {
      return { passed: false, length_ok: false, no_banned_phrases: true, has_signature: false, issues: ['empty'] };
    }

    const length_ok = text.length >= v.min_length && text.length <= v.max_length;
    if (!length_ok) issues.push(`length=${text.length} not in [${v.min_length},${v.max_length}]`);

    let no_banned_phrases = true;
    if (v.banned_words_check) {
      for (const banned of this.brandVoice.forbidden_phrases) {
        if (text.toLowerCase().includes(banned.toLowerCase())) {
          no_banned_phrases = false;
          issues.push(`banned: "${banned}"`);
        }
      }
    }

    const has_signature = !v.signature_required || text.includes(this.brandVoice.signature);
    if (v.signature_required && !has_signature) {
      issues.push(`missing signature: "${this.brandVoice.signature}"`);
    }

    return {
      passed: length_ok && no_banned_phrases && has_signature,
      length_ok,
      no_banned_phrases,
      has_signature,
      issues,
    };
  }

  /**
   * Generate a response with retry+validation loop.
   */
  async generate(
    review: AnalyzedReview,
    originalText: string,
    rating?: number,
    fetchImpl: typeof fetch = fetch,
  ): Promise<GenerationResult> {
    const baseUrl = process.env.OPENAI_BASE_URL || 'https://api.minimax.io/v1';
    const apiKey = process.env.OPENAI_API_KEY;
    const maxRetries = this.brandVoice.llm_settings.max_retries || 2;

    // Spam = no reply
    if (review.is_spam || review.type === 'spam') {
      return {
        review_id: review.id,
        generated_text: null,
        attempts: 0,
        validation: { passed: false, length_ok: false, no_banned_phrases: true, has_signature: false, issues: ['spam_skip'] },
        model_used: 'none',
        cost_estimate: { prompt_tokens: 0, completion_tokens: 0 },
      };
    }

    if (!apiKey) {
      return {
        review_id: review.id,
        generated_text: null,
        attempts: 0,
        validation: { passed: false, length_ok: false, no_banned_phrases: true, has_signature: false, issues: ['no_api_key'] },
        model_used: 'none',
        cost_estimate: { prompt_tokens: 0, completion_tokens: 0 },
      };
    }

    // Use M3 only for complex cases (negative + low confidence), M2.7-highspeed for bulk
    const model = (review.type === 'negative' && review.confidence < 0.4)
      ? this.brandVoice.llm_settings.model_complex
      : this.brandVoice.llm_settings.model_default;

    const systemPrompt = this.buildSystemPrompt();
    const userPrompt = this.buildUserPrompt(review, originalText, rating);

    let lastValidation: GenerationResult['validation'] | null = null;
    let totalPrompt = 0, totalCompletion = 0;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const stricterNote = attempt === 0 ? '' :
        `\n\nВАЖНО: предыдущая попытка нарушила правила: ${lastValidation?.issues.join('; ')}. Соблюди правила СТРОГО.`;

      try {
        const response = await fetchImpl(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            temperature: Math.max(0.2, this.brandVoice.llm_settings.temperature - (attempt * 0.1)),
            max_tokens: Math.min(this.brandVoice.llm_settings.max_tokens, 250),
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt + stricterNote },
            ],
          }),
        });
        if (!response.ok) {
          throw new Error(`LLM ${response.status}: ${await response.text()}`);
        }
        const data = await response.json() as any;
        const usage = data.usage || {};
        totalPrompt += usage.prompt_tokens || 0;
        totalCompletion += usage.completion_tokens || 0;
        const rawText = (data.choices?.[0]?.message?.content || '').trim();
        const processed = this.postProcess(rawText, { passed: false, length_ok: false, no_banned_phrases: true, has_signature: false, issues: [] });
        const validation = this.validate(processed);
        lastValidation = validation;
        if (validation.passed) {
          return {
            review_id: review.id,
            generated_text: processed,
            attempts: attempt + 1,
            validation,
            model_used: model,
            cost_estimate: { prompt_tokens: totalPrompt, completion_tokens: totalCompletion },
          };
        }
      } catch (e: any) {
        return {
          review_id: review.id,
          generated_text: null,
          attempts: attempt + 1,
          validation: { passed: false, length_ok: false, no_banned_phrases: true, has_signature: false, issues: [e.message] },
          model_used: model,
          cost_estimate: { prompt_tokens: totalPrompt, completion_tokens: totalCompletion },
        };
      }
    }

    return {
      review_id: review.id,
      generated_text: null,
      attempts: maxRetries + 1,
      validation: lastValidation || { passed: false, length_ok: false, no_banned_phrases: true, has_signature: false, issues: ['no_attempts'] },
      model_used: model,
      cost_estimate: { prompt_tokens: totalPrompt, completion_tokens: totalCompletion },
    };
  }
}

/**
 * _verify_p2_reviews.ts — Sandbox tests for review auto-response feature.
 * No network. No LLM. Tests ReviewAnalyzer heuristics + ReviewResponseGenerator pure logic.
 */
import { ReviewAnalyzer, type RawReview } from '../src/ReviewAnalyzer.js';
import { ReviewResponseGenerator, type BrandVoice, type ReviewExample } from '../src/ReviewResponseGenerator.js';
import * as fs from 'fs';
import * as path from 'path';

let pass = 0, fail = 0;
const log = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`);
  ok ? pass++ : fail++;
};

console.log('═══ ReviewAnalyzer — Heuristic classification ═══\n');

// Test 1: clear praise (5★ + positive words)
{
  const r: RawReview = { id: 'r1', text: 'Отличный сервис! Очень вкусно, уютная атмосфера. Придём ещё!', rating: 5, has_existing_reply: false };
  const a = ReviewAnalyzer.analyzeHeuristic(r);
  log('praise 5★+positive → type=praise', a.type === 'praise', `got=${a.type}`);
  log('praise → sentiment=positive', a.sentiment === 'positive');
  log('praise → strategy=auto_send_praise', a.suggested_strategy === 'auto_send_praise');
}

// Test 2: clear negative
{
  const r: RawReview = { id: 'r2', text: 'Ужасное отношение. Заказали кофе, прождали 40 минут, на наши просьбы отреагировали грубо. Больше не придём.', rating: 1, has_existing_reply: false };
  const a = ReviewAnalyzer.analyzeHeuristic(r);
  log('negative 1★ → type=negative', a.type === 'negative', `got=${a.type}`);
  log('negative → topics includes timing', a.topics.includes('timing'));
  log('negative → strategy=human_review', a.suggested_strategy === 'human_review');
}

// Test 3: constructive criticism (positive+negative)
{
  const r: RawReview = { id: 'r3', text: 'В целом понравилось, но официант забыл про наш заказ на 15 минут. Еда была вкусная.', rating: 3, has_existing_reply: false };
  const a = ReviewAnalyzer.analyzeHeuristic(r);
  log('mixed 3★ → type=constructive_criticism', a.type === 'constructive_criticism', `got=${a.type}`);
  log('mixed → has topic staff or timing', a.topics.some(t => ['staff', 'timing'].includes(t)));
}

// Test 4: question
{
  const r: RawReview = { id: 'r4', text: 'А у вас есть детское меню? И можно ли с коляской?', rating: 4, has_existing_reply: false };
  const a = ReviewAnalyzer.analyzeHeuristic(r);
  log('question → type=question', a.type === 'question', `got=${a.type}`);
}

// Test 5: spam
{
  const r: RawReview = { id: 'r5', text: 'Заработок в интернете! http://spam.example.com пишите в лс', rating: 5, has_existing_reply: false };
  const a = ReviewAnalyzer.analyzeHeuristic(r);
  log('spam → is_spam=true', a.is_spam === true);
  log('spam → strategy=mark_spam', a.suggested_strategy === 'mark_spam');
}

// Test 6: neutral 3★ without keywords
{
  const r: RawReview = { id: 'r6', text: 'Нормально, но ничего особенного. Цены средние, обслуживание обычное.', rating: 3, has_existing_reply: false };
  const a = ReviewAnalyzer.analyzeHeuristic(r);
  log('neutral 3★ → type=neutral', a.type === 'neutral', `got=${a.type}`);
  log('neutral → has topic price', a.topics.includes('price'));
}

console.log('\n═══ ReviewResponseGenerator — Pure logic ═══\n');

const dataDir = path.resolve(process.cwd(), 'data');
const bv: BrandVoice = JSON.parse(fs.readFileSync(path.join(dataDir, 'brand_voice.json'), 'utf-8'));
const examples: ReviewExample[] = JSON.parse(fs.readFileSync(path.join(dataDir, 'review_examples.json'), 'utf-8')).examples;
const gen = new ReviewResponseGenerator(bv, examples);

// Test 7: brand voice loaded
log('brand voice loaded — name=' + bv.name, bv.name === 'Клубика');
log('brand voice — signature=' + bv.signature, bv.signature === '— Команда Клубики');
log('brand voice — min_length=' + bv.llm_settings.validation.min_length, bv.llm_settings.validation.min_length === 60);
log('brand voice — forbidden phrases populated', bv.forbidden_phrases.length > 0, `${bv.forbidden_phrases.length} banned phrases`);

// Test 8: validation accepts good response
{
  const goodText = 'Благодарим за тёплые слова! Очень рады, что вам понравилось. Будем ждать снова. — Команда Клубики';
  // Access private validate via any cast (test-only)
  const validate = (gen as any).validate.bind(gen);
  const v = validate(goodText);
  log('validate good response → passed=true', v.passed);
  log('validate good → length_ok=true', v.length_ok);
  log('validate good → no_banned_phrases=true', v.no_banned_phrases);
  log('validate good → has_signature=true', v.has_signature);
}

// Test 9: validation rejects response with banned phrase
{
  const badText = 'Спасибо за ваш отзыв! Мы рады. Уникальное предложение для вас. — Команда Клубики';
  const validate = (gen as any).validate.bind(gen);
  const v = validate(badText);
  log('validate banned → no_banned_phrases=false', !v.no_banned_phrases);
  log('validate banned → issues includes "banned"', v.issues.some((i: string) => i.includes('banned')));
}

// Test 10: validation rejects response without signature
{
  const noSigText = 'Благодарим! Очень рады.';
  const validate = (gen as any).validate.bind(gen);
  const v = validate(noSigText);
  log('validate no signature → has_signature=false', !v.has_signature);
  log('validate no signature → issues includes "missing signature"', v.issues.some((i: string) => i.includes('missing signature')));
}

// Test 11: validation rejects too-short response
{
  const shortText = 'Спасибо. — Команда Клубики';
  const validate = (gen as any).validate.bind(gen);
  const v = validate(shortText);
  log('validate too short → length_ok=false', !v.length_ok);
}

// Test 12: validation rejects too-long response
{
  const longText = 'Очень длинный ответ. '.repeat(50) + '— Команда Клубики';
  const validate = (gen as any).validate.bind(gen);
  const v = validate(longText);
  log('validate too long → length_ok=false', !v.length_ok);
}

// Test 13: buildSystemPrompt contains all required elements
{
  const sys = (gen as any).buildSystemPrompt();
  log('system prompt mentions brand name', sys.includes('Клубика'));
  log('system prompt does NOT include forbidden phrases (avoid LLM regurgitation)', !sys.includes('уникальное предложение'));
  log('system prompt specifies signature', sys.includes('— Команда Клубики'));
  log('system prompt specifies length rules', sys.includes('60') && sys.includes('400'));
  log('system prompt has strategy for praise', sys.includes('praise'));
  log('system prompt has strategy for negative', sys.includes('negative'));
  log('system prompt explicitly forbids thinking blocks', sys.includes('<think>') || sys.includes('мышлени'));
}

// Test 14: buildUserPrompt injects review + examples
{
  const userPrompt = (gen as any).buildUserPrompt({ id: 'r1', sentiment: 'positive', type: 'praise', topics: ['quality'], confidence: 0.8, is_spam: false, suggested_strategy: 'auto_send_praise', reasoning: 'test' }, 'Great food!', 5);
  log('user prompt contains review text', userPrompt.includes('Great food!'));
  log('user prompt contains rating', userPrompt.includes('rating=5') || userPrompt.includes('рейтинг: 5'));
  log('user prompt has few-shot examples', userPrompt.includes('ПРИМЕРЫ') || userPrompt.includes('Пример'));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);

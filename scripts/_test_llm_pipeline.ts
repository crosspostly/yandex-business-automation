/**
 * _test_llm_pipeline.ts — End-to-end LLM pipeline test.
 * Forces processing of ALL reviews (ignoring has_existing_reply).
 * Used to demonstrate LLM quality and validate the brand voice output.
 *
 * Requires: OPENAI_API_KEY (from ~/.graphify-minimax.env)
 */
import * as fs from 'fs';
import * as path from 'path';
import { YandexBusinessClient } from '../src/YandexBusinessClient.js';
import { ReviewAnalyzer, type RawReview } from '../src/ReviewAnalyzer.js';
import { ReviewResponseGenerator } from '../src/ReviewResponseGenerator.js';

(async () => {
  const orgId = process.env.YANDEX_ORG_ID || '139964443366';
  const dataDir = path.resolve(process.cwd(), 'data');
  const brandVoice = JSON.parse(fs.readFileSync(path.join(dataDir, 'brand_voice.json'), 'utf-8'));
  const examples = JSON.parse(fs.readFileSync(path.join(dataDir, 'review_examples.json'), 'utf-8')).examples;
  const generator = new ReviewResponseGenerator(brandVoice, examples);

  const client = new YandexBusinessClient(orgId, true);

  console.log('🧪 LLM Pipeline End-to-End Test\n');
  const extractResult = await client.extractReviews();
  console.log(`📥 Found ${extractResult.reviews.length} reviews\n`);

  // Process ALL (ignore has_existing_reply for demo)
  const reviews = extractResult.reviews;
  for (const r of reviews) {
    console.log(`\n━━━ Review ${r.id} ━━━`);
    console.log(`Author: ${r.author}`);
    console.log(`Date: ${r.date}`);
    console.log(`Rating: ${r.rating ?? '?'}`);
    console.log(`Has existing reply: ${r.has_existing_reply}`);
    console.log(`Text: "${r.text}"`);

    // Heuristic
    const h = ReviewAnalyzer.analyzeHeuristic(r);
    console.log(`\n→ Heuristic:`);
    console.log(`   sentiment=${h.sentiment}, type=${h.type}, topics=[${h.topics.join(',')}], strategy=${h.suggested_strategy}`);

    // LLM generation
    console.log(`\n→ LLM Generation:`);
    const gen = await generator.generate(h, r.text, r.rating);
    if (gen.generated_text) {
      console.log(`   model: ${gen.model_used}`);
      console.log(`   attempts: ${gen.attempts}`);
      console.log(`   tokens: prompt=${gen.cost_estimate.prompt_tokens}, completion=${gen.cost_estimate.completion_tokens}`);
      console.log(`   validation: passed=${gen.validation.passed}, issues=${JSON.stringify(gen.validation.issues)}`);
      console.log(`\n   ✍️  GENERATED RESPONSE:`);
      console.log(`   ┌${'─'.repeat(60)}`);
      console.log(`   │ ${gen.generated_text}`);
      console.log(`   └${'─'.repeat(60)}`);
    } else {
      console.log(`   ❌ Failed: ${gen.validation.issues.join('; ')}`);
    }
  }

  process.exit(0);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });

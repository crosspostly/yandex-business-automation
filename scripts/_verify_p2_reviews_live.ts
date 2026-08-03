/**
 * _verify_p2_reviews_live.ts — Live DRY_RUN for review feature against real cabinet.
 * Tests: extractReviews() returns valid structure (even if empty), no exceptions.
 */
import { YandexBusinessClient } from '../src/YandexBusinessClient.js';

(async () => {
  const orgId = process.env.YANDEX_ORG_ID || '139964443366';
  const client = new YandexBusinessClient(orgId, true); // dryRun
  let pass = 0, fail = 0;
  const log = (name: string, ok: boolean, detail = '') => {
    console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`);
    ok ? pass++ : fail++;
  };

  // 1. extractReviews runs without error
  try {
    const result = await client.extractReviews();
    log('extractReviews returns valid object', result !== null && typeof result === 'object');
    log('extractReviews.reviews is array', Array.isArray(result.reviews));
    log('extractReviews.total_count is number or null', result.total_count === null || typeof result.total_count === 'number',
      `total_count=${result.total_count}`);
    log('extractReviews.reviews has expected fields', result.reviews.every(r => typeof r.id === 'string' && typeof r.text === 'string' && typeof r.has_existing_reply === 'boolean'));
    console.log(`\n   Reviews found: ${result.reviews.length}`);
    if (result.reviews.length > 0) {
      console.log(`   Sample: ${JSON.stringify(result.reviews[0], null, 2).split('\n').slice(0, 8).join('\n           ')}`);
    }
  } catch (e: any) {
    log('extractReviews', false, e.message);
  }

  // 2. postReply in dryRun returns ok without page side-effects
  try {
    const result = await client.postReply(0, 'Test reply in dry-run mode');
    log('postReply dryRun → ok=true', result.ok === true);
    log('postReply dryRun → dry_run=true', result.dry_run === true);
    log('postReply dryRun → text preserved', result.text === 'Test reply in dry-run mode');
  } catch (e: any) {
    log('postReply dryRun', false, e.message);
  }

  // 3. respondToReviews (legacy, fixed to iterate all) in dryRun
  try {
    const result = await client.respondToReviews('Спасибо за отзыв! — Команда Клубики');
    log('respondToReviews fixed returns object', typeof result === 'object' && 'replied' in result && 'total' in result,
      `replied=${(result as any).replied}, total=${(result as any).total}`);
  } catch (e: any) {
    log('respondToReviews (legacy fixed)', false, e.message);
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

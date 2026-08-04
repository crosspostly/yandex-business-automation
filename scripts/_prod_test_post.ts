/**
 * _prod_test_post.ts — реальный production-тест postReply.
 * Постит новый ответ на отзыв Клубики (index 0), проверяет DOM после.
 */
import { YandexBusinessClient } from '../src/YandexBusinessClient.js';

const TEXT = 'Благодарим за тёплые слова! Рады видеть вас снова 🤗';
const ORG_ID = '139964443366';

(async () => {
  const client = new YandexBusinessClient(ORG_ID, false); // dryRun=false — РЕАЛЬНАЯ отправка

  console.log('━━━ STEP 1: BEFORE screenshot ━━━');
  await client.takeScreenshot('_prod_post_before');

  console.log('\n━━━ STEP 2: extractReviews (verify state) ━━━');
  const reviews = await client.extractReviews();
  console.log(`Total: ${reviews.reviews.length}, badge: ${reviews.total_count}`);
  for (const r of reviews.reviews) {
    console.log(`  [${r.id}] rating=${r.rating} has_reply=${r.has_existing_reply} text="${r.text.slice(0, 50)}"`);
  }

  console.log('\n━━━ STEP 3: POST REPLY (PRODUCTION) ━━━');
  const result = await client.postReply(0, TEXT);
  console.log(JSON.stringify(result, null, 2));

  console.log('\n━━━ STEP 4: AFTER screenshot ━━━');
  await client.takeScreenshot('_prod_post_after');

  console.log('\n━━━ STEP 5: VERIFY IN DOM ━━━');
  // Re-extract — should now show has_existing_reply=true
  const after = await client.extractReviews();
  const updated = after.reviews.find(r => r.text.startsWith('были!'));
  console.log(`Updated review has_reply=${updated?.has_existing_reply}`);

  // Get the new reply text via getReplyText (now uses .BusinessResponseSaved-ResponseTextContent selector)
  const newText = await client.getReplyText(0);
  console.log(`getReplyText(0) = "${newText?.slice(0, 120)}"`);

  const success = (updated?.has_existing_reply === true) && (!!newText && newText.includes('тёплые слова'));
  console.log(success ? '\n✅ PRODUCTION POST CONFIRMED' : '\n❌ POST NOT CONFIRMED');
  process.exit(success ? 0 : 1);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
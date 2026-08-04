/**
 * _prod_test_edit.ts — реальный production-тест editReply.
 * Меняет существующий ответ на отзыв Клубики (index 0).
 */
import { YandexBusinessClient } from '../src/YandexBusinessClient.js';

const OLD_TEXT = 'Благодарим за тёплые слова! Рады видеть вас снова 🤗';
const NEW_TEXT = 'Спасибо за отзыв! Ждём вас снова в Клубике 🍓';
const ORG_ID = '139964443366';

(async () => {
  const client = new YandexBusinessClient(ORG_ID, false); // dryRun=false

  console.log('━━━ STEP 1: BEFORE — get current reply ━━━');
  const before = await client.getReplyText(0);
  console.log(`Current reply: "${before}"`);

  console.log('\n━━━ STEP 2: EDIT (PRODUCTION) ━━━');
  const result = await client.editReply(0, NEW_TEXT);
  console.log(JSON.stringify(result, null, 2));

  console.log('\n━━━ STEP 3: VERIFY ━━━');
  await client.takeScreenshot('_prod_edit_after');
  const after = await client.getReplyText(0);
  console.log(`New reply: "${after}"`);

  const success = !!after && after.includes('Ждём вас снова в Клубике');
  console.log(success ? '\n✅ PRODUCTION EDIT CONFIRMED' : '\n❌ EDIT NOT CONFIRMED');
  process.exit(success ? 0 : 1);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
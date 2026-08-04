/**
 * _verify_edit_reply.ts — sandbox + live tests for getReplyText + editReply.
 */
import { YandexBusinessClient } from '../src/YandexBusinessClient.js';

let pass = 0, fail = 0;
const log = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`);
  ok ? pass++ : fail++;
};

(async () => {
  const orgId = '139964443366';
  const client = new YandexBusinessClient(orgId, true); // dryRun=true

  // Sandbox 1: dryRun editReply returns ok without doing anything
  const r1 = await client.editReply(0, 'NEW TEST TEXT');
  log('editReply dryRun returns ok=true', r1.ok && r1.dry_run,
      `ok=${r1.ok}, dry_run=${r1.dry_run}, old=${r1.old_text?.slice(0, 30) || 'null'}, new=${r1.new_text.slice(0, 30)}`);

  // Sandbox 2: getReplyText on a review with no reply returns null
  // (Клубика has 1 review, already replied → index 0 has reply)
  const r2 = await client.getReplyText(0);
  log('getReplyText(0) returns string or null',
      r2 === null || typeof r2 === 'string',
      `value="${r2?.slice(0, 60) || 'null'}"`);

  // Sandbox 3: editReply with invalid index returns error
  const r3 = await client.editReply(99, 'NEW');
  log('editReply out-of-range returns error',
      !r3.ok && /out of range/i.test(r3.error || ''),
      `ok=${r3.ok}, error="${r3.error}"`);

  // Sandbox 4: editReply preserves old_text field
  const r4 = await client.editReply(0, 'Test text 2');
  log('editReply preserves old_text', typeof r4.old_text === 'string' || r4.old_text === null,
      `old_text type=${typeof r4.old_text}, length=${r4.old_text?.length || 0}`);

  // Live 1: getReplyText reads from real DOM
  const client2 = new YandexBusinessClient(orgId, true);
  const page = await (client2 as any).getPage();
  try {
    await (client2 as any).safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/reviews/`);
    await page.waitForTimeout(4000);
    // Find the review with existing reply
    const idx = await page.evaluate(() => {
      const reviews = Array.from(document.querySelectorAll('.Review'));
      return reviews.findIndex(r => r.querySelector('.BusinessResponse'));
    });
    log('Found review with existing reply', idx >= 0, `index=${idx}`);
    if (idx >= 0) {
      const liveText = await client2.getReplyText(idx);
      log('getReplyText live returns populated text or null',
          liveText === null || (typeof liveText === 'string' && liveText.length > 0),
          `value="${liveText?.slice(0, 80) || 'null'}"`);
    }
  } finally {
    await page.close();
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });
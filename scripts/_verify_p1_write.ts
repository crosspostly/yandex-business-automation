/**
 * _verify_p1_write.ts — Live DRY_RUN of write P1 methods.
 * Navigates, finds fields, fills but does not save (dryRun=true).
 * Verifies the field-finding selectors work in live DOM.
 */
import { YandexBusinessClient } from '../src/YandexBusinessClient.js';

(async () => {
  const orgId = process.env.YANDEX_ORG_ID || '139964443366';
  const client = new YandexBusinessClient(orgId, true);

  let pass = 0, fail = 0;
  const log = (name: string, ok: boolean, detail = '') => {
    console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`);
    ok ? pass++ : fail++;
  };

  // 1. setWebsite (URL validation)
  try {
    const r1 = await client.setWebsite('not-a-url');
    log('setWebsite rejects invalid URL', r1 === false);
    // DRY_RUN skip, don't actually try valid one (would still navigate)
  } catch (e: any) {
    log('setWebsite rejects invalid URL', true, 'threw (acceptable)');
  }

  // 2. setShortName (already validated in sandbox)
  try {
    const r = await client.setShortName('Клуб агентство');
    log('setShortName DRY_RUN', r === true);
  } catch (e: any) {
    log('setShortName DRY_RUN', false, e.message);
  }

  // 3. setCurrency
  try {
    const r = await client.setCurrency('RUB');
    log('setCurrency(RUB) DRY_RUN', r === true);
  } catch (e: any) {
    log('setCurrency', false, e.message);
  }

  // 4. updateAccessibility (delegates to updateFeatures)
  try {
    await client.updateAccessibility({
      parking: 'yes',
      entrance: 'yes',
      indoor: 'partial',
    });
    log('updateAccessibility DRY_RUN', true);
  } catch (e: any) {
    log('updateAccessibility', false, e.message);
  }

  // 5. setI18nName
  try {
    await client.setI18nName({ en: 'Klubika', kk: 'Клубика' });
    log('setI18nName DRY_RUN', true);
  } catch (e: any) {
    log('setI18nName', false, e.message);
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
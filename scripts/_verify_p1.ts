/**
 * _verify_p1.ts — Live DRY_RUN of read-only P1 methods against the real cabinet.
 * Verifies that selectors actually match live DOM, no API calls needed.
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

  // 1. extractPromoWidgets
  try {
    const result = await client.extractPromoWidgets();
    log('extractPromoWidgets returns non-null',
      result !== null,
      result ? `theme=${result.theme}, lightEmbed length=${result.lightEmbed.length}` : 'null');
    if (result) {
      log('extractPromoWidgets: lightEmbed contains iframe', result.lightEmbed.includes('<iframe'), result.lightEmbed.substring(0, 80));
      log('extractPromoWidgets: darkEmbed present', result.darkEmbed.includes('<iframe'), result.darkEmbed.substring(0, 80));
      log('extractPromoWidgets: theme is light or dark', ['light', 'dark'].includes(result.theme));
    }
  } catch (e: any) {
    log('extractPromoWidgets', false, e.message);
  }

  // 2. extractMapEmbed
  try {
    const result = await client.extractMapEmbed();
    log('extractMapEmbed returns non-null',
      result !== null,
      result ? `embedSrc length=${result.embedSrc.length}, hasConstructor=${result.hasConstructorLink}` : 'null');
    if (result) {
      log('extractMapEmbed: embedSrc contains map-widget', result.embedSrc.includes('map-widget'), result.embedSrc.substring(0, 80));
    }
  } catch (e: any) {
    log('extractMapEmbed', false, e.message);
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
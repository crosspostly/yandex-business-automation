/**
 * _verify_p2_methods.ts — Sandbox tests for new P2 methods (no network).
 * Tests happy path for setAddressComment / setRubrics / setHolidays / updateMarketingFeatures.
 */
import { YandexBusinessClient } from '../src/YandexBusinessClient.js';

let pass = 0, fail = 0;
const log = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`);
  ok ? pass++ : fail++;
};

(async () => {
  console.log('═══ P2 новые методы — DRY-RUN safe ═══\n');

  const c = new YandexBusinessClient('139964443366', true);

  // 1. setAddressComment with empty text
  try {
    const ok = await c.setAddressComment('3 этаж, офис 314');
    log('setAddressComment returns true in dryRun', ok === true);
  } catch (e: any) {
    log('setAddressComment dryRun', false, e.message);
  }

  // 2. setRubrics with primary
  try {
    const ok = await c.setRubrics({ primary: 'Маркетинговые услуги' });
    log('setRubrics(primary) returns true in dryRun', ok === true);
  } catch (e: any) {
    log('setRubrics primary dryRun', false, e.message);
  }

  // 3. setRubrics with primary+secondary
  try {
    const ok = await c.setRubrics({ primary: 'Маркетинговые услуги', secondary: 'PR-услуги' });
    log('setRubrics(primary+secondary) returns true in dryRun', ok === true);
  } catch (e: any) {
    log('setRubrics primary+secondary dryRun', false, e.message);
  }

  // 4. setHolidays with one holiday (closed)
  try {
    const added = await c.setHolidays([{ date: '04.08.2026', closed: true }]);
    log('setHolidays(closed) returns count in dryRun', added === 1, `got=${added}`);
  } catch (e: any) {
    log('setHolidays closed dryRun', false, e.message);
  }

  // 5. setHolidays with multiple holidays (some open, some closed)
  try {
    const added = await c.setHolidays([
      { date: '04.08.2026', closed: true },
      { date: '05.08.2026', openFrom: '10:00', openTo: '15:00' },
      { date: '06.08.2026', openFrom: '12:00', openTo: '20:00', breakFrom: '15:00', breakTo: '16:00' },
    ]);
    log('setHolidays(multiple) returns count in dryRun', added === 3, `got=${added}`);
  } catch (e: any) {
    log('setHolidays multiple dryRun', false, e.message);
  }

  // 6. setHolidays with empty array returns 0
  try {
    const added = await c.setHolidays([]);
    log('setHolidays(empty) returns 0', added === 0);
  } catch (e: any) {
    log('setHolidays empty', false, e.message);
  }

  // 7. updateMarketingFeatures with several toggles
  try {
    const result = await c.updateMarketingFeatures({
      'животные': true,
      'wi-fi': false,
      'парковка': true,
    });
    log('updateMarketingFeatures returns object', typeof result === 'object' && 'updated' in result);
    log('updateMarketingFeatures updated = 3 in dryRun', result.updated === 3, `updated=${result.updated}`);
  } catch (e: any) {
    log('updateMarketingFeatures dryRun', false, e.message);
  }

  // 8. updateMarketingFeatures with empty map
  try {
    const result = await c.updateMarketingFeatures({});
    log('updateMarketingFeatures(empty) returns 0/0', result.updated === 0 && result.skipped === 0);
  } catch (e: any) {
    log('updateMarketingFeatures empty', false, e.message);
  }

  // 9. Verify all methods respect dryRun=true and don't throw
  log('All methods respect dryRun=true without errors', pass >= 9);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });

/**
 * _verify_p2_methods_live.ts — Live DRY_RUN for new P2 methods.
 * Validates that REAL selectors (verified by live scan 2026-08-03) match the DOM.
 * Does NOT save (all methods check this.dryRun first or operate in dry-mode).
 */
import { YandexBusinessClient } from '../src/YandexBusinessClient.js';

let pass = 0, fail = 0;
const log = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`);
  ok ? pass++ : fail++;
};

(async () => {
  const orgId = '139964443366';
  const client = new YandexBusinessClient(orgId, true);
  console.log('═══ Live DOM-scan валидация селекторов ═══\n');

  // 1. Verify setAddressComment input exists (.InfoAddress .ya-business-input__control, lazy-loaded)
  try {
    const page = await (client as any).getPage();
    await (client as any).safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/`);
    await page.waitForTimeout(3000);
    // Scroll to address section to trigger lazy-load
    await page.evaluate(() => {
      const el = document.querySelector('.InfoAddress');
      if (el) el.scrollIntoView({ block: 'center' });
    });
    await page.waitForTimeout(3000); // give map + input time to mount
    const found = await page.evaluate(() => {
      const inp = document.querySelector('.InfoAddress .ya-business-input__control');
      if (!inp) return { found: false };
      const labelEl = inp.closest('.ya-business-input')?.querySelector('.ya-business-input__label');
      return {
        found: true,
        tag: inp.tagName,
        className: (inp as HTMLElement).className?.toString().slice(0, 80),
        label: labelEl?.textContent?.trim().slice(0, 100),
        visible: !!(inp as HTMLElement).offsetParent,
      };
    });
    log('address comment input found in DOM', found.found, JSON.stringify(found).slice(0, 200));
    await page.close();
  } catch (e: any) {
    log('address comment input scan', false, e.message);
  }

  // 2. Verify setRubrics inputs exist (main-rubric, secondary-rubric)
  try {
    const page = await (client as any).getPage();
    await (client as any).safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/`);
    await page.waitForTimeout(3000);
    const found = await page.evaluate(() => {
      const main = document.querySelector('input[name="main-rubric"]');
      const secondary = document.querySelector('input[name="secondary-rubric"]');
      const autocomplete = document.querySelector('.ya-business-select-autocomplete');
      return {
        main: !!main,
        secondary: !!secondary,
        autocomplete: !!autocomplete,
        main_value: (main as HTMLInputElement)?.value,
      };
    });
    log('main-rubric input exists', found.main);
    log('secondary-rubric input exists', found.secondary);
    log('.ya-business-select-autocomplete exists', found.autocomplete);
    log('main-rubric current value = "Маркетинговые услуги"', found.main_value === 'Маркетинговые услуги', `got="${found.main_value}"`);
    await page.close();
  } catch (e: any) {
    log('rubrics inputs scan', false, e.message);
  }

  // 3. Verify setHolidays add button exists (must scroll to section first)
  try {
    const page = await (client as any).getPage();
    await (client as any).safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/`);
    await page.waitForTimeout(3000);
    const found = await page.evaluate(() => {
      // Scroll to holidays first
      const heading = Array.from(document.querySelectorAll('h2,h3,h4'))
        .find(e => /Праздники и\s*нерабочие/i.test(e.textContent || ''));
      if (heading) heading.scrollIntoView({ block: 'center' });
      return new Promise<any>(resolve => setTimeout(() => {
        const addText = document.querySelector('.InfoWorkIntervalsHolidays-AddText');
        const addContainer = document.querySelector('.InfoWorkIntervalsHolidays-Add');
        const existingHolidays = document.querySelectorAll('.WorkIntervalsHoliday').length;
        const calendar = document.querySelector('.ya-business-calendar');
        const checkbox = document.querySelector('.WorkIntervalsHoliday-Checkbox');
        resolve({
          addButton: !!addContainer,
          addContainerVisible: !!(addContainer as HTMLElement)?.offsetParent,
          addText: addText?.textContent?.trim(),
          existingHolidays,
          calendar: !!calendar,
          checkbox: !!checkbox,
        });
      }, 1500));
    });
    log('.InfoWorkIntervalsHolidays-Add exists', found.addButton, `text="${found.addText}"`);
    log('.ya-business-calendar exists', found.calendar);
    log('.WorkIntervalsHoliday-Checkbox exists', found.checkbox);
    log(`existing holidays = ${found.existingHolidays}`,
      found.existingHolidays >= 0, `count=${found.existingHolidays}`);
    await page.close();
  } catch (e: any) {
    log('holidays add button scan', false, e.message);
  }

  // 4. Verify updateMarketingFeatures feature rows exist
  try {
    const page = await (client as any).getPage();
    await (client as any).safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/`);
    await page.waitForTimeout(3500); // give navigation extra time
    const found = await page.evaluate(() => {
      const heading = Array.from(document.querySelectorAll('h2,h3,h4'))
        .find(e => /Особенности/i.test(e.textContent || ''));
      if (heading) heading.scrollIntoView({ block: 'center' });
      return new Promise<any>(resolve => setTimeout(() => {
        const rows = Array.from(document.querySelectorAll('.FeatureName'));
        const sample = rows.slice(0, 8).map(r => (r.textContent || '').trim().slice(0, 40));
        // Count InfoBlockCarcass containers that contain BOTH a FeatureName AND a checkbox
        const containers = Array.from(document.querySelectorAll('.InfoBlockCarcass'))
          .filter(c => c.querySelector('.FeatureName') && c.querySelector('input[type="checkbox"]'));
        resolve({
          total: rows.length,
          withCheckbox: containers.length,
          sample,
        });
      }, 1000));
    });
    log(`FeatureName rows found (${found.total})`, found.total >= 10, `total=${found.total}, with-checkbox=${found.withCheckbox}`);
    console.log(`  ℹ  Sample feature names: ${JSON.stringify(found.sample)}`);
    await page.close();
  } catch (e: any) {
    log('marketing features scan', false, e.message);
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });

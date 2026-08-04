/**
 * BasicDataClient.ts — automate /edit/ (Данные организации).
 *
 * Section URL: https://yandex.ru/sprav/{orgId}/p/edit/
 *
 * Selectors verified by cabinet scan 2026-08-03/04:
 *   - General inputs:    `.ya-business-input input`, `.ya-business-textarea textarea`
 *   - Save button:       `button:has-text("Сохранить")` (first match)
 *   - Rubric input:      `input[name="main-rubric"]`, `input[name="secondary-rubric"]`
 *   - Rubric dropdown:   `.ya-business-geoadv-multiselect-autocomplete-item`
 *   - Holidays add btn:  `.InfoWorkIntervalsHolidays-Add`
 *   - Holiday row:       `.WorkIntervalsHoliday`
 *   - Short name field:  `.ya-business-input:has-text("Короткое название") input`
 *   - i18n buttons:      `button:has-text("На английском")` etc.
 *   - Address comment:   `.InfoAddress .ya-business-input__control` (lazy-loaded)
 *   - Currency:          `.ya-business-select-button:has-text("Российский рубль")`
 *
 * Behavior quirks:
 *   - Rubric autocomplete only fires after `input.click()` + `fill('')` + `type(...)`.
 *   - Holidays add button stays hidden until scrolled into view (same with Rubrics).
 *   - Currency uses dropdown — must click button, then click option in `[role="option"]`.
 *   - i18n inputs mount dynamically after clicking the language button.
 */
import type { Session } from './Session.js';
import { HumanBehavior } from '../HumanBehavior.js';
import type { OrganizationData } from './types.js';

export class BasicDataClient {
  constructor(private readonly session: Session) {}

  /**
   * Read current organization data from the cabinet — name, description,
   * website, emails, phones. Returns flat OrganizationData.
   */
  async getBasicInfo(): Promise<OrganizationData> {
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/`);
      await this.session.handleAuthAndCaptcha(page);

      return await page.evaluate(() => {
        const data: any = {};
        const inputs = Array.from(document.querySelectorAll('input, textarea'));

        const findVal = (labels: string[]) => {
          for (const label of labels) {
            const input = inputs.find((i: any) => {
              const l = i.placeholder || '';
              const parent = i.closest('.ya-business-input, .ya-business-textarea');
              const labelText = parent?.querySelector('label, .ya-business-input__label')?.textContent || '';
              return l.includes(label) || labelText.includes(label);
            });
            if (input) return (input as any).value;
          }
          return '';
        };

        data.name = findVal(['Обычное название', 'Название']);
        data.description = findVal(['Описание', 'О компании']);
        data.website = findVal(['Сайт', 'Веб-сайт']);
        data.emails = [findVal(['Электронная почта', 'Email'])].filter(Boolean);
        data.phones = [findVal(['Телефон'])].filter(Boolean);

        return data as OrganizationData;
      });
    } finally {
      await page.close();
    }
  }

  /**
   * Update basic-info fields. Calls fillAndVerify for each, then saves
   * and reloads the page to confirm persistence.
   *
   * Supports: name, website, email, description, socials{}, phones[].
   * If `data.workInterval` is truthy, clicks the "Круглосуточно" button
   * (covers the only work-mode we expose — multi-mode intervals are NOT covered).
   */
  async updateBasicInfo(data: OrganizationData) {
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/`);
      await this.session.handleAuthAndCaptcha(page);

      console.log('  ⏬ Scrolling page to load all sections...');
      for (let i = 0; i < 5; i++) {
        await HumanBehavior.naturalScroll(page);
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      await HumanBehavior.sleep(1000, 2000);

      const results: Record<string, boolean> = {};

      if (data.workInterval) {
        const nonstopBtn = page.locator('button:has-text("Круглосуточно")').first();
        if (await nonstopBtn.isVisible().catch(() => false)) {
          await HumanBehavior.naturalClick(page, nonstopBtn);
          console.log('  ✓ Режим: Круглосуточно');
          results['workInterval'] = true;
        }
      }

      const simpleFields = ['name', 'website', 'email', 'description'] as const;
      for (const key of simpleFields) {
        const val = key === 'email' ? data.emails?.[0] : data[key];
        if (val) {
          results[key] = await this.session.fillAndVerify(page, key, val as string);
        }
      }

      if (data.socials && typeof data.socials === 'object') {
        for (const [network, url] of Object.entries(data.socials)) {
          results[network] = await this.session.fillAndVerify(page, network, url as string);
        }
      }

      if (data.phones && Array.isArray(data.phones) && data.phones.length > 0) {
        results['phone'] = await this.session.fillAndVerify(page, 'phone', data.phones[0]);
      }

      await page.screenshot({ path: 'data/fill_before_save.png', fullPage: true });

      if (!this.session.dryRun) {
        await this.session.dismissPopups(page);
        const saveBtn = page.locator('button:has-text("Сохранить"), button:has-text("Сохранить изменения")').first();
        if (await saveBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
          console.log('  💾 Clicking SAVE button via dispatchClick...');
          await this.session.dispatchClick(page, saveBtn);
          await page.waitForTimeout(10000);

          console.log('  🔍 REFRESHING and checking persistence...');
          await page.reload({ waitUntil: 'domcontentloaded' });
          await page.waitForTimeout(10000);
          await this.session.dismissPopups(page);
          await page.screenshot({ path: 'data/revert_check.png', fullPage: true });

          if (data.emails?.[0]) {
            const finalOk = await this.session.verifyField(page, 'email', data.emails[0]);
            if (finalOk) console.log('  ✨ Email persistence CONFIRMED');
            else console.log('  ⛔ Email persistence FAILED');
            results['email_persisted'] = finalOk;
          }
          if (data.website) {
            const finalOk = await this.session.verifyField(page, 'website', data.website);
            if (finalOk) console.log('  ✨ Website persistence CONFIRMED');
            else console.log('  ⛔ Website persistence FAILED');
            results['website_persisted'] = finalOk;
          }
        } else {
          console.log('  ⚠ Save button not found');
        }
        await page.screenshot({ path: 'data/fill_after_save_full.png', fullPage: true });
      } else {
        console.log('  ⏩ DRY RUN — save skipped');
      }

      console.log('\n📊 Summary:');
      for (const [k, v] of Object.entries(results)) {
        console.log(`   ${v ? '✅' : '❌'} ${k}`);
      }
    } finally {
      await page.close();
    }
  }

  /**
   * Set the website (URL) field with strict validation.
   * Cabinet URL field: H2 "Сайт и социальные сети" → first input.
   */
  async setWebsite(url: string): Promise<boolean> {
    if (!url || !url.match(/^https?:\/\/.+/i)) {
      console.log(`  ❌ setWebsite: invalid URL "${url}", must start with http:// or https://`);
      return false;
    }
    console.log(`  🌐 setWebsite: "${url}"`);
    if (this.session.dryRun) {
      console.log('  ⏩ DRY RUN');
      return true;
    }
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/`);
      await this.session.handleAuthAndCaptcha(page);
      const ok = await this.session.fillAndVerify(page, 'website', url);
      if (ok) {
        const saveBtn = page.locator('button:has-text("Сохранить"), button:has-text("Сохранить изменения")').first();
        if (await saveBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
          await this.session.dispatchClick(page, saveBtn);
          await page.waitForTimeout(8000);
          console.log('  ✅ Website saved.');
        }
      }
      return ok;
    } finally {
      await page.close();
    }
  }

  /**
   * Set the address comment (Этаж, номер офиса, и т.п.).
   * The input is lazy-loaded after the map renders — must scroll to `.InfoAddress`
   * and wait up to 12s for the input to mount.
   */
  async setAddressComment(text: string): Promise<boolean> {
    console.log(`  📍 setAddressComment: "${text}"`);
    if (this.session.dryRun) {
      console.log('  ⏩ DRY RUN');
      return true;
    }
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/`);
      await page.waitForTimeout(2500);
      await page.evaluate(() => {
        const el = document.querySelector('.InfoAddress');
        if (el) el.scrollIntoView({ block: 'center' });
      });
      const commentInput = page.locator('.InfoAddress .ya-business-input__control').first();
      try {
        await commentInput.waitFor({ state: 'visible', timeout: 12000 });
      } catch {
        console.log('  ❌ setAddressComment: comment input did not appear (map lazy-load timeout)');
        return false;
      }
      await commentInput.fill(text);
      await page.waitForTimeout(400);
      const saveBtn = page.locator('button:has-text("Сохранить"), button:has-text("Сохранить изменения")').first();
      if (await saveBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
        await this.session.dispatchClick(page, saveBtn);
        await page.waitForTimeout(7000);
        console.log('  ✅ Address comment saved.');
        return true;
      }
      console.log('  ⚠️  setAddressComment: no save button visible');
      return false;
    } catch (e: any) {
      console.log(`  ❌ setAddressComment: ${e.message}`);
      return false;
    } finally {
      await page.close();
    }
  }

  /**
   * Set primary + optional secondary rubric via autocomplete.
   * rubrics = { primary: 'Маркетинговые услуги', secondary?: '...' }
   * Rubric names must match the Yandex catalog (partial matches accepted).
   */
  async setRubrics(rubrics: { primary: string; secondary?: string }): Promise<boolean> {
    console.log(
      `  📂 setRubrics: primary="${rubrics.primary}"${rubrics.secondary ? ', secondary="' + rubrics.secondary + '"' : ''}`
    );
    if (this.session.dryRun) {
      console.log('  ⏩ DRY RUN');
      return true;
    }
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/`);
      await page.waitForTimeout(2500);
      await page.evaluate(() => {
        const el = document.querySelector('#info-rubrics,[class*="Rubric" i]');
        if (el) el.scrollIntoView({ block: 'center' });
      });
      await page.waitForTimeout(800);
      const primaryInput = page.locator('input[name="main-rubric"]').first();
      if (!(await primaryInput.count())) {
        console.log('  ❌ setRubrics: primary rubric input not found');
        return false;
      }
      await primaryInput.click();
      await primaryInput.fill('');
      await primaryInput.type(rubrics.primary, { delay: 50 });
      await page.waitForTimeout(1500);
      const dropdownItem = page
        .locator('.ya-business-geoadv-multiselect-autocomplete-item, [class*="autocomplete-item" i]')
        .first();
      if (await dropdownItem.count()) {
        await dropdownItem.click();
        await page.waitForTimeout(500);
      } else {
        console.log('  ⚠️  setRubrics: no autocomplete dropdown appeared for primary');
      }
      if (rubrics.secondary) {
        const secondaryInput = page.locator('input[name="secondary-rubric"]').first();
        if (await secondaryInput.count()) {
          await secondaryInput.click();
          await secondaryInput.fill('');
          await secondaryInput.type(rubrics.secondary, { delay: 50 });
          await page.waitForTimeout(1500);
          const secondaryItem = page.locator('.ya-business-geoadv-multiselect-autocomplete-item').first();
          if (await secondaryItem.count()) {
            await secondaryItem.click();
            await page.waitForTimeout(500);
          }
        }
      }
      const saveBtn = page.locator('button:has-text("Сохранить"), button:has-text("Сохранить изменения")').first();
      if (await saveBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
        await this.session.dispatchClick(page, saveBtn);
        await page.waitForTimeout(7000);
        console.log('  ✅ Rubrics saved.');
        return true;
      }
      console.log('  ⚠️  setRubrics: no save button');
      return false;
    } catch (e: any) {
      console.log(`  ❌ setRubrics: ${e.message}`);
      return false;
    } finally {
      await page.close();
    }
  }

  /**
   * Add holidays (day-offs or special hours).
   * holidays = [{ date: '04.08.2026', closed?: boolean, openFrom?, openTo?, breakFrom?, breakTo? }]
   * Add button stays hidden until "Праздники и нерабочие" section is scrolled into view.
   */
  async setHolidays(
    holidays: Array<{ date: string; closed?: boolean; openFrom?: string; openTo?: string; breakFrom?: string; breakTo?: string }>
  ): Promise<number> {
    console.log(`  🎉 setHolidays: ${holidays.length} holidays`);
    if (holidays.length === 0) return 0;
    if (this.session.dryRun) {
      console.log('  ⏩ DRY RUN');
      return holidays.length;
    }
    const page = await this.session.getPage();
    let added = 0;
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/`);
      await page.waitForTimeout(2500);
      const scrolled = await page.evaluate(() => {
        const heading = Array.from(document.querySelectorAll('h2,h3,h4')).find((e) =>
          /Праздники и\s*нерабочие/i.test(e.textContent || '')
        );
        if (heading) {
          heading.scrollIntoView({ block: 'center' });
          return true;
        }
        return false;
      });
      if (!scrolled) console.log('  ⚠️  holidays heading not found');
      await page.waitForTimeout(1200);
      for (const h of holidays) {
        const addBtn = page.locator('.InfoWorkIntervalsHolidays-Add').first();
        if (!(await addBtn.count())) {
          console.log(`  ⚠️  no add button`);
          break;
        }
        await this.session.dispatchClick(page, addBtn);
        await page.waitForTimeout(700);
        const rows = page.locator('.WorkIntervalsHoliday');
        const rowCount = await rows.count();
        const newRow = rows.nth(rowCount - 1);
        const dateInput = newRow.locator('input[type="tel"]').first();
        if (await dateInput.count()) {
          await dateInput.fill(h.date);
          await page.waitForTimeout(150);
        }
        if (h.closed) {
          const cb = newRow.locator('.WorkIntervalsHoliday-Checkbox').first();
          if (await cb.count()) {
            if (!(await cb.isChecked())) await this.session.dispatchClick(page, cb);
          } else {
            const fb = newRow.locator('input[type="checkbox"]').first();
            if (await fb.count() && !(await fb.isChecked())) await this.session.dispatchClick(page, fb);
          }
        } else {
          const openFrom = newRow.locator('.WorkIntervalsHoliday-InputTime').first();
          if (await openFrom.count() && h.openFrom) await openFrom.fill(h.openFrom);
          const openTo = newRow.locator('.WorkIntervalsHoliday-InputTime').nth(1);
          if (await openTo.count() && h.openTo) await openTo.fill(h.openTo);
          const breakFrom = newRow.locator('.WorkIntervalsHoliday-InputBreak').first();
          if (await breakFrom.count() && h.breakFrom) await breakFrom.fill(h.breakFrom);
          const breakTo = newRow.locator('.WorkIntervalsHoliday-InputBreak').nth(1);
          if (await breakTo.count() && h.breakTo) await breakTo.fill(h.breakTo);
        }
        await page.waitForTimeout(400);
        added++;
      }
      const saveBtn = page.locator('button:has-text("Сохранить"), button:has-text("Сохранить изменения")').first();
      if (await saveBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
        await this.session.dispatchClick(page, saveBtn);
        await page.waitForTimeout(7000);
        console.log(`  ✅ ${added}/${holidays.length} holidays saved.`);
      } else {
        console.log(`  ⚠️  no save button after holidays`);
      }
      return added;
    } catch (e: any) {
      console.log(`  ❌ setHolidays: ${e.message}`);
      return added;
    } finally {
      await page.close();
    }
  }

  /**
   * Set organization name on 7 languages.
   * map keys: en | be | kk | tr | uz | ar | he
   * Each language button opens a separate input below.
   */
  async setI18nName(map: Record<string, string>): Promise<void> {
    const langMap: Record<string, string> = {
      en: 'На английском',
      be: 'На белорусском',
      kk: 'На казахском',
      tr: 'На турецком',
      uz: 'На узбекском',
      ar: 'На арабском',
      he: 'На иврите',
    };
    console.log(`  🌐 setI18nName: ${Object.keys(map).length} languages`);
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/`);
      await this.session.handleAuthAndCaptcha(page);
      await HumanBehavior.naturalScroll(page);

      for (const [code, name] of Object.entries(map)) {
        const buttonText = langMap[code];
        if (!buttonText) {
          console.log(`  ⚠ setI18nName: unknown language code "${code}", skipping`);
          continue;
        }
        console.log(`    ${buttonText} = "${name}"`);
        if (this.session.dryRun) continue;
        const btn = page.locator(`button:has-text("${buttonText}")`).first();
        if (await btn.isVisible({ timeout: 2000 }).catch(() => false)) {
          await HumanBehavior.naturalClick(page, btn);
          await HumanBehavior.sleep(800, 1500);
          const input = page.locator('input[type="text"]:visible').last();
          if (await input.isVisible({ timeout: 2000 }).catch(() => false)) {
            await HumanBehavior.naturalClick(page, input);
            await page.keyboard.press('Control+A');
            await page.keyboard.press('Delete');
            await HumanBehavior.typeLikeHuman(page, input, name);
            await page.keyboard.press('Tab');
            await HumanBehavior.sleep(500, 1000);
          }
        } else {
          console.log(`    ⚠ button "${buttonText}" not found`);
        }
      }

      if (!this.session.dryRun) {
        const saveBtn = page.locator('button:has-text("Сохранить"), button:has-text("Сохранить изменения")').first();
        if (await saveBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
          await this.session.dispatchClick(page, saveBtn);
          await page.waitForTimeout(8000);
          console.log('  ✅ i18n names saved.');
        }
      }
    } finally {
      await page.close();
    }
  }

  /**
   * Set the "Short name" field (max 25 chars, auto-truncated).
   */
  async setShortName(name: string): Promise<boolean> {
    if (!name) {
      console.log('  ❌ setShortName: empty value');
      return false;
    }
    if (name.length > 25) {
      console.log(`  ⚠ setShortName: truncating to 25 chars (was ${name.length})`);
      name = name.substring(0, 25);
    }
    console.log(`  🏷️ setShortName: "${name}"`);
    if (this.session.dryRun) {
      console.log('  ⏩ DRY RUN');
      return true;
    }
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/`);
      await this.session.handleAuthAndCaptcha(page);
      await HumanBehavior.naturalScroll(page);
      const field = page
        .locator('.ya-business-input:has-text("Короткое название") input, label:has-text("Короткое название") + div input')
        .first();
      if (await field.isVisible({ timeout: 2000 }).catch(() => false)) {
        await HumanBehavior.naturalClick(page, field);
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Delete');
        await HumanBehavior.typeLikeHuman(page, field, name);
        await page.keyboard.press('Tab');
        await HumanBehavior.sleep(500, 1000);
        const saveBtn = page.locator('button:has-text("Сохранить"), button:has-text("Сохранить изменения")').first();
        if (await saveBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
          await this.session.dispatchClick(page, saveBtn);
          await page.waitForTimeout(8000);
          console.log('  ✅ Short name saved.');
        }
        return true;
      }
      console.log('  ❌ setShortName: field not found');
      return false;
    } finally {
      await page.close();
    }
  }

  /**
   * Set currency. Default 'RUB'. Most Russian organizations are RUB-only.
   */
  async setCurrency(currency: 'RUB' | 'USD' | 'EUR' = 'RUB'): Promise<boolean> {
    const labels: Record<string, string> = {
      RUB: 'Российский рубль',
      USD: 'Доллар США',
      EUR: 'Евро',
    };
    const label = labels[currency];
    console.log(`  💰 setCurrency: ${currency} (${label})`);
    if (this.session.dryRun) {
      console.log('  ⏩ DRY RUN');
      return true;
    }
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/`);
      await this.session.handleAuthAndCaptcha(page);
      await HumanBehavior.naturalScroll(page);
      const btn = page
        .locator(`.ya-business-select-button:has-text("${label}"), button:has-text("${label}")`)
        .first();
      if (await btn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await HumanBehavior.naturalClick(page, btn);
        await HumanBehavior.sleep(500, 1000);
        const option = page
          .locator(`[role="option"]:has-text("${label}"), .ya-business-select-option:has-text("${label}")`)
          .first();
        if (await option.isVisible({ timeout: 2000 }).catch(() => false)) {
          await HumanBehavior.naturalClick(page, option);
          await HumanBehavior.sleep(500, 1000);
        }
        const saveBtn = page.locator('button:has-text("Сохранить"), button:has-text("Сохранить изменения")').first();
        if (await saveBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
          await this.session.dispatchClick(page, saveBtn);
          await page.waitForTimeout(8000);
          console.log('  ✅ Currency saved.');
        }
        return true;
      }
      console.log(`  ❌ setCurrency: button "${label}" not found`);
      return false;
    } finally {
      await page.close();
    }
  }
}
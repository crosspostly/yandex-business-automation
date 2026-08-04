/**
 * FeaturesClient.ts — automate /edit/ → "Особенности и реквизиты" + "Доступность".
 *
 * Section URL: https://yandex.ru/sprav/{orgId}/p/edit/ (same page as basic data)
 *
 * Selectors verified by cabinet scan 2026-08-03/04:
 *   - Row container:        `.InfoBlockCarcass-Row[feature-name="..."]`
 *   - Feature name label:   `.FeatureName` (29 rows total)
 *   - Control type 1:       `input[type="checkbox"]` (simple boolean)
 *   - Control type 2:       `.ya-business-select_mode_check .ya-business-select-button`
 *                            (toggle — state inferred from sibling hidden input value)
 *   - Control type 3:       `.ya-business-tab-line-item` with text "Есть"/"Нет"
 *   - Save:                 `button:has-text("Сохранить")`
 *
 * FAQ (`syncFAQ`) targets a separate URL `/edit/faq/` which may not exist for
 * every org — we attempt the call but treat it as legacy.
 */
import type { Session } from './Session.js';
import { HumanBehavior } from '../HumanBehavior.js';

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export class FeaturesClient {
  constructor(private readonly session: Session) {}

  /**
   * Update Особенности / Маркетинговые услуги / Доступность toggle rows.
   * featuresMap = { 'wifi': 'Есть', 'parking': 'Нет', ... }
   * Supports tab-line-items, radio groups, and generic buttons.
   */
  async updateFeatures(featuresMap: Record<string, string | string[]>) {
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/`);
      await this.session.handleAuthAndCaptcha(page);

      console.log('  ⏬ Scrolling to Features section...');
      const section = page
        .locator('h2:has-text("Особенности"), h2:has-text("Маркетинговые услуги"), .Separator + .InfoBlockCarcass')
        .first();
      await section.scrollIntoViewIfNeeded();
      await page.waitForTimeout(2000);

      for (const [name, value] of Object.entries(featuresMap)) {
        const row = page.locator(`.InfoBlockCarcass-Row[feature-name="${name}"]`).first();
        if (await row.isVisible()) {
          console.log(`    ⚙️ Updating feature "${name}" to "${value}"`);
          if (typeof value === 'string') {
            const tabOption = row.locator(`.ya-business-tab-line-item:has-text("${value}")`).first();
            if (await tabOption.isVisible()) {
              await tabOption.click();
            } else {
              const radioOption = row.locator(`.ya-business-radio:has-text("${value}")`).first();
              if (await radioOption.isVisible()) {
                await radioOption.click();
              } else {
                const genericBtn = row.locator(`button:has-text("${value}"), span:has-text("${value}")`).first();
                if (await genericBtn.isVisible()) await genericBtn.click();
              }
            }
          }
          await page.waitForTimeout(1000);
        }
      }

      const saveBtn = page.locator('button:has-text("Сохранить")').first();
      if (await saveBtn.isVisible() && !this.session.dryRun) {
        console.log('    💾 Clicking Save...');
        await this.session.dispatchClick(page, saveBtn);
        await page.waitForTimeout(5000);
        console.log('    ✅ Features saved.');
      }
    } finally {
      await page.close();
    }
  }

  /**
   * Bulk re-confirm all features by clicking their currently-active option.
   * Refreshes the "last updated" signal without changing values.
   */
  async confirmAttributes() {
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/`);
      console.log('  🔄 Bulk confirming all features...');

      const rows = await page.locator('.InfoBlockCarcass-Row[feature-name]').all();
      console.log(`    📊 Found ${rows.length} feature rows.`);

      for (const row of rows) {
        const name = await row.getAttribute('feature-name');
        const activeItem = row
          .locator(
            '.ya-business-tab-line-item_checked, .ya-business-tab-line-item_active, .ya-business-radio_checked, [class*="_checked"], [class*="_active"]'
          )
          .first();

        if (await activeItem.isVisible()) {
          const text = (await activeItem.innerText()).trim();
          console.log(`    👉 Re-confirming "${name}" (Value: ${text})`);
          await activeItem.click();
          await page.waitForTimeout(500);
        }
      }

      const saveBtn = page.locator('button:has-text("Сохранить")').first();
      if (await saveBtn.isVisible() && !this.session.dryRun) {
        await this.session.dispatchClick(page, saveBtn);
        await page.waitForTimeout(5000);
        console.log('    ✅ All attributes confirmed/refreshed.');
      }
    } finally {
      await page.close();
    }
  }

  /**
   * Update accessibility features (7 fields).
   * map keys: parking | entrance | toilet | callButton | elevator | ramp | indoor
   * map values: 'yes' | 'no' | 'partial'
   * Internally delegates to `updateFeatures` with translated feature-name + values.
   */
  async updateAccessibility(map: Record<string, 'yes' | 'no' | 'partial'>): Promise<void> {
    const translate: Record<string, string> = {
      parking: 'parking_disabled',
      entrance: 'wheelchair_access',
      toilet: 'toilet_for_disabled',
      callButton: 'call_button',
      elevator: 'elevator_wheelchair_accessible',
      ramp: 'ramp',
      indoor: 'wheelchair_accessible_vocabulary',
    };
    const featuresMap: Record<string, string> = {};
    for (const [k, v] of Object.entries(map)) {
      const featureName = translate[k];
      if (!featureName) {
        console.log(`  ⚠ updateAccessibility: unknown key "${k}", skipping`);
        continue;
      }
      if (featureName === 'wheelchair_access') {
        featuresMap[featureName] = v === 'yes' ? 'доступно' : 'недоступно';
      } else if (featureName === 'wheelchair_accessible_vocabulary') {
        featuresMap[featureName] = v === 'yes' ? 'доступно' : v === 'partial' ? 'частично доступно' : 'недоступно';
      } else {
        featuresMap[featureName] = v === 'yes' ? 'Есть' : 'Нет';
      }
    }
    console.log(`  ♿ updateAccessibility: ${JSON.stringify(featuresMap)}`);
    await this.updateFeatures(featuresMap);
  }

  /**
   * Snake_case aliases for marketing features — keeps English keys ergonomic.
   * (Exposed as static so callers can resolve "wifi" → "Wi-Fi" without instantiating.)
   */
  static readonly FEATURE_KEY_ALIASES: Record<string, string> = {
    wifi: 'Wi-Fi',
    animals: 'посещение с животными',
    parking: 'парковка',
    delivery: 'доставка',
    gift: 'подарочный сертификат',
    'gift-certificate': 'подарочный сертификат',
    prepayment: 'предварительная запись',
    'free-consult': 'бесплатная консультация',
    'card-payment': 'Оплата картой',
    'payment-methods': 'способ оплаты',
    legal: 'Юридическая информация',
    currency: 'Валюта',
  };

  /**
   * Update marketing/business features (~26 toggles).
   * features = { 'посещение с животными': true, 'Wi-Fi': false, ... }
   * Supports three control patterns: checkbox / toggle button / "Есть"-"Нет" tabs.
   */
  async updateMarketingFeatures(
    features: Record<string, boolean>
  ): Promise<{ updated: number; skipped: number }> {
    console.log(`  🔘 updateMarketingFeatures: ${Object.keys(features).length} features`);
    if (this.session.dryRun) {
      console.log('  ⏩ DRY RUN');
      return { updated: Object.keys(features).length, skipped: 0 };
    }
    const page = await this.session.getPage();
    let updated = 0,
      skipped = 0;
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/`);
      await page.waitForTimeout(2500);
      await page.evaluate(() => {
        const el = Array.from(document.querySelectorAll('h2,h3,h4')).find((e) =>
          /Особенности и\s*реквизиты/i.test(e.textContent || '')
        );
        if (el) el.scrollIntoView({ block: 'center' });
      });
      await page.waitForTimeout(800);
      for (const [rawName, value] of Object.entries(features)) {
        const name = FeaturesClient.FEATURE_KEY_ALIASES[rawName] ?? rawName;
        const row = page
          .locator('.InfoBlockCarcass-Row', {
            has: page.locator('.FeatureName', { hasText: new RegExp(escapeRegExp(name), 'i') }),
          })
          .first();
        if (!(await row.count())) {
          skipped++;
          continue;
        }
        const cb = row.locator('input[type="checkbox"]').first();
        const toggleBtn = row.locator('.ya-business-select_mode_check .ya-business-select-button').first();
        const tabYes = row.locator('.ya-business-tab-line-item:has-text("Есть")').first();
        const tabNo = row.locator('.ya-business-tab-line-item:has-text("Нет")').first();
        if (await cb.count()) {
          const isChecked = await cb.isChecked();
          if (isChecked !== value) {
            await this.session.dispatchClick(page, cb);
            await page.waitForTimeout(200);
          }
          updated++;
        } else if (await toggleBtn.count()) {
          const hidden = row.locator('input[type="hidden"]').first();
          const currentValue = (await hidden.count()) ? await hidden.inputValue() : '';
          const isOn = !!currentValue;
          if (isOn !== value) {
            await this.session.dispatchClick(page, toggleBtn);
            await page.waitForTimeout(250);
          }
          updated++;
        } else if (await tabYes.count() || await tabNo.count()) {
          const target = value ? tabYes : tabNo;
          if (await target.count()) {
            await this.session.dispatchClick(page, target);
            await page.waitForTimeout(200);
          } else {
            skipped++;
            continue;
          }
          updated++;
        } else {
          skipped++;
          continue;
        }
      }
      const saveBtn = page.locator('button:has-text("Сохранить"), button:has-text("Сохранить изменения")').first();
      if (await saveBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
        await this.session.dispatchClick(page, saveBtn);
        await page.waitForTimeout(7000);
        console.log(`  ✅ ${updated} features updated, ${skipped} skipped.`);
      }
      return { updated, skipped };
    } catch (e: any) {
      console.log(`  ❌ updateMarketingFeatures: ${e.message}`);
      return { updated, skipped };
    } finally {
      await page.close();
    }
  }

  /**
   * Legacy FAQ sync — `/edit/faq/` URL may not exist for every org.
   * Adds questions+answers via the "Добавить вопрос" button.
   * Kept for completeness; not part of standard automation scope.
   */
  async syncFAQ(faq: { question: string; answer: string }[]) {
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/faq/`);
      await this.session.handleAuthAndCaptcha(page);

      console.log(`  ❓ Syncing ${faq.length} FAQ items...`);

      for (const item of faq) {
        const exists = await page
          .locator(`div:has-text("${item.question}")`)
          .first()
          .isVisible()
          .catch(() => false);
        if (exists) {
          console.log(`    ⏭️ FAQ item already exists: "${item.question.substring(0, 30)}..."`);
          continue;
        }

        console.log(`    ➕ Adding FAQ: "${item.question.substring(0, 30)}..."`);
        const addBtn = page.locator('button:has-text("Добавить вопрос"), button:has-text("Задать вопрос")').first();
        if (await addBtn.isVisible()) {
          await HumanBehavior.naturalClick(page, addBtn);
          await HumanBehavior.sleep(1000, 2000);

          const qInput = page.locator('textarea[placeholder*="вопрос"], input[placeholder*="вопрос"]').first();
          const aInput = page.locator('textarea[placeholder*="ответ"], input[placeholder*="ответ"]').first();

          if ((await qInput.isVisible()) && (await aInput.isVisible())) {
            await HumanBehavior.typeLikeHuman(page, qInput, item.question);
            await HumanBehavior.sleep(500, 1000);
            await HumanBehavior.typeLikeHuman(page, aInput, item.answer);

            if (!this.session.dryRun) {
              const saveBtn = page
                .locator('button:has-text("Сохранить"), button:has-text("Опубликовать")')
                .last();
              await HumanBehavior.naturalClick(page, saveBtn);
              await HumanBehavior.sleep(3000, 5000);
            }
          }
        }
      }
      console.log('  ✅ FAQ synchronization complete.');
    } finally {
      await page.close();
    }
  }
}
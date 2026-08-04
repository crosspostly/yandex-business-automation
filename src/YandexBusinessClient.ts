import { chromium } from 'playwright-extra';
import type { Browser, Page, Locator } from 'playwright';
import stealth from 'puppeteer-extra-plugin-stealth';
import * as path from 'path';
import fs from 'fs';
// @ts-ignore
import piexif from 'piexifjs';
import { HumanBehavior } from './HumanBehavior.js';

/** Escape special RegExp characters so user-supplied strings can be safely embedded in a regex. */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

chromium.use(stealth());

export interface OrganizationData {
  name?: string;
  names?: Record<string, string>; 
  description?: string;
  website?: string;
  phones?: string[];
  socials?: Record<string, string>;
  emails?: string[];
  rubrics?: string[]; 
  workInterval?: string; 
  [key: string]: any; 
}

export interface EventData { title: string; description: string; photoPath?: string; }
export interface PromotionData { title: string; description: string; photoPath?: string; }
export interface ArticleData { title: string; content: string; photos: string[]; }

export interface RawReview {
  id: string;
  text: string;
  rating?: number;
  author?: string;
  date?: string;
  has_existing_reply: boolean;
}

export interface ReplyResult {
  ok: boolean;
  review_id: string;
  dry_run: boolean;
  text?: string;
  error?: string;
}

export class YandexBusinessClient {
  private orgId: string;
  private browser: Browser | null = null;
  private dryRun: boolean;
  private coords: { lat: number, lon: number } | null = null;
  private sessionVerified: boolean = false;

  constructor(orgId: string, dryRun: boolean = false) {
    this.orgId = orgId;
    this.dryRun = dryRun;
  }

  setCoordinates(lat: number, lon: number) { this.coords = { lat, lon }; }

  /**
   * Proactive session health check.
   * Returns true if session is valid, false otherwise.
   */
  async checkSessionHealth(): Promise<{ ok: boolean, reason?: string }> {
    const storageStatePath = path.resolve(process.cwd(), 'cookies/yandex.json');
    if (!fs.existsSync(storageStatePath)) {
        return { ok: false, reason: 'Session file missing' };
    }

    const page = await this.getPage();
    try {
        // Navigate to a neutral page within the organization
        await page.goto(`https://yandex.ru/sprav/${this.orgId}/p/edit/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await HumanBehavior.sleep(2000, 4000);
        
        const url = page.url();
        if (url.includes('passport.yandex.ru')) {
            return { ok: false, reason: 'Redirected to Passport (Session Expired)' };
        }

        const captchaVisible = await page.locator('.CheckboxCaptcha, .smartcaptcha-body').first().isVisible();
        if (captchaVisible) {
            return { ok: false, reason: 'Captcha encountered' };
        }

        // Check for specific element indicating we are in the cabinet
        const title = await page.title();
        const editFormVisible = await page.locator('.OrganizationEdit, [class*="EditPage"], [class*="Form"]').first().isVisible();
        const sidebarVisible = await page.locator('[class*="Sidebar"]').first().isVisible();

        if (title.includes('Яндекс Бизнес') || title.includes('Главная') || editFormVisible || sidebarVisible) {
            this.sessionVerified = true;
            return { ok: true };
        }

        return { ok: false, reason: 'Unknown state - cabinet not detected' };
    } catch (e: any) {
        return { ok: false, reason: `Error: ${e.message}` };
    } finally {
        await page.close();
    }
  }

  private async getPage(): Promise<Page> {
    const storageStatePath = path.resolve(process.cwd(), 'cookies/yandex.json');
    if (!fs.existsSync(storageStatePath)) throw new Error(`Session file not found.`);
    if (!this.browser) this.browser = await chromium.launch({ 
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-http2'] 
    });
    const context = await this.browser.newContext({ storageState: storageStatePath, viewport: { width: 1920, height: 1080 } });
    return await context.newPage();
  }

  async takeScreenshot(name: string) {
    const page = await this.getPage();
    try {
      const screenshotPath = path.resolve(process.cwd(), `data/${name}.png`);
      await page.screenshot({ path: screenshotPath, fullPage: true });
      console.log(`  📸 Screenshot saved to: ${screenshotPath}`);
    } finally {
      await page.close();
    }
  }

  async navigateToStories() {
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/stories/`);
      await page.waitForTimeout(5000);
      return page;
    } catch (e) {
      await page.close();
      throw e;
    }
  }

  async updateFeatures(featuresMap: Record<string, string | string[]>) {
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/`);
      await this.handleAuthAndCaptcha(page);

      console.log('  ⏬ Scrolling to Features section...');
      const section = page.locator('h2:has-text("Особенности"), h2:has-text("Маркетинговые услуги"), .Separator + .InfoBlockCarcass').first();
      await section.scrollIntoViewIfNeeded();
      await page.waitForTimeout(2000);

      for (const [name, value] of Object.entries(featuresMap)) {
          const row = page.locator(`.InfoBlockCarcass-Row[feature-name="${name}"]`).first();
          if (await row.isVisible()) {
              console.log(`    ⚙️ Updating feature "${name}" to "${value}"`);
              if (typeof value === 'string') {
                  // Try tab line items first
                  const tabOption = row.locator(`.ya-business-tab-line-item:has-text("${value}")`).first();
                  if (await tabOption.isVisible()) {
                      await tabOption.click();
                  } else {
                      // Try radio group items
                      const radioOption = row.locator(`.ya-business-radio:has-text("${value}")`).first();
                      if (await radioOption.isVisible()) {
                          await radioOption.click();
                      } else {
                         // Try generic buttons/spans inside row
                         const genericBtn = row.locator(`button:has-text("${value}"), span:has-text("${value}")`).first();
                         if (await genericBtn.isVisible()) await genericBtn.click();
                      }
                  }
              }
              await page.waitForTimeout(1000);
          }
      }

      const saveBtn = page.locator('button:has-text("Сохранить")').first();
      if (await saveBtn.isVisible() && !this.dryRun) {
          console.log('    💾 Clicking Save...');
          await this.dispatchClick(page, saveBtn);
          await page.waitForTimeout(5000);
          console.log('    ✅ Features saved.');
      }
    } finally { await page.close(); }
  }

  /**
   * Bulk confirmation of all features to refresh "last updated" signal.
   */
  async confirmAttributes() {
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/`);
      console.log('  🔄 Bulk confirming all features...');
      
      const rows = await page.locator('.InfoBlockCarcass-Row[feature-name]').all();
      console.log(`    📊 Found ${rows.length} feature rows.`);

      for (const row of rows) {
          const name = await row.getAttribute('feature-name');
          // Look for already selected items
          const activeItem = row.locator('.ya-business-tab-line-item_checked, .ya-business-tab-line-item_active, .ya-business-radio_checked, [class*="_checked"], [class*="_active"]').first();
          
          if (await activeItem.isVisible()) {
              const text = (await activeItem.innerText()).trim();
              console.log(`    👉 Re-confirming "${name}" (Value: ${text})`);
              await activeItem.click();
              await page.waitForTimeout(500);
          }
      }

      const saveBtn = page.locator('button:has-text("Сохранить")').first();
      if (await saveBtn.isVisible() && !this.dryRun) {
          await this.dispatchClick(page, saveBtn);
          await page.waitForTimeout(5000);
          console.log('    ✅ All attributes confirmed/refreshed.');
      }
    } finally { await page.close(); }
  }

  /**
   * Automates the FAQ (Questions and Answers) section.
   * Since there is no API, it uses UI automation to add questions and answers.
   */
  async syncFAQ(faq: { question: string; answer: string }[]) {
    const page = await this.getPage();
    try {
      // FAQ is often under 'reviews' or a separate tab in some cabinet versions, 
      // but usually, it's a standalone section in the edit interface.
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/faq/`);
      await this.handleAuthAndCaptcha(page);

      console.log(`  ❓ Syncing ${faq.length} FAQ items...`);
      
      for (const item of faq) {
          const exists = await page.locator(`div:has-text("${item.question}")`).first().isVisible().catch(() => false);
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
              
              if (await qInput.isVisible() && await aInput.isVisible()) {
                  await HumanBehavior.typeLikeHuman(page, qInput, item.question);
                  await HumanBehavior.sleep(500, 1000);
                  await HumanBehavior.typeLikeHuman(page, aInput, item.answer);
                  
                  if (!this.dryRun) {
                      const saveBtn = page.locator('button:has-text("Сохранить"), button:has-text("Опубликовать")').last();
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

  async close() { if (this.browser) await this.browser.close(); }

  private async dispatchClick(page: Page, selector: string | Locator) {
    const loc = typeof selector === 'string' ? page.locator(selector).first() : selector;
    try {
        await HumanBehavior.naturalClick(page, loc);
    } catch (e) {
        console.log('    ⚠ Natural click failed, falling back to dispatchEvent');
        await loc.evaluate(el => {
            el.scrollIntoView();
            const opts = { bubbles: true, cancelable: true, view: window };
            el.dispatchEvent(new MouseEvent('mousedown', opts));
            el.dispatchEvent(new MouseEvent('mouseup', opts));
            el.dispatchEvent(new MouseEvent('click', opts));
        });
    }
  }

  private async dismissPopups(page: Page): Promise<void> {
    await page.evaluate(() => {
      const selectors = [
        '.ya-business-ui-popup__screen-overlay',
        '.Paranja',
        '.InfoModal',
        '.InfoModal-Overlay',
        '.InfoModal-Content',
        '.NotificationPopup',
      ];
      for (const sel of selectors) { 
        document.querySelectorAll(sel).forEach(el => { 
            const htmlEl = el as HTMLElement;
            if (!htmlEl.classList.contains('AddStoryForm') && !htmlEl.closest('.AddStoryForm')) {
                htmlEl.style.display = 'none'; 
            }
        }); 
      }
      // Handle the generic [data-state="popup-visible"] separately and carefully
      document.querySelectorAll('[data-state="popup-visible"]').forEach(el => {
          const htmlEl = el as HTMLElement;
          if (!htmlEl.classList.contains('AddStoryForm') && !htmlEl.closest('.AddStoryForm')) {
              htmlEl.style.display = 'none';
          }
      });
      document.body.style.overflow = 'auto';
    });
  }

  private async safeGoto(page: Page, url: string): Promise<void> {
    console.log(`  → Navigating to ${url}`);
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await HumanBehavior.sleep(3000, 5000);
      await this.dismissPopups(page);
    } catch (e: any) { console.log(`  ⚠ Navigation warning: ${e.message}`); }
  }

  private async handleAuthAndCaptcha(page: Page): Promise<void> {
    const url = page.url();
    if (url.includes('passport.yandex.ru')) throw new Error('Authentication failed - cookies expired');
    const captchaVisible = await page.locator('.CheckboxCaptcha, .smartcaptcha-body').first().isVisible().catch(() => false);
    if (captchaVisible) throw new Error('Captcha encountered - automation blocked');
    
    // Check if we are stuck on some "update data" modal that Yandex sometimes shows
    const updateModal = page.locator('button:has-text("Все данные верны"), button:has-text("Подтвердить")').first();
    if (await updateModal.isVisible()) {
        console.log('  🛡️ Auto-confirming Yandex "data is correct" modal...');
        await HumanBehavior.naturalClick(page, updateModal);
        await HumanBehavior.sleep(1000, 2000);
    }
  }

  private injectGeoTags(photoPath: string): string {
    if (!this.coords) return photoPath;
    try {
        const absolutePath = path.resolve(photoPath);
        if (!photoPath.toLowerCase().match(/\.(jpg|jpeg)$/)) return photoPath;
        const jpeg = fs.readFileSync(absolutePath).toString("binary");
        const lat = this.coords.lat; const lng = this.coords.lon;
        const latDeg = Math.floor(Math.abs(lat)); const latMin = Math.floor((Math.abs(lat) - latDeg) * 60); const latSec = Math.round(((Math.abs(lat) - latDeg) * 60 - latMin) * 60 * 100);
        const lngDeg = Math.floor(Math.abs(lng)); const lngMin = Math.floor((Math.abs(lng) - lngDeg) * 60); const lngSec = Math.round(((Math.abs(lng) - lngDeg) * 60 - lngMin) * 60 * 100);
        const gps: any = {};
        gps[piexif.GPSIFD.GPSLatitudeRef] = lat >= 0 ? 'N' : 'S'; gps[piexif.GPSIFD.GPSLatitude] = [[latDeg, 1], [latMin, 1], [latSec, 100]];
        gps[piexif.GPSIFD.GPSLongitudeRef] = lng >= 0 ? 'E' : 'W'; gps[piexif.GPSIFD.GPSLongitude] = [[lngDeg, 1], [lngMin, 1], [lngSec, 100]];
        const exifObj = {"GPS": gps}; const exifBytes = piexif.dump(exifObj); const newJpeg = piexif.insert(exifBytes, jpeg);
        const geoPath = photoPath.replace(/\.(jpg|jpeg)/i, '_geo.jpg'); fs.writeFileSync(geoPath, newJpeg, "binary");
        return geoPath;
    } catch (e) { return photoPath; }
  }

  private async getFieldValue(field: Locator): Promise<string> {
    try {
      const tag = await field.evaluate(el => el.tagName.toLowerCase());
      if (tag === 'input' || tag === 'textarea') {
        return await field.inputValue();
      } else {
        return await field.innerText();
      }
    } catch {
      return '';
    }
  }

  private getPossibleLabels(labelText: string): string[] {
    const labelMap: Record<string, string[]> = {
        'description': ['Описание', 'О компании', 'Коротко о месте'],
        'website': ['Сайт', 'Веб-сайт', 'Ссылка на сайт', 'URL'],
        'name': ['Обычное название', 'Название'],
        'title': ['Название', 'Заголовок'],
        'email': ['Электронная почта', 'Email', 'E-mail'],
        'phone': ['Телефон', 'Контактный телефон'],
        'vk': ['ВКонтакте', 'VK', 'vk.com'],
        'shortName': ['Короткое название'],
      };
      return labelMap[labelText] || [labelText];
  }

  /**
   * Only reads the value from the field, NO typing.
   */
  private async verifyField(page: Page, labelText: string, expectedValue: string): Promise<boolean> {
    const possibleLabels = this.getPossibleLabels(labelText);
    
    for (const finalLabel of possibleLabels) {
        const selectors = [
          `label:has-text("${finalLabel}")`,
          `div:has-text("${finalLabel}")`,
          `span:has-text("${finalLabel}")`,
          `[placeholder*="${finalLabel}"]`
        ];
        
        for (const sel of selectors) {
          const possible = page.locator(sel).last().locator('input, textarea, [contenteditable="true"]').first();
          if (await possible.isVisible({ timeout: 500 }).catch(() => false)) {
            const val = await this.getFieldValue(possible);
            const normalize = (s: string) => s.toLowerCase().replace(/https?:\/\/(www\.)?/, '').replace(/\/$/, '').replace(/\D/g, '');
            if (val.toLowerCase().includes(expectedValue.toLowerCase()) || normalize(val) === normalize(expectedValue)) {
                return true;
            }
          }
        }
    }
    return false;
  }

  /**
   * Robustly fill a field and verify it.
   */
  private async fillAndVerify(page: Page, labelText: string, value: string, maxTries = 3): Promise<boolean> {
    const possibleLabels = this.getPossibleLabels(labelText);
    console.log(`  📝 Target: "${labelText}" (${possibleLabels.join('/')}) → "${value.substring(0, 50)}${value.length > 50 ? '...' : ''}"`);

    for (let attempt = 1; attempt <= maxTries; attempt++) {
      try {
        await this.dismissPopups(page);
        
        let field: Locator | null = null;
        for (const finalLabel of possibleLabels) {
            const selectors = [
              `.ya-business-input:has-text("${finalLabel}") input`,
              `.ya-business-textarea:has-text("${finalLabel}") textarea`,
              `.ya-business-input:has-text("${finalLabel}") [contenteditable="true"]`,
              `label:has-text("${finalLabel}") + div input`,
              `label:has-text("${finalLabel}") + div textarea`,
              `label:has-text("${finalLabel}") input`,
              `label:has-text("${finalLabel}") textarea`,
              `div:has-text("${finalLabel}") + div input`,
              `div:has-text("${finalLabel}") + div textarea`,
              `[placeholder*="${finalLabel}"]`
            ];
            
            for (const sel of selectors) {
              const possible = page.locator(sel).first();
              if (await possible.isVisible({ timeout: 500 }).catch(() => false)) {
                field = possible;
                break;
              }
            }
            if (field) break;
        }

        if (!field) {
          console.log(`    (Attempt ${attempt}) Field "${labelText}" not found. Looking for "Добавить" button...`);
          for (const finalLabel of possibleLabels) {
              const sectionHeader = page.locator(`h2:has-text("${finalLabel}"), h3:has-text("${finalLabel}"), div:has-text("${finalLabel}")`).first();
              if (await sectionHeader.isVisible().catch(() => false)) {
                await sectionHeader.scrollIntoViewIfNeeded();
                const container = sectionHeader.locator('xpath=..');
                const addBtn = container.locator('button:has-text("Добавить")').first();
                if (await addBtn.isVisible().catch(() => false)) {
                  await addBtn.evaluate(el => (el as HTMLElement).click());
                  await page.waitForTimeout(1000);
                  break; 
                }
              }
          }
          // Special fallback for Website/Socials
          if (!field && (labelText === 'website' || labelText === 'vk')) {
             const socialSection = page.locator('h2:has-text("Сайт и социальные сети")').first();
             if (await socialSection.isVisible().catch(() => false)) {
                await socialSection.scrollIntoViewIfNeeded();
                const addBtn = socialSection.locator('xpath=..').locator('button:has-text("Добавить")').first(); 
                if (await addBtn.isVisible().catch(() => false)) {
                   await addBtn.evaluate(el => (el as HTMLElement).click());
                   await page.waitForTimeout(1000);
                }
             }
          }
        }

        if (field) {
          // If we found one, let's find ALL and fill them using localized labels
          const targets: Locator[] = [];
          for (const label of possibleLabels) {
              const selectors = [
                `.ya-business-input:has-text("${label}") input`,
                `.ya-business-textarea:has-text("${label}") textarea`,
                `label:has-text("${label}") + div input`,
                `label:has-text("${label}") + div textarea`,
                `[placeholder*="${label}"]`
              ];
              for (const sel of selectors) {
                  const found = await page.locator(sel).all();
                  targets.push(...found);
              }
          }
          
          console.log(`    (Attempt ${attempt}) Found ${targets.length} possible inputs for "${labelText}". Filling all...`);
          
          for (const t of targets) {
              try {
                  if (await t.isVisible({ timeout: 1000 })) {
                      await t.scrollIntoViewIfNeeded();
                      await HumanBehavior.naturalClick(page, t);
                      await page.keyboard.press('Control+A');
                      await page.keyboard.press('Delete');
                      await HumanBehavior.typeLikeHuman(page, t, value);
                      await page.keyboard.press('Enter');
                      await HumanBehavior.sleep(500, 1000);
                  }
              } catch (e) {}
          }
          
          await HumanBehavior.sleep(1000, 2000);
          const actualValue = await this.getFieldValue(targets[0] || field);
          const html = await (targets[0] || field).evaluate(el => el.outerHTML);
          console.log(`    🔍 DEBUG Field HTML: ${html.substring(0, 200)}...`);
          const normalize = (s: string) => s.toLowerCase().replace(/https?:\/\/(www\.)?/, '').replace(/\/$/, '').replace(/\D/g, '');
          const cleanActual = actualValue.toLowerCase().replace(/https?:\/\/(www\.)?/, '').replace(/\/$/, '');
          const cleanExpected = value.toLowerCase().replace(/https?:\/\/(www\.)?/, '').replace(/\/$/, '');
          
          if (cleanActual.includes(cleanExpected) || cleanExpected.includes(cleanActual) || (normalize(actualValue) === normalize(value) && normalize(value).length > 0)) {
            console.log(`    ✅ Verified local: "${actualValue.substring(0, 40)}..."`);
            return true;
          } else {
            console.log(`    ⚠ Verification failed (Attempt ${attempt}): Expected "${value.substring(0, 20)}", got "${actualValue.substring(0, 20)}"`);
          }
        }
      } catch (e: any) { console.log(`    ⚠ Error in attempt ${attempt}: ${e.message}`); }
      await page.evaluate(() => window.scrollBy(0, 400));
      await page.waitForTimeout(500);
    }
    console.log(`    ❌ Failed to fill/verify "${labelText}" after ${maxTries} attempts`);
    return false;
  }

  /**
   * Reads current organization data from the cabinet.
   */
  async getBasicInfo(): Promise<OrganizationData> {
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/`);
      await this.handleAuthAndCaptcha(page);
      
      return await page.evaluate(() => {
        const data: any = {};
        const inputs = Array.from(document.querySelectorAll('input, textarea'));
        
        const findVal = (labels: string[]) => {
            for (const label of labels) {
                const input = inputs.find((i: any) => {
                    const l = i.placeholder || "";
                    const parent = i.closest('.ya-business-input, .ya-business-textarea');
                    const labelText = parent?.querySelector('label, .ya-business-input__label')?.textContent || "";
                    return l.includes(label) || labelText.includes(label);
                });
                if (input) return (input as any).value;
            }
            return "";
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

  async updateBasicInfo(data: OrganizationData) {
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/`);
      await this.handleAuthAndCaptcha(page);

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

      // Fill simple string fields
      const simpleFields = ['name', 'website', 'email', 'description'] as const;
      for (const key of simpleFields) {
        const val = key === 'email' ? (data.emails?.[0]) : data[key];
        if (val) {
          results[key] = await this.fillAndVerify(page, key, val as string);
        }
      }

      if (data.socials && typeof data.socials === 'object') {
        for (const [network, url] of Object.entries(data.socials)) {
          results[network] = await this.fillAndVerify(page, network, url as string);
        }
      }

      if (data.phones && Array.isArray(data.phones) && data.phones.length > 0) {
        results['phone'] = await this.fillAndVerify(page, 'phone', data.phones[0]);
      }

      await page.screenshot({ path: 'data/fill_before_save.png', fullPage: true });
      
      if (!this.dryRun) {
        await this.dismissPopups(page);
        const saveBtn = page.locator('button:has-text("Сохранить"), button:has-text("Сохранить изменения")').first();
        if (await saveBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
          console.log('  💾 Clicking SAVE button via dispatchClick...');
          await this.dispatchClick(page, saveBtn);
          await page.waitForTimeout(10000); // 10s wait for persistence
          
          console.log('  🔍 REFRESHING and checking persistence...');
          await page.reload({ waitUntil: 'domcontentloaded' });
          await page.waitForTimeout(10000); // 10s for heavy page load
          await this.dismissPopups(page);
          await page.screenshot({ path: 'data/revert_check.png', fullPage: true });

          if (data.emails?.[0]) {
             const finalOk = await this.verifyField(page, 'email', data.emails[0]);
             if (finalOk) console.log('  ✨ Email persistence CONFIRMED');
             else console.log('  ⛔ Email persistence FAILED');
             results['email_persisted'] = finalOk;
          }
          if (data.website) {
             const finalOk = await this.verifyField(page, 'website', data.website);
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
      for (const [k, v] of Object.entries(results)) { console.log(`   ${v ? '✅' : '❌'} ${k}`); }

    } finally { await page.close(); }
  }

  async uploadPhotosByCategory(photoPaths: string[], category: string) {
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/photos?tag=${category}`);
      await this.dismissPopups(page);
      
      for (const p of photoPaths) {
          const absolutePath = path.resolve(this.injectGeoTags(p));
          console.log(`    📤 Uploading ${p} to ${category}...`);
          
          let uploadInput = page.locator(`#photo-attach-${category}`).first();
          if (!(await uploadInput.isVisible())) {
              uploadInput = page.locator('input[type="file"].MediaUploadButton-Input').first();
          }
          if (!(await uploadInput.isVisible())) {
              uploadInput = page.locator('input[type="file"]').first();
          }

          await uploadInput.setInputFiles(absolutePath);
          await page.waitForTimeout(5000);
          console.log(`    ✅ Uploaded ${p}`);
      }
    } finally { await page.close(); }
  }

  /**
   * Sets descriptions (ALT tags) for photos in a category.
   * SEO logic: Each photo gets a unique description with keywords.
   */
  async setPhotoDescriptions(category: string, descriptions: string[]) {
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/photos?tag=${category}`);
      await this.dismissPopups(page);
      
      const photoCards = await page.locator('.PhotoList-Item').all();
      console.log(`    🖼️ Found ${photoCards.length} photos in "${category}"`);

      for (let i = 0; i < Math.min(photoCards.length, descriptions.length); i++) {
          const card = photoCards[i];
          const desc = descriptions[i];
          
          await card.hover();
          const editBtn = card.locator('button[class*="edit"], button[class*="Edit"]').first();
          if (await editBtn.isVisible()) {
              await editBtn.click();
              await page.waitForTimeout(1000);
              
              const textarea = page.locator('.ya-business-ui-modal textarea, .AddPhotoDescription-Textarea').first();
              if (await textarea.isVisible()) {
                  console.log(`    📝 Setting ALT: "${desc.substring(0, 30)}..."`);
                  await textarea.fill(desc);
                  await page.locator('button:has-text("Сохранить"), button:has-text("Готово")').first().click();
                  await page.waitForTimeout(2000);
              }
          }
      }
    } finally { await page.close(); }
  }

  async createEvent(event: EventData) {
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/events/`);
      await page.locator('button:has-text("Добавить"), button:has-text("Создать")').first().evaluate(el => (el as HTMLElement).click());
      await this.fillAndVerify(page, 'title', event.title);
      // Description fill would go here but ignoring for now or using fillAndVerify correctly
      if (!this.dryRun) await page.locator('button:has-text("Опубликовать"), button:has-text("Создать")').last().evaluate(el => (el as HTMLElement).click());
    } finally { await page.close(); }
  }

  async createPromotion(promo: PromotionData) {
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/promotions/`);
      await page.locator('button:has-text("Добавить акцию"), button:has-text("Создать")').first().evaluate(el => (el as HTMLElement).click());
      await this.fillAndVerify(page, 'title', promo.title);
      if (!this.dryRun) await page.locator('button:has-text("Опубликовать"), button:has-text("Создать")').last().evaluate(el => (el as HTMLElement).click());
    } finally { await page.close(); }
  }

  async uploadPriceList(ymlPath: string) {
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/price-lists/`);
      await this.dismissPopups(page);

      console.log('    🔘 Clicking "Загрузить XLS/YML" button...');
      const triggerBtn = page.locator('button:has-text("Загрузить XLS/YML")').first();
      if (await triggerBtn.isVisible()) {
          await triggerBtn.click();
          await page.waitForTimeout(2000);
      }

      const uploadInput = page.locator('input[type="file"]').first();
      await uploadInput.setInputFiles(path.resolve(ymlPath));
      await page.waitForTimeout(5000);
      
      if (!this.dryRun) {
          const btn = page.locator('button:has-text("Загрузить"), button:has-text("Сохранить")').filter({ hasNotText: /XLS/i }).first();
          if (await btn.isVisible()) {
              console.log('    💾 Clicking save/upload button...');
              await btn.evaluate(el => (el as HTMLElement).click());
              await page.waitForTimeout(10000);
          }
      }
    } finally { await page.close(); }
  }

  async createPublication(text: string, photoPaths: string[]) {
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/posts/`);
      await this.dismissPopups(page);

      console.log('    📝 Filling publication text...');
      let textarea = page.locator('textarea').first();
      await textarea.fill(text);
      
      for (const p of photoPaths) {
          console.log(`    🖼️ Attaching photo ${p}...`);
          await page.locator('input[type="file"]').first().setInputFiles(path.resolve(p));
          await page.waitForTimeout(2000);
      }
      
      if (!this.dryRun) { 
          const btn = page.locator('button:has-text("Создать"), button:has-text("Опубликовать"), [class*="Submit"]').first();
          if (await btn.isVisible()) {
              console.log(`    🚀 Clicking "${await btn.innerText()}" button...`);
              await btn.evaluate(el => (el as HTMLElement).click());
              await page.waitForTimeout(5000);
              console.log('    ✅ Publication created.');
          } else {
              console.log('    ❌ Publication button not found!');
          }
      }
    } finally { await page.close(); }
  }

  async listStories(): Promise<string[]> {
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/stories/`);
      await this.dismissPopups(page);
      await page.waitForTimeout(5000);
      
      const items = await page.locator('.CompanyStoryPlate-Title, [class*="StoryName"]').all();
      
      const names: string[] = [];
      for (const item of items) {
          const text = await item.innerText();
          const cleanText = text?.replace(/\n/g, ' ').trim();
          if (cleanText) {
              names.push(cleanText);
          }
      }
      return [...new Set(names)];
    } finally { await page.close(); }
  }

  async deleteStory(name: string) {
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/stories/`);
      await this.dismissPopups(page);
      await page.waitForTimeout(3000);
      
      const storyItem = page.locator(`.CompanyStoryPlate`).filter({ hasText: name }).last();
      
      if (await storyItem.isVisible()) {
          console.log(`    🗑️ Deleting story: "${name}"`);
          await storyItem.hover();
          await page.waitForTimeout(1000);
          
          let deleteBtn = storyItem.locator('button:has-text("Удалить"), [class*="delete"], [class*="Delete"], [class*="trash"]').first();
          if (!(await deleteBtn.isVisible())) {
              const menuBtn = storyItem.locator('button [class*="More"], button [class*="Dots"], button [class*="menu"]').first();
              if (await menuBtn.isVisible()) {
                  await menuBtn.click();
                  deleteBtn = page.locator('button:has-text("Удалить"), [role="menuitem"]:has-text("Удалить")').first();
              }
          }
          
          if (await deleteBtn.isVisible()) {
              await this.dispatchClick(page, deleteBtn);
              const confirmBtn = page.locator('.ya-business-ui-modal button:has-text("Удалить"), .ya-business-ui-modal button:has-text("Да")').last();
              if (await confirmBtn.isVisible()) await this.dispatchClick(page, confirmBtn);
              await page.waitForTimeout(5000);
              console.log(`    ✅ Story "${name}" deleted.`);
          } else {
              console.log(`    ❌ Could not find delete button for story "${name}".`);
          }
      } else {
          console.log(`    ⚠ Story "${name}" not found for deletion.`);
      }
    } finally { await page.close(); }
  }

  async addStory(name: string, photoPaths: string[], buttonText?: string, buttonLink?: string) {
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/stories/`);
      await this.dismissPopups(page);
      await page.waitForTimeout(5000);

      console.log(`    ➕ Открываем модалку "Новая история"...`);
      const addPlate = page.locator('.CompanyStoryPlate_type_add').first();
      await addPlate.click();
      
      await page.waitForTimeout(4000);
      await this.dismissPopups(page);

      // 1. Сначала название
      const truncatedName = name.substring(0, 15);
      console.log(`    📝 Вводим название (truncated to 15): "${truncatedName}"`);
      const nameInput = page.locator('.AddStoryForm-TitleTextInput .ya-business-input__control').first();
      await nameInput.waitFor({ state: 'visible', timeout: 10000 });
      await nameInput.fill(truncatedName);
      await page.keyboard.press('Enter');

      // 2. Загружаем ПЕРВЫЙ слайд (это открывает поля для кнопки)
      if (photoPaths.length > 0) {
          console.log(`    🖼️ Загружаем первый слайд (для открытия полей кнопки)...`);
          const uploadInput = page.locator('.AddStoryForm input.AddStoryFormImageAttach-HiddenInput').first();
          await uploadInput.setInputFiles(path.resolve(photoPaths[0]));
          await page.waitForTimeout(8000);
      }

      // 3. Заполняем кнопку и ссылку (теперь они должны быть в DOM)
      if (buttonText) {
          console.log(`    🔘 Вводим текст кнопки: "${buttonText}"`);
          const btnTextInput = page.locator('input[placeholder*="текст кнопки"]').first();
          if (await btnTextInput.isVisible()) {
              await btnTextInput.fill(buttonText);
              await page.keyboard.press('Tab');
          }
      }
      if (buttonLink) {
          console.log(`    🔗 Вводим ссылку: "${buttonLink}"`);
          const btnLinkInput = page.locator('input[placeholder*="ссылку"]').first();
          if (await btnLinkInput.isVisible()) {
              await btnLinkInput.fill(buttonLink);
              await page.keyboard.press('Tab');
          }
      }

      // 4. Загружаем остальные слайды
      if (photoPaths.length > 1) {
          console.log(`    🖼️ Загружаем остальные слайды...`);
          const uploadInput = page.locator('.AddStoryForm input.AddStoryFormImageAttach-HiddenInput').first();
          for (let i = 1; i < photoPaths.length; i++) {
              await uploadInput.setInputFiles(path.resolve(photoPaths[i]));
              await page.waitForTimeout(4000);
          }
      }
      
      console.log('    ⏳ Ожидаем завершения всех загрузок...');
      await page.locator('.Loading-Spinner').waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(5000);

      // 5. Публикуем
      if (!this.dryRun) {
          const publishBtn = page.locator('.AddStoryForm-Submit').last();
          console.log(`    🚀 Нажимаем "Опубликовать"...`);
          
          await page.waitForFunction(() => {
              const btn = document.querySelector('.AddStoryForm-Submit') as HTMLButtonElement;
              return btn && !btn.disabled;
          }, { timeout: 30000 }).catch(() => console.log('    ⚠️ Кнопка все еще disabled, пробую подождать еще...'));

          await publishBtn.click();
          await page.waitForTimeout(10000);
          console.log(`    ✅ История "${name}" отправлена.`);
      }
    } finally { await page.close(); }
  }

  private async reactFill(locator: Locator, value: string) {
      await locator.evaluate((el, val) => {
          (el as HTMLInputElement).value = val;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
      }, value);
  }


  async updateDirectionStory(photoPaths: string[], buttonText?: string, buttonLink?: string) {
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/stories/`);
      await this.dismissPopups(page);
      await page.waitForTimeout(5000);

      // 1. Находим плитку через bounding box для точности
      const plates = await page.locator('[class*="CompanyStoryPlate"]').all();
      let targetBox = null;
      for (const p of plates) {
          const text = await p.innerText();
          if (text.includes('как к') || text.includes('пройти')) {
              targetBox = await p.boundingBox();
              if (targetBox) break;
          }
      }

      if (targetBox) {
          console.log(`    🔄 Открываем редактор через клик по координатам: ${targetBox.x}, ${targetBox.y}`);
          await page.mouse.click(targetBox.x + targetBox.width/2, targetBox.y + targetBox.height/2);
          await page.waitForTimeout(4000);
          
          // 2. Внутри модалки - удаляем старые слайды
          const modal = page.locator('.ya-business-ui-modal__content, .AddStoryForm-Content').first();
          const removeButtons = await modal.locator('button:has([class*="bin"]), button:has([class*="Remove"])').all();
          if (removeButtons.length > 0) {
              console.log(`    🗑️ Удаляем старые слайды (${removeButtons.length})...`);
              for (const btn of removeButtons) {
                  await this.dispatchClick(page, btn);
                  await page.waitForTimeout(500);
              }
          }

          // 3. Загружаем новые фото через специфический скрытый инпут
          for (const p of photoPaths) {
              console.log(`    🖼️ Добавляем слайд: ${p}...`);
              const uploadInput = page.locator('input.AddStoryFormImageAttach-HiddenInput').first();
              await uploadInput.setInputFiles(path.resolve(p));
              await page.waitForTimeout(4000);
          }

          // 4. Опционально: Текст кнопки и ссылка
          if (buttonText) {
              const textInput = page.locator('.AddStoryForm-ButtonTextInput input').first();
              if (await textInput.isVisible()) await textInput.fill(buttonText);
          }
          if (buttonLink) {
              const linkInput = page.locator('.AddStoryForm-ButtonLinkInput input').first();
              if (await linkInput.isVisible()) await linkInput.fill(buttonLink);
          }

          // 5. Публикуем
          if (!this.dryRun) {
              const publishBtn = page.locator('button:has-text("Опубликовать"), button:has-text("Сохранить"), .AddStoryForm-Submit').last();
              console.log('    🚀 Нажимаем "Опубликовать"...');
              await this.dispatchClick(page, publishBtn);
              await page.waitForTimeout(10000);
              console.log('    ✅ История обновлена.');
          }
      } else {
          console.log('    ⚠ Шаблон "Как к вам пройти" не найден через bounding box.');
      }
    } finally { await page.close(); }
  }

  async updateStory(oldName: string, newName: string, photoPaths: string[]) {
      if (oldName.toLowerCase().includes('пройти')) {
          await this.updateDirectionStory(photoPaths);
      } else {
          await this.deleteStory(oldName);
          await this.addStory(newName, photoPaths);
      }
  }

  /**
   * Read-only: extract all reviews from /edit/reviews/ page.
   * Uses real selectors (verified via cabinet scan 2026-08-03):
   *   .Review           — review card
   *   .Review-Text      — text body
   *   .Review-UserName  — author name
   *   .Review-Date      — date string
   *   .Review-Rating*   — star rating (heuristic from class names)
   *   .BusinessResponse — existing business reply (presence = has_existing_reply=true)
   *   .ReviewsPage-HeadingReviewsCount — total count badge
   */
  async extractReviews(): Promise<{ reviews: RawReview[]; total_count: number | null }> {
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/reviews/`);
      await page.waitForTimeout(3000);

      // Scroll to load all reviews (Yandex uses lazy loading)
      for (let i = 0; i < 5; i++) {
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await page.waitForTimeout(800);
      }

      const data = await page.evaluate(() => {
        const items = Array.from(document.querySelectorAll('.Review'));
        const reviews = items.map((el, idx) => {
          const text = el.querySelector('.Review-Text')?.textContent?.trim() || '';
          const author = el.querySelector('.Review-UserName')?.textContent?.trim() || '';
          const date = el.querySelector('.Review-Date')?.textContent?.trim() || '';
          const hasReply = !!el.querySelector('.BusinessResponse, .Review-BusinessResponse');
          // Rating: count filled star icons. Yandex uses class "_active" or aria-label with rating value.
          // Try multiple heuristics: aria-label, filled svg, class-based counting.
          let rating: number | undefined = undefined;
          const ratingEl = el.querySelector('[class*="Rating" i]');
          if (ratingEl) {
            const ariaLabel = ratingEl.getAttribute('aria-label') || '';
            const m = ariaLabel.match(/(\d)\s*(?:из|out of|\/)/i);
            if (m) rating = parseInt(m[1], 10);
            if (!rating) {
              // Count filled stars (Yandex: stars with class containing "_active" or filled background)
              const filled = el.querySelectorAll('[class*="Rating"] [class*="active" i], [class*="Rating"] svg[fill]:not([fill="none"])').length;
              if (filled > 0 && filled <= 5) rating = filled;
            }
          }
          return {
            id: `review-${idx}-${Date.now()}`,
            text,
            author,
            date,
            has_existing_reply: hasReply,
            rating,
          };
        }).filter(r => r.text.length > 0);

        const totalText = document.querySelector('.ReviewsPage-HeadingReviewsCount')?.textContent || '';
        const totalMatch = totalText.match(/(\d+)/);
        return { reviews, total_count: totalMatch ? parseInt(totalMatch[1], 10) : null };
      });

      return data;
    } finally { await page.close(); }
  }

  /**
   * Read: extract FastComments (Yandex's pre-built response suggestions) for a review.
   * FastComments are 3 clickable presets that Yandex shows inside BusinessResponseDraft.
   * Selector: .FastComments-Comment inside the review's .BusinessResponseDraft.
   * Returns an array of 0-3 strings. Index 0 = mildest, index 2 = most enthusiastic.
   * Use --use-fast-comments mode to post without spending LLM tokens (free tier).
   */
  async extractFastComments(reviewIndex: number): Promise<{ comments: string[] }> {
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/reviews/`);
      await page.waitForTimeout(2500);
      const targetReview = page.locator('.Review').nth(reviewIndex);
      await targetReview.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      const comments = await targetReview.locator('.FastComments-Comment').allTextContents();
      return { comments: comments.map(c => c.trim()).filter(Boolean) };
    } finally { await page.close(); }
  }

  /**
   * Write: post a reply using Yandex's pre-built FastComment suggestion.
   * After clicking, Yandex auto-fills the .BusinessResponseDraft-Textarea;
   * we then click .BusinessResponseDraft-SendButton to send.
   * commentIndex is 0-based: 0 = first/leftmost, 2 = third/rightmost.
   * Use this for free-tier quota (5 replies/week) to save LLM tokens.
   */
  async postFastComment(reviewIndex: number, commentIndex: number): Promise<ReplyResult & { comment_index?: number }> {
    const reviewId = `review-${reviewIndex}`;
    if (this.dryRun) {
      return { ok: true, review_id: reviewId, dry_run: true, comment_index: commentIndex, text: '(dry-run, no click)' };
    }
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/reviews/`);
      await page.waitForTimeout(2500);
      const targetReview = page.locator('.Review').nth(reviewIndex);
      await targetReview.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      const draft = targetReview.locator('.BusinessResponseDraft');
      if (await draft.count() === 0) {
        return { ok: false, review_id: reviewId, dry_run: false, error: 'No .BusinessResponseDraft' };
      }
      const commentLoc = draft.locator('.FastComments-Comment').nth(commentIndex);
      const count = await commentLoc.count();
      if (count === 0) {
        return { ok: false, review_id: reviewId, dry_run: false, comment_index: commentIndex, error: `No FastComments-Comment at index ${commentIndex}` };
      }
      const text = (await commentLoc.textContent())?.trim() || '';
      await commentLoc.click();
      await page.waitForTimeout(400);
      // Yandex auto-fills the textarea and enables the SendButton. Click to send.
      const sendBtn = draft.locator('.BusinessResponseDraft-SendButton').first();
      await sendBtn.click();
      await page.waitForTimeout(1500);
      return { ok: true, review_id: reviewId, dry_run: false, comment_index: commentIndex, text };
    } catch (e: any) {
      return { ok: false, review_id: reviewId, dry_run: false, comment_index: commentIndex, error: e.message };
    } finally { await page.close(); }
  }

  /**
   * Write: post a single reply to a specific review by index.
   * Uses real selectors:
   *   .BusinessResponseDraft-Textarea     — composer textarea
   *   .BusinessResponseDraft-SendButton   — send button
   * Returns ReplyResult; in dryRun mode, no click is performed.
   */
  async postReply(reviewIndex: number, text: string): Promise<ReplyResult> {
    const reviewId = `review-${reviewIndex}`;
    if (this.dryRun) {
      return { ok: true, review_id: reviewId, dry_run: true, text };
    }
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/reviews/`);
      await page.waitForTimeout(2500);
      // Scroll the list to the target review
      const targetReview = page.locator('.Review').nth(reviewIndex);
      await targetReview.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      // The .BusinessResponseDraft is rendered for every review card (Yandex shows AI draft area)
      const draft = targetReview.locator('.BusinessResponseDraft');
      const draftVisible = await draft.count();
      if (draftVisible === 0) {
        return { ok: false, review_id: reviewId, dry_run: false, error: 'No .BusinessResponseDraft for this review (may be a closed/spam review)' };
      }
      // Live DOM (2026-08-04): `.BusinessResponseDraft-Textarea` is a SPAN wrapper; the actual <textarea> is nested inside.
      // Verified by production failure: `fill()` rejected the span as non-editable.
      const textarea = draft.locator('.BusinessResponseDraft-Textarea textarea').first();
      await textarea.scrollIntoViewIfNeeded();
      await textarea.click();
      // Use pressSequentially (real key events) — `fill()` only fires `input` event,
      // but Yandex keeps the SendButton disabled until key events fire (`ym-record-keys` analytics).
      await textarea.pressSequentially(text, { delay: 15 });
      await page.waitForTimeout(500);
      const sendBtn = draft.locator('.BusinessResponseDraft-SendButton').first();
      // Guard: button must be enabled before clicking (otherwise no-op)
      const isDisabled = await sendBtn.evaluate((b: HTMLButtonElement) => b.disabled || b.classList.contains('ya-business-yabs-button_disabled'));
      if (isDisabled) {
        return { ok: false, review_id: reviewId, dry_run: false, error: 'SendButton still disabled after typing — Yandex did not register keystrokes' };
      }
      await sendBtn.click();
      await page.waitForTimeout(2000);
      return { ok: true, review_id: reviewId, dry_run: false, text };
    } catch (e: any) {
      return { ok: false, review_id: reviewId, dry_run: false, error: e.message };
    } finally { await page.close(); }
  }

  /**
   * Read the current saved business reply text for a review.
   * Yandex loads the saved text into the textarea only after the user focuses/clicks it.
   * So we: scroll → focus the textarea → wait for value to populate → return it.
   * Returns null if no saved reply exists or value didn't populate within 3s.
   *
   * Verified selector (live scan 2026-08-04): `.Review .BusinessResponse textarea`.
   */
  async getReplyText(reviewIndex: number): Promise<string | null> {
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/reviews/`);
      await page.waitForTimeout(2500);
      const card = page.locator('.Review').nth(reviewIndex);
      await card.scrollIntoViewIfNeeded();
      const hasReply = await card.locator('.BusinessResponse').count();
      if (hasReply === 0) return null;
      // After post: composer closes, reply shows in `.BusinessResponseSaved-ResponseTextContent`
      // Before edit: composer still open, saved text NOT in textarea (Yandex lazy-loads on click).
      const savedText = await card.locator('.BusinessResponseSaved-ResponseTextContent').first().textContent().catch(() => null);
      if (savedText && savedText.trim().length > 0) return savedText.trim();
      // Fallback: textarea path (edit mode composer open)
      const textareaCount = await card.locator('.BusinessResponse textarea').count();
      if (textareaCount === 0) return null; // No saved reply yet, composer never opened
      const textarea = card.locator('.BusinessResponse textarea').first();
      await textarea.click();
      await page.waitForTimeout(2000);
      const value = await textarea.inputValue().catch(() => '');
      return value || null;
    } catch (e: any) {
      console.log(`  ⚠️  getReplyText: ${e.message}`);
      return null;
    } finally { await page.close(); }
  }

  /**
   * Edit an existing business reply.
   * Yandex shows the composer in edit-mode for reviews with existing replies.
   * Use getReplyText() first to read the current text for audit/rollback.
   *
   * Returns { ok, old_text?, new_text, error? }.
   * Dry-run safe: returns ok=true with old/new but doesn't click Send.
   */
  async editReply(reviewIndex: number, newText: string): Promise<{ ok: boolean; old_text: string | null; new_text: string; dry_run: boolean; error?: string }> {
    const page = await this.getPage();
    let oldText: string | null = null;
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/reviews/`);
      await page.waitForTimeout(2500);
      // Validate index after navigation (page must be loaded)
      const total = await page.locator('.Review').count();
      if (reviewIndex < 0 || reviewIndex >= total) {
        return { ok: false, old_text: null, new_text: newText, dry_run: this.dryRun, error: `reviewIndex ${reviewIndex} out of range (total=${total})` };
      }
      if (this.dryRun) {
        // In dry-run, skip the actual DOM probe (Yandex lazy-loads; would slow down the orchestrator)
        console.log(`  ⏩ DRY RUN: editReply(${reviewIndex}) would replace with "${newText.slice(0, 60)}..."`);
        return { ok: true, old_text: '(not probed in dry-run)', new_text: newText, dry_run: true };
      }
      // Read old text inline (no separate getReplyText call — that would close our page)
      const card = page.locator('.Review').nth(reviewIndex);
      await card.scrollIntoViewIfNeeded();
      const savedText = await card.locator('.BusinessResponseSaved-ResponseTextContent').first().textContent().catch(() => null);
      oldText = savedText?.trim() || null;
      if (oldText === null) {
        return { ok: false, old_text: null, new_text: newText, dry_run: false, error: 'No existing reply (no .BusinessResponseSaved-ResponseTextContent)' };
      }
      // Open kebab menu → click "Редактировать" to enter edit mode
      // Kebab parent is hidden via aria-hidden="true" + display:none until hover.
      // Force-show via JS (headless hover doesn't trigger CSS :hover state reliably).
      const kebabShown = await card.evaluate((c) => {
        const wrappers = c.querySelectorAll('[aria-hidden="true"]');
        wrappers.forEach(w => { w.removeAttribute('aria-hidden'); });
        const kebab = c.querySelector('.KebabPopupMenu');
        if (!kebab) return false;
        // Unhide ancestors up to .Review
        let el: HTMLElement | null = kebab as HTMLElement;
        while (el && !el.classList.contains('Review')) {
          el.style.display = '';
          el.style.visibility = 'visible';
          el.style.opacity = '1';
          el = el.parentElement;
        }
        return true;
      });
      if (kebabShown) {
        await page.waitForTimeout(300);
        const kebab = card.locator('.KebabPopupMenu').first();
        await kebab.click({ force: true }); // parent .Review intercepts pointer events
        await page.waitForTimeout(800);
        // Yandex renders menu in a teleport/portal that often ends up off-viewport.
        // Bypass Playwright's viewport check via direct JS click on the menu item.
        const clicked = await page.evaluate(() => {
          const items = Array.from(document.querySelectorAll('.KebabPopupMenu-MenuItem'));
          const edit = items.find(i => /Изменить|Редактировать/i.test(i.textContent || ''));
          if (!edit) return false;
          // Show it (Yandex may style it display:none in teleported portal)
          let el: HTMLElement | null = edit as HTMLElement;
          while (el && el !== document.body) {
            if (getComputedStyle(el).display === 'none') el.style.display = '';
            if (getComputedStyle(el).visibility === 'hidden') el.style.visibility = 'visible';
            el = el.parentElement;
          }
          edit.click();
          return true;
        });
        if (clicked) await page.waitForTimeout(1500);
      }
      const textarea = card.locator('.BusinessResponse .BusinessResponseDraft-Textarea textarea, .BusinessResponse textarea').first();
      if (await textarea.count() === 0) {
        return { ok: false, old_text: oldText, new_text: newText, dry_run: false, error: 'Composer did not open after kebab → Edit' };
      }
      await textarea.click();
      // Clear existing text via real key events (Ctrl+A → Delete) before typing.
      // fill('') would bypass key events that Yandex needs to enable SendButton.
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('Delete');
      await page.waitForTimeout(200);
      // pressSequentially fires real key events (required for Yandex to enable SendButton)
      await textarea.pressSequentially(newText, { delay: 15 });
      await page.waitForTimeout(500);
      const sendBtn = card.locator('.BusinessResponseDraft-SendButton').first();
      const isDisabled = await sendBtn.evaluate((b: HTMLButtonElement) => b.disabled || b.classList.contains('ya-business-yabs-button_disabled'));
      if (isDisabled) {
        return { ok: false, old_text: oldText, new_text: newText, dry_run: false, error: 'SendButton still disabled after typing' };
      }
      await this.dispatchClick(page, sendBtn);
      await page.waitForTimeout(2000);
      return { ok: true, old_text: oldText, new_text: newText, dry_run: false };
    } catch (e: any) {
      return { ok: false, old_text: oldText, new_text: newText, dry_run: false, error: e.message };
    } finally { await page.close(); }
  }

  /**
   * Note: Yandex Business UI does NOT expose a delete button for business replies.
   * To delete a reply, contact Yandex support via the cabinet help widget.
   * This method is intentionally NOT implemented — use editReply() to overwrite
   * with a placeholder like "[удалено]" if needed.
   */

  /**
   * Legacy template-only responder. Kept for backward compatibility.
   * Iterates over ALL unreplied reviews (not just 1) and posts a single static template.
   * Use postReply() for LLM-generated per-review responses.
   * @deprecated Use extractReviews() + postReply() + LLM pipeline instead.
   */
  async respondToReviews(template: string) {
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/reviews/`);
      await page.waitForTimeout(2500);
      const reviewCards = page.locator('.Review');
      const total = await reviewCards.count();
      let replied = 0;
      for (let i = 0; i < total; i++) {
        const card = reviewCards.nth(i);
        const hasReply = await card.locator('.BusinessResponse, .Review-BusinessResponse').count();
        if (hasReply > 0) continue;
        const draft = card.locator('.BusinessResponseDraft');
        if (await draft.count() === 0) continue;
        await draft.locator('.BusinessResponseDraft-Textarea').first().fill(template);
        if (!this.dryRun) {
          await draft.locator('.BusinessResponseDraft-SendButton').first().click();
        }
        replied++;
        await page.waitForTimeout(800);
      }
      return { replied, total };
    } finally { await page.close(); }
  }

  async createArticle(data: ArticleData) { await this.createPublication(`${data.title}\n\n${data.content}`, data.photos); }

  // ============================================================
  // P1 methods: explicit, dedicated entry points for fields that
  // were partially or not covered by updateBasicInfo / updateFeatures.
  // Each one follows the same contract: navigate → find field → set
  // value → optional save → optional read-back verification.
  // ============================================================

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
    if (this.dryRun) { console.log('  ⏩ DRY RUN'); return true; }
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/`);
      await this.handleAuthAndCaptcha(page);
      const ok = await this.fillAndVerify(page, 'website', url);
      if (ok) {
        const saveBtn = page.locator('button:has-text("Сохранить"), button:has-text("Сохранить изменения")').first();
        if (await saveBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
          await this.dispatchClick(page, saveBtn);
          await page.waitForTimeout(8000);
          console.log('  ✅ Website saved.');
        }
      }
      return ok;
    } finally { await page.close(); }
  }

  /**
   * Set the address comment (free-form text: Этаж, номер офиса, и т.п.).
   * Verified selectors (live cabinet scan 2026-08-03):
   *   - Section container: .InfoAddress
   *   - Input: .InfoAddress .ya-business-input__control (lazy-loaded after map renders)
   *   - Label: .ya-business-input__label text contains "Комментарий к адресу: Этаж, номер офиса, и т.п."
   * Note: NO `placeholder` attribute — the prompt text lives in a sibling `.ya-business-input__label` span.
   */
  async setAddressComment(text: string): Promise<boolean> {
    console.log(`  📍 setAddressComment: "${text}"`);
    if (this.dryRun) { console.log('  ⏩ DRY RUN'); return true; }
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/`);
      await page.waitForTimeout(2500);
      // Scroll to address section (triggers lazy map+input load)
      await page.evaluate(() => {
        const el = document.querySelector('.InfoAddress');
        if (el) el.scrollIntoView({ block: 'center' });
      });
      // Wait for map+comment input to mount (address loads lazily)
      const commentInput = page.locator('.InfoAddress .ya-business-input__control').first();
      try {
        await commentInput.waitFor({ state: 'visible', timeout: 12000 });
      } catch {
        console.log('  ❌ setAddressComment: comment input did not appear (map lazy-load timeout)');
        return false;
      }
      await commentInput.fill(text);
      await page.waitForTimeout(400);
      // Save
      const saveBtn = page.locator('button:has-text("Сохранить"), button:has-text("Сохранить изменения")').first();
      if (await saveBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
        await this.dispatchClick(page, saveBtn);
        await page.waitForTimeout(7000);
        console.log('  ✅ Address comment saved.');
        return true;
      }
      console.log('  ⚠️  setAddressComment: no save button visible');
      return false;
    } catch (e: any) {
      console.log(`  ❌ setAddressComment: ${e.message}`);
      return false;
    } finally { await page.close(); }
  }

  /**
   * Set the primary rubric and optionally a secondary rubric.
   * Uses autocomplete UI (.ya-business-select-autocomplete).
   * Real selectors (verified 2026-08-03): input[name="main-rubric"], input[name="secondary-rubric"].
   * rubrics = { primary: 'Маркетинговые услуги', secondary?: '...' }
   * Note: rubric names must match Yandex catalog; partial matches accepted.
   */
  async setRubrics(rubrics: { primary: string; secondary?: string }): Promise<boolean> {
    console.log(`  📂 setRubrics: primary="${rubrics.primary}"${rubrics.secondary ? ', secondary="' + rubrics.secondary + '"' : ''}`);
    if (this.dryRun) { console.log('  ⏩ DRY RUN'); return true; }
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/`);
      await page.waitForTimeout(2500);
      // Scroll to Рубрика section
      await page.evaluate(() => {
        const el = document.querySelector('#info-rubrics,[class*="Rubric" i]');
        if (el) el.scrollIntoView({ block: 'center' });
      });
      await page.waitForTimeout(800);
      // Primary rubric
      const primaryInput = page.locator('input[name="main-rubric"]').first();
      if (!(await primaryInput.count())) {
        console.log('  ❌ setRubrics: primary rubric input not found');
        return false;
      }
      await primaryInput.click();
      await primaryInput.fill('');
      await primaryInput.type(rubrics.primary, { delay: 50 });
      // Wait for autocomplete dropdown
      await page.waitForTimeout(1500);
      const dropdownItem = page.locator('.ya-business-geoadv-multiselect-autocomplete-item, [class*="autocomplete-item" i]').first();
      if (await dropdownItem.count()) {
        await dropdownItem.click();
        await page.waitForTimeout(500);
      } else {
        console.log('  ⚠️  setRubrics: no autocomplete dropdown appeared for primary');
      }
      // Secondary rubric (optional)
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
      // Save
      const saveBtn = page.locator('button:has-text("Сохранить"), button:has-text("Сохранить изменения")').first();
      if (await saveBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
        await this.dispatchClick(page, saveBtn);
        await page.waitForTimeout(7000);
        console.log('  ✅ Rubrics saved.');
        return true;
      }
      console.log('  ⚠️  setRubrics: no save button');
      return false;
    } catch (e: any) {
      console.log(`  ❌ setRubrics: ${e.message}`);
      return false;
    } finally { await page.close(); }
  }

  /**
   * Add holidays (day-offs or special hours).
   * holidays = [{ date: '04.08.2026', closed?: boolean, openFrom?: string, openTo?: string, breakFrom?: string, breakTo?: string }]
   * Real selectors (verified 2026-08-03):
   *   - Add button: `.InfoWorkIntervalsHolidays-Add` (DIV container with `.InfoWorkIntervalsHolidays-AddText` "Добавить день" inside).
   *   - Holiday row: `.WorkIntervalsHoliday`
   *   - Date: `input[type="tel"]` placeholder "00.00.0000"
   *   - Выходной checkbox: `.WorkIntervalsHoliday-Checkbox` (input type=checkbox)
   *   - Time inputs: `.WorkIntervalsHoliday-InputTime` (Открыто с / Открыто до) and `.WorkIntervalsHoliday-InputBreak` (Перерыв с / Перерыв до)
   *   - Delete: `.WorkIntervalsHoliday-Bin`
   * Note: add button is `visible: false` until section is scrolled into view.
   */
  async setHolidays(holidays: Array<{ date: string; closed?: boolean; openFrom?: string; openTo?: string; breakFrom?: string; breakTo?: string }>): Promise<number> {
    console.log(`  🎉 setHolidays: ${holidays.length} holidays`);
    if (holidays.length === 0) return 0;
    if (this.dryRun) { console.log('  ⏩ DRY RUN'); return holidays.length; }
    const page = await this.getPage();
    let added = 0;
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/`);
      await page.waitForTimeout(2500);
      // Scroll to Праздники section (mandatory — add button hidden otherwise)
      const scrolled = await page.evaluate(() => {
        const heading = Array.from(document.querySelectorAll('h2,h3,h4'))
          .find(e => /Праздники и\s*нерабочие/i.test(e.textContent || ''));
        if (heading) { heading.scrollIntoView({ block: 'center' }); return true; }
        return false;
      });
      if (!scrolled) console.log('  ⚠️  holidays heading not found');
      await page.waitForTimeout(1200);
      for (const h of holidays) {
        const addBtn = page.locator('.InfoWorkIntervalsHolidays-Add').first();
        if (!(await addBtn.count())) { console.log(`  ⚠️  no add button`); break; }
        await this.dispatchClick(page, addBtn);
        await page.waitForTimeout(700);
        // Find the newly created WorkIntervalsHoliday row (last one)
        const rows = page.locator('.WorkIntervalsHoliday');
        const rowCount = await rows.count();
        const newRow = rows.nth(rowCount - 1);
        // Date input (type=tel with placeholder "00.00.0000")
        const dateInput = newRow.locator('input[type="tel"]').first();
        if (await dateInput.count()) {
          await dateInput.fill(h.date);
          await page.waitForTimeout(150);
        }
        // If closed — check the "Выходной" checkbox
        if (h.closed) {
          const cb = newRow.locator('.WorkIntervalsHoliday-Checkbox').first();
          if (await cb.count()) {
            if (!(await cb.isChecked())) await this.dispatchClick(page, cb);
          } else {
            // Fallback: first checkbox in row
            const fb = newRow.locator('input[type="checkbox"]').first();
            if (await fb.count() && !(await fb.isChecked())) await this.dispatchClick(page, fb);
          }
        } else {
          // Otherwise fill open hours (Открыто с, Открыто до, Перерыв с, Перерыв до)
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
      // Save once at end
      const saveBtn = page.locator('button:has-text("Сохранить"), button:has-text("Сохранить изменения")').first();
      if (await saveBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
        await this.dispatchClick(page, saveBtn);
        await page.waitForTimeout(7000);
        console.log(`  ✅ ${added}/${holidays.length} holidays saved.`);
      } else {
        console.log(`  ⚠️  no save button after holidays`);
      }
      return added;
    } catch (e: any) {
      console.log(`  ❌ setHolidays: ${e.message}`);
      return added;
    } finally { await page.close(); }
  }

  /**
   * Update marketing/business features (~26 toggles in "Особенности и реквизиты").
   * features = { 'посещение с животными': true, 'Wi-Fi': false, 'подарочный сертификат': true, ... }
   *
   * Real selectors (verified 2026-08-03):
   *   - Row container: `.InfoBlockCarcass-Row` (parent of `.FeatureName` + control)
   *   - Feature name label: `.FeatureName` (29 rows)
   *   - Control type 1 — real checkbox: `input[type="checkbox"]`
   *   - Control type 2 — toggle button: `.ya-business-select_mode_check` containing `.ya-business-select-button`
   *     (current state inferred from sibling `input[type="hidden"]` value: empty=off, filled=on)
   *   - Control type 3 — segmented control: `.ya-business-tab-line-item` with text "Есть"/"Нет"
   *   - Sample names: "посещение с животными", "Wi-Fi", "подарочный сертификат", "Оплата картой",
   *                   "способ оплаты", "предварительная запись", "бесплатная консультация", "Юридическая информация", "Валюта".
   *
   * Keys can be RUSSIAN feature names OR snake_case aliases (see FEATURE_KEY_ALIASES).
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

  async updateMarketingFeatures(features: Record<string, boolean>): Promise<{ updated: number; skipped: number }> {
    console.log(`  🔘 updateMarketingFeatures: ${Object.keys(features).length} features`);
    if (this.dryRun) {
      console.log('  ⏩ DRY RUN');
      return { updated: Object.keys(features).length, skipped: 0 };
    }
    const page = await this.getPage();
    let updated = 0, skipped = 0;
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/`);
      await page.waitForTimeout(2500);
      // Scroll to Особенности section
      await page.evaluate(() => {
        const el = Array.from(document.querySelectorAll('h2,h3,h4'))
          .find(e => /Особенности и\s*реквизиты/i.test(e.textContent || ''));
        if (el) el.scrollIntoView({ block: 'center' });
      });
      await page.waitForTimeout(800);
      for (const [rawName, value] of Object.entries(features)) {
        // Translate snake_case alias → Russian label (if alias exists)
        const name = YandexBusinessClient.FEATURE_KEY_ALIASES[rawName] ?? rawName;
        // Each FeatureName lives inside its own .InfoBlockCarcass-Row together with the control.
        const row = page.locator('.InfoBlockCarcass-Row', {
          has: page.locator('.FeatureName', { hasText: new RegExp(escapeRegExp(name), 'i') }),
        }).first();
        if (!(await row.count())) { skipped++; continue; }
        // Detect control type. Yandex uses 3 patterns (verified 2026-08-03):
        //   1. `<input type="checkbox">` — simple boolean toggle.
        //   2. `.ya-business-select_mode_check` — toggle button (click once to set, click again to clear).
        //   3. `.ya-business-tab-line` — segmented control with "Есть"/"Нет" (or similar) options.
        const cb = row.locator('input[type="checkbox"]').first();
        const toggleBtn = row.locator('.ya-business-select_mode_check .ya-business-select-button').first();
        const tabYes = row.locator('.ya-business-tab-line-item:has-text("Есть")').first();
        const tabNo = row.locator('.ya-business-tab-line-item:has-text("Нет")').first();
        if (await cb.count()) {
          const isChecked = await cb.isChecked();
          if (isChecked !== value) {
            await this.dispatchClick(page, cb);
            await page.waitForTimeout(200);
          }
          updated++;
        } else if (await toggleBtn.count()) {
          // Toggle-button: assume state inferred by checking if hidden input value is empty or filled.
          const hidden = row.locator('input[type="hidden"]').first();
          const currentValue = (await hidden.count()) ? await hidden.inputValue() : '';
          const isOn = !!currentValue;
          if (isOn !== value) {
            await this.dispatchClick(page, toggleBtn);
            await page.waitForTimeout(250);
          }
          updated++;
        } else if (await tabYes.count() || await tabNo.count()) {
          const target = value ? tabYes : tabNo;
          if (await target.count()) {
            await this.dispatchClick(page, target);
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
      // Save
      const saveBtn = page.locator('button:has-text("Сохранить"), button:has-text("Сохранить изменения")').first();
      if (await saveBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
        await this.dispatchClick(page, saveBtn);
        await page.waitForTimeout(7000);
        console.log(`  ✅ ${updated} features updated, ${skipped} skipped.`);
      }
      return { updated, skipped };
    } catch (e: any) {
      console.log(`  ❌ updateMarketingFeatures: ${e.message}`);
      return { updated, skipped };
    } finally { await page.close(); }
  }

  /**
   * Update accessibility features (7 fields in cabinet "Доступность").
   * map keys: parking | entrance | toilet | callButton | elevator | ramp | indoor
   * map values: 'yes' | 'no' | 'partial'
   */
  async updateAccessibility(map: Record<string, 'yes' | 'no' | 'partial'>): Promise<void> {
    // Mapping from friendly key → cabinet feature-name attribute.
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
      // Two features use radio groups with text labels; five use "Есть/Нет" buttons.
      if (featureName === 'wheelchair_access') {
        featuresMap[featureName] = v === 'yes' ? 'доступно' : 'недоступно';
      } else if (featureName === 'wheelchair_accessible_vocabulary') {
        featuresMap[featureName] = v === 'yes' ? 'доступно' : v === 'partial' ? 'частично доступно' : 'недоступно';
      } else {
        featuresMap[featureName] = v === 'yes' ? 'Есть' : 'Нет';
      }
    }
    console.log(`  ♿ updateAccessibility: ${JSON.stringify(featuresMap)}`);
    // Note: no dryRun guard here — updateFeatures handles it.
    await this.updateFeatures(featuresMap);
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
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/`);
      await this.handleAuthAndCaptcha(page);
      await HumanBehavior.naturalScroll(page);

      for (const [code, name] of Object.entries(map)) {
        const buttonText = langMap[code];
        if (!buttonText) {
          console.log(`  ⚠ setI18nName: unknown language code "${code}", skipping`);
          continue;
        }
        console.log(`    ${buttonText} = "${name}"`);
        if (this.dryRun) continue;
        const btn = page.locator(`button:has-text("${buttonText}")`).first();
        if (await btn.isVisible({ timeout: 2000 }).catch(() => false)) {
          await HumanBehavior.naturalClick(page, btn);
          await HumanBehavior.sleep(800, 1500);
          // The button reveals an inline input. Grab the newest visible empty input.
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

      if (!this.dryRun) {
        const saveBtn = page.locator('button:has-text("Сохранить"), button:has-text("Сохранить изменения")').first();
        if (await saveBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
          await this.dispatchClick(page, saveBtn);
          await page.waitForTimeout(8000);
          console.log('  ✅ i18n names saved.');
        }
      }
    } finally { await page.close(); }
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
    if (this.dryRun) { console.log('  ⏩ DRY RUN'); return true; }
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/`);
      await this.handleAuthAndCaptcha(page);
      await HumanBehavior.naturalScroll(page);
      const field = page.locator('.ya-business-input:has-text("Короткое название") input, label:has-text("Короткое название") + div input').first();
      if (await field.isVisible({ timeout: 2000 }).catch(() => false)) {
        await HumanBehavior.naturalClick(page, field);
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Delete');
        await HumanBehavior.typeLikeHuman(page, field, name);
        await page.keyboard.press('Tab');
        await HumanBehavior.sleep(500, 1000);
        const saveBtn = page.locator('button:has-text("Сохранить"), button:has-text("Сохранить изменения")').first();
        if (await saveBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
          await this.dispatchClick(page, saveBtn);
          await page.waitForTimeout(8000);
          console.log('  ✅ Short name saved.');
        }
        return true;
      }
      console.log('  ❌ setShortName: field not found');
      return false;
    } finally { await page.close(); }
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
    if (this.dryRun) { console.log('  ⏩ DRY RUN'); return true; }
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/`);
      await this.handleAuthAndCaptcha(page);
      await HumanBehavior.naturalScroll(page);
      const btn = page.locator(`.ya-business-select-button:has-text("${label}"), button:has-text("${label}")`).first();
      if (await btn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await HumanBehavior.naturalClick(page, btn);
        await HumanBehavior.sleep(500, 1000);
        // Dropdown options
        const option = page.locator(`[role="option"]:has-text("${label}"), .ya-business-select-option:has-text("${label}")`).first();
        if (await option.isVisible({ timeout: 2000 }).catch(() => false)) {
          await HumanBehavior.naturalClick(page, option);
          await HumanBehavior.sleep(500, 1000);
        }
        const saveBtn = page.locator('button:has-text("Сохранить"), button:has-text("Сохранить изменения")').first();
        if (await saveBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
          await this.dispatchClick(page, saveBtn);
          await page.waitForTimeout(8000);
          console.log('  ✅ Currency saved.');
        }
        return true;
      }
      console.log(`  ❌ setCurrency: button "${label}" not found`);
      return false;
    } finally { await page.close(); }
  }

  /**
   * Extract promo widgets from /edit/promo/ — returns iframe codes for
   * light/dark themes. Read-only, safe to call anytime.
   */
  async extractPromoWidgets(): Promise<{ lightEmbed: string; darkEmbed: string; theme: string } | null> {
    console.log('  🎨 extractPromoWidgets');
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/promo/`);
      await this.handleAuthAndCaptcha(page);
      await HumanBehavior.sleep(2000, 3000);
      const data = await page.evaluate(() => {
        const textareas = Array.from(document.querySelectorAll('textarea'));
        const embeds = textareas.map(t => t.value).filter(v => v.includes('<iframe'));
        const radios = Array.from(document.querySelectorAll('input[type="radio"]'));
        const checked = radios.find(r => (r as HTMLInputElement).checked);
        return {
          embeds,
          theme: checked?.getAttribute('value') || 'light',
        };
      });
      if (data.embeds.length >= 1) {
        const result = {
          lightEmbed: data.embeds[0],
          darkEmbed: data.embeds[1] || data.embeds[0],
          theme: data.theme,
        };
        console.log(`  ✅ theme=${result.theme}, lightEmbed length=${result.lightEmbed.length}`);
        return result;
      }
      console.log('  ❌ extractPromoWidgets: no iframe embeds found');
      return null;
    } finally { await page.close(); }
  }

  /**
   * Extract map embed iframe src from /edit/tools/.
   * Read-only, safe to call anytime.
   */
  async extractMapEmbed(): Promise<{ embedSrc: string; hasConstructorLink: boolean } | null> {
    console.log('  🗺️ extractMapEmbed');
    const page = await this.getPage();
    try {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/tools/`);
      await this.handleAuthAndCaptcha(page);
      await HumanBehavior.sleep(2000, 3000);
      const data = await page.evaluate(() => {
        const iframes = Array.from(document.querySelectorAll('iframe'));
        const mapIframe = iframes.find(f => (f as HTMLIFrameElement).src.includes('map-widget'));
        const constructorBtn = Array.from(document.querySelectorAll('button, a')).find(b => b.textContent?.includes('Конструктор карт'));
        return {
          embedSrc: mapIframe ? (mapIframe as HTMLIFrameElement).src : '',
          hasConstructorLink: !!constructorBtn,
        };
      });
      if (data.embedSrc) {
        console.log(`  ✅ embedSrc length=${data.embedSrc.length}, hasConstructorLink=${data.hasConstructorLink}`);
        return data;
      }
      console.log('  ❌ extractMapEmbed: no map iframe found');
      return null;
    } finally { await page.close(); }
  }
}

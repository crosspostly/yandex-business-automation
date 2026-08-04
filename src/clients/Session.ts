/**
 * Session.ts — low-level browser session, auth, navigation, and form helpers.
 *
 * Owns the chromium browser instance, the storageState load (cookies/yandex.json),
 * navigation primitives, and form-field helpers. Every domain client takes
 * a Session instance and never calls `chromium.launch` directly.
 *
 * Extracted from YandexBusinessClient.ts as part of the 2026-08-04 module split.
 */
import { chromium } from 'playwright-extra';
import type { Browser, Page, Locator } from 'playwright';
import stealth from 'puppeteer-extra-plugin-stealth';
import * as path from 'path';
import fs from 'fs';
// @ts-ignore
import piexif from 'piexifjs';
import { HumanBehavior } from '../HumanBehavior.js';

chromium.use(stealth());

/** Escape special RegExp characters so user-supplied strings can be safely embedded in a regex. */
export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Sidebar section identifiers — Yandex's stable `data-name` attributes on
 * sidebar nav links. Use these instead of hardcoded `/p/edit/<slug>/` URLs:
 *  - URLs can change; data-name is designed to be stable across releases
 *  - sidebar navigation exercises the real UI flow (closer to user behaviour)
 *  - works for ANY organization — only the URL host contains orgId
 */
export type SidebarSection =
  | 'main'         // sidebar-main           → Главная (/p/edit/main)
  | 'info'         // sidebar-info           → Данные   (/p/edit/)
  | 'photos'       // sidebar-photos         → Фото и видео
  | 'pricelist'    // sidebar-pricelist      → Товары и услуги
  | 'posts'        // sidebar-posts          → Публикации
  | 'stories'      // sidebar-stories        → Истории
  | 'events'       // sidebar-events         → События
  | 'promotions'   // sidebar-promotions     → Акции
  | 'delivery'     // sidebar-delivery       → Доставка  (other host: /business/delivery/...)
  | 'reviews'      // sidebar-reviews        → Отзывы
  | 'rating'       // sidebar-ratinghistory  → Рейтинг компании
  | 'promo'        // sidebar-promo          → Промоматериалы
  | 'tools'        // sidebar-map-to-site    → Карта на сайт
  | 'changes';     // sidebar-changes        → Изменения

const SIDEBAR_DATA_NAME: Record<SidebarSection, string> = {
  main:        'sidebar-main',
  info:        'sidebar-info',
  photos:      'sidebar-photos',
  pricelist:   'sidebar-pricelist',
  posts:       'sidebar-posts',
  stories:     'sidebar-stories',
  events:      'sidebar-events',
  promotions:  'sidebar-promotions',
  delivery:    'sidebar-delivery',
  reviews:     'sidebar-reviews',
  rating:      'sidebar-ratinghistory',
  promo:       'sidebar-promo',
  tools:       'sidebar-map-to-site',
  changes:     'sidebar-changes',
};

export interface SessionOptions {
  orgId: string;
  dryRun?: boolean;
  coords?: { lat: number; lon: number } | null;
}

export class Session {
  readonly orgId: string;
  readonly dryRun: boolean;
  private browser: Browser | null = null;
  private coords: { lat: number; lon: number } | null = null;
  private sessionVerified: boolean = false;

  constructor(opts: SessionOptions) {
    this.orgId = opts.orgId;
    this.dryRun = opts.dryRun ?? false;
    this.coords = opts.coords ?? null;
  }

  /** Inject GPS coordinates used by `injectGeoTags` for photo EXIF geo-tagging. */
  setCoordinates(lat: number, lon: number) {
    this.coords = { lat, lon };
  }

  async close() {
    if (this.browser) await this.browser.close();
  }

  /**
   * Proactive session health check.
   * Returns true if cookies/yandex.json still authenticates against cabinet,
   * false otherwise (with reason: expired / captcha / unknown state).
   */
  async checkSessionHealth(): Promise<{ ok: boolean; reason?: string }> {
    const storageStatePath = path.resolve(process.cwd(), 'cookies/yandex.json');
    if (!fs.existsSync(storageStatePath)) {
      return { ok: false, reason: 'Session file missing' };
    }

    const page = await this.getPage();
    try {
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

  /** Open a fresh page with cookies loaded. Caller is responsible for `page.close()`. */
  async getPage(): Promise<Page> {
    const storageStatePath = path.resolve(process.cwd(), 'cookies/yandex.json');
    if (!fs.existsSync(storageStatePath)) throw new Error(`Session file not found at ${storageStatePath}.`);
    if (!this.browser) {
      this.browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-http2'],
      });
    }
    const context = await this.browser.newContext({ storageState: storageStatePath, viewport: { width: 1920, height: 1080 } });
    return await context.newPage();
  }

  /** Take a full-page screenshot saved under data/<name>.png. */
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

  /**
   * Navigate to URL safely: dimiss popups, allow 60s for DOMContentLoaded,
   * tolerate transient errors. Always calls `dismissPopups` afterward.
   */
  async safeGoto(page: Page, url: string): Promise<void> {
    console.log(`  → Navigating to ${url}`);
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await HumanBehavior.sleep(3000, 5000);
      await this.dismissPopups(page);
    } catch (e: any) {
      console.log(`  ⚠ Navigation warning: ${e.message}`);
    }
  }

  /**
   * Navigate to a cabinet section via the persistent sidebar's `data-name` attribute.
   *
   * **Why this instead of `safeGoto`?** Yandex's sidebar nav items use stable
   * `data-name="sidebar-X"` attributes. URLs like `/p/edit/photos/` can change;
   * data-names are designed to be stable across releases.
   *
   * Works for **any organization** — only the URL host contains the orgId.
   * Sidebar is rendered on every `/p/edit/*` page, so we first land on the
   * info page (any edit page works), wait for sidebar to mount, then click.
   *
   * For pages requiring URL params (e.g. `?tag=interior`), use `safeGoto` —
   * sidebar clicks always load default state.
   *
   * @param page    Playwright Page with sidebar mounted
   * @param section SidebarSection enum (e.g. 'photos', 'reviews')
   */
  async navigateViaSidebar(page: Page, section: SidebarSection): Promise<void> {
    const dataName = SIDEBAR_DATA_NAME[section];
    if (!dataName) throw new Error(`Unknown sidebar section: ${section}`);

    // Always land on info page first — it forces the "О компании" parent
    // sidebar item into `_open` state, which mounts all sub-options. Without
    // this, navigating into a sub-section (reviews/photos/etc.) collapses
    // the parent and the next sub-section click fails with "not found".
    const infoUrl = `https://yandex.ru/sprav/${this.orgId}/p/edit/`;
    const currentUrl = page.url();
    if (!currentUrl.endsWith('/p/edit/') && !currentUrl.endsWith('/p/edit')) {
      await this.safeGoto(page, infoUrl);
    }

    // Some sections (delivery) live on a different host
    const onDelivery = section === 'delivery';

    const selector = `[data-name="${dataName}"]`;
    let link = page.locator(selector).first();
    let count = await link.count();

    // If target is a sub-option under "О компании" but not yet mounted,
    // try clicking the parent to expand it. Sub-options like reviews/photos
    // only render when the parent is in `_open` state.
    if (count === 0 && section !== 'main') {
      const parent = page.locator('[data-name="sidebar-about"]').first();
      if (await parent.count() > 0) {
        const parentClass = await parent.getAttribute('class') || '';
        if (!parentClass.includes('_open')) {
          console.log(`  � Expanding sidebar-about parent...`);
          await parent.click();
          await page.waitForTimeout(1500);
          count = await link.count();
        }
      }
    }

    if (count === 0) {
      throw new Error(
        `Sidebar item "${dataName}" not found in DOM. ` +
        `Either the section is not available for orgId=${this.orgId}, ` +
        `or the sidebar hasn't mounted yet.`,
      );
    }

    console.log(`  → Sidebar: clicking ${section} (${dataName})`);
    await link.click();
    await page.waitForLoadState('domcontentloaded', { timeout: 60000 });
    await HumanBehavior.sleep(2000, 4000);
    await this.dismissPopups(page);

    if (onDelivery) {
      console.log(`  ℹ Delivery page is on a different host (${page.url().split('/').slice(0, 4).join('/')})`);
    }
  }

  /**
   * List all sidebar sections currently available for this organization.
   * Useful for diagnostics — shows which sections the org has access to.
   */
  async listSidebarSections(page: Page): Promise<{ section: string; dataName: string; href: string | null }[]> {
    // Ensure sidebar mounted
    if (!page.url().includes('/p/edit') && !page.url().includes('/business')) {
      await this.safeGoto(page, `https://yandex.ru/sprav/${this.orgId}/p/edit/`);
    }
    return await page.evaluate(() => {
      const out: { section: string; dataName: string; href: string | null }[] = [];
      document.querySelectorAll('[data-name^="sidebar-"]').forEach(el => {
        const dataName = el.getAttribute('data-name') || '';
        const anchor = el.closest('a') || (el.tagName === 'A' ? el : null);
        const href = anchor ? (anchor as HTMLAnchorElement).getAttribute('href') : null;
        const text = el.querySelector('.sc-sidebar-ya-business-sidebar-item__nav-item-name, .sc-sidebar-ya-business-sidebar-item__option-text')?.textContent?.trim() || '';
        out.push({ section: text, dataName, href });
      });
      return out;
    });
  }

  /**
   * Hide blocking popups/modals (Paranja, InfoModal, etc.).
   * Preserves `.AddStoryForm` so it can still receive form-fill actions.
   */
  async dismissPopups(page: Page): Promise<void> {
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
      document.querySelectorAll('[data-state="popup-visible"]').forEach(el => {
        const htmlEl = el as HTMLElement;
        if (!htmlEl.classList.contains('AddStoryForm') && !htmlEl.closest('.AddStoryForm')) {
          htmlEl.style.display = 'none';
        }
      });
      document.body.style.overflow = 'auto';
    });
  }

  /**
   * Click an element using a realistic event sequence (natural click → mouse event fallback).
   * Use when Yandex's React handlers don't fire on Playwright's `locator.click()`.
   */
  async dispatchClick(page: Page, selector: string | Locator) {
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

  /** Throw if redirected to Passport, captcha visible, or "data is correct" modal showing. */
  async handleAuthAndCaptcha(page: Page): Promise<void> {
    const url = page.url();
    if (url.includes('passport.yandex.ru')) throw new Error('Authentication failed - cookies expired');
    const captchaVisible = await page.locator('.CheckboxCaptcha, .smartcaptcha-body').first().isVisible().catch(() => false);
    if (captchaVisible) throw new Error('Captcha encountered - automation blocked');

    const updateModal = page.locator('button:has-text("Все данные верны"), button:has-text("Подтвердить")').first();
    if (await updateModal.isVisible()) {
      console.log('  🛡️ Auto-confirming Yandex "data is correct" modal...');
      await HumanBehavior.naturalClick(page, updateModal);
      await HumanBehavior.sleep(1000, 2000);
    }
  }

  /**
   * Inject GPS EXIF tags into a JPEG using this.coords.
   * Returns the geo-tagged path (`<orig>_geo.jpg`) or original if non-JPEG / no coords / error.
   */
  injectGeoTags(photoPath: string): string {
    if (!this.coords) return photoPath;
    try {
      const absolutePath = path.resolve(photoPath);
      if (!photoPath.toLowerCase().match(/\.(jpg|jpeg)$/)) return photoPath;
      const jpeg = fs.readFileSync(absolutePath).toString('binary');
      const lat = this.coords.lat;
      const lng = this.coords.lon;
      const latDeg = Math.floor(Math.abs(lat));
      const latMin = Math.floor((Math.abs(lat) - latDeg) * 60);
      const latSec = Math.round(((Math.abs(lat) - latDeg) * 60 - latMin) * 60 * 100);
      const lngDeg = Math.floor(Math.abs(lng));
      const lngMin = Math.floor((Math.abs(lng) - lngDeg) * 60);
      const lngSec = Math.round(((Math.abs(lng) - lngDeg) * 60 - lngMin) * 60 * 100);
      const gps: any = {};
      gps[piexif.GPSIFD.GPSLatitudeRef] = lat >= 0 ? 'N' : 'S';
      gps[piexif.GPSIFD.GPSLatitude] = [[latDeg, 1], [latMin, 1], [latSec, 100]];
      gps[piexif.GPSIFD.GPSLongitudeRef] = lng >= 0 ? 'E' : 'W';
      gps[piexif.GPSIFD.GPSLongitude] = [[lngDeg, 1], [lngMin, 1], [lngSec, 100]];
      const exifObj = { GPS: gps };
      const exifBytes = piexif.dump(exifObj);
      const newJpeg = piexif.insert(exifBytes, jpeg);
      const geoPath = photoPath.replace(/\.(jpg|jpeg)/i, '_geo.jpg');
      fs.writeFileSync(geoPath, newJpeg, 'binary');
      return geoPath;
    } catch {
      return photoPath;
    }
  }

  /** Read input/textarea value or innerText for div elements. */
  async getFieldValue(field: Locator): Promise<string> {
    try {
      const tag = await field.evaluate(el => el.tagName.toLowerCase());
      if (tag === 'input' || tag === 'textarea') {
        return await field.inputValue();
      }
      return await field.innerText();
    } catch {
      return '';
    }
  }

  /**
   * Map a semantic key (`description`, `website`, ...) to all possible Russian
   * cabinet labels. Used by fillAndVerify/verifyField to find the right field.
   */
  getPossibleLabels(labelText: string): string[] {
    const labelMap: Record<string, string[]> = {
      description: ['Описание', 'О компании', 'Коротко о месте'],
      website: ['Сайт', 'Веб-сайт', 'Ссылка на сайт', 'URL'],
      name: ['Обычное название', 'Название'],
      title: ['Название', 'Заголовок'],
      email: ['Электронная почта', 'Email', 'E-mail'],
      phone: ['Телефон', 'Контактный телефон'],
      vk: ['ВКонтакте', 'VK', 'vk.com'],
      shortName: ['Короткое название'],
    };
    return labelMap[labelText] || [labelText];
  }

  /** Read-only check whether `expectedValue` matches the current field value. */
  async verifyField(page: Page, labelText: string, expectedValue: string): Promise<boolean> {
    const possibleLabels = this.getPossibleLabels(labelText);
    for (const finalLabel of possibleLabels) {
      const selectors = [
        `label:has-text("${finalLabel}")`,
        `div:has-text("${finalLabel}")`,
        `span:has-text("${finalLabel}")`,
        `[placeholder*="${finalLabel}"]`,
      ];
      for (const sel of selectors) {
        const possible = page.locator(sel).last().locator('input, textarea, [contenteditable="true"]').first();
        if (await possible.isVisible({ timeout: 500 }).catch(() => false)) {
          const val = await this.getFieldValue(possible);
          const normalize = (s: string) =>
            s.toLowerCase().replace(/https?:\/\/(www\.)?/, '').replace(/\/$/, '').replace(/\D/g, '');
          if (val.toLowerCase().includes(expectedValue.toLowerCase()) || normalize(val) === normalize(expectedValue)) {
            return true;
          }
        }
      }
    }
    return false;
  }

  /**
   * Find a field by label(s), clear it, type the value, verify roundtrip.
   * Tries multiple selectors (input/textarea, label+div patterns, placeholder).
   * Retries up to maxTries (default 3) by scrolling for more candidates.
   */
  async fillAndVerify(page: Page, labelText: string, value: string, maxTries = 3): Promise<boolean> {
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
            `[placeholder*="${finalLabel}"]`,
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
          const targets: Locator[] = [];
          for (const label of possibleLabels) {
            const selectors = [
              `.ya-business-input:has-text("${label}") input`,
              `.ya-business-textarea:has-text("${label}") textarea`,
              `label:has-text("${label}") + div input`,
              `label:has-text("${label}") + div textarea`,
              `[placeholder*="${label}"]`,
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
            } catch {
              /* individual target failed — continue with next */
            }
          }
          await HumanBehavior.sleep(1000, 2000);
          const actualValue = await this.getFieldValue(targets[0] || field);
          const normalize = (s: string) =>
            s.toLowerCase().replace(/https?:\/\/(www\.)?/, '').replace(/\/$/, '').replace(/\D/g, '');
          const cleanActual = actualValue.toLowerCase().replace(/https?:\/\/(www\.)?/, '').replace(/\/$/, '');
          const cleanExpected = value.toLowerCase().replace(/https?:\/\/(www\.)?/, '').replace(/\/$/, '');
          if (
            cleanActual.includes(cleanExpected) ||
            cleanExpected.includes(cleanActual) ||
            (normalize(actualValue) === normalize(value) && normalize(value).length > 0)
          ) {
            console.log(`    ✅ Verified local: "${actualValue.substring(0, 40)}..."`);
            return true;
          } else {
            console.log(`    ⚠ Verification failed (Attempt ${attempt}): Expected "${value.substring(0, 20)}", got "${actualValue.substring(0, 20)}"`);
          }
        }
      } catch (e: any) {
        console.log(`    ⚠ Error in attempt ${attempt}: ${e.message}`);
      }
      await page.evaluate(() => window.scrollBy(0, 400));
      await page.waitForTimeout(500);
    }
    console.log(`    ❌ Failed to fill/verify "${labelText}" after ${maxTries} attempts`);
    return false;
  }

  /** Set a value via React's controlled-input pattern (sets .value then dispatches input/change events). */
  async reactFill(locator: Locator, value: string) {
    await locator.evaluate((el, val) => {
      (el as HTMLInputElement).value = val;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, value);
  }

  /** Was the last checkSessionHealth() successful? */
  isSessionVerified(): boolean {
    return this.sessionVerified;
  }
}
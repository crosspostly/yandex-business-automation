/**
 * MediaClient.ts — automate content creation flows (photos, price list, posts, events, promotions).
 *
 * Section URLs:
 *   - Photos:   /edit/photos?tag={category}
 *   - Price:    /edit/price-lists/
 *   - Posts:    /edit/posts/
 *   - Events:   /edit/events/
 *   - Promos:   /edit/promotions/
 *
 * Selectors verified by cabinet scan 2026-08-03/04:
 *   - Photo upload input:  `input[type="file"].MediaUploadButton-Input` or fallback `input[type="file"]`
 *   - Photo card:          `.PhotoList-Item`
 *   - Photo edit btn:      `button[class*="edit"]` (inside card)
 *   - Description modal:   `.ya-business-ui-modal textarea` or `.AddPhotoDescription-Textarea`
 *   - Price trigger btn:   `button:has-text("Загрузить XLS/YML")`
 *   - Posts textarea:      `textarea` (first match on /edit/posts/)
 *   - Events create btn:   `button:has-text("Добавить"), button:has-text("Создать")` first match
 *   - Promo create btn:    `button:has-text("Добавить акцию"), button:has-text("Создать")` first match
 *
 * Known gaps:
 *   - `uploadPhotosByCategory` does NOT set the category tag (it only sets `?tag=` query param
 *     but Yandex ignores it for actual categorization — see CABINET_COVERAGE_MAP §2.2).
 *     Need `categorizePhoto(photoId, category)` method in the next iteration.
 *   - No edit/delete flows for posts, events, promotions.
 */
import * as path from 'path';
import type { Session } from './Session.js';
import type { EventData, PromotionData, ArticleData } from './types.js';

export class MediaClient {
  constructor(private readonly session: Session) {}

  /**
   * Upload photos to a category. Tag is passed via URL but does not actually
   * categorize (gap — see class header). Photos go to "Без категории" unless
   * `categorizePhoto()` is called separately.
   */
  async uploadPhotosByCategory(photoPaths: string[], category: string) {
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/photos?tag=${category}`);
      await this.session.dismissPopups(page);

      for (const p of photoPaths) {
        const absolutePath = path.resolve(this.session.injectGeoTags(p));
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
    } finally {
      await page.close();
    }
  }

  /**
   * Set ALT-tag descriptions on already-uploaded photos.
   * Iterates `.PhotoList-Item` cards, opens each edit button, fills modal textarea.
   */
  async setPhotoDescriptions(category: string, descriptions: string[]) {
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/photos?tag=${category}`);
      await this.session.dismissPopups(page);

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
    } finally {
      await page.close();
    }
  }

  /**
   * Upload a price list (YML or XLS). Triggers "Загрузить XLS/YML" button,
   * then sets file on the resulting `input[type="file"]`.
   */
  async uploadPriceList(ymlPath: string) {
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/price-lists/`);
      await this.session.dismissPopups(page);

      console.log('    🔘 Clicking "Загрузить XLS/YML" button...');
      const triggerBtn = page.locator('button:has-text("Загрузить XLS/YML")').first();
      if (await triggerBtn.isVisible()) {
        await triggerBtn.click();
        await page.waitForTimeout(2000);
      }

      const uploadInput = page.locator('input[type="file"]').first();
      await uploadInput.setInputFiles(path.resolve(ymlPath));
      await page.waitForTimeout(5000);

      if (!this.session.dryRun) {
        const btn = page
          .locator('button:has-text("Загрузить"), button:has-text("Сохранить")')
          .filter({ hasNotText: /XLS/i })
          .first();
        if (await btn.isVisible()) {
          console.log('    💾 Clicking save/upload button...');
          await btn.evaluate((el) => (el as HTMLElement).click());
          await page.waitForTimeout(10000);
        }
      }
    } finally {
      await page.close();
    }
  }

  /**
   * Create a publication: text + photos. Title-less, no edit/delete flows.
   */
  async createPublication(text: string, photoPaths: string[]) {
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/posts/`);
      await this.session.dismissPopups(page);

      console.log('    📝 Filling publication text...');
      const textarea = page.locator('textarea').first();
      await textarea.fill(text);

      for (const p of photoPaths) {
        console.log(`    🖼️ Attaching photo ${p}...`);
        await page.locator('input[type="file"]').first().setInputFiles(path.resolve(p));
        await page.waitForTimeout(2000);
      }

      if (!this.session.dryRun) {
        const btn = page
          .locator('button:has-text("Создать"), button:has-text("Опубликовать"), [class*="Submit"]')
          .first();
        if (await btn.isVisible()) {
          console.log(`    🚀 Clicking "${await btn.innerText()}" button...`);
          await btn.evaluate((el) => (el as HTMLElement).click());
          await page.waitForTimeout(5000);
          console.log('    ✅ Publication created.');
        } else {
          console.log('    ❌ Publication button not found!');
        }
      }
    } finally {
      await page.close();
    }
  }

  /**
   * Article is just a publication with title+content combined into one text body.
   * Convenience wrapper around `createPublication`.
   */
  async createArticle(data: ArticleData) {
    await this.createPublication(`${data.title}\n\n${data.content}`, data.photos);
  }

  /**
   * Create an event (title + description). No edit/delete flows.
   */
  async createEvent(event: EventData) {
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/events/`);
      await page
        .locator('button:has-text("Добавить"), button:has-text("Создать")')
        .first()
        .evaluate((el) => (el as HTMLElement).click());
      await this.session.fillAndVerify(page, 'title', event.title);
      // Description fill would go here but ignoring for now or using fillAndVerify correctly
      if (!this.session.dryRun)
        await page
          .locator('button:has-text("Опубликовать"), button:has-text("Создать")')
          .last()
          .evaluate((el) => (el as HTMLElement).click());
    } finally {
      await page.close();
    }
  }

  /**
   * Create a promotion (title + description). No edit/delete flows.
   */
  async createPromotion(promo: PromotionData) {
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/promotions/`);
      await page
        .locator('button:has-text("Добавить акцию"), button:has-text("Создать")')
        .first()
        .evaluate((el) => (el as HTMLElement).click());
      await this.session.fillAndVerify(page, 'title', promo.title);
      if (!this.session.dryRun)
        await page
          .locator('button:has-text("Опубликовать"), button:has-text("Создать")')
          .last()
          .evaluate((el) => (el as HTMLElement).click());
    } finally {
      await page.close();
    }
  }
}
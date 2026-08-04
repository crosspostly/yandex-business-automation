/**
 * StoriesClient.ts — automate /edit/stories/: list, add, update, delete.
 *
 * Selectors verified by cabinet scan 2026-08-04:
 *   - Story card:         `.CompanyStoryPlate` (+ variants `.CompanyStoryPlate_type_add` for the "+" tile)
 *   - Title input:        `.AddStoryForm-TitleTextInput .ya-business-input__control`
 *   - Image attach:       `.AddStoryForm input.AddStoryFormImageAttach-HiddenInput`
 *   - Button text input:  `input[placeholder*="текст кнопки"]`
 *   - Button link input:  `input[placeholder*="ссылку"]`
 *   - Publish button:     `.AddStoryForm-Submit`
 *
 * Behavior quirks:
 *   - Name input truncates to 15 chars (Yandex limit).
 *   - Button text + URL inputs only mount AFTER the first slide is uploaded.
 *   - Publish button stays disabled until all uploads complete (wait for `.Loading-Spinner` to hide).
 *   - "Как пройти" story uses bounding-box click because the tile doesn't have a unique selector.
 */
import * as path from 'path';
import type { Session } from './Session.js';

export class StoriesClient {
  constructor(private readonly session: Session) {}

  /** Navigate to /edit/stories/ and return the open page (caller responsible for closing). */
  async navigateToStories() {
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/stories/`);
      await page.waitForTimeout(5000);
      return page;
    } catch (e) {
      await page.close();
      throw e;
    }
  }

  /** Read-only: list all story names. Returns unique titles from `.CompanyStoryPlate-Title`. */
  async listStories(): Promise<string[]> {
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/stories/`);
      await this.session.dismissPopups(page);
      await page.waitForTimeout(5000);
      const items = await page.locator('.CompanyStoryPlate-Title, [class*="StoryName"]').all();
      const names: string[] = [];
      for (const item of items) {
        const text = await item.innerText();
        const cleanText = text?.replace(/\n/g, ' ').trim();
        if (cleanText) names.push(cleanText);
      }
      return [...new Set(names)];
    } finally {
      await page.close();
    }
  }

  /**
   * Delete a story by name.
   * Tries inline delete button first; falls back to opening the kebab/more menu.
   */
  async deleteStory(name: string) {
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/stories/`);
      await this.session.dismissPopups(page);
      await page.waitForTimeout(3000);

      const storyItem = page.locator('.CompanyStoryPlate').filter({ hasText: name }).last();
      if (await storyItem.isVisible()) {
        console.log(`    🗑️ Deleting story: "${name}"`);
        await storyItem.hover();
        await page.waitForTimeout(1000);

        let deleteBtn = storyItem
          .locator('button:has-text("Удалить"), [class*="delete"], [class*="Delete"], [class*="trash"]')
          .first();
        if (!(await deleteBtn.isVisible())) {
          const menuBtn = storyItem
            .locator('button [class*="More"], button [class*="Dots"], button [class*="menu"]')
            .first();
          if (await menuBtn.isVisible()) {
            await menuBtn.click();
            deleteBtn = page.locator('button:has-text("Удалить"), [role="menuitem"]:has-text("Удалить")').first();
          }
        }
        if (await deleteBtn.isVisible()) {
          await this.session.dispatchClick(page, deleteBtn);
          const confirmBtn = page
            .locator('.ya-business-ui-modal button:has-text("Удалить"), .ya-business-ui-modal button:has-text("Да")')
            .last();
          if (await confirmBtn.isVisible()) await this.session.dispatchClick(page, confirmBtn);
          await page.waitForTimeout(5000);
          console.log(`    ✅ Story "${name}" deleted.`);
        } else {
          console.log(`    ❌ Could not find delete button for story "${name}".`);
        }
      } else {
        console.log(`    ⚠ Story "${name}" not found for deletion.`);
      }
    } finally {
      await page.close();
    }
  }

  /**
   * Add a new story with name, photos, optional button (text + link).
   * Pipeline:
   *   1. Click `.CompanyStoryPlate_type_add` to open modal.
   *   2. Fill name (truncated to 15 chars).
   *   3. Upload first slide — this triggers button inputs to mount.
   *   4. Fill button text + link.
   *   5. Upload remaining slides.
   *   6. Wait for `.Loading-Spinner` to disappear, then publish.
   */
  async addStory(name: string, photoPaths: string[], buttonText?: string, buttonLink?: string) {
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/stories/`);
      await this.session.dismissPopups(page);
      await page.waitForTimeout(5000);

      console.log(`    ➕ Открываем модалку "Новая история"...`);
      const addPlate = page.locator('.CompanyStoryPlate_type_add').first();
      await addPlate.click();
      await page.waitForTimeout(4000);
      await this.session.dismissPopups(page);

      const truncatedName = name.substring(0, 15);
      console.log(`    📝 Вводим название (truncated to 15): "${truncatedName}"`);
      const nameInput = page.locator('.AddStoryForm-TitleTextInput .ya-business-input__control').first();
      await nameInput.waitFor({ state: 'visible', timeout: 10000 });
      await nameInput.fill(truncatedName);
      await page.keyboard.press('Enter');

      if (photoPaths.length > 0) {
        console.log(`    🖼️ Загружаем первый слайд (для открытия полей кнопки)...`);
        const uploadInput = page.locator('.AddStoryForm input.AddStoryFormImageAttach-HiddenInput').first();
        await uploadInput.setInputFiles(path.resolve(photoPaths[0]));
        await page.waitForTimeout(8000);
      }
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

      if (!this.session.dryRun) {
        const publishBtn = page.locator('.AddStoryForm-Submit').last();
        console.log(`    🚀 Нажимаем "Опубликовать"...`);
        await page
          .waitForFunction(
            () => {
              const btn = document.querySelector('.AddStoryForm-Submit') as HTMLButtonElement;
              return btn && !btn.disabled;
            },
            { timeout: 30000 }
          )
          .catch(() => console.log('    ⚠️ Кнопка все еще disabled, пробую подождать еще...'));
        await publishBtn.click();
        await page.waitForTimeout(10000);
        console.log(`    ✅ История "${name}" отправлена.`);
      }
    } finally {
      await page.close();
    }
  }

  /**
   * Update the "Как к вам пройти" (How to find you) template story.
   * Detected by text match ("как к" / "пройти") + bounding box click
   * because the template tile doesn't have a unique selector.
   */
  async updateDirectionStory(photoPaths: string[], buttonText?: string, buttonLink?: string) {
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/stories/`);
      await this.session.dismissPopups(page);
      await page.waitForTimeout(5000);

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
        await page.mouse.click(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2);
        await page.waitForTimeout(4000);

        const modal = page.locator('.ya-business-ui-modal__content, .AddStoryForm-Content').first();
        const removeButtons = await modal.locator('button:has([class*="bin"]), button:has([class*="Remove"])').all();
        if (removeButtons.length > 0) {
          console.log(`    🗑️ Удаляем старые слайды (${removeButtons.length})...`);
          for (const btn of removeButtons) {
            await this.session.dispatchClick(page, btn);
            await page.waitForTimeout(500);
          }
        }
        for (const p of photoPaths) {
          console.log(`    🖼️ Добавляем слайд: ${p}...`);
          const uploadInput = page.locator('input.AddStoryFormImageAttach-HiddenInput').first();
          await uploadInput.setInputFiles(path.resolve(p));
          await page.waitForTimeout(4000);
        }
        if (buttonText) {
          const textInput = page.locator('.AddStoryForm-ButtonTextInput input').first();
          if (await textInput.isVisible()) await textInput.fill(buttonText);
        }
        if (buttonLink) {
          const linkInput = page.locator('.AddStoryForm-ButtonLinkInput input').first();
          if (await linkInput.isVisible()) await linkInput.fill(buttonLink);
        }
        if (!this.session.dryRun) {
          const publishBtn = page
            .locator('button:has-text("Опубликовать"), button:has-text("Сохранить"), .AddStoryForm-Submit')
            .last();
          console.log('    🚀 Нажимаем "Опубликовать"...');
          await this.session.dispatchClick(page, publishBtn);
          await page.waitForTimeout(10000);
          console.log('    ✅ История обновлена.');
        }
      } else {
        console.log('    ⚠ Шаблон "Как к вам пройти" не найден через bounding box.');
      }
    } finally {
      await page.close();
    }
  }

  /**
   * Update an existing story by old name.
   * If name contains "пройти" → updates the "Как пройти" template.
   * Otherwise → deletes + adds (no in-place edit for regular stories).
   */
  async updateStory(oldName: string, newName: string, photoPaths: string[]) {
    if (oldName.toLowerCase().includes('пройти')) {
      await this.updateDirectionStory(photoPaths);
    } else {
      await this.deleteStory(oldName);
      await this.addStory(newName, photoPaths);
    }
  }
}
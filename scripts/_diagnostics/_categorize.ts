import * as dotenv from 'dotenv';
import { YandexBusinessClient } from '../src/YandexBusinessClient.js';

dotenv.config();

async function main() {
  const orgId = process.env.YANDEX_ORG_ID!;
  const client = new YandexBusinessClient(orgId, false);
  const c = client as any;

  // Strategy: 4 photos need categories. We uploaded:
  //   sync-media.ts:   exterior.jpg → exterior, interior.jpg → interior, test_photo.jpg → entrance
  //   upload-and-seo:  interior.jpg → interior, exterior.jpg → exterior, promo.jpg → entrance
  // Best guess mapping (in upload order, use available categories):
  //   1 → Экстерьер (exterior.jpg from sync-media)
  //   2 → Экстерьер (exterior.jpg from upload-and-seo)
  //   3 → Интерьер (interior.jpg from sync-media)
  //   4 → Интерьер (interior.jpg from upload-and-seo)
  // We skip promo.jpg/test_photo.jpg mapping since those are stock placeholders.
  // But if there are 4 unsorted, we'll try to spread them: 2→Экстерьер, 2→Интерьер.

  const plan = ['Экстерьер', 'Экстерьер', 'Интерьер', 'Интерьер'];

  try {
    const page = await c.getPage();
    try {
      await c.safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/photos`);
      await c.dismissPopups(page);
      await page.waitForTimeout(7000);

      // Find all unsorted photo cards. They're inside "Фотографии без категории" section.
      // Probe deeper — get all clickable elements near "Без категории" with image-like backgrounds
      const cardSelectors = await page.evaluate(() => {
        const cands = Array.from(document.querySelectorAll('[class*="Tile"], [class*="MediaTile"], [style*="background-image"]'));
        // Filter to those inside the "Без категории" section
        const section = Array.from(document.querySelectorAll('section, div')).find(el => el.textContent?.includes('без категории') || el.textContent?.includes('Без категории'));
        const inSection = section ? cands.filter(el => section.contains(el)) : cands;
        return {
          hasSection: !!section,
          sectionText: section?.textContent?.substring(0, 200),
          candCount: cands.length,
          inSectionCount: inSection.length,
          samples: inSection.slice(0, 6).map(el => ({
            cls: el.className?.toString()?.substring(0, 100),
            tag: el.tagName,
            style: (el as HTMLElement).style?.cssText?.substring(0, 80),
          })),
        };
      });
      console.log('CARD PROBE:', JSON.stringify(cardSelectors, null, 2));

      // Try clicking the first unsorted photo card (use a broad selector)
      const candidates = ['.PhotosPage-MediaTile', '[class*="PhotosPage-MediaTile"]', '[class*="MediaTile"]', '[class*="UnsortedPhoto"]'];
      let clicked = 0;
      for (const sel of candidates) {
        const cards = page.locator(sel);
        const count = await cards.count();
        if (count >= 1) {
          console.log(`\n✅ Found ${count} cards via ${sel}`);
          for (let i = 0; i < Math.min(count, plan.length); i++) {
            await cards.nth(i).click();
            await page.waitForTimeout(3000);
            // Look for a category picker (dropdown / radio)
            const catLabel = plan[i];
            const dropdown = page.locator('[class*="Select"], [class*="Dropdown"], select, [role="listbox"]').first();
            if (await dropdown.isVisible().catch(() => false)) {
              await dropdown.click();
              await page.waitForTimeout(1500);
              const opt = page.locator(`[role="option"]:has-text("${catLabel}"), option:has-text("${catLabel}"), button:has-text("${catLabel}")`).first();
              if (await opt.isVisible().catch(() => false)) {
                await opt.click();
                await page.waitForTimeout(2000);
                console.log(`  📂 Set photo #${i + 1} → ${catLabel}`);
                // Save
                const save = page.locator('button:has-text("Сохранить"), button:has-text("Готово")').first();
                if (await save.isVisible().catch(() => false)) {
                  await save.click();
                  await page.waitForTimeout(2000);
                }
                clicked++;
              } else {
                console.log(`  ⚠ No option "${catLabel}"`);
              }
              // Close dropdown if still open
              await page.keyboard.press('Escape');
              await page.waitForTimeout(1000);
            } else {
              console.log(`  ⚠ No dropdown for photo #${i + 1}`);
            }
          }
          break;
        }
      }
      console.log(`\n✅ Categorized ${clicked}/${plan.length} photos`);
      await page.screenshot({ path: 'data/_diag_after_cat.png', fullPage: true });
    } finally { await page.close(); }
  } finally { await client.close(); }
}

main().catch(e => { console.error('❌', e); process.exit(1); });

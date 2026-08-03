import * as dotenv from 'dotenv';
import { YandexBusinessClient } from '../src/YandexBusinessClient.js';

dotenv.config();

async function categorizeBatch(client: any, orgId: string, target: string) {
  const c = client;
  const page = await c.getPage();
  try {
    await c.safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/photos`);
    await c.dismissPopups(page);
    await page.waitForTimeout(6000);

    // Count unsorted photo tiles by clicking into them and counting
    // Strategy: we know the modal gives all selected photos the same category.
    // So we need to split 4 photos into batches of N. But since we want to apply
    // different categories, we work iteratively:
    //   Pass 1: open photo #1, set "Экстерьер", save → that photo moves out of "Без категории"
    //   Pass 2: open photo #1 (now first remaining), set "Интерьер", save → moves out
    //   ... continue until done.
    //
    // But the modal says "Выберите категорию для фотографий" with "Пропустить" — this looks like
    // a SINGLE prompt for ALL uncategorized photos, NOT per-photo.
    //
    // Check this: count tiles, click first, see how many are then "selected" before opening modal.

    const beforeCount = await page.locator(':text("без категории")').count();
    console.log(`Start: ${beforeCount} 'без категории' label visible`);

    // The Tile click apparently selects (highlights) the photo, not opens modal.
    // Looking at the earlier log: clicking tile → modal opens. The modal is for that one.
    // We click another tile, modal updates for all selected. Then choose category.

    // Let's click 2 tiles, then choose Экстерьер
    const tiles = page.locator('.MediaTile:not([class*="MediaTile-"]):not([class*="MediaTile "])');
    // Actually any descendant of MediaTile-Paranja or similar — use a broad filter.
    const tileBase = page.locator('[class*="MediaTile"]:not([class*="Paranja"]):not([class*="Stats"]):not([class*="TagBadge"]):not([class*="Delete"]):not([class*="Content"])');

    const initialTileCount = await tileBase.count();
    console.log(`Visible tiles: ${initialTileCount}`);

    if (initialTileCount < 2) {
      console.log('⚠ Too few tiles to batch-select');
      return 0;
    }

    // Click first 2 tiles
    await tileBase.nth(0).click();
    await page.waitForTimeout(800);
    await tileBase.nth(1).click();
    await page.waitForTimeout(1500);

    // Modal should appear — find it
    const modalTitle = await page.locator('.PhotoModalTag-Modal :text("Выберите категорию")').isVisible().catch(() => false);
    console.log(`Modal visible: ${modalTitle}`);

    if (modalTitle) {
      // Click "Экстерьер"
      await page.locator('.PhotoModalTag-Modal :text("Экстерьер")').first().click();
      await page.waitForTimeout(3000);
      console.log(`✅ Applied '${target}' to first 2 tiles`);
      return 2;
    } else {
      console.log('⚠ Modal did not appear');
      return 0;
    }
  } finally { await page.close(); }
}

async function main() {
  const orgId = process.env.YANDEX_ORG_ID!;
  const client = new YandexBusinessClient(orgId, false);
  const c = client as any;

  try {
    // First batch: 2 photos → Экстерьер
    const n1 = await categorizeBatch(client, orgId, 'Экстерьер');
    await new Promise(r => setTimeout(r, 5000));

    // Second batch: 2 photos → Интерьер
    const n2 = await categorizeBatch(client, orgId, 'Интерьер');
    await new Promise(r => setTimeout(r, 5000));

    // Verify: navigate to photos page and check counts
    const page = await c.getPage();
    try {
      await c.safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/photos`);
      await c.dismissPopups(page);
      await page.waitForTimeout(5000);
      const stats = await page.evaluate(() => {
        const rows = document.querySelectorAll('[class*="PhotosPage-Row"]');
        const out: any[] = [];
        rows.forEach(r => {
          const t = r.querySelector('[class*="Title"]')?.textContent?.trim();
          const c = r.querySelector('[class*="Count"]')?.textContent?.trim();
          if (t) out.push({ title: t, count: c });
        });
        return out;
      });
      console.log('Final photo stats:', JSON.stringify(stats, null, 2));
      await page.screenshot({ path: 'data/_diag_final_photos.png', fullPage: true });
      console.log('📸 data/_diag_final_photos.png');
    } finally { await page.close(); }

    console.log(`\n✅ Categorized: ${n1 + n2}`);
  } finally { await client.close(); }
}

main().catch(e => { console.error('❌', e); process.exit(1); });

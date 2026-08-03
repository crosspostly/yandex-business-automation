import * as dotenv from 'dotenv';
import { YandexBusinessClient } from '../src/YandexBusinessClient.js';

dotenv.config();

async function main() {
  const orgId = process.env.YANDEX_ORG_ID!;
  const client = new YandexBusinessClient(orgId, false);
  const c = client as any;

  try {
    const page = await c.getPage();
    try {
      await c.safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/photos`);
      await c.dismissPopups(page);
      await page.waitForTimeout(7000);

      // Click first photo → modal opens with all 4 unsorted → pick "Экстерьер"
      await page.locator('.MediaTile').first().click();
      await page.waitForTimeout(3000);

      const modalTitle = await page.locator('.PhotoModalTag-Modal').isVisible().catch(() => false);
      if (!modalTitle) {
        console.log('⚠ Modal did not open');
        return;
      }

      // Click "Экстерьер" — it's a span/link inside the modal
      const ekst = page.locator('.PhotoModalTag-Modal :text("Экстерьер")').first();
      await ekst.click({ force: true });
      await page.waitForTimeout(5000);

      console.log('✅ Applied "Экстерьер" to 4 unsorted photos');

      // Verify
      await page.waitForTimeout(3000);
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
      await page.screenshot({ path: 'data/_diag_committed.png', fullPage: true });
      console.log('📸 data/_diag_committed.png');
    } finally { await page.close(); }
  } finally { await client.close(); }
}

main().catch(e => { console.error('❌', e); process.exit(1); });

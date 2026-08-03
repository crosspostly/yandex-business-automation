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

      // Click first MediaTile (a photo card)
      const firstTile = page.locator('[class*="MediaTile"]:not([class*="MediaTile-"])').first();
      await firstTile.click();
      await page.waitForTimeout(3000);

      const modal = await page.evaluate(() => {
        const m = document.querySelector('.PhotoModalTag-Modal');
        const allBtns = m ? Array.from(m.querySelectorAll('button')).map(b => b.textContent?.trim().substring(0, 60)) : [];
        const allClassNames = m ? Array.from(new Set(Array.from(m.querySelectorAll('*')).flatMap(el =>
          (typeof el.className === 'string' ? el.className : '').split(/\s+/)))) : [];
        return {
          modalVisible: !!document.querySelector('.PhotoModalTag-Modal_visible'),
          modalTitle: m?.querySelector('[class*="Title"], h2, h3')?.textContent?.trim(),
          buttons: allBtns,
          innerText: m?.textContent?.substring(0, 1500),
          hasCategories: m?.textContent?.includes('Экстерьер') || m?.textContent?.includes('Интерьер'),
        };
      });
      console.log('MODAL:', JSON.stringify(modal, null, 2));
      await page.screenshot({ path: 'data/_diag_modal.png', fullPage: true });
      console.log('📸 data/_diag_modal.png');

      // Close
      await page.keyboard.press('Escape');
    } finally { await page.close(); }
  } finally { await client.close(); }
}

main().catch(e => { console.error('❌', e); process.exit(1); });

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

      // Click first MediaTile (a photo card) and inspect modal title precisely
      const tileBase = page.locator('.MediaTile').first();
      await tileBase.click();
      await page.waitForTimeout(3000);

      const modalInfo = await page.evaluate(() => {
        const m = document.querySelector('.PhotoModalTag-Modal');
        return {
          title: m?.querySelector('[class*="Title"], h2')?.textContent?.trim(),
          fullText: m?.textContent?.substring(0, 800),
          allInputs: m ? Array.from(m.querySelectorAll('input, button, [role="button"], [role="radio"], label')).map(i => i.textContent?.trim().substring(0, 40)).filter(t => t) : [],
        };
      });
      console.log('MODAL AFTER 1 CLICK:', JSON.stringify(modalInfo, null, 2));
      await page.screenshot({ path: 'data/_diag_modal_1click.png', fullPage: true });

      // Close
      await page.keyboard.press('Escape');
      await page.waitForTimeout(2000);

      // Click TWO tiles and re-check
      const tiles = page.locator('.MediaTile');
      const t0 = await tiles.nth(0).isVisible();
      const t1 = await tiles.nth(1).isVisible();
      console.log(`Tile[0] visible: ${t0}, Tile[1] visible: ${t1}`);

      if (t0) await tiles.nth(0).click({ force: true });
      await page.waitForTimeout(800);
      // Try clicking the second tile — may be blocked by modal, but let's see
      if (t1) {
        try {
          await tiles.nth(1).click({ force: true, timeout: 5000 });
          await page.waitForTimeout(1500);
        } catch (e: any) {
          console.log('Could not click 2nd tile (modal blocking):', e.message.substring(0, 100));
        }
      }

      const modalInfo2 = await page.evaluate(() => {
        const m = document.querySelector('.PhotoModalTag-Modal');
        return { title: m?.querySelector('[class*="Title"], h2')?.textContent?.trim(), fullText: m?.textContent?.substring(0, 500) };
      });
      console.log('MODAL AFTER 2 CLICKS:', JSON.stringify(modalInfo2, null, 2));
    } finally { await page.close(); }
  } finally { await client.close(); }
}

main().catch(e => { console.error('❌', e); process.exit(1); });

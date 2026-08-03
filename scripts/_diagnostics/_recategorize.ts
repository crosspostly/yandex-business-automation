import * as dotenv from 'dotenv';
import { YandexBusinessClient } from '../src/YandexBusinessClient.js';

dotenv.config();

const CATEGORY_RU: Record<string, string> = {
  exterior: 'Экстерьер',
  interior: 'Интерьер',
  entrance: 'Вход',
  goods: 'Товары',
  services: 'Услуги',
  video: 'Видео',
  logo: 'Логотип',
  panorama: 'Панорама',
};

async function main() {
  const orgId = process.env.YANDEX_ORG_ID!;
  const client = new YandexBusinessClient(orgId, false);
  const c = client as any;

  // Strategy: for each category that has 0 photos, navigate to "Без категории"
  // and try to set category on individual photos via right-click or hover menu.
  // First, gather the current photo structure by inspecting DOM.
  try {
    const page = await c.getPage();
    try {
      await c.safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/photos`);
      await c.dismissPopups(page);
      await page.waitForTimeout(5000);

      // Inspect PhotosPage structure
      const structure = await page.evaluate(() => {
        const rows = document.querySelectorAll('[class*="PhotosPage-Row"]');
        const out: any[] = [];
        rows.forEach(row => {
          const classes = row.className;
          const rowType = classes.match(/PhotosPage-Row_type_(\S+)/)?.[1];
          const countText = row.querySelector('[class*="Count"]')?.textContent || '';
          const titleText = row.querySelector('[class*="Title"]')?.textContent || '';
          out.push({ type: rowType, title: titleText, count: countText });
        });
        return out;
      });
      console.log('📊 Photos page structure:');
      console.log(JSON.stringify(structure, null, 2));

      // Try to find the "Без категории" row and click into it
      const noCat = page.locator(':text("Без категории")').first();
      if (await noCat.isVisible().catch(() => false)) {
        console.log('\n📂 Opening "Без категории"...');
        await noCat.click();
        await page.waitForTimeout(5000);

        // Now inspect photo items in this section
        const photoItems = await page.evaluate(() => {
          // Try common selectors
          const candidates = [
            '.PhotosPage-GridItem',
            '[class*="PhotosPage"][class*="Item"]',
            '[class*="photo-item"]',
            '[class*="PhotoItem"]',
            '[class*="PhotoCard"]',
            '[class*="PhotosListItem"]',
          ];
          const counts: Record<string, number> = {};
          for (const sel of candidates) {
            counts[sel] = document.querySelectorAll(sel).length;
          }
          // Get all class names containing Photo/photo
          const allClasses = new Set<string>();
          document.querySelectorAll('*').forEach(el => {
            if (el.className && typeof el.className === 'string') {
              el.className.split(/\s+/).forEach((c: string) => {
                if (c && /photo/i.test(c)) allClasses.add(c);
              });
            }
          });
          return { counts, photoClasses: Array.from(allClasses).sort() };
        });
        console.log('📸 Photo item selectors:', JSON.stringify(photoItems, null, 2));

        await page.screenshot({ path: 'data/_diag_nocat.png', fullPage: true });
        console.log('📸 Screenshot: data/_diag_nocat.png');
      }
    } finally { await page.close(); }
  } finally { await client.close(); }
}

main().catch(e => { console.error('❌', e); process.exit(1); });

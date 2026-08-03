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
      await c.safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/photos?tag=exterior`);
      await c.dismissPopups(page);
      await page.waitForTimeout(8000);

      const probe = await page.evaluate(() => {
        // Get ALL classes from the entire DOM
        const allClasses = new Set<string>();
        document.querySelectorAll('*').forEach(el => {
          if (el.className && typeof el.className === 'string') {
            el.className.split(/\s+/).forEach(c => { if (c) allClasses.add(c); });
          }
        });
        return {
          totalNodes: document.querySelectorAll('*').length,
          // Try several photo-card-shaped selectors
          selectors: {
            'img': document.querySelectorAll('img').length,
            '[src*="avatars"]': document.querySelectorAll('[src*="avatars"]').length,
            '[src*="photos"]': document.querySelectorAll('[src*="photos"]').length,
            '[style*="background-image"]': document.querySelectorAll('[style*="background-image"]').length,
            'button': document.querySelectorAll('button').length,
            'button[aria-label]': document.querySelectorAll('button[aria-label]').length,
            '[class*="Image"]': document.querySelectorAll('[class*="Image"]').length,
            '[class*="Tile"]': document.querySelectorAll('[class*="Tile"]').length,
            '[class*="Card"]': document.querySelectorAll('[class*="Card"]').length,
            '[data-testid]': document.querySelectorAll('[data-testid]').length,
          },
          // Print body text snippet to see what page we're on
          bodySnippet: document.body.innerText.substring(0, 1200),
          // Sample elements that have src
          imgs: Array.from(document.querySelectorAll('img')).slice(0, 5).map(img => ({
            src: (img as HTMLImageElement).src.substring(0, 60),
            alt: img.alt,
            cls: img.className?.toString().substring(0, 80),
          })),
        };
      });
      console.log(JSON.stringify(probe, null, 2));
      await page.screenshot({ path: 'data/_diag_exterior.png', fullPage: true });
      console.log('📸 data/_diag_exterior.png');
    } finally { await page.close(); }
  } finally { await client.close(); }
}

main().catch(e => { console.error('❌', e); process.exit(1); });

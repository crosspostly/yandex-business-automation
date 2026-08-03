import * as dotenv from 'dotenv';
import { YandexBusinessClient } from '../src/YandexBusinessClient.js';
import * as fs from 'fs';

dotenv.config();

async function main() {
  const orgId = process.env.YANDEX_ORG_ID!;
  const client = new YandexBusinessClient(orgId, false);
  try {
    // Reuse internal helpers via cast
    const c = client as any;
    const page = await c.getPage();
    try {
      await c.safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/photos?tag=interior`);
      await c.dismissPopups(page);
      await page.waitForTimeout(5000);

      // Snapshot what's actually in the DOM
      const dom = await page.evaluate(() => {
        const allClasses: string[] = [];
        document.querySelectorAll('*').forEach(el => {
          if (el.className && typeof el.className === 'string') {
            el.className.split(/\s+/).forEach(cls => {
              if (cls && cls.length > 5 && cls.includes('Photo')) allClasses.push(cls);
            });
          }
        });
        return {
          title: document.title,
          classSamples: Array.from(new Set(allClasses)).slice(0, 50),
          candidateCards: {
            'PhotoList-Item': document.querySelectorAll('.PhotoList-Item').length,
            '[class*="PhotoCard"]': document.querySelectorAll('[class*="PhotoCard"]').length,
            '[class*="PhotoTile"]': document.querySelectorAll('[class*="PhotoTile"]').length,
            '[class*="PhotoItem"]': document.querySelectorAll('[class*="PhotoItem"]').length,
            '[class*="photo"]': document.querySelectorAll('[class*="photo"]').length,
            'article': document.querySelectorAll('article').length,
            '[role="img"]': document.querySelectorAll('[role="img"]').length,
            'img': document.querySelectorAll('img').length,
          },
          bodyTextSnippet: document.body.innerText.substring(0, 800),
        };
      });
      console.log(JSON.stringify(dom, null, 2));
      await page.screenshot({ path: 'data/_diag_photos.png', fullPage: true });
    } finally { await page.close(); }
  } finally { await client.close(); }
}

main().catch(e => { console.error('❌', e); process.exit(1); });

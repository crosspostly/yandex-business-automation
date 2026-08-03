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
      await c.safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/`);
      await c.dismissPopups(page);
      await page.waitForTimeout(8000);
      // Long scroll
      for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 1500); await page.waitForTimeout(500); }
      await page.waitForTimeout(2000);

      // Sidebar items — try various selectors
      const items = await page.evaluate(() => {
        const result: any[] = [];
        // Sidebar nav items with text
        const sels = ['.sc-sidebar-ya-business-nav-link', '[class*="sidebar-item__nav-item"]', 'nav a', 'nav [class*="Item"]', '[role="link"]', 'aside a'];
        for (const sel of sels) {
          const els = document.querySelectorAll(sel);
          els.forEach(el => {
            const text = el.textContent?.trim().substring(0, 60);
            const cls = el.className?.toString().substring(0, 80);
            if (text) result.push({ sel, text, cls });
          });
        }
        return result.slice(0, 60);
      });
      console.log(JSON.stringify(items, null, 2));
    } finally { await page.close(); }
  } finally { await client.close(); }
}

main().catch(e => { console.error(e); process.exit(1); });

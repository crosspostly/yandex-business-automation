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
      // Long scroll to load all
      for (let i = 0; i < 6; i++) {
        await page.mouse.wheel(0, 1500);
        await page.waitForTimeout(500);
      }
      await page.waitForTimeout(3000);

      const links = await page.evaluate((): any[] => {
        const out: any[] = [];
        const anchors = Array.from(document.querySelectorAll('a[href*="yandex.ru/sprav/"]'));
        anchors.forEach(a => {
          const ahref = (a as HTMLAnchorElement).href;
          const text = a.textContent?.trim().substring(0, 60);
          if (text) {
            out.push({ url: ahref.replace(/https:\/\/yandex\.ru\/sprav\/[^\/]+\//, '').substring(0, 60), text });
          }
        });
        return out;
      });
      console.log('All sidebar links:');
      console.log(JSON.stringify(links, null, 2));
    } finally { await page.close(); }
  } finally { await client.close(); }
}

main().catch(e => { console.error(e); process.exit(1); });

import { chromium } from 'playwright-extra';
import stealth from 'puppeteer-extra-plugin-stealth';
import * as dotenv from 'dotenv';
dotenv.config();
chromium.use(stealth());

(async () => {
  const orgId = process.env.YANDEX_ORG_ID!;
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-http2'] });
  const ctx = await browser.newContext({ storageState: 'cookies/yandex.json' });
  const page = await ctx.newPage();
  await page.goto(`https://yandex.ru/sprav/${orgId}/p/edit/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);

  const data = await page.evaluate(() => {
    const out: any = {};
    // Find all InfoBlockCarcass-Row with feature-name in the Доступность section
    const rows = Array.from(document.querySelectorAll('.InfoBlockCarcass-Row[feature-name]'));
    for (const row of rows) {
      const fname = row.getAttribute('feature-name');
      // Find the H3 label
      const h3 = row.querySelector('h3, h2');
      const label = h3?.textContent?.trim() || '';
      // Find all radios in this row
      const radios = row.querySelectorAll('input[type="radio"]');
      // Find active item
      const active = row.querySelector('[class*="_checked"], [class*="_active"]');
      const activeText = active?.textContent?.trim().substring(0, 40) || null;
      out[fname || 'unknown'] = {
        label,
        radios: radios.length,
        radioValues: Array.from(radios).map(r => (r as HTMLInputElement).value),
        activeText,
        // Find any visible label/button text
        allText: row.textContent?.substring(0, 200).trim() || '',
      };
    }
    return out;
  });
  console.log(JSON.stringify(data, null, 2));
  await browser.close();
})();

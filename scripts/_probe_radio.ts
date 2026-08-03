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
    const radios = Array.from(document.querySelectorAll('input[type="radio"]'));
    return radios.map(r => {
      const ri = r as HTMLInputElement;
      // Walk up to find a parent InfoBlockCarcass-Row or similar
      let row: Element | null = r;
      let featureName: string | null = null;
      let rowClass: string | null = null;
      for (let i = 0; i < 15 && row; i++) {
        if (row.classList && row.classList.contains('InfoBlockCarcass-Row')) {
          featureName = row.getAttribute('feature-name');
          rowClass = row.className;
          break;
        }
        row = row.parentElement;
      }
      // Find nearest heading
      let heading: string | null = null;
      let el: Element | null = r;
      for (let i = 0; i < 10 && el; i++) {
        const prevHeading = el.parentElement?.querySelector('h3, h2');
        if (prevHeading?.textContent && prevHeading.textContent.trim().length < 100) {
          heading = prevHeading.textContent.trim();
          break;
        }
        el = el.parentElement;
      }
      return {
        value: ri.value,
        name: ri.name,
        checked: ri.checked,
        featureName,
        rowClass: rowClass?.substring(0, 80),
        heading,
      };
    });
  });
  console.log(JSON.stringify(data, null, 2));
  await browser.close();
})();
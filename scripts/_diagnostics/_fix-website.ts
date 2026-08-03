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
      // Try the URL pattern first
      let navigated = false;
      for (const url of [
        `https://yandex.ru/sprav/${orgId}/p/edit/site/`,
        `https://yandex.ru/sprav/${orgId}/p/edit/site`,
        `https://yandex.ru/sprav/${orgId}/p/edit/website/`,
        `https://yandex.ru/sprav/${orgId}/p/edit/info/`,
      ]) {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(3000);
        const url2 = page.url();
        const hasUrlField = await page.locator('input[type="url"], input[name*="url"], input[name*="site"], input[placeholder*="сайт"], input[placeholder*="http"]').count();
        const hasSiteLink = await page.locator(':text("Веб-сайт"), :text("Сайт"), :text("URL")').count();
        if (hasUrlField > 0 || hasSiteLink > 0) {
          console.log(`✅ ${url} → found ${hasUrlField} URL inputs, ${hasSiteLink} 'site' labels`);
          navigated = true;
          break;
        }
      }

      if (!navigated) {
        console.log('No dedicated site page — going back to /edit/ and trying sidebar click');
        await c.safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/`);
        await c.dismissPopups(page);
        await page.waitForTimeout(5000);

        // Click sidebar Сайт item
        const sidebar = page.locator('.sc-sidebar-ya-business-sidebar-item__nav-item-name:text("Сайт")').first();
        if (await sidebar.isVisible({ timeout: 5000 }).catch(() => false)) {
          await sidebar.click();
          await page.waitForTimeout(5000);
          console.log('After sidebar click:', page.url());
        }
      }

      // Take screenshot
      await page.screenshot({ path: 'data/_diag_site.png', fullPage: true });
      console.log('📸 data/_diag_site.png');

      // Look for site input on this page
      const dom = await page.evaluate(() => {
        // Get all inputs with current value or placeholder about URL
        const inputs = Array.from(document.querySelectorAll('input, textarea')).map(i => ({
          tag: i.tagName,
          type: (i as HTMLInputElement).type,
          name: (i as HTMLInputElement).name,
          placeholder: (i as HTMLInputElement).placeholder,
          value: (i as HTMLInputElement).value?.substring(0, 80),
          cls: i.className?.toString().substring(0, 60),
        }));
        return {
          url: location.href,
          title: document.title,
          inputs: inputs.slice(0, 30),
          bodySnippet: document.body.innerText.substring(0, 600),
        };
      });
      console.log(JSON.stringify(dom, null, 2));
    } finally { await page.close(); }
  } finally { await client.close(); }
}

main().catch(e => { console.error('❌', e); process.exit(1); });

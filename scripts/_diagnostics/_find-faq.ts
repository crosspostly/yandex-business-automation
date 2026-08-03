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
      await page.waitForTimeout(5000);

      // Find FAQ-related links in sidebar
      const links = await page.evaluate(() => {
        const result: { url: string; text: string }[] = [];
        const anchors = Array.from(document.querySelectorAll('a[href*="faq"], a[href*="questions"], a[href*="qa"]'));
        for (const a of anchors) {
          result.push({
            url: (a as HTMLAnchorElement).href,
            text: a.textContent?.trim().substring(0, 50) || '',
          });
        }
        // Also look for sidebar items with FAQ text
        const sidebarItems = Array.from(document.querySelectorAll('[class*="sidebar-item__nav-item-name"]'));
        for (const item of sidebarItems) {
          const txt = item.textContent?.trim();
          if (txt && (txt.includes('Вопрос') || txt.toLowerCase().includes('faq') || txt.includes('Часто задаваем'))) {
            const parent = item.closest('a');
            if (parent) {
              result.push({ url: (parent as HTMLAnchorElement).href, text: txt });
            }
          }
        }
        return result;
      });
      console.log('FAQ-related links:');
      console.log(JSON.stringify(links, null, 2));

      // Try clicking the "Вопросы и ответы" sidebar item if it exists
      const faqNav = page.locator('a:has-text("Вопросы и ответы"), a:has-text("FAQ"), [class*="sidebar-item"] :text("Вопросы")').first();
      if (await faqNav.isVisible({ timeout: 3000 }).catch(() => false)) {
        const targetUrl = await faqNav.evaluate(el => (el as HTMLAnchorElement).href).catch(() => '');
        console.log(`FAQ nav URL: ${targetUrl}`);
        await faqNav.click();
        await page.waitForTimeout(8000);
        console.log('After click URL:', page.url());

        const data = await page.evaluate((): any => {
          return {
            title: document.title,
            bodyText: document.body.innerText.substring(0, 1500),
          };
        });
        console.log(JSON.stringify(data, null, 2));
      }

      await page.screenshot({ path: 'data/_diag_faq_nav.png', fullPage: true });
    } finally { await page.close(); }
  } finally { await client.close(); }
}

main().catch(e => { console.error(e); process.exit(1); });

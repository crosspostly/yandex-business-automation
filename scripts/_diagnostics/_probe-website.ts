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

      // Scroll the page to load all sections
      for (let i = 0; i < 5; i++) {
        await page.mouse.wheel(0, 1000);
        await page.waitForTimeout(800);
      }
      await page.waitForTimeout(2000);

      // Find anything related to website/url/sait
      const probe = await page.evaluate(() => {
        const matches: any[] = [];
        const all = document.querySelectorAll('*');
        for (const el of Array.from(all)) {
          const text = el.textContent?.trim()?.substring(0, 80) || '';
          if ((text === 'Сайт' || text === 'Веб-сайт' || text.includes('Добавить сайт') || text.includes('Добавить ссылку')) && el.children.length < 3) {
            matches.push({
              tag: el.tagName,
              cls: el.className?.toString().substring(0, 80),
              text: text.substring(0, 60),
              parent: el.parentElement?.className?.toString().substring(0, 80),
            });
          }
          if (el.tagName === 'BUTTON' || el.tagName === 'A') {
            const t = el.textContent?.trim() || '';
            if (t.includes('Добавить') && (t.includes('сайт') || t.includes('ссылк') || t.includes('контакт'))) {
              matches.push({
                tag: el.tagName,
                cls: el.className?.toString().substring(0, 80),
                text: t.substring(0, 60),
                type: (el as HTMLButtonElement).type,
              });
            }
          }
        }
        return { matches: matches.slice(0, 20), allButtons: Array.from(document.querySelectorAll('button')).map(b => b.textContent?.trim().substring(0, 40)).filter(t => t && (t as string).length > 0).slice(0, 30) };
      });
      console.log(JSON.stringify(probe, null, 2));
      await page.screenshot({ path: 'data/_diag_edit.png', fullPage: true });
      console.log('📸 data/_diag_edit.png');
    } finally { await page.close(); }
  } finally { await client.close(); }
}

main().catch(e => { console.error('❌', e); process.exit(1); });

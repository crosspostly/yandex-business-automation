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
      for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 1500); await page.waitForTimeout(500); }
      await page.waitForTimeout(2000);
      const r = await page.evaluate(() => {
        // Find any element containing FAQ-related text
        const all = document.querySelectorAll('*');
        const matches: any[] = [];
        for (const el of Array.from(all)) {
          const txt = el.textContent?.trim() || '';
          if (el.children.length === 0 && (txt.includes('Вопросы и ответы') || txt === 'Вопросы и ответы' || txt.includes('FAQ'))) {
            matches.push({
              tag: el.tagName,
              cls: el.className?.toString().substring(0, 100),
              text: txt.substring(0, 100),
              parentText: el.parentElement?.textContent?.trim().substring(0, 200),
            });
          }
        }
        // Also try URLs likely for FAQ
        return {
          matches: matches.slice(0, 10),
          textMentions: (document.body.innerText.match(/Вопросы и ответы/g) || []).length,
          bodyHasQ: document.body.innerText.includes('вопрос'),
        };
      });
      console.log(JSON.stringify(r, null, 2));
    } finally { await page.close(); }
  } finally { await client.close(); }
}

main().catch(e => { console.error(e); process.exit(1); });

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
      await c.safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/reviews/`);
      await c.dismissPopups(page);
      await page.waitForTimeout(8000);

      const text = await page.evaluate(() => document.body.innerText);
      const hasFaq = text.includes('Вопрос') && text.includes('Ответ');
      const hasAddFaq = text.includes('Добавить вопрос') || text.includes('Задать вопрос');
      console.log('Reviews page:');
      console.log('  Has "Вопрос"/"Ответ" pair:', hasFaq);
      console.log('  Has "Добавить вопрос" btn:', hasAddFaq);
      console.log('  Body text snippet:', text.substring(0, 1500));
      await page.screenshot({ path: 'data/_diag_reviews.png', fullPage: true });
    } finally { await page.close(); }
  } finally { await client.close(); }
}

main().catch(e => { console.error(e); process.exit(1); });

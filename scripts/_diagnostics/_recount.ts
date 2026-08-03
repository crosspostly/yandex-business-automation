import * as dotenv from 'dotenv';
import { YandexBusinessClient } from '../src/YandexBusinessClient.js';

dotenv.config();

async function probe(page: any, label: string, url: string) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(8000);
  const data = await page.evaluate((): any => {
    return {
      url: location.href,
      title: document.title,
      // All headings / question-like elements
      questions: Array.from(document.querySelectorAll('h1, h2, h3, [class*="Title"], [class*="title"], [class*="Question"]'))
        .map(el => el.textContent?.trim().substring(0, 100))
        .filter((t): t is string => !!t && t.length > 5 && t.length < 200)
        .slice(0, 20),
      // Total visible text length
      textLen: document.body.innerText.length,
      textSample: document.body.innerText.substring(0, 800),
    };
  });
  console.log(`\n=== ${label} (${url}) ===`);
  console.log(JSON.stringify(data, null, 2));
  return data;
}

async function main() {
  const orgId = process.env.YANDEX_ORG_ID!;
  const client = new YandexBusinessClient(orgId, false);
  const c = client as any;

  try {
    const page = await c.getPage();
    try {
      await probe(page, 'FAQ (a)', `https://yandex.ru/sprav/${orgId}/p/edit/faq/`);
      await probe(page, 'FAQ (edit URL pattern)', `https://yandex.ru/sprav/${orgId}/p/edit/faq`);
      await probe(page, 'Posts (publications)', `https://yandex.ru/sprav/${orgId}/p/edit/posts/`);
      await probe(page, 'Posts (no slash)', `https://yandex.ru/sprav/${orgId}/p/edit/posts`);
    } finally { await page.close(); }
  } finally { await client.close(); }
}

main().catch(e => { console.error(e); process.exit(1); });

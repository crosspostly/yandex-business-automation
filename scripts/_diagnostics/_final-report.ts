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
      // 1. Main edit page — basic info card
      await c.safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/`);
      await c.dismissPopups(page);
      await page.waitForTimeout(8000);

      for (let i = 0; i < 4; i++) {
        await page.mouse.wheel(0, 1200);
        await page.waitForTimeout(700);
      }

      const basic = await page.evaluate((): any => {
        const candidates = Array.from(document.querySelectorAll('label, span, div'));
        const lbls = ['Обычное название', 'Название', 'Описание', 'О компании', 'Сайт', 'Веб-сайт', 'ВКонтакте', 'Телефон'];
        const out: any = { title: document.title };
        for (const lbl of lbls) {
          const matches = candidates.filter(el => {
            const t = el.textContent?.trim();
            return t && t.length < 50 && (t === lbl || t.startsWith(lbl + ' '));
          });
          let value: string | null = null;
          for (const c of matches.slice(0, 5)) {
            const next = c.parentElement?.querySelector('input, textarea') as HTMLInputElement | null;
            if (next?.value) { value = next.value.substring(0, 150); break; }
          }
          out[lbl] = value;
        }
        return out;
      });
      console.log('📋 BASIC INFO:');
      console.log(JSON.stringify(basic, null, 2));
      await page.screenshot({ path: 'data/_final_basic.png', fullPage: true });

      // 2. Photos page stats
      await c.safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/photos`);
      await c.dismissPopups(page);
      await page.waitForTimeout(6000);
      const photos = await page.evaluate(() => {
        const rows = document.querySelectorAll('[class*="PhotosPage-Row"]');
        const out: any[] = [];
        rows.forEach(r => {
          const t = r.querySelector('[class*="Title"]')?.textContent?.trim();
          const c = r.querySelector('[class*="Count"]')?.textContent?.trim();
          if (t && c) out.push({ title: t, count: parseInt(c) || 0 });
        });
        return { total: out.reduce((a, r) => a + r.count, 0), byCategory: out };
      });
      console.log('\n📸 PHOTOS:');
      console.log(JSON.stringify(photos, null, 2));
      await page.screenshot({ path: 'data/_final_photos.png', fullPage: true });

      // 3. Stories count
      await c.safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/stories`);
      await c.dismissPopups(page);
      await page.waitForTimeout(8000);
      const stories = await page.evaluate(() => {
        const items = document.querySelectorAll('.CompanyStoryPlate');
        const visibleItems = Array.from(items).filter(it => (it as HTMLElement).offsetParent !== null);
        const titles = Array.from(visibleItems).map(it => it.textContent?.trim().substring(0, 60));
        return { count: visibleItems.length, titles };
      });
      console.log('\n🎬 STORIES:');
      console.log(JSON.stringify(stories, null, 2));
      await page.screenshot({ path: 'data/_final_stories.png', fullPage: true });

      // 4. FAQ count
      await c.safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/faq/`);
      await c.dismissPopups(page);
      await page.waitForTimeout(6000);
      const faq = await page.evaluate(() => {
        const items = document.querySelectorAll('[class*="FaqItem"], [class*="faq-question"], [class*="FaqList"] > *');
        const titles = Array.from(items).map(it => it.textContent?.trim().substring(0, 80));
        return { count: items.length, sample: titles.slice(0, 10) };
      });
      console.log('\n❓ FAQ:');
      console.log(JSON.stringify(faq, null, 2));
      await page.screenshot({ path: 'data/_final_faq.png', fullPage: true });

      // 5. Publications
      await c.safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/posts`);
      await c.dismissPopups(page);
      await page.waitForTimeout(6000);
      const posts = await page.evaluate(() => {
        const items = document.querySelectorAll('[class*="PostItem"], [class*="PostList"] > *, [class*="PublicationsList"] > *');
        return { count: items.length, sample: Array.from(items).map(it => it.textContent?.trim().substring(0, 100)).slice(0, 5) };
      });
      console.log('\n📝 PUBLICATIONS:');
      console.log(JSON.stringify(posts, null, 2));
      await page.screenshot({ path: 'data/_final_posts.png', fullPage: true });

      console.log('\n✅ Final state captured. Screenshots in data/_final_*.png');
    } finally { await page.close(); }
  } finally { await client.close(); }
}

main().catch(e => { console.error('❌', e); process.exit(1); });

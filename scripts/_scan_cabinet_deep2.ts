/**
 * _scan_cabinet_deep2.ts — Comprehensive deep cabinet scan.
 * Drills into EVERY section of the cabinet, captures selectors + structure,
 * and reports what's covered by current engine methods and what's not.
 *
 * This is the input for the gap analysis in §Gap & Next.
 */
import { YandexBusinessClient } from '../src/YandexBusinessClient.js';
import * as fs from 'fs';
import * as path from 'path';

const SECTIONS = [
  { name: 'data',         url: '/edit/' },
  { name: 'photos',       url: '/edit/photos/' },
  { name: 'price-lists',  url: '/edit/price-lists/' },
  { name: 'stories',      url: '/edit/stories/' },
  { name: 'posts',        url: '/edit/posts/' },
  { name: 'events',       url: '/edit/events/' },
  { name: 'promotions',   url: '/edit/promotions/' },
  { name: 'reviews',      url: '/edit/reviews/' },
  { name: 'tools',        url: '/edit/tools/' },
  { name: 'delivery',     url: '/edit/delivery/' },
  { name: 'rating-history', url: '/edit/rating-history/' },
];

(async () => {
  const orgId = process.env.YANDEX_ORG_ID || '139964443366';
  const client = new YandexBusinessClient(orgId, true);
  const out: any = { orgId, sections: {} };

  for (const sec of SECTIONS) {
    const page = await client['getPage']();
    try {
      const url = `https://yandex.ru/sprav/${orgId}/p${sec.url}`;
      console.log(`\n=== ${sec.name} (${url}) ===`);
      await client['safeGoto'](page, url);
      await page.waitForTimeout(3500);

      // Capture full DOM summary
      const data = await page.evaluate(() => {
        const allInputs = Array.from(document.querySelectorAll('input,textarea,select'))
          .map(el => ({
            tag: el.tagName,
            type: (el as HTMLInputElement).type || '',
            name: (el as HTMLInputElement).name || '',
            id: el.id || '',
            placeholder: (el as HTMLInputElement).placeholder || '',
            value: (el as HTMLInputElement).value || '',
            visible: !!(el as HTMLElement).offsetParent,
          }));
        const buttons = Array.from(document.querySelectorAll('button,[role="button"]'))
          .map(el => ({
            text: (el.textContent || '').trim().slice(0, 60),
            className: el.className?.toString().slice(0, 80) || '',
            visible: !!(el as HTMLElement).offsetParent,
          }));
        const headings = Array.from(document.querySelectorAll('h1,h2,h3,[class*="Title"],[class*="Header" i]'))
          .map(el => (el.textContent || '').trim().slice(0, 80))
          .filter(t => t.length > 0);
        const main = document.querySelector('main,[class*="Page" i],[class*="Content" i]');
        return {
          title: document.title,
          h1: document.querySelector('h1')?.textContent?.trim() || '',
          headings: headings.slice(0, 30),
          inputs: allInputs.filter(i => i.visible),
          buttons: buttons.filter(b => b.visible).slice(0, 40),
          url: location.href,
          mainTextLength: main?.textContent?.length || 0,
        };
      });

      out.sections[sec.name] = data;
      console.log(`  title: ${data.title}`);
      console.log(`  h1: ${data.h1}`);
      console.log(`  visible inputs: ${data.inputs.length}, buttons: ${data.buttons.length}`);

      // Section-specific drills
      if (sec.name === 'reviews') {
        // Look for ReviewItem selectors, rating widgets, reply buttons
        const reviewData = await page.evaluate(() => {
          const reviewItems = Array.from(document.querySelectorAll('[class*="Review" i],[data-testid*="review" i]'));
          return {
            reviewItemCount: reviewItems.length,
            reviewItemClasses: reviewItems.slice(0, 3).map(el => el.className?.toString().slice(0, 100) || ''),
            ratingElements: document.querySelectorAll('[class*="Rating" i]').length,
            textareaCount: document.querySelectorAll('textarea').length,
            // Find any element mentioning Ответить
            replyButtons: Array.from(document.querySelectorAll('button,[role="button"]'))
              .filter(el => /ответ/i.test(el.textContent || ''))
              .map(el => ({
                text: (el.textContent || '').trim().slice(0, 40),
                className: el.className?.toString().slice(0, 80) || '',
              })),
          };
        });
        out.sections[sec.name].reviewData = reviewData;
        console.log(`  ★ reviews:`, JSON.stringify(reviewData, null, 2).split('\n').slice(0, 20).join('\n  '));
      }

      if (sec.name === 'photos') {
        const photoData = await page.evaluate(() => {
          const items = Array.from(document.querySelectorAll('[class*="Photo" i],[class*="Gallery" i]'));
          return {
            photoItemCount: items.length,
            photoItemClasses: items.slice(0, 3).map(el => el.className?.toString().slice(0, 100) || ''),
            uploadButtons: Array.from(document.querySelectorAll('button,[role="button"]'))
              .filter(el => /загруз|добав|upload|add/i.test(el.textContent || ''))
              .map(el => (el.textContent || '').trim().slice(0, 40)),
          };
        });
        out.sections[sec.name].photoData = photoData;
        console.log(`  ★ photos:`, JSON.stringify(photoData));
      }

      // Save HTML for offline analysis (truncate to 500kb)
      const html = await page.content();
      const htmlPath = path.resolve(process.cwd(), `data/_scan_deep2_${sec.name}.html`);
      fs.writeFileSync(htmlPath, html.slice(0, 500000));

    } catch (e: any) {
      out.sections[sec.name] = { error: e.message };
      console.log(`  ❌ ${e.message}`);
    } finally {
      await page.close();
    }
  }

  // Save full report
  const reportPath = path.resolve(process.cwd(), 'data/cabinet_deep2_report.json');
  fs.writeFileSync(reportPath, JSON.stringify(out, null, 2));
  console.log(`\n📄 Report saved to ${reportPath}`);

  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

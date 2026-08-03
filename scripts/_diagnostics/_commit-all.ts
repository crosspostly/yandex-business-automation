import * as dotenv from 'dotenv';
import { YandexBusinessClient } from '../src/YandexBusinessClient.js';

dotenv.config();

async function main() {
  const orgId = process.env.YANDEX_ORG_ID!;
  const client = new YandexBusinessClient(orgId, false);
  const c = client as any;

  try {
    let iteration = 0;
    let categorized = 0;

    while (iteration < 10) {
      iteration++;
      const page = await c.getPage();
      try {
        await c.safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/photos`);
        await c.dismissPopups(page);
        await page.waitForTimeout(6000);

        const stats = await page.evaluate(() => {
          const rows = document.querySelectorAll('[class*="PhotosPage-Row"]');
          const out: any[] = [];
          rows.forEach(r => {
            const t = r.querySelector('[class*="Title"]')?.textContent?.trim();
            const c = r.querySelector('[class*="Count"]')?.textContent?.trim();
            if (t && t.includes('без категории')) out.push({ title: t, count: c });
          });
          return out;
        });

        const unsortedMatch = stats[0]?.title?.match(/(\d+)$/);
        const unsorted = unsortedMatch ? parseInt(unsortedMatch[1]) : 0;

        if (unsorted === 0) {
          console.log(`✅ All photos categorized (iteration ${iteration})`);
          break;
        }

        console.log(`\n[Iter ${iteration}] Unsorted: ${unsorted}, Categorized so far: ${categorized}`);

        // Click first MediaTile
        await page.locator('.MediaTile').first().click({ force: true });
        await page.waitForTimeout(3000);

        // Choose "Экстерьер" — distribute roughly evenly for now
        const target = categorized % 2 === 0 ? 'Экстерьер' : 'Интерьер';
        const tgt = page.locator(`.PhotoModalTag-Modal :text("${target}")`).first();
        const visible = await tgt.isVisible().catch(() => false);
        if (!visible) {
          console.log(`  ⚠ Option "${target}" not visible, trying Escape`);
          await page.keyboard.press('Escape');
          await page.waitForTimeout(2000);
          continue;
        }
        await tgt.click({ force: true });
        await page.waitForTimeout(4000);
        categorized++;

        // Check for any popup and dismiss
        const ok = page.locator('button:has-text("Сохранить"), button:has-text("Готово"), button:has-text("OK")').first();
        if (await ok.isVisible({ timeout: 1500 }).catch(() => false)) {
          await ok.click();
          await page.waitForTimeout(2000);
        }
      } finally { await page.close(); }
    }

    // Final stats
    const page = await c.getPage();
    try {
      await c.safeGoto(page, `https://yandex.ru/sprav/${orgId}/p/edit/photos`);
      await c.dismissPopups(page);
      await page.waitForTimeout(5000);
      const finalStats = await page.evaluate(() => {
        const rows = document.querySelectorAll('[class*="PhotosPage-Row"]');
        const out: any[] = [];
        rows.forEach(r => {
          const t = r.querySelector('[class*="Title"]')?.textContent?.trim();
          const c = r.querySelector('[class*="Count"]')?.textContent?.trim();
          if (t && c) out.push({ title: t, count: c });
          else if (t) out.push({ title: t });
        });
        return out;
      });
      console.log('\n📊 FINAL Photo section stats:');
      console.log(JSON.stringify(finalStats, null, 2));
      await page.screenshot({ path: 'data/_diag_final.png', fullPage: true });
    } finally { await page.close(); }
  } finally { await client.close(); }
}

main().catch(e => { console.error('❌', e); process.exit(1); });

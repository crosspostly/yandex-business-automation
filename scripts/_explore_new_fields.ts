/**
 * _explore_new_fields.ts
 *
 * Просканировать DOM-структуру для полей, которые покроют P1 методы:
 * - Доступность (7 radio с ID)
 * - Названия на 7 языках (button + input pattern)
 * - Короткое название
 * - Валюта (radio "Российский рубль")
 * - Промо (textarea с iframe)
 * - Карта на сайт (iframe src)
 */
import { chromium } from 'playwright-extra';
import stealth from 'puppeteer-extra-plugin-stealth';
import * as fs from 'fs';
import * as dotenv from 'dotenv';

dotenv.config();
chromium.use(stealth());

async function main() {
  const orgId = process.env.YANDEX_ORG_ID!;
  const storagePath = 'cookies/yandex.json';

  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-http2'] });
  const context = await browser.newContext({
    storageState: storagePath,
    viewport: { width: 1440, height: 900 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);

  const result: any = {};

  // =================== Данные ===================
  console.log('\n=== /edit/ (Данные) ===');
  await page.goto(`https://yandex.ru/sprav/${orgId}/p/edit/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);

  // 1. Accessibility radios
  console.log('\n--- Доступность (radio) ---');
  result.accessibility = await page.evaluate(() => {
    const out: any = {};
    // Find section heading
    const accessibilityHeaders = Array.from(document.querySelectorAll('h3'))
      .filter(h => h.textContent?.match(/парковка для людей с инвалидностью|доступность входа|туалет для людей|кнопка вызова персонала|лифт|пандус|доступность помещения/));
    for (const h of accessibilityHeaders) {
      const label = h.textContent?.trim() || '';
      // Walk up to find the containing row/section
      let row: Element | null = h as Element;
      for (let i = 0; i < 5 && row; i++) {
        const radios = row.querySelectorAll('input[type="radio"]');
        if (radios.length > 0) {
          out[label] = Array.from(radios).map(r => ({
            id: (r as HTMLInputElement).id,
            value: (r as HTMLInputElement).value,
            checked: (r as HTMLInputElement).checked,
            // find sibling label text
            labelText: r.parentElement?.textContent?.trim().substring(0, 80) || '',
          }));
          break;
        }
        row = row.parentElement;
      }
    }
    return out;
  });
  console.log(JSON.stringify(result.accessibility, null, 2));

  // 2. Currency
  console.log('\n--- Валюта ---');
  result.currency = await page.evaluate(() => {
    const out: any[] = [];
    const currencyHeaders = Array.from(document.querySelectorAll('h3'))
      .filter(h => h.textContent?.trim() === 'Валюта');
    for (const h of currencyHeaders) {
      let row: Element | null = h as Element;
      for (let i = 0; i < 5 && row; i++) {
        const buttons = row.querySelectorAll('button, [role="radio"], [class*="radio"], [class*="Radio"], [class*="Button"]');
        if (buttons.length > 0) {
          for (const b of Array.from(buttons)) {
            const txt = (b as HTMLElement).textContent?.trim();
            if (txt && txt.length < 50) {
              out.push({
                tag: b.tagName,
                text: txt,
                className: (b as HTMLElement).className?.substring(0, 80),
                type: (b as HTMLInputElement).type || '',
              });
            }
          }
          break;
        }
        row = row.parentElement;
      }
    }
    return out;
  });
  console.log(JSON.stringify(result.currency, null, 2));

  // 3. i18n name buttons
  console.log('\n--- Названия на разных языках ---');
  result.i18nButtons = await page.evaluate(() => {
    const out: any[] = [];
    const i18nHeader = Array.from(document.querySelectorAll('h2'))
      .find(h => h.textContent?.includes('Название на разных языках'));
    if (!i18nHeader) return out;
    let row: Element | null = i18nHeader as Element;
    for (let i = 0; i < 5 && row; i++) {
      const buttons = row.querySelectorAll('button');
      if (buttons.length >= 5) {
        for (const b of Array.from(buttons)) {
          const txt = (b as HTMLElement).textContent?.trim();
          if (txt && txt.length < 50 && txt.startsWith('На ')) {
            out.push({
              text: txt,
              className: (b as HTMLElement).className?.substring(0, 80),
            });
          }
        }
        break;
      }
      row = row.parentElement;
    }
    return out;
  });
  console.log(JSON.stringify(result.i18nButtons, null, 2));

  // 4. Short name field
  console.log('\n--- Короткое название ---');
  result.shortName = await page.evaluate(() => {
    const out: any[] = [];
    // Search for input with label containing "0/25" or "Короткое название"
    const inputs = document.querySelectorAll('input[type="text"]');
    for (const inp of Array.from(inputs)) {
      const i = inp as HTMLInputElement;
      const placeholder = i.placeholder;
      const value = i.value;
      const parent = i.closest('.ya-business-input, [class*="Input"], [class*="Form-Item"]');
      const parentText = parent?.textContent?.substring(0, 100) || '';
      if (parentText.includes('Короткое название') || parentText.includes('0/25')) {
        out.push({
          placeholder,
          value,
          parentText: parentText.trim(),
          name: i.name,
        });
      }
    }
    return out;
  });
  console.log(JSON.stringify(result.shortName, null, 2));

  // 5. Promo widgets
  console.log('\n=== /edit/promo/ ===');
  await page.goto(`https://yandex.ru/sprav/${orgId}/p/edit/promo/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  result.promo = await page.evaluate(() => {
    const textareas = Array.from(document.querySelectorAll('textarea'));
    return textareas.map(t => ({
      value: t.value.substring(0, 200),
      parentText: t.closest('.ya-business-textarea, [class*="Textarea"], [class*="Form-Item"]')?.textContent?.substring(0, 100)?.trim() || '',
    }));
  });
  console.log(JSON.stringify(result.promo, null, 2));

  // 6. Map widget
  console.log('\n=== /edit/tools/ ===');
  await page.goto(`https://yandex.ru/sprav/${orgId}/p/edit/tools/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  result.tools = await page.evaluate(() => {
    const out: any = { textareas: [], iframes: [] };
    out.textareas = Array.from(document.querySelectorAll('textarea')).map(t => ({
      value: t.value.substring(0, 300),
    }));
    out.iframes = Array.from(document.querySelectorAll('iframe')).map(f => ({
      src: (f as HTMLIFrameElement).src,
    }));
    out.buttons = Array.from(document.querySelectorAll('button')).map(b => b.textContent?.trim()).filter(t => t && t.length < 50);
    return out;
  });
  console.log(JSON.stringify(result.tools, null, 2));

  fs.writeFileSync('data/_explore_new_fields.json', JSON.stringify(result, null, 2));
  console.log('\n✅ Saved to data/_explore_new_fields.json');

  await browser.close();
}

main().catch(e => { console.error(e); process.exit(1); });
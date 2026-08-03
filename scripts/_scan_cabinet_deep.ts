/**
 * _scan_cabinet_deep.ts
 *
 * Полный drill-down по личному кабинету Yandex Business.
 * Для каждой секции:
 *  - скан топ-уровня (URL, заголовки, поля, кнопки)
 *  - клик в каждое ключевое действие (Создать/Добавить)
 *  - скан открывшейся модалки/формы (поля, кнопки, селекторы)
 *  - возврат назад
 *  - для списков — открыть первый существующий элемент
 *
 * Выводит: data/cabinet_deep_report.json
 */
import { chromium } from 'playwright-extra';
import type { Page, BrowserContext } from 'playwright';
import stealth from 'puppeteer-extra-plugin-stealth';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import * as dotenv from 'dotenv';

dotenv.config();
chromium.use(stealth());

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface ModalReport {
  openedFrom: string;
  trigger: string;
  modalSelector: string;
  fields: any[];
  buttons: string[];
  headings: string[];
}

interface SectionReport {
  name: string;
  url: string;
  fields: any[];
  buttons: string[];
  headings: string[];
  modals: ModalReport[];
}

async function dismissAll(page: Page) {
  await page.evaluate(() => {
    const sels = [
      '.ya-business-ui-popup__screen-overlay',
      '[data-state="popup-visible"]',
      '.Paranja',
      '.InfoModal',
      '.InfoModal-Overlay',
      '.InfoModal-Content',
    ];
    for (const sel of sels) {
      document.querySelectorAll(sel).forEach(el => (el as HTMLElement).style.display = 'none');
    }
    document.body.style.overflow = 'auto';
  });
}

async function scanInteractive(page: Page) {
  return page.evaluate(() => {
    const fields: any[] = [];
    document.querySelectorAll('input:not([type=hidden]), textarea, [contenteditable="true"]').forEach(el => {
      const inp = el as HTMLInputElement;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return;
      let label = '';
      const parent = el.closest('.ya-business-input, .ya-business-textarea, [class*="Control"], [class*="Field"], [class*="Input"], [class*="Form-Item"]');
      if (parent) {
        const labelEl = parent.querySelector('label, [class*="label"], [class*="Label"]');
        if (labelEl) label = labelEl.textContent?.trim() || '';
      }
      if (!label) {
        const prevLabel = el.closest('label');
        if (prevLabel) label = prevLabel.textContent?.trim().substring(0, 60) || '';
      }
      if (!label) {
        const sib = el.previousElementSibling;
        if (sib && sib.textContent && sib.textContent.length < 60) label = sib.textContent.trim();
      }
      fields.push({
        label: label || '???',
        tag: el.tagName,
        type: inp.type || (inp.tagName === 'TEXTAREA' ? 'textarea' : ''),
        name: (el as any).name || '',
        id: el.id || '',
        placeholder: inp.placeholder || '',
        value: (inp.value || '').substring(0, 80),
        className: el.className?.toString().substring(0, 80) || '',
      });
    });

    const buttons: string[] = [];
    document.querySelectorAll('button, [role="button"], [class*="Button"], [class*="button"]').forEach(b => {
      const text = (b as HTMLElement).textContent?.trim();
      if (text && text.length > 0 && text.length < 50 && !buttons.includes(text)) buttons.push(text);
    });

    const headings: string[] = [];
    document.querySelectorAll('h1, h2, h3, h4').forEach(h => {
      const text = h.textContent?.trim();
      if (text && text.length > 0 && text.length < 100) headings.push(`<${h.tagName}> ${text}`);
    });

    // Dropdowns/selects
    const selects: any[] = [];
    document.querySelectorAll('select, [role="listbox"], [class*="Select"], [class*="Dropdown"], [class*="ComboBox"]').forEach(s => {
      const style = window.getComputedStyle(s);
      if (style.display === 'none' || style.visibility === 'hidden') return;
      let label = '';
      const parent = s.closest('[class*="Form-Item"], [class*="Field"], [class*="Control"]');
      if (parent) {
        const lbl = parent.querySelector('[class*="label"], label');
        if (lbl) label = lbl.textContent?.trim() || '';
      }
      const opts = s.tagName === 'SELECT'
        ? Array.from((s as HTMLSelectElement).options).slice(0, 10).map(o => o.text.trim())
        : [];
      selects.push({
        label: label || '???',
        tag: s.tagName,
        className: s.className?.toString().substring(0, 60) || '',
        options: opts,
      });
    });

    // Modals currently open
    const modals: any[] = [];
    document.querySelectorAll('[class*="Modal"], [class*="modal"], [class*="Popup"], [class*="popup"], [class*="Dialog"]').forEach(m => {
      const style = window.getComputedStyle(m);
      if (style.display === 'none' || style.visibility === 'hidden') return;
      modals.push({
        className: m.className?.toString().substring(0, 80) || '',
        tag: m.tagName,
        role: m.getAttribute('role') || '',
      });
    });

    return { fields, buttons: [...new Set(buttons)], headings, selects, modals };
  });
}

async function tryClickAndScan(page: Page, buttonTexts: string[]): Promise<ModalReport | null> {
  for (const text of buttonTexts) {
    try {
      const handle = await page.evaluateHandle((t: string) => {
        const candidates = Array.from(document.querySelectorAll('button, [role="button"], [class*="Button"]'));
        return candidates.find((c: any) => c.textContent?.trim().includes(t) && window.getComputedStyle(c).display !== 'none');
      }, text);
      const elem = handle.asElement();
      if (elem) {
        await elem.click();
        await page.waitForTimeout(2500);
        const opened = await scanInteractive(page);
        if (opened.modals.length > 0 || opened.fields.length > 5) {
          return {
            openedFrom: page.url(),
            trigger: text,
            modalSelector: opened.modals[0]?.className || '(inline form)',
            fields: opened.fields,
            buttons: opened.buttons,
            headings: opened.headings,
          };
        } else {
          // Maybe navigated away or it closed
          await page.goBack({ waitUntil: 'domcontentloaded', timeout: 10000 }).catch(() => {});
          await page.waitForTimeout(1500);
        }
      }
    } catch (e: any) {
      // ignore
    }
  }
  return null;
}

async function main() {
  const orgId = process.env.YANDEX_ORG_ID!;
  const storagePath = path.resolve(process.cwd(), 'cookies/yandex.json');

  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-http2'],
  });

  const context = await browser.newContext({
    storageState: storagePath,
    viewport: { width: 1440, height: 900 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
  });

  const page = await context.newPage();
  page.setDefaultTimeout(30000);

  const sections = [
    {
      name: 'Данные',
      path: '',
      clickTriggers: [], // top-level only, too many subsections
    },
    {
      name: 'Фото и видео',
      path: 'photos/',
      clickTriggers: ['Загрузить фото', 'Загрузить видео'],
    },
    {
      name: 'Товары и услуги',
      path: 'price-lists/',
      clickTriggers: ['Добавить товары и услуги', 'Загрузить XLS/YML'],
    },
    {
      name: 'Публикации',
      path: 'posts/',
      clickTriggers: ['Создать событие', 'Создать историю', 'Создать'],
    },
    {
      name: 'Истории',
      path: 'stories/',
      clickTriggers: ['Изменить порядок'],
    },
    {
      name: 'События',
      path: 'events/',
      clickTriggers: ['Создать событие'],
    },
    {
      name: 'Акции',
      path: 'promotions/',
      clickTriggers: ['Добавить акцию'],
    },
    {
      name: 'Доставка',
      path: 'delivery/',
      clickTriggers: ['Перейти на страницу организаций'],
    },
    {
      name: 'Отзывы',
      path: 'reviews/',
      clickTriggers: ['Подключить'],
    },
    {
      name: 'Рейтинг компании',
      path: 'rating/',
      clickTriggers: [],
    },
    {
      name: 'Промоматериалы',
      path: 'promo/',
      clickTriggers: ['Скопировать код', 'Скачать'],
    },
    {
      name: 'Карта на сайт',
      path: 'tools/',
      clickTriggers: ['Скопировать', 'Перейти в Конструктор карт'],
    },
  ];

  const report: SectionReport[] = [];

  try {
    for (const section of sections) {
      const url = `https://yandex.ru/sprav/${orgId}/p/edit/${section.path}`;
      console.log(`\n════ ${section.name} ════`);
      console.log(`  URL: ${url}`);

      let top: Awaited<ReturnType<typeof scanInteractive>> | null = null;
      const modals: ModalReport[] = [];
      try {
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      } catch (e: any) {
        console.log(`  ❌ goto failed: ${e.message}`);
        report.push({ name: section.name, url, fields: [], buttons: [], headings: [`[goto failed: ${e.message}]`], modals: [] });
        continue;
      }
      await page.waitForTimeout(3000);
      await dismissAll(page);

      // scroll
      for (let y = 0; y <= 2500; y += 500) {
        await page.evaluate(pos => window.scrollTo(0, pos), y);
        await page.waitForTimeout(250);
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(400);

      const scanResult = await scanInteractive(page);
      console.log(`  Top: ${scanResult.fields.length} fields, ${scanResult.buttons.length} buttons, ${scanResult.modals.length} modals`);
      console.log(`  Headings (${scanResult.headings.length}): ${scanResult.headings.slice(0, 8).join(', ')}${scanResult.headings.length > 8 ? '...' : ''}`);
      top = scanResult;

      // Click triggers
      for (const trigger of section.clickTriggers) {
        console.log(`  → click "${trigger}"`);
        const modal = await tryClickAndScan(page, [trigger]);
        if (modal) {
          console.log(`    ✓ opened (${modal.fields.length} fields, ${modal.buttons.length} buttons)`);
          modals.push(modal);
          // close it
          await page.keyboard.press('Escape').catch(() => {});
          await page.waitForTimeout(800);
          await page.evaluate(() => {
            document.querySelectorAll('[class*="Modal"], [class*="modal"]').forEach(m => {
              const closeBtn = m.querySelector('[class*="close"], [class*="Close"], [aria-label*="Закрыть"]');
              if (closeBtn) (closeBtn as HTMLElement).click();
            });
          });
          await page.waitForTimeout(800);
          await dismissAll(page);
        } else {
          console.log(`    (no modal opened or already on next page)`);
          // Make sure we're back on the section page
          await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
          await page.waitForTimeout(1500);
          await dismissAll(page);
        }
      }

      // Visit first existing item (story/post/event/promotion)
      if (['Истории', 'События', 'Акции', 'Публикации', 'Товары и услуги'].includes(section.name)) {
        console.log(`  → click first existing item`);
        const item = await tryClickAndScan(page, []);
        // Use a generic "first card" click
        try {
          const clicked = await page.evaluate(() => {
            const cards = document.querySelectorAll('[class*="Card"], [class*="card"], [class*="Item-"], [class*="List-Item"], [class*="Item_"], [class*="Story"], article, li[class*="item"]');
            for (const c of Array.from(cards).slice(0, 5)) {
              const style = window.getComputedStyle(c);
              if (style.display !== 'none' && (c as HTMLElement).offsetWidth > 100) {
                const link = (c as HTMLElement).querySelector('a, button') || (c as HTMLElement);
                link.click();
                return (c as HTMLElement).className?.substring(0, 80) || c.tagName;
              }
            }
            return null;
          });
          if (clicked) {
            await page.waitForTimeout(2500);
            await dismissAll(page);
            const inner = await scanInteractive(page);
            console.log(`    ✓ item opened (${inner.fields.length} fields, ${inner.buttons.length} buttons)`);
            modals.push({
              openedFrom: section.path,
              trigger: `first existing item (${clicked})`,
              modalSelector: '(item detail)',
              fields: inner.fields,
              buttons: inner.buttons,
              headings: inner.headings,
            });
            // back
            await page.goBack({ waitUntil: 'domcontentloaded', timeout: 10000 }).catch(() => {});
            await page.waitForTimeout(1500);
          }
        } catch (e) {}
      }

      report.push({
        name: section.name,
        url,
        fields: top ? top.fields : [],
        buttons: top ? top.buttons : [],
        headings: top ? top.headings : [],
        modals,
      });
      } catch (e: any) {
        console.log(`  ❌ section failed: ${e.message}`);
        report.push({ name: section.name, url, fields: [], buttons: [], headings: [`[section failed: ${e.message}]`], modals: modals });
      }
    }

    fs.writeFileSync('data/cabinet_deep_report.json', JSON.stringify(report, null, 2));
    console.log('\n✅ Deep report saved: data/cabinet_deep_report.json');

    // Also write a compact markdown summary
    const md: string[] = [];
    md.push('# Cabinet Deep Scan — Drill-Down Report');
    md.push('');
    md.push(`Generated: ${new Date().toISOString()}`);
    md.push('');
    for (const r of report) {
      md.push(`## ${r.name}`);
      md.push(`URL: ${r.url}`);
      md.push(`Top-level: **${r.fields.length} fields**, **${r.buttons.length} buttons**, **${r.modals.length} modals opened**`);
      md.push('');
      md.push(`### Headings (${r.headings.length})`);
      r.headings.forEach(h => md.push(`- ${h}`));
      md.push('');
      md.push(`### Fields (${r.fields.length})`);
      r.fields.forEach((f: any) => {
        md.push(`- \`${f.label}\` <${f.tag} type="${f.type}" name="${f.name}" id="${f.id}" placeholder="${f.placeholder}"> value="${f.value}"`);
      });
      md.push('');
      md.push(`### Buttons (${r.buttons.length})`);
      md.push(r.buttons.map((b: string) => `\`${b}\``).join(', '));
      md.push('');
      if (r.modals.length > 0) {
        md.push(`### Modal/Inner scans (${r.modals.length})`);
        r.modals.forEach((m, i) => {
          md.push(`#### Modal ${i + 1}: triggered by "${m.trigger}"`);
          md.push(`- modal selector: \`${m.modalSelector}\``);
          md.push(`- ${m.fields.length} fields, ${m.buttons.length} buttons`);
          md.push(`- headings: ${m.headings.slice(0, 5).join(', ')}`);
          m.fields.forEach((f: any) => {
            md.push(`  - \`${f.label}\` <${f.tag} type="${f.type}" placeholder="${f.placeholder}"> value="${f.value}"`);
          });
        });
        md.push('');
      }
    }
    fs.writeFileSync('data/cabinet_deep_report.md', md.join('\n'));
    console.log('✅ Markdown summary saved: data/cabinet_deep_report.md');

  } finally {
    await browser.close();
  }
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});
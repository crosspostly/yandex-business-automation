/**
 * _scan_basicedit.ts — dump all visible section headers + accordion triggers
 */
import { chromium } from 'playwright';
import fs from 'node:fs';

(async () => {
  const orgId = '139964443366';
  const storageStatePath = 'cookies/yandex.json';
  if (!fs.existsSync(storageStatePath)) throw new Error('cookies missing');

  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const ctx = await browser.newContext({ storageState: storageStatePath, viewport: { width: 1920, height: 1080 } });
  const page = await ctx.newPage();

  await page.goto(`https://yandex.ru/sprav/${orgId}/p/edit/`);
  await page.waitForTimeout(6000);

  // Scroll the full page to lazy-load all accordions
  await page.evaluate(async () => {
    await new Promise<void>((resolve) => {
      let total = 0;
      const dist = 200;
      const t = setInterval(() => {
        window.scrollBy(0, dist);
        total += dist;
        if (total >= document.body.scrollHeight) { clearInterval(t); resolve(); }
      }, 200);
    });
  });
  await page.waitForTimeout(2000);

  // Save full HTML for inspection
  const html = await page.content();
  fs.writeFileSync('data/_scan_basicedit.html', html);

  // Extract unique section names from common Yandex BEM classes
  const sections = await page.evaluate(() => {
    const text = document.body.innerText;
    // Look for typical headers (Название, Адрес, Время работы, Описание, Ссылки, Контакты, Особенности, Товары, Прайс, ...)
    const keywords = [
      'Название', 'Коротко', 'Адрес', 'Время работы', 'Перерыв', 'Выходные', 'Праздники', 'Описание',
      'Ссылки', 'Соцсети', 'Контакты', 'Телефон', 'Email', 'Сайт', 'Часы работы', 'Дополнительно',
      'Особенности', 'Маркетинговые', 'Способы оплаты', 'Парковка', 'Wi-Fi', 'Доставка', 'Самовывоз',
      'Товары', 'Услуги', 'Прайс', 'Цены', 'Фото', 'Публикации', 'Акции', 'События', 'Акция', 'Событие',
      'Подсказки', 'Отзывы', 'Вакансии', 'Карта', 'Виджет', 'Метрика', 'Сертификаты', 'Достижения',
      'Юридическая информация', 'Реквизиты', 'ИНН', 'ОГРН', 'КПП', 'Точка на карте', 'Подъезд', 'Вход'
    ];
    const found: { kw: string; present: boolean }[] = keywords.map(kw => ({
      kw, present: text.includes(kw),
    }));
    // Also extract all buttons and section toggles
    const toggleButtons = Array.from(document.querySelectorAll('button, [role="button"]'))
      .map((b: any) => (b.textContent || '').trim())
      .filter(t => t.length > 0 && t.length < 60);
    return { found, sample_buttons: toggleButtons.slice(0, 50) };
  });

  fs.writeFileSync('data/_scan_basicedit_sections.json', JSON.stringify(sections, null, 2));
  console.log(`Sections detected:`);
  for (const s of sections.found) {
    console.log(`  ${s.present ? '✅' : '❌'} ${s.kw}`);
  }
  console.log(`\nSample buttons (${sections.sample_buttons.length}):`);
  sections.sample_buttons.slice(0, 30).forEach((b: string) => console.log(`  • "${b}"`));

  await browser.close();
})();
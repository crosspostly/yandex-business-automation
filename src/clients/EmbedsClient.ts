/**
 * EmbedsClient.ts — read-only extractors for promo + tools sections.
 *
 * Section URLs:
 *   - Promo widgets: /edit/promo/  (badge/button iframes for org site)
 *   - Map embed:     /edit/tools/  (Yandex Map constructor iframe src)
 *
 * Both are read-only — no setter methods.
 *
 * Selectors verified by cabinet scan 2026-08-03/04:
 *   - Promo textarea:   `textarea` containing `<iframe` (1+ iframes)
 *   - Promo theme:      `input[type="radio"]:checked` → value="light"|"dark"
 *   - Map iframe:       `iframe[src*="map-widget"]`
 *   - Constructor link: button/a containing "Конструктор карт"
 */
import type { Session } from './Session.js';
import { HumanBehavior } from '../HumanBehavior.js';

export class EmbedsClient {
  constructor(private readonly session: Session) {}

  /**
   * Extract promo widgets (light/dark iframe codes) from /edit/promo/.
   * Returns null if no iframe embeds found on the page.
   */
  async extractPromoWidgets(): Promise<{ lightEmbed: string; darkEmbed: string; theme: string } | null> {
    console.log('  🎨 extractPromoWidgets');
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/promo/`);
      await this.session.handleAuthAndCaptcha(page);
      await HumanBehavior.sleep(2000, 3000);
      const data = await page.evaluate(() => {
        const textareas = Array.from(document.querySelectorAll('textarea'));
        const embeds = textareas.map((t) => t.value).filter((v) => v.includes('<iframe'));
        const radios = Array.from(document.querySelectorAll('input[type="radio"]'));
        const checked = radios.find((r) => (r as HTMLInputElement).checked);
        return {
          embeds,
          theme: checked?.getAttribute('value') || 'light',
        };
      });
      if (data.embeds.length >= 1) {
        const result = {
          lightEmbed: data.embeds[0],
          darkEmbed: data.embeds[1] || data.embeds[0],
          theme: data.theme,
        };
        console.log(`  ✅ theme=${result.theme}, lightEmbed length=${result.lightEmbed.length}`);
        return result;
      }
      console.log('  ❌ extractPromoWidgets: no iframe embeds found');
      return null;
    } finally {
      await page.close();
    }
  }

  /**
   * Extract map embed iframe src from /edit/tools/.
   * Returns the iframe src + a flag indicating whether the "Конструктор карт" link is present.
   */
  async extractMapEmbed(): Promise<{ embedSrc: string; hasConstructorLink: boolean } | null> {
    console.log('  🗺️ extractMapEmbed');
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/tools/`);
      await this.session.handleAuthAndCaptcha(page);
      await HumanBehavior.sleep(2000, 3000);
      const data = await page.evaluate(() => {
        const iframes = Array.from(document.querySelectorAll('iframe'));
        const mapIframe = iframes.find((f) => (f as HTMLIFrameElement).src.includes('map-widget'));
        const constructorBtn = Array.from(document.querySelectorAll('button, a')).find((b) =>
          b.textContent?.includes('Конструктор карт')
        );
        return {
          embedSrc: mapIframe ? (mapIframe as HTMLIFrameElement).src : '',
          hasConstructorLink: !!constructorBtn,
        };
      });
      if (data.embedSrc) {
        console.log(`  ✅ embedSrc length=${data.embedSrc.length}, hasConstructorLink=${data.hasConstructorLink}`);
        return data;
      }
      console.log('  ❌ extractMapEmbed: no map-widget iframe found');
      return null;
    } finally {
      await page.close();
    }
  }
}
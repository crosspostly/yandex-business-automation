/**
 * _scan-sidebar.ts — Dump every sidebar item for the current organization.
 *
 * Modern usage: uses navigateViaSidebar() so it works with any orgId —
 * the sidebar is read once, all sections are traversed via stable
 * `data-name` attributes (URL-agnostic).
 */
import * as dotenv from 'dotenv';
import { YandexBusinessClient } from '../../src/YandexBusinessClient';

dotenv.config();

const SECTIONS = ['info', 'photos', 'pricelist', 'posts', 'stories',
                  'events', 'promotions', 'reviews', 'rating',
                  'promo', 'tools', 'changes'] as const;

async function main() {
  const orgId = process.env.YANDEX_ORG_ID!;
  const client = new YandexBusinessClient(orgId, false);
  const c = client as any;
  try {
    const page = await c.getPage();
    try {
      // Land on info page first
      await c.navigateViaSidebar(page, 'info');
      await c.dismissPopups(page);
      await page.waitForTimeout(3000);

      // Dump the full sidebar structure (works for any orgId)
      const sections = await c.listSidebarSections(page);
      console.log(`\n📋 Sidebar items for orgId=${orgId}:`);
      console.log(`   Total: ${sections.length}\n`);
      for (const s of sections) {
        console.log(`   [${s.dataName.padEnd(28)}] "${s.section.padEnd(20)}" → ${s.href || '(pseudo, click to expand)'}`);
      }

      // Visit each sub-section and report the actual landed URL
      console.log(`\n🚶 Navigating through ${SECTIONS.length} sub-sections...\n`);
      for (const section of SECTIONS) {
        try {
          await c.navigateViaSidebar(page, section);
          console.log(`   ✅ ${section.padEnd(12)} → ${page.url().replace('https://yandex.ru/sprav/' + orgId, '')}`);
        } catch (e: any) {
          console.log(`   ❌ ${section.padEnd(12)} → ${e.message}`);
        }
      }
    } finally { await page.close(); }
  } finally { await client.close(); }
}

main().catch(e => { console.error(e); process.exit(1); });

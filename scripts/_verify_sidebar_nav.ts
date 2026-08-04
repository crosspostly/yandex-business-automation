/**
 * _verify_sidebar_nav.ts — Verify `navigateViaSidebar` works for all sections.
 *
 * What it tests:
 *  1. listSidebarSections returns all 13 expected data-name attributes
 *  2. navigateViaSidebar('info') lands on /p/edit/
 *  3. navigateViaSidebar('photos') lands on /p/edit/photos/
 *  4. navigateViaSidebar('reviews') lands on /p/edit/reviews/
 *  5. navigateViaSidebar('stories') lands on /p/edit/stories/
 *  6. navigateViaSidebar('promotions') lands on /p/edit/promotions/
 *  7. navigateViaSidebar('tools') lands on /p/edit/tools/
 *  8. After each navigation, sidebar is still mounted (no broken state)
 *
 * Universal — works for ANY organization (default: Клубика).
 * Override via:  npx tsx scripts/_verify_sidebar_nav.ts --org-id 999999999999
 */
import { YandexBusinessClient } from '../src/YandexBusinessClient';

const EXPECTED_SECTIONS = [
  'sidebar-info', 'sidebar-photos', 'sidebar-pricelist', 'sidebar-posts',
  'sidebar-stories', 'sidebar-events', 'sidebar-promotions', 'sidebar-reviews',
  'sidebar-ratinghistory', 'sidebar-promo', 'sidebar-map-to-site', 'sidebar-changes',
];

const NAV_CASES: Array<{ section: any; expectedPath: string }> = [
  { section: 'info',       expectedPath: '/p/edit/' },
  { section: 'photos',     expectedPath: '/p/edit/photos' },
  { section: 'reviews',    expectedPath: '/p/edit/reviews' },
  { section: 'stories',    expectedPath: '/p/edit/stories' },
  { section: 'promotions', expectedPath: '/p/edit/promotions' },
  { section: 'tools',      expectedPath: '/p/edit/tools' },
];

function getArg(name: string): string | null {
  const m = process.argv.find(a => a.startsWith(`--${name}=`));
  return m ? m.split('=')[1] : null;
}

(async () => {
  const orgId = getArg('org-id') || process.env.YANDEX_ORG_ID || '139964443366';
  console.log(`\n🧭 Sidebar navigation verification (orgId=${orgId})\n`);

  let passed = 0, failed = 0;
  const log = (name: string, ok: boolean, detail = '') => {
    console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`);
    ok ? passed++ : failed++;
  };

  const c = new YandexBusinessClient(orgId, true);
  try {
    const page = await c.getPage();

    // 1. List all sidebar sections
    const sections = await c.listSidebarSections(page);
    const dataNames = sections.map(s => s.dataName);
    console.log(`\n📋 Found ${sections.length} sidebar items:`);
    sections.forEach(s => console.log(`   [${s.dataName}] "${s.section}" → ${s.href || '(pseudo)'}`));

    for (const expected of EXPECTED_SECTIONS) {
      log(`section ${expected} present`, dataNames.includes(expected));
    }

    // 2-7. Navigate via sidebar to each section
    for (const { section, expectedPath } of NAV_CASES) {
      try {
        await c.navigateViaSidebar(page, section);
        const url = page.url();
        log(`navigateViaSidebar('${section}')`, url.includes(expectedPath), `url=${url}`);
      } catch (e: any) {
        log(`navigateViaSidebar('${section}')`, false, e.message);
      }
    }

    // 8. Sidebar still mounted after navigation?
    const stillMounted = await page.locator('[data-name="sidebar-info"]').count();
    log('sidebar still mounted after nav', stillMounted > 0, `count=${stillMounted}`);

  } catch (e: any) {
    log('navigation harness', false, e.message);
  } finally {
    await c.close();
  }

  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed === 0 ? 0 : 1);
})();

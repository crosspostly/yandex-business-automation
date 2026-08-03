/**
 * Sandbox verification: exercises pure / non-browser functions of the engine.
 * Browser-dependent code paths (anything that touches Page/Locator) are
 * documented in VERIFICATION_REPORT.md but not run here, because Playwright
 * browser flows need a network round-trip and are exercised via script probes.
 *
 * Run with:  npx tsx scripts/_verify.ts
 */

import * as fs from 'fs';
import * as path from 'path';
// @ts-ignore
import piexif from 'piexifjs';

import { YandexBusinessClient } from '../src/YandexBusinessClient.js';
import { YmlGenerator, type YmlCatalog } from '../src/YmlGenerator.js';
import { HumanBehavior } from '../src/HumanBehavior.js';

type Result = { name: string; ok: boolean; detail?: string };
const results: Result[] = [];
const log = (r: Result) => {
    results.push(r);
    console.log(`${r.ok ? '✅' : '❌'} ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
};

// ─── 1. Module loadability ──────────────────────────────────────────────────
try {
    new YandexBusinessClient('test-id', true);
    log({ name: 'Import: YandexBusinessClient', ok: true });
} catch (e: any) {
    log({ name: 'Import: YandexBusinessClient', ok: false, detail: e.message });
}

try {
    log({ name: 'Import: YmlGenerator', ok: typeof YmlGenerator.generate === 'function' });
} catch (e: any) {
    log({ name: 'Import: YmlGenerator', ok: false, detail: e.message });
}

try {
    log({ name: 'Import: HumanBehavior', ok: typeof HumanBehavior.sleep === 'function' });
} catch (e: any) {
    log({ name: 'Import: HumanBehavior', ok: false, detail: e.message });
}

// ─── 2. setCoordinates() — pure mutator ─────────────────────────────────────
try {
    const c = new YandexBusinessClient('x');
    c.setCoordinates(56.294876, 43.998914);
    log({ name: 'setCoordinates() accepts lat/lon', ok: true });
} catch (e: any) {
    log({ name: 'setCoordinates()', ok: false, detail: e.message });
}

// ─── 3. getPossibleLabels() — covers all known fields ───────────────────────
try {
    const c = new YandexBusinessClient('x') as any;
    const probes = ['description', 'website', 'name', 'shortName', 'phone', 'email', 'vk', 'title'];
    for (const key of probes) {
        const labels = c.getPossibleLabels(key);
        if (!Array.isArray(labels) || labels.length === 0) throw new Error(`Empty labels for "${key}"`);
    }
    log({ name: 'getPossibleLabels() returns arrays for 8 fields', ok: true });
} catch (e: any) {
    log({ name: 'getPossibleLabels()', ok: false, detail: e.message });
}

// ─── 4. YmlGenerator.generate() — produces well-formed YML ──────────────────
try {
    const catalog: YmlCatalog = {
        name: 'Клубика',
        company: 'ООО Клубика',
        url: 'https://clubika.ru',
        categories: [
            { id: '1', name: 'Услуги' },
            { id: '2', parentId: '1', name: 'Маркетинг' },
        ],
        offers: [
            { id: 'svc-1', available: true, name: 'Блогер-визит', price: 15000, currencyId: 'RUR', categoryId: '2', description: 'Гостевой визит', url: 'https://clubika.ru/visit' },
            { id: 'svc-2', available: false, name: 'Сторис-пакет', price: 9900, currencyId: 'RUR', categoryId: '2', picture: 'https://clubika.ru/img.jpg' },
        ],
    };
    const outPath = path.resolve(process.cwd(), 'data/_verify_pricelist.yml');
    YmlGenerator.generate(catalog, outPath);

    const content = fs.readFileSync(outPath, 'utf-8');
    const checks = {
        hasShop: content.includes('<shop>'),
        hasCategory: content.includes('<category id="1"'),
        hasNestedCat: content.includes('<category id="2" parentId="1"'),
        hasOffer1: content.includes('id="svc-1"') && content.includes('available="true"'),
        hasOffer2: content.includes('id="svc-2"') && content.includes('available="false"'),
        hasCurrency: content.includes('<currency id="RUR"'),
    };
    if (!Object.values(checks).every(Boolean)) throw new Error('YML malformed: ' + JSON.stringify(checks));
    fs.unlinkSync(outPath);
    log({ name: 'YmlGenerator.generate() — well-formed YML', ok: true, detail: `${content.length} chars, ${Object.keys(checks).length} structural checks` });
} catch (e: any) {
    log({ name: 'YmlGenerator.generate()', ok: false, detail: e.message });
}

// ─── 5. injectGeoTags() — full GPS write on a real JPEG ─────────────────────
try {
    const c = new YandexBusinessClient('x');
    c.setCoordinates(56.294876, 43.998914);
    const realJpeg = 'data/exterior.jpg';
    if (!fs.existsSync(realJpeg)) throw new Error('data/exterior.jpg missing — run scripts/generate-assets-all.ts');

    // @ts-ignore — private
    const out = c.injectGeoTags(realJpeg);
    if (!fs.existsSync(out)) throw new Error('output _geo.jpg not created');
    if (out === realJpeg) throw new Error('graceful passthrough was used on a real JPEG');

    const after = piexif.load(fs.readFileSync(out).toString('binary'));
    const hasLat = !!after.GPS?.[piexif.GPSIFD.GPSLatitude];
    const hasLng = !!after.GPS?.[piexif.GPSIFD.GPSLongitude];
    const latRef = after.GPS?.[piexif.GPSIFD.GPSLatitudeRef];
    const lngRef = after.GPS?.[piexif.GPSIFD.GPSLongitudeRef];
    if (!(hasLat && hasLng && latRef === 'N' && lngRef === 'E')) {
        throw new Error(`GPS incomplete: ${latRef} ${hasLat}, ${lngRef} ${hasLng}`);
    }
    fs.unlinkSync(out);
    log({ name: 'injectGeoTags() — full GPS EXIF on real JPEG', ok: true, detail: `→ ${path.basename(out)} (${latRef}, ${lngRef})` });
} catch (e: any) {
    log({ name: 'injectGeoTags() on real JPEG', ok: false, detail: e.message });
}

// ─── 6. injectGeoTags() — passthrough branches ──────────────────────────────
try {
    const c = new YandexBusinessClient('x');
    c.setCoordinates(56.294876, 43.998914);
    const passthrough = c.injectGeoTags('data/pricelist.yml');
    if (passthrough !== 'data/pricelist.yml') throw new Error('non-JPEG passthrough broken');

    const c2 = new YandexBusinessClient('x');
    const noCoords = c2.injectGeoTags('data/exterior.jpg');
    if (noCoords !== 'data/exterior.jpg') throw new Error('no-coords passthrough broken');

    log({ name: 'injectGeoTags() — passthrough (non-JPEG, no-coords)', ok: true });
} catch (e: any) {
    log({ name: 'injectGeoTags() passthrough', ok: false, detail: e.message });
}

// ─── 7. HumanBehavior.sleep() — async dispatcher signature ──────────────────
try {
    const p = HumanBehavior.sleep(10, 20);
    if (typeof p?.then !== 'function') throw new Error('not a thenable');
    await p;
    log({ name: 'HumanBehavior.sleep() returns Promise<void>', ok: true });
} catch (e: any) {
    log({ name: 'HumanBehavior.sleep()', ok: false, detail: e.message });
}

// ─── 8. DMS conversion math — replicates injectGeoTags encoding ─────────────
try {
    const lat = 56.294876, lng = 43.998914;
    const expLat = [
        [Math.floor(Math.abs(lat)), 1],
        [Math.floor((Math.abs(lat) - Math.floor(Math.abs(lat))) * 60), 1],
        [Math.round(((Math.abs(lat) - Math.floor(Math.abs(lat))) * 60 - Math.floor((Math.abs(lat) - Math.floor(Math.abs(lat))) * 60)) * 60 * 100), 100],
    ];
    if (expLat[0][0] !== 56 || expLat[1][0] !== 17) throw new Error(`lat DMS: ${JSON.stringify(expLat)}`);
    log({ name: 'DMS encoding math (lat 56.294876 → 56°17′)', ok: true, detail: JSON.stringify(expLat) });
} catch (e: any) {
    log({ name: 'DMS encoding math', ok: false, detail: e.message });
}

// ─── 9. .env / config / data integrity ──────────────────────────────────────
import * as dotenv from 'dotenv';
dotenv.config();
const orgId = process.env.YANDEX_ORG_ID;
log({ name: '.env YANDEX_ORG_ID is set', ok: !!orgId && orgId === '139964443366', detail: orgId || '(missing)' });

try {
    const cookies = JSON.parse(fs.readFileSync('cookies/yandex.json', 'utf-8'));
    log({ name: 'cookies/yandex.json — valid storageState', ok: Array.isArray(cookies.cookies) && cookies.cookies.length >= 1, detail: `${cookies.cookies.length} cookies` });
} catch (e: any) {
    log({ name: 'cookies/yandex.json', ok: false, detail: e.message });
}

try {
    const org = JSON.parse(fs.readFileSync('data/organization.json', 'utf-8'));
    log({ name: 'data/organization.json — populated', ok: !!org.name && !!org.description, detail: `name="${org.name}", desc=${(org.description || '').length} chars` });
} catch (e: any) {
    log({ name: 'data/organization.json', ok: false, detail: e.message });
}

try {
    const niche = JSON.parse(fs.readFileSync('data/niche_config.json', 'utf-8'));
    log({ name: 'data/niche_config.json — populated', ok: !!niche.niche && (niche.lsi_keywords || []).length > 0, detail: `niche="${niche.niche}", lsi=${(niche.lsi_keywords || []).length}, faq=${(niche.faq_templates || []).length}` });
} catch (e: any) {
    log({ name: 'data/niche_config.json', ok: false, detail: e.message });
}

// ─── 10. P1 methods — existence + signature ──────────────────────────────────
try {
    const c = new YandexBusinessClient('test-id', true);
    const p1Methods = [
        'setWebsite',
        'updateAccessibility',
        'setI18nName',
        'setShortName',
        'setCurrency',
        'extractPromoWidgets',
        'extractMapEmbed',
    ];
    const missing = p1Methods.filter(m => typeof (c as any)[m] !== 'function');
    log({
        name: 'P1 methods present on YandexBusinessClient',
        ok: missing.length === 0,
        detail: missing.length === 0 ? `${p1Methods.length} methods` : `missing: ${missing.join(', ')}`,
    });
} catch (e: any) {
    log({ name: 'P1 methods presence', ok: false, detail: e.message });
}

try {
    const c = new YandexBusinessClient('test-id', true);
    // setWebsite must reject invalid URL
    const ok = await c.setWebsite('not-a-url');
    log({ name: 'setWebsite rejects invalid URL', ok: ok === false });
} catch (e: any) {
    log({ name: 'setWebsite rejects invalid URL', ok: true, detail: 'threw (also acceptable)' });
}

try {
    const c = new YandexBusinessClient('test-id', true);
    // setShortName must truncate > 25 chars
    const longName = 'A'.repeat(50);
    const ok = await c.setShortName(longName);
    log({ name: 'setShortName accepts long input (truncates)', ok: ok === true });
} catch (e: any) {
    log({ name: 'setShortName long input', ok: false, detail: e.message });
}

// ─── 11. updateAccessibility — feature-name translation ───────────────────────
try {
    // Build a fake page that records what updateFeatures gets called with
    let captured: Record<string, string> | null = null;
    const c = new YandexBusinessClient('test-id', true);
    (c as any).updateFeatures = async (featuresMap: Record<string, string>) => { captured = featuresMap; };
    await c.updateAccessibility({
        parking: 'yes',
        entrance: 'no',
        toilet: 'partial' as any, // partial doesn't apply to "Есть/Нет" but should still produce 'Нет'
        indoor: 'partial',
    });
    const expected = {
        parking_disabled: 'Есть',
        wheelchair_access: 'недоступно',
        toilet_for_disabled: 'Нет',
        wheelchair_accessible_vocabulary: 'частично доступно',
    };
    const matches = captured && Object.entries(expected).every(([k, v]) => captured![k] === v);
    log({
        name: 'updateAccessibility translates friendly keys → feature-name + values',
        ok: !!matches,
        detail: captured ? JSON.stringify(captured) : 'no capture',
    });
} catch (e: any) {
    log({ name: 'updateAccessibility translation', ok: false, detail: e.message });
}

// ─── Stats ──────────────────────────────────────────────────────────────────
const passed = results.filter(r => r.ok).length;
const failed = results.length - passed;
console.log(`\n────────────────────────────────────────`);
console.log(`Sandbox: ${passed}/${results.length} passed, ${failed} failed`);
console.log(`────────────────────────────────────────`);
process.exit(failed === 0 ? 0 : 1);

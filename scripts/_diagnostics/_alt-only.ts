import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import { YandexBusinessClient } from '../src/YandexBusinessClient.js';

dotenv.config();

async function main() {
  const orgId = process.env.YANDEX_ORG_ID!;
  const configPath = path.resolve(process.cwd(), 'data/niche_config.json');
  if (!fs.existsSync(configPath)) {
    console.error('niche_config.json missing — run niche-analyst first');
    process.exit(1);
  }
  const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  const keywords: string[] = config.lsi_keywords;

  const client = new YandexBusinessClient(orgId, false);
  try {
    console.log(`⏳ Waiting 90s for Yandex to index uploaded photos...`);
    await new Promise(r => setTimeout(r, 90000));

    const categories = ['interior', 'exterior', 'entrance'];
    for (const cat of categories) {
      const descriptions = keywords.map(kw =>
        `Наше маркетинговое агентство: ${kw}. Работаем в 2026 году в Нижнем Новгороде.`
      );
      const shuffled = descriptions.sort(() => Math.random() - 0.5);
      console.log(`\n📝 ALT-tag → ${cat} (${shuffled.length} variants)`);
      await client.setPhotoDescriptions(cat, shuffled);
    }
    console.log('\n✅ ALT-tags applied.');
  } finally {
    await client.close();
  }
}

main().catch(e => { console.error('❌', e); process.exit(1); });

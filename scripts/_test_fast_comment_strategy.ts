/**
 * _test_fast_comment_strategy.ts — Демо-тест стратегии выбора FastComment по индексу.
 * Извлекает реальные FastComments из кабинета Клубики, прогоняет через стратегию
 * выбора по heuristic sentiment, чтобы продемонстрировать работу.
 */
import { YandexBusinessClient } from '../src/YandexBusinessClient.js';
import { ReviewAnalyzer } from '../src/ReviewAnalyzer.js';

(async () => {
  const orgId = process.env.YANDEX_ORG_ID || '139964443366';
  const client = new YandexBusinessClient(orgId, true);

  // Mock reviews covering all sentiment types — for strategy demo
  const mockReviews = [
    { text: 'Ужасное обслуживание, ждали час', rating: 1 },
    { text: 'В целом нормально, но официант забыл заказ', rating: 3 },
    { text: 'Отлично! Придём ещё!', rating: 5 },
    { text: 'А есть детское меню?', rating: 4 },
    { text: 'Ничего особенного', rating: 3 },
  ];

  // Extract real FastComments from Клубика (review 0)
  console.log('📥 Извлекаю реальные FastComments из кабинета...\n');
  let realFastComments: string[] = [];
  try {
    const fc = await client.extractFastComments(0);
    realFastComments = fc.comments;
    console.log(`   Найдено FastComments: ${realFastComments.length}`);
    realFastComments.forEach((c, i) => console.log(`   [${i}] "${c}"`));
  } catch (e: any) {
    console.log(`   ⚠️  Не удалось извлечь (${e.message}), используем placeholder`);
    realFastComments = [
      'Благодарим за ваш отзыв',
      'Спасибо за приятный отзыв',
      'Спасибо за ваш отклик',
    ];
  }

  console.log('\n🧪 Стратегия выбора по heuristic sentiment:\n');

  // Apply strategy for each mock review
  for (const mr of mockReviews) {
    const analysis = ReviewAnalyzer.analyzeHeuristic({
      id: 'mock', text: mr.text, rating: mr.rating, has_existing_reply: false,
    });
    const count = realFastComments.length;
    let index: number;
    if (analysis.sentiment === 'negative' || analysis.type === 'constructive_criticism' || analysis.type === 'question') {
      index = 0;
    } else if (analysis.sentiment === 'positive' || analysis.type === 'praise') {
      index = count - 1;
    } else {
      index = Math.min(1, count - 1);
    }
    const chosen = realFastComments[index] || '(none)';
    console.log(`   Review: "${mr.text.slice(0, 50)}${mr.text.length > 50 ? '...' : ''}" (rating=${mr.rating})`);
    console.log(`     → sentiment=${analysis.sentiment}, type=${analysis.type}`);
    console.log(`     → index=${index}, picked: "${chosen}"\n`);
  }

  console.log('✨ Готово.\n');
  process.exit(0);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });

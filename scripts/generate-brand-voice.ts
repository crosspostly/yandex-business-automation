/**
 * generate-brand-voice.ts — Generate a starter `brand_voice_<client>.json`
 * from a few CLI args. Outputs to stdout (or file via --out).
 *
 * Usage:
 *   npx tsx scripts/generate-brand-voice.ts \
 *     --name "Кофейня Уют" --niche "кофейня, локальный HoReCa" \
 *     --tone warm --formality medium \
 *     --signature "— Команда Кофейни Уют" \
 *     --out data/brand_voice_uzhin.json
 *
 * What it does:
 *   - Emits a brand_voice.json-shape file with sane defaults + placeholders.
 *   - Sets LLM defaults (model, temperature, validation rules) that work out of the box.
 *   - human_in_the_loop auto_send_for defaults to ["praise"] (safe).
 *   - You still need to manually edit:
 *     * voice_summary, persona, voice_attributes
 *     * forbidden_phrases (niche-specific)
 *     * preferred_phrases (niche-specific)
 *     * review_examples.json (few-shot per type — copy from review_examples.json)
 */
import * as fs from 'fs';
import * as path from 'path';

const args = process.argv.slice(2);
const get = (flag: string, def?: string) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : def;
};

const name = get('--name', 'MyBusiness')!;
const niche = get('--niche', 'локальный бизнес')!;
const tagline = get('--tagline', '') || `${name} — ${niche}`;
const tone = get('--tone', 'warm'); // warm | neutral | formal
const formality = get('--formality', 'medium'); // low | medium | high
const enthusiasm = get('--enthusiasm', 'medium'); // low | medium | high
const signature = get('--signature', `— Команда ${name}`)!;
const out = get('--out', '');
const autoSend = (get('--auto-send', 'praise')!).split(',').filter(Boolean);

const voice = {
  $schema: './brand_voice.schema.json',
  name,
  niche,
  tagline,
  voice_summary: `TODO: 2-3 предложения — кто мы, как говорим, что НЕ говорим.`,
  persona: {
    who_we_are: `TODO: Команда ${name} — что мы делаем и для кого.`,
    audience: `TODO: Кто оставляет отзывы (HoReCa / услуги / b2b / etc).`,
    relationship: 'Партнёры, не клиенты. На равных.',
  },
  tone: {
    warmth: tone === 'warm' ? 'high' : tone === 'formal' ? 'low' : 'medium',
    formality,
    enthusiasm,
    humor: 'occasional',
    expertise: 'confident-but-humble',
  },
  language_rules: {
    person: 'мы',
    address_to_reviewer: 'вы (с большой буквы)',
    emoji: 'минимально (0-1 в сообщении, только если это естественно)',
    exclamation_marks: 'не более одного в сообщении',
    max_length_chars: 400,
    min_length_chars: 60,
    max_sentences: 4,
  },
  voice_attributes: [
    'TODO: 4-6 черт голоса',
    'конкретный (без общих фраз)',
    'благодарный за честный фидбек',
    'предлагающий решение, а не извиняющийся',
  ],
  forbidden_phrases: [
    'TODO: удалить generic',
    'уникальное предложение',
    'гарантируем 100%',
    'индивидуальный подход',
    'команда профессионалов',
    'мы рады',
    'спасибо за ваш отзыв',
  ],
  preferred_phrases: [
    'TODO: подобрать под нишу',
    'Благодарим',
    'Поможем разобраться',
    'Свяжемся',
    'Учтём',
    'Подскажем',
    'Если остались вопросы — напишите',
    'С уважением',
  ],
  signature,
  response_strategy: {
    praise: {
      goal: 'Подтвердить, укрепить, упомянуть партнёра/сообщество',
      structure: 'Благодарность + конкретная деталь + приглашение вернуться',
    },
    constructive_criticism: {
      goal: 'Признать, уточнить, предложить конкретное действие',
      structure: 'Спасибо за честность + уточняющий вопрос или обещание разобраться + контакт',
    },
    negative: {
      goal: 'Извиниться за опыт, НЕ обещать невозможного, дать канал связи',
      structure: 'Признание + краткое пояснение (без оправданий) + прямой канал связи (Telegram/VK)',
    },
    question: {
      goal: 'Ответить по существу, не давая невыполнимых обещаний',
      structure: 'Краткий ответ + уточнение + подпись',
    },
    spam_or_troll: {
      goal: 'Не отвечать публично (помечать как спам через UI)',
      structure: 'Никакого авто-ответа',
    },
  },
  llm_settings: {
    provider: 'minimax',
    model_default: 'MiniMax-M2.7-highspeed',
    model_complex: 'MiniMax-M3',
    temperature: 0.6,
    max_tokens: 400,
    prompt_style: 'russian_business_informal',
    max_retries: 2,
    validation: {
      min_length: 60,
      max_length: 400,
      banned_words_check: true,
      signature_required: true,
    },
  },
  human_in_the_loop: {
    enabled: true,
    auto_send: false,
    approval_required_for: ['negative', 'constructive_criticism'],
    auto_send_for: autoSend.length ? autoSend : ['praise'],
    review_drafts_dir: 'data/review_drafts/',
  },
};

const text = JSON.stringify(voice, null, 2) + '\n';
if (out) {
  const abs = path.resolve(process.cwd(), out);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text, 'utf-8');
  console.log(`✅ Wrote ${abs}`);
  console.log(`\nNext steps:`);
  console.log(`  1. Edit ${path.basename(abs)} — replace TODO placeholders.`);
  console.log(`  2. Copy review_examples.json → review_examples_<client>.json and adjust few-shots.`);
  console.log(`  3. Run: npx tsx scripts/auto-respond-reviews.ts --brand-voice ${out} --dry-run`);
} else {
  process.stdout.write(text);
}
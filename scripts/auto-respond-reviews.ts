/**
 * auto-respond-reviews.ts — Orchestrator for the auto-reply business feature.
 *
 * Pipeline:
 *   1. Load brand voice + few-shot examples
 *   2. Extract reviews from /edit/reviews/
 *   3. For each unreplied review:
 *        a. Classify (heuristic, or LLM if ambiguous)
 *        b. Generate response (LLM, with validation retry)
 *        c. Decide: auto-send (praise), or save to drafts/ for human approval
 *   4. Log summary, write drafts/, optionally post approved
 *
 * Modes:
 *   --dry-run        Analyze + generate, do NOT post anything
 *   --send-approved  Post drafts that have been marked as approved (default: false)
 *   --use-llm        Use LLM for ambiguous classification (default: heuristic only)
 *   --max N          Process at most N reviews (default: all)
 */
import * as fs from 'fs';
import * as path from 'path';
import { YandexBusinessClient } from '../src/YandexBusinessClient.js';
import { ReviewAnalyzer, type RawReview } from '../src/ReviewAnalyzer.js';
import { ReviewResponseGenerator, type GenerationResult } from '../src/ReviewResponseGenerator.js';

const args = process.argv.slice(2);
const get = (flag: string, def?: string) => {
  const idx = args.indexOf(flag);
  return idx >= 0 ? args[idx + 1] : def;
};
const has = (flag: string) => args.includes(flag);

const dryRun = has('--dry-run') || !has('--send-approved');
const useLLM = has('--use-llm');
const sendApproved = has('--send-approved') && !has('--dry-run');
const max = parseInt(get('--max', '1000')!, 10);

(async () => {
  const orgId = process.env.YANDEX_ORG_ID || '139964443366';

  // 1. Load configs
  const dataDir = path.resolve(process.cwd(), 'data');
  const brandVoice = JSON.parse(fs.readFileSync(path.join(dataDir, 'brand_voice.json'), 'utf-8'));
  const examples = JSON.parse(fs.readFileSync(path.join(dataDir, 'review_examples.json'), 'utf-8')).examples;
  const generator = new ReviewResponseGenerator(brandVoice, examples);
  const draftsDir = path.join(dataDir, 'review_drafts');
  fs.mkdirSync(draftsDir, { recursive: true });

  // 2. Init client (dryRun=true to never post during this orchestrator unless --send-approved is explicit)
  const client = new YandexBusinessClient(orgId, !sendApproved);

  console.log(`\n🚀 Auto-respond-reviews`);
  console.log(`   org=${orgId}`);
  console.log(`   mode=${sendApproved ? 'SEND' : 'DRY-RUN'}`);
  console.log(`   useLLM=${useLLM}, max=${max}\n`);

  // 3. Extract reviews
  const extractResult = await client.extractReviews();
  console.log(`📥 Found ${extractResult.reviews.length} reviews (total_count badge: ${extractResult.total_count})`);
  const unreplied = extractResult.reviews.filter(r => !r.has_existing_reply).slice(0, max);
  console.log(`   → ${unreplied.length} without reply\n`);

  if (unreplied.length === 0) {
    console.log('✨ Nothing to do.');
    process.exit(0);
  }

  // 4. For each unreplied review: analyze + generate
  const results: { review: RawReview; analysis: any; generation: GenerationResult | null; action: string }[] = [];
  let totalCostTokens = { prompt: 0, completion: 0 };

  for (let i = 0; i < unreplied.length; i++) {
    const r = unreplied[i];
    console.log(`\n[${i + 1}/${unreplied.length}] review ${r.id} (rating=${r.rating ?? '?'}, author=${r.author || 'anon'})`);
    console.log(`   text: "${r.text.slice(0, 80)}${r.text.length > 80 ? '...' : ''}"`);

    const analysis = useLLM
      ? await ReviewAnalyzer.analyzeWithLLM(r, brandVoice)
      : ReviewAnalyzer.analyzeHeuristic(r);
    console.log(`   → type=${analysis.type}, sentiment=${analysis.sentiment}, strategy=${analysis.suggested_strategy}`);
    console.log(`   → reasoning: ${analysis.reasoning}`);

    let generation: GenerationResult | null = null;
    let action = 'skip';

    if (analysis.is_spam || analysis.type === 'spam') {
      action = 'mark_spam';
      console.log(`   🚫 Spam, no reply`);
    } else {
      generation = await generator.generate(analysis, r.text, r.rating);
      totalCostTokens.prompt += generation.cost_estimate.prompt_tokens;
      totalCostTokens.completion += generation.cost_estimate.completion_tokens;

      if (!generation.generated_text) {
        action = 'human_review';
        console.log(`   ⚠️  Generation failed: ${generation.validation.issues.join('; ')}`);
      } else {
        console.log(`   ✍️  ${generation.generated_text.slice(0, 100)}${generation.generated_text.length > 100 ? '...' : ''}`);
        console.log(`   validation: ${JSON.stringify(generation.validation)}`);

        // Decide action
        const hitl = brandVoice.human_in_the_loop;
        if (hitl.auto_send_for.includes(analysis.type) && generation.validation.passed) {
          action = 'auto_send';
        } else {
          action = 'human_review';
        }
      }
    }

    results.push({ review: r, analysis, generation, action });

    // Save draft file (whether or not we plan to auto-send)
    const draftFile = path.join(draftsDir, `${r.id}.json`);
    fs.writeFileSync(draftFile, JSON.stringify({
      review: r,
      analysis,
      generation,
      action,
      created_at: new Date().toISOString(),
    }, null, 2));
    console.log(`   💾 ${path.relative(process.cwd(), draftFile)}`);
  }

  // 5. Post approved (only if --send-approved)
  let posted = 0, failed = 0;
  if (sendApproved) {
    console.log(`\n📤 Posting ${results.filter(r => r.action === 'auto_send').length} approved replies...`);
    for (const r of results) {
      if (r.action !== 'auto_send' || !r.generation?.generated_text) continue;
      const idx = unreplied.findIndex(u => u.id === r.review.id);
      const post = await client.postReply(idx, r.generation.generated_text);
      if (post.ok) { posted++; console.log(`   ✅ ${r.review.id}`); }
      else { failed++; console.log(`   ❌ ${r.review.id}: ${post.error}`); }
    }
  }

  // 6. Summary
  const summary = {
    org_id: orgId,
    timestamp: new Date().toISOString(),
    mode: sendApproved ? 'SEND' : 'DRY-RUN',
    total_reviews: extractResult.reviews.length,
    total_count_badge: extractResult.total_count,
    unreplied: unreplied.length,
    processed: results.length,
    by_action: results.reduce((acc, r) => { acc[r.action] = (acc[r.action] || 0) + 1; return acc; }, {} as Record<string, number>),
    by_type: results.reduce((acc, r) => { acc[r.analysis.type] = (acc[r.analysis.type] || 0) + 1; return acc; }, {} as Record<string, number>),
    posted, failed,
    cost_estimate: totalCostTokens,
    drafts_dir: path.relative(process.cwd(), draftsDir),
  };
  const summaryFile = path.join(dataDir, 'auto_respond_summary.json');
  fs.writeFileSync(summaryFile, JSON.stringify(summary, null, 2));
  console.log(`\n📊 Summary:`);
  console.log(JSON.stringify(summary, null, 2));
  console.log(`\n📄 Saved to ${path.relative(process.cwd(), summaryFile)}`);

  process.exit(0);
})().catch(e => { console.error('FATAL:', e); process.exit(1); });

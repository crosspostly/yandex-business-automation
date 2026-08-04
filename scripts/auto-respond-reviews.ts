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
 *   --dry-run           Analyze + generate, do NOT post anything (DEFAULT — safe)
 *   --send-approved     Post drafts that have been marked as approved (requires explicit)
 *   --use-llm           Use LLM for ambiguous classification (default: heuristic only)
 *   --use-fast-comments Free-tier: pick one of Yandex's pre-built FastComments (no LLM)
 *   --max N             Process at most N reviews (default: all)
 *   --max-posts N       Safety cap when --send-approved is set (default: 5)
 *   --rate-limit MS     Sleep between posts in MS (default: 12000 = 12s, Yandex limit ~5/min)
 *   --retry N           Retry failed posts N times with exponential backoff (default: 3)
 *   --org-id ID         Override org id (default: $YANDEX_ORG_ID or 139964443366)
 *   --brand-voice PATH  Override brand voice config (default: data/brand_voice.json)
 *   --examples PATH     Override few-shot examples (default: data/review_examples.json)
 *
 * Audit trail: each action logged to data/auto_respond_audit_<timestamp>.jsonl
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
const useFastComments = has('--use-fast-comments');
const sendApproved = has('--send-approved') && !has('--dry-run');
const max = parseInt(get('--max', '1000')!, 10);
const maxPosts = parseInt(get('--max-posts', '5')!, 10);
const rateLimitMs = parseInt(get('--rate-limit', '12000')!, 10);
const retries = parseInt(get('--retry', '3')!, 10);

if (useLLM && useFastComments) {
  console.error('❌ --use-llm and --use-fast-comments are mutually exclusive');
  process.exit(1);
}

/** Sleep with exponential backoff retry helper. */
async function sleep(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms));
}

async function withRetry<T>(fn: () => Promise<T>, label: string, attempts = retries): Promise<T | null> {
  let lastErr: any = null;
  for (let i = 0; i < attempts; i++) {
    try {
      const result = await fn();
      if (i > 0) console.log(`   🔁 ${label} succeeded on attempt ${i + 1}`);
      return result;
    } catch (e: any) {
      lastErr = e;
      const delay = Math.pow(2, i) * 1000; // 1s, 2s, 4s
      console.log(`   ⚠️  ${label} attempt ${i + 1}/${attempts} failed: ${e.message}; retrying in ${delay}ms`);
      await sleep(delay);
    }
  }
  console.error(`   ❌ ${label} gave up after ${attempts} attempts: ${lastErr?.message}`);
  return null;
}

(async () => {
  const orgId = get('--org-id') || process.env.YANDEX_ORG_ID || '139964443366';

  // 1. Load configs (multi-org aware: try brand_voice_<org>.json first, fallback to brand_voice.json)
  const dataDir = path.resolve(process.cwd(), 'data');
  const explicitBrandVoice = get('--brand-voice');
  const explicitExamples = get('--examples');
  const brandVoicePath = explicitBrandVoice
    || (fs.existsSync(path.join(dataDir, `brand_voice_${orgId}.json`))
        ? path.join(dataDir, `brand_voice_${orgId}.json`)
        : path.join(dataDir, 'brand_voice.json'));
  const examplesPath = explicitExamples
    || (fs.existsSync(path.join(dataDir, `review_examples_${orgId}.json`))
        ? path.join(dataDir, `review_examples_${orgId}.json`)
        : path.join(dataDir, 'review_examples.json'));
  if (!fs.existsSync(brandVoicePath)) {
    console.error(`❌ Brand voice not found: ${brandVoicePath}`);
    console.error(`   Create one with: npx tsx scripts/generate-brand-voice.ts --name "..." --out ${path.relative(process.cwd(), path.join(dataDir, 'brand_voice_' + orgId + '.json'))}`);
    process.exit(1);
  }
  const brandVoice = JSON.parse(fs.readFileSync(brandVoicePath, 'utf-8'));
  const examples = JSON.parse(fs.readFileSync(examplesPath, 'utf-8')).examples;
  const generator = new ReviewResponseGenerator(brandVoice, examples);
  const draftsDir = path.join(dataDir, brandVoice.human_in_the_loop?.review_drafts_dir || 'review_drafts');
  fs.mkdirSync(draftsDir, { recursive: true });

  // 2. Init client (dryRun=true to never post during this orchestrator unless --send-approved is explicit)
  const client = new YandexBusinessClient(orgId, !sendApproved);

  // 3. Audit log (append-only JSONL)
  const auditFile = path.join(dataDir, `auto_respond_audit_${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`);
  const auditLog = (event: Record<string, any>) => {
    fs.appendFileSync(auditFile, JSON.stringify({ ts: new Date().toISOString(), ...event }) + '\n');
  };

  console.log(`\n🚀 Auto-respond-reviews`);
  console.log(`   org=${orgId}`);
  console.log(`   brand_voice=${path.relative(process.cwd(), brandVoicePath)}`);
  console.log(`   examples=${path.relative(process.cwd(), examplesPath)}`);
  console.log(`   mode=${sendApproved ? 'SEND' : 'DRY-RUN'}${sendApproved ? ` (max-posts=${maxPosts}, rate=${rateLimitMs}ms, retry=${retries})` : ''}`);
  console.log(`   useLLM=${useLLM}, useFastComments=${useFastComments}, max=${max}`);
  console.log(`   audit=${path.relative(process.cwd(), auditFile)}\n`);
  auditLog({ event: 'start', org_id: orgId, mode: sendApproved ? 'SEND' : 'DRY-RUN', use_llm: useLLM, use_fast_comments: useFastComments, max });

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
    let fastCommentIndex: number | null = null;

    if (analysis.is_spam || analysis.type === 'spam') {
      action = 'mark_spam';
      console.log(`   🚫 Spam, no reply`);
    } else if (useFastComments) {
      // ---- Free-tier mode: pick one of Yandex's pre-built FastComments by index ----
      // Yandex varies the suggestions per review sentiment. We pick by index
      // (not by exact text) to stay robust against Yandex's wording changes.
      // Index 0 = mildest/safest, Index 2 = strongest/enthusiastic.
      const fc = await client.extractFastComments(i);
      const count = fc.comments.length;
      if (count === 0) {
        action = 'no_fast_comments';
        console.log(`   ⚠️  No FastComments available for this review (Yandex didn't render presets)`);
      } else {
        // Pick index by heuristic sentiment
        // - negative / constructive_criticism / question → index 0 (mildest, safest)
        // - neutral → index 1 (middle)
        // - praise / positive → last available index (most enthusiastic)
        if (analysis.sentiment === 'negative' || analysis.type === 'constructive_criticism' || analysis.type === 'question') {
          fastCommentIndex = 0;
        } else if (analysis.sentiment === 'positive' || analysis.type === 'praise') {
          fastCommentIndex = count - 1;
        } else {
          fastCommentIndex = Math.min(1, count - 1);
        }
        const chosen = fc.comments[fastCommentIndex];
        console.log(`   📋 FastComments available: ${count}, picked index ${fastCommentIndex}: "${chosen}"`);
        // Simulate generation result shape so downstream code stays uniform
        generation = {
          review_id: r.id,
          generated_text: chosen,
          attempts: 1,
          validation: { passed: true, length_ok: true, no_banned_phrases: true, has_signature: false, issues: [] },
          model_used: 'fast-comment',
          cost_estimate: { prompt_tokens: 0, completion_tokens: 0 },
        };
        // Free tier quota is precious: auto-send only for explicit praise (Yandex's presets are short and safe)
        const hitl = brandVoice.human_in_the_loop;
        if (analysis.type === 'praise' && hitl.auto_send_for.includes('praise')) {
          action = 'auto_send';
        } else {
          action = 'human_review';
        }
      }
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

    results.push({ review: r, analysis, generation, action, fastCommentIndex } as any);

    // Audit per-review
    auditLog({ event: 'classified', review_id: r.id, type: analysis.type, sentiment: analysis.sentiment, confidence: analysis.confidence, action });

    // Save draft file (whether or not we plan to auto-send)
    const draftFile = path.join(draftsDir, `${r.id}.json`);
    fs.writeFileSync(draftFile, JSON.stringify({
      review: r,
      analysis,
      generation,
      action,
      fastCommentIndex,
      created_at: new Date().toISOString(),
    }, null, 2));
    console.log(`   💾 ${path.relative(process.cwd(), draftFile)}`);
  }

  // 5. Post approved (only if --send-approved)
  let posted = 0, failed = 0;
  if (sendApproved) {
    let toPost = results.filter(r => r.action === 'auto_send');
    if (toPost.length > maxPosts) {
      console.log(`\n⚠️  ${toPost.length} candidates exceed --max-posts=${maxPosts} — truncating`);
      toPost = toPost.slice(0, maxPosts);
    }
    console.log(`\n📤 Posting ${toPost.length} approved replies (mode: ${useFastComments ? 'fast-comments' : 'llm-generated'}, rate=${rateLimitMs}ms)...`);
    for (let i = 0; i < toPost.length; i++) {
      const r = toPost[i];
      if (!r.generation?.generated_text) continue;
      const idx = unreplied.findIndex(u => u.id === r.review.id);
      let post: { ok: boolean; error?: string };
      const doPost = async () => {
        if (useFastComments && r.fastCommentIndex !== null) {
          return await client.postFastComment(idx, r.fastCommentIndex);
        }
        return await client.postReply(idx, r.generation!.generated_text!);
      };
      const result = await withRetry(doPost, `post ${r.review.id}`);
      if (result && result.ok) {
        posted++;
        console.log(`   ✅ ${r.review.id} (${i + 1}/${toPost.length})`);
        auditLog({ event: 'posted', review_id: r.review.id, type: r.analysis.type, text: r.generation.generated_text, mode: useFastComments ? 'fast-comments' : 'llm' });
      } else {
        failed++;
        const errMsg = result?.error || 'unknown';
        console.log(`   ❌ ${r.review.id}: ${errMsg}`);
        auditLog({ event: 'failed', review_id: r.review.id, type: r.analysis.type, error: errMsg });
      }
      // Rate limit between posts (skip after last)
      if (i < toPost.length - 1) {
        console.log(`   ⏱️  Sleeping ${rateLimitMs}ms (rate limit)...`);
        await sleep(rateLimitMs);
      }
    }
  }

  // 6. Summary
  const summary = {
    org_id: orgId,
    timestamp: new Date().toISOString(),
    mode: sendApproved ? 'SEND' : 'DRY-RUN',
    use_fast_comments: useFastComments,
    total_reviews: extractResult.reviews.length,
    total_count_badge: extractResult.total_count,
    unreplied: unreplied.length,
    processed: results.length,
    by_action: results.reduce((acc, r) => { acc[r.action] = (acc[r.action] || 0) + 1; return acc; }, {} as Record<string, number>),
    by_type: results.reduce((acc, r) => { acc[r.analysis.type] = (acc[r.analysis.type] || 0) + 1; return acc; }, {} as Record<string, number>),
    posted, failed,
    cost_estimate: useFastComments ? { prompt_tokens: 0, completion_tokens: 0, note: 'free (Yandex FastComments)' } : totalCostTokens,
    drafts_dir: path.relative(process.cwd(), draftsDir),
  };
  const summaryFile = path.join(dataDir, 'auto_respond_summary.json');
  fs.writeFileSync(summaryFile, JSON.stringify(summary, null, 2));
  console.log(`\n📊 Summary:`);
      console.log(JSON.stringify(summary, null, 2));
      console.log(`\n📄 Saved to ${path.relative(process.cwd(), summaryFile)}`);
      console.log(`📜 Audit log: ${path.relative(process.cwd(), auditFile)}`);
      auditLog({ event: 'finish', summary });

      process.exit(0);
  })().catch(e => { console.error('FATAL:', e); process.exit(1); });

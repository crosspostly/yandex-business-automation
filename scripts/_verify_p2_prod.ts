/**
 * _verify_p2_prod.ts — Production-readiness tests for auto-respond-reviews.
 *
 * Tests:
 *  - generate-brand-voice.ts emits valid schema-shaped JSON with required fields
 *  - generate-brand-voice --out writes file
 *  - auto-respond-reviews.ts: --use-llm + --use-fast-comments mutual exclusion
 *  - auto-respond-reviews.ts: --org-id flag and multi-org brand voice selection
 *  - auto-respond-reviews.ts: --max-posts, --rate-limit, --retry show in header
 */
import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';

let pass = 0, fail = 0;
const log = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`);
  ok ? pass++ : fail++;
};

const ROOT = process.cwd();

function tsx(script: string, args: string[] = []): { stdout: string; stderr: string; status: number } {
  try {
    const stdout = execSync(`npx tsx ${script} ${args.map(a => `"${a.replace(/"/g, '\\"')}"`).join(' ')}`, {
      cwd: ROOT,
      encoding: 'utf-8',
      timeout: 90000,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return { stdout, stderr: '', status: 0 };
  } catch (e: any) {
    return {
      stdout: e.stdout?.toString() || '',
      stderr: e.stderr?.toString() || '',
      status: e.status || 1,
    };
  }
}

// 1. generate-brand-voice.ts emits valid JSON with all required keys
{
  const r = tsx('scripts/generate-brand-voice.ts', ['--name', 'TestCafe', '--niche', 'кофейня', '--signature', '-- Test']);
  if (r.status !== 0) {
    log('generate-brand-voice exit code', false, `exit=${r.status}, stderr=${r.stderr.slice(0, 200)}`);
  } else {
    try {
      const voice = JSON.parse(r.stdout);
      const required = ['name', 'niche', 'voice_summary', 'tone', 'language_rules', 'voice_attributes',
                        'forbidden_phrases', 'preferred_phrases', 'signature', 'response_strategy',
                        'llm_settings', 'human_in_the_loop'];
      const missing = required.filter(k => !(k in voice));
      log('generate-brand-voice emits all required keys', missing.length === 0,
          missing.length ? `missing: ${missing.join(', ')}` : `${required.length} keys present`);
    } catch (e: any) {
      log('generate-brand-voice JSON parse', false, e.message);
    }
  }
}

// 2. generate-brand-voice with --out writes file
{
  const tmpOut = path.join(ROOT, 'data', '_test_brand_voice.json');
  if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
  const r = tsx('scripts/generate-brand-voice.ts',
    ['--name', 'TestCafe', '--niche', 'кофейня', '--signature', '-- Test', '--out', tmpOut]);
  const exists = fs.existsSync(tmpOut);
  let validJson = false;
  let parsedName = '';
  if (exists) {
    try {
      const parsed = JSON.parse(fs.readFileSync(tmpOut, 'utf-8'));
      validJson = parsed.name === 'TestCafe';
      parsedName = parsed.name;
    } catch {}
    fs.unlinkSync(tmpOut);
  }
  log('generate-brand-voice --out writes file', exists && validJson,
      exists ? `parsed ok, name=${parsedName}` : `file not created, exit=${r.status}, stderr=${r.stderr.slice(0, 200)}`);
}

// 3. --use-llm + --use-fast-comments is rejected
{
  const r = tsx('scripts/auto-respond-reviews.ts', ['--use-llm', '--use-fast-comments']);
  log('--use-llm + --use-fast-comments rejected',
    r.status === 1 && /mutually exclusive/.test(r.stderr),
    `exit=${r.status}, stderr="${r.stderr.slice(0, 100)}"`);
}

// 4. --org-id overrides org + multi-org brand_voice_<org>.json preferred
{
  const fakeOrgId = '999999999999';
  const tmpBv = path.join(ROOT, 'data', `brand_voice_${fakeOrgId}.json`);
  fs.copyFileSync(path.join(ROOT, 'data', 'brand_voice.json'), tmpBv);
  const r = tsx('scripts/auto-respond-reviews.ts', ['--org-id', fakeOrgId, '--max', '0', '--dry-run']);
  const showsOrg = r.stdout.includes(`org=${fakeOrgId}`);
  const showsBv = r.stdout.includes(`brand_voice_${fakeOrgId}.json`);
  log('--org-id flag overrides org', showsOrg, showsOrg ? `header has org=${fakeOrgId}` : 'header missing');
  log('multi-org brand_voice_<org>.json is preferred', showsBv,
      showsBv ? 'header shows brand_voice_999999999999.json' : `header: ${r.stdout.split('\n').find(l => l.includes('brand_voice')) || '(not found)'}`);
  fs.unlinkSync(tmpBv);
}

// 5. --max-posts / --rate-limit / --retry show in header (only when --send-approved)
{
  const r = tsx('scripts/auto-respond-reviews.ts',
    ['--max', '0', '--max-posts', '3', '--rate-limit', '5000', '--retry', '2', '--send-approved']);
  const showsMaxPosts = r.stdout.includes('max-posts=3');
  const showsRate = r.stdout.includes('rate=5000ms');
  const showsRetry = r.stdout.includes('retry=2');
  log('--max-posts / --rate-limit / --retry show in header (send mode)',
    showsMaxPosts && showsRate && showsRetry,
    `max-posts=${showsMaxPosts}, rate=${showsRate}, retry=${showsRetry}`);
}

// 6. Audit log file mentioned in header
{
  const r = tsx('scripts/auto-respond-reviews.ts', ['--max', '0', '--dry-run']);
  const showsAudit = /audit=data[\\/]auto_respond_audit_\d{4}-/.test(r.stdout);
  log('audit log path shown in header', showsAudit,
      showsAudit ? 'header has auto_respond_audit_<timestamp>.jsonl' : `first 500 chars: ${r.stdout.slice(0, 500)}`);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
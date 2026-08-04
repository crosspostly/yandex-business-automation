/**
 * ReviewsClient.ts — automate /edit/reviews/: extract, post, edit, FastComment.
 *
 * Production-tested 2026-08-04 against orgId 139964443366 (Клубика).
 * Critical Yandex behaviors discovered:
 *   - `.BusinessResponseDraft-Textarea` is a SPAN wrapper; real <textarea> is nested inside.
 *   - SendButton stays disabled until real key events fire (`ym-record-keys` analytics).
 *     `fill()` only fires `input` event → button stays disabled. Use `pressSequentially`.
 *   - For edits: kebab menu (.KebabPopupMenu) is hidden via aria-hidden + display:none
 *     until hover. Headless hover doesn't trigger :hover — force-show via JS.
 *   - After successful post: composer closes; saved text lives in
 *     `.BusinessResponseSaved-ResponseTextContent` (not in textarea).
 *   - For editing an existing reply: kebab → "Изменить" → composer opens → Ctrl+A+Delete → type → send.
 *
 * Public surface (all read/write/dry-run safe):
 *   extractReviews(), extractFastComments(i),
 *   postReply(i, text), postFastComment(i, commentIdx),
 *   getReplyText(i), editReply(i, newText),
 *   respondToReviews(template) — legacy bulk-template, deprecated.
 */
import type { Session } from './Session.js';
import { RawReview, ReplyResult, EditReplyResult } from './types.js';

export class ReviewsClient {
  constructor(private readonly session: Session) {}

  /**
   * Read-only: extract all reviews from /edit/reviews/.
   * Verified selectors (cabinet scan 2026-08-03):
   *   .Review           — review card
   *   .Review-Text      — text body
   *   .Review-UserName  — author
   *   .Review-Date      — date string
   *   .Review-Rating*   — star rating (heuristic from class names)
   *   .BusinessResponse — existing reply wrapper (presence = has_existing_reply=true)
   *   .ReviewsPage-HeadingReviewsCount — total count badge
   */
  async extractReviews(): Promise<{ reviews: RawReview[]; total_count: number | null }> {
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/reviews/`);
      await page.waitForTimeout(3000);
      // Scroll to load all reviews (Yandex uses lazy loading)
      for (let i = 0; i < 5; i++) {
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await page.waitForTimeout(800);
      }
      const data = await page.evaluate(() => {
        const items = Array.from(document.querySelectorAll('.Review'));
        const reviews = items
          .map((el, idx) => {
            const text = el.querySelector('.Review-Text')?.textContent?.trim() || '';
            const author = el.querySelector('.Review-UserName')?.textContent?.trim() || '';
            const date = el.querySelector('.Review-Date')?.textContent?.trim() || '';
            const hasReply = !!el.querySelector('.BusinessResponse, .Review-BusinessResponse');
            // Rating: try aria-label, then count filled stars.
            let rating: number | undefined = undefined;
            const ratingEl = el.querySelector('[class*="Rating" i]');
            if (ratingEl) {
              const ariaLabel = ratingEl.getAttribute('aria-label') || '';
              const m = ariaLabel.match(/(\d)\s*(?:из|out of|\/)/i);
              if (m) rating = parseInt(m[1], 10);
              if (!rating) {
                const filled = el.querySelectorAll(
                  '[class*="Rating"] [class*="active" i], [class*="Rating"] svg[fill]:not([fill="none"])'
                ).length;
                if (filled > 0 && filled <= 5) rating = filled;
              }
            }
            return {
              id: `review-${idx}-${Date.now()}`,
              text,
              author,
              date,
              has_existing_reply: hasReply,
              rating,
            };
          })
          .filter(r => r.text.length > 0);
        const totalText = document.querySelector('.ReviewsPage-HeadingReviewsCount')?.textContent || '';
        const totalMatch = totalText.match(/(\d+)/);
        return { reviews, total_count: totalMatch ? parseInt(totalMatch[1], 10) : null };
      });
      return data;
    } finally {
      await page.close();
    }
  }

  /**
   * Read FastComments (Yandex's pre-built response suggestions) for reviewIndex.
   * FastComments are 3 clickable presets inside BusinessResponseDraft.
   * Selector: `.FastComments-Comment` inside the review's `.BusinessResponseDraft`.
   * Returns 0-3 strings. Index 0 = mildest, index 2 = most enthusiastic.
   * Use --use-fast-comments mode to post without spending LLM tokens (free tier).
   */
  async extractFastComments(reviewIndex: number): Promise<{ comments: string[] }> {
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/reviews/`);
      await page.waitForTimeout(2500);
      const targetReview = page.locator('.Review').nth(reviewIndex);
      await targetReview.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      const comments = await targetReview.locator('.FastComments-Comment').allTextContents();
      return { comments: comments.map(c => c.trim()).filter(Boolean) };
    } finally {
      await page.close();
    }
  }

  /**
   * Write: post a reply using Yandex's pre-built FastComment suggestion.
   * After clicking, Yandex auto-fills the textarea; we then click Send.
   * commentIndex is 0-based: 0 = first/leftmost, 2 = third/rightmost.
   * Use this for free-tier quota (5 replies/week) to save LLM tokens.
   */
  async postFastComment(reviewIndex: number, commentIndex: number): Promise<ReplyResult & { comment_index?: number }> {
    const reviewId = `review-${reviewIndex}`;
    if (this.session.dryRun) {
      return { ok: true, review_id: reviewId, dry_run: true, comment_index: commentIndex, text: '(dry-run, no click)' };
    }
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/reviews/`);
      await page.waitForTimeout(2500);
      const targetReview = page.locator('.Review').nth(reviewIndex);
      await targetReview.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      const draft = targetReview.locator('.BusinessResponseDraft');
      if (await draft.count() === 0) {
        return { ok: false, review_id: reviewId, dry_run: false, error: 'No .BusinessResponseDraft' };
      }
      const commentLoc = draft.locator('.FastComments-Comment').nth(commentIndex);
      if (await commentLoc.count() === 0) {
        return {
          ok: false,
          review_id: reviewId,
          dry_run: false,
          comment_index: commentIndex,
          error: `No FastComments-Comment at index ${commentIndex}`,
        };
      }
      const text = (await commentLoc.textContent())?.trim() || '';
      await commentLoc.click();
      await page.waitForTimeout(400);
      const sendBtn = draft.locator('.BusinessResponseDraft-SendButton').first();
      await sendBtn.click();
      await page.waitForTimeout(1500);
      return { ok: true, review_id: reviewId, dry_run: false, comment_index: commentIndex, text };
    } catch (e: any) {
      return { ok: false, review_id: reviewId, dry_run: false, comment_index: commentIndex, error: e.message };
    } finally {
      await page.close();
    }
  }

  /**
   * Write: post a single reply to a specific review by index.
   * Verified selectors (production test 2026-08-04):
   *   - Textarea wrapper: `.BusinessResponseDraft-Textarea` (a SPAN, not the actual <textarea>).
   *   - Real textarea:    `.BusinessResponseDraft-Textarea textarea` (nested inside).
   *   - Send button:      `.BusinessResponseDraft-SendButton` (stays disabled until key events fire).
   * Returns ReplyResult; in dryRun mode, no click is performed.
   */
  async postReply(reviewIndex: number, text: string): Promise<ReplyResult> {
    const reviewId = `review-${reviewIndex}`;
    if (this.session.dryRun) {
      return { ok: true, review_id: reviewId, dry_run: true, text };
    }
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/reviews/`);
      await page.waitForTimeout(2500);
      const targetReview = page.locator('.Review').nth(reviewIndex);
      await targetReview.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      const draft = targetReview.locator('.BusinessResponseDraft');
      if ((await draft.count()) === 0) {
        return {
          ok: false,
          review_id: reviewId,
          dry_run: false,
          error: 'No .BusinessResponseDraft for this review (may be a closed/spam review)',
        };
      }
      // The SPAN wrapper is `.BusinessResponseDraft-Textarea`; real <textarea> is nested.
      const textarea = draft.locator('.BusinessResponseDraft-Textarea textarea').first();
      await textarea.scrollIntoViewIfNeeded();
      await textarea.click();
      // Use pressSequentially (real key events) — `fill()` only fires `input` event,
      // but Yandex keeps SendButton disabled until key events fire (`ym-record-keys`).
      await textarea.pressSequentially(text, { delay: 15 });
      await page.waitForTimeout(500);
      const sendBtn = draft.locator('.BusinessResponseDraft-SendButton').first();
      const isDisabled = await sendBtn.evaluate(
        (b: HTMLButtonElement) => b.disabled || b.classList.contains('ya-business-yabs-button_disabled')
      );
      if (isDisabled) {
        return {
          ok: false,
          review_id: reviewId,
          dry_run: false,
          error: 'SendButton still disabled after typing — Yandex did not register keystrokes',
        };
      }
      await sendBtn.click();
      await page.waitForTimeout(2000);
      return { ok: true, review_id: reviewId, dry_run: false, text };
    } catch (e: any) {
      return { ok: false, review_id: reviewId, dry_run: false, error: e.message };
    } finally {
      await page.close();
    }
  }

  /**
   * Read the saved business reply text for a review.
   * Two paths (verified production 2026-08-04):
   *   1. After post / saved reply visible: `.BusinessResponseSaved-ResponseTextContent`.
   *   2. Composer still open: focus the <textarea>, wait for value to populate.
   * Returns null if no saved reply or value didn't populate.
   */
  async getReplyText(reviewIndex: number): Promise<string | null> {
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/reviews/`);
      await page.waitForTimeout(2500);
      const card = page.locator('.Review').nth(reviewIndex);
      await card.scrollIntoViewIfNeeded();
      if ((await card.locator('.BusinessResponse').count()) === 0) return null;
      // Path 1: saved reply display element
      const savedText = await card
        .locator('.BusinessResponseSaved-ResponseTextContent')
        .first()
        .textContent()
        .catch(() => null);
      if (savedText && savedText.trim().length > 0) return savedText.trim();
      // Path 2: composer open, click textarea to populate value
      if ((await card.locator('.BusinessResponse textarea').count()) === 0) return null;
      const textarea = card.locator('.BusinessResponse textarea').first();
      await textarea.click();
      await page.waitForTimeout(2000);
      const value = await textarea.inputValue().catch(() => '');
      return value || null;
    } catch (e: any) {
      console.log(`  ⚠️  getReplyText: ${e.message}`);
      return null;
    } finally {
      await page.close();
    }
  }

  /**
   * Edit an existing business reply.
   * Pipeline:
   *   1. Read old text inline from `.BusinessResponseSaved-ResponseTextContent`
   *      (no separate getReplyText call — that closes its own page).
   *   2. Force-show the kebab menu (hidden via aria-hidden + display:none until hover).
   *   3. Click kebab → JS click the "Изменить" menu item (teleported, off-viewport).
   *   4. Wait for composer → click textarea → Ctrl+A + Delete (real key events).
   *   5. pressSequentially new text → wait → click Send (guarded against disabled).
   *
   * Returns { ok, old_text, new_text, dry_run, error? }.
   * Dry-run safe: returns ok=true with placeholder old_text, skips DOM probe.
   */
  async editReply(reviewIndex: number, newText: string): Promise<EditReplyResult> {
    const page = await this.session.getPage();
    let oldText: string | null = null;
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/reviews/`);
      await page.waitForTimeout(2500);
      // Validate index after navigation
      const total = await page.locator('.Review').count();
      if (reviewIndex < 0 || reviewIndex >= total) {
        return {
          ok: false,
          old_text: null,
          new_text: newText,
          dry_run: this.session.dryRun,
          error: `reviewIndex ${reviewIndex} out of range (total=${total})`,
        };
      }
      if (this.session.dryRun) {
        console.log(`  ⏩ DRY RUN: editReply(${reviewIndex}) would replace with "${newText.slice(0, 60)}..."`);
        return { ok: true, old_text: '(not probed in dry-run)', new_text: newText, dry_run: true };
      }
      // Read old text inline
      const card = page.locator('.Review').nth(reviewIndex);
      await card.scrollIntoViewIfNeeded();
      const savedText = await card
        .locator('.BusinessResponseSaved-ResponseTextContent')
        .first()
        .textContent()
        .catch(() => null);
      oldText = savedText?.trim() || null;
      if (oldText === null) {
        return {
          ok: false,
          old_text: null,
          new_text: newText,
          dry_run: false,
          error: 'No existing reply (no .BusinessResponseSaved-ResponseTextContent)',
        };
      }
      // Open kebab → click "Изменить" (force-show first; headless :hover doesn't fire)
      const kebabShown = await card.evaluate(c => {
        c.querySelectorAll('[aria-hidden="true"]').forEach(w => {
          w.removeAttribute('aria-hidden');
        });
        const kebab = c.querySelector('.KebabPopupMenu');
        if (!kebab) return false;
        let el: HTMLElement | null = kebab as HTMLElement;
        while (el && !el.classList.contains('Review')) {
          el.style.display = '';
          el.style.visibility = 'visible';
          el.style.opacity = '1';
          el = el.parentElement;
        }
        return true;
      });
      if (kebabShown) {
        await page.waitForTimeout(300);
        const kebab = card.locator('.KebabPopupMenu').first();
        await kebab.click({ force: true }); // parent .Review intercepts pointer events
        await page.waitForTimeout(800);
        // Direct JS click: Yandex teleports menu off-viewport, Playwright's viewport check rejects it
        const clicked = await page.evaluate(() => {
          const items = Array.from(document.querySelectorAll('.KebabPopupMenu-MenuItem'));
          const edit = items.find(i => /Изменить|Редактировать/i.test(i.textContent || ''));
          if (!edit) return false;
          let el: HTMLElement | null = edit as HTMLElement;
          while (el && el !== document.body) {
            if (getComputedStyle(el).display === 'none') el.style.display = '';
            if (getComputedStyle(el).visibility === 'hidden') el.style.visibility = 'visible';
            el = el.parentElement;
          }
          (edit as HTMLElement).click();
          return true;
        });
        if (clicked) await page.waitForTimeout(1500);
      }
      const textarea = card
        .locator('.BusinessResponse .BusinessResponseDraft-Textarea textarea, .BusinessResponse textarea')
        .first();
      if ((await textarea.count()) === 0) {
        return {
          ok: false,
          old_text: oldText,
          new_text: newText,
          dry_run: false,
          error: 'Composer did not open after kebab → Edit',
        };
      }
      await textarea.click();
      // Clear existing text via real key events (Ctrl+A → Delete) before typing.
      // fill('') would bypass key events that Yandex needs to enable SendButton.
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('Delete');
      await page.waitForTimeout(200);
      await textarea.pressSequentially(newText, { delay: 15 });
      await page.waitForTimeout(500);
      const sendBtn = card.locator('.BusinessResponseDraft-SendButton').first();
      const isDisabled = await sendBtn.evaluate(
        (b: HTMLButtonElement) => b.disabled || b.classList.contains('ya-business-yabs-button_disabled')
      );
      if (isDisabled) {
        return {
          ok: false,
          old_text: oldText,
          new_text: newText,
          dry_run: false,
          error: 'SendButton still disabled after typing',
        };
      }
      await this.session.dispatchClick(page, sendBtn);
      await page.waitForTimeout(2000);
      return { ok: true, old_text: oldText, new_text: newText, dry_run: false };
    } catch (e: any) {
      return { ok: false, old_text: oldText, new_text: newText, dry_run: false, error: e.message };
    } finally {
      await page.close();
    }
  }

  /**
   * Legacy bulk-template responder: iterates over ALL unreplied reviews and posts a single
   * static template to each. Use extractReviews() + postReply() + LLM pipeline instead.
   * @deprecated Use extractReviews() + postReply() for LLM-generated per-review responses.
   */
  async respondToReviews(template: string) {
    const page = await this.session.getPage();
    try {
      await this.session.safeGoto(page, `https://yandex.ru/sprav/${this.session.orgId}/p/edit/reviews/`);
      await page.waitForTimeout(2500);
      const reviewCards = page.locator('.Review');
      const total = await reviewCards.count();
      let replied = 0;
      for (let i = 0; i < total; i++) {
        const card = reviewCards.nth(i);
        const hasReply = await card.locator('.BusinessResponse, .Review-BusinessResponse').count();
        if (hasReply > 0) continue;
        const draft = card.locator('.BusinessResponseDraft');
        if ((await draft.count()) === 0) continue;
        await draft.locator('.BusinessResponseDraft-Textarea textarea').first().fill(template);
        if (!this.session.dryRun) {
          await draft.locator('.BusinessResponseDraft-SendButton').first().click();
        }
        replied++;
        await page.waitForTimeout(800);
      }
      return { replied, total };
    } finally {
      await page.close();
    }
  }
}
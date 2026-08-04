/**
 * types.ts — shared interfaces used across all client modules.
 *
 * Centralizes domain types so individual clients don't redeclare them.
 */

export interface OrganizationData {
  name?: string;
  names?: Record<string, string>;
  description?: string;
  website?: string;
  phones?: string[];
  socials?: Record<string, string>;
  emails?: string[];
  rubrics?: string[];
  workInterval?: string;
  [key: string]: any;
}

export interface EventData {
  title: string;
  description: string;
  photoPath?: string;
}

export interface PromotionData {
  title: string;
  description: string;
  photoPath?: string;
}

export interface ArticleData {
  title: string;
  content: string;
  photos: string[];
}

export interface RawReview {
  id: string;
  text: string;
  rating?: number;
  author?: string;
  date?: string;
  has_existing_reply: boolean;
}

export interface ReplyResult {
  ok: boolean;
  review_id: string;
  dry_run: boolean;
  text?: string;
  error?: string;
}

export interface EditReplyResult {
  ok: boolean;
  old_text: string | null;
  new_text: string;
  dry_run: boolean;
  error?: string;
}
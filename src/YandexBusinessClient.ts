/**
 * YandexBusinessClient.ts — facade for the per-domain clients in ./clients/.
 *
 * **Public API is preserved** — existing scripts do:
 *   `const c = new YandexBusinessClient(orgId, dryRun)` and call any method on it.
 * Internally this constructor instantiates a single Session (browser + cookies + coords)
 * and six domain clients. Every public method on the facade delegates to the matching
 * client method, so the legacy monolithic API stays bit-identical.
 *
 * Layout:
 *   Session       — browser, cookies, EXIF, all generic helpers (getPage, safeGoto, …)
 *   ├── BasicData  — name/desc/website/email/rubrics/holidays/i18n/shortname/currency/workmode/address
 *   ├── Features   — marketing toggles + accessibility + FAQ (legacy)
 *   ├── Media      — photos + price list + posts + events + promotions
 *   ├── Reviews    — extract + post/edit + fast comments
 *   ├── Stories    — list/add/update/delete + direction template
 *   └── Embeds     — read-only promo widgets + map iframe src
 *
 * Selectors and behavior quirks are documented at the top of each client file
 * (e.g. `./clients/ReviewsClient.ts` for the kebab-teleport and SendButton-disabled quirks).
 */
import { Session } from './clients/Session.js';
import { BasicDataClient } from './clients/BasicDataClient.js';
import { FeaturesClient } from './clients/FeaturesClient.js';
import { MediaClient } from './clients/MediaClient.js';
import { ReviewsClient } from './clients/ReviewsClient.js';
import { StoriesClient } from './clients/StoriesClient.js';
import { EmbedsClient } from './clients/EmbedsClient.js';

// Re-export shared domain types for callers that imported them off this module.
export type {
  OrganizationData,
  EventData,
  PromotionData,
  ArticleData,
  RawReview,
  ReplyResult,
  EditReplyResult,
} from './clients/types.js';

// Re-export the static feature-alias map (used to live on the monolith class).
export { FeaturesClient };

export interface Coords {
  lat: number;
  lon: number;
}

export interface YandexBusinessClientOptions {
  orgId: string;
  dryRun?: boolean;
  coords?: Coords;
}

export class YandexBusinessClient {
  private readonly session: Session;
  private readonly basic: BasicDataClient;
  private readonly features: FeaturesClient;
  private readonly media: MediaClient;
  private readonly reviews: ReviewsClient;
  private readonly stories: StoriesClient;
  private readonly embeds: EmbedsClient;

  constructor(orgId: string, dryRun: boolean = false) {
    // Back-compat: existing scripts call `new YandexBusinessClient(orgId, dryRun)`.
    // We lazily wire coords via setCoordinates() — see legacy `setCoordinates()`.
    this.session = new Session({ orgId, dryRun });
    this.basic = new BasicDataClient(this.session);
    this.features = new FeaturesClient(this.session);
    this.media = new MediaClient(this.session);
    this.reviews = new ReviewsClient(this.session);
    this.stories = new StoriesClient(this.session);
    this.embeds = new EmbedsClient(this.session);
  }

  // ───────────────────── lifecycle ─────────────────────

  /** Set GPS coordinates used by `injectGeoTags()` to stamp EXIF on uploaded photos. */
  setCoordinates(lat: number, lon: number) {
    this.session.setCoordinates(lat, lon);
  }

  /** Lifecycle check — verifies cookies are still valid; throws on auth/captcha. */
  async checkSessionHealth() {
    return this.session.checkSessionHealth();
  }

  /** Take a screenshot of the current page (debug helper). */
  async takeScreenshot(name: string) {
    return this.session.takeScreenshot(name);
  }

  /** Close the browser. Idempotent. */
  async close() {
    return this.session.close();
  }

  /** Public re-exports of low-level helpers used by some tests/scripts. */
  injectGeoTags(photoPath: string): string {
    return this.session.injectGeoTags(photoPath);
  }

  async getPage() {
    return this.session.getPage();
  }

  async safeGoto(page: any, url: string) {
    return this.session.safeGoto(page, url);
  }

  async dismissPopups(page: any) {
    return this.session.dismissPopups(page);
  }

  /**
   * Navigate to a cabinet section via the persistent sidebar's `data-name` attribute.
   * Use this instead of `safeGoto(.../p/edit/<slug>/)`. Works for any organization.
   *
   * @example
   *   await c.navigateViaSidebar(page, 'reviews');     // → /p/edit/reviews/
   *   await c.navigateViaSidebar(page, 'photos');      // → /p/edit/photos/
   *   await c.navigateViaSidebar(page, 'promotions');  // → /p/edit/promotions/
   */
  async navigateViaSidebar(page: any, section: import('./clients/Session.js').SidebarSection) {
    return this.session.navigateViaSidebar(page, section);
  }

  /**
   * List all sidebar sections currently mounted for this organization.
   * Useful for diagnostics and coverage audits.
   */
  async listSidebarSections(page: any) {
    return this.session.listSidebarSections(page);
  }

  // ───────────────────── BasicDataClient ─────────────────────

  async getBasicInfo() {
    return this.basic.getBasicInfo();
  }
  async updateBasicInfo(data: any) {
    return this.basic.updateBasicInfo(data);
  }
  async setWebsite(url: string) {
    return this.basic.setWebsite(url);
  }
  async setAddressComment(text: string) {
    return this.basic.setAddressComment(text);
  }
  async setRubrics(rubrics: { primary: string; secondary?: string }) {
    return this.basic.setRubrics(rubrics);
  }
  async setHolidays(holidays: any[]) {
    return this.basic.setHolidays(holidays);
  }
  async setI18nName(map: Record<string, string>) {
    return this.basic.setI18nName(map);
  }
  async setShortName(name: string) {
    return this.basic.setShortName(name);
  }
  async setCurrency(currency: 'RUB' | 'USD' | 'EUR') {
    return this.basic.setCurrency(currency);
  }

  // ───────────────────── FeaturesClient ─────────────────────

  async updateFeatures(map: Record<string, string | string[]>) {
    return this.features.updateFeatures(map);
  }
  async confirmAttributes() {
    return this.features.confirmAttributes();
  }
  async updateMarketingFeatures(features: Record<string, boolean>) {
    return this.features.updateMarketingFeatures(features);
  }
  async updateAccessibility(map: Record<string, 'yes' | 'no' | 'partial'>) {
    return this.features.updateAccessibility(map);
  }
  async syncFAQ(faq: { question: string; answer: string }[]) {
    return this.features.syncFAQ(faq);
  }

  // ───────────────────── MediaClient ─────────────────────

  async uploadPhotosByCategory(photoPaths: string[], category: string) {
    return this.media.uploadPhotosByCategory(photoPaths, category);
  }
  async setPhotoDescriptions(category: string, descriptions: string[]) {
    return this.media.setPhotoDescriptions(category, descriptions);
  }
  async uploadPriceList(ymlPath: string) {
    return this.media.uploadPriceList(ymlPath);
  }
  async createPublication(text: string, photoPaths: string[]) {
    return this.media.createPublication(text, photoPaths);
  }
  async createArticle(data: { title: string; content: string; photos: string[] }) {
    return this.media.createArticle(data);
  }
  async createEvent(event: { title: string; description: string; photoPath?: string }) {
    return this.media.createEvent(event);
  }
  async createPromotion(promo: { title: string; description: string; photoPath?: string }) {
    return this.media.createPromotion(promo);
  }

  // ───────────────────── ReviewsClient ─────────────────────

  async extractReviews() {
    return this.reviews.extractReviews();
  }
  async extractFastComments(reviewId: string | number) {
    return this.reviews.extractFastComments(this.toReviewIndex(reviewId));
  }
  /**
   * Accepts either a string reviewId (legacy: "review-0-123456") or a numeric reviewIndex.
   * The new ReviewsClient API is index-based; we coerce for back-compat with the
   * old monolith signature.
   */
  private toReviewIndex(reviewId: string | number): number {
    if (typeof reviewId === 'number') return reviewId;
    const m = String(reviewId).match(/^review-(\d+)/);
    return m ? parseInt(m[1], 10) : 0;
  }

  async postFastComment(reviewId: string | number, commentIndex: number = 0) {
    return this.reviews.postFastComment(this.toReviewIndex(reviewId), commentIndex);
  }
  async postReply(reviewId: string | number, text: string) {
    return this.reviews.postReply(this.toReviewIndex(reviewId), text);
  }
  async getReplyText(reviewId: string | number) {
    return this.reviews.getReplyText(this.toReviewIndex(reviewId));
  }
  async editReply(reviewId: string | number, newText: string) {
    return this.reviews.editReply(this.toReviewIndex(reviewId), newText);
  }
  async respondToReviews(options: { template?: string } = {}) {
    const template = options.template || 'Спасибо за отзыв! Будем рады видеть вас снова.';
    return this.reviews.respondToReviews(template);
  }

  // ───────────────────── StoriesClient ─────────────────────

  async navigateToStories() {
    return this.stories.navigateToStories();
  }
  async listStories() {
    return this.stories.listStories();
  }
  async addStory(name: string, photoPaths: string[], buttonText?: string, buttonLink?: string) {
    return this.stories.addStory(name, photoPaths, buttonText, buttonLink);
  }
  async updateStory(oldName: string, newName: string, photoPaths: string[]) {
    return this.stories.updateStory(oldName, newName, photoPaths);
  }
  async deleteStory(name: string) {
    return this.stories.deleteStory(name);
  }
  async updateDirectionStory(photoPaths: string[], buttonText?: string, buttonLink?: string) {
    return this.stories.updateDirectionStory(photoPaths, buttonText, buttonLink);
  }

  // ───────────────────── EmbedsClient ─────────────────────

  async extractPromoWidgets() {
    return this.embeds.extractPromoWidgets();
  }
  async extractMapEmbed() {
    return this.embeds.extractMapEmbed();
  }
}
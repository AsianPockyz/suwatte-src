import {
  type Chapter,
  type ChapterPage,
  type Content,
  ContentRating,
  ContentStatus,
  ContentType,
  type Credit,
  type Item,
  type ItemCollection,
  NetworkClientBuilder,
  type NetworkRequest,
  type NetworkResponse,
  type PagedItemList,
  ReadingMode,
  type Tag,
  type TagSection,
  type WebLink,
} from "@suwatte/toolchain";
import {
  ADULT_GENRES_SET,
  ALL_CONTENT_RATINGS,
  BASE_URL,
  CHAPTER_ID_PREFIX_REGEX,
  CHAPTERS_ENDPOINT_BASE,
  CLOUDFLARE_FALLBACK_URL,
  DEFAULT_ENABLED_FORMATS,
  DEFAULT_PAGE_SIZE,
  FALLBACK_COVER_URL,
  FORMAT_TO_ORIGIN,
  getApiHeadersForMode,
  getImageHeadersForMode,
  MANGA_ENDPOINT_BASE,
  MANGA_URL_REGEX,
  NSFW_RATINGS_SET,
  ORIGIN_TO_FORMAT,
  RATE_LIMIT_PER_SECOND,
  SEARCH_ENDPOINT,
  SECTION_ENDPOINT_BASE,
  UPLOADS_ENDPOINT_BASE,
} from "./constants.js";
import {
  getChapterCacheBufferDurationMs,
  getConnectionBrowsingMode,
  getUserPreferences,
  normalizeFormatToken,
  registerPreferencesInvalidationListener,
} from "./preferences.js";
import type {
  CompiledFilterContext,
  MangaDotChapterImagesResponse,
  MangaDotChapterItem,
  MangaDotDetail,
  MangaDotDetailResponse,
  MangaDotExploreParams,
  MangaDotSearchResponse,
  MangaDotSectionResponse,
  MangaDotSummary,
  MangaDotUserPreferences,
  SeriesDetailsResult,
} from "./types.js";

const DEFAULT_SYNOPSIS_FALLBACK = "No synopsis available for this title.";
const DETAIL_CACHE_TTL_MS = 10_000;
const DETAIL_CACHE_MAX_ENTRIES = 10;
const PAGE_CACHE_MAX_ENTRIES = 32;

const filterContextCacheStandard = new WeakMap<
  MangaDotUserPreferences,
  CompiledFilterContext
>();
const filterContextCacheNsfwOverride = new WeakMap<
  MangaDotUserPreferences,
  CompiledFilterContext
>();

function buildLowerSet(rawList: readonly string[] | undefined): Set<string> {
  const set = new Set<string>();
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return set;
  }
  for (let i = 0, len = rawList.length; i < len; i++) {
    const raw = rawList[i];
    if (raw === undefined || raw === null) continue;
    const trimmed = String(raw).trim().toLowerCase();
    if (trimmed.length > 0) {
      set.add(trimmed);
    }
  }
  return set;
}

/**
 * Compiles and memoizes O(1) Set lookup structures for a given preference snapshot.
 */
export function compileFilterContext(
  prefs: MangaDotUserPreferences,
  allowNsfwOverride = false
): CompiledFilterContext {
  const cache = allowNsfwOverride
    ? filterContextCacheNsfwOverride
    : filterContextCacheStandard;

  const existing = cache.get(prefs);
  if (existing) {
    return existing;
  }

  const allowedRatingsSet = new Set<string>(
    allowNsfwOverride
      ? ALL_CONTENT_RATINGS
      : Array.isArray(prefs.contentRatings) && prefs.contentRatings.length > 0
        ? prefs.contentRatings.map((r) => r.trim().toLowerCase())
        : ["safe", "suggestive"]
  );

  let allowsNsfw = allowNsfwOverride;
  if (!allowsNsfw) {
    for (const r of allowedRatingsSet) {
      if (NSFW_RATINGS_SET.has(r)) {
        allowsNsfw = true;
        break;
      }
    }
  }

  const excludedGenreSet = buildLowerSet(prefs.excludedGenres);
  const excludedTagSet = buildLowerSet(prefs.excludedTags);

  const rawFormats =
    Array.isArray(prefs.enabledFormats) && prefs.enabledFormats.length > 0
      ? prefs.enabledFormats
      : DEFAULT_ENABLED_FORMATS;

  const allowedFormatsSet = new Set<string>();
  for (let i = 0, len = rawFormats.length; i < len; i++) {
    const rawFmt = rawFormats[i];
    const canonical = rawFmt ? normalizeFormatToken(rawFmt) : null;
    if (canonical) {
      allowedFormatsSet.add(canonical);
    }
  }

  const compiled: CompiledFilterContext = {
    allowedRatingsSet,
    allowsNsfw,
    excludedGenreSet,
    excludedTagSet,
    allowedFormatsSet,
  };

  cache.set(prefs, compiled);
  return compiled;
}

function resolveItemFormatFromOrigin(origin?: string | null): string | null {
  if (!origin) return null;
  const upper = origin.trim().toUpperCase();
  return ORIGIN_TO_FORMAT[upper] ?? normalizeFormatToken(origin);
}

/**
 * Evaluates a summary item against memoized O(1) Set filters with early exits.
 */
export function isSeriesAllowedWithContext(
  series: MangaDotSummary,
  ctx: CompiledFilterContext,
  explicitOriginSet?: ReadonlySet<string> | null
): boolean {
  // 1. Content rating / adult early exit
  const rawRating = series.content_rating
    ? series.content_rating.trim().toLowerCase()
    : null;
  if (rawRating) {
    const mapped = rawRating === "adult" ? "pornographic" : rawRating;
    if (!ctx.allowedRatingsSet.has(mapped)) {
      return false;
    }
  } else if (!ctx.allowsNsfw && series.is_adult === true) {
    return false;
  }

  if (!ctx.allowsNsfw && Array.isArray(series.genres)) {
    for (let i = 0, len = series.genres.length; i < len; i++) {
      const g = series.genres[i];
      if (g && ADULT_GENRES_SET.has(g.trim().toLowerCase())) {
        return false;
      }
    }
  }

  // 2. Excluded genres check (O(1) Set lookup)
  if (ctx.excludedGenreSet.size > 0 && Array.isArray(series.genres)) {
    for (let i = 0, len = series.genres.length; i < len; i++) {
      const g = series.genres[i];
      if (g && ctx.excludedGenreSet.has(g.trim().toLowerCase())) {
        return false;
      }
    }
  }

  // 3. Enabled formats / origin check (O(1) Set lookup)
  if (explicitOriginSet && explicitOriginSet.size > 0 && series.country_of_origin) {
    if (!explicitOriginSet.has(series.country_of_origin.trim().toUpperCase())) {
      return false;
    }
  } else if (ctx.allowedFormatsSet.size > 0 && series.country_of_origin) {
    const fmt = resolveItemFormatFromOrigin(series.country_of_origin);
    if (fmt && !ctx.allowedFormatsSet.has(fmt)) {
      return false;
    }
  }

  return true;
}

const CHALLENGE_BODY_MARKERS = [
  "cf-browser-verification",
  "/cdn-cgi/challenge-platform/",
  "Just a moment...",
  "Attention Required! | Cloudflare",
] as const;

function hasChallengeMarkers(body: unknown): boolean {
  return (
    typeof body === "string" &&
    CHALLENGE_BODY_MARKERS.some((marker) => body.includes(marker))
  );
}

function getHeader(
  headers: Record<string, string> | undefined,
  name: string
): string {
  if (!headers) return "";
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === name) return String(headers[key] ?? "");
  }
  return "";
}

function isCloudflareBlocked(response: NetworkResponse): boolean {
  if (
    response.status !== 403 &&
    response.status !== 503 &&
    response.status !== 429
  ) {
    return false;
  }
  if (
    getHeader(response.headers, "cf-mitigated")
      .toLowerCase()
      .includes("challenge")
  ) {
    return true;
  }
  return (
    (response.status === 403 || response.status === 503) &&
    hasChallengeMarkers(response.data)
  );
}

const CLOUDFLARE_HTTP_STATUS_REGEX =
  /\b(?:http|status(?:\s+code)?)\s*[:=]?\s*(?:403|503)\b/i;

function isCloudflareErrorMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("cloudflare") ||
    lower.includes("cf-mitigated") ||
    hasChallengeMarkers(message) ||
    CLOUDFLARE_HTTP_STATUS_REGEX.test(message)
  );
}

const PERCENT_ESCAPE_TOKEN_REGEX = /(%[0-9A-Fa-f]{2})/g;
const CONTROL_CHAR_REGEX = /[\u0000-\u001f\u007f]/;
const EXPLICIT_SCHEME_REGEX = /^[a-z][a-z0-9+.-]*:/i;

function encodeUnescapedSegment(segment: string): string {
  if (!segment) return "";
  const barePercentParts = segment.split("%");
  for (let i = 0; i < barePercentParts.length; i++) {
    barePercentParts[i] = encodeURI(barePercentParts[i] ?? "")
      .replace(/\[/g, "%5B")
      .replace(/\]/g, "%5D");
  }
  return barePercentParts.join("%25");
}

/**
 * Safely encodes a URL for JSC URLSession without double-encoding `%XX` escapes.
 */
export function safeEncodeUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  const parts = trimmed.split(PERCENT_ESCAPE_TOKEN_REGEX);
  let out = "";
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] ?? "";
    if (!part) continue;
    out += i % 2 === 1 ? part : encodeUnescapedSegment(part);
  }
  return out;
}

function hasValidHttpsHost(url: string): boolean {
  const authorityMatch = /^https:\/\/([^/?#\s]+)(?:[/?#]|$)/i.exec(url);
  const authority = authorityMatch?.[1];
  if (!authority || authority.includes("@")) {
    return false;
  }
  const host = authority.replace(/:\d+$/, "");
  if (!host) {
    return false;
  }
  return (
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host) ||
    /^(?:\d{1,3}\.){3}\d{1,3}$/.test(host)
  );
}

/**
 * Resolves relative `/uploads/...` or `/chapters/...` paths and validates HTTPS URLs.
 */
export function resolveImageUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHAR_REGEX.test(trimmed)) return null;

  let candidate = trimmed;
  if (candidate.startsWith("//")) {
    candidate = `https:${candidate}`;
  } else if (EXPLICIT_SCHEME_REGEX.test(candidate)) {
    if (!/^https?:/i.test(candidate)) {
      return null;
    }
    candidate = candidate.replace(/^http:\/\//i, "https://");
  } else if (candidate.startsWith("/")) {
    candidate = `${BASE_URL}${candidate}`;
  } else {
    candidate = `${BASE_URL}/${candidate}`;
  }

  const encoded = safeEncodeUrl(candidate);
  if (!encoded.startsWith("https://") || !hasValidHttpsHost(encoded)) {
    return null;
  }
  return encoded;
}

/**
 * Extracts numeric MangaDotNet series ID from a raw ID, path, or full URL.
 */
export function extractMangaId(input: string): string {
  const trimmed = (input ?? "").trim();
  if (!trimmed) {
    throw new Error("Empty MangaDotNet series identifier");
  }

  if (/^\d+$/.test(trimmed)) {
    return trimmed;
  }

  const urlMatch = MANGA_URL_REGEX.exec(trimmed);
  if (urlMatch?.[1]) {
    return urlMatch[1];
  }

  const pathMatch = /(?:^|\/)(?:manga|series)\/(\d+)(?:\/|[?#]|$)/i.exec(
    trimmed
  );
  if (pathMatch?.[1]) {
    return pathMatch[1];
  }

  throw new Error(`Invalid MangaDotNet series identifier: ${trimmed}`);
}

export function parseChapterId(chapterId: string): {
  source: "user" | "scraper" | "auto";
  id: string;
} {
  const trimmed = (chapterId ?? "").trim();
  const prefixed = CHAPTER_ID_PREFIX_REGEX.exec(trimmed);
  if (prefixed?.[1] && prefixed[2]) {
    const src = prefixed[1].toLowerCase() === "scraper" ? "scraper" : "user";
    return { source: src, id: prefixed[2] };
  }
  if (/^\d+$/.test(trimmed)) {
    return { source: "auto", id: trimmed };
  }
  const urlMatch = /\/chapter\/(\d+)(?:.*source=(user|scraper))?/i.exec(
    trimmed
  );
  if (urlMatch?.[1]) {
    const src =
      urlMatch[2]?.toLowerCase() === "user"
        ? "user"
        : urlMatch[2]?.toLowerCase() === "scraper"
          ? "scraper"
          : "auto";
    return { source: src, id: urlMatch[1] };
  }
  return { source: "auto", id: encodeURIComponent(trimmed) };
}

/**
 * Normalizes PostgreSQL timestamps (e.g. `"2026-12-11 14:47:54.515967+00"`)
 * into strict ISO-8601 strings safe for JavaScriptCore's `Date` parser.
 */
export function parseTimestamp(raw: unknown): Date | undefined {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0) return undefined;
    const ms = raw < 10_000_000_000 ? raw * 1000 : raw;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? undefined : d;
  }
  if (typeof raw !== "string") return undefined;
  let normalized = raw.trim();
  if (!normalized) return undefined;

  // Replace space separator with T
  normalized = normalized.replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})/, "$1T$2");
  // Truncate sub-millisecond digits (.515967 -> .515) for JSC compatibility
  normalized = normalized.replace(/(\.\d{3})\d+/, "$1");
  // Expand 2-digit offset (+00 -> +00:00, -05 -> -05:00)
  normalized = normalized.replace(/([+-]\d{2})$/, "$1:00");

  const ms = Date.parse(normalized);
  if (!Number.isFinite(ms) || Number.isNaN(ms) || ms <= 0) {
    return undefined;
  }
  return new Date(ms);
}

/**
 * Parses author/artist fields that MangaDotNet returns either as string[] or JSON-encoded array strings.
 */
export function parseStringArrayField(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    const out: string[] = [];
    for (let i = 0, len = raw.length; i < len; i++) {
      const s = String(raw[i] ?? "").trim();
      if (s.length > 0 && !out.includes(s)) {
        out.push(s);
      }
    }
    return out;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parseStringArrayField(parsed);
        }
      } catch {
        // Fallback to plain string handling
      }
    }
    return [trimmed];
  }
  return [];
}

function mapStatus(raw?: string | null): ContentStatus | undefined {
  if (!raw) return undefined;
  switch (raw.trim().toLowerCase()) {
    case "ongoing":
      return ContentStatus.ONGOING;
    case "completed":
    case "complete":
      return ContentStatus.COMPLETED;
    case "hiatus":
      return ContentStatus.HIATUS;
    case "cancelled":
    case "canceled":
      return ContentStatus.CANCELLED;
    default:
      return undefined;
  }
}

function mapContentRating(
  rawRating?: string | null,
  isAdult?: boolean | null
): ContentRating {
  if (rawRating) {
    switch (rawRating.trim().toLowerCase()) {
      case "pornographic":
      case "adult":
      case "nsfw":
      case "erotica":
        return ContentRating.MATURE;
      case "suggestive":
        return ContentRating.SUGGESTIVE;
      case "safe":
      default:
        return isAdult ? ContentRating.MATURE : ContentRating.EVERYONE;
    }
  }
  return isAdult ? ContentRating.MATURE : ContentRating.EVERYONE;
}

function mapSummaryRating(summary: MangaDotSummary): ContentRating {
  if (summary.content_rating || summary.is_adult !== undefined) {
    const base = mapContentRating(summary.content_rating, summary.is_adult);
    if (base !== ContentRating.EVERYONE) {
      return base;
    }
  }
  if (Array.isArray(summary.genres)) {
    for (let i = 0, len = summary.genres.length; i < len; i++) {
      const g = summary.genres[i]?.trim().toLowerCase();
      if (!g) continue;
      if (ADULT_GENRES_SET.has(g)) {
        return ContentRating.MATURE;
      }
      if (g === "ecchi") {
        return ContentRating.SUGGESTIVE;
      }
    }
  }
  return ContentRating.EVERYONE;
}

function mapContentTypeFromOrigin(origin?: string | null): ContentType {
  const fmt = resolveItemFormatFromOrigin(origin);
  switch (fmt) {
    case "Manhwa":
      return ContentType.MANHWA;
    case "Manhua":
      return ContentType.MANHUA;
    case "OEL":
      return ContentType.COMIC;
    case "Manga":
    default:
      return ContentType.MANGA;
  }
}

function mapSummaryToItem(summary: MangaDotSummary): Item {
  const id = String(summary.id);
  const coverImage = resolveImageUrl(summary.photo) ?? FALLBACK_COVER_URL;

  const badgeParts: string[] = [];
  const fmt = resolveItemFormatFromOrigin(summary.country_of_origin);
  if (fmt) {
    badgeParts.push(fmt);
  }
  if (
    summary.latest_chapter_number !== undefined &&
    summary.latest_chapter_number !== null &&
    String(summary.latest_chapter_number).trim() !== ""
  ) {
    badgeParts.push(`Ch. ${summary.latest_chapter_number}`);
  } else if (
    typeof summary.chapter_count === "number" &&
    summary.chapter_count > 0
  ) {
    badgeParts.push(`${summary.chapter_count} ch`);
  }

  return {
    id,
    title: summary.title || `Series #${id}`,
    coverImage,
    rating: mapSummaryRating(summary),
    ...(badgeParts.length > 0 ? { subtitle: badgeParts.join(" · ") } : {}),
    webUrl: `${BASE_URL}/manga/${id}`,
  };
}

function parseJsonBody<T>(response: NetworkResponse, url: string): T {
  const raw = response.data;
  if (typeof raw === "object" && raw !== null) {
    return raw as T;
  }
  if (typeof raw !== "string" || raw.trim().length === 0) {
    throw new Error(`Empty response from ${url} (HTTP ${response.status})`);
  }
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid JSON from ${url}: ${msg}`);
  }
}

function getChapterScanlatorName(ch: MangaDotChapterItem): string {
  if (Array.isArray(ch.groups) && ch.groups.length > 0) {
    const names = ch.groups
      .map((g) => g?.name?.trim())
      .filter((n): n is string => Boolean(n));
    if (names.length > 0) {
      return names.join(", ");
    }
  }
  if (ch.group_name && ch.group_name.trim()) {
    return ch.group_name.trim();
  }
  if (ch.scanlator_name && ch.scanlator_name.trim()) {
    return ch.scanlator_name.trim();
  }
  if (ch.uploader_username && ch.uploader_username.trim()) {
    return ch.uploader_username.trim();
  }
  return ch.source === "scraper" ? "MangaDot Mirror" : "Community";
}

function getWhitelistPriority(
  scanlatorName: string,
  whitelist: readonly string[]
): number {
  if (whitelist.length === 0) return Number.MAX_SAFE_INTEGER;
  const lower = scanlatorName.toLowerCase();
  for (let i = 0; i < whitelist.length; i++) {
    const target = whitelist[i]?.trim().toLowerCase();
    if (target && (lower === target || lower.includes(target))) {
      return i;
    }
  }
  return Number.MAX_SAFE_INTEGER;
}

export class MangaDotApiClient {
  private readonly client = new NetworkClientBuilder()
    .setRateLimit(RATE_LIMIT_PER_SECOND, 1)
    .build();

  private readonly detailCache = new Map<
    string,
    { value: SeriesDetailsResult; expiresAt: number }
  >();

  private readonly chapterPageCache = new Map<
    string,
    { pages: ChapterPage[]; expiresAt: number }
  >();

  private readonly unsubscribeInvalidation: () => void;

  constructor() {
    this.unsubscribeInvalidation = registerPreferencesInvalidationListener(
      () => {
        this.chapterPageCache.clear();
        this.detailCache.clear();
      }
    );
  }

  public dispose(): void {
    this.unsubscribeInvalidation();
  }

  async configureImageRequest(
    requestOrUrl: NetworkRequest | string
  ): Promise<NetworkRequest> {
    const mode = await getConnectionBrowsingMode();
    const headers = getImageHeadersForMode(mode);
    if (typeof requestOrUrl === "string") {
      return {
        url: requestOrUrl,
        headers,
      };
    }
    return {
      ...requestOrUrl,
      headers: {
        ...headers,
        ...(requestOrUrl.headers ?? {}),
      },
    };
  }

  private async requestJson<T>(
    url: string,
    params?: Record<string, string | number>
  ): Promise<{ status: number; data: T }> {
    const mode = await getConnectionBrowsingMode();
    const headers = getApiHeadersForMode(mode);

    let response: NetworkResponse;
    try {
      response = await this.client.get(url, {
        headers,
        ...(params ? { params } : {}),
      });
    } catch (error) {
      if (error instanceof CloudflareError) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      if (isCloudflareErrorMessage(message)) {
        throw new CloudflareError(CLOUDFLARE_FALLBACK_URL);
      }
      throw error;
    }

    if (isCloudflareBlocked(response)) {
      throw new CloudflareError(CLOUDFLARE_FALLBACK_URL);
    }

    if (response.status >= 400) {
      throw new Error(`HTTP ${response.status} from ${url}`);
    }

    const data = parseJsonBody<T>(response, url);
    return { status: response.status, data };
  }

  private getAllowedOriginsParam(
    prefs: MangaDotUserPreferences
  ): string | undefined {
    const rawFormats =
      Array.isArray(prefs.enabledFormats) && prefs.enabledFormats.length > 0
        ? prefs.enabledFormats
        : DEFAULT_ENABLED_FORMATS;
    if (rawFormats.length >= DEFAULT_ENABLED_FORMATS.length) {
      return undefined;
    }
    const origins: string[] = [];
    for (let i = 0; i < rawFormats.length; i++) {
      const origin = FORMAT_TO_ORIGIN[rawFormats[i] ?? ""];
      if (origin && !origins.includes(origin)) {
        origins.push(origin);
      }
    }
    return origins.length > 0 ? origins.join(",") : undefined;
  }

  /**
   * Fetches one of MangaDotNet's paginated section endpoints:
   * `most-tracked`, `latest-updates`, `top-rated`, or `recently-added`.
   */
  async fetchSection(
    section:
      | "most-tracked"
      | "latest-updates"
      | "top-rated"
      | "recently-added",
    page = 1,
    limit = DEFAULT_PAGE_SIZE,
    preloadedPrefs?: MangaDotUserPreferences
  ): Promise<PagedItemList> {
    const prefs = preloadedPrefs ?? (await getUserPreferences());
    const ctx = compileFilterContext(prefs, false);

    const queryParams: Record<string, string | number> = {
      page: Math.max(1, Math.trunc(page)),
      limit: Math.max(1, Math.min(60, Math.trunc(limit))),
    };

    if (ctx.allowsNsfw) {
      queryParams.adult = "both";
    }

    const originParam = this.getAllowedOriginsParam(prefs);
    if (originParam) {
      queryParams.origin = originParam;
    }

    const url = `${SECTION_ENDPOINT_BASE}/${section}`;
    const { data } = await this.requestJson<MangaDotSectionResponse>(
      url,
      queryParams
    );

    const list = Array.isArray(data?.manga_list) ? data.manga_list : [];
    const items: Item[] = [];
    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      if (entry && isSeriesAllowedWithContext(entry, ctx)) {
        items.push(mapSummaryToItem(entry));
      }
    }

    const currentPage = data?.pagination?.current_page ?? queryParams.page;
    const totalPages = data?.pagination?.total_pages;
    const hasMore =
      Boolean(data?.pagination?.next_cursor) ||
      (typeof totalPages === "number" && Number(currentPage) < totalPages);

    return {
      items,
      isLastPage: !hasMore && list.length < Number(queryParams.limit),
    };
  }

  /**
   * Executes search or directory browsing against `/api/search` (or `/api/manga/section/*` for section feeds).
   */
  async fetchExplore(
    params: MangaDotExploreParams,
    preloadedPrefs?: MangaDotUserPreferences
  ): Promise<PagedItemList> {
    const prefs = preloadedPrefs ?? (await getUserPreferences());
    const page = Math.max(1, Math.trunc(params.page ?? 1));
    const limit = Math.max(
      1,
      Math.min(60, Math.trunc(params.limit ?? DEFAULT_PAGE_SIZE))
    );

    const hasExplicitSearchFilters = Boolean(
      params.query ||
        params.genres ||
        params.tags ||
        params.origin ||
        params.status ||
        params.longstripOnly ||
        params.includeNsfw ||
        params.sortBy
    );

    if (!hasExplicitSearchFilters) {
      switch (params.mode) {
        case "most_tracked":
          return this.fetchSection("most-tracked", page, limit, prefs);
        case "latest_updates":
          return this.fetchSection("latest-updates", page, limit, prefs);
        case "top_rated":
          return this.fetchSection("top-rated", page, limit, prefs);
        case "recently_added":
          return this.fetchSection("recently-added", page, limit, prefs);
        default:
          break;
      }
    }

    const ctx = compileFilterContext(prefs, params.includeNsfw === true);
    const queryParams: Record<string, string | number> = {
      page,
      limit,
      lang: "en",
    };

    if (params.query) {
      queryParams.search = params.query;
    }

    let sortBy = params.sortBy;
    if (!sortBy) {
      switch (params.mode) {
        case "most_tracked":
          sortBy = "tracked";
          break;
        case "top_rated":
          sortBy = "rating";
          break;
        case "most_viewed":
          sortBy = "views";
          break;
        case "latest_updates":
        case "recently_added":
          sortBy = "latest";
          break;
        default:
          sortBy = params.query ? "relevance" : "latest";
          break;
      }
    }
    queryParams.sortBy = sortBy;

    const defaultAsc = sortBy === "alphabetical";
    const sortAsc =
      params.sortAscending !== undefined ? params.sortAscending : defaultAsc;
    queryParams.sortOrder = sortAsc ? "asc" : "desc";

    // Genres (tri-state include/exclude + user's global excludedGenres)
    const genreTokens: string[] = [];
    const seenGenreTokens = new Set<string>();
    const addGenreToken = (token: string) => {
      const key = token.toLowerCase();
      if (!seenGenreTokens.has(key)) {
        seenGenreTokens.add(key);
        genreTokens.push(token);
      }
    };
    if (params.genres?.include) {
      for (const g of params.genres.include) addGenreToken(g);
    }
    if (params.genres?.exclude) {
      for (const g of params.genres.exclude) addGenreToken(`-${g}`);
    }
    if (prefs.excludedGenres.length > 0) {
      for (const g of prefs.excludedGenres) addGenreToken(`-${g}`);
    }
    if (genreTokens.length > 0) {
      queryParams.genres = genreTokens.join(",");
    }

    // Tags (tri-state include/exclude + user's global excludedTags)
    const tagTokens: string[] = [];
    const seenTagTokens = new Set<string>();
    const addTagToken = (token: string) => {
      const key = token.toLowerCase();
      if (!seenTagTokens.has(key)) {
        seenTagTokens.add(key);
        tagTokens.push(token);
      }
    };
    if (params.tags?.include) {
      for (const t of params.tags.include) addTagToken(t);
    }
    if (params.tags?.exclude) {
      for (const t of params.tags.exclude) addTagToken(`-${t}`);
    }
    if (prefs.excludedTags.length > 0) {
      for (const t of prefs.excludedTags) addTagToken(`-${t}`);
    }
    if (tagTokens.length > 0) {
      queryParams.tags = tagTokens.join(",");
    }

    // Origin / Format
    let explicitOriginSet: Set<string> | null = null;
    if (params.origin) {
      queryParams.origin = params.origin;
      explicitOriginSet = new Set(
        params.origin
          .split(",")
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean)
      );
    } else {
      const originParam = this.getAllowedOriginsParam(prefs);
      if (originParam) {
        queryParams.origin = originParam;
      }
    }

    if (params.status) {
      queryParams.status = params.status;
    }

    if (params.longstripOnly) {
      queryParams.format = "longstrip";
    }

    if (!ctx.allowsNsfw) {
      queryParams.hide_adult = "1";
      if (
        ctx.allowedRatingsSet.size > 0 &&
        ctx.allowedRatingsSet.size < 2
      ) {
        queryParams.content_rating = Array.from(ctx.allowedRatingsSet).join(",");
      }
    } else if (
      ctx.allowedRatingsSet.size > 0 &&
      ctx.allowedRatingsSet.size < ALL_CONTENT_RATINGS.length
    ) {
      queryParams.content_rating = Array.from(ctx.allowedRatingsSet).join(",");
    }

    const { data } = await this.requestJson<MangaDotSearchResponse>(
      SEARCH_ENDPOINT,
      queryParams
    );

    const list = Array.isArray(data?.manga_list) ? data.manga_list : [];
    const items: Item[] = [];
    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      if (entry && isSeriesAllowedWithContext(entry, ctx, explicitOriginSet)) {
        items.push(mapSummaryToItem(entry));
      }
    }

    const currentPage = data?.pagination?.current_page ?? page;
    const totalPages = data?.pagination?.total_pages;
    const hasMore =
      Boolean(data?.pagination?.next_cursor) ||
      (typeof totalPages === "number" && Number(currentPage) < totalPages);

    return {
      items,
      isLastPage: !hasMore && list.length < limit,
    };
  }

  /**
   * Fetches full series metadata from `/api/manga/{id}` and maps to Suwatte `Content`.
   */
  async fetchSeriesDetails(contentId: string): Promise<SeriesDetailsResult> {
    const mangaId = extractMangaId(contentId);
    const now = Date.now();
    const cached = this.detailCache.get(mangaId);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }

    const url = `${MANGA_ENDPOINT_BASE}/${encodeURIComponent(mangaId)}`;
    const { data } = await this.requestJson<MangaDotDetailResponse>(url);
    const raw: MangaDotDetail | null =
      data?.manga ?? (data && "id" in data ? (data as unknown as MangaDotDetail) : null);

    if (!raw || raw.id === undefined || raw.id === null) {
      throw new Error(`Series not found for ID: ${mangaId}`);
    }

    const resolvedId = String(raw.id);
    const title = raw.title?.trim() || `Series #${resolvedId}`;
    const cover = resolveImageUrl(raw.photo) ?? FALLBACK_COVER_URL;

    const additionalTitles: string[] = [];
    const seenTitles = new Set<string>([title.toLowerCase()]);
    const addAlt = (candidate?: string | null) => {
      const trimmed = candidate?.trim();
      if (trimmed && !seenTitles.has(trimmed.toLowerCase())) {
        seenTitles.add(trimmed.toLowerCase());
        additionalTitles.push(trimmed);
      }
    };
    addAlt(raw.title_romanized);
    addAlt(raw.title_native);
    if (Array.isArray(raw.alt_titles)) {
      for (const alt of raw.alt_titles) {
        addAlt(alt);
      }
    }

    const authors = parseStringArrayField(raw.authors);
    const artists = parseStringArrayField(raw.artists);
    const credits: Credit[] = [];
    for (const name of authors) {
      credits.push({ name, role: "Author" });
    }
    for (const name of artists) {
      credits.push({ name, role: "Artist" });
    }

    const genreTags: Tag[] = [];
    const seenGenres = new Set<string>();
    if (Array.isArray(raw.genres)) {
      for (const g of raw.genres) {
        const trimmed = g?.trim();
        if (trimmed && !seenGenres.has(trimmed.toLowerCase())) {
          seenGenres.add(trimmed.toLowerCase());
          genreTags.push({
            id: trimmed,
            title: trimmed,
            rating: ADULT_GENRES_SET.has(trimmed.toLowerCase())
              ? ContentRating.MATURE
              : ContentRating.EVERYONE,
          });
        }
      }
    }

    const themeTags: Tag[] = [];
    const seenThemes = new Set<string>();
    if (Array.isArray(raw.tags)) {
      for (const entry of raw.tags) {
        if (typeof entry === "string") {
          const trimmed = entry.trim();
          if (trimmed && !seenThemes.has(trimmed.toLowerCase())) {
            seenThemes.add(trimmed.toLowerCase());
            themeTags.push({
              id: trimmed,
              title: trimmed,
              rating: ContentRating.EVERYONE,
            });
          }
        } else if (entry && "tags" in entry && Array.isArray(entry.tags)) {
          for (const item of entry.tags) {
            const trimmed = item?.name?.trim();
            if (trimmed && !seenThemes.has(trimmed.toLowerCase())) {
              seenThemes.add(trimmed.toLowerCase());
              themeTags.push({
                id: trimmed,
                title: trimmed,
                rating:
                  item.is_adult || entry.is_adult
                    ? ContentRating.MATURE
                    : ContentRating.EVERYONE,
              });
            }
          }
        } else if (entry && "name" in entry && typeof entry.name === "string") {
          const trimmed = entry.name.trim();
          if (trimmed && !seenThemes.has(trimmed.toLowerCase())) {
            seenThemes.add(trimmed.toLowerCase());
            themeTags.push({
              id: trimmed,
              title: trimmed,
              rating: entry.is_adult
                ? ContentRating.MATURE
                : ContentRating.EVERYONE,
            });
          }
        }
      }
    }

    const properties: TagSection[] = [];
    if (genreTags.length > 0) {
      properties.push({ id: "genres", title: "Genres", tags: genreTags });
    }
    if (themeTags.length > 0) {
      properties.push({ id: "tags", title: "Tags", tags: themeTags });
    }

    const originFmt = resolveItemFormatFromOrigin(raw.country_of_origin);
    const isWebtoon =
      raw.is_longstrip === true ||
      originFmt === "Manhwa" ||
      originFmt === "Manhua";

    const additionalDetails: Record<string, string> = {};
    if (originFmt) {
      additionalDetails.Format = originFmt;
    }
    if (raw.status) {
      additionalDetails.Status = raw.status;
    }
    if (typeof raw.year === "number" && raw.year > 1900) {
      additionalDetails.Released = String(raw.year);
    }
    if (typeof raw.avg_rating === "number" && raw.avg_rating > 0) {
      additionalDetails.Score = `${raw.avg_rating.toFixed(1)} / 10`;
    }

    const webUrl = `${BASE_URL}/manga/${resolvedId}`;
    const links: WebLink[] = [
      { title: "Read on MangaDotNet", url: webUrl },
    ];

    const content: Content = {
      title,
      ...(additionalTitles.length > 0 ? { additionalTitles } : {}),
      coverImage: cover,
      summary: raw.description?.trim() || DEFAULT_SYNOPSIS_FALLBACK,
      status: mapStatus(raw.status),
      contentType: mapContentTypeFromOrigin(raw.country_of_origin),
      readingMode: isWebtoon
        ? ReadingMode.VERTICAL
        : ReadingMode.PAGED_MANGA,
      rating: mapContentRating(raw.content_rating, raw.is_adult),
      ...(credits.length > 0 ? { credits } : {}),
      ...(genreTags.length > 0 ? { genres: genreTags } : {}),
      ...(properties.length > 0 ? { properties } : {}),
      ...(Object.keys(additionalDetails).length > 0
        ? { additionalDetails }
        : {}),
      webUrl,
      links,
    };

    const result: SeriesDetailsResult = { content, raw };
    if (this.detailCache.size >= DETAIL_CACHE_MAX_ENTRIES) {
      const oldestKey = this.detailCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.detailCache.delete(oldestKey);
      }
    }
    this.detailCache.set(mangaId, {
      value: result,
      expiresAt: now + DETAIL_CACHE_TTL_MS,
    });

    return result;
  }

  /**
   * Fetches chapters from `/api/manga/{id}/chapters/list?lang=en`, with optional deduplication
   * and scanlator whitelist prioritization.
   */
  async fetchChapters(contentId: string): Promise<Chapter[]> {
    const mangaId = extractMangaId(contentId);
    const prefs = await getUserPreferences();
    const listUrl = `${MANGA_ENDPOINT_BASE}/${encodeURIComponent(mangaId)}/chapters/list`;

    const { data } = await this.requestJson<MangaDotChapterItem[]>(listUrl, {
      lang: "en",
    });

    let rawList = Array.isArray(data) ? data : [];
    if (rawList.length === 0) {
      try {
        const fallback = await this.requestJson<MangaDotChapterItem[]>(listUrl);
        if (Array.isArray(fallback.data) && fallback.data.length > 0) {
          rawList = fallback.data;
        }
      } catch {
        // Keep empty list
      }
    }

    if (rawList.length === 0) {
      return [];
    }

    const mapped = rawList
      .filter(
        (ch): ch is MangaDotChapterItem =>
          Boolean(ch) && ch.id !== undefined && ch.id !== null
      )
      .map((ch) => {
        const num = Number(ch.chapter_number);
        const number = Number.isFinite(num) ? num : 0;
        const volRaw =
          ch.volume_number !== undefined && ch.volume_number !== null
            ? Number(ch.volume_number)
            : NaN;
        const volume =
          Number.isFinite(volRaw) && volRaw > 0 ? volRaw : undefined;
        const scanlator = getChapterScanlatorName(ch);
        const sourcePrefix = ch.source === "scraper" ? "scraper" : "user";
        const id = `${sourcePrefix}:${ch.id}`;
        const date = parseTimestamp(ch.date_added);
        const cleanTitle = ch.chapter_title?.trim() || undefined;
        const language = ch.language?.trim() || "en";
        const webUrl = `${BASE_URL}/chapter/${ch.id}${sourcePrefix === "user" ? "?source=user" : ""}`;

        return {
          id,
          number,
          volume,
          title: cleanTitle,
          language,
          date,
          webUrl,
          scanlator,
          pageCount: typeof ch.page_count === "number" ? ch.page_count : 0,
          whitelistRank: getWhitelistPriority(
            scanlator,
            prefs.scanlatorWhitelist
          ),
          dateMs: date ? date.getTime() : 0,
          numericId: Number(ch.id) || 0,
        };
      });

    let selected = mapped;
    if (prefs.deduplicateChapters && mapped.length > 1) {
      const byNumber = new Map<string, (typeof mapped)[number]>();
      for (let i = 0; i < mapped.length; i++) {
        const item = mapped[i]!;
        const key = String(item.number);
        const existing = byNumber.get(key);
        if (!existing) {
          byNumber.set(key, item);
          continue;
        }
        // Lower whitelistRank wins -> higher pageCount -> newer date -> higher numericId
        const replace =
          item.whitelistRank < existing.whitelistRank ||
          (item.whitelistRank === existing.whitelistRank &&
            (item.pageCount > existing.pageCount ||
              (item.pageCount === existing.pageCount &&
                (item.dateMs > existing.dateMs ||
                  (item.dateMs === existing.dateMs &&
                    item.numericId > existing.numericId)))));
        if (replace) {
          byNumber.set(key, item);
        }
      }
      selected = Array.from(byNumber.values());
    }

    // Sort newest chapter first (descending by number, then date, then id)
    selected.sort((a, b) => {
      if (b.number !== a.number) return b.number - a.number;
      if (b.dateMs !== a.dateMs) return b.dateMs - a.dateMs;
      return b.numericId - a.numericId;
    });

    return selected.map((ch, idx) => ({
      id: ch.id,
      index: idx,
      number: ch.number,
      ...(ch.volume !== undefined ? { volume: ch.volume } : {}),
      ...(ch.title ? { title: ch.title } : {}),
      language: ch.language,
      ...(ch.date ? { date: ch.date } : {}),
      webUrl: ch.webUrl,
      ...(ch.scanlator
        ? {
            providers: [
              {
                id: ch.scanlator.toLowerCase(),
                name: ch.scanlator,
                links: [],
              },
            ],
          }
        : {}),
    }));
  }

  /**
   * Fetches ordered HTTPS chapter page URLs with bounded in-memory TTL caching.
   */
  async fetchChapterPages(
    contentId: string,
    chapterId: string
  ): Promise<ChapterPage[]> {
    const cleanContentId = (contentId ?? "").trim();
    const cleanChapterId = (chapterId ?? "").trim();
    if (!cleanChapterId) {
      throw new Error("Empty chapter identifier");
    }

    const cacheDurationMs = await getChapterCacheBufferDurationMs();
    const cacheKey = `${cleanContentId}:${cleanChapterId}`;
    const now = Date.now();

    if (cacheDurationMs > 0) {
      const cached = this.chapterPageCache.get(cacheKey);
      if (cached && cached.expiresAt > now) {
        return cached.pages.map((p) => ({ ...p }));
      }
      if (cached) {
        this.chapterPageCache.delete(cacheKey);
      }
    }

    const parsed = parseChapterId(cleanChapterId);
    let responseData: MangaDotChapterImagesResponse;

    if (parsed.source === "scraper") {
      const url = `${CHAPTERS_ENDPOINT_BASE}/${encodeURIComponent(parsed.id)}/images`;
      ({ data: responseData } =
        await this.requestJson<MangaDotChapterImagesResponse>(url));
    } else if (parsed.source === "user") {
      const url = `${UPLOADS_ENDPOINT_BASE}/${encodeURIComponent(parsed.id)}/images`;
      ({ data: responseData } =
        await this.requestJson<MangaDotChapterImagesResponse>(url));
    } else {
      const uploadsUrl = `${UPLOADS_ENDPOINT_BASE}/${encodeURIComponent(parsed.id)}/images`;
      try {
        ({ data: responseData } =
          await this.requestJson<MangaDotChapterImagesResponse>(uploadsUrl));
      } catch (err) {
        if (err instanceof CloudflareError) {
          throw err;
        }
        const fallbackUrl = `${CHAPTERS_ENDPOINT_BASE}/${encodeURIComponent(parsed.id)}/images`;
        ({ data: responseData } =
          await this.requestJson<MangaDotChapterImagesResponse>(fallbackUrl));
      }
    }

    const rawImages = Array.isArray(responseData?.images)
      ? responseData.images
      : [];
    const pages: ChapterPage[] = [];

    for (let i = 0; i < rawImages.length; i++) {
      const item = rawImages[i];
      const rawUrl = typeof item === "string" ? item : item?.url;
      const resolved = resolveImageUrl(rawUrl);
      if (resolved) {
        pages.push({ url: resolved });
      }
    }

    if (cacheDurationMs > 0 && pages.length > 0) {
      if (this.chapterPageCache.size >= PAGE_CACHE_MAX_ENTRIES) {
        const oldestKey = this.chapterPageCache.keys().next().value;
        if (oldestKey !== undefined) {
          this.chapterPageCache.delete(oldestKey);
        }
      }
      this.chapterPageCache.set(cacheKey, {
        pages: pages.map((p) => ({ ...p })),
        expiresAt: now + cacheDurationMs,
      });
    }

    return pages;
  }

  /**
   * Optional helper for ItemCollection construction if needed by callers.
   */
  createCollection(id: string, title: string, items: Item[]): ItemCollection {
    return { id, title, items };
  }
}

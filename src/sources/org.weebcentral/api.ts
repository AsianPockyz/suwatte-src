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
import * as cheerio from "cheerio";
import {
  ADULT_TAGS_SET,
  BASE_URL,
  CHAPTER_URL_REGEX,
  CHAPTERS_BASE_URL,
  CLOUDFLARE_FALLBACK_URL,
  DEFAULT_ENABLED_FORMATS,
  DEFAULT_PAGE_SIZE,
  FALLBACK_COVER_URL,
  getChapterCacheBufferMs,
  getImageHeadersForMode,
  getPageHeadersForMode,
  HOT_UPDATES_ENDPOINT,
  LATEST_UPDATES_ENDPOINT,
  RATE_LIMIT_PER_SECOND,
  REFERER_URL,
  SEARCH_DATA_ENDPOINT,
  SERIES_BASE_URL,
  SERIES_URL_REGEX,
  WEEBCENTRAL_TAGS,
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
  SeriesDetailsResult,
  WeebCentralExploreParams,
  WeebCentralRawChapter,
  WeebCentralSeriesDetail,
  WeebCentralSeriesSummary,
  WeebCentralUserPreferences,
} from "./types.js";

const DEFAULT_SYNOPSIS_FALLBACK = "No synopsis available for this title.";
const SERIES_CACHE_TTL_MS = 10_000;
const SERIES_CACHE_MAX_ENTRIES = 10;
const PAGE_CACHE_MAX_ENTRIES = 32;

const TAG_LOOKUP = new Map<string, string>(
  WEEBCENTRAL_TAGS.map((t) => [t.id.toLowerCase(), t.title])
);

const filterContextCacheStandard = new WeakMap<
  WeebCentralUserPreferences,
  CompiledFilterContext
>();
const filterContextCacheAdultOverride = new WeakMap<
  WeebCentralUserPreferences,
  CompiledFilterContext
>();

function buildExcludedTagSet(rawTags: readonly string[] | undefined): Set<string> {
  const set = new Set<string>();
  if (!Array.isArray(rawTags) || rawTags.length === 0) {
    return set;
  }
  for (let i = 0, len = rawTags.length; i < len; i++) {
    const raw = rawTags[i];
    if (raw === undefined || raw === null) continue;
    const trimmed = String(raw).trim();
    if (!trimmed) continue;
    set.add(trimmed.toLowerCase());
    const canonical = TAG_LOOKUP.get(trimmed.toLowerCase());
    if (canonical) {
      set.add(canonical.toLowerCase());
    }
  }
  return set;
}

/**
 * Compiles and memoizes O(1) Set lookup structures for a given preference snapshot.
 */
export function compileFilterContext(
  prefs: WeebCentralUserPreferences,
  allowAdultOverride = false
): CompiledFilterContext {
  const cache = allowAdultOverride
    ? filterContextCacheAdultOverride
    : filterContextCacheStandard;

  const existing = cache.get(prefs);
  if (existing) {
    return existing;
  }

  const excludedTagSet = buildExcludedTagSet(prefs.excludedTags);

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
    allowedFormatsSet,
    excludedTagSet,
    showAdult: allowAdultOverride ? true : Boolean(prefs.showAdult),
  };

  cache.set(prefs, compiled);
  return compiled;
}

export function isSeriesAllowedWithContext(
  series: WeebCentralSeriesSummary,
  ctx: CompiledFilterContext,
  explicitFormatSet?: ReadonlySet<string> | null
): boolean {
  // 1. Adult check (early exit)
  if (!ctx.showAdult) {
    if (series.isAdult === true) {
      return false;
    }
    if (Array.isArray(series.tags)) {
      for (let i = 0, len = series.tags.length; i < len; i++) {
        const tag = series.tags[i];
        if (tag && ADULT_TAGS_SET.has(tag.trim().toLowerCase())) {
          return false;
        }
      }
    }
  }

  // 2. Excluded tags check (O(1) Set lookup)
  if (ctx.excludedTagSet.size > 0 && Array.isArray(series.tags)) {
    for (let i = 0, len = series.tags.length; i < len; i++) {
      const tag = series.tags[i];
      if (tag && ctx.excludedTagSet.has(tag.trim().toLowerCase())) {
        return false;
      }
    }
  }

  // 3. Enabled formats check (O(1) Set lookup)
  const formatSet = explicitFormatSet ?? ctx.allowedFormatsSet;
  if (formatSet.size > 0 && series.type) {
    const canonical = normalizeFormatToken(series.type);
    if (canonical && !formatSet.has(canonical)) {
      return false;
    }
  }

  return true;
}

const BLOCKED_STATUS_CHALLENGE_MARKERS = [
  "cf-browser-verification",
  "/cdn-cgi/challenge-platform/",
  "Just a moment...",
  "Attention Required! | Cloudflare",
] as const;

const INTERSTITIAL_200_MARKERS = [
  "cf-browser-verification",
  "<title>Just a moment...</title>",
  "<title>Attention Required! | Cloudflare</title>",
  "window._cf_chl_opt",
  'id="challenge-running"',
  'id="challenge-form"',
] as const;

function hasBlockedStatusMarkers(body: unknown): boolean {
  return (
    typeof body === "string" &&
    BLOCKED_STATUS_CHALLENGE_MARKERS.some((marker) => body.includes(marker))
  );
}

function isInterstitialChallengeHtml(body: unknown): boolean {
  if (typeof body !== "string") return false;
  if (INTERSTITIAL_200_MARKERS.some((marker) => body.includes(marker))) {
    return true;
  }
  return (
    body.trim().length < 4096 &&
    (body.includes("Just a moment...") ||
      body.includes("Attention Required! | Cloudflare"))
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
    hasBlockedStatusMarkers(response.data)
  );
}

const CLOUDFLARE_HTTP_STATUS_REGEX =
  /\b(?:http|status(?:\s+code)?)\s*[:=]?\s*(?:403|503)\b/i;

function isCloudflareErrorMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("cloudflare") ||
    lower.includes("cf-mitigated") ||
    hasBlockedStatusMarkers(message) ||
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
 * Percent-encodes a URL without double-encoding valid `%XX` escape sequences.
 */
export function safeEncodeUrl(url: string): string {
  const tokens = url.split(PERCENT_ESCAPE_TOKEN_REGEX);
  let encoded = "";
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i] ?? "";
    if (!token) continue;
    encoded += i % 2 === 1 ? token : encodeUnescapedSegment(token);
  }
  return encoded;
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
 * Normalizes a relative or absolute image path into a safe, encoded `https://` URL.
 */
export function resolveImageUrl(
  rawImage?: string | null,
  fallback: string = FALLBACK_COVER_URL
): string {
  if (!rawImage || typeof rawImage !== "string") {
    return fallback;
  }

  let value = rawImage.trim();
  if (!value || CONTROL_CHAR_REGEX.test(value)) {
    return fallback;
  }

  const lower = value.toLowerCase();
  if (
    lower.startsWith("data:") ||
    lower.startsWith("javascript:") ||
    lower.startsWith("blob:")
  ) {
    return fallback;
  }

  if (/^https?:/i.test(value)) {
    value = value
      .replace(/^https?:\/\/https?:\/\//i, "https://")
      .replace(/^(https?):\/{3,}/i, "$1://")
      .replace(/^(https?):\/(?!\/)/i, "$1://");
  } else if (value.startsWith("//")) {
    value = `https:${value}`;
  } else if (EXPLICIT_SCHEME_REGEX.test(value)) {
    return fallback;
  }

  if (/^https?:\/\//i.test(value)) {
    const absolute = value.replace(/^https?:\/\//i, "https://");
    if (!hasValidHttpsHost(absolute)) {
      return fallback;
    }
    return safeEncodeUrl(absolute);
  }

  const cleanRelative = value.replace(/^\/+/, "");
  if (!cleanRelative || EXPLICIT_SCHEME_REGEX.test(cleanRelative)) {
    return fallback;
  }

  return safeEncodeUrl(`${BASE_URL}/${cleanRelative}`);
}

/**
 * Extracts a clean WeebCentral series ID (ULID or slug) from a raw ID or URL.
 */
export function extractSeriesId(idOrUrl: string): string {
  const trimmed = (idOrUrl ?? "").trim();
  if (!trimmed) {
    throw new Error("Series identifier cannot be empty.");
  }

  const seriesMatch = SERIES_URL_REGEX.exec(trimmed);
  if (seriesMatch?.[1]) {
    return decodeURIComponent(seriesMatch[1]).trim();
  }

  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    const withoutProtocol = trimmed.replace(/^https?:\/\/[^/]+/i, "");
    const pathname = (withoutProtocol.split(/[?#]/)[0] ?? "").trim();
    const parts = pathname
      .split("/")
      .filter((segment: string) => segment.length > 0);
    const seriesIdx = parts.findIndex(
      (segment: string) => segment.toLowerCase() === "series"
    );
    if (seriesIdx !== -1 && parts[seriesIdx + 1]) {
      return decodeURIComponent(parts[seriesIdx + 1]!).trim();
    }
    const lastSegment = parts[parts.length - 1];
    if (lastSegment) {
      return decodeURIComponent(lastSegment).trim();
    }
  }

  return trimmed
    .replace(/^\/+|\/+$/g, "")
    .replace(/^series\//i, "")
    .split("/")[0]!
    .trim();
}

/**
 * Extracts a clean WeebCentral chapter ID from a raw ID or chapter URL.
 */
export function extractChapterId(idOrUrl: string): string {
  const trimmed = (idOrUrl ?? "").trim();
  if (!trimmed) {
    throw new Error("Chapter identifier cannot be empty.");
  }

  const chapterMatch = CHAPTER_URL_REGEX.exec(trimmed);
  if (chapterMatch?.[1]) {
    return decodeURIComponent(chapterMatch[1]).trim();
  }

  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    const withoutProtocol = trimmed.replace(/^https?:\/\/[^/]+/i, "");
    const pathname = (withoutProtocol.split(/[?#]/)[0] ?? "").trim();
    const parts = pathname
      .split("/")
      .filter((segment: string) => segment.length > 0);
    const chIdx = parts.findIndex(
      (segment: string) => segment.toLowerCase() === "chapters"
    );
    if (chIdx !== -1 && parts[chIdx + 1]) {
      return decodeURIComponent(parts[chIdx + 1]!).trim();
    }
    const lastSegment = parts[parts.length - 1];
    if (lastSegment) {
      return decodeURIComponent(lastSegment).trim();
    }
  }

  return trimmed
    .replace(/^\/+|\/+$/g, "")
    .replace(/^chapters\//i, "")
    .split("/")[0]!
    .trim();
}

function extractSeriesRefFromHref(href: string): {
  id: string;
  slug?: string;
} | null {
  if (!href) return null;
  const clean = href.split(/[?#]/)[0] ?? "";
  const match = /\/series\/([^/]+)(?:\/([^/]+))?/i.exec(clean);
  if (!match?.[1]) return null;
  const id = decodeURIComponent(match[1]).trim();
  const slug = match[2] ? decodeURIComponent(match[2]).trim() : undefined;
  return id ? { id, slug } : null;
}

export function mapContentStatus(status?: string | null): ContentStatus {
  switch (status?.trim().toLowerCase()) {
    case "ongoing":
      return ContentStatus.ONGOING;
    case "complete":
    case "completed":
      return ContentStatus.COMPLETED;
    case "hiatus":
      return ContentStatus.HIATUS;
    case "canceled":
    case "cancelled":
      return ContentStatus.CANCELLED;
    default:
      return ContentStatus.UNKNOWN;
  }
}

export function mapContentType(type?: string | null): ContentType {
  const canonical = type ? normalizeFormatToken(type) : null;
  switch (canonical) {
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

export function mapReadingMode(type?: string | null): ReadingMode {
  const canonical = type ? normalizeFormatToken(type) : null;
  if (canonical === "Manhwa" || canonical === "Manhua") {
    return ReadingMode.VERTICAL;
  }
  return ReadingMode.PAGED_MANGA;
}

function mapSeriesRating(summary: WeebCentralSeriesSummary): ContentRating {
  if (summary.isAdult) {
    return ContentRating.MATURE;
  }
  if (Array.isArray(summary.tags)) {
    for (let i = 0, len = summary.tags.length; i < len; i++) {
      const tag = summary.tags[i]?.trim().toLowerCase();
      if (!tag) continue;
      if (
        tag === "adult" ||
        tag === "hentai" ||
        tag === "smut" ||
        tag === "mature" ||
        tag === "doujinshi" ||
        tag === "lolicon" ||
        tag === "shotacon"
      ) {
        return ContentRating.MATURE;
      }
      if (tag === "ecchi") {
        return ContentRating.SUGGESTIVE;
      }
    }
  }
  return ContentRating.EVERYONE;
}

export function mapSummaryToItem(series: WeebCentralSeriesSummary): Item {
  const cleanId = extractSeriesId(series.id);
  const title = (series.title || "Untitled Series").trim() || "Untitled Series";
  const coverImage = resolveImageUrl(series.coverImage, FALLBACK_COVER_URL);
  const canonicalType = series.type ? normalizeFormatToken(series.type) : null;

  let subtitle: string | undefined;
  if (series.latestChapter) {
    subtitle = series.latestChapter;
  } else if (canonicalType && series.status) {
    subtitle = `${canonicalType} • ${series.status}`;
  } else if (canonicalType || series.status) {
    subtitle = canonicalType || series.status || undefined;
  }

  return {
    id: cleanId,
    title,
    ...(subtitle ? { subtitle } : {}),
    coverImage,
    webUrl: series.slug
      ? `${SERIES_BASE_URL}/${encodeURIComponent(cleanId)}/${encodeURIComponent(series.slug)}`
      : `${SERIES_BASE_URL}/${encodeURIComponent(cleanId)}`,
    rating: mapSeriesRating(series),
  };
}

function isIgnorableAssetUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes("/static/images/") ||
    lower.includes("brand.png") ||
    lower.includes("favicon") ||
    lower.includes("avatar") ||
    lower.includes("spinner") ||
    lower.includes("loading") ||
    lower.includes("placeholder") ||
    lower.startsWith("data:")
  );
}

function extractImageCandidate(
  $: cheerio.CheerioAPI,
  container: cheerio.Cheerio<cheerio.CheerioElement>
): string {
  let candidate = "";

  const sources = container.find("picture source");
  for (let i = 0; i < sources.length; i++) {
    const srcset = $(sources[i]!).attr("srcset");
    if (srcset) {
      const firstUrl = srcset.split(",")[0]?.trim().split(/\s+/)[0]?.trim();
      if (firstUrl && !isIgnorableAssetUrl(firstUrl)) {
        candidate = firstUrl;
        break;
      }
    }
  }

  if (!candidate) {
    const imgs = container.find("img");
    for (let i = 0; i < imgs.length; i++) {
      const img = $(imgs[i]!);
      const raw =
        img.attr("data-src") ||
        img.attr("data-original") ||
        img.attr("src") ||
        "";
      if (raw && !isIgnorableAssetUrl(raw)) {
        candidate = raw;
        break;
      }
    }
  }

  return resolveImageUrl(candidate, FALLBACK_COVER_URL);
}

function cleanWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function extractFormatFromText(text: string): string | undefined {
  const lower = text.trim().toLowerCase();
  if (lower === "manga") return "Manga";
  if (lower === "manhwa" || lower === "manwha" || lower === "webtoon") {
    return "Manhwa";
  }
  if (lower === "manhua") return "Manhua";
  if (lower === "oel") return "OEL";
  return undefined;
}

function extractStatusFromText(text: string): string | undefined {
  const lower = text.trim().toLowerCase();
  if (lower === "ongoing") return "Ongoing";
  if (lower === "complete" || lower === "completed") return "Complete";
  if (lower === "hiatus") return "Hiatus";
  if (lower === "canceled" || lower === "cancelled") return "Canceled";
  return undefined;
}

/**
 * Parses HTML fragment returned by `/search/data`.
 */
export function parseSearchResultsHtml(
  html: string,
  limit: number = DEFAULT_PAGE_SIZE
): { items: WeebCentralSeriesSummary[]; hasNextPage: boolean } {
  const $ = cheerio.load(html);
  const items: WeebCentralSeriesSummary[] = [];
  const seenIds = new Set<string>();

  const outerArticles = $("article.bg-base-300");
  const articles = outerArticles.length > 0 ? outerArticles : $("article");

  for (let i = 0; i < articles.length; i++) {
    const article = $(articles[i]!);
    const links = article.find('a[href*="/series/"]');
    if (links.length === 0) continue;

    let seriesRef: { id: string; slug?: string } | null = null;
    let title = "";

    const desktopTitleLink = article
      .find('a.line-clamp-1[href*="/series/"]')
      .first();
    if (desktopTitleLink.length > 0) {
      const desktopTitle = cleanWhitespace(desktopTitleLink.text());
      const desktopLower = desktopTitle.toLowerCase();
      if (
        desktopTitle &&
        desktopLower !== "official" &&
        desktopLower !== "bookmark"
      ) {
        title = desktopTitle;
      }
    }

    for (let j = 0; j < links.length; j++) {
      const link = $(links[j]!);
      const href = link.attr("href") || "";
      const ref = extractSeriesRefFromHref(href);
      if (ref && !seriesRef) {
        seriesRef = ref;
      }
      if (!title) {
        const ellipsisText = cleanWhitespace(
          link.find(".text-ellipsis, .line-clamp-1").first().text()
        );
        const ellipsisLower = ellipsisText.toLowerCase();
        if (
          ellipsisText &&
          ellipsisLower !== "official" &&
          ellipsisLower !== "bookmark"
        ) {
          title = ellipsisText;
        } else if (link.find("article, picture, img").length === 0) {
          const directText = cleanWhitespace(link.text());
          const directLower = directText.toLowerCase();
          if (
            directText &&
            directText.length > 1 &&
            directLower !== "official" &&
            directLower !== "bookmark"
          ) {
            title = directText;
          }
        }
      }
    }

    if (!seriesRef || seenIds.has(seriesRef.id)) continue;

    if (!title) {
      const heading = cleanWhitespace(
        article
          .find(".text-ellipsis, .line-clamp-1, h2, h3")
          .first()
          .text()
      );
      const headingLower = heading.toLowerCase();
      if (
        heading &&
        headingLower !== "official" &&
        headingLower !== "bookmark"
      ) {
        title = heading;
      }
    }
    if (!title) {
      const imgAlt = cleanWhitespace(article.find("img").first().attr("alt") || "");
      if (imgAlt) {
        title = imgAlt.replace(/\s+cover$/i, "").trim();
      }
    }
    if (!title) {
      title = seriesRef.slug
        ? seriesRef.slug.replace(/-/g, " ")
        : "Untitled Series";
    }

    const coverImage = extractImageCandidate($, article);

    let type: string | undefined;
    let status: string | undefined;
    let year: number | undefined;
    const tags: string[] = [];
    const seenTags = new Set<string>();
    let isAdult = false;

    const addTag = (rawTag: string): void => {
      const cleanedTag = rawTag.replace(/,+$/, "").trim();
      if (!cleanedTag) return;
      const lowerTag = cleanedTag.toLowerCase();
      if (seenTags.has(lowerTag)) return;
      seenTags.add(lowerTag);
      tags.push(cleanedTag);
      if (ADULT_TAGS_SET.has(lowerTag)) {
        isAdult = true;
      }
    };

    const metaTokens = article.find("span, div, a");
    for (let k = 0; k < metaTokens.length; k++) {
      const el = $(metaTokens[k]!);
      const href = el.attr("href") || "";
      const rawText = cleanWhitespace(el.text());
      if (!rawText || rawText.length > 48) continue;

      if (href.includes("included_tag=")) {
        addTag(rawText);
        continue;
      }

      if (!type) {
        const fmt = extractFormatFromText(rawText);
        if (fmt) {
          type = fmt;
          continue;
        }
      }
      if (!status) {
        const st = extractStatusFromText(rawText);
        if (st) {
          status = st;
          continue;
        }
      }
      if (!year && /^(?:19|20)\d{2}$/.test(rawText)) {
        year = Number(rawText);
        continue;
      }
      if (rawText === "18+" || rawText.toLowerCase() === "adult") {
        isAdult = true;
      }
    }

    const metaRows = article.find("div");
    for (let r = 0; r < metaRows.length; r++) {
      const row = $(metaRows[r]!);
      const label = cleanWhitespace(row.find("strong").first().text()).toLowerCase();
      if (!label.startsWith("tag")) continue;
      const tagSpans = row.find("span");
      for (let t = 0; t < tagSpans.length; t++) {
        addTag(cleanWhitespace($(tagSpans[t]!).text()));
      }
    }

    seenIds.add(seriesRef.id);
    items.push({
      id: seriesRef.id,
      slug: seriesRef.slug,
      url: `${SERIES_BASE_URL}/${seriesRef.id}`,
      title,
      coverImage,
      type,
      status,
      year,
      tags: tags.length > 0 ? tags : undefined,
      isAdult,
    });
  }

  const nextBtn = $('button[hx-get*="offset="], a[hx-get*="offset="], button:contains("View More")');
  const hasNextPage = nextBtn.length > 0 || items.length >= limit;

  return { items, hasNextPage };
}

/**
 * Parses HTML from `/hot-updates` or `/latest-updates/{page}`.
 */
export function parseUpdatesHtml(html: string): {
  items: WeebCentralSeriesSummary[];
  hasNextPage: boolean;
} {
  const $ = cheerio.load(html);
  const items: WeebCentralSeriesSummary[] = [];
  const seenIds = new Set<string>();

  const articles = $("article");
  for (let i = 0; i < articles.length; i++) {
    const article = $(articles[i]!);
    const seriesLinks = article.find('a[href*="/series/"]');
    if (seriesLinks.length === 0) continue;

    let seriesRef: { id: string; slug?: string } | null = null;
    let title = "";

    for (let j = 0; j < seriesLinks.length; j++) {
      const link = $(seriesLinks[j]!);
      const ref = extractSeriesRefFromHref(link.attr("href") || "");
      if (ref && !seriesRef) {
        seriesRef = ref;
      }
      const txt = cleanWhitespace(
        link.find(".truncate, .font-semibold, .line-clamp-1").first().text() ||
          link.text()
      );
      if (txt && txt.length > 1 && !title) {
        title = txt;
      }
    }

    if (!seriesRef || seenIds.has(seriesRef.id)) continue;

    if (!title) {
      const fallbackText = cleanWhitespace(
        article
          .find(
            ".truncate.font-semibold, .truncate, .font-semibold, .line-clamp-1, div.text-lg, h2, h3"
          )
          .first()
          .text()
      );
      if (fallbackText) {
        title = fallbackText;
      }
    }
    if (!title) {
      const dataTip = cleanWhitespace(article.attr("data-tip") || "");
      if (dataTip) {
        title = dataTip;
      }
    }
    if (!title) {
      const imgAlt = cleanWhitespace(article.find("img").first().attr("alt") || "");
      if (imgAlt) {
        title = imgAlt.replace(/\s+cover$/i, "").trim();
      }
    }
    if (!title) {
      title = seriesRef.slug
        ? seriesRef.slug.replace(/-/g, " ")
        : "Untitled Series";
    }

    const coverImage = extractImageCandidate($, article);

    let latestChapter: string | undefined;
    const chLink = article.find('a[href*="/chapters/"]').first();
    if (chLink.length > 0) {
      const chSpans = chLink.find("span");
      let firstValidSpan = "";
      for (let s = 0; s < chSpans.length; s++) {
        const span = $(chSpans[s]!);
        if (span.find("time").length > 0) continue;
        const txt = cleanWhitespace(span.text());
        if (
          !txt ||
          txt.toLowerCase() === title.toLowerCase() ||
          /^\d{4}-\d{2}-\d{2}/.test(txt)
        ) {
          continue;
        }
        if (
          /(?:chapter|ch\.?|ep\.?|episode|vol\.?|extra|side|prologue|special|oneshot|#|\d)/i.test(
            txt
          )
        ) {
          latestChapter = txt;
          break;
        }
        if (!firstValidSpan) {
          firstValidSpan = txt;
        }
      }
      if (!latestChapter && firstValidSpan) {
        latestChapter = firstValidSpan;
      }
      if (!latestChapter && chLink.find("div, time").length === 0) {
        const chText = cleanWhitespace(chLink.text());
        if (chText && chText.toLowerCase() !== title.toLowerCase()) {
          latestChapter = chText;
        }
      }
    }
    if (!latestChapter) {
      const spans = article.find("span, div");
      for (let s = 0; s < spans.length; s++) {
        const txt = cleanWhitespace($(spans[s]!).text());
        if (/^(?:chapter|ch\.?|ep\.?|episode)\s*\d+/i.test(txt)) {
          latestChapter = txt;
          break;
        }
      }
    }

    let type: string | undefined;
    const badges = article.find("span");
    for (let b = 0; b < badges.length; b++) {
      const txt = cleanWhitespace($(badges[b]!).text());
      const fmt = extractFormatFromText(txt);
      if (fmt) {
        type = fmt;
        break;
      }
    }

    seenIds.add(seriesRef.id);
    items.push({
      id: seriesRef.id,
      slug: seriesRef.slug,
      url: `${SERIES_BASE_URL}/${seriesRef.id}`,
      title,
      coverImage,
      type,
      latestChapter,
    });
  }

  const nextControl = $(
    'a[href*="/latest-updates/"], button[hx-get*="/latest-updates/"], [hx-get*="/latest-updates/"], button[hx-get*="offset="], a[hx-get*="offset="], button:contains("View More")'
  );
  const hasNextPage = nextControl.length > 0;

  return { items, hasNextPage };
}

function splitCleanList(text: string): string[] {
  return text
    .split(/[,|\n]/)
    .map((part) => cleanWhitespace(part))
    .filter((part) => part.length > 0);
}

/**
 * Parses series metadata from `/series/{seriesId}`.
 */
export function parseSeriesDetailHtml(
  html: string,
  seriesId: string
): WeebCentralSeriesDetail {
  const $ = cheerio.load(html);
  const cleanId = extractSeriesId(seriesId);

  let title = cleanWhitespace($("h1").first().text());
  if (!title) {
    title = cleanWhitespace(
      $('meta[property="og:title"]').attr("content") || ""
    );
  }
  if (!title) {
    title = cleanWhitespace($("title").first().text()).replace(
      /\s*\|\s*Weeb Central.*$/i,
      ""
    );
  }
  if (!title) {
    title = "Untitled Series";
  }

  let coverImage = FALLBACK_COVER_URL;
  const sectionImgs = $("section img, main img");
  for (let i = 0; i < sectionImgs.length; i++) {
    const img = $(sectionImgs[i]!);
    const raw = img.attr("data-src") || img.attr("src") || "";
    if (raw && !isIgnorableAssetUrl(raw)) {
      coverImage = resolveImageUrl(raw, FALLBACK_COVER_URL);
      break;
    }
  }
  if (coverImage === FALLBACK_COVER_URL) {
    const ogImg = $('meta[property="og:image"]').attr("content");
    if (ogImg && !isIgnorableAssetUrl(ogImg)) {
      coverImage = resolveImageUrl(ogImg, FALLBACK_COVER_URL);
    }
  }

  const authors: string[] = [];
  const artists: string[] = [];
  const tags: string[] = [];
  const additionalTitles: string[] = [];
  let type: string | undefined;
  let status: string | undefined;
  let year: number | undefined;
  let synopsis = "";
  let isOfficial = false;
  let isAdult = false;
  let hasAnime = false;

  const listItems = $("ul li");
  for (let i = 0; i < listItems.length; i++) {
    const li = $(listItems[i]!);
    const labelEl = li.find("strong, span.font-semibold").first();
    const rawLabel = cleanWhitespace(labelEl.text()).toLowerCase();
    const fullText = cleanWhitespace(li.text());
    if (!rawLabel && !fullText) continue;

    const label = rawLabel || fullText.split(":")[0]?.trim().toLowerCase() || "";

    const extractAnchorOrRemainder = (): string[] => {
      const anchors = li.find("a");
      if (anchors.length > 0) {
        const vals: string[] = [];
        for (let a = 0; a < anchors.length; a++) {
          const t = cleanWhitespace($(anchors[a]!).text());
          if (t) vals.push(t);
        }
        if (vals.length > 0) return vals;
      }
      const colonIdx = fullText.indexOf(":");
      const remainder =
        colonIdx !== -1 ? fullText.slice(colonIdx + 1) : fullText;
      return splitCleanList(remainder);
    };

    if (label.startsWith("author")) {
      for (const val of extractAnchorOrRemainder()) {
        if (!authors.includes(val)) authors.push(val);
      }
    } else if (label.startsWith("artist")) {
      for (const val of extractAnchorOrRemainder()) {
        if (!artists.includes(val)) artists.push(val);
      }
    } else if (
      label.startsWith("tag") ||
      label.startsWith("genre")
    ) {
      for (const val of extractAnchorOrRemainder()) {
        if (!tags.includes(val)) tags.push(val);
        if (ADULT_TAGS_SET.has(val.toLowerCase())) {
          isAdult = true;
        }
      }
    } else if (label.startsWith("type")) {
      const vals = extractAnchorOrRemainder();
      if (vals[0]) {
        type = normalizeFormatToken(vals[0]) ?? vals[0];
      }
    } else if (label.startsWith("status")) {
      const vals = extractAnchorOrRemainder();
      if (vals[0]) {
        status = extractStatusFromText(vals[0]) ?? vals[0];
      }
    } else if (label.startsWith("released") || label.startsWith("year")) {
      const m = /\b((?:19|20)\d{2})\b/.exec(fullText);
      if (m?.[1]) {
        year = Number(m[1]);
      }
    } else if (label.includes("official")) {
      isOfficial = /\b(yes|true)\b/i.test(fullText);
    } else if (label.includes("adult")) {
      if (/\b(yes|true)\b/i.test(fullText)) {
        isAdult = true;
      }
    } else if (label.includes("anime")) {
      hasAnime = /\b(yes|true)\b/i.test(fullText);
    } else if (label.startsWith("description") || label.startsWith("synopsis")) {
      const pText = cleanWhitespace(li.find("p").text());
      if (pText) {
        synopsis = pText;
      } else {
        const colonIdx = fullText.indexOf(":");
        if (colonIdx !== -1) {
          synopsis = cleanWhitespace(fullText.slice(colonIdx + 1));
        }
      }
    } else if (label.includes("associated name")) {
      const subItems = li.find("ul li, span:not(.font-semibold)");
      if (subItems.length > 0) {
        for (let s = 0; s < subItems.length; s++) {
          const alt = cleanWhitespace($(subItems[s]!).text());
          if (
            alt &&
            alt.toLowerCase() !== title.toLowerCase() &&
            !alt.toLowerCase().startsWith("associated name") &&
            !additionalTitles.includes(alt)
          ) {
            additionalTitles.push(alt);
          }
        }
      } else {
        const colonIdx = fullText.indexOf(":");
        if (colonIdx !== -1) {
          for (const alt of splitCleanList(fullText.slice(colonIdx + 1))) {
            if (
              alt.toLowerCase() !== title.toLowerCase() &&
              !additionalTitles.includes(alt)
            ) {
              additionalTitles.push(alt);
            }
          }
        }
      }
    }
  }

  if (!synopsis) {
    const descP = cleanWhitespace(
      $("section p.whitespace-pre-line, section p").first().text()
    );
    if (descP && descP.length > 15) {
      synopsis = descP;
    } else {
      const metaDesc = cleanWhitespace(
        $('meta[name="description"]').attr("content") || ""
      );
      if (metaDesc) {
        synopsis = metaDesc;
      }
    }
  }

  return {
    id: cleanId,
    url: `${SERIES_BASE_URL}/${encodeURIComponent(cleanId)}`,
    title,
    coverImage,
    type,
    status,
    year,
    tags: tags.length > 0 ? tags : undefined,
    isAdult,
    isOfficial,
    hasAnime,
    additionalTitles,
    synopsis: synopsis || DEFAULT_SYNOPSIS_FALLBACK,
    authors,
    artists,
  };
}

function parseChapterNumberAndVolume(title: string): {
  number: number;
  volume?: number;
} {
  let volume: number | undefined;
  const volMatch = /\bVol(?:ume)?\.?\s*(\d+(?:\.\d+)?)/i.exec(title);
  if (volMatch?.[1]) {
    const parsedVol = Number(volMatch[1]);
    if (Number.isFinite(parsedVol) && parsedVol > 0) {
      volume = parsedVol;
    }
  }

  const chMatch =
    /\b(?:Ch(?:apter)?|Ep(?:isode)?|S\d+\s*Ep(?:isode)?)\.?\s*#?\s*(\d+(?:\.\d+)?)/i.exec(
      title
    );
  if (chMatch?.[1]) {
    const num = Number(chMatch[1]);
    if (Number.isFinite(num) && num >= 0) {
      return { number: num, volume };
    }
  }

  const hashMatch = /#(\d+(?:\.\d+)?)/.exec(title);
  if (hashMatch?.[1]) {
    const num = Number(hashMatch[1]);
    if (Number.isFinite(num) && num >= 0) {
      return { number: num, volume };
    }
  }

  // Fallback: standalone trailing number (ignoring volume match)
  const stripped = volMatch ? title.replace(volMatch[0], " ") : title;
  const fallbackMatch = /(\d+(?:\.\d+)?)/.exec(stripped);
  if (fallbackMatch?.[1]) {
    const num = Number(fallbackMatch[1]);
    if (Number.isFinite(num) && num >= 0) {
      return { number: num, volume };
    }
  }

  return { number: -1, volume };
}

function parseValidDate(raw?: string | null): Date | undefined {
  if (!raw || typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms) || Number.isNaN(ms) || ms <= 0) {
    return undefined;
  }
  return new Date(ms);
}

/**
 * Parses chapter entries from `/series/{seriesId}/full-chapter-list` (or inline chapter list).
 */
export function parseChapterListHtml(
  html: string,
  _seriesId: string
): Chapter[] {
  const $ = cheerio.load(html);
  const anchors = $('a[href*="/chapters/"]');
  const parsed: WeebCentralRawChapter[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < anchors.length; i++) {
    const anchor = $(anchors[i]!);
    const href = anchor.attr("href") || "";
    if (!href) continue;

    let chapterId: string;
    try {
      chapterId = extractChapterId(href);
    } catch {
      continue;
    }
    if (!chapterId || seenIds.has(chapterId)) continue;
    seenIds.add(chapterId);

    // Extract title from dedicated span inside anchor, skipping badges/dates
    let title = "";
    const candidateSpans = anchor.find("span.grow span, span.grow, span");
    for (let s = 0; s < candidateSpans.length; s++) {
      const span = $(candidateSpans[s]!);
      if (span.find("time").length > 0) continue;
      const text = cleanWhitespace(span.text());
      if (
        !text ||
        text.toLowerCase() === "last read" ||
        text.toLowerCase() === "new" ||
        /^\d{4}-\d{2}-\d{2}/.test(text)
      ) {
        continue;
      }
      if (/(?:chapter|ch\.|ep\.|episode|prologue|extra|side|#|\d)/i.test(text)) {
        title = text;
        break;
      }
      if (!title) {
        title = text;
      }
    }

    if (!title) {
      const cloneText = cleanWhitespace(anchor.text());
      title = cloneText.replace(/\bLast Read\b/gi, "").trim();
    }
    if (!title) {
      title = `Chapter ${parsed.length + 1}`;
    }

    const { number, volume } = parseChapterNumberAndVolume(title);

    let date: Date | undefined;
    const timeInAnchor = anchor.find("time").first();
    if (timeInAnchor.length > 0) {
      date = parseValidDate(
        timeInAnchor.attr("datetime") || timeInAnchor.text()
      );
    }
    if (!date) {
      const parentTime = anchor.parent().find("time").first();
      if (parentTime.length > 0) {
        date = parseValidDate(
          parentTime.attr("datetime") || parentTime.text()
        );
      }
    }

    parsed.push({
      id: chapterId,
      url: `${CHAPTERS_BASE_URL}/${encodeURIComponent(chapterId)}`,
      title,
      number,
      volume,
      date,
      index: parsed.length,
    });
  }

  return parsed.map((ch, idx) => ({
    id: ch.id,
    index: idx,
    number: ch.number,
    ...(ch.volume !== undefined ? { volume: ch.volume } : {}),
    title: ch.title,
    language: "en",
    webUrl: ch.url,
    ...(ch.date ? { date: ch.date } : {}),
  }));
}

/**
 * Parses ordered chapter page URLs from `/chapters/{chapterId}/images?...`.
 */
export function parseChapterPagesHtml(html: string): string[] {
  const $ = cheerio.load(html);
  let imgs = $("section img");
  if (imgs.length === 0) {
    imgs = $("img");
  }

  const urls: string[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < imgs.length; i++) {
    const img = $(imgs[i]!);
    const raw =
      img.attr("src") ||
      img.attr("data-src") ||
      img.attr("data-original") ||
      img.attr("data-lazy-src") ||
      "";
    if (!raw || isIgnorableAssetUrl(raw)) {
      continue;
    }

    const resolved = resolveImageUrl(raw, "");
    if (!resolved || seen.has(resolved)) {
      continue;
    }

    seen.add(resolved);
    urls.push(resolved);
  }

  if (urls.length === 0) {
    throw new Error("No valid page images found in chapter HTML.");
  }

  return urls;
}

/**
 * Builds the `/search/data` URL cleanly using pure JS `encodeURIComponent` (no Node globals).
 */
export function buildSearchDataUrl(
  params: WeebCentralExploreParams,
  prefs: WeebCentralUserPreferences
): string {
  const limit = Math.max(1, params.limit ?? DEFAULT_PAGE_SIZE);
  const page = Math.max(1, params.page ?? 1);
  const offset = (page - 1) * limit;

  const parts: string[] = [
    `limit=${encodeURIComponent(String(limit))}`,
    `offset=${encodeURIComponent(String(offset))}`,
    `text=${encodeURIComponent(params.query?.trim() ?? "")}`,
    `sort=${encodeURIComponent(params.sortBy ?? "Best Match")}`,
    `order=${encodeURIComponent(
      params.sortAscending === true ? "Ascending" : "Descending"
    )}`,
    `official=${encodeURIComponent(params.official ?? "Any")}`,
    `anime=${encodeURIComponent(params.anime ?? "Any")}`,
    `adult=${encodeURIComponent(
      params.adult ?? (prefs.showAdult ? "Any" : "False")
    )}`,
    `display_mode=${encodeURIComponent("Full Display")}`,
  ];

  if (params.format) {
    const formats = params.format.split(",");
    for (let i = 0; i < formats.length; i++) {
      const fmt = normalizeFormatToken(formats[i] ?? "");
      if (fmt) {
        parts.push(`included_type=${encodeURIComponent(fmt)}`);
      }
    }
  } else if (
    Array.isArray(prefs.enabledFormats) &&
    prefs.enabledFormats.length > 0 &&
    prefs.enabledFormats.length < 4
  ) {
    for (let i = 0; i < prefs.enabledFormats.length; i++) {
      const fmt = normalizeFormatToken(prefs.enabledFormats[i] ?? "");
      if (fmt) {
        parts.push(`included_type=${encodeURIComponent(fmt)}`);
      }
    }
  }

  if (params.status && params.status !== "all") {
    parts.push(`included_status=${encodeURIComponent(params.status)}`);
  }

  const includedSet = new Set<string>(params.tags?.include ?? []);
  for (const tag of includedSet) {
    parts.push(`included_tag=${encodeURIComponent(tag)}`);
  }

  const excludedSet = new Set<string>(prefs.excludedTags ?? []);
  if (params.tags?.exclude) {
    for (let i = 0; i < params.tags.exclude.length; i++) {
      const t = params.tags.exclude[i];
      if (t) excludedSet.add(t);
    }
  }
  for (const inc of includedSet) {
    excludedSet.delete(inc);
  }
  for (const tag of excludedSet) {
    parts.push(`excluded_tag=${encodeURIComponent(tag)}`);
  }

  return `${SEARCH_DATA_ENDPOINT}?${parts.join("&")}`;
}

interface CachedSeriesBundle {
  readonly detail?: WeebCentralSeriesDetail;
  readonly detailError?: unknown;
  readonly chapters?: Chapter[];
  readonly chaptersError?: unknown;
  readonly timestamp: number;
}

interface Settled<T> {
  readonly value?: T;
  readonly error?: unknown;
}

function settle<T>(promise: Promise<T>): Promise<Settled<T>> {
  return promise.then(
    (value) => ({ value }),
    (error) => {
      if (error instanceof CloudflareError) throw error;
      return { error };
    }
  );
}

interface CachedChapterPages {
  readonly fetchedAt: number;
  readonly pages: ChapterPage[];
}

function cloneChapterPages(pages: readonly ChapterPage[]): ChapterPage[] {
  const cloned = new Array<ChapterPage>(pages.length);
  for (let i = 0, len = pages.length; i < len; i++) {
    const page = pages[i]!;
    cloned[i] = {
      ...page,
      ...(page.context ? { context: { ...page.context } } : {}),
    };
  }
  return cloned;
}

export class WeebCentralApiClient {
  public readonly client: NetworkClient;
  private readonly seriesCache = new Map<string, CachedSeriesBundle>();
  private readonly inflightSeriesRequests = new Map<
    string,
    Promise<CachedSeriesBundle>
  >();
  private readonly pageCache = new Map<string, CachedChapterPages>();
  private pageCacheGeneration = 0;

  constructor(client?: NetworkClient) {
    registerPreferencesInvalidationListener(() => {
      this.clearChapterPageCache();
    });

    if (client) {
      this.client = client;
      return;
    }

    const builder = new NetworkClientBuilder()
      .setRateLimit(RATE_LIMIT_PER_SECOND, 1)
      .setTimeout(20000)
      .setMaxRetries(2);

    builder.addRequestInterceptor(async (request: NetworkRequest) => {
      const mode = await getConnectionBrowsingMode();
      request.headers = {
        ...getPageHeadersForMode(mode),
        ...(request.headers ?? {}),
      };
      return request;
    });

    builder.addResponseInterceptor(async (response: NetworkResponse) => {
      if (isCloudflareBlocked(response)) {
        throw new CloudflareError(CLOUDFLARE_FALLBACK_URL);
      }
      return response;
    });

    this.client = builder.build();
  }

  public clearChapterPageCache(): void {
    this.pageCacheGeneration += 1;
    this.pageCache.clear();
  }

  private async getHtml(
    url: string,
    isHtmx = false,
    allowEmpty = false
  ): Promise<string> {
    const mode = await getConnectionBrowsingMode();
    const headers: Record<string, string> = getPageHeadersForMode(mode);
    if (isHtmx) {
      headers["HX-Request"] = "true";
      headers["HX-Current-URL"] = REFERER_URL;
    }

    let response: NetworkResponse;
    try {
      response = await this.client.get(url, { headers });
    } catch (error) {
      if (error instanceof CloudflareError) {
        throw error;
      }
      const attached =
        (error as { response?: NetworkResponse; res?: NetworkResponse } | null)
          ?.response ??
        (error as { res?: NetworkResponse } | null)?.res;
      const message = error instanceof Error ? error.message : String(error);
      const isChallenge =
        attached && typeof attached.status === "number"
          ? isCloudflareBlocked(attached)
          : isCloudflareErrorMessage(message);
      if (isChallenge) {
        throw new CloudflareError(CLOUDFLARE_FALLBACK_URL);
      }
      throw new Error(`Network request failed for ${url}: ${message}`);
    }

    if (isCloudflareBlocked(response)) {
      throw new CloudflareError(CLOUDFLARE_FALLBACK_URL);
    }

    if (response.status < 200 || response.status >= 300) {
      throw new Error(
        `WeebCentral returned HTTP ${response.status} for ${url}`
      );
    }

    if (typeof response.data !== "string" || response.data.trim().length === 0) {
      if (allowEmpty) {
        return "";
      }
      throw new Error(`Empty HTML response from ${url}`);
    }

    if (isInterstitialChallengeHtml(response.data)) {
      throw new CloudflareError(CLOUDFLARE_FALLBACK_URL);
    }

    return response.data;
  }

  private filterAndMapSummaries(
    summaries: readonly WeebCentralSeriesSummary[],
    prefs: WeebCentralUserPreferences,
    allowAdultOverride = false,
    explicitFormatSet?: ReadonlySet<string> | null
  ): Item[] {
    const ctx = compileFilterContext(prefs, allowAdultOverride);
    const items: Item[] = [];
    for (let i = 0, len = summaries.length; i < len; i++) {
      const summary = summaries[i];
      if (!summary) continue;
      if (isSeriesAllowedWithContext(summary, ctx, explicitFormatSet)) {
        items.push(mapSummaryToItem(summary));
      }
    }
    return items;
  }

  public async fetchHotUpdates(
    page = 1,
    preloadedPrefs?: WeebCentralUserPreferences
  ): Promise<PagedItemList> {
    const prefs = preloadedPrefs ?? (await getUserPreferences());
    const safePage = Math.max(1, page);
    if (safePage > 1) {
      return {
        items: [],
        isLastPage: true,
      };
    }

    const html = await this.getHtml(HOT_UPDATES_ENDPOINT, false);
    const parsed = parseUpdatesHtml(html);
    if (parsed.items.length === 0) {
      return this.fetchExplore(
        {
          mode: "explore",
          sortBy: "Popularity",
          sortAscending: false,
          page: 1,
        },
        prefs
      );
    }

    const items = this.filterAndMapSummaries(parsed.items, prefs);
    return {
      items,
      isLastPage: !parsed.hasNextPage || parsed.items.length === 0,
    };
  }

  public async fetchLatestUpdates(
    page = 1,
    preloadedPrefs?: WeebCentralUserPreferences
  ): Promise<PagedItemList> {
    const prefs = preloadedPrefs ?? (await getUserPreferences());
    const safePage = Math.max(1, page);
    const url = `${LATEST_UPDATES_ENDPOINT}/${safePage}`;

    const html = await this.getHtml(url, true, safePage > 1);
    if (!html.trim()) {
      return {
        items: [],
        isLastPage: true,
      };
    }

    const parsed = parseUpdatesHtml(html);
    if (parsed.items.length === 0 && safePage === 1) {
      return this.fetchExplore(
        {
          mode: "explore",
          sortBy: "Latest Updates",
          sortAscending: false,
          page: 1,
        },
        prefs
      );
    }

    const items = this.filterAndMapSummaries(parsed.items, prefs);
    return {
      items,
      isLastPage: !parsed.hasNextPage || parsed.items.length === 0,
    };
  }

  public async fetchExplore(
    params: WeebCentralExploreParams = {},
    preloadedPrefs?: WeebCentralUserPreferences
  ): Promise<PagedItemList> {
    const prefs = preloadedPrefs ?? (await getUserPreferences());
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.max(1, params.limit ?? DEFAULT_PAGE_SIZE);

    if (
      params.mode === "hot_updates" &&
      !params.query &&
      !params.format &&
      !params.status &&
      !params.tags &&
      !params.official &&
      !params.anime &&
      (!params.adult || params.adult === "Any") &&
      !params.sortBy
    ) {
      return this.fetchHotUpdates(page, prefs);
    }

    if (
      params.mode === "latest_updates" &&
      !params.query &&
      !params.format &&
      !params.status &&
      !params.tags &&
      !params.official &&
      !params.anime &&
      (!params.adult || params.adult === "Any") &&
      (!params.sortBy || params.sortBy === "Latest Updates") &&
      params.sortAscending !== true
    ) {
      return this.fetchLatestUpdates(page, prefs);
    }

    const url = buildSearchDataUrl(params, prefs);
    const html = await this.getHtml(url, true, page > 1);
    if (!html.trim()) {
      return {
        items: [],
        isLastPage: true,
      };
    }

    const parsed = parseSearchResultsHtml(html, limit);

    const adultOverride =
      params.adult === "True" || params.adult === "Any";

    let explicitFormatSet: Set<string> | null = null;
    if (params.format) {
      explicitFormatSet = new Set<string>();
      for (const token of params.format.split(",")) {
        const canonical = normalizeFormatToken(token);
        if (canonical) explicitFormatSet.add(canonical);
      }
      if (explicitFormatSet.size === 0) explicitFormatSet = null;
    }

    const items = this.filterAndMapSummaries(
      parsed.items,
      prefs,
      adultOverride,
      explicitFormatSet
    );

    return {
      items,
      isLastPage: !parsed.hasNextPage || parsed.items.length === 0,
    };
  }

  private async fetchSeriesBundle(idOrUrl: string): Promise<CachedSeriesBundle> {
    const seriesId = extractSeriesId(idOrUrl);

    const cached = this.seriesCache.get(seriesId);
    if (cached && Date.now() - cached.timestamp < SERIES_CACHE_TTL_MS) {
      return cached;
    }

    const inflight = this.inflightSeriesRequests.get(seriesId);
    if (inflight) {
      return inflight;
    }

    const requestPromise = (async (): Promise<CachedSeriesBundle> => {
      const seriesUrl = `${SERIES_BASE_URL}/${encodeURIComponent(seriesId)}`;
      const chaptersUrl = `${SERIES_BASE_URL}/${encodeURIComponent(seriesId)}/full-chapter-list`;

      const [detailHtmlRes, chaptersHtmlRes] = await Promise.all([
        settle(this.getHtml(seriesUrl, false)),
        settle(this.getHtml(chaptersUrl, true)),
      ]);

      let detail: WeebCentralSeriesDetail | undefined;
      let detailError = detailHtmlRes.error;
      if (detailHtmlRes.value) {
        detail = parseSeriesDetailHtml(detailHtmlRes.value, seriesId);
      }

      let chapters: Chapter[] | undefined;
      let chaptersError = chaptersHtmlRes.error;
      if (chaptersHtmlRes.value) {
        chapters = parseChapterListHtml(chaptersHtmlRes.value, seriesId);
      }

      // Fallback to inline chapters in series HTML if /full-chapter-list failed or returned empty
      if (
        (!chapters || chapters.length === 0) &&
        detailHtmlRes.value
      ) {
        const inlineChapters = parseChapterListHtml(
          detailHtmlRes.value,
          seriesId
        );
        if (inlineChapters.length > 0) {
          chapters = inlineChapters;
          chaptersError = undefined;
        }
      }

      const bundle: CachedSeriesBundle = {
        detail,
        detailError,
        chapters,
        chaptersError,
        timestamp: Date.now(),
      };

      if (bundle.detail && bundle.chapters) {
        if (this.seriesCache.size >= SERIES_CACHE_MAX_ENTRIES) {
          const oldestKey = this.seriesCache.keys().next().value;
          if (oldestKey !== undefined) {
            this.seriesCache.delete(oldestKey);
          }
        }
        this.seriesCache.set(seriesId, bundle);
      }
      return bundle;
    })();

    this.inflightSeriesRequests.set(seriesId, requestPromise);
    try {
      return await requestPromise;
    } finally {
      this.inflightSeriesRequests.delete(seriesId);
    }
  }

  public async fetchSeriesDetails(
    idOrUrl: string
  ): Promise<SeriesDetailsResult> {
    const seriesId = extractSeriesId(idOrUrl);
    const bundle = await this.fetchSeriesBundle(idOrUrl);
    const detail = bundle.detail;
    if (!detail) {
      throw (
        bundle.detailError ??
        new Error(`Series details not found for ID "${seriesId}".`)
      );
    }
    const chapters = bundle.chapters ?? [];

    const credits: Credit[] = [];
    const seenCredits = new Set<string>();
    for (const author of detail.authors) {
      const key = `author:${author.toLowerCase()}`;
      if (!seenCredits.has(key)) {
        seenCredits.add(key);
        credits.push({ name: author, role: "Author" });
      }
    }
    for (const artist of detail.artists) {
      const key = `artist:${artist.toLowerCase()}`;
      if (!seenCredits.has(key)) {
        seenCredits.add(key);
        credits.push({ name: artist, role: "Artist" });
      }
    }

    const genreTags: Tag[] = (detail.tags ?? []).map((tagName) => ({
      id: tagName,
      title: tagName,
      nsfw: ADULT_TAGS_SET.has(tagName.toLowerCase()),
    }));

    const properties: TagSection[] = [];
    if (genreTags.length > 0) {
      properties.push({
        id: "tags",
        title: "Tags & Genres",
        tags: genreTags,
      });
    }

    const additionalDetails: Record<string, string> = {};
    let hasAdditionalDetails = false;
    if (detail.type) {
      additionalDetails["Format"] = detail.type;
      hasAdditionalDetails = true;
    }
    if (detail.status) {
      additionalDetails["Status"] =
        detail.status === "Complete" ? "Completed" : detail.status;
      hasAdditionalDetails = true;
    }
    if (detail.year) {
      additionalDetails["Released"] = String(detail.year);
      hasAdditionalDetails = true;
    }
    if (detail.isOfficial) {
      additionalDetails["Official Translation"] = "Yes";
      hasAdditionalDetails = true;
    }

    const links: WebLink[] = [
      {
        title: "View on WeebCentral",
        url: `${SERIES_BASE_URL}/${encodeURIComponent(seriesId)}`,
      },
    ];

    const collections: ItemCollection[] = [];
    if (
      Array.isArray(detail.recommendations) &&
      detail.recommendations.length > 0
    ) {
      collections.push({
        id: "recommendations",
        title: "Recommended Series",
        items: detail.recommendations.map(mapSummaryToItem),
      });
    }

    const content: Content = {
      title: detail.title,
      coverImage: detail.coverImage,
      webUrl: `${SERIES_BASE_URL}/${encodeURIComponent(seriesId)}`,
      rating: mapSeriesRating(detail),
      status: mapContentStatus(detail.status),
      contentType: mapContentType(detail.type),
      readingMode: mapReadingMode(detail.type),
      summary: detail.synopsis || DEFAULT_SYNOPSIS_FALLBACK,
      ...(credits.length > 0 ? { credits } : {}),
      ...(detail.additionalTitles.length > 0
        ? { additionalTitles: detail.additionalTitles }
        : {}),
      ...(hasAdditionalDetails ? { additionalDetails } : {}),
      ...(genreTags.length > 0 ? { genres: genreTags } : {}),
      ...(properties.length > 0 ? { properties } : {}),
      ...(collections.length > 0 ? { collections } : {}),
      links,
      ...(chapters.length > 0 ? { chapters } : {}),
    };

    return {
      content,
      chapters,
      raw: detail,
    };
  }

  public async fetchChapters(idOrUrl: string): Promise<Chapter[]> {
    const seriesId = extractSeriesId(idOrUrl);
    const bundle = await this.fetchSeriesBundle(idOrUrl);
    if (!bundle.chapters) {
      throw (
        bundle.chaptersError ??
        new Error(`Failed to retrieve chapters for ID "${seriesId}".`)
      );
    }
    return bundle.chapters;
  }

  /**
   * Fetches ordered absolute HTTPS image URLs for a chapter from
   * `/chapters/{chapterId}/images?is_prev=False&current_page=1&reading_style=long_strip`,
   * buffering in memory (`Map` keyed by `${contentId}:${chapterId}`) per `chapter_cache_buffer`.
   */
  public async fetchChapterPages(
    contentId: string,
    chapterId: string
  ): Promise<ChapterPage[]> {
    const cleanSeriesId = extractSeriesId(contentId);
    const cleanChapterId = extractChapterId(chapterId);
    const cacheKey = `${cleanSeriesId}:${cleanChapterId}`;

    const prefs = await getUserPreferences();
    const ttlMs = getChapterCacheBufferMs(prefs.chapterCacheBuffer);
    if (ttlMs > 0) {
      const cached = this.pageCache.get(cacheKey);
      if (cached && Date.now() - cached.fetchedAt < ttlMs) {
        return cloneChapterPages(cached.pages);
      }
      if (cached) {
        this.pageCache.delete(cacheKey);
      }
    }

    const requestGeneration = this.pageCacheGeneration;
    const imagesUrl = `${CHAPTERS_BASE_URL}/${encodeURIComponent(
      cleanChapterId
    )}/images?is_prev=False&current_page=1&reading_style=long_strip`;
    const html = await this.getHtml(imagesUrl, true);
    const imageUrls = parseChapterPagesHtml(html);

    const result: ChapterPage[] = imageUrls.map((url, idx) => ({
      url,
      context: {
        referer: REFERER_URL,
        pageNumber: idx + 1,
      },
    }));

    const activeTtlMs = await getChapterCacheBufferDurationMs();
    if (activeTtlMs > 0 && this.pageCacheGeneration === requestGeneration) {
      if (this.pageCache.has(cacheKey)) {
        this.pageCache.delete(cacheKey);
      } else if (this.pageCache.size >= PAGE_CACHE_MAX_ENTRIES) {
        const oldestKey = this.pageCache.keys().next().value;
        if (oldestKey !== undefined) {
          this.pageCache.delete(oldestKey);
        }
      }
      this.pageCache.set(cacheKey, {
        fetchedAt: Date.now(),
        pages: cloneChapterPages(result),
      });
    }

    return cloneChapterPages(result);
  }

  /**
   * Injects active Connection / Browsing Mode headers and `Referer: https://weebcentral.com/`
   * into outgoing image requests.
   */
  public async configureImageRequest(
    requestOrUrl: NetworkRequest | string
  ): Promise<NetworkRequest> {
    const mode = await getConnectionBrowsingMode();
    const modeHeaders = getImageHeadersForMode(mode);

    if (typeof requestOrUrl === "string") {
      return {
        url: requestOrUrl,
        headers: modeHeaders,
      };
    }

    return {
      ...requestOrUrl,
      url: requestOrUrl.url,
      headers: {
        ...(requestOrUrl.headers ?? {}),
        ...modeHeaders,
      },
    };
  }
}

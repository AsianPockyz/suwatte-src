import {
  type Chapter,
  type ChapterPage,
  ContentStatus,
  ContentType,
  type Credit,
  type Item,
  ItemListDestination,
  NetworkClientBuilder,
  type NetworkRequest,
  type NetworkResponse,
  type PagedItemList,
  ReadingMode,
  type Tag,
  type TagSection,
} from "@suwatte/toolchain";
import * as cheerio from "cheerio";
import {
  buildFeedRoute,
  buildGalleryUrl,
  buildImageUrl,
  buildRandomUrl,
  buildRouteUrl,
  deriveBaseCdnUrl,
  detectDirectSearchTarget,
  isPlaceholderImageUrl,
  normalizeImageUrl,
  resolveServerFromGalleryId,
  toUrlSlug,
} from "./api.js";
import {
  BADGE_COUNT_REGEX,
  BASE_URL,
  BG_IMAGE_URL_REGEX,
  BRACKET_TOKEN_REGEX,
  CATEGORY_HREF_REGEX,
  CLOUDFLARE_RESOLUTION_URL,
  COMMA_SEMICOLON_REGEX,
  ContentRating,
  DEFAULT_HEADERS,
  DEFAULT_IMAGE_EXT,
  EXTENSION_CODE_MAP,
  EXT_REGEX,
  FALLBACK_COVER_URL,
  GALLERY_CACHE_MAX_ENTRIES,
  GALLERY_CACHE_TTL_MS,
  GALLERY_PATH_REGEX,
  GALLERY_URL_REGEX,
  G_TH_FALLBACK_ENTRY_REGEX,
  G_TH_OBJECT_REGEX,
  G_TH_PARSE_JSON_REGEX,
  G_TH_STRING_REGEX,
  INLINE_GALLERY_ID_REGEX,
  INLINE_LOAD_DIR_REGEX,
  INLINE_LOAD_ID_REGEX,
  INLINE_LOAD_PAGES_REGEX,
  INLINE_LOAD_SERVER_REGEX,
  LANGUAGE_HREF_REGEX,
  LANGUAGE_LABELS,
  NUMERIC_ONLY_REGEX,
  PAGE_IMAGE_HEADERS,
  PAGES_TEXT_REGEX,
  POSTED_TEXT_REGEX,
  RATE_LIMIT_PER_SECOND,
  RELATIVE_DATE_REGEX,
  RESULTS_TOTAL_REGEX,
  SERVER_FROM_URL_REGEX,
  SERVER_PREFIX_REGEX,
  THUMB_PAGENUM_EXT_REGEX,
  TRIM_SLASHES_REGEX,
  VIEW_PATH_REGEX,
  WHITESPACE_REGEX,
} from "./constants.js";
import {
  decodeHtmlEntities,
  formatGalleryTitleDisplay,
  getUserPreferences,
  normalizeCategorySlug,
  normalizeLanguageSlug,
  normalizeNamespace,
} from "./preferences.js";
import type {
  ImHentaiCategorySlug,
  ImHentaiChapterPage,
  ImHentaiContent,
  ImHentaiExploreParams,
  ImHentaiGalleryCard,
  ImHentaiGalleryDetail,
  ImHentaiLanguageSlug,
  ImHentaiPageDimension,
  ImHentaiPageResolutionMeta,
  ImHentaiUserPreferences,
} from "./types.js";

interface CachedGalleryEntry {
  readonly timestamp: number;
  readonly detail: ImHentaiGalleryDetail;
}

const CATEGORY_DISPLAY_LABELS: Readonly<Record<ImHentaiCategorySlug, string>> =
  Object.freeze({
    doujinshi: "Doujinshi",
    manga: "Manga",
    "artist-cg": "Artist CG",
    "game-cg": "Game CG",
    western: "Western",
    "image-set": "Image Set",
  });

const VERTICAL_TAG_SET: ReadonlySet<string> = new Set([
  "webtoon",
  "long strip",
  "long-strip",
  "manhwa",
  "manhua",
]);

function isCloudflareChallenge(response: NetworkResponse): boolean {
  if (response.status !== 403 && response.status !== 503) {
    return false;
  }
  const headers = response.headers ?? {};
  const server = String(
    headers["server"] ?? headers["Server"] ?? ""
  ).toLowerCase();
  const cfMitigated = String(
    headers["cf-mitigated"] ?? headers["CF-Mitigated"] ?? ""
  ).toLowerCase();
  const body = typeof response.data === "string" ? response.data : "";

  return (
    cfMitigated.includes("challenge") ||
    server.includes("cloudflare") ||
    body.includes("cf-browser-verification") ||
    body.includes("Just a moment...") ||
    body.includes("Attention Required! | Cloudflare")
  );
}

export { normalizeImageUrl } from "./api.js";

export function extractGalleryId(input: string): string {
  const trimmed = (input ?? "").trim();
  if (!trimmed) return "";

  const urlMatch = GALLERY_URL_REGEX.exec(trimmed);
  if (urlMatch?.[1]) {
    return urlMatch[1];
  }

  const pathMatch = GALLERY_PATH_REGEX.exec(trimmed);
  if (pathMatch?.[1]) {
    return pathMatch[1];
  }

  const viewMatch = VIEW_PATH_REGEX.exec(trimmed);
  if (viewMatch?.[1]) {
    return viewMatch[1];
  }

  const clean = trimmed.replace(TRIM_SLASHES_REGEX, "");
  if (NUMERIC_ONLY_REGEX.test(clean)) {
    return clean;
  }

  return clean;
}

export function detectExtensionFromUrl(url: string | undefined | null): string {
  if (!url) return DEFAULT_IMAGE_EXT;
  const clean = url.split("?")[0]?.split("#")[0]?.trim().toLowerCase() ?? "";
  const extMatch = EXT_REGEX.exec(clean);
  if (extMatch?.[1]) {
    const mapped = EXTENSION_CODE_MAP[extMatch[1].toLowerCase()];
    if (mapped) {
      return mapped;
    }
  }
  return DEFAULT_IMAGE_EXT;
}

export function resolveExtensionToken(
  rawToken: unknown,
  fallbackExt = DEFAULT_IMAGE_EXT
): string {
  if (typeof rawToken !== "string" || !rawToken.trim()) {
    return fallbackExt;
  }
  const firstPart =
    rawToken
      .split(",")[0]
      ?.trim()
      .toLowerCase()
      .replace(/^\./, "") ?? "";
  if (!firstPart) {
    return fallbackExt;
  }
  return EXTENSION_CODE_MAP[firstPart] ?? fallbackExt;
}

function parseDimensionFromToken(
  rawToken: unknown
): ImHentaiPageDimension | undefined {
  if (typeof rawToken !== "string") return undefined;
  const parts = rawToken.split(",");
  if (parts.length < 3) return undefined;
  const width = parseInt((parts[1] ?? "").trim(), 10);
  const height = parseInt((parts[2] ?? "").trim(), 10);
  if (
    Number.isFinite(width) &&
    width > 0 &&
    Number.isFinite(height) &&
    height > 0
  ) {
    return { width, height };
  }
  return undefined;
}

export function sanitizeImageExtension(ext: unknown): string {
  if (typeof ext !== "string") return DEFAULT_IMAGE_EXT;
  const clean = ext.trim().toLowerCase().replace(/^\./, "");
  if (!clean || clean === "undefined" || clean === "null") {
    return DEFAULT_IMAGE_EXT;
  }
  return EXTENSION_CODE_MAP[clean] ?? clean;
}

export function parseGthPayloadFromHtml(
  html: string,
  $?: cheerio.CheerioAPI
): {
  extensionMap: Record<string, string>;
  pageDimensions: Record<string, ImHentaiPageDimension>;
} {
  const extensionMap: Record<string, string> = {};
  const pageDimensions: Record<string, ImHentaiPageDimension> = {};
  if (!html) return { extensionMap, pageDimensions };

  let rawJson: string | undefined;

  if ($) {
    const inputVal = $("#g_th").val()?.trim();
    if (inputVal && inputVal.startsWith("{")) {
      rawJson = inputVal;
    }
  }

  if (!rawJson) {
    const parseJsonMatch = G_TH_PARSE_JSON_REGEX.exec(html);
    if (parseJsonMatch?.[2]) {
      rawJson = parseJsonMatch[2].replace(/\\'/g, "'").replace(/\\"/g, '"');
    }
  }

  if (!rawJson) {
    const stringMatch = G_TH_STRING_REGEX.exec(html);
    if (stringMatch?.[2]) {
      rawJson = stringMatch[2];
    }
  }

  if (!rawJson) {
    const objMatch = G_TH_OBJECT_REGEX.exec(html);
    if (objMatch?.[1]) {
      rawJson = objMatch[1];
    }
  }

  if (!rawJson) {
    return { extensionMap, pageDimensions };
  }

  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      for (const [pageKey, val] of Object.entries(
        parsed as Record<string, unknown>
      )) {
        extensionMap[pageKey] = resolveExtensionToken(val, DEFAULT_IMAGE_EXT);
        const dim = parseDimensionFromToken(val);
        if (dim) {
          pageDimensions[pageKey] = dim;
        }
      }
      return { extensionMap, pageDimensions };
    }
  } catch {
    // Fallback regex matching
  }

  const entryRegex = new RegExp(G_TH_FALLBACK_ENTRY_REGEX.source, "g");
  let m: RegExpExecArray | null;
  while ((m = entryRegex.exec(rawJson)) !== null) {
    if (m[1] && m[2]) {
      extensionMap[m[1]] = resolveExtensionToken(m[2], DEFAULT_IMAGE_EXT);
      const dim = parseDimensionFromToken(m[2]);
      if (dim) {
        pageDimensions[m[1]] = dim;
      }
    }
  }

  return { extensionMap, pageDimensions };
}

export function parseExtensionMapFromHtml(
  html: string,
  $?: cheerio.CheerioAPI
): Record<string, string> {
  return parseGthPayloadFromHtml(html, $).extensionMap;
}

function extractCleanTagText(
  $: cheerio.CheerioAPI,
  el: cheerio.CheerioElement
): { namespace?: string; name: string } {
  const $clone = $(el).clone();
  $clone.find(".badge, .count, span.badge, span.count").remove();
  let raw = decodeHtmlEntities($clone.text());

  raw = raw.replace(BADGE_COUNT_REGEX, "").trim();

  let namespace: string | undefined;
  const href = ($(el).attr("href") ?? "").trim().toLowerCase();
  if (href.includes("/artist/")) namespace = "artist";
  else if (href.includes("/group/")) namespace = "group";
  else if (href.includes("/parody/")) namespace = "parody";
  else if (href.includes("/character/")) namespace = "character";
  else if (href.includes("/category/")) namespace = "category";
  else if (href.includes("/language/")) namespace = "language";
  else if (href.includes("/tag/")) namespace = "tag";

  const colonIdx = raw.indexOf(":");
  if (colonIdx > 0) {
    const prefix = raw.slice(0, colonIdx).trim();
    const normNs = normalizeNamespace(prefix);
    if (normNs) {
      namespace = normNs;
      raw = raw.slice(colonIdx + 1).trim();
    }
  }

  return { namespace, name: raw };
}

function extractTitleBracketTokens(title: string): string[] {
  const tokens: string[] = [];
  const regex = new RegExp(BRACKET_TOKEN_REGEX.source, "g");
  let match: RegExpExecArray | null;
  while ((match = regex.exec(title)) !== null) {
    const inner = (match[1] ?? match[2] ?? "").trim().toLowerCase();
    if (inner) {
      tokens.push(inner);
    }
  }
  return tokens;
}

/**
 * Extracts a live CDN image URL from an element, prioritizing
 * `data-cfsrc` -> `data-src` -> `data-lazy-src` -> `data-original` -> `data-full` -> `src`.
 */
export function extractImageSrcFromElement(
  $img: cheerio.Cheerio
): string | undefined {
  if (!$img || $img.length === 0) return undefined;

  const candidates = [
    $img.attr("data-cfsrc"),
    $img.attr("data-src"),
    $img.attr("data-lazy-src"),
    $img.attr("data-original"),
    $img.attr("data-full"),
    $img.attr("src"),
  ];

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    if (candidate && typeof candidate === "string") {
      const trimmed = candidate.trim();
      if (trimmed && !isPlaceholderImageUrl(trimmed)) {
        return normalizeImageUrl(trimmed);
      }
    }
  }

  const style = $img.attr("style");
  if (style) {
    const bgMatch = BG_IMAGE_URL_REGEX.exec(style);
    if (bgMatch?.[1]) {
      const bgUrl = bgMatch[1].trim();
      if (!isPlaceholderImageUrl(bgUrl)) {
        return normalizeImageUrl(bgUrl);
      }
    }
  }

  return undefined;
}

export function parseRelativeDate(
  rawText: string | undefined | null,
  nowMs = Date.now()
): Date | undefined {
  if (!rawText) return undefined;
  const clean = decodeHtmlEntities(rawText).toLowerCase();
  if (!clean) return undefined;

  if (clean.includes("just now")) {
    return new Date(nowMs);
  }

  const relMatch = RELATIVE_DATE_REGEX.exec(clean);
  if (relMatch?.[1] && relMatch[2]) {
    const amount = parseInt(relMatch[1], 10);
    const unit = relMatch[2];
    if (Number.isFinite(amount) && amount >= 0) {
      const unitMs: Record<string, number> = {
        second: 1000,
        minute: 60 * 1000,
        hour: 60 * 60 * 1000,
        day: 24 * 60 * 60 * 1000,
        week: 7 * 24 * 60 * 60 * 1000,
        month: 30 * 24 * 60 * 60 * 1000,
        year: 365 * 24 * 60 * 60 * 1000,
      };
      const ms = unitMs[unit];
      if (ms !== undefined) {
        return new Date(nowMs - amount * ms);
      }
    }
  }

  const parsedMs = Date.parse(rawText.trim());
  if (!Number.isNaN(parsedMs)) {
    return new Date(parsedMs);
  }

  return undefined;
}

// ============================================================================
// 2.1 Thumbnail & Gallery Card Parsing (div.thumb)
// ============================================================================

export function extractGalleryCardFromElement(
  $thumb: cheerio.Cheerio,
  $: cheerio.CheerioAPI
): ImHentaiGalleryCard | null {
  const galleryHref =
    $thumb.find(".caption a").attr("href") ??
    $thumb.find(".inner_thumb a").attr("href") ??
    $thumb.find('a[href*="/gallery/"]').attr("href") ??
    "";
  const id =
    extractGalleryId(galleryHref) || ($thumb.attr("data-id") ?? "").trim();
  if (!id) {
    return null;
  }

  // Strictly extract cover image from .inner_thumb img first (never flag icons)
  const $innerThumbImg = $thumb.find(".inner_thumb img").first();
  const $coverTarget =
    $innerThumbImg.length > 0
      ? $innerThumbImg
      : $thumb.find("img.lazy").first();
  const extractedThumb = extractImageSrcFromElement($coverTarget);
  const thumbnailUrl = extractedThumb || FALLBACK_COVER_URL;
  const baseUrl = deriveBaseCdnUrl(thumbnailUrl);

  const $captionLink = $thumb.find(".caption a").first();
  const rawTitle = decodeHtmlEntities(
    $captionLink.text() ||
      $thumb.find(".caption").text() ||
      $coverTarget.attr("alt") ||
      `Gallery #${id}`
  );

  const rawSubtitle =
    $thumb.find(".subtitle").text() ||
    $thumb.attr("data-jtitle") ||
    $thumb.attr("data-subtitle") ||
    "";
  const japaneseTitle = rawSubtitle ? decodeHtmlEntities(rawSubtitle) : undefined;

  // Category parsing
  const $catLink = $thumb.find(".thumb_cat a[href*='/category/'], a[href*='/category/']").first();
  const catHref = $catLink.attr("href") ?? "";
  const catHrefMatch = CATEGORY_HREF_REGEX.exec(catHref);
  const rawCatText =
    catHrefMatch?.[1] ||
    $thumb.find(".thumb_cat, .cat, .category").first().text().trim() ||
    $thumb.attr("data-category")?.trim() ||
    "";
  const category = normalizeCategorySlug(rawCatText) ?? undefined;
  const categoryLabel = category
    ? CATEGORY_DISPLAY_LABELS[category]
    : rawCatText
      ? decodeHtmlEntities(rawCatText)
      : undefined;

  // Language parsing: prioritize /language/<slug>/ href -> .lang text -> data attr -> flag -> brackets
  const $langLink = $thumb.find("a[href*='/language/']").first();
  const langHref = $langLink.attr("href") ?? "";
  const langHrefMatch = LANGUAGE_HREF_REGEX.exec(langHref);
  const rawLangAttr =
    langHrefMatch?.[1] ||
    $thumb.find(".lang, .language, .languages").first().text().trim() ||
    $thumb.attr("data-language")?.trim() ||
    $thumb.attr("data-lang")?.trim() ||
    "";

  let language: ImHentaiLanguageSlug | undefined =
    normalizeLanguageSlug(rawLangAttr) ?? undefined;

  if (!language) {
    const flagEl = $thumb.find("[class*='flag'], img[src*='flag']").first();
    const flagStr = (
      (flagEl.attr("class") ?? "") +
      " " +
      (flagEl.attr("src") ?? "") +
      " " +
      (flagEl.attr("alt") ?? "")
    ).toLowerCase();
    if (flagStr.includes("en") || flagStr.includes("us") || flagStr.includes("gb")) {
      language = "english";
    } else if (flagStr.includes("jp") || flagStr.includes("ja")) {
      language = "japanese";
    } else if (flagStr.includes("es")) {
      language = "spanish";
    } else if (flagStr.includes("fr")) {
      language = "french";
    } else if (flagStr.includes("kr") || flagStr.includes("ko")) {
      language = "korean";
    } else if (flagStr.includes("de")) {
      language = "german";
    } else if (flagStr.includes("ru")) {
      language = "russian";
    }
  }

  const tagSet = new Set<string>();
  const dataTags = $thumb.attr("data-tags");
  if (dataTags) {
    const parts = dataTags.split(COMMA_SEMICOLON_REGEX);
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]?.trim().toLowerCase();
      if (p) tagSet.add(p);
    }
  }

  $thumb.find(".tag, .tags a, a[href*='/tag/']").each((_i, tagEl) => {
    const { name } = extractCleanTagText($, tagEl);
    if (name) {
      tagSet.add(name.toLowerCase());
    }
  });

  const bracketTokens = extractTitleBracketTokens(rawTitle);
  for (let i = 0; i < bracketTokens.length; i++) {
    const tok = bracketTokens[i];
    if (!tok) continue;
    tagSet.add(tok);
    if (!language) {
      if (tok === "raw" || tok === "untranslated") {
        language = "japanese";
      } else {
        const bracketLang = normalizeLanguageSlug(tok);
        if (bracketLang && bracketLang !== "all") {
          language = bracketLang;
        }
      }
    }
  }

  if (category) {
    tagSet.add(category);
  }
  if (language) {
    tagSet.add(language);
  }

  const languageLabel = language ? LANGUAGE_LABELS[language] : undefined;

  let serverId: string | undefined;
  let loadDir: string | undefined;
  const serverMatch = SERVER_FROM_URL_REGEX.exec(thumbnailUrl);
  if (serverMatch) {
    serverId = serverMatch[1];
    loadDir = serverMatch[2];
  }

  return {
    id,
    title: rawTitle,
    japaneseTitle,
    thumbnailUrl,
    webUrl: `${BASE_URL}/gallery/${id}/`,
    category,
    categoryLabel,
    language,
    languageLabel,
    tags: Array.from(tagSet),
    serverId,
    loadDir,
    baseUrl,
  };
}

export function parseGalleryCards(
  htmlOrCheerio: string | cheerio.CheerioAPI,
  $container?: cheerio.Cheerio
): ImHentaiGalleryCard[] {
  if (!htmlOrCheerio) {
    return [];
  }

  const $ =
    typeof htmlOrCheerio === "function"
      ? htmlOrCheerio
      : cheerio.load(htmlOrCheerio);

  // Strip sidebar ranking widgets so they never pollute main search/listing results
  if (typeof htmlOrCheerio === "string") {
    $(".ranking_list").remove();
  }

  const cards: ImHentaiGalleryCard[] = [];
  const seenIds = new Set<string>();

  const $thumbs = $container ? $container.find(".thumb") : $(".thumb");

  $thumbs.each((_idx, el) => {
    const $thumb = $(el);
    if ($thumb.closest(".ranking_list").length > 0) {
      return;
    }
    const card = extractGalleryCardFromElement($thumb, $);
    if (card && !seenIds.has(card.id)) {
      seenIds.add(card.id);
      cards.push(card);
    }
  });

  return cards;
}

/**
 * Client-side safety filter enforcing category exclusions, active language
 * constraints (preserving `"speechless"` when appropriate), and hidden tag blacklist.
 */
export function isCardVisible(
  card: Pick<ImHentaiGalleryCard, "category" | "language" | "tags">,
  effectiveLanguage: ImHentaiLanguageSlug,
  enabledCategories: ReadonlySet<ImHentaiCategorySlug>,
  blacklistSet: ReadonlySet<string>
): boolean {
  if (card.category && !enabledCategories.has(card.category)) {
    return false;
  }

  if (effectiveLanguage === "speechless") {
    if (card.language && card.language !== "speechless") {
      return false;
    }
  } else if (effectiveLanguage !== "all") {
    if (
      card.language &&
      card.language !== effectiveLanguage &&
      card.language !== "speechless"
    ) {
      return false;
    }
  }

  if (blacklistSet.size > 0 && Array.isArray(card.tags)) {
    for (let i = 0; i < card.tags.length; i++) {
      const rawTag = card.tags[i];
      if (!rawTag) continue;
      const clean = rawTag.trim().toLowerCase();
      const valOnly = clean.includes(":")
        ? clean.split(":")[1]?.trim() ?? clean
        : clean;
      if (blacklistSet.has(clean) || blacklistSet.has(valOnly)) {
        return false;
      }
    }
  }

  return true;
}

export function filterAndMapGalleryCards(
  cards: readonly ImHentaiGalleryCard[],
  prefs: ImHentaiUserPreferences,
  options: {
    effectiveLanguage: ImHentaiLanguageSlug;
    enabledCategories: ReadonlySet<ImHentaiCategorySlug>;
    blacklistSet: ReadonlySet<string>;
  }
): Item[] {
  const items: Item[] = [];
  const { effectiveLanguage, enabledCategories, blacklistSet } = options;

  for (let i = 0, len = cards.length; i < len; i++) {
    const card = cards[i];
    if (!card) continue;

    if (
      !isCardVisible(card, effectiveLanguage, enabledCategories, blacklistSet)
    ) {
      continue;
    }

    const display = formatGalleryTitleDisplay(
      card.title,
      card.japaneseTitle,
      prefs
    );

    let subtitle: string | undefined;
    if (effectiveLanguage === "all") {
      const parts: string[] = [];
      if (card.categoryLabel) parts.push(card.categoryLabel);
      if (card.languageLabel) parts.push(card.languageLabel);
      if (parts.length > 0) {
        subtitle = parts.join(" · ");
      }
    } else if (card.categoryLabel) {
      subtitle = card.categoryLabel;
    }

    items.push({
      id: card.id,
      title: display.title,
      subtitle,
      coverImage: card.thumbnailUrl,
      webUrl: card.webUrl,
      rating: ContentRating.ADULT,
    });
  }

  return items;
}

function parsePaginationMeta(
  html: string,
  $: cheerio.CheerioAPI,
  currentPage: number,
  rawCardCount: number
): { hasNextPage: boolean; total?: number } {
  let total: number | undefined;
  const headerText = decodeHtmlEntities(
    $(".results_info, .search_results, .title, h1, h2").text()
  );
  const totalMatch =
    RESULTS_TOTAL_REGEX.exec(headerText) ?? RESULTS_TOTAL_REGEX.exec(html);
  const rawTotal = totalMatch?.[1] ?? totalMatch?.[2];
  if (rawTotal) {
    const parsed = parseInt(rawTotal.replace(/,/g, ""), 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      total = parsed;
    }
  }

  if (rawCardCount === 0) {
    return { hasNextPage: false, total };
  }

  const $nextSelectors = $(
    'ul.pagination li:not(.disabled) a.next, ul.pagination a[rel="next"], ul.pagination li:not(.disabled) a:contains("Next"), a.next, a[rel="next"]'
  );

  const nextPageHrefMatch =
    html.includes(`page=${currentPage + 1}`) ||
    $(`ul.pagination a[href*="page=${currentPage + 1}"]`).length > 0;

  const hasNextPage =
    $nextSelectors.length > 0 ||
    nextPageHrefMatch ||
    (total !== undefined && currentPage * rawCardCount < total) ||
    rawCardCount >= 20;

  return { hasNextPage, total };
}

// ============================================================================
// 2.2 1-Pass CDN Page Resolution
// ============================================================================

export function extractPageResolutionMeta(
  html: string,
  fallbackId = "1",
  $loaded?: cheerio.CheerioAPI
): ImHentaiPageResolutionMeta {
  const $ = $loaded ?? cheerio.load(html);

  const $coverImg = $("#cover img, .left_cover img, .thumb img").first();
  const rawCoverUrl = extractImageSrcFromElement($coverImg);
  const coverUrl = rawCoverUrl ? normalizeImageUrl(rawCoverUrl) : "";

  const $firstThumbImg = $(
    ".gthumb img, #thumbnail-container img, .thumbs img, .g_thumb img"
  ).first();
  const rawFirstThumbUrl = extractImageSrcFromElement($firstThumbImg);

  let baseUrl: string | undefined =
    deriveBaseCdnUrl(rawFirstThumbUrl) || deriveBaseCdnUrl(rawCoverUrl);

  const urlPartsMatch = SERVER_FROM_URL_REGEX.exec(
    rawFirstThumbUrl || coverUrl || ""
  );
  const serverPrefixMatch = SERVER_PREFIX_REGEX.exec(
    rawFirstThumbUrl || coverUrl || html
  );

  const domGalleryId = ($("#gallery_id").val() ?? "").trim();
  const inlineGalleryIdMatch = INLINE_GALLERY_ID_REGEX.exec(html);
  const galleryId =
    domGalleryId ||
    inlineGalleryIdMatch?.[1] ||
    urlPartsMatch?.[3] ||
    extractGalleryId(fallbackId) ||
    "1";

  const domLoadDir = ($("#load_dir").val() ?? "").trim();
  const inlineLoadDirMatch = INLINE_LOAD_DIR_REGEX.exec(html);
  const loadDir =
    domLoadDir ||
    inlineLoadDirMatch?.[1]?.trim() ||
    urlPartsMatch?.[2] ||
    "001";

  const domLoadId = ($("#load_id").val() ?? "").trim();
  const inlineLoadIdMatch = INLINE_LOAD_ID_REGEX.exec(html);
  const loadId = domLoadId || inlineLoadIdMatch?.[1]?.trim() || undefined;

  const domLoadServer = ($("#load_server").val() ?? "").trim();
  const inlineLoadServerMatch = INLINE_LOAD_SERVER_REGEX.exec(html);
  const explicitServer = domLoadServer || inlineLoadServerMatch?.[1]?.trim();

  // Distinguish legacy load_id (server ID 1..15 when load_dir already has hash) vs modern hash load_id
  const isLegacyServerLoadId =
    Boolean(loadId) &&
    loadDir.includes("/") &&
    /^\d+$/.test(loadId!) &&
    parseInt(loadId!, 10) <= 15;

  let rawServerId =
    explicitServer ||
    urlPartsMatch?.[1] ||
    serverPrefixMatch?.[1] ||
    (isLegacyServerLoadId ? loadId : undefined) ||
    resolveServerFromGalleryId(galleryId);

  if (/^m\d+$/i.test(rawServerId)) {
    rawServerId = rawServerId.slice(1);
  }
  const serverId = rawServerId || resolveServerFromGalleryId(galleryId);

  if (!baseUrl) {
    const cleanServer = serverId.replace(/^m/i, "") || resolveServerFromGalleryId(galleryId);
    const cleanDir = loadDir.replace(TRIM_SLASHES_REGEX, "");
    const cleanHash =
      loadId && !isLegacyServerLoadId && !cleanDir.includes("/")
        ? `${cleanDir}/${loadId.replace(TRIM_SLASHES_REGEX, "")}`
        : cleanDir;
    baseUrl = `https://m${cleanServer}.imhentai.xxx/${cleanHash}/`;
  }

  const cleanBaseUrl = baseUrl.split("?")[0]?.split("#")[0] ?? baseUrl;
  baseUrl = cleanBaseUrl.endsWith("/") ? cleanBaseUrl : `${cleanBaseUrl}/`;

  const { extensionMap, pageDimensions } = parseGthPayloadFromHtml(html, $);

  $("img[data-src*='t.'], img[src*='t.']").each((_i, imgEl) => {
    const src = $(imgEl).attr("data-src") || $(imgEl).attr("src") || "";
    const m = THUMB_PAGENUM_EXT_REGEX.exec(src);
    if (m && m[1] && m[2]) {
      const pNum = m[1];
      const ext = sanitizeImageExtension(m[2]);
      if (!extensionMap[pNum]) {
        extensionMap[pNum] = ext;
      }
    }
  });

  const defaultExt = sanitizeImageExtension(
    detectExtensionFromUrl(rawFirstThumbUrl || coverUrl)
  );

  const domPagesVal = ($("#load_pages").val() ?? "").trim();
  let totalPages = parseInt(domPagesVal, 10);

  if (Number.isNaN(totalPages) || totalPages <= 0) {
    const inlinePagesMatch = INLINE_LOAD_PAGES_REGEX.exec(html);
    if (inlinePagesMatch?.[1]) {
      totalPages = parseInt(inlinePagesMatch[1], 10);
    }
  }

  if (Number.isNaN(totalPages) || totalPages <= 0) {
    const pagesTextMatch = PAGES_TEXT_REGEX.exec($.text());
    if (pagesTextMatch?.[1]) {
      totalPages = parseInt(pagesTextMatch[1], 10);
    }
  }

  if (Number.isNaN(totalPages) || totalPages <= 0) {
    const extKeysCount = Object.keys(extensionMap).length;
    totalPages = extKeysCount > 0 ? extKeysCount : 1;
  }

  return {
    galleryId,
    loadDir,
    loadId: isLegacyServerLoadId ? undefined : loadId,
    serverId,
    totalPages,
    extensionMap,
    pageDimensions:
      Object.keys(pageDimensions).length > 0 ? pageDimensions : undefined,
    defaultExt,
    baseUrl,
  };
}

export function buildChapterPagesFromMeta(
  meta: ImHentaiPageResolutionMeta
): ImHentaiChapterPage[] {
  const count = Math.max(1, meta.totalPages || 1);
  const pages: ImHentaiChapterPage[] = new Array(count);
  const { extensionMap, defaultExt, baseUrl } = meta;
  const safeDefaultExt = sanitizeImageExtension(defaultExt || DEFAULT_IMAGE_EXT);

  let baseCdn = baseUrl?.split("?")[0]?.split("#")[0] ?? baseUrl;
  if (!baseCdn || !baseCdn.startsWith("http")) {
    const cleanServer =
      (meta.serverId || resolveServerFromGalleryId(meta.galleryId))
        .replace(/^m/i, "")
        .trim() || resolveServerFromGalleryId(meta.galleryId);
    const cleanDir = (meta.loadDir || "001").replace(TRIM_SLASHES_REGEX, "");
    const pathSegment =
      meta.loadId && !cleanDir.includes("/")
        ? `${cleanDir}/${meta.loadId.replace(TRIM_SLASHES_REGEX, "")}`
        : cleanDir;
    baseCdn = `https://m${cleanServer}.imhentai.xxx/${pathSegment}/`;
  }
  if (!baseCdn.endsWith("/")) {
    baseCdn += "/";
  }

  for (let pageNumber = 1; pageNumber <= count; pageNumber++) {
    const rawExt = extensionMap[String(pageNumber)] ?? safeDefaultExt;
    const cleanExt = sanitizeImageExtension(rawExt);
    const url = buildImageUrl(baseCdn, pageNumber, cleanExt);
    pages[pageNumber - 1] = {
      url,
      headers: PAGE_IMAGE_HEADERS,
    };
  }

  return pages;
}

export function parseChapterPagesFromHtml(
  html: string,
  fallbackId = "1"
): ImHentaiChapterPage[] {
  const meta = extractPageResolutionMeta(html, fallbackId);
  return buildChapterPagesFromMeta(meta);
}

// ============================================================================
// 2.3 Gallery Detail Parsing (/gallery/{id}/)
// ============================================================================

function parseCounterFromText(raw: string): number | undefined {
  const match = /([\d,]+)/.exec(raw);
  if (!match?.[1]) return undefined;
  const val = parseInt(match[1].replace(/,/g, ""), 10);
  return Number.isFinite(val) && val >= 0 ? val : undefined;
}

export function parseGalleryDetail(
  html: string,
  fallbackId = "1"
): ImHentaiGalleryDetail {
  const $ = cheerio.load(html);
  $(".ranking_list").remove();

  const pageMeta = extractPageResolutionMeta(html, fallbackId, $);
  const id = pageMeta.galleryId || extractGalleryId(fallbackId) || "1";

  const primaryTitle = decodeHtmlEntities(
    $(".right_details h1").first().text() ||
      $("h1").first().text() ||
      `Gallery #${id}`
  );

  const subtitleRaw =
    $(".right_details .subtitle").first().text() ||
    $(".subtitle").first().text() ||
    "";
  const subtitleText = subtitleRaw ? decodeHtmlEntities(subtitleRaw) : "";
  const additionalTitles = subtitleText.length > 0 ? [subtitleText] : [];

  const $coverImg = $("#cover img, .left_cover img").first();
  const rawCover = extractImageSrcFromElement($coverImg);
  const coverImage = rawCover || FALLBACK_COVER_URL;

  const artists: string[] = [];
  const groups: string[] = [];
  const parodies: string[] = [];
  const characters: string[] = [];
  const categories: string[] = [];
  const languages: string[] = [];
  const tags: string[] = [];

  const addUnique = (arr: string[], val: string) => {
    const clean = val.trim();
    if (clean && !arr.includes(clean)) {
      arr.push(clean);
    }
  };

  let totalPages = pageMeta.totalPages;
  let uploadedText: string | undefined;
  let uploadedDate: Date | undefined;

  $(".right_details li, ul.galleries_info li, .galleries_info li").each(
    (_idx, liEl) => {
      const $li = $(liEl);
      const fullText = $li.text().replace(WHITESPACE_REGEX, " ").trim();

      if (PAGES_TEXT_REGEX.test(fullText)) {
        const m = PAGES_TEXT_REGEX.exec(fullText);
        if (m?.[1]) {
          const parsedPages = parseInt(m[1], 10);
          if (!Number.isNaN(parsedPages) && parsedPages > 0) {
            totalPages = parsedPages;
          }
        }
      }

      if (!uploadedText && POSTED_TEXT_REGEX.test(fullText)) {
        const postedMatch = POSTED_TEXT_REGEX.exec(fullText);
        if (postedMatch?.[1]) {
          uploadedText = decodeHtmlEntities(postedMatch[1]);
          uploadedDate = parseRelativeDate(uploadedText);
        }
      }

      const labelText = $li
        .find(".tags_text, span:first-child")
        .first()
        .text()
        .trim()
        .toLowerCase();

      let rowNamespace: string | undefined;
      if (labelText.startsWith("artist") || /^artists?\s*:/i.test(fullText)) {
        rowNamespace = "artist";
      } else if (
        labelText.startsWith("group") ||
        labelText.startsWith("circle") ||
        /^(?:groups?|circles?)\s*:/i.test(fullText)
      ) {
        rowNamespace = "group";
      } else if (
        labelText.startsWith("parod") ||
        /^parod(?:y|ies)\s*:/i.test(fullText)
      ) {
        rowNamespace = "parody";
      } else if (
        labelText.startsWith("character") ||
        /^characters?\s*:/i.test(fullText)
      ) {
        rowNamespace = "character";
      } else if (
        labelText.startsWith("categor") ||
        /^categor(?:y|ies)\s*:/i.test(fullText)
      ) {
        rowNamespace = "category";
      } else if (
        labelText.startsWith("language") ||
        /^languages?\s*:/i.test(fullText)
      ) {
        rowNamespace = "language";
      } else if (labelText.startsWith("tag") || /^tags?\s*:/i.test(fullText)) {
        rowNamespace = "tag";
      }

      $li.find("a").each((_aIdx, aEl) => {
        const extracted = extractCleanTagText($, aEl);
        const ns = extracted.namespace ?? rowNamespace ?? "tag";
        const name = extracted.name;
        if (!name) return;

        switch (ns) {
          case "artist":
            addUnique(artists, name);
            break;
          case "group":
            addUnique(groups, name);
            break;
          case "parody":
            addUnique(parodies, name);
            break;
          case "character":
            addUnique(characters, name);
            break;
          case "category":
            addUnique(categories, name);
            break;
          case "language":
            addUnique(languages, name);
            break;
          default:
            addUnique(tags, name);
            break;
        }
      });
    }
  );

  $(
    '.right_details a.tag, .right_details a[href*="/artist/"], .right_details a[href*="/group/"], .right_details a[href*="/parody/"], .right_details a[href*="/character/"], .right_details a[href*="/category/"], .right_details a[href*="/language/"], .right_details a[href*="/tag/"]'
  ).each((_idx, aEl) => {
    const extracted = extractCleanTagText($, aEl);
    if (!extracted.name) return;
    switch (extracted.namespace) {
      case "artist":
        addUnique(artists, extracted.name);
        break;
      case "group":
        addUnique(groups, extracted.name);
        break;
      case "parody":
        addUnique(parodies, extracted.name);
        break;
      case "character":
        addUnique(characters, extracted.name);
        break;
      case "category":
        addUnique(categories, extracted.name);
        break;
      case "language":
        addUnique(languages, extracted.name);
        break;
      default:
        addUnique(tags, extracted.name);
        break;
    }
  });

  // Extract likes / dislikes / favorites statistics
  const likesRaw = $(
    "#like_btn .badge, #like_btn span, .like_btn .badge, #likes_count, .likes_count"
  )
    .first()
    .text();
  const dislikesRaw = $(
    "#dislike_btn .badge, #dislike_btn span, .dislike_btn .badge, #dislikes_count, .dislikes_count"
  )
    .first()
    .text();
  const favoritesRaw = $(
    "#fav_btn .badge, #fav_btn span, .fav_btn .badge, #fav_count, .fav_count, .favorites_count"
  )
    .first()
    .text();

  const likes = parseCounterFromText(likesRaw);
  const dislikes = parseCounterFromText(dislikesRaw);
  const favorites = parseCounterFromText(favoritesRaw);

  let rating: number | undefined;
  if (likes !== undefined || dislikes !== undefined) {
    const l = likes ?? 0;
    const d = dislikes ?? 0;
    if (l + d > 0) {
      rating = Math.round((l / (l + d)) * 5 * 100) / 100;
    }
  }

  const relatedCards = parseRelatedGalleryCards($, $);
  const relatedItems: Item[] = relatedCards.map((card) => ({
    id: card.id,
    title: card.title,
    subtitle: card.categoryLabel,
    coverImage: card.thumbnailUrl,
    webUrl: card.webUrl,
    rating: ContentRating.ADULT,
  }));

  return {
    ...pageMeta,
    totalPages,
    id,
    title: primaryTitle,
    japaneseTitle: subtitleText || undefined,
    additionalTitles,
    coverImage,
    webUrl: `${BASE_URL}/gallery/${id}/`,
    artists,
    groups,
    parodies,
    characters,
    categories,
    languages,
    tags,
    uploadedText,
    uploadedDate,
    likes,
    dislikes,
    favorites,
    rating,
    relatedItems: relatedItems.length > 0 ? relatedItems : undefined,
  };
}

export function parseRelatedGalleryCards(
  htmlOrCheerio: string | cheerio.CheerioAPI,
  $loaded?: cheerio.CheerioAPI
): ImHentaiGalleryCard[] {
  if (!htmlOrCheerio) {
    return [];
  }
  const $ =
    $loaded ??
    (typeof htmlOrCheerio === "function"
      ? htmlOrCheerio
      : cheerio.load(htmlOrCheerio));

  const $container = $(
    ".related_galleries, #related, #related_galleries, .similar_galleries, #similar"
  );
  if ($container.length === 0) {
    return [];
  }

  return parseGalleryCards($, $container);
}

function buildTagDestination(namespace: string, label: string) {
  return ItemListDestination({ key: `${namespace}:${toUrlSlug(label)}` }, label);
}

export function mapDetailToContent(
  detail: ImHentaiGalleryDetail,
  prefs: ImHentaiUserPreferences
): ImHentaiContent {
  const display = formatGalleryTitleDisplay(
    detail.title,
    detail.japaneseTitle,
    prefs
  );

  const credits: Credit[] = [
    ...detail.artists.map((artist) => ({
      name: artist,
      role: "Artist",
      destination: buildTagDestination("artist", artist),
    })),
    ...detail.groups.map((group) => ({
      name: group,
      role: "Group",
      destination: buildTagDestination("group", group),
    })),
  ];

  const genres: Tag[] = detail.tags.map((tag) => ({
    id: toUrlSlug(tag) || tag.toLowerCase().replace(WHITESPACE_REGEX, "-"),
    title: tag,
    rating: ContentRating.ADULT,
    destination: buildTagDestination("tag", tag),
  }));

  const properties: TagSection[] = [];

  if (detail.parodies.length > 0) {
    properties.push({
      id: "parody",
      title: "Parodies",
      tags: detail.parodies.map((p) => ({
        id: `parody:${toUrlSlug(p)}`,
        title: p,
        destination: buildTagDestination("parody", p),
      })),
    });
  }

  if (detail.characters.length > 0) {
    properties.push({
      id: "character",
      title: "Characters",
      tags: detail.characters.map((c) => ({
        id: `character:${toUrlSlug(c)}`,
        title: c,
        destination: buildTagDestination("character", c),
      })),
    });
  }

  if (detail.artists.length > 0) {
    properties.push({
      id: "artist",
      title: "Artists",
      tags: detail.artists.map((a) => ({
        id: `artist:${toUrlSlug(a)}`,
        title: a,
        destination: buildTagDestination("artist", a),
      })),
    });
  }

  if (detail.groups.length > 0) {
    properties.push({
      id: "group",
      title: "Groups",
      tags: detail.groups.map((g) => ({
        id: `group:${toUrlSlug(g)}`,
        title: g,
        destination: buildTagDestination("group", g),
      })),
    });
  }

  if (detail.categories.length > 0) {
    properties.push({
      id: "category",
      title: "Category",
      tags: detail.categories.map((cat) => ({
        id: `category:${toUrlSlug(cat)}`,
        title: cat,
        destination: buildTagDestination("category", cat),
      })),
    });
  }

  if (detail.languages.length > 0) {
    properties.push({
      id: "language",
      title: "Languages",
      tags: detail.languages.map((lang) => ({
        id: `language:${toUrlSlug(lang)}`,
        title: lang,
        destination: buildTagDestination("language", lang),
      })),
    });
  }

  // ReadingMode & ContentType
  const hasVerticalTag = detail.tags.some((t) =>
    VERTICAL_TAG_SET.has(t.trim().toLowerCase())
  );
  const primaryCategory = detail.categories[0]?.toLowerCase() ?? "";
  const isMangaStyle =
    primaryCategory.includes("doujinshi") || primaryCategory.includes("manga");

  let contentType: ContentType;
  let readingMode: ReadingMode;
  if (hasVerticalTag) {
    const isManhwa = detail.tags.some((t) => {
      const lower = t.trim().toLowerCase();
      return lower === "webtoon" || lower === "manhwa";
    });
    contentType = isManhwa ? ContentType.MANHWA : ContentType.COMIC;
    readingMode = ReadingMode.VERTICAL;
  } else if (isMangaStyle) {
    contentType = ContentType.MANGA;
    readingMode = ReadingMode.PAGED_MANGA;
  } else {
    contentType = ContentType.COMIC;
    readingMode = ReadingMode.PAGED_COMIC;
  }

  const summaryLines: string[] = [];
  if (detail.categories.length > 0) {
    summaryLines.push(`Category: ${detail.categories.join(", ")}`);
  }
  if (detail.parodies.length > 0) {
    summaryLines.push(`Parodies: ${detail.parodies.join(", ")}`);
  }
  if (detail.characters.length > 0) {
    summaryLines.push(`Characters: ${detail.characters.join(", ")}`);
  }
  if (detail.groups.length > 0) {
    summaryLines.push(`Groups: ${detail.groups.join(", ")}`);
  }
  if (detail.artists.length > 0) {
    summaryLines.push(`Artists: ${detail.artists.join(", ")}`);
  }
  if (detail.languages.length > 0) {
    summaryLines.push(`Languages: ${detail.languages.join(", ")}`);
  }
  if (detail.uploadedText) {
    summaryLines.push(`Posted: ${detail.uploadedText}`);
  }
  summaryLines.push(`Pages: ${detail.totalPages}`);

  const additionalDetails: Record<string, string> = {
    Pages: String(detail.totalPages),
  };
  if (detail.categories.length > 0) {
    additionalDetails.Category = detail.categories.join(", ");
  }
  if (detail.languages.length > 0) {
    additionalDetails.Language = detail.languages.join(", ");
  }
  if (detail.uploadedText) {
    additionalDetails.Posted = detail.uploadedText;
  }

  const content: ImHentaiContent = {
    title: display.title,
    coverImage: detail.coverImage,
    webUrl: detail.webUrl,
    rating: ContentRating.ADULT,
    status: ContentStatus.COMPLETED,
    contentType,
    readingMode,
    summary: summaryLines.join("\n"),
    additionalDetails,
    creators: detail.artists,
  };

  if (detail.rating !== undefined || detail.favorites !== undefined) {
    content.statistics = {
      ...(detail.rating !== undefined ? { rating: detail.rating } : {}),
      ...(detail.favorites !== undefined
        ? { favorites: detail.favorites }
        : {}),
    };
  }

  if (display.additionalTitles.length > 0) {
    content.additionalTitles = display.additionalTitles;
  }
  if (credits.length > 0) {
    content.credits = credits;
  }
  if (genres.length > 0) {
    content.genres = genres;
  }
  if (properties.length > 0) {
    content.properties = properties;
  }
  if (detail.characters.length > 0) {
    content.characters = detail.characters.map((name) => ({
      name,
      role: "Character",
      destination: buildTagDestination("character", name),
    }));
  }
  if (detail.relatedItems && detail.relatedItems.length > 0) {
    content.collections = [
      {
        id: "related",
        title: "Related Galleries",
        items: detail.relatedItems,
      },
    ];
  }

  return content;
}

export function buildSingleGalleryChapter(
  detail: Pick<
    ImHentaiGalleryDetail,
    "id" | "totalPages" | "languages" | "uploadedDate"
  >
): Chapter {
  const id = detail.id || "1";
  const langRaw = (detail.languages[0] ?? "en").toLowerCase();
  let language = "en";
  if (langRaw.includes("jap") || langRaw === "jp" || langRaw === "ja") {
    language = "ja";
  } else if (langRaw.includes("span") || langRaw === "es") {
    language = "es";
  } else if (langRaw.includes("fren") || langRaw === "fr") {
    language = "fr";
  } else if (langRaw.includes("kor") || langRaw === "kr" || langRaw === "ko") {
    language = "ko";
  } else if (langRaw.includes("germ") || langRaw === "de") {
    language = "de";
  } else if (langRaw.includes("russ") || langRaw === "ru") {
    language = "ru";
  }

  const pageLabel =
    detail.totalPages > 0 ? ` (${detail.totalPages} pages)` : "";

  return {
    id,
    index: 0,
    number: 1,
    title: `Complete Gallery${pageLabel}`,
    language,
    date: detail.uploadedDate ?? new Date(),
    webUrl: buildGalleryUrl(id),
  };
}

// ============================================================================
// Pure Native IMHentai HTTP & Scraper Client
// ============================================================================

export class ImHentaiScraperClient {
  public readonly client: ReturnType<NetworkClientBuilder["build"]>;
  private readonly galleryCache = new Map<string, CachedGalleryEntry>();

  constructor() {
    const builder = new NetworkClientBuilder()
      .setRateLimit(RATE_LIMIT_PER_SECOND, 1)
      .addRequestInterceptor(async (request: NetworkRequest) => {
        request.headers = {
          ...DEFAULT_HEADERS,
          ...(request.headers ?? {}),
        };
        return request;
      });
    this.client = builder.build();
  }

  public configureImageRequest(request: NetworkRequest): NetworkRequest {
    return {
      ...request,
      headers: {
        ...(request.headers ?? {}),
        ...PAGE_IMAGE_HEADERS,
      },
    };
  }

  public async fetchHtml(url: string): Promise<string> {
    const targetUrl = url.startsWith("http")
      ? url
      : `${BASE_URL}${url.startsWith("/") ? "" : "/"}${url}`;

    const response = await this.client.get(targetUrl, {
      headers: DEFAULT_HEADERS,
    });

    if (isCloudflareChallenge(response)) {
      throw new CloudflareError(CLOUDFLARE_RESOLUTION_URL);
    }

    return typeof response.data === "string"
      ? response.data
      : String(response.data ?? "");
  }

  public async fetchFeedItems(
    feedKey: string,
    page: number,
    prefs?: ImHentaiUserPreferences,
    sortBy?: string
  ): Promise<PagedItemList> {
    const resolvedPrefs = prefs ?? (await getUserPreferences());
    const safePage = Math.max(1, page || 1);
    const route = buildFeedRoute(feedKey, safePage, resolvedPrefs, sortBy);

    const html = await this.fetchHtml(route.url);
    const $ = cheerio.load(html);
    $(".ranking_list").remove();

    const cards = parseGalleryCards($);
    if (cards.length === 0) {
      return {
        items: [],
        isLastPage: true,
      };
    }

    const items = filterAndMapGalleryCards(cards, resolvedPrefs, {
      effectiveLanguage: route.effectiveLanguage,
      enabledCategories: route.enabledCategories,
      blacklistSet: route.blacklistSet,
    });

    const { hasNextPage, total } = parsePaginationMeta(
      html,
      $,
      safePage,
      cards.length
    );

    const result: PagedItemList = {
      items,
      isLastPage: !hasNextPage,
    };
    if (total !== undefined) {
      result.total = total;
    }
    return result;
  }

  public async fetchSearchResults(
    params: ImHentaiExploreParams,
    prefs?: ImHentaiUserPreferences
  ): Promise<PagedItemList> {
    const resolvedPrefs = prefs ?? (await getUserPreferences());
    const safePage = Math.max(1, params.page ?? 1);

    // 1. Direct gallery ID, deep link, or random gallery shortcut
    const directTarget = detectDirectSearchTarget(params);
    if (directTarget) {
      if (safePage > 1) {
        return { items: [], isLastPage: true };
      }

      const targetUrl =
        directTarget.type === "random"
          ? buildRandomUrl()
          : buildGalleryUrl(directTarget.id);
      const html = await this.fetchHtml(targetUrl);
      const detail = parseGalleryDetail(
        html,
        directTarget.type === "gallery" ? directTarget.id : "1"
      );

      this.setCachedGalleryDetail(detail.id, detail);

      const display = formatGalleryTitleDisplay(
        detail.title,
        detail.japaneseTitle,
        resolvedPrefs
      );
      const subtitleParts: string[] = [];
      if (detail.categories[0]) subtitleParts.push(detail.categories[0]);
      if (detail.languages[0]) subtitleParts.push(detail.languages[0]);

      return {
        items: [
          {
            id: detail.id,
            title: display.title,
            subtitle:
              subtitleParts.length > 0 ? subtitleParts.join(" · ") : undefined,
            coverImage: detail.coverImage,
            webUrl: detail.webUrl,
            rating: ContentRating.ADULT,
          },
        ],
        isLastPage: true,
        total: 1,
      };
    }

    // 2. Normal native routing (/home/, /language/, /search/, /advsearch/)
    const route = buildRouteUrl({ ...params, page: safePage }, resolvedPrefs);
    const html = await this.fetchHtml(route.url);
    const $ = cheerio.load(html);
    $(".ranking_list").remove();

    const cards = parseGalleryCards($);
    if (cards.length === 0) {
      return {
        items: [],
        isLastPage: true,
      };
    }

    const items = filterAndMapGalleryCards(cards, resolvedPrefs, {
      effectiveLanguage: route.effectiveLanguage,
      enabledCategories: route.enabledCategories,
      blacklistSet: route.blacklistSet,
    });

    const { hasNextPage, total } = parsePaginationMeta(
      html,
      $,
      safePage,
      cards.length
    );

    const result: PagedItemList = {
      items,
      isLastPage: !hasNextPage,
    };
    if (total !== undefined) {
      result.total = total;
    }
    return result;
  }

  private getCachedGalleryDetail(id: string): ImHentaiGalleryDetail | undefined {
    const entry = this.galleryCache.get(id);
    if (!entry) return undefined;
    if (Date.now() - entry.timestamp >= GALLERY_CACHE_TTL_MS) {
      this.galleryCache.delete(id);
      return undefined;
    }
    return entry.detail;
  }

  private setCachedGalleryDetail(
    id: string,
    detail: ImHentaiGalleryDetail
  ): void {
    if (this.galleryCache.size >= GALLERY_CACHE_MAX_ENTRIES) {
      const oldestKey = this.galleryCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.galleryCache.delete(oldestKey);
      }
    }
    this.galleryCache.set(id, { timestamp: Date.now(), detail });
  }

  public async fetchGalleryDetail(
    contentId: string
  ): Promise<ImHentaiGalleryDetail> {
    const id = extractGalleryId(contentId);
    const cached = this.getCachedGalleryDetail(id);
    if (cached) {
      return cached;
    }

    const url = buildGalleryUrl(id);
    const html = await this.fetchHtml(url);
    const detail = parseGalleryDetail(html, id);

    this.setCachedGalleryDetail(id, detail);
    return detail;
  }

  public async fetchContent(contentId: string): Promise<ImHentaiContent> {
    const [detail, prefs] = await Promise.all([
      this.fetchGalleryDetail(contentId),
      getUserPreferences(),
    ]);
    return mapDetailToContent(detail, prefs);
  }

  public async fetchChapters(contentId: string): Promise<Chapter[]> {
    const id = extractGalleryId(contentId);
    const cached = this.getCachedGalleryDetail(id);
    if (cached) {
      return [buildSingleGalleryChapter(cached)];
    }
    const detail = await this.fetchGalleryDetail(id);
    return [buildSingleGalleryChapter(detail)];
  }

  public async fetchChapterPages(
    contentId: string,
    chapterId: string
  ): Promise<ChapterPage[]> {
    const id = extractGalleryId(contentId || chapterId);
    const cached = this.getCachedGalleryDetail(id);
    if (
      cached &&
      cached.totalPages > 0 &&
      (cached.baseUrl || cached.loadDir)
    ) {
      return buildChapterPagesFromMeta(cached);
    }

    const detail = await this.fetchGalleryDetail(id);
    return buildChapterPagesFromMeta(detail);
  }
}

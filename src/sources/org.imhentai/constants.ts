import { ContentRating as SuwatteContentRating } from "@suwatte/toolchain";
import "./types.js";
import type {
  ImHentaiCategorySlug,
  ImHentaiLanguageSlug,
  ImHentaiSortKey,
  ImHentaiSourceConfiguration,
  ImHentaiTitleDisplay,
} from "./types.js";

// Ensure ContentRating.ADULT is defined as 2 (MATURE) on the runtime enum
(SuwatteContentRating as unknown as Record<string, number>).ADULT =
  SuwatteContentRating.MATURE;

export const ContentRating = SuwatteContentRating;

// ============================================================================
// 1. Source Identity & Manifest Metadata
// ============================================================================

export const SOURCE_ID = "org.imhentai";
export const SOURCE_NAME = "IMHentai";
export const SOURCE_VERSION = 2.0;
export const BASE_URL = "https://imhentai.xxx";
export const VARIANT_ID = "org.imhentai";
export const THUMBNAIL_FILENAME = "imhentai.png";
export const SOURCE_ENVIRONMENT = "jsc" as const;

export const SOURCE_LANGUAGES: readonly string[] = Object.freeze([
  "en",
  "ja",
  "es",
  "fr",
  "ko",
  "de",
  "ru",
]);

export const SOURCE_CONTENT_RATING = ContentRating.ADULT;

export const REFERER_URL = "https://imhentai.xxx/";
export const ORIGIN_URL = "https://imhentai.xxx";
export const CLOUDFLARE_RESOLUTION_URL = "https://imhentai.xxx";
export const FALLBACK_COVER_URL = "https://imhentai.xxx/assets/images/logo.png";
export const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

export const STANDARD_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  Referer: REFERER_URL,
  "User-Agent": DEFAULT_USER_AGENT,
});

export const DEFAULT_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  Referer: REFERER_URL,
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  "User-Agent": DEFAULT_USER_AGENT,
});

export const PAGE_IMAGE_HEADERS: Readonly<Record<string, string>> =
  Object.freeze({
    Referer: REFERER_URL,
    "User-Agent": DEFAULT_USER_AGENT,
  });

export const STATIC_CONFIGURATION: ImHentaiSourceConfiguration = Object.freeze({
  imageReferer: REFERER_URL,
  cloudflareResolutionURL: CLOUDFLARE_RESOLUTION_URL,
  standardHeaders: STANDARD_HEADERS,
});

export const RATE_LIMIT_PER_SECOND = 3;
export const DEFAULT_SERVER_ID = "1";
export const DEFAULT_IMAGE_EXT = "jpg";

export const GALLERY_CACHE_MAX_ENTRIES = 100;
export const GALLERY_CACHE_TTL_MS = 5 * 60 * 1000;

// ============================================================================
// 2. Pre-Compiled Module-Level Regular Expressions
// ============================================================================

export const GALLERY_URL_REGEX =
  /^https?:\/\/(?:www\.)?imhentai\.xxx\/(?:gallery|view)\/(\d+)/i;
export const GALLERY_PATH_REGEX = /\/gallery\/(\d+)/i;
export const VIEW_PATH_REGEX = /\/view\/(\d+)(?:\/(\d+))?/i;
export const HASH_ID_REGEX = /^#(\d+)$/;
export const PREFIX_ID_REGEX = /^id:(\d+)$/i;
export const NUMERIC_ONLY_REGEX = /^\d+$/;

export const LANGUAGE_HREF_REGEX = /\/language\/([^/?#]+)/i;
export const CATEGORY_HREF_REGEX = /\/category\/([^/?#]+)/i;

export const SERVER_FROM_URL_REGEX =
  /https?:\/\/m(\d+)\.imhentai\.xxx\/([^/]+)(?:\/(\d+))?\//i;
export const SERVER_PREFIX_REGEX = /https?:\/\/m(\d+)\.imhentai\.xxx/i;

export const EXT_REGEX = /\.([a-z0-9]+)$/i;
export const TRIM_SLASHES_REGEX = /^\/+|\/+$/g;
export const LEADING_DOT_REGEX = /^\./;
export const HTTP_PREFIX_REGEX = /^http:\/\//i;
export const PROTOCOL_RELATIVE_REGEX = /^\/\//;
export const WHITESPACE_REGEX = /\s+/g;
export const COMMA_SEMICOLON_REGEX = /[,;]/;
export const BRACKET_STRIP_REGEX =
  /\s*(?:\[[^\]]*\]|\([^)]*\)|\{[^}]*\})\s*/g;
export const BRACKET_TOKEN_REGEX = /\[([^\]]+)\]|\(([^)]+)\)/g;
export const BADGE_COUNT_REGEX = /\s+\(\d[\d,]*\)$/;
export const BG_IMAGE_URL_REGEX =
  /background(?:-image)?\s*:\s*url\(\s*['"]?([^'")]+)['"]?\s*\)/i;

export const INLINE_GALLERY_ID_REGEX =
  /['"]?gallery_id['"]?\s*[:=]\s*['"]?(\d+)['"]?/i;
export const INLINE_LOAD_DIR_REGEX =
  /['"]?load_dir['"]?\s*[:=]\s*['"]([^'"]+)['"]/i;
export const INLINE_LOAD_ID_REGEX =
  /['"]?load_id['"]?\s*[:=]\s*['"]?([^'",;\s}]+)['"]?/i;
export const INLINE_LOAD_SERVER_REGEX =
  /['"]?(?:load_server|server_id)['"]?\s*[:=]\s*['"]?([^'",;\s}]+)['"]?/i;
export const INLINE_LOAD_PAGES_REGEX =
  /['"]?load_pages['"]?\s*[:=]\s*['"]?(\d+)['"]?/i;
export const PAGES_TEXT_REGEX = /Pages\s*:\s*(\d+)/i;
export const THUMB_PAGENUM_EXT_REGEX = /\/(\d+)t\.([a-z0-9]+)/i;

export const G_TH_PARSE_JSON_REGEX =
  /g_th\s*=\s*(?:\$\.parseJSON|JSON\.parse)\(\s*(['"])([\s\S]*?)\1\s*\)/i;
export const G_TH_STRING_REGEX = /g_th\s*=\s*(['"])(\{[\s\S]*?\})\1/i;
export const G_TH_OBJECT_REGEX = /g_th\s*=\s*(\{[\s\S]*?\})\s*;/i;
export const G_TH_FALLBACK_ENTRY_REGEX =
  /["']?(\d+)["']?\s*:\s*["']([^"']+)["']/g;

export const RESULTS_TOTAL_REGEX =
  /(?:Results?\s*:\s*|total\s*:\s*)([\d,]+)|([\d,]+)\s+(?:Results?|Galleries)/i;
export const RELATIVE_DATE_REGEX =
  /(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago/i;
export const POSTED_TEXT_REGEX = /(?:Posted|Uploaded)\s*:\s*(.+)/i;

// ============================================================================
// 3. In-App Source Preferences Constants
// ============================================================================

export const PREF_KEYS = {
  LANGUAGE: "pref_language",
  HIDDEN_TAGS: "pref_hidden_tags",
  EXCLUDED_CATEGORIES: "pref_excluded_categories",
  TITLE_DISPLAY: "pref_title_display",
  // Legacy read fallback keys
  LEGACY_LANGUAGE: "content_languages",
  LEGACY_LANGUAGE_OLD: "imhentai_pref_language",
  LEGACY_HIDDEN_TAGS: "custom_blacklist_tags",
  LEGACY_HIDDEN_TAGS_OLD: "custom_tag_blacklist",
  LEGACY_TITLE_DISPLAY: "title_language_preference",
} as const;

export const LANGUAGE_OPTIONS: ReadonlyArray<{
  id: ImHentaiLanguageSlug;
  title: string;
}> = Object.freeze([
  { id: "english", title: "English (Default)" },
  { id: "all", title: "All Languages" },
  { id: "japanese", title: "Japanese" },
  { id: "spanish", title: "Spanish" },
  { id: "french", title: "French" },
  { id: "korean", title: "Korean" },
  { id: "german", title: "German" },
  { id: "russian", title: "Russian" },
  { id: "speechless", title: "Speechless" },
]);

export const SEARCH_LANGUAGE_OPTIONS: ReadonlyArray<{
  id: ImHentaiLanguageSlug;
  title: string;
}> = Object.freeze([
  { id: "all", title: "All Languages" },
  { id: "english", title: "English" },
  { id: "japanese", title: "Japanese" },
  { id: "spanish", title: "Spanish" },
  { id: "french", title: "French" },
  { id: "korean", title: "Korean" },
  { id: "german", title: "German" },
  { id: "russian", title: "Russian" },
  { id: "speechless", title: "Speechless" },
]);

export const DEFAULT_LANGUAGE: ImHentaiLanguageSlug = "english";
export const DEFAULT_HIDDEN_TAGS = "";
export const DEFAULT_EXCLUDED_CATEGORIES: readonly ImHentaiCategorySlug[] =
  Object.freeze([]);
export const DEFAULT_TITLE_DISPLAY: ImHentaiTitleDisplay = "full";

export const LANGUAGE_FLAG_KEYS = Object.freeze([
  "en",
  "jp",
  "es",
  "fr",
  "kr",
  "de",
  "ru",
] as const);

export const LANGUAGE_SLUG_TO_FLAG: Readonly<Record<string, string>> =
  Object.freeze({
    english: "en",
    japanese: "jp",
    spanish: "es",
    french: "fr",
    korean: "kr",
    german: "de",
    russian: "ru",
  });

export const LANGUAGE_LABELS: Readonly<Record<ImHentaiLanguageSlug, string>> =
  Object.freeze({
    all: "All Languages",
    english: "English",
    japanese: "Japanese",
    spanish: "Spanish",
    french: "French",
    korean: "Korean",
    german: "German",
    russian: "Russian",
    speechless: "Speechless",
  });

export const CATEGORY_OPTIONS: ReadonlyArray<{
  id: ImHentaiCategorySlug;
  title: string;
  flag: "d" | "m" | "a" | "g" | "w" | "i";
}> = Object.freeze([
  { id: "doujinshi", title: "Doujinshi", flag: "d" },
  { id: "manga", title: "Manga", flag: "m" },
  { id: "artist-cg", title: "Artist CG", flag: "a" },
  { id: "game-cg", title: "Game CG", flag: "g" },
  { id: "western", title: "Western", flag: "w" },
  { id: "image-set", title: "Image Set", flag: "i" },
]);

export const ALL_CATEGORY_SLUGS: readonly ImHentaiCategorySlug[] = Object.freeze(
  CATEGORY_OPTIONS.map((c) => c.id)
);

export const SEARCH_CATEGORY_FLAG_KEYS = Object.freeze([
  "d",
  "m",
  "a",
  "g",
  "w",
  "i",
] as const);

export const TITLE_DISPLAY_OPTIONS: ReadonlyArray<{
  id: ImHentaiTitleDisplay;
  title: string;
}> = Object.freeze([
  { id: "full", title: "Full Title" },
  { id: "clean", title: "Clean Short Title" },
  { id: "subtitle", title: "Original / Japanese Subtitle" },
]);

// ============================================================================
// 4. Native Feeds, Sorts & Extension Maps
// ============================================================================

export const SORT_OPTIONS: ReadonlyArray<{
  id: ImHentaiSortKey;
  title: string;
}> = Object.freeze([
  { id: "lt", title: "Latest" },
  { id: "pp", title: "Popular" },
  { id: "tr", title: "Top Rated" },
  { id: "dl", title: "Most Downloaded" },
]);

export const BROWSE_FEED_KEYS = {
  DISCOVER: "discover",
  LATEST: "latest",
  POPULAR: "popular",
  TOP_RATED: "top_rated",
  DOWNLOADED: "downloaded",
} as const;

export const HOME_SECTION_KEYS = {
  LATEST: "latest",
  POPULAR: "popular",
  TOP_RATED: "top_rated",
  DOWNLOADED: "downloaded",
} as const;

export const EXTENSION_CODE_MAP: Readonly<Record<string, string>> =
  Object.freeze({
    j: "jpg",
    jpg: "jpg",
    jpeg: "jpg",
    p: "png",
    png: "png",
    w: "webp",
    webp: "webp",
    g: "gif",
    gif: "gif",
    b: "bmp",
    bmp: "bmp",
    a: "avif",
    avif: "avif",
  });

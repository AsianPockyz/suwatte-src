import type {
  ChapterCacheBufferOption,
  ConnectionBrowsingMode,
} from "./types.js";

export const SOURCE_ID = "org.mangadot";
export const SOURCE_NAME = "MangaDotNet";
export const SOURCE_VERSION = 1.0;

export const BASE_URL = "https://mangadot.net";
export const API_BASE = "https://mangadot.net/api";
export const SEARCH_ENDPOINT = `${API_BASE}/search`;
export const SECTION_ENDPOINT_BASE = `${API_BASE}/manga/section`;
export const MANGA_ENDPOINT_BASE = `${API_BASE}/manga`;
export const UPLOADS_ENDPOINT_BASE = `${API_BASE}/uploads`;
export const CHAPTERS_ENDPOINT_BASE = `${API_BASE}/chapters`;

export const REFERER_URL = "https://mangadot.net/";
export const ORIGIN_URL = "https://mangadot.net";
export const CLOUDFLARE_FALLBACK_URL = "https://mangadot.net";
export const FALLBACK_COVER_URL = "https://mangadot.net/icon.png";
export const THUMBNAIL_FILENAME = "mangadot.png";

export const DEFAULT_PAGE_SIZE = 28;
export const RATE_LIMIT_PER_SECOND = 3;

export const MANGA_URL_REGEX =
  /^https?:\/\/(?:(?:www|en)\.)?mangadot\.(?:net|to)\/(?:manga|series)\/(\d+)(?:\/[^?#]*)?(?:[?#].*)?$/i;
export const CHAPTER_ID_PREFIX_REGEX = /^(user|scraper):(\d+)$/i;

export const MOBILE_SAFARI_USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1";

export const DEFAULT_CONNECTION_BROWSING_MODE: ConnectionBrowsingMode =
  "mobile_safari";

export const CONNECTION_BROWSING_MODE_OPTIONS = [
  { id: "mobile_safari", title: "Mobile Safari Mimicry (Recommended)" },
  { id: "standard_native", title: "Standard / Native" },
  { id: "strict_browser", title: "Strict Browser" },
] as const;

export const DEFAULT_CHAPTER_CACHE_BUFFER: ChapterCacheBufferOption = "5m";

export const CHAPTER_CACHE_BUFFER_OPTIONS = [
  { id: "off", title: "Off (Always Fetch Fresh)" },
  { id: "5m", title: "5 Minutes Buffer (Recommended)" },
  { id: "15m", title: "15 Minutes Buffer" },
] as const;

export const CHAPTER_CACHE_BUFFER_DURATION_MS: Readonly<
  Record<ChapterCacheBufferOption, number>
> = Object.freeze({
  off: 0,
  "5m": 5 * 60 * 1000,
  "15m": 15 * 60 * 1000,
});

export const MOBILE_SAFARI_IMAGE_HEADERS: Readonly<Record<string, string>> =
  Object.freeze({
    "User-Agent": MOBILE_SAFARI_USER_AGENT,
    Referer: REFERER_URL,
    Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
  });

export const MOBILE_SAFARI_API_HEADERS: Readonly<Record<string, string>> =
  Object.freeze({
    "User-Agent": MOBILE_SAFARI_USER_AGENT,
    Referer: REFERER_URL,
    Origin: ORIGIN_URL,
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
  });

export const STANDARD_NATIVE_IMAGE_HEADERS: Readonly<Record<string, string>> =
  Object.freeze({
    Referer: REFERER_URL,
  });

export const STANDARD_NATIVE_API_HEADERS: Readonly<Record<string, string>> =
  Object.freeze({
    Referer: REFERER_URL,
    Accept: "application/json, text/plain, */*",
  });

export const STRICT_BROWSER_IMAGE_HEADERS: Readonly<Record<string, string>> =
  Object.freeze({
    "User-Agent": MOBILE_SAFARI_USER_AGENT,
    Referer: REFERER_URL,
    Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Sec-Fetch-Dest": "image",
    "Sec-Fetch-Mode": "no-cors",
    "Sec-Fetch-Site": "same-origin",
  });

export const STRICT_BROWSER_API_HEADERS: Readonly<Record<string, string>> =
  Object.freeze({
    "User-Agent": MOBILE_SAFARI_USER_AGENT,
    Referer: REFERER_URL,
    Origin: ORIGIN_URL,
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
    "Sec-Fetch-Dest": "empty",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Site": "same-origin",
    "Cache-Control": "no-cache",
  });

export function normalizeConnectionBrowsingMode(
  raw: unknown
): ConnectionBrowsingMode {
  if (
    raw === "standard_native" ||
    raw === "strict_browser" ||
    raw === "mobile_safari"
  ) {
    return raw;
  }
  return DEFAULT_CONNECTION_BROWSING_MODE;
}

export function normalizeChapterCacheBuffer(
  raw: unknown
): ChapterCacheBufferOption {
  if (raw === "off" || raw === "5m" || raw === "15m") {
    return raw;
  }
  return DEFAULT_CHAPTER_CACHE_BUFFER;
}

export function getChapterCacheBufferMs(
  option?: ChapterCacheBufferOption | string | null
): number {
  return CHAPTER_CACHE_BUFFER_DURATION_MS[normalizeChapterCacheBuffer(option)];
}

export function getImageHeadersForMode(
  mode?: ConnectionBrowsingMode | string | null
): Record<string, string> {
  switch (normalizeConnectionBrowsingMode(mode)) {
    case "standard_native":
      return { ...STANDARD_NATIVE_IMAGE_HEADERS };
    case "strict_browser":
      return { ...STRICT_BROWSER_IMAGE_HEADERS };
    case "mobile_safari":
    default:
      return { ...MOBILE_SAFARI_IMAGE_HEADERS };
  }
}

export function getApiHeadersForMode(
  mode?: ConnectionBrowsingMode | string | null
): Record<string, string> {
  switch (normalizeConnectionBrowsingMode(mode)) {
    case "standard_native":
      return { ...STANDARD_NATIVE_API_HEADERS };
    case "strict_browser":
      return { ...STRICT_BROWSER_API_HEADERS };
    case "mobile_safari":
    default:
      return { ...MOBILE_SAFARI_API_HEADERS };
  }
}

export const STANDARD_HEADERS: Readonly<Record<string, string>> =
  MOBILE_SAFARI_IMAGE_HEADERS;

export const PREF_KEYS = {
  CONNECTION_BROWSING_MODE: "connection_browsing_mode",
  CHAPTER_CACHE_BUFFER: "chapter_cache_buffer",
  DEDUPLICATE_CHAPTERS: "mangadot_pref_deduplicate_chapters",
  SCANLATOR_WHITELIST: "mangadot_pref_scanlator_whitelist",
  CONTENT_RATINGS: "mangadot_pref_content_ratings",
  SHOW_NSFW: "mangadot_pref_show_nsfw",
  EXCLUDED_GENRES: "mangadot_pref_excluded_genres",
  EXCLUDED_TAGS: "mangadot_pref_excluded_tags",
  ENABLED_FORMATS: "mangadot_pref_enabled_formats",
} as const;

export const CONTENT_RATING_OPTIONS = [
  { id: "safe", title: "Safe (All Audiences)" },
  { id: "suggestive", title: "Suggestive (Ecchi / Mild Fanservice)" },
  { id: "erotica", title: "Erotica / Mature" },
  { id: "pornographic", title: "Pornographic / Adult (18+)" },
] as const;

export const DEFAULT_ALLOWED_CONTENT_RATINGS: readonly string[] = Object.freeze([
  "safe",
  "suggestive",
]);

export const ALL_CONTENT_RATINGS: readonly string[] = Object.freeze([
  "safe",
  "suggestive",
  "erotica",
  "pornographic",
]);

export const NSFW_RATINGS_SET: ReadonlySet<string> = new Set<string>([
  "erotica",
  "pornographic",
]);

export const ADULT_GENRES_SET: ReadonlySet<string> = new Set<string>([
  "adult",
  "hentai",
  "smut",
  "erotica",
  "mature",
  "lolicon",
  "shotacon",
]);

export const FORMAT_PREFERENCE_OPTIONS = [
  { id: "Manga", title: "Manga (Japanese - JP)" },
  { id: "Manhwa", title: "Manhwa (Korean - KR)" },
  { id: "Manhua", title: "Manhua (Chinese - CN)" },
  { id: "OEL", title: "OEL (Original English - EN)" },
] as const;

export const DEFAULT_ENABLED_FORMATS: readonly string[] = Object.freeze([
  "Manga",
  "Manhwa",
  "Manhua",
  "OEL",
]);

export const ORIGIN_TO_FORMAT: Readonly<Record<string, string>> = Object.freeze({
  JP: "Manga",
  JAPAN: "Manga",
  KR: "Manhwa",
  KOREA: "Manhwa",
  CN: "Manhua",
  CHINA: "Manhua",
  TW: "Manhua",
  EN: "OEL",
  ENGLISH: "OEL",
});

export const FORMAT_TO_ORIGIN: Readonly<Record<string, string>> = Object.freeze({
  Manga: "JP",
  Manhwa: "KR",
  Manhua: "CN",
  OEL: "EN",
});

export const MANGADOT_ORIGINS: ReadonlyArray<{ id: string; title: string }> = [
  { id: "all", title: "All" },
  { id: "JP", title: "Manga (Japan)" },
  { id: "KR", title: "Manhwa (Korea)" },
  { id: "CN", title: "Manhua (China)" },
  { id: "EN", title: "OEL / English" },
];

export const MANGADOT_STATUSES: ReadonlyArray<{ id: string; title: string }> = [
  { id: "all", title: "All" },
  { id: "Ongoing", title: "Ongoing" },
  { id: "Completed", title: "Completed" },
  { id: "Hiatus", title: "Hiatus" },
  { id: "Cancelled", title: "Cancelled" },
];

export const MANGADOT_SORT_OPTIONS: ReadonlyArray<{ id: string; title: string }> =
  [
    { id: "latest", title: "Latest Updated" },
    { id: "tracked", title: "Most Tracked" },
    { id: "views", title: "Most Viewed" },
    { id: "rating", title: "Top Rated" },
    { id: "chapters", title: "Most Chapters" },
    { id: "alphabetical", title: "Alphabetical" },
    { id: "relevance", title: "Relevance (Search)" },
  ];

export const MANGADOT_GENRES: ReadonlyArray<{
  id: string;
  title: string;
  nsfw?: boolean;
}> = [
  { id: "Action", title: "Action" },
  { id: "Adventure", title: "Adventure" },
  { id: "Comedy", title: "Comedy" },
  { id: "Drama", title: "Drama" },
  { id: "Fantasy", title: "Fantasy" },
  { id: "Horror", title: "Horror" },
  { id: "Mystery", title: "Mystery" },
  { id: "Psychological", title: "Psychological" },
  { id: "Romance", title: "Romance" },
  { id: "Sci-Fi", title: "Sci-Fi" },
  { id: "Slice of Life", title: "Slice of Life" },
  { id: "Sports", title: "Sports" },
  { id: "Supernatural", title: "Supernatural" },
  { id: "Thriller", title: "Thriller" },
  { id: "Tragedy", title: "Tragedy" },
  { id: "Historical", title: "Historical" },
  { id: "School Life", title: "School Life" },
  { id: "Isekai", title: "Isekai" },
  { id: "Martial Arts", title: "Martial Arts" },
  { id: "Mecha", title: "Mecha" },
  { id: "Music", title: "Music" },
  { id: "Cooking", title: "Cooking" },
  { id: "Medical", title: "Medical" },
  { id: "Crime", title: "Crime" },
  { id: "Shounen", title: "Shounen" },
  { id: "Shoujo", title: "Shoujo" },
  { id: "Seinen", title: "Seinen" },
  { id: "Josei", title: "Josei" },
  { id: "Boys Love", title: "Boys Love" },
  { id: "Girls Love", title: "Girls Love" },
  { id: "Shounen Ai", title: "Shounen Ai" },
  { id: "Shoujo Ai", title: "Shoujo Ai" },
  { id: "Harem", title: "Harem" },
  { id: "Reverse Harem", title: "Reverse Harem" },
  { id: "Gender Bender", title: "Gender Bender" },
  { id: "Ecchi", title: "Ecchi" },
  { id: "Doujinshi", title: "Doujinshi" },
  { id: "One Shot", title: "One Shot" },
  { id: "Murim", title: "Murim" },
  { id: "Wuxia", title: "Wuxia" },
  { id: "Cultivation", title: "Cultivation" },
  { id: "Adult", title: "Adult", nsfw: true },
  { id: "Mature", title: "Mature", nsfw: true },
  { id: "Erotica", title: "Erotica", nsfw: true },
  { id: "Smut", title: "Smut", nsfw: true },
  { id: "Hentai", title: "Hentai", nsfw: true },
];

export const MANGADOT_TAGS: ReadonlyArray<{
  id: string;
  title: string;
  nsfw?: boolean;
}> = [
  { id: "School", title: "School" },
  { id: "Full Color", title: "Full Color" },
  { id: "Web Comic", title: "Web Comic" },
  { id: "Longstrip", title: "Longstrip" },
  { id: "Female Lead", title: "Female Lead" },
  { id: "Male Lead", title: "Male Lead" },
  { id: "Female Protagonist", title: "Female Protagonist" },
  { id: "Male Protagonist", title: "Male Protagonist" },
  { id: "Based on a Web Novel", title: "Based on a Web Novel" },
  { id: "Based on a Novel", title: "Based on a Novel" },
  { id: "Magic", title: "Magic" },
  { id: "High School", title: "High School" },
  { id: "Isekai", title: "Isekai" },
  { id: "Reincarnation", title: "Reincarnation" },
  { id: "Regression", title: "Regression" },
  { id: "Time Travel", title: "Time Travel" },
  { id: "Revenge", title: "Revenge" },
  { id: "Villainess", title: "Villainess" },
  { id: "Overpowered", title: "Overpowered" },
  { id: "Dungeon", title: "Dungeon" },
  { id: "System", title: "System" },
  { id: "Survival", title: "Survival" },
  { id: "Demons", title: "Demons" },
  { id: "Monsters", title: "Monsters" },
  { id: "Vampires", title: "Vampires" },
  { id: "Zombies", title: "Zombies" },
  { id: "Military", title: "Military" },
  { id: "Video Games", title: "Video Games" },
  { id: "Virtual Reality", title: "Virtual Reality" },
  { id: "Royalty", title: "Royalty" },
  { id: "Age Gap", title: "Age Gap" },
  { id: "Childhood Friends", title: "Childhood Friends" },
  { id: "Gore", title: "Gore" },
  { id: "Nudity", title: "Nudity", nsfw: true },
  { id: "Yaoi", title: "Yaoi", nsfw: true },
  { id: "Yuri", title: "Yuri" },
];

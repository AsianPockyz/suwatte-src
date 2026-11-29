import type {
  ChapterCacheBufferOption,
  ConnectionBrowsingMode,
} from "./types.js";

export const SOURCE_ID = "org.weebcentral";
export const SOURCE_NAME = "Weeb Central";
export const SOURCE_VERSION = 1.0;

export const BASE_URL = "https://weebcentral.com";
export const REFERER_URL = "https://weebcentral.com/";
export const ORIGIN_URL = "https://weebcentral.com";
export const CLOUDFLARE_FALLBACK_URL = "https://weebcentral.com";
export const FALLBACK_COVER_URL =
  "https://weebcentral.com/static/images/brand.png";
export const THUMBNAIL_FILENAME = "weebcentral.png";

export const SEARCH_DATA_ENDPOINT = `${BASE_URL}/search/data`;
export const HOT_UPDATES_ENDPOINT = `${BASE_URL}/hot-updates`;
export const LATEST_UPDATES_ENDPOINT = `${BASE_URL}/latest-updates`;
export const SERIES_BASE_URL = `${BASE_URL}/series`;
export const CHAPTERS_BASE_URL = `${BASE_URL}/chapters`;

export const DEFAULT_PAGE_SIZE = 32;
export const RATE_LIMIT_PER_SECOND = 2;

export const SERIES_URL_REGEX =
  /^https?:\/\/(?:www\.)?weebcentral\.com\/series\/([^/?#]+)/i;
export const CHAPTER_URL_REGEX =
  /^https?:\/\/(?:www\.)?weebcentral\.com\/chapters\/([^/?#]+)/i;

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
  { id: "off", title: "Off (No Buffer)" },
  { id: "5m", title: "5 Minutes Buffer (Default)" },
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

export const MOBILE_SAFARI_PAGE_HEADERS: Readonly<Record<string, string>> =
  Object.freeze({
    "User-Agent": MOBILE_SAFARI_USER_AGENT,
    Referer: REFERER_URL,
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
  });

export const STANDARD_NATIVE_IMAGE_HEADERS: Readonly<Record<string, string>> =
  Object.freeze({
    Referer: REFERER_URL,
  });

export const STANDARD_NATIVE_PAGE_HEADERS: Readonly<Record<string, string>> =
  Object.freeze({
    Referer: REFERER_URL,
    Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
  });

export const STRICT_BROWSER_IMAGE_HEADERS: Readonly<Record<string, string>> =
  Object.freeze({
    "User-Agent": MOBILE_SAFARI_USER_AGENT,
    Referer: REFERER_URL,
    Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Sec-Fetch-Dest": "image",
    "Sec-Fetch-Mode": "no-cors",
    "Sec-Fetch-Site": "cross-site",
  });

export const STRICT_BROWSER_PAGE_HEADERS: Readonly<Record<string, string>> =
  Object.freeze({
    "User-Agent": MOBILE_SAFARI_USER_AGENT,
    Referer: REFERER_URL,
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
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

export function getPageHeadersForMode(
  mode?: ConnectionBrowsingMode | string | null
): Record<string, string> {
  switch (normalizeConnectionBrowsingMode(mode)) {
    case "standard_native":
      return { ...STANDARD_NATIVE_PAGE_HEADERS };
    case "strict_browser":
      return { ...STRICT_BROWSER_PAGE_HEADERS };
    case "mobile_safari":
    default:
      return { ...MOBILE_SAFARI_PAGE_HEADERS };
  }
}

export const getApiHeadersForMode = getPageHeadersForMode;

export const STANDARD_HEADERS: Readonly<Record<string, string>> =
  MOBILE_SAFARI_IMAGE_HEADERS;

export const PREF_KEYS = {
  CONNECTION_BROWSING_MODE: "connection_browsing_mode",
  CHAPTER_CACHE_BUFFER: "chapter_cache_buffer",
  ENABLED_FORMATS: "weebcentral_pref_enabled_formats",
  SHOW_ADULT: "weebcentral_pref_show_adult",
  EXCLUDED_TAGS: "weebcentral_pref_excluded_tags",
} as const;

export const FORMAT_PREFERENCE_OPTIONS = [
  { id: "Manga", title: "Manga (Japanese comics)" },
  { id: "Manhwa", title: "Manhwa (Korean webtoons)" },
  { id: "Manhua", title: "Manhua (Chinese comics)" },
  { id: "OEL", title: "OEL (Original English Language)" },
] as const;

export const DEFAULT_ENABLED_FORMATS: readonly string[] = Object.freeze([
  "Manga",
  "Manhwa",
  "Manhua",
  "OEL",
]);

export const WEEBCENTRAL_FORMATS: ReadonlyArray<{ id: string; title: string }> =
  [
    { id: "all", title: "All" },
    { id: "Manga", title: "Manga" },
    { id: "Manhwa", title: "Manhwa" },
    { id: "Manhua", title: "Manhua" },
    { id: "OEL", title: "OEL" },
  ];

export const WEEBCENTRAL_STATUSES: ReadonlyArray<{
  id: string;
  title: string;
}> = [
  { id: "all", title: "All" },
  { id: "Ongoing", title: "Ongoing" },
  { id: "Complete", title: "Completed" },
  { id: "Hiatus", title: "Hiatus" },
  { id: "Canceled", title: "Canceled" },
];

export const WEEBCENTRAL_TAGS: ReadonlyArray<{
  id: string;
  title: string;
  nsfw?: boolean;
}> = [
  { id: "Action", title: "Action" },
  { id: "Adult", title: "Adult", nsfw: true },
  { id: "Adventure", title: "Adventure" },
  { id: "Comedy", title: "Comedy" },
  { id: "Doujinshi", title: "Doujinshi", nsfw: true },
  { id: "Drama", title: "Drama" },
  { id: "Ecchi", title: "Ecchi", nsfw: true },
  { id: "Fantasy", title: "Fantasy" },
  { id: "Gender Bender", title: "Gender Bender" },
  { id: "Harem", title: "Harem" },
  { id: "Hentai", title: "Hentai", nsfw: true },
  { id: "Historical", title: "Historical" },
  { id: "Horror", title: "Horror" },
  { id: "Isekai", title: "Isekai" },
  { id: "Josei", title: "Josei" },
  { id: "Lolicon", title: "Lolicon", nsfw: true },
  { id: "Martial Arts", title: "Martial Arts" },
  { id: "Mature", title: "Mature", nsfw: true },
  { id: "Mecha", title: "Mecha" },
  { id: "Mystery", title: "Mystery" },
  { id: "Psychological", title: "Psychological" },
  { id: "Romance", title: "Romance" },
  { id: "School Life", title: "School Life" },
  { id: "Sci-fi", title: "Sci-fi" },
  { id: "Seinen", title: "Seinen" },
  { id: "Shotacon", title: "Shotacon", nsfw: true },
  { id: "Shoujo", title: "Shoujo" },
  { id: "Shoujo Ai", title: "Shoujo Ai" },
  { id: "Shounen", title: "Shounen" },
  { id: "Shounen Ai", title: "Shounen Ai" },
  { id: "Slice of Life", title: "Slice of Life" },
  { id: "Smut", title: "Smut", nsfw: true },
  { id: "Sports", title: "Sports" },
  { id: "Supernatural", title: "Supernatural" },
  { id: "Tragedy", title: "Tragedy" },
  { id: "Yaoi", title: "Yaoi" },
  { id: "Yuri", title: "Yuri" },
];

export const ADULT_TAGS_SET: ReadonlySet<string> = new Set(
  WEEBCENTRAL_TAGS.filter((tag) => tag.nsfw).map((tag) =>
    tag.id.toLowerCase()
  )
);

export const WEEBCENTRAL_SORT_OPTIONS: ReadonlyArray<{
  id: string;
  title: string;
}> = [
  { id: "Best Match", title: "Best Match" },
  { id: "Popularity", title: "Popularity" },
  { id: "Subscribers", title: "Subscribers" },
  { id: "Latest Updates", title: "Latest Updates" },
  { id: "Recently Added", title: "Recently Added" },
  { id: "Alphabet", title: "Alphabetical" },
];

export const WEEBCENTRAL_ADULT_OPTIONS: ReadonlyArray<{
  id: string;
  title: string;
}> = [
  { id: "Any", title: "Any" },
  { id: "False", title: "Hide Adult" },
  { id: "True", title: "Adult Only" },
];

export const WEEBCENTRAL_OFFICIAL_OPTIONS: ReadonlyArray<{
  id: string;
  title: string;
}> = [
  { id: "Any", title: "Any" },
  { id: "True", title: "Official Only" },
  { id: "False", title: "Unofficial Only" },
];

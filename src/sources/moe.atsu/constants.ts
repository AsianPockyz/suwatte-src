import type {
  ChapterCacheBufferOption,
  ConnectionBrowsingMode,
  ImageQualityFormat,
} from "./types.js";

export const SOURCE_ID = "moe.atsu";
export const SOURCE_NAME = "Atsumaru";
export const SOURCE_VERSION = 2.9;

export const BASE_URL = "https://atsu.moe";
export const API_BASE = "https://atsu.moe/api";
export const SEARCH_ENDPOINT = `${BASE_URL}/collections/manga/documents/search`;
export const CDN_STATIC_BASE = "https://cdn.atsu.moe/static";

export const REFERER_URL = "https://atsu.moe/";
export const ORIGIN_URL = "https://atsu.moe";
export const CLOUDFLARE_FALLBACK_URL = "https://atsu.moe";
export const FALLBACK_COVER_URL = "https://atsu.moe/favicon.ico";

export const DEFAULT_PAGE_SIZE = 40;
export const RATE_LIMIT_PER_SECOND = 2;

export const MANGA_URL_REGEX = /^https?:\/\/(?:www\.)?atsu\.moe\/manga\/([^/?#]+)/i;
export const NOVEL_URL_REGEX = /^https?:\/\/(?:www\.)?atsu\.moe\/novel\/([^/?#]+)/i;
export const CONTENT_URL_REGEX =
  /^https?:\/\/(?:www\.)?atsu\.moe\/(manga|novel)\/([^/?#]+)/i;

export const MOBILE_SAFARI_USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1";

export const DEFAULT_CONNECTION_BROWSING_MODE: ConnectionBrowsingMode =
  "mobile_safari";

export const CONNECTION_BROWSING_MODE_OPTIONS = [
  { id: "mobile_safari", title: "Mobile Safari Mimicry (Recommended)" },
  { id: "standard_native", title: "Standard / Native" },
  { id: "strict_browser", title: "Strict Browser" },
  { id: "official_app", title: "Mimic Official App" },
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

export interface AndroidDeviceProfile {
  readonly manufacturer: string;
  readonly model: string;
  readonly release: string;
}

export const OFFICIAL_APP_VERSION = "1.0.61";

export const OFFICIAL_APP_DEVICE_PROFILES: readonly AndroidDeviceProfile[] =
  Object.freeze([
    Object.freeze({ manufacturer: "Google", model: "Pixel 9", release: "15" }),
    Object.freeze({ manufacturer: "Samsung", model: "SM-S931B", release: "15" }),
    Object.freeze({ manufacturer: "OnePlus", model: "CPH2653", release: "15" }),
    Object.freeze({
      manufacturer: "Motorola",
      model: "moto g84 5G",
      release: "14",
    }),
  ]);

export function formatOfficialAppUserAgent(
  profile: AndroidDeviceProfile
): string {
  return `AtsuAndroid/${OFFICIAL_APP_VERSION} (${profile.manufacturer} ${profile.model}; Android ${profile.release})`;
}

export const SELECTED_OFFICIAL_APP_DEVICE: AndroidDeviceProfile =
  OFFICIAL_APP_DEVICE_PROFILES[
    Math.floor(Math.random() * OFFICIAL_APP_DEVICE_PROFILES.length)
  ] ?? OFFICIAL_APP_DEVICE_PROFILES[0]!;

export const OFFICIAL_APP_API_USER_AGENT = formatOfficialAppUserAgent(
  SELECTED_OFFICIAL_APP_DEVICE
);

export const OFFICIAL_APP_IMAGE_USER_AGENT =
  "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Mobile Safari/537.36";

export const OFFICIAL_APP_API_HEADERS: Readonly<Record<string, string>> =
  Object.freeze({
    "User-Agent": OFFICIAL_APP_API_USER_AGENT,
  });

export const OFFICIAL_APP_IMAGE_HEADERS: Readonly<Record<string, string>> =
  Object.freeze({
    "User-Agent": OFFICIAL_APP_IMAGE_USER_AGENT,
    Referer: REFERER_URL,
    Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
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
    "Sec-Fetch-Site": "same-site",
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
    raw === "mobile_safari" ||
    raw === "official_app"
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

export const WEBP_ACCEPT_HEADER = "image/webp,image/apng,image/*,*/*;q=0.8";

export function getImageHeadersForMode(
  mode?: ConnectionBrowsingMode | string | null,
  imageFormat?: ImageQualityFormat | string | null
): Record<string, string> {
  const normalizedMode = normalizeConnectionBrowsingMode(mode);
  if (normalizedMode === "standard_native") {
    return { ...STANDARD_NATIVE_IMAGE_HEADERS };
  }

  let headers: Record<string, string>;
  switch (normalizedMode) {
    case "strict_browser":
      headers = { ...STRICT_BROWSER_IMAGE_HEADERS };
      break;
    case "official_app":
      headers = { ...OFFICIAL_APP_IMAGE_HEADERS };
      break;
    case "mobile_safari":
    default:
      headers = { ...MOBILE_SAFARI_IMAGE_HEADERS };
      break;
  }

  if (imageFormat === "webp") {
    headers.Accept = WEBP_ACCEPT_HEADER;
  }

  return headers;
}

export function getApiHeadersForMode(
  mode?: ConnectionBrowsingMode | string | null
): Record<string, string> {
  switch (normalizeConnectionBrowsingMode(mode)) {
    case "standard_native":
      return { ...STANDARD_NATIVE_API_HEADERS };
    case "strict_browser":
      return { ...STRICT_BROWSER_API_HEADERS };
    case "official_app":
      return { ...OFFICIAL_APP_API_HEADERS };
    case "mobile_safari":
    default:
      return { ...MOBILE_SAFARI_API_HEADERS };
  }
}

export const STANDARD_HEADERS: Readonly<Record<string, string>> =
  MOBILE_SAFARI_IMAGE_HEADERS;

export const DEFAULT_HEADERS: Readonly<Record<string, string>> =
  MOBILE_SAFARI_API_HEADERS;

export const IMAGE_HEADERS: Readonly<Record<string, string>> =
  MOBILE_SAFARI_IMAGE_HEADERS;

export const PAGE_IMAGE_HEADERS: Readonly<Record<string, string>> =
  MOBILE_SAFARI_IMAGE_HEADERS;

export const PREF_KEYS = {
  IMAGE_FORMAT: "atsu_pref_image_format",
  CONNECTION_BROWSING_MODE: "connection_browsing_mode",
  CHAPTER_CACHE_BUFFER: "chapter_cache_buffer",
  DEDUPLICATE_CHAPTERS: "atsu_pref_deduplicate_chapters",
  SCANLATOR_WHITELIST: "atsu_pref_scanlator_whitelist",
  SHOW_NSFW: "atsu_pref_show_nsfw",
  CONTENT_RATINGS: "atsu_pref_content_ratings",
  EXCLUDED_GENRES: "atsu_pref_excluded_genres",
  EXCLUDED_TAGS: "atsu_pref_excluded_tags",
  ENABLED_FORMATS: "atsu_pref_enabled_formats",
} as const;

export const FORMAT_PREFERENCE_OPTIONS = [
  { id: "Manga", title: "Manga (Japanese graphic comics)" },
  { id: "Manhwa", title: "Manhwa (Korean webtoons)" },
  { id: "Manhua", title: "Manhua (Chinese comics)" },
  { id: "Novel", title: "Novel (Light novels and web novels)" },
  { id: "OEL", title: "OEL (Original English Language webcomics)" },
  {
    id: "OTHER",
    title: "OTHER (Anthologies, doujinshi, and miscellaneous works)",
  },
] as const;

export const DEFAULT_ENABLED_FORMATS: readonly string[] = Object.freeze([
  "Manga",
  "Manhwa",
  "Manhua",
]);

export const CONTENT_RATING_OPTIONS = [
  { id: "Safe", title: "Safe (All Audiences)" },
  { id: "Suggestive", title: "Suggestive (Ecchi / Mild Fanservice)" },
  { id: "Erotica", title: "Erotica / Mature" },
  { id: "Adult", title: "Adult / Pornographic (18+)" },
] as const;

export const DEFAULT_ALLOWED_CONTENT_RATINGS: readonly string[] = Object.freeze([
  "Safe",
  "Suggestive",
]);

export const ALL_CONTENT_RATINGS: readonly string[] = Object.freeze([
  "Safe",
  "Suggestive",
  "Erotica",
  "Adult",
]);

export const NSFW_RATINGS_SET: ReadonlySet<string> = new Set<string>([
  "Erotica",
  "Adult",
]);

export const IMAGE_FORMAT_OPTIONS = [
  { id: "webp", title: "WebP (Bandwidth / Battery Saving)" },
  { id: "original", title: "Original / AVIF (Maximum Resolution)" },
] as const;

export const ATSU_GENRES: ReadonlyArray<{ id: string; title: string; nsfw?: boolean }> = [
  { id: "39", title: "Action" },
  { id: "37", title: "Adventure" },
  { id: "180", title: "Boys Love" },
  { id: "6", title: "Comedy" },
  { id: "31", title: "Drama" },
  { id: "36", title: "Fantasy" },
  { id: "4", title: "Girls Love" },
  { id: "45", title: "Historical" },
  { id: "44", title: "Horror" },
  { id: "29", title: "Martial Arts" },
  { id: "32", title: "Mystery" },
  { id: "18", title: "Psychological" },
  { id: "9", title: "Romance" },
  { id: "1", title: "Sci-Fi" },
  { id: "7", title: "Slice of Life" },
  { id: "22", title: "Supernatural" },
  { id: "19", title: "Thriller" },
  { id: "5", title: "Tragedy" },
  { id: "46", title: "Adult", nsfw: true },
  { id: "41", title: "Smut", nsfw: true },
  { id: "10", title: "Hentai", nsfw: true },
];

export const ATSU_THEMES: ReadonlyArray<{ id: string; title: string }> = [
  { id: "94", title: "Isekai" },
  { id: "126", title: "Reincarnation" },
  { id: "3495", title: "Regressor Protagonist" },
  { id: "748", title: "Age Regression" },
  { id: "1010", title: "Transmigration" },
  { id: "249", title: "Time Travel" },
  { id: "3962", title: "Time Traveler" },
  { id: "363", title: "Cultivation" },
  { id: "337", title: "Swordplay" },
  { id: "121", title: "Magic" },
  { id: "528", title: "Necromancy" },
  { id: "236", title: "Super Powers" },
  { id: "883", title: "Special Ability" },
  { id: "267", title: "Video Games" },
  { id: "399", title: "Game Elements" },
  { id: "1171", title: "Level System" },
  { id: "500", title: "Dungeon" },
  { id: "594", title: "Virtual Reality" },
  { id: "42", title: "School Life" },
  { id: "854", title: "Academy" },
  { id: "162", title: "High School" },
  { id: "257", title: "College" },
  { id: "160", title: "Demons" },
  { id: "395", title: "Monsters" },
  { id: "176", title: "Gods" },
  { id: "229", title: "Ghosts" },
  { id: "252", title: "Vampires" },
  { id: "413", title: "Zombies" },
  { id: "12", title: "Gender Bender" },
  { id: "167", title: "Crossdressing" },
  { id: "30", title: "Sports" },
  { id: "11", title: "Mecha" },
  { id: "265", title: "Survival" },
  { id: "230", title: "Military" },
  { id: "353", title: "Mafia" },
  { id: "352", title: "Yakuza" },
  { id: "227", title: "Revenge" },
  { id: "266", title: "Villainess" },
  { id: "419", title: "Anti-Hero" },
  { id: "1064", title: "Weak to Strong" },
  { id: "3236", title: "Overpowered" },
  { id: "67", title: "Strong Male Lead" },
  { id: "69", title: "Strong Female Lead" },
  { id: "20", title: "Harem" },
  { id: "163", title: "Female Harem" },
  { id: "165", title: "Reverse Harem" },
  { id: "125", title: "Love Triangle" },
  { id: "106", title: "Age Gap" },
  { id: "97", title: "Childhood Friends" },
  { id: "226", title: "Unrequited Love" },
  { id: "16", title: "Yaoi" },
  { id: "33", title: "Yuri" },
  { id: "23", title: "Shounen Ai" },
  { id: "47", title: "Shoujo Ai" },
  { id: "118", title: "Omegaverse" },
  { id: "232", title: "Netorare" },
  { id: "262", title: "Gore" },
  { id: "830", title: "Violence" },
  { id: "127", title: "Nobility" },
  { id: "128", title: "Royalty" },
  { id: "450", title: "European Ambience" },
  { id: "261", title: "Urban Fantasy" },
  { id: "642", title: "Fantasy World" },
  { id: "235", title: "Bullying" },
  { id: "313", title: "Tsundere" },
  { id: "315", title: "Yandere" },
  { id: "38", title: "Shounen" },
  { id: "8", title: "Seinen" },
  { id: "40", title: "Shoujo" },
  { id: "43", title: "Josei" },
  { id: "57", title: "Full Color" },
  { id: "93", title: "Longstrip" },
  { id: "74", title: "Based on a Web Novel" },
  { id: "75", title: "Based on a Novel" },
  { id: "76", title: "Based on a Light Novel" },
  { id: "166", title: "Adapted to Anime" },
];

export const ATSU_FORMATS: ReadonlyArray<{ id: string; title: string }> = [
  { id: "all", title: "All" },
  { id: "Manga", title: "Manga" },
  { id: "Manhwa", title: "Manhwa" },
  { id: "Manhua", title: "Manhua" },
  { id: "Novel", title: "Novel" },
  { id: "OEL", title: "OEL" },
  { id: "OTHER", title: "OTHER" },
];

export const ATSU_STATUSES: ReadonlyArray<{ id: string; title: string }> = [
  { id: "all", title: "All" },
  { id: "Ongoing", title: "Ongoing" },
  { id: "Completed", title: "Completed" },
  { id: "Hiatus", title: "Hiatus" },
  { id: "Canceled", title: "Cancelled" },
];

export const ATSU_SORT_OPTIONS: ReadonlyArray<{ id: string; title: string }> = [
  { id: "trending", title: "Trending" },
  { id: "popular_daily", title: "Popular (Today)" },
  { id: "popular_weekly", title: "Popular (This Week)" },
  { id: "popular_monthly", title: "Popular (This Month)" },
  { id: "popular_all", title: "Popular (All Time)" },
  { id: "bookmarked_daily", title: "Most Bookmarked (Today)" },
  { id: "bookmarked_weekly", title: "Most Bookmarked (This Week)" },
  { id: "bookmarked_monthly", title: "Most Bookmarked (This Month)" },
  { id: "bookmarked_all", title: "Most Bookmarked (All Time)" },
  { id: "mbRating", title: "Highest Rated" },
  { id: "updatedAt", title: "Latest Updated" },
  { id: "dateAdded", title: "Recently Added" },
  { id: "title_asc", title: "Alphabetical (A-Z)" },
  { id: "title_desc", title: "Alphabetical (Z-A)" },
];

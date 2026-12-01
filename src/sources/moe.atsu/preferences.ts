import {
  type PopulatedForm,
  type UIForm,
  UIKeyboardType,
  UIPicker,
  type UIPickerProps,
  UISelect,
  UITextField,
  UIToggle,
} from "@suwatte/toolchain";
import {
  ALL_CONTENT_RATINGS,
  ATSU_GENRES,
  ATSU_THEMES,
  CHAPTER_CACHE_BUFFER_OPTIONS,
  CONNECTION_BROWSING_MODE_OPTIONS,
  CONTENT_RATING_OPTIONS,
  DEFAULT_ALLOWED_CONTENT_RATINGS,
  DEFAULT_CHAPTER_CACHE_BUFFER,
  DEFAULT_CONNECTION_BROWSING_MODE,
  DEFAULT_ENABLED_FORMATS,
  FORMAT_PREFERENCE_OPTIONS,
  getApiHeadersForMode,
  getChapterCacheBufferMs,
  getImageHeadersForMode,
  IMAGE_FORMAT_OPTIONS,
  normalizeChapterCacheBuffer,
  normalizeConnectionBrowsingMode,
  NSFW_RATINGS_SET,
  PREF_KEYS,
} from "./constants.js";
import type {
  AtsuUserPreferences,
  ChapterCacheBufferOption,
  ConnectionBrowsingMode,
  ImageQualityFormat,
} from "./types.js";

export {
  getApiHeadersForMode,
  getChapterCacheBufferMs,
  getImageHeadersForMode,
  normalizeChapterCacheBuffer,
  normalizeConnectionBrowsingMode,
};

export enum PreferenceType {
  SELECT = "picker",
  MULTI_SELECT = "select",
  TOGGLE = "toggle",
  TEXT = "textfield",
}

// Pre-allocated static UI option lists to avoid re-mapping on every settings menu open
const UI_IMAGE_FORMAT_OPTIONS = IMAGE_FORMAT_OPTIONS.map((opt) => ({
  id: opt.id,
  title: opt.title,
}));

const UI_CONNECTION_BROWSING_MODE_OPTIONS =
  CONNECTION_BROWSING_MODE_OPTIONS.map((opt) => ({
    id: opt.id,
    title: opt.title,
  }));

const UI_CHAPTER_CACHE_BUFFER_OPTIONS = CHAPTER_CACHE_BUFFER_OPTIONS.map(
  (opt) => ({
    id: opt.id,
    title: opt.title,
  })
);

const UI_CONTENT_RATING_OPTIONS = CONTENT_RATING_OPTIONS.map((opt) => ({
  id: opt.id,
  title: opt.title,
}));

const UI_GENRE_OPTIONS = ATSU_GENRES.map((g) => ({
  id: g.id,
  title: g.title,
}));

const UI_THEME_OPTIONS = ATSU_THEMES.map((t) => ({
  id: t.id,
  title: t.title,
}));

const UI_FORMAT_PREFERENCE_OPTIONS = FORMAT_PREFERENCE_OPTIONS.map((opt) => ({
  id: opt.id,
  title: opt.title,
}));

function createDefaultPreferences(): AtsuUserPreferences {
  return {
    imageFormat: "webp",
    connectionBrowsingMode: DEFAULT_CONNECTION_BROWSING_MODE,
    chapterCacheBuffer: DEFAULT_CHAPTER_CACHE_BUFFER,
    deduplicateChapters: true,
    scanlatorWhitelist: ["Asura", "Official"],
    showNsfw: false,
    contentRatings: [...DEFAULT_ALLOWED_CONTENT_RATINGS],
    excludedGenres: [],
    excludedTags: [],
    enabledFormats: [...DEFAULT_ENABLED_FORMATS],
  };
}

let memoryPreferences: AtsuUserPreferences = createDefaultPreferences();

let isHydrated = false;
let hydrationGeneration = 0;
let inflightHydration: Promise<AtsuUserPreferences> | null = null;
const preferenceInvalidationListeners = new Set<() => void>();

export function registerPreferencesInvalidationListener(
  listener: () => void
): () => void {
  preferenceInvalidationListeners.add(listener);
  return () => {
    preferenceInvalidationListeners.delete(listener);
  };
}

export function invalidatePreferencesCache(): void {
  hydrationGeneration += 1;
  isHydrated = false;
  inflightHydration = null;
  memoryPreferences = createDefaultPreferences();
  for (const listener of preferenceInvalidationListeners) {
    try {
      listener();
    } catch {
      // Ignore listener errors during cache invalidation
    }
  }
}

function hasObjectStore(): boolean {
  return typeof ObjectStore !== "undefined" && ObjectStore !== null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Evaluates in O(1) per element whether any rating in the list unlocks NSFW content.
 */
export function hasNsfwRating(ratings: readonly string[]): boolean {
  for (let i = 0, len = ratings.length; i < len; i++) {
    const r = ratings[i];
    if (r !== undefined && NSFW_RATINGS_SET.has(r)) {
      return true;
    }
  }
  return false;
}

export function parseStringList(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    const result: string[] = [];
    for (let i = 0, len = raw.length; i < len; i++) {
      const trimmed = String(raw[i]).trim();
      if (trimmed.length > 0) {
        result.push(trimmed);
      }
    }
    return result;
  }
  if (isRecord(raw) && Array.isArray(raw.include)) {
    const inc = raw.include;
    const result: string[] = [];
    for (let i = 0, len = inc.length; i < len; i++) {
      const trimmed = String(inc[i]).trim();
      if (trimmed.length > 0) {
        result.push(trimmed);
      }
    }
    return result;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.charCodeAt(0) === 91 && trimmed.charCodeAt(trimmed.length - 1) === 93) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          const result: string[] = [];
          for (let i = 0, len = parsed.length; i < len; i++) {
            const s = String(parsed[i]).trim();
            if (s.length > 0) {
              result.push(s);
            }
          }
          return result;
        }
      } catch {
        // Fallback to comma split
      }
    }
    const parts = trimmed.split(",");
    const result: string[] = [];
    for (let i = 0, len = parts.length; i < len; i++) {
      const part = parts[i]?.trim();
      if (part) {
        result.push(part);
      }
    }
    return result;
  }
  return [];
}

export function parseScanlatorWhitelist(
  raw: string | string[] | null | undefined
): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    const result: string[] = [];
    for (let i = 0, len = raw.length; i < len; i++) {
      const entry = String(raw[i]).trim();
      if (entry.length > 0) {
        result.push(entry);
      }
    }
    return result;
  }
  const parts = raw.split(",");
  const result: string[] = [];
  for (let i = 0, len = parts.length; i < len; i++) {
    const entry = parts[i]?.trim();
    if (entry) {
      result.push(entry);
    }
  }
  return result;
}

function normalizeRatingsList(rawList: readonly string[]): string[] {
  const unique = new Set<string>();
  for (let i = 0, len = rawList.length; i < len; i++) {
    const r = rawList[i];
    if (r) {
      unique.add(r === "Pornographic" ? "Adult" : r);
    }
  }
  return Array.from(unique);
}

const FORMAT_TOKENS: ReadonlyMap<string, string> = new Map([
  ["manga", "Manga"],
  ["manhwa", "Manhwa"],
  ["manwha", "Manhwa"],
  ["manhua", "Manhua"],
  ["novel", "Novel"],
  ["oel", "OEL"],
  ["comic", "OEL"],
  ["other", "OTHER"],
]);

/** Maps any spelling/casing of a format ("manwha", " Comic ") to its canonical name. */
export function normalizeFormatToken(raw: string): string | null {
  return FORMAT_TOKENS.get(raw.trim().toLowerCase()) ?? null;
}

export function normalizeFormatsList(rawInput: unknown): string[] {
  const unique = new Set<string>();
  if (
    isRecord(rawInput) &&
    !Array.isArray(rawInput.include) &&
    !Array.isArray(rawInput.exclude)
  ) {
    for (const [key, val] of Object.entries(rawInput)) {
      if (val === true) {
        const canonical = normalizeFormatToken(key);
        if (canonical) {
          unique.add(canonical);
        }
      }
    }
    return Array.from(unique);
  }

  const rawList = parseStringList(rawInput);
  for (let i = 0, len = rawList.length; i < len; i++) {
    const item = rawList[i];
    if (item) {
      const canonical = normalizeFormatToken(item);
      if (canonical) {
        unique.add(canonical);
      }
    }
  }
  return Array.from(unique);
}

async function hydratePreferencesFromStore(
  expectedGeneration: number
): Promise<AtsuUserPreferences> {
  if (!hasObjectStore()) {
    if (hydrationGeneration === expectedGeneration) {
      isHydrated = true;
    }
    return memoryPreferences;
  }

  const defaults = createDefaultPreferences();

  try {
    const [
      storedFormat,
      storedBrowsingMode,
      storedChapterCacheBuffer,
      storedDedup,
      storedWhitelist,
      storedRatings,
      storedLegacyNsfw,
      storedExcludedGenres,
      storedExcludedTags,
      storedEnabledFormats,
    ] = await Promise.all([
      ObjectStore.string(PREF_KEYS.IMAGE_FORMAT).catch(() => null),
      ObjectStore.string(PREF_KEYS.CONNECTION_BROWSING_MODE).catch(() => null),
      ObjectStore.string(PREF_KEYS.CHAPTER_CACHE_BUFFER).catch(() => null),
      ObjectStore.get(PREF_KEYS.DEDUPLICATE_CHAPTERS).catch(() => null),
      ObjectStore.get(PREF_KEYS.SCANLATOR_WHITELIST).catch(() => null),
      ObjectStore.get(PREF_KEYS.CONTENT_RATINGS).catch(() => null),
      ObjectStore.boolean(PREF_KEYS.SHOW_NSFW).catch(() => null),
      ObjectStore.get(PREF_KEYS.EXCLUDED_GENRES).catch(() => null),
      ObjectStore.get(PREF_KEYS.EXCLUDED_TAGS).catch(() => null),
      ObjectStore.get(PREF_KEYS.ENABLED_FORMATS).catch(() => null),
    ]);

    if (hydrationGeneration !== expectedGeneration) {
      return memoryPreferences;
    }

    const imageFormat: ImageQualityFormat =
      storedFormat === "webp" || storedFormat === "original"
        ? storedFormat
        : defaults.imageFormat;

    const connectionBrowsingMode: ConnectionBrowsingMode =
      storedBrowsingMode !== null && storedBrowsingMode !== undefined
        ? normalizeConnectionBrowsingMode(storedBrowsingMode)
        : (defaults.connectionBrowsingMode ??
          DEFAULT_CONNECTION_BROWSING_MODE);

    const chapterCacheBuffer: ChapterCacheBufferOption =
      storedChapterCacheBuffer !== null &&
      storedChapterCacheBuffer !== undefined
        ? normalizeChapterCacheBuffer(storedChapterCacheBuffer)
        : (defaults.chapterCacheBuffer ??
          DEFAULT_CHAPTER_CACHE_BUFFER);

    let deduplicateChapters = defaults.deduplicateChapters;
    if (typeof storedDedup === "boolean") {
      deduplicateChapters = storedDedup;
    } else if (typeof storedDedup === "string") {
      deduplicateChapters = storedDedup === "single" || storedDedup === "true";
    }

    let scanlatorWhitelist = defaults.scanlatorWhitelist;
    if (typeof storedWhitelist === "string") {
      scanlatorWhitelist = parseScanlatorWhitelist(storedWhitelist);
    } else if (Array.isArray(storedWhitelist)) {
      scanlatorWhitelist = parseStringList(storedWhitelist);
    }

    let contentRatings = defaults.contentRatings;
    const parsedRatings = parseStringList(storedRatings);
    if (parsedRatings.length > 0) {
      contentRatings = normalizeRatingsList(parsedRatings);
    } else if (storedLegacyNsfw === true) {
      contentRatings = [...ALL_CONTENT_RATINGS];
    }

    const excludedGenres =
      storedExcludedGenres !== null && storedExcludedGenres !== undefined
        ? parseStringList(storedExcludedGenres)
        : defaults.excludedGenres;

    const excludedTags =
      storedExcludedTags !== null && storedExcludedTags !== undefined
        ? parseStringList(storedExcludedTags)
        : defaults.excludedTags;

    let enabledFormats =
      defaults.enabledFormats ?? [...DEFAULT_ENABLED_FORMATS];
    if (storedEnabledFormats !== null && storedEnabledFormats !== undefined) {
      const parsedFormats = normalizeFormatsList(storedEnabledFormats);
      if (parsedFormats.length > 0) {
        enabledFormats = parsedFormats;
      }
    }

    const showNsfw = hasNsfwRating(contentRatings);

    memoryPreferences = {
      imageFormat,
      connectionBrowsingMode,
      chapterCacheBuffer,
      deduplicateChapters,
      scanlatorWhitelist,
      showNsfw,
      contentRatings,
      excludedGenres,
      excludedTags,
      enabledFormats,
    };
  } catch {
    // Retain current in-memory preferences on store failure
  }

  if (hydrationGeneration !== expectedGeneration) {
    return memoryPreferences;
  }

  isHydrated = true;
  return memoryPreferences;
}

/**
 * Returns the memoized user preferences, hydrating from ObjectStore once per lifecycle
 * and updating in-place when preferences are submitted.
 */
export async function getUserPreferences(): Promise<AtsuUserPreferences> {
  if (isHydrated) {
    return memoryPreferences;
  }
  if (inflightHydration) {
    return inflightHydration;
  }
  const expectedGeneration = hydrationGeneration;
  const promise = hydratePreferencesFromStore(expectedGeneration).finally(
    () => {
      if (inflightHydration === promise) {
        inflightHydration = null;
      }
    }
  );
  inflightHydration = promise;
  return promise;
}

export async function getImageFormatPreference(): Promise<ImageQualityFormat> {
  return (await getUserPreferences()).imageFormat;
}

export async function getConnectionBrowsingMode(): Promise<ConnectionBrowsingMode> {
  return (
    (await getUserPreferences()).connectionBrowsingMode ??
    DEFAULT_CONNECTION_BROWSING_MODE
  );
}

/**
 * Synchronously returns the cached Connection / Browsing Mode for synchronous
 * delegate hooks such as `getConfiguration()`, kicking off background hydration
 * from `ObjectStore` when not yet hydrated.
 */
export function getCachedConnectionBrowsingMode(): ConnectionBrowsingMode {
  if (!isHydrated && !inflightHydration) {
    void getUserPreferences();
  }
  return normalizeConnectionBrowsingMode(
    memoryPreferences.connectionBrowsingMode ?? DEFAULT_CONNECTION_BROWSING_MODE
  );
}

export async function getChapterCacheBuffer(): Promise<ChapterCacheBufferOption> {
  return (
    (await getUserPreferences()).chapterCacheBuffer ??
    DEFAULT_CHAPTER_CACHE_BUFFER
  );
}

export async function getChapterCacheBufferDurationMs(): Promise<number> {
  const option = await getChapterCacheBuffer();
  return getChapterCacheBufferMs(option);
}

export async function getShowNsfwPreference(): Promise<boolean> {
  return (await getUserPreferences()).showNsfw;
}

export async function buildSettingsForm(): Promise<UIForm> {
  const prefs = await getUserPreferences();
  const whitelistString = prefs.scanlatorWhitelist.join(", ");
  const currentBrowsingMode =
    prefs.connectionBrowsingMode ?? DEFAULT_CONNECTION_BROWSING_MODE;
  const currentChapterCacheBuffer =
    prefs.chapterCacheBuffer ?? DEFAULT_CHAPTER_CACHE_BUFFER;

  const connectionBrowsingModePickerProps: UIPickerProps & {
    description?: string;
    type?: PreferenceType;
  } = {
    id: PREF_KEYS.CONNECTION_BROWSING_MODE,
    title: "Connection / Browsing Mode",
    description:
      "Controls the HTTP header fingerprint sent to Atsumaru and its image CDN to prevent Cloudflare edge throttling and connection resets.",
    type: PreferenceType.SELECT,
    options: UI_CONNECTION_BROWSING_MODE_OPTIONS,
    currentValue: currentBrowsingMode,
    defaultValue: DEFAULT_CONNECTION_BROWSING_MODE,
  };

  const chapterCacheBufferPickerProps: UIPickerProps & {
    description?: string;
    type?: PreferenceType;
  } = {
    id: PREF_KEYS.CHAPTER_CACHE_BUFFER,
    title: "Chapter Page Cache Buffer",
    description:
      "Reuses recently fetched chapter page lists in memory for a short window to avoid duplicate /api/read/chapter requests.",
    type: PreferenceType.SELECT,
    options: UI_CHAPTER_CACHE_BUFFER_OPTIONS,
    currentValue: currentChapterCacheBuffer,
    defaultValue: DEFAULT_CHAPTER_CACHE_BUFFER,
  };

  return {
    sections: [
      {
        header: "Reader & Image Settings",
        footer:
          "Select WebP to conserve bandwidth and battery, or Original / AVIF for maximum image resolution. Controls the HTTP header fingerprint sent to Atsumaru and its image CDN to prevent Cloudflare edge throttling and connection resets, and configures in-memory chapter page list buffering.",
        views: [
          UIPicker({
            id: PREF_KEYS.IMAGE_FORMAT,
            title: "Image Quality / Format",
            options: UI_IMAGE_FORMAT_OPTIONS,
            currentValue: prefs.imageFormat,
            defaultValue: "webp",
          }),
          UIPicker(connectionBrowsingModePickerProps),
          UIPicker(chapterCacheBufferPickerProps),
        ],
      },
      {
        header: "Chapter & Scanlator Management",
        footer:
          "Prioritize a single release per chapter or display all scanlation groups. Whitelisted scanlators (comma-separated) are prioritized first.",
        views: [
          UIToggle({
            id: PREF_KEYS.DEDUPLICATE_CHAPTERS,
            title:
              "Chapter Deduplication (Prioritize single release per chapter)",
            currentValue: prefs.deduplicateChapters,
            defaultValue: true,
          }),
          UITextField({
            id: PREF_KEYS.SCANLATOR_WHITELIST,
            title: "Preferred Scanlator Whitelist",
            placeholder: "e.g. Asura, Official, Flame, Alpha",
            keyboardType: UIKeyboardType.ALPHANUMERIC,
            currentValue: whitelistString,
            defaultValue: "Asura, Official",
          }),
        ],
      },
      {
        header: "Content Maturity Ratings",
        footer:
          "Choose which maturity levels to display. Series matching unselected ratings will be filtered out from all feeds, categories, and search results.",
        views: [
          UISelect({
            id: PREF_KEYS.CONTENT_RATINGS,
            title: "Allowed Content Ratings",
            options: UI_CONTENT_RATING_OPTIONS,
            exclude: false,
            currentValue: { include: prefs.contentRatings, exclude: [] },
            defaultValue: {
              include: [...DEFAULT_ALLOWED_CONTENT_RATINGS],
              exclude: [],
            },
          }),
        ],
      },
      {
        header: "Content Exclusions / Filter Blacklist",
        footer:
          "Permanently blacklist series containing selected genres or tags from browse categories, search results, and home feeds.",
        views: [
          UISelect({
            id: PREF_KEYS.EXCLUDED_GENRES,
            title: "Excluded Genres",
            options: UI_GENRE_OPTIONS,
            exclude: false,
            currentValue: { include: prefs.excludedGenres, exclude: [] },
            defaultValue: { include: [], exclude: [] },
          }),
          UISelect({
            id: PREF_KEYS.EXCLUDED_TAGS,
            title: "Excluded Tags & Themes",
            options: UI_THEME_OPTIONS,
            exclude: false,
            currentValue: { include: prefs.excludedTags, exclude: [] },
            defaultValue: { include: [], exclude: [] },
          }),
        ],
      },
      {
        header: "Format & Medium Preferences",
        footer:
          "Select which publication formats and mediums to include in catalog feeds, browse directories, and search results. Enable Manga, Manhwa, Manhua, Novel, OEL, or OTHER in any combination.",
        views: [
          UISelect({
            id: PREF_KEYS.ENABLED_FORMATS,
            title: "Enabled Formats & Mediums",
            options: UI_FORMAT_PREFERENCE_OPTIONS,
            exclude: false,
            currentValue: {
              include: prefs.enabledFormats ?? [...DEFAULT_ENABLED_FORMATS],
              exclude: [],
            },
            defaultValue: {
              include: [...DEFAULT_ENABLED_FORMATS],
              exclude: [],
            },
          }),
        ],
      },
    ],
  };
}

export async function updateUserPreferences(
  data: PopulatedForm
): Promise<void> {
  if (!isRecord(data)) {
    return;
  }

  const current = isHydrated ? memoryPreferences : await getUserPreferences();
  invalidatePreferencesCache();

  let {
    imageFormat,
    connectionBrowsingMode,
    chapterCacheBuffer,
    deduplicateChapters,
    scanlatorWhitelist,
    showNsfw,
    contentRatings,
    excludedGenres,
    excludedTags,
    enabledFormats,
  } = current;
  if (!connectionBrowsingMode) {
    connectionBrowsingMode = DEFAULT_CONNECTION_BROWSING_MODE;
  }
  if (!chapterCacheBuffer) {
    chapterCacheBuffer = DEFAULT_CHAPTER_CACHE_BUFFER;
  }
  if (!enabledFormats || enabledFormats.length === 0) {
    enabledFormats = [...DEFAULT_ENABLED_FORMATS];
  }

  const storeAvailable = hasObjectStore();
  const writeTasks: Array<Promise<unknown>> = [];

  const rawFormat = data[PREF_KEYS.IMAGE_FORMAT];
  if (typeof rawFormat === "string") {
    imageFormat = rawFormat === "original" ? "original" : "webp";
    if (storeAvailable) {
      writeTasks.push(
        ObjectStore.set(PREF_KEYS.IMAGE_FORMAT, imageFormat).catch(() => {})
      );
    }
  }

  const rawBrowsingMode =
    data[PREF_KEYS.CONNECTION_BROWSING_MODE] ??
    data["atsu_pref_connection_browsing_mode"];
  if (typeof rawBrowsingMode === "string") {
    connectionBrowsingMode = normalizeConnectionBrowsingMode(rawBrowsingMode);
    if (storeAvailable) {
      writeTasks.push(
        ObjectStore.set(
          PREF_KEYS.CONNECTION_BROWSING_MODE,
          connectionBrowsingMode
        ).catch(() => {})
      );
    }
  }

  const rawChapterCacheBuffer =
    data[PREF_KEYS.CHAPTER_CACHE_BUFFER] ??
    data["atsu_pref_chapter_cache_buffer"];
  if (typeof rawChapterCacheBuffer === "string") {
    chapterCacheBuffer = normalizeChapterCacheBuffer(rawChapterCacheBuffer);
    if (storeAvailable) {
      writeTasks.push(
        ObjectStore.set(
          PREF_KEYS.CHAPTER_CACHE_BUFFER,
          chapterCacheBuffer
        ).catch(() => {})
      );
    }
  }

  const rawDedup = data[PREF_KEYS.DEDUPLICATE_CHAPTERS];
  if (typeof rawDedup === "boolean") {
    deduplicateChapters = rawDedup;
    if (storeAvailable) {
      writeTasks.push(
        ObjectStore.set(PREF_KEYS.DEDUPLICATE_CHAPTERS, rawDedup).catch(
          () => {}
        )
      );
    }
  }

  const rawWhitelist = data[PREF_KEYS.SCANLATOR_WHITELIST];
  if (typeof rawWhitelist === "string") {
    scanlatorWhitelist = parseScanlatorWhitelist(rawWhitelist);
    if (storeAvailable) {
      writeTasks.push(
        ObjectStore.set(PREF_KEYS.SCANLATOR_WHITELIST, rawWhitelist).catch(
          () => {}
        )
      );
    }
  }

  const rawRatings = data[PREF_KEYS.CONTENT_RATINGS];
  if (rawRatings !== undefined && rawRatings !== null) {
    const rawList = parseStringList(rawRatings);
    contentRatings = normalizeRatingsList(rawList);
    showNsfw = hasNsfwRating(contentRatings);
    if (storeAvailable) {
      writeTasks.push(
        ObjectStore.set(PREF_KEYS.CONTENT_RATINGS, contentRatings).catch(
          () => {}
        ),
        ObjectStore.set(PREF_KEYS.SHOW_NSFW, showNsfw).catch(() => {})
      );
    }
  } else {
    const rawShowNsfw = data[PREF_KEYS.SHOW_NSFW];
    if (typeof rawShowNsfw === "boolean") {
      showNsfw = rawShowNsfw;
      contentRatings = rawShowNsfw
        ? [...ALL_CONTENT_RATINGS]
        : [...DEFAULT_ALLOWED_CONTENT_RATINGS];
      if (storeAvailable) {
        writeTasks.push(
          ObjectStore.set(PREF_KEYS.SHOW_NSFW, rawShowNsfw).catch(() => {}),
          ObjectStore.set(PREF_KEYS.CONTENT_RATINGS, contentRatings).catch(
            () => {}
          )
        );
      }
    }
  }

  const rawExcludedGenres = data[PREF_KEYS.EXCLUDED_GENRES];
  if (rawExcludedGenres !== undefined && rawExcludedGenres !== null) {
    excludedGenres = parseStringList(rawExcludedGenres);
    if (storeAvailable) {
      writeTasks.push(
        ObjectStore.set(PREF_KEYS.EXCLUDED_GENRES, excludedGenres).catch(
          () => {}
        )
      );
    }
  }

  const rawExcludedTags = data[PREF_KEYS.EXCLUDED_TAGS];
  if (rawExcludedTags !== undefined && rawExcludedTags !== null) {
    excludedTags = parseStringList(rawExcludedTags);
    if (storeAvailable) {
      writeTasks.push(
        ObjectStore.set(PREF_KEYS.EXCLUDED_TAGS, excludedTags).catch(() => {})
      );
    }
  }

  const rawEnabledFormats =
    data[PREF_KEYS.ENABLED_FORMATS] ?? data["atsu_pref_formats"];
  if (rawEnabledFormats !== undefined && rawEnabledFormats !== null) {
    const parsedFormats = normalizeFormatsList(rawEnabledFormats);
    enabledFormats =
      parsedFormats.length > 0 ? parsedFormats : [...DEFAULT_ENABLED_FORMATS];
    if (storeAvailable) {
      writeTasks.push(
        ObjectStore.set(PREF_KEYS.ENABLED_FORMATS, enabledFormats).catch(
          () => {}
        )
      );
    }
  }

  // Assign a fresh immutable snapshot reference so WeakMap caches update immediately
  memoryPreferences = {
    imageFormat,
    connectionBrowsingMode,
    chapterCacheBuffer,
    deduplicateChapters,
    scanlatorWhitelist,
    showNsfw,
    contentRatings,
    excludedGenres,
    excludedTags,
    enabledFormats,
  };
  isHydrated = true;

  if (writeTasks.length > 0) {
    await Promise.all(writeTasks);
  }
}

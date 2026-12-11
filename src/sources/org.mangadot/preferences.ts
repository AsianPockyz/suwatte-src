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
  MANGADOT_GENRES,
  MANGADOT_TAGS,
  normalizeChapterCacheBuffer,
  normalizeConnectionBrowsingMode,
  NSFW_RATINGS_SET,
  PREF_KEYS,
} from "./constants.js";
import type {
  ChapterCacheBufferOption,
  ConnectionBrowsingMode,
  MangaDotUserPreferences,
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

const UI_GENRE_OPTIONS = MANGADOT_GENRES.map((g) => ({
  id: g.id,
  title: g.title,
}));

const UI_TAG_OPTIONS = MANGADOT_TAGS.map((t) => ({
  id: t.id,
  title: t.title,
}));

const UI_FORMAT_PREFERENCE_OPTIONS = FORMAT_PREFERENCE_OPTIONS.map((opt) => ({
  id: opt.id,
  title: opt.title,
}));

function createDefaultPreferences(): MangaDotUserPreferences {
  return {
    connectionBrowsingMode: DEFAULT_CONNECTION_BROWSING_MODE,
    chapterCacheBuffer: DEFAULT_CHAPTER_CACHE_BUFFER,
    deduplicateChapters: true,
    scanlatorWhitelist: [],
    contentRatings: [...DEFAULT_ALLOWED_CONTENT_RATINGS],
    showNsfw: false,
    excludedGenres: [],
    excludedTags: [],
    enabledFormats: [...DEFAULT_ENABLED_FORMATS],
  };
}

let memoryPreferences: MangaDotUserPreferences = createDefaultPreferences();

let isHydrated = false;
let hydrationGeneration = 0;
let inflightHydration: Promise<MangaDotUserPreferences> | null = null;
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
 * Evaluates in O(1) per element whether any rating unlocks NSFW content.
 */
export function hasNsfwRating(ratings: readonly string[]): boolean {
  for (let i = 0, len = ratings.length; i < len; i++) {
    const r = ratings[i];
    if (r !== undefined && NSFW_RATINGS_SET.has(r.toLowerCase())) {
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
    if (
      trimmed.charCodeAt(0) === 91 &&
      trimmed.charCodeAt(trimmed.length - 1) === 93
    ) {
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

const VALID_RATINGS_SET = new Set<string>(ALL_CONTENT_RATINGS);

function normalizeRatingsList(rawList: readonly string[]): string[] {
  const unique = new Set<string>();
  for (let i = 0, len = rawList.length; i < len; i++) {
    const r = rawList[i]?.trim().toLowerCase();
    if (!r) continue;
    const mapped = r === "adult" ? "pornographic" : r;
    if (VALID_RATINGS_SET.has(mapped)) {
      unique.add(mapped);
    }
  }
  return Array.from(unique);
}

const FORMAT_TOKENS: ReadonlyMap<string, string> = new Map([
  ["manga", "Manga"],
  ["jp", "Manga"],
  ["japan", "Manga"],
  ["manhwa", "Manhwa"],
  ["manwha", "Manhwa"],
  ["kr", "Manhwa"],
  ["korea", "Manhwa"],
  ["manhua", "Manhua"],
  ["cn", "Manhua"],
  ["china", "Manhua"],
  ["tw", "Manhua"],
  ["oel", "OEL"],
  ["comic", "OEL"],
  ["en", "OEL"],
  ["english", "OEL"],
]);

/** Maps any spelling/casing/origin code of a format to its canonical name. */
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
): Promise<MangaDotUserPreferences> {
  if (!hasObjectStore()) {
    if (hydrationGeneration === expectedGeneration) {
      isHydrated = true;
    }
    return memoryPreferences;
  }

  const defaults = createDefaultPreferences();

  try {
    const [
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

    const connectionBrowsingMode: ConnectionBrowsingMode =
      storedBrowsingMode !== null && storedBrowsingMode !== undefined
        ? normalizeConnectionBrowsingMode(storedBrowsingMode)
        : defaults.connectionBrowsingMode;

    const chapterCacheBuffer: ChapterCacheBufferOption =
      storedChapterCacheBuffer !== null &&
      storedChapterCacheBuffer !== undefined
        ? normalizeChapterCacheBuffer(storedChapterCacheBuffer)
        : defaults.chapterCacheBuffer;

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
      const normalized = normalizeRatingsList(parsedRatings);
      if (normalized.length > 0) {
        contentRatings = normalized;
      }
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

    let enabledFormats = defaults.enabledFormats;
    if (storedEnabledFormats !== null && storedEnabledFormats !== undefined) {
      const parsedFormats = normalizeFormatsList(storedEnabledFormats);
      if (parsedFormats.length > 0) {
        enabledFormats = parsedFormats;
      }
    }

    const showNsfw = hasNsfwRating(contentRatings);

    memoryPreferences = {
      connectionBrowsingMode,
      chapterCacheBuffer,
      deduplicateChapters,
      scanlatorWhitelist,
      contentRatings,
      showNsfw,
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
 * Returns memoized user preferences, hydrating from ObjectStore once per lifecycle
 * and updating in-place when preferences are submitted.
 */
export async function getUserPreferences(): Promise<MangaDotUserPreferences> {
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

export async function getConnectionBrowsingMode(): Promise<ConnectionBrowsingMode> {
  return (await getUserPreferences()).connectionBrowsingMode;
}

/**
 * Synchronously returns the cached Connection / Browsing Mode for `getConfiguration()`,
 * kicking off background hydration when not yet hydrated.
 */
export function getCachedConnectionBrowsingMode(): ConnectionBrowsingMode {
  if (!isHydrated && !inflightHydration) {
    void getUserPreferences();
  }
  return normalizeConnectionBrowsingMode(
    memoryPreferences.connectionBrowsingMode
  );
}

export async function getChapterCacheBuffer(): Promise<ChapterCacheBufferOption> {
  return (await getUserPreferences()).chapterCacheBuffer;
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

  const connectionBrowsingModePickerProps: UIPickerProps & {
    description?: string;
    type?: PreferenceType;
  } = {
    id: PREF_KEYS.CONNECTION_BROWSING_MODE,
    title: "Connection / Browsing Mode",
    description:
      "Controls the HTTP header fingerprint sent to MangaDotNet and its image CDN.",
    type: PreferenceType.SELECT,
    options: UI_CONNECTION_BROWSING_MODE_OPTIONS,
    currentValue: prefs.connectionBrowsingMode,
    defaultValue: DEFAULT_CONNECTION_BROWSING_MODE,
  };

  const chapterCacheBufferPickerProps: UIPickerProps & {
    description?: string;
    type?: PreferenceType;
  } = {
    id: PREF_KEYS.CHAPTER_CACHE_BUFFER,
    title: "Chapter Page Cache Buffer",
    description:
      "Reuses recently fetched chapter page arrays in memory to avoid duplicate requests.",
    type: PreferenceType.SELECT,
    options: UI_CHAPTER_CACHE_BUFFER_OPTIONS,
    currentValue: prefs.chapterCacheBuffer,
    defaultValue: DEFAULT_CHAPTER_CACHE_BUFFER,
  };

  return {
    sections: [
      {
        header: "Reader & Connection Settings",
        footer:
          "Controls the HTTP header fingerprint sent to MangaDotNet and configures in-memory chapter page buffering.",
        views: [
          UIPicker(connectionBrowsingModePickerProps),
          UIPicker(chapterCacheBufferPickerProps),
        ],
      },
      {
        header: "Chapter & Scanlator Management",
        footer:
          "Prioritize a single release per chapter or display all uploaded/scraped releases. Whitelisted scanlation groups (comma-separated) are prioritized first.",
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
            placeholder: "e.g. Tapas, Qi Manhwa, Asura",
            keyboardType: UIKeyboardType.ALPHANUMERIC,
            currentValue: whitelistString,
            defaultValue: "",
          }),
        ],
      },
      {
        header: "Content Maturity & Blacklist",
        footer:
          "Choose which maturity levels to display and permanently blacklist specific genres or tags from Discover, feeds, and search.",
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
            title: "Excluded Tags",
            options: UI_TAG_OPTIONS,
            exclude: false,
            currentValue: { include: prefs.excludedTags, exclude: [] },
            defaultValue: { include: [], exclude: [] },
          }),
        ],
      },
      {
        header: "Format Preferences",
        footer:
          "Select which publication origins/formats to include across Discover, browse feeds, and search results.",
        views: [
          UISelect({
            id: PREF_KEYS.ENABLED_FORMATS,
            title: "Enabled Formats",
            options: UI_FORMAT_PREFERENCE_OPTIONS,
            exclude: false,
            currentValue: {
              include: prefs.enabledFormats,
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
    connectionBrowsingMode,
    chapterCacheBuffer,
    deduplicateChapters,
    scanlatorWhitelist,
    contentRatings,
    showNsfw,
    excludedGenres,
    excludedTags,
    enabledFormats,
  } = current;

  if (!enabledFormats || enabledFormats.length === 0) {
    enabledFormats = [...DEFAULT_ENABLED_FORMATS];
  }

  const storeAvailable = hasObjectStore();
  const writeTasks: Array<Promise<unknown>> = [];

  const rawBrowsingMode =
    data[PREF_KEYS.CONNECTION_BROWSING_MODE] ??
    data["mangadot_pref_connection_browsing_mode"];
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
    data["mangadot_pref_chapter_cache_buffer"];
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
    const normalized = normalizeRatingsList(rawList);
    contentRatings =
      normalized.length > 0 ? normalized : [...DEFAULT_ALLOWED_CONTENT_RATINGS];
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
    data[PREF_KEYS.ENABLED_FORMATS] ?? data["mangadot_pref_formats"];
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
    connectionBrowsingMode,
    chapterCacheBuffer,
    deduplicateChapters,
    scanlatorWhitelist,
    contentRatings,
    showNsfw,
    excludedGenres,
    excludedTags,
    enabledFormats,
  };
  isHydrated = true;

  if (writeTasks.length > 0) {
    await Promise.all(writeTasks);
  }
}

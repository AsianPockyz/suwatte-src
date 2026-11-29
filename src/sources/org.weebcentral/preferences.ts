import {
  type PopulatedForm,
  type UIForm,
  UIPicker,
  type UIPickerProps,
  UISelect,
  UIToggle,
} from "@suwatte/toolchain";
import {
  CHAPTER_CACHE_BUFFER_OPTIONS,
  CONNECTION_BROWSING_MODE_OPTIONS,
  DEFAULT_CHAPTER_CACHE_BUFFER,
  DEFAULT_CONNECTION_BROWSING_MODE,
  DEFAULT_ENABLED_FORMATS,
  FORMAT_PREFERENCE_OPTIONS,
  getApiHeadersForMode,
  getChapterCacheBufferMs,
  getImageHeadersForMode,
  getPageHeadersForMode,
  normalizeChapterCacheBuffer,
  normalizeConnectionBrowsingMode,
  PREF_KEYS,
  WEEBCENTRAL_TAGS,
} from "./constants.js";
import type {
  ChapterCacheBufferOption,
  ConnectionBrowsingMode,
  WeebCentralUserPreferences,
} from "./types.js";

export {
  getApiHeadersForMode,
  getChapterCacheBufferMs,
  getImageHeadersForMode,
  getPageHeadersForMode,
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

const UI_FORMAT_PREFERENCE_OPTIONS = FORMAT_PREFERENCE_OPTIONS.map((opt) => ({
  id: opt.id,
  title: opt.title,
}));

const UI_TAG_OPTIONS = WEEBCENTRAL_TAGS.map((tag) => ({
  id: tag.id,
  title: tag.title,
}));

function createDefaultPreferences(): WeebCentralUserPreferences {
  return {
    connectionBrowsingMode: DEFAULT_CONNECTION_BROWSING_MODE,
    chapterCacheBuffer: DEFAULT_CHAPTER_CACHE_BUFFER,
    enabledFormats: [...DEFAULT_ENABLED_FORMATS],
    showAdult: false,
    excludedTags: [],
  };
}

let memoryPreferences: WeebCentralUserPreferences = createDefaultPreferences();

let isHydrated = false;
let hydrationGeneration = 0;
let inflightHydration: Promise<WeebCentralUserPreferences> | null = null;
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

const FORMAT_TOKENS: ReadonlyMap<string, string> = new Map([
  ["manga", "Manga"],
  ["manhwa", "Manhwa"],
  ["manwha", "Manhwa"],
  ["manhua", "Manhua"],
  ["oel", "OEL"],
  ["comic", "OEL"],
  ["webtoon", "Manhwa"],
]);

/** Maps any spelling/casing of a supported comic format to its canonical name. */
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
): Promise<WeebCentralUserPreferences> {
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
      storedEnabledFormats,
      storedShowAdult,
      storedExcludedTags,
    ] = await Promise.all([
      ObjectStore.string(PREF_KEYS.CONNECTION_BROWSING_MODE).catch(() => null),
      ObjectStore.string(PREF_KEYS.CHAPTER_CACHE_BUFFER).catch(() => null),
      ObjectStore.get(PREF_KEYS.ENABLED_FORMATS).catch(() => null),
      ObjectStore.boolean(PREF_KEYS.SHOW_ADULT).catch(() => null),
      ObjectStore.get(PREF_KEYS.EXCLUDED_TAGS).catch(() => null),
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

    let enabledFormats = defaults.enabledFormats;
    if (storedEnabledFormats !== null && storedEnabledFormats !== undefined) {
      const parsedFormats = normalizeFormatsList(storedEnabledFormats);
      if (parsedFormats.length > 0) {
        enabledFormats = parsedFormats;
      }
    }

    const showAdult =
      typeof storedShowAdult === "boolean"
        ? storedShowAdult
        : defaults.showAdult;

    const excludedTags =
      storedExcludedTags !== null && storedExcludedTags !== undefined
        ? parseStringList(storedExcludedTags)
        : defaults.excludedTags;

    memoryPreferences = {
      connectionBrowsingMode,
      chapterCacheBuffer,
      enabledFormats,
      showAdult,
      excludedTags,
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
 * Returns the memoized user preferences, hydrating from ObjectStore once per request lifecycle
 * and updating in-place when preferences are submitted.
 */
export async function getUserPreferences(): Promise<WeebCentralUserPreferences> {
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

export async function getChapterCacheBuffer(): Promise<ChapterCacheBufferOption> {
  return (await getUserPreferences()).chapterCacheBuffer;
}

export async function getChapterCacheBufferDurationMs(): Promise<number> {
  const option = await getChapterCacheBuffer();
  return getChapterCacheBufferMs(option);
}

export async function getShowAdultPreference(): Promise<boolean> {
  return (await getUserPreferences()).showAdult;
}

export async function buildSettingsForm(): Promise<UIForm> {
  const prefs = await getUserPreferences();

  const connectionBrowsingModePickerProps: UIPickerProps & {
    description?: string;
    type?: PreferenceType;
  } = {
    id: PREF_KEYS.CONNECTION_BROWSING_MODE,
    title: "Connection / Browsing Mode",
    description:
      "Controls the HTTP header fingerprint sent to WeebCentral and its image CDN.",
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
          "Controls the HTTP header fingerprint sent to WeebCentral and configures in-memory chapter page buffering.",
        views: [
          UIPicker(connectionBrowsingModePickerProps),
          UIPicker(chapterCacheBufferPickerProps),
        ],
      },
      {
        header: "Content & Maturity Filtering",
        footer:
          "Control adult/mature visibility and blacklist specific tags across browse feeds and search results.",
        views: [
          UIToggle({
            id: PREF_KEYS.SHOW_ADULT,
            title: "Show Adult / Mature Series",
            currentValue: prefs.showAdult,
            defaultValue: false,
          }),
          UISelect({
            id: PREF_KEYS.EXCLUDED_TAGS,
            title: "Excluded Tags & Genres",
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
          "Choose which series formats to display across home shelves, feeds, and search results.",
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
    enabledFormats,
    showAdult,
    excludedTags,
  } = current;

  if (!enabledFormats || enabledFormats.length === 0) {
    enabledFormats = [...DEFAULT_ENABLED_FORMATS];
  }

  const storeAvailable = hasObjectStore();
  const writeTasks: Array<Promise<unknown>> = [];

  const rawBrowsingMode =
    data[PREF_KEYS.CONNECTION_BROWSING_MODE] ??
    data["weebcentral_pref_connection_browsing_mode"];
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
    data["weebcentral_pref_chapter_cache_buffer"];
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

  const rawShowAdult = data[PREF_KEYS.SHOW_ADULT];
  if (typeof rawShowAdult === "boolean") {
    showAdult = rawShowAdult;
    if (storeAvailable) {
      writeTasks.push(
        ObjectStore.set(PREF_KEYS.SHOW_ADULT, showAdult).catch(() => {})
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
    data[PREF_KEYS.ENABLED_FORMATS] ?? data["weebcentral_pref_formats"];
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
    enabledFormats,
    showAdult,
    excludedTags,
  };
  isHydrated = true;

  if (writeTasks.length > 0) {
    await Promise.all(writeTasks);
  }
}

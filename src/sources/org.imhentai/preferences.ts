import {
  type PopulatedForm,
  type UIForm,
  UIPicker,
  UISelect,
  UITextField,
} from "@suwatte/toolchain";
import {
  BRACKET_STRIP_REGEX,
  CATEGORY_OPTIONS,
  DEFAULT_EXCLUDED_CATEGORIES,
  DEFAULT_HIDDEN_TAGS,
  DEFAULT_LANGUAGE,
  DEFAULT_TITLE_DISPLAY,
  LANGUAGE_OPTIONS,
  PREF_KEYS,
  TITLE_DISPLAY_OPTIONS,
  WHITESPACE_REGEX,
} from "./constants.js";
import type {
  ImHentaiCategorySlug,
  ImHentaiHiddenTag,
  ImHentaiLanguageSlug,
  ImHentaiNamespace,
  ImHentaiTitleDisplay,
  ImHentaiUserPreferences,
  PreferenceProvider,
} from "./types.js";

const UI_LANGUAGE_OPTIONS = LANGUAGE_OPTIONS.map((opt) => ({
  id: opt.id,
  title: opt.title,
}));

const UI_CATEGORY_OPTIONS = CATEGORY_OPTIONS.map((opt) => ({
  id: opt.id,
  title: opt.title,
}));

const UI_TITLE_DISPLAY_OPTIONS = TITLE_DISPLAY_OPTIONS.map((opt) => ({
  id: opt.id,
  title: opt.title,
}));

let memoryPreferences: ImHentaiUserPreferences = {
  language: DEFAULT_LANGUAGE,
  hiddenTags: DEFAULT_HIDDEN_TAGS,
  excludedCategories: [...DEFAULT_EXCLUDED_CATEGORIES],
  titleDisplay: DEFAULT_TITLE_DISPLAY,
};

let isHydrated = false;
let inflightHydration: Promise<ImHentaiUserPreferences> | null = null;

function hasObjectStore(): boolean {
  return typeof ObjectStore !== "undefined" && ObjectStore !== null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function invalidatePreferencesCache(): void {
  isHydrated = false;
  inflightHydration = null;
}

const HTML_ENTITY_MAP: Readonly<Record<string, string>> = Object.freeze({
  "&amp;": "&",
  "&quot;": '"',
  "&#039;": "'",
  "&#39;": "'",
  "&apos;": "'",
  "&lt;": "<",
  "&gt;": ">",
  "&nbsp;": " ",
});

const ENTITY_REGEX = /&(?:amp|quot|#039|#39|apos|lt|gt|nbsp);/gi;
const DECIMAL_ENTITY_REGEX = /&#(\d+);/g;
const HEX_ENTITY_REGEX = /&#x([0-9a-fA-F]+);/g;

function decodeEntitiesPass(input: string): string {
  return input
    .replace(ENTITY_REGEX, (match) => HTML_ENTITY_MAP[match.toLowerCase()] ?? match)
    .replace(DECIMAL_ENTITY_REGEX, (full, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff
        ? String.fromCodePoint(n)
        : full;
    })
    .replace(HEX_ENTITY_REGEX, (full, hex) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff
        ? String.fromCodePoint(n)
        : full;
    });
}

/**
 * Decodes HTML entities (including double-encoded sequences like `&amp;#039;` -> `'`)
 * and normalizes whitespace.
 */
export function decodeHtmlEntities(str: string | undefined | null): string {
  if (!str) return "";
  let current = str;
  for (let pass = 0; pass < 2; pass++) {
    if (!current.includes("&")) break;
    const next = decodeEntitiesPass(current);
    if (next === current) break;
    current = next;
  }
  return current.replace(WHITESPACE_REGEX, " ").trim();
}

export function parseStringList(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    const out: string[] = [];
    for (let i = 0; i < raw.length; i++) {
      const s = String(raw[i]).trim();
      if (s) out.push(s);
    }
    return out;
  }
  if (isRecord(raw) && Array.isArray(raw.include)) {
    return parseStringList(raw.include);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parseStringList(parsed);
        }
      } catch {
        // Fallback to comma split
      }
    }
    const parts = trimmed.split(",");
    const out: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      const s = parts[i]?.trim();
      if (s) out.push(s);
    }
    return out;
  }
  return [];
}

export function normalizeLanguageSlug(
  raw: unknown
): ImHentaiLanguageSlug | null {
  if (typeof raw !== "string") return null;
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(WHITESPACE_REGEX, " ");
  if (!clean) return null;

  switch (clean) {
    case "all":
    case "all languages":
      return "all";
    case "en":
    case "eng":
    case "english":
      return "english";
    case "jp":
    case "ja":
    case "jpn":
    case "japanese":
      return "japanese";
    case "es":
    case "spa":
    case "spanish":
      return "spanish";
    case "fr":
    case "fra":
    case "fre":
    case "french":
      return "french";
    case "kr":
    case "ko":
    case "kor":
    case "korean":
      return "korean";
    case "de":
    case "deu":
    case "ger":
    case "german":
      return "german";
    case "ru":
    case "rus":
    case "russian":
      return "russian";
    case "speechless":
    case "textless":
      return "speechless";
    default:
      return null;
  }
}

export function normalizeCategorySlug(
  raw: unknown
): ImHentaiCategorySlug | null {
  if (typeof raw !== "string") return null;
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[_]+/g, " ")
    .replace(WHITESPACE_REGEX, " ");
  if (!clean) return null;

  switch (clean) {
    case "doujinshi":
    case "d":
      return "doujinshi";
    case "manga":
    case "m":
      return "manga";
    case "artist-cg":
    case "artist cg":
    case "artistcg":
    case "a":
      return "artist-cg";
    case "game-cg":
    case "game cg":
    case "gamecg":
    case "g":
      return "game-cg";
    case "western":
    case "w":
      return "western";
    case "image-set":
    case "image set":
    case "image sets":
    case "imageset":
    case "i":
      return "image-set";
    default:
      return null;
  }
}

export function normalizeExcludedCategories(
  raw: unknown
): ImHentaiCategorySlug[] {
  const list = parseStringList(raw);
  const unique = new Set<ImHentaiCategorySlug>();
  for (let i = 0; i < list.length; i++) {
    const slug = normalizeCategorySlug(list[i]);
    if (slug) unique.add(slug);
  }
  return Array.from(unique);
}

export function normalizeTitleDisplay(raw: unknown): ImHentaiTitleDisplay {
  if (typeof raw !== "string") return DEFAULT_TITLE_DISPLAY;
  const clean = raw.trim().toLowerCase();
  if (clean === "clean") return "clean";
  if (
    clean === "subtitle" ||
    clean === "japanese" ||
    clean === "jp" ||
    clean === "ja" ||
    clean === "original"
  ) {
    return "subtitle";
  }
  return "full";
}

export function normalizeNamespace(raw: unknown): ImHentaiNamespace | null {
  if (typeof raw !== "string") return null;
  const clean = raw.trim().toLowerCase();
  switch (clean) {
    case "tag":
    case "tags":
      return "tag";
    case "artist":
    case "artists":
      return "artist";
    case "group":
    case "groups":
    case "circle":
    case "circles":
      return "group";
    case "parody":
    case "parodies":
      return "parody";
    case "character":
    case "characters":
      return "character";
    case "category":
    case "categories":
    case "cat":
      return "category";
    case "language":
    case "languages":
    case "lang":
      return "language";
    default:
      return null;
  }
}

/**
 * Parses comma-separated hidden tags and optional `ns:value` exclusions safely.
 */
export function parseHiddenTags(raw: string | undefined | null): ImHentaiHiddenTag[] {
  if (!raw || typeof raw !== "string") return [];
  const parts = raw.split(",");
  const result: ImHentaiHiddenTag[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < parts.length; i++) {
    let token = (parts[i] ?? "").trim();
    if (!token) continue;

    if (token.startsWith("-") || token.startsWith("+")) {
      token = token.slice(1).trim();
    }
    if (!token) continue;

    let namespace: ImHentaiNamespace = "tag";
    let value = token;

    const colonIdx = token.indexOf(":");
    if (colonIdx > 0) {
      const maybeNs = normalizeNamespace(token.slice(0, colonIdx));
      if (maybeNs) {
        namespace = maybeNs;
        value = token.slice(colonIdx + 1).trim();
      }
    }

    value = value
      .replace(/^["']+|["']+$/g, "")
      .replace(/_/g, " ")
      .replace(WHITESPACE_REGEX, " ")
      .trim()
      .toLowerCase();

    if (!value) continue;

    const dedupeKey = `${namespace}:${value}`;
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      result.push({ namespace, value });
    }
  }

  return result;
}

/**
 * Strips bracketed metadata like `[Circle]`, `(Event)`, and `[English]` for clean short titles.
 */
export function stripTitleBrackets(title: string): string {
  const cleaned = title
    .replace(BRACKET_STRIP_REGEX, " ")
    .replace(WHITESPACE_REGEX, " ")
    .trim();
  return cleaned.length > 0 ? cleaned : title.trim();
}

export function formatGalleryTitleDisplay(
  rawTitle: string,
  japaneseSubtitle: string | undefined,
  prefs: Pick<ImHentaiUserPreferences, "titleDisplay">
): { title: string; additionalTitles: string[] } {
  const cleanFull = decodeHtmlEntities(rawTitle);
  const cleanSub = decodeHtmlEntities(japaneseSubtitle ?? "");

  if (prefs.titleDisplay === "clean") {
    const base = cleanFull || cleanSub;
    const cleanShort = stripTitleBrackets(base);
    const additional: string[] = [];
    if (cleanFull && cleanFull !== cleanShort) {
      additional.push(cleanFull);
    }
    if (cleanSub && cleanSub !== cleanShort && !additional.includes(cleanSub)) {
      additional.push(cleanSub);
    }
    return {
      title: cleanShort || base,
      additionalTitles: additional,
    };
  }

  if (prefs.titleDisplay === "subtitle" && cleanSub.length > 0) {
    return {
      title: cleanSub,
      additionalTitles: cleanFull && cleanFull !== cleanSub ? [cleanFull] : [],
    };
  }

  return {
    title: cleanFull || cleanSub,
    additionalTitles: cleanSub && cleanSub !== cleanFull ? [cleanSub] : [],
  };
}

async function hydratePreferencesFromStore(): Promise<ImHentaiUserPreferences> {
  if (!hasObjectStore()) {
    isHydrated = true;
    return memoryPreferences;
  }

  try {
    const [
      storedLang,
      legacyLang,
      legacyLangOld,
      storedHiddenTags,
      legacyHiddenTags,
      legacyHiddenTagsOld,
      storedExcludedCats,
      storedTitleDisplay,
      legacyTitleDisplay,
    ] = await Promise.all([
      ObjectStore.string(PREF_KEYS.LANGUAGE).catch(() => null),
      ObjectStore.string(PREF_KEYS.LEGACY_LANGUAGE).catch(() => null),
      ObjectStore.string(PREF_KEYS.LEGACY_LANGUAGE_OLD).catch(() => null),
      ObjectStore.string(PREF_KEYS.HIDDEN_TAGS).catch(() => null),
      ObjectStore.string(PREF_KEYS.LEGACY_HIDDEN_TAGS).catch(() => null),
      ObjectStore.string(PREF_KEYS.LEGACY_HIDDEN_TAGS_OLD).catch(() => null),
      ObjectStore.get(PREF_KEYS.EXCLUDED_CATEGORIES).catch(() => null),
      ObjectStore.string(PREF_KEYS.TITLE_DISPLAY).catch(() => null),
      ObjectStore.string(PREF_KEYS.LEGACY_TITLE_DISPLAY).catch(() => null),
    ]);

    const rawLang = storedLang ?? legacyLang ?? legacyLangOld;
    const language =
      rawLang !== null && rawLang !== undefined
        ? normalizeLanguageSlug(rawLang) ?? memoryPreferences.language
        : memoryPreferences.language;

    const rawHidden =
      storedHiddenTags ?? legacyHiddenTags ?? legacyHiddenTagsOld;
    const hiddenTags =
      typeof rawHidden === "string"
        ? rawHidden.trim()
        : memoryPreferences.hiddenTags;

    const excludedCategories =
      storedExcludedCats !== null && storedExcludedCats !== undefined
        ? normalizeExcludedCategories(storedExcludedCats)
        : memoryPreferences.excludedCategories;

    const rawTitle = storedTitleDisplay ?? legacyTitleDisplay;
    const titleDisplay =
      rawTitle !== null && rawTitle !== undefined
        ? normalizeTitleDisplay(rawTitle)
        : memoryPreferences.titleDisplay;

    memoryPreferences = {
      language,
      hiddenTags,
      excludedCategories,
      titleDisplay,
    };
  } catch {
    // Retain in-memory preferences if ObjectStore read fails
  }

  isHydrated = true;
  return memoryPreferences;
}

/**
 * Memoizes user preferences per lifecycle to avoid redundant ObjectStore reads.
 */
export async function getUserPreferences(): Promise<ImHentaiUserPreferences> {
  if (isHydrated) {
    return memoryPreferences;
  }
  if (inflightHydration) {
    return inflightHydration;
  }
  inflightHydration = hydratePreferencesFromStore().finally(() => {
    inflightHydration = null;
  });
  return inflightHydration;
}

export async function buildSettingsForm(): Promise<UIForm> {
  const prefs = await getUserPreferences();

  return {
    sections: [
      {
        header: "Language",
        footer:
          "Select the default gallery language for discovery feeds, browse lists, and searches.",
        views: [
          UIPicker({
            id: PREF_KEYS.LANGUAGE,
            title: "Language",
            options: UI_LANGUAGE_OPTIONS,
            currentValue: prefs.language,
            defaultValue: DEFAULT_LANGUAGE,
          }),
        ],
      },
      {
        header: "Hidden Tags / Blacklist",
        footer:
          "Comma-separated tags or namespaced tokens to exclude via /advsearch/ (e.g. yaoi, futanari, guro, artist:name, group:name, parody:name).",
        views: [
          UITextField({
            id: PREF_KEYS.HIDDEN_TAGS,
            title: "Hidden Tags",
            placeholder:
              "yaoi, futanari, guro, artist:name, group:name, parody:name",
            currentValue: prefs.hiddenTags,
            defaultValue: DEFAULT_HIDDEN_TAGS,
          }),
        ],
      },
      {
        header: "Excluded Categories",
        footer:
          "Select content categories to exclude from browse feeds and search queries.",
        views: [
          UISelect({
            id: PREF_KEYS.EXCLUDED_CATEGORIES,
            title: "Excluded Categories",
            options: UI_CATEGORY_OPTIONS,
            exclude: false,
            currentValue: {
              include: prefs.excludedCategories,
              exclude: [],
            },
            defaultValue: {
              include: [...DEFAULT_EXCLUDED_CATEGORIES],
              exclude: [],
            },
          }),
        ],
      },
      {
        header: "Title Display",
        footer:
          "Choose between the full gallery title, a clean title with [Circle]/(Event)/[Language] brackets stripped, or the original/Japanese subtitle.",
        views: [
          UIPicker({
            id: PREF_KEYS.TITLE_DISPLAY,
            title: "Title Display",
            options: UI_TITLE_DISPLAY_OPTIONS,
            currentValue: prefs.titleDisplay,
            defaultValue: DEFAULT_TITLE_DISPLAY,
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

  let { language, hiddenTags, excludedCategories, titleDisplay } =
    memoryPreferences;

  const storeAvailable = hasObjectStore();
  const writeTasks: Array<Promise<unknown>> = [];

  const rawLang =
    data[PREF_KEYS.LANGUAGE] ??
    data[PREF_KEYS.LEGACY_LANGUAGE] ??
    data[PREF_KEYS.LEGACY_LANGUAGE_OLD] ??
    data["language"];
  if (typeof rawLang === "string") {
    language = normalizeLanguageSlug(rawLang) ?? DEFAULT_LANGUAGE;
    if (storeAvailable) {
      writeTasks.push(
        ObjectStore.set(PREF_KEYS.LANGUAGE, language).catch(() => {})
      );
    }
  }

  const rawHidden =
    data[PREF_KEYS.HIDDEN_TAGS] ??
    data[PREF_KEYS.LEGACY_HIDDEN_TAGS] ??
    data[PREF_KEYS.LEGACY_HIDDEN_TAGS_OLD] ??
    data["hidden_tags"] ??
    data["blacklist"];
  if (typeof rawHidden === "string") {
    hiddenTags = rawHidden.trim();
    if (storeAvailable) {
      writeTasks.push(
        ObjectStore.set(PREF_KEYS.HIDDEN_TAGS, hiddenTags).catch(() => {})
      );
    }
  }

  const rawExcludedCats =
    data[PREF_KEYS.EXCLUDED_CATEGORIES] ?? data["excluded_categories"];
  if (rawExcludedCats !== undefined && rawExcludedCats !== null) {
    excludedCategories = normalizeExcludedCategories(rawExcludedCats);
    if (storeAvailable) {
      writeTasks.push(
        ObjectStore.set(
          PREF_KEYS.EXCLUDED_CATEGORIES,
          excludedCategories
        ).catch(() => {})
      );
    }
  }

  const rawTitleDisplay =
    data[PREF_KEYS.TITLE_DISPLAY] ??
    data[PREF_KEYS.LEGACY_TITLE_DISPLAY] ??
    data["title_display"];
  if (typeof rawTitleDisplay === "string") {
    titleDisplay = normalizeTitleDisplay(rawTitleDisplay);
    if (storeAvailable) {
      writeTasks.push(
        ObjectStore.set(PREF_KEYS.TITLE_DISPLAY, titleDisplay).catch(() => {})
      );
    }
  }

  memoryPreferences = {
    language,
    hiddenTags,
    excludedCategories,
    titleDisplay,
  };
  isHydrated = true;

  if (writeTasks.length > 0) {
    await Promise.all(writeTasks);
  }
}

export class ImHentaiPreferenceProvider implements PreferenceProvider {
  async getSettingsPage(): Promise<UIForm | null> {
    return buildSettingsForm();
  }

  async getPreferenceMenu(): Promise<UIForm | null> {
    return buildSettingsForm();
  }

  async onFormSubmitted(_id: string, data: PopulatedForm): Promise<void> {
    await updateUserPreferences(data);
  }
}

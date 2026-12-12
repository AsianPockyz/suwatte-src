import {
  PickerFilter,
  SearchFilter,
  type SearchFilter as SuwatteSearchFilter,
  SelectFilter,
  type SortOptions,
  TextFilter,
  ToggleFilter,
} from "@suwatte/toolchain";
import {
  CATEGORY_OPTIONS,
  SEARCH_LANGUAGE_OPTIONS,
  SORT_OPTIONS,
} from "./constants.js";
import type { ImHentaiExploreParams, TriStateSelection } from "./types.js";

export const FILTER_IDS = {
  CATEGORY: "category",
  LANGUAGE: "language",
  TAGS: "tags",
  ARTISTS: "artists",
  GROUPS: "groups",
  PARODIES: "parodies",
  CHARACTERS: "characters",
  SPEECHLESS: "speechless",
  RANDOM: "random",
} as const;

export const CATEGORY_FILTER_OPTIONS = CATEGORY_OPTIONS.map((opt) => ({
  id: opt.id,
  title: opt.title,
}));

export const LANGUAGE_FILTER_OPTIONS = SEARCH_LANGUAGE_OPTIONS.map((opt) => ({
  id: opt.id,
  title: opt.title,
}));

export const SORT_OPTION_LIST = SORT_OPTIONS.map((opt) => ({
  id: opt.id,
  title: opt.title,
}));

export const CACHED_SORT_OPTIONS: SortOptions = {
  options: SORT_OPTION_LIST,
  disableOrdering: true,
};

export const CACHED_SEARCH_FILTERS: SuwatteSearchFilter[] = [
  SearchFilter(
    FILTER_IDS.CATEGORY,
    "Category",
    SelectFilter(CATEGORY_FILTER_OPTIONS, true),
    "Include or exclude content categories"
  ),
  SearchFilter(
    FILTER_IDS.LANGUAGE,
    "Language",
    PickerFilter(LANGUAGE_FILTER_OPTIONS),
    "Override default language preference"
  ),
  SearchFilter(
    FILTER_IDS.TAGS,
    "Tags",
    TextFilter(),
    "Comma-separated tags (prefix with - to exclude)"
  ),
  SearchFilter(
    FILTER_IDS.ARTISTS,
    "Artists",
    TextFilter(),
    "Comma-separated artists (prefix with - to exclude)"
  ),
  SearchFilter(
    FILTER_IDS.GROUPS,
    "Groups",
    TextFilter(),
    "Comma-separated groups / circles (prefix with - to exclude)"
  ),
  SearchFilter(
    FILTER_IDS.PARODIES,
    "Parodies",
    TextFilter(),
    "Comma-separated parodies (prefix with - to exclude)"
  ),
  SearchFilter(
    FILTER_IDS.CHARACTERS,
    "Characters",
    TextFilter(),
    "Comma-separated characters (prefix with - to exclude)"
  ),
  SearchFilter(
    FILTER_IDS.SPEECHLESS,
    "Speechless",
    ToggleFilter(),
    "Filter for textless / speechless galleries"
  ),
  SearchFilter(
    FILTER_IDS.RANDOM,
    "Random Gallery",
    ToggleFilter(),
    "Jump to a random IMHentai gallery"
  ),
];

export async function getSearchFilters(): Promise<SuwatteSearchFilter[]> {
  return CACHED_SEARCH_FILTERS;
}

export async function getSortOptions(): Promise<SortOptions> {
  return CACHED_SORT_OPTIONS;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function mapFiltersToExploreParams(
  filters?: unknown,
  sort?: { key: string; ascending?: boolean },
  query?: string,
  page = 1
): ImHentaiExploreParams {
  const trimmedQuery = query?.trim();
  const params: ImHentaiExploreParams = {
    query: trimmedQuery && trimmedQuery.length > 0 ? trimmedQuery : undefined,
    page,
  };

  if (sort?.key) {
    params.sortBy = sort.key;
  }

  if (isRecord(filters)) {
    const rawCategory = filters[FILTER_IDS.CATEGORY] ?? filters["categories"];
    if (typeof rawCategory === "string" && rawCategory.trim().length > 0) {
      params.category = rawCategory.trim().toLowerCase();
    } else if (isRecord(rawCategory)) {
      params.categories = rawCategory as unknown as TriStateSelection;
    }

    const rawLanguage = filters[FILTER_IDS.LANGUAGE];
    if (typeof rawLanguage === "string" && rawLanguage.trim().length > 0) {
      params.language = rawLanguage.trim().toLowerCase();
    }

    const readText = (key: string): string | undefined => {
      const val = filters[key];
      return typeof val === "string" && val.trim().length > 0
        ? val.trim()
        : undefined;
    };

    params.tags = readText(FILTER_IDS.TAGS);
    params.artists = readText(FILTER_IDS.ARTISTS);
    params.groups = readText(FILTER_IDS.GROUPS);
    params.parodies = readText(FILTER_IDS.PARODIES);
    params.characters = readText(FILTER_IDS.CHARACTERS);

    if (filters[FILTER_IDS.SPEECHLESS] === true) {
      params.speechless = true;
    }
    if (filters[FILTER_IDS.RANDOM] === true) {
      params.random = true;
    }
  }

  return params;
}

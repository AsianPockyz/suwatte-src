import {
  PickerFilter,
  SearchFilter,
  type SearchFilter as SuwatteSearchFilter,
  SelectFilter,
  type SortOptions,
  ToggleFilter,
} from "@suwatte/toolchain";
import {
  MANGADOT_GENRES,
  MANGADOT_ORIGINS,
  MANGADOT_SORT_OPTIONS,
  MANGADOT_STATUSES,
  MANGADOT_TAGS,
} from "./constants.js";
import { getShowNsfwPreference } from "./preferences.js";
import type { MangaDotExploreParams, TriStateSelection } from "./types.js";

export enum FilterType {
  TRI_STATE = "select",
  SELECT = "picker",
  TOGGLE = "toggle",
  TEXT = "text",
}

export const FILTER_IDS = {
  GENRES: "genres",
  TAGS: "tags",
  ORIGIN: "origin",
  STATUS: "status",
  LONGSTRIP: "longstrip",
  NSFW: "nsfw",
} as const;

const ALL_GENRE_FILTER_OPTIONS = MANGADOT_GENRES.map((opt) => ({
  id: opt.id,
  title: opt.title,
}));

const SFW_GENRE_FILTER_OPTIONS = MANGADOT_GENRES.filter(
  (genre) => !genre.nsfw
).map((opt) => ({
  id: opt.id,
  title: opt.title,
}));

const ALL_TAG_FILTER_OPTIONS = MANGADOT_TAGS.map((opt) => ({
  id: opt.id,
  title: opt.title,
}));

const SFW_TAG_FILTER_OPTIONS = MANGADOT_TAGS.filter((tag) => !tag.nsfw).map(
  (opt) => ({
    id: opt.id,
    title: opt.title,
  })
);

const ORIGIN_FILTER_OPTIONS = MANGADOT_ORIGINS.map((org) => ({
  id: org.id,
  title: org.title,
}));

const STATUS_FILTER_OPTIONS = MANGADOT_STATUSES.map((st) => ({
  id: st.id,
  title: st.title,
}));

const SORT_OPTION_LIST = MANGADOT_SORT_OPTIONS.map((opt) => ({
  id: opt.id,
  title: opt.title,
}));

const CACHED_SORT_OPTIONS: SortOptions = {
  options: SORT_OPTION_LIST,
  disableOrdering: false,
};

/**
 * Helper constructing a Tri-State (`FilterType.TRI_STATE`) filter allowing
 * Neutral, Include (+), and Exclude (-) selection states in Suwatte.
 */
export function createTriStateFilter(
  id: string,
  title: string,
  options: ReadonlyArray<{ id: string; title: string }>,
  subtitle?: string
): SuwatteSearchFilter {
  const _type = FilterType.TRI_STATE;
  void _type;
  return SearchFilter(
    id,
    title,
    SelectFilter(
      options.map((opt) => ({ id: opt.id, title: opt.title })),
      true
    ),
    subtitle
  );
}

const SHARED_TAIL_FILTERS: readonly SuwatteSearchFilter[] = [
  SearchFilter(
    FILTER_IDS.ORIGIN,
    "Format / Origin",
    PickerFilter(ORIGIN_FILTER_OPTIONS),
    "Filter by country of origin (Manga, Manhwa, Manhua, OEL)"
  ),
  SearchFilter(
    FILTER_IDS.STATUS,
    "Status",
    PickerFilter(STATUS_FILTER_OPTIONS),
    "Filter by publication status"
  ),
  SearchFilter(
    FILTER_IDS.LONGSTRIP,
    "Longstrip / Webtoon Only",
    ToggleFilter(),
    "Only show vertical scroll / longstrip series"
  ),
  SearchFilter(
    FILTER_IDS.NSFW,
    "Include NSFW / Mature",
    ToggleFilter(),
    "Override mature/erotica content visibility for this search"
  ),
];

const CACHED_SEARCH_FILTERS_SFW: SuwatteSearchFilter[] = [
  createTriStateFilter(
    FILTER_IDS.GENRES,
    "Genres",
    SFW_GENRE_FILTER_OPTIONS,
    "Tap once to Include (+), twice to Exclude (-)"
  ),
  createTriStateFilter(
    FILTER_IDS.TAGS,
    "Tags",
    SFW_TAG_FILTER_OPTIONS,
    "Tap once to Include (+), twice to Exclude (-)"
  ),
  ...SHARED_TAIL_FILTERS,
];

const CACHED_SEARCH_FILTERS_NSFW: SuwatteSearchFilter[] = [
  createTriStateFilter(
    FILTER_IDS.GENRES,
    "Genres",
    ALL_GENRE_FILTER_OPTIONS,
    "Tap once to Include (+), twice to Exclude (-)"
  ),
  createTriStateFilter(
    FILTER_IDS.TAGS,
    "Tags",
    ALL_TAG_FILTER_OPTIONS,
    "Tap once to Include (+), twice to Exclude (-)"
  ),
  ...SHARED_TAIL_FILTERS,
];

export async function getSearchFilters(): Promise<SuwatteSearchFilter[]> {
  const showNsfw = await getShowNsfwPreference();
  return showNsfw ? CACHED_SEARCH_FILTERS_NSFW : CACHED_SEARCH_FILTERS_SFW;
}

export async function getSortOptions(): Promise<SortOptions> {
  return CACHED_SORT_OPTIONS;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeTriState(value: unknown): TriStateSelection | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const include: string[] = [];
  if (Array.isArray(value.include)) {
    for (let i = 0, len = value.include.length; i < len; i++) {
      const s = String(value.include[i]).trim();
      if (s.length > 0) {
        include.push(s);
      }
    }
  }

  const exclude: string[] = [];
  if (Array.isArray(value.exclude)) {
    for (let i = 0, len = value.exclude.length; i < len; i++) {
      const s = String(value.exclude[i]).trim();
      if (s.length > 0) {
        exclude.push(s);
      }
    }
  }

  if (include.length === 0 && exclude.length === 0) {
    return undefined;
  }
  return { include, exclude };
}

export function mapFiltersToExploreParams(
  filters?: unknown,
  sort?: { key: string; ascending?: boolean },
  query?: string,
  page = 1
): MangaDotExploreParams {
  const params: MangaDotExploreParams = {
    query: query?.trim() || undefined,
    page,
    mode: "explore",
  };

  if (sort?.key) {
    params.sortBy = sort.key;
    params.sortAscending = sort.ascending;
  }

  if (!isRecord(filters)) {
    return params;
  }

  const genres = normalizeTriState(filters[FILTER_IDS.GENRES]);
  if (genres) {
    params.genres = genres;
  }

  const tags = normalizeTriState(filters[FILTER_IDS.TAGS]);
  if (tags) {
    params.tags = tags;
  }

  const origin = filters[FILTER_IDS.ORIGIN];
  if (typeof origin === "string" && origin.length > 0 && origin !== "all") {
    params.origin = origin;
  } else if (Array.isArray(origin) && origin.length > 0) {
    const joined = origin
      .map((o) => String(o).trim())
      .filter((o) => o.length > 0 && o !== "all")
      .join(",");
    if (joined) {
      params.origin = joined;
    }
  }

  const status = filters[FILTER_IDS.STATUS];
  if (typeof status === "string" && status.length > 0 && status !== "all") {
    params.status = status;
  }

  const longstripVal = filters[FILTER_IDS.LONGSTRIP];
  if (typeof longstripVal === "boolean") {
    params.longstripOnly = longstripVal;
  }

  const nsfwVal = filters[FILTER_IDS.NSFW];
  if (typeof nsfwVal === "boolean") {
    params.includeNsfw = nsfwVal;
  }

  return params;
}

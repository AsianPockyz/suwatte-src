import {
  PickerFilter,
  SearchFilter,
  type SearchFilter as SuwatteSearchFilter,
  SelectFilter,
  type SortOptions,
} from "@suwatte/toolchain";
import {
  WEEBCENTRAL_ADULT_OPTIONS,
  WEEBCENTRAL_FORMATS,
  WEEBCENTRAL_OFFICIAL_OPTIONS,
  WEEBCENTRAL_SORT_OPTIONS,
  WEEBCENTRAL_STATUSES,
  WEEBCENTRAL_TAGS,
} from "./constants.js";
import { getShowAdultPreference } from "./preferences.js";
import type {
  TriStateSelection,
  WeebCentralAdultFilter,
  WeebCentralExploreParams,
  WeebCentralTriFlag,
} from "./types.js";

export enum FilterType {
  TRI_STATE = "select",
  SELECT = "picker",
  TOGGLE = "toggle",
  TEXT = "text",
}

export const FILTER_IDS = {
  TAGS: "tags",
  FORMAT: "format",
  STATUS: "status",
  ADULT: "adult",
  OFFICIAL: "official",
} as const;

const ALL_TAG_FILTER_OPTIONS = WEEBCENTRAL_TAGS.map((opt) => ({
  id: opt.id,
  title: opt.title,
}));

const SFW_TAG_FILTER_OPTIONS = WEEBCENTRAL_TAGS.filter((tag) => !tag.nsfw).map(
  (opt) => ({
    id: opt.id,
    title: opt.title,
  })
);

const FORMAT_FILTER_OPTIONS = WEEBCENTRAL_FORMATS.map((fmt) => ({
  id: fmt.id,
  title: fmt.title,
}));

const STATUS_FILTER_OPTIONS = WEEBCENTRAL_STATUSES.map((st) => ({
  id: st.id,
  title: st.title,
}));

const ADULT_FILTER_OPTIONS = WEEBCENTRAL_ADULT_OPTIONS.map((opt) => ({
  id: opt.id,
  title: opt.title,
}));

const OFFICIAL_FILTER_OPTIONS = WEEBCENTRAL_OFFICIAL_OPTIONS.map((opt) => ({
  id: opt.id,
  title: opt.title,
}));

const SORT_OPTION_LIST = WEEBCENTRAL_SORT_OPTIONS.map((opt) => ({
  id: opt.id,
  title: opt.title,
}));

const CACHED_SORT_OPTIONS: SortOptions = {
  options: SORT_OPTION_LIST,
  disableOrdering: false,
};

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

const SHARED_STATIC_FILTERS: readonly SuwatteSearchFilter[] = [
  SearchFilter(
    FILTER_IDS.FORMAT,
    "Format / Type",
    PickerFilter(FORMAT_FILTER_OPTIONS),
    "Filter by series type (Manga, Manhwa, Manhua, OEL)"
  ),
  SearchFilter(
    FILTER_IDS.STATUS,
    "Status",
    PickerFilter(STATUS_FILTER_OPTIONS),
    "Filter by publication status"
  ),
  SearchFilter(
    FILTER_IDS.ADULT,
    "Adult Content",
    PickerFilter(ADULT_FILTER_OPTIONS),
    "Include, exclude, or restrict to adult content"
  ),
  SearchFilter(
    FILTER_IDS.OFFICIAL,
    "Official Translation",
    PickerFilter(OFFICIAL_FILTER_OPTIONS),
    "Filter by official translation availability"
  ),
];

const CACHED_SEARCH_FILTERS_SFW: SuwatteSearchFilter[] = [
  createTriStateFilter(
    FILTER_IDS.TAGS,
    "Tags & Genres",
    SFW_TAG_FILTER_OPTIONS,
    "Tap once to Include (+), twice to Exclude (-)"
  ),
  ...SHARED_STATIC_FILTERS,
];

const CACHED_SEARCH_FILTERS_ADULT: SuwatteSearchFilter[] = [
  createTriStateFilter(
    FILTER_IDS.TAGS,
    "Tags & Genres",
    ALL_TAG_FILTER_OPTIONS,
    "Tap once to Include (+), twice to Exclude (-)"
  ),
  ...SHARED_STATIC_FILTERS,
];

export async function getSearchFilters(): Promise<SuwatteSearchFilter[]> {
  const showAdult = await getShowAdultPreference();
  return showAdult ? CACHED_SEARCH_FILTERS_ADULT : CACHED_SEARCH_FILTERS_SFW;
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

function normalizeStatusParam(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === "all") {
    return undefined;
  }
  const lower = trimmed.toLowerCase();
  if (lower === "completed" || lower === "complete") {
    return "Complete";
  }
  if (lower === "cancelled" || lower === "canceled") {
    return "Canceled";
  }
  return trimmed;
}

function normalizeTriFlag(raw: unknown): WeebCentralTriFlag | undefined {
  if (typeof raw === "boolean") {
    return raw ? "True" : "False";
  }
  if (typeof raw !== "string") {
    return undefined;
  }
  const lower = raw.trim().toLowerCase();
  if (lower === "true") return "True";
  if (lower === "false") return "False";
  if (lower === "any") return "Any";
  return undefined;
}

export function mapFiltersToExploreParams(
  filters?: unknown,
  sort?: { key: string; ascending?: boolean },
  query?: string,
  page = 1
): WeebCentralExploreParams {
  const params: WeebCentralExploreParams = {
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

  const tags = normalizeTriState(filters[FILTER_IDS.TAGS]);
  if (tags) {
    params.tags = tags;
  }

  const format = filters[FILTER_IDS.FORMAT];
  if (typeof format === "string" && format.length > 0 && format !== "all") {
    params.format = format;
  } else if (Array.isArray(format) && format.length > 0) {
    const joined = format
      .map((f) => String(f).trim())
      .filter((f) => f.length > 0 && f !== "all")
      .join(",");
    if (joined) {
      params.format = joined;
    }
  } else if (isRecord(format) && Array.isArray(format.include)) {
    const joined = format.include
      .map((f) => String(f).trim())
      .filter((f) => f.length > 0 && f !== "all")
      .join(",");
    if (joined) {
      params.format = joined;
    }
  }

  const status = normalizeStatusParam(filters[FILTER_IDS.STATUS]);
  if (status) {
    params.status = status;
  }

  const adult = normalizeTriFlag(filters[FILTER_IDS.ADULT]);
  if (adult) {
    params.adult = adult as WeebCentralAdultFilter;
  }

  const official = normalizeTriFlag(filters[FILTER_IDS.OFFICIAL]);
  if (official) {
    params.official = official;
  }

  return params;
}

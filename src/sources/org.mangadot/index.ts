import {
  type Chapter,
  type ChapterPage,
  type Content,
  ContentRating,
  type Delegate,
  type HomePage,
  type Item,
  ItemListDestination,
  type ItemListRequest,
  type ItemPageResponse,
  type ItemPageSection,
  type NetworkRequest,
  type PagedItemList,
  PageSectionStyle,
  type PopulatedForm,
  type SearchFilter,
  type SearchRequest,
  type SortOptions,
  type SourceConfiguration,
  type SourceFeed,
  type SourceInfo,
  type UIForm,
} from "@suwatte/toolchain";
import {
  extractMangaId,
  MangaDotApiClient,
  parseChapterId,
  parseStringArrayField,
  parseTimestamp,
  resolveImageUrl,
  safeEncodeUrl,
} from "./api.js";
import {
  BASE_URL,
  CLOUDFLARE_FALLBACK_URL,
  FALLBACK_COVER_URL,
  getApiHeadersForMode,
  getImageHeadersForMode,
  MANGA_URL_REGEX,
  REFERER_URL,
  SOURCE_ID,
  SOURCE_NAME,
  SOURCE_VERSION,
  STANDARD_HEADERS,
} from "./constants.js";
import {
  getSearchFilters,
  getSortOptions,
  mapFiltersToExploreParams,
} from "./filters.js";
import {
  buildSettingsForm,
  getChapterCacheBufferDurationMs,
  getConnectionBrowsingMode,
  getUserPreferences,
  invalidatePreferencesCache,
  updateUserPreferences,
} from "./preferences.js";
import type {
  ChapterProvider,
  ContentResolver,
  DirectoryHandler,
  Filterable,
  HomeProvider,
  MangaDotExploreParams,
  MangaDotSourceConfiguration,
  PreferenceProvider,
  Searchable,
} from "./types.js";

const HOME_SECTION_KEYS = {
  MOST_TRACKED: "most_tracked",
  LATEST_UPDATES: "latest_updates",
  TOP_RATED: "top_rated",
  RECENTLY_ADDED: "recently_added",
} as const;

const DIRECTORY_FEED_KEYS = {
  DISCOVER: "discover",
  MOST_TRACKED: "most_tracked",
  LATEST_UPDATES: "latest_updates",
  TOP_RATED: "top_rated",
  RECENTLY_ADDED: "recently_added",
  MOST_VIEWED: "most_viewed",
} as const;

const STATIC_CONFIGURATION: MangaDotSourceConfiguration = Object.freeze({
  imageReferer: REFERER_URL,
  cloudflareResolutionURL: CLOUDFLARE_FALLBACK_URL,
  standardHeaders: STANDARD_HEADERS,
});

const MOST_TRACKED_DESTINATION = ItemListDestination(
  { key: DIRECTORY_FEED_KEYS.MOST_TRACKED },
  "Most Tracked"
);
const LATEST_UPDATES_DESTINATION = ItemListDestination(
  { key: DIRECTORY_FEED_KEYS.LATEST_UPDATES },
  "Latest Updates"
);
const TOP_RATED_DESTINATION = ItemListDestination(
  { key: DIRECTORY_FEED_KEYS.TOP_RATED },
  "Top Rated"
);
const RECENTLY_ADDED_DESTINATION = ItemListDestination(
  { key: DIRECTORY_FEED_KEYS.RECENTLY_ADDED },
  "Recently Added"
);

const STATIC_CUSTOM_FEEDS: SourceFeed[] = [
  {
    id: DIRECTORY_FEED_KEYS.DISCOVER,
    title: "Discover",
    content: {
      page: "home",
    },
  },
  {
    id: DIRECTORY_FEED_KEYS.MOST_TRACKED,
    title: "Most Tracked",
    content: {
      list: {
        key: DIRECTORY_FEED_KEYS.MOST_TRACKED,
      },
    },
  },
  {
    id: DIRECTORY_FEED_KEYS.LATEST_UPDATES,
    title: "Latest Updates",
    content: {
      list: {
        key: DIRECTORY_FEED_KEYS.LATEST_UPDATES,
      },
    },
  },
  {
    id: DIRECTORY_FEED_KEYS.TOP_RATED,
    title: "Top Rated",
    content: {
      list: {
        key: DIRECTORY_FEED_KEYS.TOP_RATED,
      },
    },
  },
  {
    id: DIRECTORY_FEED_KEYS.RECENTLY_ADDED,
    title: "Recently Added",
    content: {
      list: {
        key: DIRECTORY_FEED_KEYS.RECENTLY_ADDED,
      },
    },
  },
  {
    id: DIRECTORY_FEED_KEYS.MOST_VIEWED,
    title: "Most Viewed",
    content: {
      list: {
        key: DIRECTORY_FEED_KEYS.MOST_VIEWED,
      },
    },
  },
];

const STATIC_HOME_PAGE: HomePage = {
  feeds: STATIC_CUSTOM_FEEDS,
};

interface FeedDefaultConfig {
  readonly mode: MangaDotExploreParams["mode"];
  readonly defaultSortBy?: string;
  readonly defaultSortAscending?: boolean;
}

const FEED_EXPLORE_CONFIG: Readonly<Record<string, FeedDefaultConfig>> = {
  [DIRECTORY_FEED_KEYS.DISCOVER]: {
    mode: "most_tracked",
  },
  [DIRECTORY_FEED_KEYS.MOST_TRACKED]: {
    mode: "most_tracked",
  },
  [DIRECTORY_FEED_KEYS.LATEST_UPDATES]: {
    mode: "latest_updates",
  },
  [DIRECTORY_FEED_KEYS.TOP_RATED]: {
    mode: "top_rated",
  },
  [DIRECTORY_FEED_KEYS.RECENTLY_ADDED]: {
    mode: "recently_added",
  },
  [DIRECTORY_FEED_KEYS.MOST_VIEWED]: {
    mode: "most_viewed",
    defaultSortBy: "views",
    defaultSortAscending: false,
  },
};

export default class Target
  implements
    Delegate,
    HomeProvider,
    DirectoryHandler,
    Searchable,
    Filterable,
    ContentResolver,
    ChapterProvider,
    PreferenceProvider
{
  static readonly info: SourceInfo = {
    id: SOURCE_ID,
    name: SOURCE_NAME,
    version: SOURCE_VERSION,
    website: BASE_URL,
    rating: ContentRating.EVERYONE,
    thumbnail: FALLBACK_COVER_URL,
    languages: ["en"],
  };

  public readonly info: SourceInfo = Target.info;
  public readonly api: MangaDotApiClient;
  static readonly extractMangaId = extractMangaId;
  public readonly extractMangaId = extractMangaId;
  static readonly parseChapterId = parseChapterId;
  public readonly parseChapterId = parseChapterId;
  static readonly parseTimestamp = parseTimestamp;
  public readonly parseTimestamp = parseTimestamp;
  static readonly parseStringArrayField = parseStringArrayField;
  public readonly parseStringArrayField = parseStringArrayField;
  static readonly resolveImageUrl = resolveImageUrl;
  public readonly resolveImageUrl = resolveImageUrl;
  static readonly safeEncodeUrl = safeEncodeUrl;
  public readonly safeEncodeUrl = safeEncodeUrl;
  static readonly getImageHeadersForMode = getImageHeadersForMode;
  public readonly getImageHeadersForMode = getImageHeadersForMode;
  static readonly getApiHeadersForMode = getApiHeadersForMode;
  public readonly getApiHeadersForMode = getApiHeadersForMode;
  static readonly getConnectionBrowsingMode = getConnectionBrowsingMode;
  public readonly getConnectionBrowsingMode = getConnectionBrowsingMode;
  static readonly getChapterCacheBufferDurationMs =
    getChapterCacheBufferDurationMs;
  public readonly getChapterCacheBufferDurationMs =
    getChapterCacheBufferDurationMs;
  static readonly invalidatePreferencesCache = invalidatePreferencesCache;
  public readonly invalidatePreferencesCache = invalidatePreferencesCache;

  constructor(api?: MangaDotApiClient) {
    this.api = api instanceof MangaDotApiClient ? api : new MangaDotApiClient();
  }

  /**
   * Provides source-level configuration including imageReferer, cloudflareResolutionURL, and standardHeaders.
   */
  getConfiguration(): SourceConfiguration {
    return STATIC_CONFIGURATION;
  }

  /**
   * Intercepts outgoing image requests to inject active browsing mode headers and Referer.
   */
  async willRequestImage(
    requestOrUrl: NetworkRequest | string
  ): Promise<NetworkRequest> {
    return this.api.configureImageRequest(requestOrUrl);
  }

  // =========================================================================
  // HomeProvider
  // =========================================================================

  async getHomePage(): Promise<HomePage> {
    return STATIC_HOME_PAGE;
  }

  async getItemPage(key: string, page: number): Promise<ItemPageResponse> {
    if (page > 1 && key === "home") {
      return {
        sections: [],
        isLastPage: true,
      };
    }

    const prefs = await getUserPreferences();

    const settled = await Promise.allSettled([
      this.api.fetchSection("most-tracked", 1, 21, prefs),
      this.api.fetchSection("latest-updates", 1, 21, prefs),
      this.api.fetchSection("top-rated", 1, 21, prefs),
      this.api.fetchSection("recently-added", 1, 21, prefs),
    ]);

    const extractItems = (
      res: PromiseSettledResult<PagedItemList>
    ): Item[] => {
      if (res.status === "fulfilled" && Array.isArray(res.value?.items)) {
        return res.value.items;
      }
      return [];
    };

    const candidateSections: ItemPageSection[] = [
      {
        id: HOME_SECTION_KEYS.MOST_TRACKED,
        title: "Most Tracked",
        subtitle: "Reader favorites on MangaDotNet",
        style: PageSectionStyle.BANNER,
        items: extractItems(settled[0]),
        destination: MOST_TRACKED_DESTINATION,
      },
      {
        id: HOME_SECTION_KEYS.LATEST_UPDATES,
        title: "Latest Updates",
        subtitle: "Recently updated manga, manhwa, and manhua chapters",
        style: PageSectionStyle.DEFAULT,
        items: extractItems(settled[1]),
        destination: LATEST_UPDATES_DESTINATION,
      },
      {
        id: HOME_SECTION_KEYS.TOP_RATED,
        title: "Top Rated",
        subtitle: "Highest-rated series by reader scores",
        style: PageSectionStyle.DEFAULT,
        items: extractItems(settled[2]),
        destination: TOP_RATED_DESTINATION,
      },
      {
        id: HOME_SECTION_KEYS.RECENTLY_ADDED,
        title: "Recently Added",
        subtitle: "Newest titles added to MangaDotNet",
        style: PageSectionStyle.DEFAULT,
        items: extractItems(settled[3]),
        destination: RECENTLY_ADDED_DESTINATION,
      },
    ];

    const sections = candidateSections.filter(
      (sec) => Array.isArray(sec.items) && sec.items.length > 0
    );

    if (sections.length === 0) {
      for (const res of settled) {
        if (
          res.status === "rejected" &&
          res.reason instanceof CloudflareError
        ) {
          throw res.reason;
        }
      }
    }

    return {
      sections,
      isLastPage: true,
    };
  }

  async getPageSectionItems(
    sectionKey: string,
    _pageKey: string
  ): Promise<Item[]> {
    const config = FEED_EXPLORE_CONFIG[sectionKey];
    const res = await this.api.fetchExplore({
      mode: config?.mode ?? "most_tracked",
      sortBy: config?.defaultSortBy,
      sortAscending: config?.defaultSortAscending,
      page: 1,
    });
    return res.items;
  }

  // =========================================================================
  // DirectoryHandler
  // =========================================================================

  async getCustomFeeds(): Promise<SourceFeed[]> {
    return STATIC_CUSTOM_FEEDS;
  }

  async getItemList(
    request: ItemListRequest,
    page: number
  ): Promise<PagedItemList> {
    const key = request.key ?? DIRECTORY_FEED_KEYS.MOST_TRACKED;
    const config = FEED_EXPLORE_CONFIG[key];
    const sortBy = request.sort?.key ?? config?.defaultSortBy;
    const sortAscending =
      request.sort?.ascending ?? config?.defaultSortAscending;

    return this.api.fetchExplore({
      mode: config?.mode ?? "most_tracked",
      sortBy,
      sortAscending,
      page,
    });
  }

  // =========================================================================
  // Searchable & Filterable
  // =========================================================================

  async getSearchFilters(): Promise<SearchFilter[]> {
    return getSearchFilters();
  }

  async getSortOptions(): Promise<SortOptions> {
    return getSortOptions();
  }

  async getSearchResults(
    request: SearchRequest,
    page: number
  ): Promise<PagedItemList> {
    const exploreParams = mapFiltersToExploreParams(
      request.filters,
      request.sort,
      request.query,
      page
    );
    return this.api.fetchExplore(exploreParams);
  }

  // =========================================================================
  // ContentResolver
  // =========================================================================

  canResolveUrl(url: string): boolean {
    const trimmed = (url ?? "").trim();
    return MANGA_URL_REGEX.test(trimmed);
  }

  async resolveUrl(url: string): Promise<Content> {
    return this.getContent(url);
  }

  async getContent(contentId: string): Promise<Content> {
    const { content } = await this.api.fetchSeriesDetails(contentId);
    return content;
  }

  // =========================================================================
  // ChapterProvider
  // =========================================================================

  async getChapters(contentId: string): Promise<Chapter[]> {
    return this.api.fetchChapters(contentId);
  }

  async getChapterPages(
    contentId: string,
    chapterId: string
  ): Promise<ChapterPage[]> {
    return this.api.fetchChapterPages(contentId, chapterId);
  }

  // =========================================================================
  // PreferenceProvider
  // =========================================================================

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

Target.info.version = SOURCE_VERSION;

export {
  extractMangaId,
  parseChapterId,
  parseStringArrayField,
  parseTimestamp,
  resolveImageUrl,
  safeEncodeUrl,
} from "./api.js";
export {
  getApiHeadersForMode,
  getImageHeadersForMode,
} from "./constants.js";
export {
  getChapterCacheBufferDurationMs,
  getConnectionBrowsingMode,
  invalidatePreferencesCache,
} from "./preferences.js";
export { Target };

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
  extractChapterId,
  extractSeriesId,
  parseChapterListHtml,
  parseChapterPagesHtml,
  parseSearchResultsHtml,
  parseSeriesDetailHtml,
  parseUpdatesHtml,
  resolveImageUrl,
  safeEncodeUrl,
  WeebCentralApiClient,
} from "./api.js";
import {
  BASE_URL,
  CLOUDFLARE_FALLBACK_URL,
  FALLBACK_COVER_URL,
  getApiHeadersForMode,
  getImageHeadersForMode,
  getPageHeadersForMode,
  REFERER_URL,
  SERIES_URL_REGEX,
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
  PreferenceProvider,
  Searchable,
  WeebCentralExploreParams,
  WeebCentralSourceConfiguration,
} from "./types.js";

const HOME_SECTION_KEYS = {
  HOT_UPDATES: "hot_updates",
  LATEST_UPDATES: "latest_updates",
  POPULAR: "popular",
} as const;

const DIRECTORY_FEED_KEYS = {
  DISCOVER: "discover",
  HOT_UPDATES: "hot_updates",
  LATEST_UPDATES: "latest_updates",
  POPULAR: "popular",
  RECENTLY_ADDED: "recently_added",
  SUBSCRIBERS: "subscribers",
} as const;

const STATIC_CONFIGURATION: WeebCentralSourceConfiguration = Object.freeze({
  imageReferer: REFERER_URL,
  cloudflareResolutionURL: CLOUDFLARE_FALLBACK_URL,
  standardHeaders: STANDARD_HEADERS,
});

const HOT_UPDATES_DESTINATION = ItemListDestination(
  { key: DIRECTORY_FEED_KEYS.HOT_UPDATES },
  "Hot Updates"
);
const LATEST_UPDATES_DESTINATION = ItemListDestination(
  { key: DIRECTORY_FEED_KEYS.LATEST_UPDATES },
  "Latest Updates"
);
const POPULAR_DESTINATION = ItemListDestination(
  { key: DIRECTORY_FEED_KEYS.POPULAR },
  "Popular Series"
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
    id: DIRECTORY_FEED_KEYS.HOT_UPDATES,
    title: "Hot Updates",
    content: {
      list: {
        key: DIRECTORY_FEED_KEYS.HOT_UPDATES,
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
    id: DIRECTORY_FEED_KEYS.POPULAR,
    title: "Popular",
    content: {
      list: {
        key: DIRECTORY_FEED_KEYS.POPULAR,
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
    id: DIRECTORY_FEED_KEYS.SUBSCRIBERS,
    title: "Most Subscribed",
    content: {
      list: {
        key: DIRECTORY_FEED_KEYS.SUBSCRIBERS,
      },
    },
  },
];

const STATIC_HOME_PAGE: HomePage = {
  feeds: STATIC_CUSTOM_FEEDS,
};

interface FeedDefaultConfig {
  readonly mode: WeebCentralExploreParams["mode"];
  readonly defaultSortBy?: string;
  readonly defaultSortAscending?: boolean;
}

const FEED_EXPLORE_CONFIG: Readonly<Record<string, FeedDefaultConfig>> = {
  [DIRECTORY_FEED_KEYS.DISCOVER]: {
    mode: "hot_updates",
  },
  [DIRECTORY_FEED_KEYS.HOT_UPDATES]: {
    mode: "hot_updates",
  },
  [DIRECTORY_FEED_KEYS.LATEST_UPDATES]: {
    mode: "latest_updates",
  },
  [DIRECTORY_FEED_KEYS.POPULAR]: {
    mode: "popular",
    defaultSortBy: "Popularity",
    defaultSortAscending: false,
  },
  [DIRECTORY_FEED_KEYS.RECENTLY_ADDED]: {
    mode: "recently_added",
    defaultSortBy: "Recently Added",
    defaultSortAscending: false,
  },
  [DIRECTORY_FEED_KEYS.SUBSCRIBERS]: {
    mode: "subscribers",
    defaultSortBy: "Subscribers",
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
  public readonly api: WeebCentralApiClient;
  static readonly extractSeriesId = extractSeriesId;
  public readonly extractSeriesId = extractSeriesId;
  static readonly extractChapterId = extractChapterId;
  public readonly extractChapterId = extractChapterId;
  static readonly resolveImageUrl = resolveImageUrl;
  public readonly resolveImageUrl = resolveImageUrl;
  static readonly safeEncodeUrl = safeEncodeUrl;
  public readonly safeEncodeUrl = safeEncodeUrl;
  static readonly getImageHeadersForMode = getImageHeadersForMode;
  public readonly getImageHeadersForMode = getImageHeadersForMode;
  static readonly getPageHeadersForMode = getPageHeadersForMode;
  public readonly getPageHeadersForMode = getPageHeadersForMode;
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

  constructor(api?: WeebCentralApiClient) {
    this.api =
      api instanceof WeebCentralApiClient ? api : new WeebCentralApiClient();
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

    let firstCfError: unknown = null;
    const captureShelf = async (
      work: Promise<PagedItemList>
    ): Promise<Item[]> => {
      try {
        const res = await work;
        return Array.isArray(res?.items) ? res.items : [];
      } catch (error) {
        if (error instanceof CloudflareError && !firstCfError) {
          firstCfError = error;
        }
        return [];
      }
    };

    const [hotItems, latestItems, popularItems] = await Promise.all([
      captureShelf(this.api.fetchHotUpdates(1, prefs)),
      captureShelf(this.api.fetchLatestUpdates(1, prefs)),
      captureShelf(
        this.api.fetchExplore(
          {
            mode: "popular",
            sortBy: "Popularity",
            sortAscending: false,
            page: 1,
            limit: 24,
          },
          prefs
        )
      ),
    ]);

    const candidateSections: ItemPageSection[] = [
      {
        id: HOME_SECTION_KEYS.HOT_UPDATES,
        title: "Hot Updates",
        subtitle: "Trending and active releases on WeebCentral",
        style: PageSectionStyle.BANNER,
        items: hotItems,
        destination: HOT_UPDATES_DESTINATION,
      },
      {
        id: HOME_SECTION_KEYS.LATEST_UPDATES,
        title: "Latest Updates",
        subtitle: "Recently updated manga, manhwa, and manhua chapters",
        style: PageSectionStyle.DEFAULT,
        items: latestItems,
        destination: LATEST_UPDATES_DESTINATION,
      },
      {
        id: HOME_SECTION_KEYS.POPULAR,
        title: "Popular Series",
        subtitle: "Most popular titles across WeebCentral",
        style: PageSectionStyle.DEFAULT,
        items: popularItems,
        destination: POPULAR_DESTINATION,
      },
    ];

    const sections = candidateSections.filter(
      (sec) => Array.isArray(sec.items) && sec.items.length > 0
    );

    if (sections.length === 0 && firstCfError) {
      throw firstCfError;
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
      mode: config?.mode ?? "popular",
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
    const key = request.key ?? DIRECTORY_FEED_KEYS.POPULAR;
    const config = FEED_EXPLORE_CONFIG[key];
    const sortBy = request.sort?.key ?? config?.defaultSortBy;
    const sortAscending =
      request.sort?.ascending ?? config?.defaultSortAscending;

    return this.api.fetchExplore({
      mode: config?.mode ?? "popular",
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
    return SERIES_URL_REGEX.test(trimmed);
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

Target.info.version = 1.0;

export {
  extractChapterId,
  extractSeriesId,
  parseChapterListHtml,
  parseChapterPagesHtml,
  parseSearchResultsHtml,
  parseSeriesDetailHtml,
  parseUpdatesHtml,
  resolveImageUrl,
  safeEncodeUrl,
} from "./api.js";
export {
  getApiHeadersForMode,
  getImageHeadersForMode,
  getPageHeadersForMode,
} from "./constants.js";
export {
  getChapterCacheBufferDurationMs,
  getConnectionBrowsingMode,
  invalidatePreferencesCache,
} from "./preferences.js";
export { Target };

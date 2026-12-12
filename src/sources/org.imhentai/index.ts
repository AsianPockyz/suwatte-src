import {
  type Chapter,
  type ChapterPage,
  type Content,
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
import { buildRouteUrl, resolveServerFromGalleryId } from "./api.js";
import {
  BASE_URL,
  BROWSE_FEED_KEYS,
  ContentRating,
  GALLERY_URL_REGEX,
  HOME_SECTION_KEYS,
  SOURCE_ID,
  SOURCE_LANGUAGES,
  SOURCE_NAME,
  SOURCE_VERSION,
  STATIC_CONFIGURATION,
  THUMBNAIL_FILENAME,
} from "./constants.js";
import {
  getSearchFilters,
  getSortOptions,
  mapFiltersToExploreParams,
} from "./filters.js";
import {
  buildSettingsForm,
  getUserPreferences,
  updateUserPreferences,
} from "./preferences.js";
import {
  ImHentaiScraperClient,
  buildChapterPagesFromMeta,
  extractPageResolutionMeta,
  filterAndMapGalleryCards,
  isCardVisible,
  parseChapterPagesFromHtml,
  parseGalleryCards,
  parseGalleryDetail,
  parseRelatedGalleryCards,
} from "./scraper.js";
import type {
  ChapterProvider,
  ContentResolver,
  DirectoryHandler,
  Filterable,
  HomeProvider,
  PreferenceProvider,
  Searchable,
} from "./types.js";

const LATEST_DESTINATION = ItemListDestination(
  { key: BROWSE_FEED_KEYS.LATEST },
  "Latest"
);

const POPULAR_DESTINATION = ItemListDestination(
  { key: BROWSE_FEED_KEYS.POPULAR },
  "Popular"
);

const TOP_RATED_DESTINATION = ItemListDestination(
  { key: BROWSE_FEED_KEYS.TOP_RATED },
  "Top Rated"
);

const DOWNLOADED_DESTINATION = ItemListDestination(
  { key: BROWSE_FEED_KEYS.DOWNLOADED },
  "Most Downloaded"
);

export const STATIC_CUSTOM_FEEDS: SourceFeed[] = [
  {
    id: BROWSE_FEED_KEYS.DISCOVER,
    title: "Discover",
    content: {
      page: "home",
    },
  },
  {
    id: BROWSE_FEED_KEYS.LATEST,
    title: "Latest",
    content: {
      list: {
        key: BROWSE_FEED_KEYS.LATEST,
      },
    },
  },
  {
    id: BROWSE_FEED_KEYS.POPULAR,
    title: "Popular",
    content: {
      list: {
        key: BROWSE_FEED_KEYS.POPULAR,
      },
    },
  },
  {
    id: BROWSE_FEED_KEYS.TOP_RATED,
    title: "Top Rated",
    content: {
      list: {
        key: BROWSE_FEED_KEYS.TOP_RATED,
      },
    },
  },
  {
    id: BROWSE_FEED_KEYS.DOWNLOADED,
    title: "Most Downloaded",
    content: {
      list: {
        key: BROWSE_FEED_KEYS.DOWNLOADED,
      },
    },
  },
];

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
    rating: ContentRating.ADULT,
    thumbnail: THUMBNAIL_FILENAME,
    languages: [...SOURCE_LANGUAGES],
  };

  static readonly buildChapterPagesFromMeta = buildChapterPagesFromMeta;
  static readonly buildRouteUrl = buildRouteUrl;
  static readonly extractPageResolutionMeta = extractPageResolutionMeta;
  static readonly filterAndMapGalleryCards = filterAndMapGalleryCards;
  static readonly isCardVisible = isCardVisible;
  static readonly parseGalleryCards = parseGalleryCards;
  static readonly parseGalleryDetail = parseGalleryDetail;
  static readonly parseRelatedGalleryCards = parseRelatedGalleryCards;
  static readonly resolveServerFromGalleryId = resolveServerFromGalleryId;

  public readonly info: SourceInfo = Target.info;
  public readonly scraper: ImHentaiScraperClient;
  public readonly buildChapterPagesFromMeta = buildChapterPagesFromMeta;
  public readonly buildRouteUrl = buildRouteUrl;
  public readonly extractPageResolutionMeta = extractPageResolutionMeta;
  public readonly filterAndMapGalleryCards = filterAndMapGalleryCards;
  public readonly isCardVisible = isCardVisible;
  public readonly parseGalleryCards = parseGalleryCards;
  public readonly parseGalleryDetail = parseGalleryDetail;
  public readonly parseRelatedGalleryCards = parseRelatedGalleryCards;
  public readonly resolveServerFromGalleryId = resolveServerFromGalleryId;

  private cachedHomeSections: {
    timestamp: number;
    data: ItemPageResponse;
  } | null = null;

  constructor(scraper?: ImHentaiScraperClient) {
    this.scraper =
      scraper instanceof ImHentaiScraperClient
        ? scraper
        : new ImHentaiScraperClient();
  }

  getConfiguration(): SourceConfiguration {
    return STATIC_CONFIGURATION;
  }

  async willRequestImage(request: NetworkRequest): Promise<NetworkRequest> {
    return this.scraper.configureImageRequest(request);
  }

  // =========================================================================
  // HomeProvider (4 Concurrent Native Shelves)
  // =========================================================================

  async getHomePage(): Promise<HomePage> {
    const homeSections = await this.getItemPage("home", 1);
    return {
      feeds: STATIC_CUSTOM_FEEDS,
      sections: homeSections.sections,
      isLastPage: homeSections.isLastPage,
    } as HomePage;
  }

  async getItemPage(key: string, page: number): Promise<ItemPageResponse> {
    if (page > 1 && key === "home") {
      return {
        sections: [],
        isLastPage: true,
      };
    }

    const now = Date.now();
    if (
      this.cachedHomeSections &&
      now - this.cachedHomeSections.timestamp < 10000
    ) {
      return this.cachedHomeSections.data;
    }

    const prefs = await getUserPreferences();

    const [latestRes, popularRes, topRatedRes, downloadedRes] =
      await Promise.all([
        this.scraper.fetchFeedItems(BROWSE_FEED_KEYS.LATEST, 1, prefs),
        this.scraper.fetchFeedItems(BROWSE_FEED_KEYS.POPULAR, 1, prefs),
        this.scraper.fetchFeedItems(BROWSE_FEED_KEYS.TOP_RATED, 1, prefs),
        this.scraper.fetchFeedItems(BROWSE_FEED_KEYS.DOWNLOADED, 1, prefs),
      ]);

    const candidateSections: ItemPageSection[] = [
      {
        id: HOME_SECTION_KEYS.LATEST,
        title: "Latest",
        subtitle: "Fresh releases on IMHentai",
        style: PageSectionStyle.DEFAULT,
        items: latestRes.items,
        destination: LATEST_DESTINATION,
      },
      {
        id: HOME_SECTION_KEYS.POPULAR,
        title: "Popular",
        subtitle: "Most viewed galleries on IMHentai",
        style: PageSectionStyle.DEFAULT,
        items: popularRes.items,
        destination: POPULAR_DESTINATION,
      },
      {
        id: HOME_SECTION_KEYS.TOP_RATED,
        title: "Top Rated",
        subtitle: "Highest rated galleries on IMHentai",
        style: PageSectionStyle.DEFAULT,
        items: topRatedRes.items,
        destination: TOP_RATED_DESTINATION,
      },
      {
        id: HOME_SECTION_KEYS.DOWNLOADED,
        title: "Most Downloaded",
        subtitle: "Most downloaded galleries on IMHentai",
        style: PageSectionStyle.DEFAULT,
        items: downloadedRes.items,
        destination: DOWNLOADED_DESTINATION,
      },
    ];

    const nonEmptySections = candidateSections.filter(
      (s) => Array.isArray(s.items) && s.items.length > 0
    );

    const sections: ItemPageSection[] =
      nonEmptySections.length > 0
        ? nonEmptySections
        : [
            {
              id: HOME_SECTION_KEYS.LATEST,
              title: "Latest",
              subtitle: "Fresh releases on IMHentai",
              style: PageSectionStyle.DEFAULT,
              destination: LATEST_DESTINATION,
            },
          ];

    const response: ItemPageResponse = {
      sections,
      isLastPage: true,
    };
    this.cachedHomeSections = { timestamp: now, data: response };
    return response;
  }

  async getPageSectionItems(
    sectionKey: string,
    _pageKey: string
  ): Promise<Item[]> {
    const prefs = await getUserPreferences();
    const res = await this.scraper.fetchFeedItems(sectionKey, 1, prefs);
    return res.items;
  }

  // =========================================================================
  // DirectoryHandler (5 Native Feeds)
  // =========================================================================

  async getCustomFeeds(): Promise<SourceFeed[]> {
    return STATIC_CUSTOM_FEEDS;
  }

  async getItemList(
    request: ItemListRequest,
    page: number
  ): Promise<PagedItemList> {
    const key = request.key ?? BROWSE_FEED_KEYS.LATEST;
    const sortBy = request.sort?.key;
    const prefs = await getUserPreferences();
    return this.scraper.fetchFeedItems(key, page, prefs, sortBy);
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
    const prefs = await getUserPreferences();
    return this.scraper.fetchSearchResults(exploreParams, prefs);
  }

  // =========================================================================
  // ContentResolver
  // =========================================================================

  canResolveUrl(url: string): boolean {
    const trimmed = (url ?? "").trim();
    return GALLERY_URL_REGEX.test(trimmed);
  }

  async resolveUrl(url: string): Promise<Content> {
    return this.getContent(url);
  }

  async getContent(contentId: string): Promise<Content> {
    return this.scraper.fetchContent(contentId);
  }

  // =========================================================================
  // ChapterProvider
  // =========================================================================

  async getChapters(contentId: string): Promise<Chapter[]> {
    return this.scraper.fetchChapters(contentId);
  }

  async getChapterPages(
    contentId: string,
    chapterId: string
  ): Promise<ChapterPage[]> {
    return this.scraper.fetchChapterPages(contentId, chapterId);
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
    this.cachedHomeSections = null;
  }
}

Target.info.version = SOURCE_VERSION;

export { buildRouteUrl, resolveServerFromGalleryId } from "./api.js";
export {
  buildChapterPagesFromMeta,
  extractPageResolutionMeta,
  filterAndMapGalleryCards,
  isCardVisible,
  parseChapterPagesFromHtml,
  parseGalleryCards,
  parseGalleryDetail,
  parseRelatedGalleryCards,
} from "./scraper.js";
export { Target };

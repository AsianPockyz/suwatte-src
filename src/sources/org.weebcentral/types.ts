import type {
  Chapter,
  ChapterPage,
  Content,
  HomePage,
  Item,
  ItemListRequest,
  ItemPageResponse,
  PagedItemList,
  PopulatedForm,
  SearchFilter,
  SearchRequest,
  SortOptions,
  SourceConfiguration,
  SourceFeed,
  UIForm,
} from "@suwatte/toolchain";

export type ConnectionBrowsingMode =
  | "mobile_safari"
  | "standard_native"
  | "strict_browser";

export type ChapterCacheBufferOption = "off" | "5m" | "15m";

export type WeebCentralAdultFilter = "Any" | "True" | "False";

export type WeebCentralTriFlag = "Any" | "True" | "False";

export interface WeebCentralSeriesSummary {
  id: string;
  slug?: string;
  url?: string;
  title: string;
  coverImage: string;
  type?: string | null;
  status?: string | null;
  year?: number | null;
  tags?: string[];
  latestChapter?: string | null;
  isAdult?: boolean;
  isOfficial?: boolean;
}

export interface WeebCentralSeriesDetail extends WeebCentralSeriesSummary {
  additionalTitles: string[];
  synopsis: string;
  authors: string[];
  artists: string[];
  hasAnime?: boolean;
  recommendations?: WeebCentralSeriesSummary[];
}

export interface WeebCentralRawChapter {
  id: string;
  url: string;
  title: string;
  number: number;
  volume?: number;
  date?: Date;
  index: number;
}

export interface WeebCentralUserPreferences {
  connectionBrowsingMode: ConnectionBrowsingMode;
  chapterCacheBuffer: ChapterCacheBufferOption;
  enabledFormats: string[];
  showAdult: boolean;
  excludedTags: string[];
}

export interface CompiledFilterContext {
  readonly allowedFormatsSet: ReadonlySet<string>;
  readonly excludedTagSet: ReadonlySet<string>;
  readonly showAdult: boolean;
}

export interface WeebCentralSourceConfiguration extends SourceConfiguration {
  cloudflareResolutionURL?: string;
  standardHeaders?: Readonly<Record<string, string>>;
}

export interface TriStateSelection {
  include: string[];
  exclude: string[];
}

export interface WeebCentralExploreParams {
  query?: string;
  page?: number;
  limit?: number;
  format?: string;
  status?: string;
  tags?: TriStateSelection;
  sortBy?: string;
  sortAscending?: boolean;
  adult?: WeebCentralAdultFilter;
  official?: WeebCentralTriFlag;
  anime?: WeebCentralTriFlag;
  mode?:
    | "explore"
    | "hot_updates"
    | "latest_updates"
    | "popular"
    | "recently_added"
    | "most_subscribed"
    | "subscribers"
    | string;
}

export interface SeriesDetailsResult {
  content: Content;
  chapters: Chapter[];
  raw: WeebCentralSeriesDetail;
}

export interface HomeProvider {
  getHomePage(): Promise<HomePage>;
  getItemPage(key: string, page: number): Promise<ItemPageResponse>;
  getPageSectionItems(sectionKey: string, pageKey: string): Promise<Item[]>;
}

export interface DirectoryHandler {
  getCustomFeeds(): Promise<SourceFeed[]>;
  getItemList(request: ItemListRequest, page: number): Promise<PagedItemList>;
}

export interface Searchable {
  getSearchResults(request: SearchRequest, page: number): Promise<PagedItemList>;
}

export interface Filterable {
  getSearchFilters(): Promise<SearchFilter[]>;
  getSortOptions(): Promise<SortOptions>;
}

export interface ContentResolver {
  getContent(contentId: string): Promise<Content>;
  canResolveUrl?(url: string): boolean;
  resolveUrl?(url: string): Promise<Content>;
}

export interface ChapterProvider {
  getChapters(contentId: string): Promise<Chapter[]>;
  getChapterPages(contentId: string, chapterId: string): Promise<ChapterPage[]>;
}

export interface PreferenceProvider {
  getSettingsPage(): Promise<UIForm | null>;
  getPreferenceMenu?(): Promise<UIForm | null>;
  onFormSubmitted(id: string, data: PopulatedForm): Promise<void>;
}

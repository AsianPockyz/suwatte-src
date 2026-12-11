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

export type MangaDotContentRating =
  | "safe"
  | "suggestive"
  | "erotica"
  | "pornographic";

export interface MangaDotPagination {
  current_page?: number;
  total_pages?: number | null;
  total_results?: number | null;
  total_manga?: number | null;
  per_page?: number;
  next_cursor?: string | null;
}

export interface MangaDotSummary {
  id: number | string;
  title: string;
  title_romanized?: string | null;
  title_native?: string | null;
  photo?: string | null;
  genres?: string[] | null;
  status?: string | null;
  country_of_origin?: string | null;
  chapter_count?: number | null;
  latest_chapter_number?: number | string | null;
  last_chapter_date?: string | null;
  year?: number | null;
  content_rating?: MangaDotContentRating | string | null;
  is_adult?: boolean | null;
  is_longstrip?: boolean | null;
  is_blurworthy?: boolean | null;
  avg_rating?: number | null;
  rating_count?: number | null;
  tracked_count?: number | null;
  view_count?: number | null;
  has_volumes?: boolean | null;
  has_scanlator_group?: boolean | null;
}

export interface MangaDotSectionResponse {
  manga_list: MangaDotSummary[];
  pagination?: MangaDotPagination | null;
}

export interface MangaDotSearchResponse {
  manga_list: MangaDotSummary[];
  pagination?: MangaDotPagination | null;
  query?: string;
  search_engine?: string;
}

export interface MangaDotTagItem {
  name: string;
  weight?: string | null;
  is_adult?: boolean | null;
}

export interface MangaDotTagCategory {
  category: string;
  is_adult?: boolean | null;
  tags: MangaDotTagItem[];
}

export interface MangaDotDetail extends MangaDotSummary {
  description?: string | null;
  alt_titles?: string[] | null;
  tags?: Array<MangaDotTagCategory | MangaDotTagItem | string> | null;
  banner_image?: string | null;
  authors?: string[] | string | null;
  artists?: string[] | string | null;
  scanlation_group?: string | null;
  chapter_languages?: string[] | null;
  source_url?: string | null;
  date_added?: string | null;
  is_hot?: boolean | null;
  is_popular?: boolean | null;
  rating?: number | null;
}

export interface MangaDotDetailResponse {
  manga?: MangaDotDetail | null;
  total_chapters?: number | null;
  latest_chapter_number?: number | string | null;
  total_volumes?: number | null;
  first_chapter_id?: number | null;
  first_chapter_source?: string | null;
}

export interface MangaDotChapterGroup {
  id: number | string;
  name: string;
  slug?: string | null;
  is_scanlator?: boolean | null;
}

export interface MangaDotChapterItem {
  id: number | string;
  chapter_number: number | string;
  volume_number?: number | string | null;
  chapter_title?: string | null;
  language?: string | null;
  group_id?: number | string | null;
  group_name?: string | null;
  groups?: MangaDotChapterGroup[] | null;
  scanlator_name?: string | null;
  uploader_username?: string | null;
  date_added?: string | null;
  page_count?: number | null;
  source?: "user" | "scraper" | string | null;
}

export interface MangaDotPageImage {
  url: string;
  w?: number | null;
  h?: number | null;
  filename?: string | null;
}

export interface MangaDotChapterImagesResponse {
  chapter?: {
    id?: number | string;
    manga_id?: number | string;
    chapter_number?: number | string;
    volume_number?: number | string | null;
    chapter_title?: string | null;
    language?: string | null;
    is_longstrip?: boolean | null;
  } | null;
  manga?: {
    id?: number | string;
    title?: string | null;
    photo?: string | null;
    country_of_origin?: string | null;
    is_longstrip?: boolean | null;
  } | null;
  images?: Array<MangaDotPageImage | string> | null;
}

export interface MangaDotUserPreferences {
  connectionBrowsingMode: ConnectionBrowsingMode;
  chapterCacheBuffer: ChapterCacheBufferOption;
  deduplicateChapters: boolean;
  scanlatorWhitelist: string[];
  contentRatings: string[];
  showNsfw: boolean;
  excludedGenres: string[];
  excludedTags: string[];
  enabledFormats: string[];
}

export interface CompiledFilterContext {
  readonly allowedRatingsSet: ReadonlySet<string>;
  readonly allowsNsfw: boolean;
  readonly excludedGenreSet: ReadonlySet<string>;
  readonly excludedTagSet: ReadonlySet<string>;
  readonly allowedFormatsSet: ReadonlySet<string>;
}

export interface MangaDotSourceConfiguration extends SourceConfiguration {
  cloudflareResolutionURL?: string;
  standardHeaders?: Readonly<Record<string, string>>;
}

export interface TriStateSelection {
  include: string[];
  exclude: string[];
}

export interface MangaDotExploreParams {
  query?: string;
  page?: number;
  limit?: number;
  mode?:
    | "explore"
    | "most_tracked"
    | "latest_updates"
    | "top_rated"
    | "recently_added"
    | "most_viewed"
    | string;
  sortBy?: string;
  sortAscending?: boolean;
  genres?: TriStateSelection;
  tags?: TriStateSelection;
  origin?: string;
  status?: string;
  longstripOnly?: boolean;
  includeNsfw?: boolean;
}

export interface SeriesDetailsResult {
  content: Content;
  raw: MangaDotDetail;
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

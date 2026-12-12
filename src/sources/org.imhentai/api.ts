import {
  ALL_CATEGORY_SLUGS,
  BASE_URL,
  BROWSE_FEED_KEYS,
  CATEGORY_OPTIONS,
  DEFAULT_IMAGE_EXT,
  DEFAULT_SERVER_ID,
  EXTENSION_CODE_MAP,
  FALLBACK_COVER_URL,
  GALLERY_PATH_REGEX,
  GALLERY_URL_REGEX,
  HASH_ID_REGEX,
  HOME_SECTION_KEYS,
  HTTP_PREFIX_REGEX,
  LANGUAGE_FLAG_KEYS,
  LANGUAGE_SLUG_TO_FLAG,
  LEADING_DOT_REGEX,
  NUMERIC_ONLY_REGEX,
  PREFIX_ID_REGEX,
  PROTOCOL_RELATIVE_REGEX,
  SORT_OPTIONS,
  TRIM_SLASHES_REGEX,
  VIEW_PATH_REGEX,
  WHITESPACE_REGEX,
} from "./constants.js";
import {
  normalizeCategorySlug,
  normalizeLanguageSlug,
  normalizeNamespace,
  parseHiddenTags,
} from "./preferences.js";
import type {
  ImHentaiCategorySlug,
  ImHentaiExploreParams,
  ImHentaiLanguageSlug,
  ImHentaiNamespace,
  ImHentaiSortKey,
  ImHentaiStructuredToken,
  ImHentaiUserPreferences,
} from "./types.js";

const VALID_SORT_KEYS: ReadonlySet<string> = new Set(
  SORT_OPTIONS.map((s) => s.id)
);

const CATEGORY_SLUG_TO_FLAG: Readonly<Record<ImHentaiCategorySlug, string>> =
  Object.freeze({
    doujinshi: "d",
    manga: "m",
    "artist-cg": "a",
    "game-cg": "g",
    western: "w",
    "image-set": "i",
  });

const CATEGORY_FLAG_ORDER: readonly {
  slug: ImHentaiCategorySlug;
  flag: string;
}[] = CATEGORY_OPTIONS.map((c) => ({ slug: c.id, flag: c.flag }));

/**
 * Detects whether an image URL points to a blank placeholder GIF, flag icon,
 * or non-media asset rather than live CDN media.
 */
export function isPlaceholderImageUrl(url: string | undefined | null): boolean {
  if (!url) return true;
  const clean = url.trim().toLowerCase();
  if (!clean) return true;
  return (
    clean.includes("blank.gif") ||
    clean.includes("pixel.gif") ||
    clean.includes("placeholder") ||
    clean.includes("/flags/") ||
    clean.includes("/flag_") ||
    clean.startsWith("/images/") ||
    clean.startsWith("/assets/images/") ||
    clean.includes("about:blank") ||
    clean.startsWith("data:image")
  );
}

/**
 * Normalizes any relative, protocol-relative, or HTTP URL into an HTTPS URL.
 */
export function normalizeImageUrl(rawUrl: string | undefined | null): string {
  if (!rawUrl) return FALLBACK_COVER_URL;
  const trimmed = rawUrl.trim();
  if (!trimmed) return FALLBACK_COVER_URL;

  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return trimmed.replace(HTTP_PREFIX_REGEX, "https://");
  }
  if (PROTOCOL_RELATIVE_REGEX.test(trimmed)) {
    return `https:${trimmed}`;
  }
  if (trimmed.startsWith("/")) {
    return `${BASE_URL}${trimmed}`;
  }
  return `${BASE_URL}/${trimmed}`;
}

/**
 * Derives the Base CDN Directory URL from a cover or thumbnail URL.
 * e.g., https://m2.imhentai.xxx/007/5uqtji3sho/thumb.jpg?v=1 -> https://m2.imhentai.xxx/007/5uqtji3sho/
 */
export function deriveBaseCdnUrl(
  rawUrl: string | undefined | null
): string | undefined {
  if (!rawUrl) return undefined;
  const clean = rawUrl.split("?")[0]?.split("#")[0]?.trim() ?? "";
  if (!clean || isPlaceholderImageUrl(clean)) return undefined;

  const normalized = normalizeImageUrl(clean);
  const lastSlashIdx = normalized.lastIndexOf("/");
  if (lastSlashIdx !== -1) {
    const base = normalized.substring(0, lastSlashIdx + 1);
    if (base.startsWith("https://") || base.startsWith("http://")) {
      return base.replace(HTTP_PREFIX_REGEX, "https://");
    }
  }
  return undefined;
}

/**
 * Maps a gallery numeric ID to an IMHentai media server subdomain (m1..m11)
 * as a fallback when `load_server` or thumbnail CDN domains are missing.
 */
export function resolveServerFromGalleryId(
  galleryId: string | number
): string {
  const id =
    typeof galleryId === "number"
      ? galleryId
      : parseInt(String(galleryId).trim(), 10);
  if (!Number.isFinite(id) || id <= 0) {
    return DEFAULT_SERVER_ID;
  }
  if (id <= 274825) return "1";
  if (id <= 403818) return "2";
  if (id <= 527143) return "3";
  if (id <= 632481) return "4";
  if (id <= 816010) return "5";
  if (id <= 970098) return "6";
  if (id <= 1121113) return "7";
  if (id <= 1259410) return "8";
  if (id <= 1400000) return "9";
  if (id <= 1550000) return "10";
  return "11";
}

export function buildGalleryUrl(id: string): string {
  const cleanId = id.replace(TRIM_SLASHES_REGEX, "");
  return `${BASE_URL}/gallery/${cleanId}/`;
}

export function buildReaderUrl(id: string, page = 1): string {
  const cleanId = id.replace(TRIM_SLASHES_REGEX, "");
  return `${BASE_URL}/view/${cleanId}/${page}/`;
}

export function buildRandomUrl(): string {
  return `${BASE_URL}/random/`;
}

/**
 * Constructs a fully qualified image CDN URL guaranteed to have a valid file extension.
 * Supports:
 * - (baseUrl, pageNumber, ext): `${baseUrl}${pageNumber}.${cleanExt}`
 * - (serverId, loadDir, pageNumber, ext, loadId?): `https://m${server}.imhentai.xxx/${dir}/[loadId/]${pageNumber}.${cleanExt}`
 */
export function buildImageUrl(
  baseOrServer: string,
  dirOrPage: string | number,
  pageOrExt?: number | string,
  maybePage?: number,
  maybeExt?: string,
  maybeLoadId?: string
): string {
  if (
    baseOrServer.startsWith("https://") ||
    baseOrServer.startsWith("http://")
  ) {
    const cleanBase = baseOrServer.endsWith("/")
      ? baseOrServer.replace(HTTP_PREFIX_REGEX, "https://")
      : `${baseOrServer.replace(HTTP_PREFIX_REGEX, "https://")}/`;
    const pageNum =
      typeof dirOrPage === "number"
        ? dirOrPage
        : parseInt(String(dirOrPage), 10) || 1;
    const rawExt =
      typeof pageOrExt === "string" ? pageOrExt : DEFAULT_IMAGE_EXT;
    const cleanExt =
      EXTENSION_CODE_MAP[rawExt.toLowerCase().replace(LEADING_DOT_REGEX, "")] ??
      (rawExt && rawExt !== "undefined" && rawExt !== "null"
        ? rawExt
        : DEFAULT_IMAGE_EXT);
    return `${cleanBase}${pageNum}.${cleanExt}`;
  }

  const cleanServerId =
    baseOrServer.replace(/^m/i, "").trim() || DEFAULT_SERVER_ID;
  const cleanLoadDir =
    String(dirOrPage).replace(TRIM_SLASHES_REGEX, "").trim() || "001";
  const cleanLoadId = maybeLoadId?.replace(TRIM_SLASHES_REGEX, "").trim();

  let pageNum = 1;
  let rawExt = DEFAULT_IMAGE_EXT;

  if (maybeExt !== undefined) {
    pageNum = maybePage ?? 1;
    rawExt = maybeExt;
  } else if (typeof pageOrExt === "number") {
    pageNum = pageOrExt;
    rawExt = (maybePage as unknown as string) || DEFAULT_IMAGE_EXT;
  }

  const cleanExt =
    EXTENSION_CODE_MAP[rawExt.toLowerCase().replace(LEADING_DOT_REGEX, "")] ??
    (rawExt && rawExt !== "undefined" && rawExt !== "null"
      ? rawExt
      : DEFAULT_IMAGE_EXT);

  const dirPath =
    cleanLoadId && !cleanLoadDir.includes("/")
      ? `${cleanLoadDir}/${cleanLoadId}`
      : cleanLoadDir;

  return `https://m${cleanServerId}.imhentai.xxx/${dirPath}/${pageNum}.${cleanExt}`;
}

// ============================================================================
// Native Query, Filter & Routing Engine
// ============================================================================

export function normalizeSortKey(raw?: string): ImHentaiSortKey {
  if (!raw) return "lt";
  const clean = raw.trim().toLowerCase();
  if (VALID_SORT_KEYS.has(clean)) {
    return clean as ImHentaiSortKey;
  }
  switch (clean) {
    case "latest":
    case "newest":
    case "recent":
    case "date":
      return "lt";
    case "popular":
    case "popularity":
    case "most_viewed":
    case "views":
      return "pp";
    case "top_rated":
    case "top-rated":
    case "toprated":
    case "rating":
      return "tr";
    case "downloaded":
    case "most_downloaded":
    case "most-downloaded":
    case "downloads":
      return "dl";
    default:
      return "lt";
  }
}

export function toUrlSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function hasActiveSearchFilters(params: ImHentaiExploreParams): boolean {
  return Boolean(
    (params.category && params.category !== "all") ||
      (params.categories?.include && params.categories.include.length > 0) ||
      (params.categories?.exclude && params.categories.exclude.length > 0) ||
      params.language ||
      params.tags?.trim() ||
      params.artists?.trim() ||
      params.groups?.trim() ||
      params.parodies?.trim() ||
      params.characters?.trim() ||
      params.speechless
  );
}

export type DirectSearchTarget =
  | { type: "random" }
  | { type: "gallery"; id: string };

/**
 * Detects deep links, `#12345`, `id:12345`, bare gallery IDs, and `random`.
 */
export function detectDirectSearchTarget(
  params: ImHentaiExploreParams
): DirectSearchTarget | null {
  if (params.random === true) {
    return { type: "random" };
  }

  const trimmed = (params.query ?? "").trim();
  if (!trimmed) return null;

  if (trimmed.toLowerCase() === "random") {
    return { type: "random" };
  }

  const urlMatch = GALLERY_URL_REGEX.exec(trimmed);
  if (urlMatch?.[1]) {
    return { type: "gallery", id: urlMatch[1] };
  }

  const galleryPathMatch = GALLERY_PATH_REGEX.exec(trimmed);
  if (galleryPathMatch?.[1] && !trimmed.includes(" ")) {
    return { type: "gallery", id: galleryPathMatch[1] };
  }

  const viewPathMatch = VIEW_PATH_REGEX.exec(trimmed);
  if (viewPathMatch?.[1] && !trimmed.includes(" ")) {
    return { type: "gallery", id: viewPathMatch[1] };
  }

  const hashMatch = HASH_ID_REGEX.exec(trimmed);
  if (hashMatch?.[1]) {
    return { type: "gallery", id: hashMatch[1] };
  }

  const prefixMatch = PREFIX_ID_REGEX.exec(trimmed);
  if (prefixMatch?.[1]) {
    return { type: "gallery", id: prefixMatch[1] };
  }

  if (NUMERIC_ONLY_REGEX.test(trimmed) && !hasActiveSearchFilters(params)) {
    return { type: "gallery", id: trimmed };
  }

  return null;
}

function tokenizeQueryString(raw: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: string | null = null;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) {
      current += ch;
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    current += ch;
  }
  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

function cleanTokenValue(raw: string): string {
  return raw
    .trim()
    .replace(/^["']+|["']+$/g, "")
    .replace(/_/g, " ")
    .replace(WHITESPACE_REGEX, " ")
    .trim()
    .toLowerCase();
}

function appendCommaFilterTokens(
  raw: string | undefined,
  namespace: ImHentaiNamespace,
  target: ImHentaiStructuredToken[]
): void {
  if (!raw || typeof raw !== "string") return;
  const parts = raw.split(",");
  for (let i = 0; i < parts.length; i++) {
    let part = (parts[i] ?? "").trim();
    if (!part) continue;
    let sign: "+" | "-" = "+";
    if (part.startsWith("-")) {
      sign = "-";
      part = part.slice(1).trim();
    } else if (part.startsWith("+")) {
      part = part.slice(1).trim();
    }
    const val = cleanTokenValue(part);
    if (!val) continue;
    target.push({ sign, namespace, value: val });
  }
}

export interface ResolvedRouteResult {
  url: string;
  effectiveLanguage: ImHentaiLanguageSlug;
  enabledCategories: ReadonlySet<ImHentaiCategorySlug>;
  blacklistSet: ReadonlySet<string>;
  sort: ImHentaiSortKey;
  keywords: string[];
  structuredTokens: ImHentaiStructuredToken[];
}

/**
 * Resolves effective language, categories, structured tokens, hidden tag exclusions,
 * and produces the canonical IMHentai URL (`/home/`, `/language/.../`, `/search/`, or `/advsearch/`).
 */
export function buildRouteUrl(
  params: ImHentaiExploreParams,
  prefs: ImHentaiUserPreferences
): ResolvedRouteResult {
  const safePage = Math.max(1, params.page ?? 1);
  const sort = normalizeSortKey(params.sortBy);

  const keywords: string[] = [];
  const structuredTokens: ImHentaiStructuredToken[] = [];
  let queryLanguage: ImHentaiLanguageSlug | null = null;
  const queryIncludeCategories: ImHentaiCategorySlug[] = [];
  const queryExcludeCategories: ImHentaiCategorySlug[] = [];

  // 1. Parse free-text query + inline structured tokens
  if (params.query && params.query.trim().length > 0) {
    const rawTokens = tokenizeQueryString(params.query.trim());
    for (let i = 0; i < rawTokens.length; i++) {
      let tok = rawTokens[i] ?? "";
      if (!tok) continue;

      let sign: "+" | "-" = "+";
      if (tok.startsWith("-")) {
        sign = "-";
        tok = tok.slice(1);
      } else if (tok.startsWith("+")) {
        tok = tok.slice(1);
      }

      const colonIdx = tok.indexOf(":");
      if (colonIdx > 0) {
        const ns = normalizeNamespace(tok.slice(0, colonIdx));
        const val = cleanTokenValue(tok.slice(colonIdx + 1));
        if (ns && val) {
          if (ns === "language") {
            const langSlug = normalizeLanguageSlug(val);
            if (sign === "+" && langSlug) {
              queryLanguage = langSlug;
              continue;
            }
          }
          if (ns === "category") {
            const catSlug = normalizeCategorySlug(val);
            if (catSlug) {
              if (sign === "+") {
                queryIncludeCategories.push(catSlug);
              } else {
                queryExcludeCategories.push(catSlug);
              }
              continue;
            }
          }
          structuredTokens.push({ sign, namespace: ns, value: val });
          continue;
        }
      }

      const plain = cleanTokenValue(tok);
      if (!plain) continue;

      if (sign === "-") {
        structuredTokens.push({ sign: "-", namespace: "tag", value: plain });
      } else {
        keywords.push(plain);
      }
    }
  }

  // 2. Merge tapped taxonomy token (from TagSection / Credit / getItemList)
  if (params.taxonomyToken) {
    const { namespace, value } = params.taxonomyToken;
    const cleanVal = cleanTokenValue(value);
    if (cleanVal) {
      if (namespace === "language") {
        const langSlug = normalizeLanguageSlug(cleanVal);
        if (langSlug) {
          queryLanguage = langSlug;
        }
      } else if (namespace === "category") {
        const catSlug = normalizeCategorySlug(cleanVal);
        if (catSlug) {
          queryIncludeCategories.push(catSlug);
        }
      } else {
        structuredTokens.push({ sign: "+", namespace, value: cleanVal });
      }
    }
  }

  // 3. Merge structured search filters
  appendCommaFilterTokens(params.tags, "tag", structuredTokens);
  appendCommaFilterTokens(params.artists, "artist", structuredTokens);
  appendCommaFilterTokens(params.groups, "group", structuredTokens);
  appendCommaFilterTokens(params.parodies, "parody", structuredTokens);
  appendCommaFilterTokens(params.characters, "character", structuredTokens);

  // 4. Resolve Effective Language:
  // Priority: explicit language: token in query -> manual language filter / speechless toggle -> prefs.language
  let filterLanguage: ImHentaiLanguageSlug | null = null;
  if (params.speechless === true) {
    filterLanguage = "speechless";
  } else if (params.language) {
    filterLanguage = normalizeLanguageSlug(params.language);
  }

  const effectiveLanguage: ImHentaiLanguageSlug =
    queryLanguage ?? filterLanguage ?? prefs.language ?? "english";

  // 5. Resolve Effective Categories (6 flags: d, m, a, g, w, i)
  const explicitIncludes = new Set<ImHentaiCategorySlug>(queryIncludeCategories);
  if (params.category && params.category !== "all") {
    const norm = normalizeCategorySlug(params.category);
    if (norm) explicitIncludes.add(norm);
  }
  if (params.categories?.include && params.categories.include.length > 0) {
    for (let i = 0; i < params.categories.include.length; i++) {
      const norm = normalizeCategorySlug(params.categories.include[i]);
      if (norm) explicitIncludes.add(norm);
    }
  }

  const explicitExcludes = new Set<ImHentaiCategorySlug>(queryExcludeCategories);
  if (params.categories?.exclude && params.categories.exclude.length > 0) {
    for (let i = 0; i < params.categories.exclude.length; i++) {
      const norm = normalizeCategorySlug(params.categories.exclude[i]);
      if (norm) explicitExcludes.add(norm);
    }
  }

  const enabledCategories = new Set<ImHentaiCategorySlug>();
  if (explicitIncludes.size > 0) {
    for (const cat of explicitIncludes) {
      if (!explicitExcludes.has(cat)) {
        enabledCategories.add(cat);
      }
    }
  } else {
    const prefExcluded = new Set<ImHentaiCategorySlug>(
      prefs.excludedCategories ?? []
    );
    for (let i = 0; i < ALL_CATEGORY_SLUGS.length; i++) {
      const cat = ALL_CATEGORY_SLUGS[i]!;
      if (!prefExcluded.has(cat) && !explicitExcludes.has(cat)) {
        enabledCategories.add(cat);
      }
    }
  }

  // Fallback: if all categories were excluded simultaneously, allow all 6 so flags are well-formed
  if (enabledCategories.size === 0) {
    for (let i = 0; i < ALL_CATEGORY_SLUGS.length; i++) {
      enabledCategories.add(ALL_CATEGORY_SLUGS[i]!);
    }
  }

  const hasCategoryRestrictions = enabledCategories.size < ALL_CATEGORY_SLUGS.length;

  // 6. Deduplicate structured tokens & inject prefs.hiddenTags as negative tokens
  const dedupedTokens: ImHentaiStructuredToken[] = [];
  const seenTokens = new Set<string>();
  const explicitPositiveSet = new Set<string>();

  for (let i = 0; i < keywords.length; i++) {
    const kw = keywords[i];
    if (kw) {
      explicitPositiveSet.add(kw);
      explicitPositiveSet.add(`tag:${kw}`);
    }
  }

  for (let i = 0; i < structuredTokens.length; i++) {
    const tok = structuredTokens[i]!;
    const key = `${tok.sign}${tok.namespace}:${tok.value}`;
    if (!seenTokens.has(key)) {
      seenTokens.add(key);
      dedupedTokens.push(tok);
    }
    if (tok.sign === "+") {
      explicitPositiveSet.add(`${tok.namespace}:${tok.value}`);
      if (tok.namespace === "tag") {
        explicitPositiveSet.add(tok.value);
      }
    }
  }

  const hiddenList = parseHiddenTags(prefs.hiddenTags);
  for (let i = 0; i < hiddenList.length; i++) {
    const hidden = hiddenList[i]!;
    const nsKey = `${hidden.namespace}:${hidden.value}`;
    if (
      explicitPositiveSet.has(nsKey) ||
      (hidden.namespace === "tag" && explicitPositiveSet.has(hidden.value))
    ) {
      continue;
    }
    const tokenKey = `-${nsKey}`;
    if (!seenTokens.has(tokenKey)) {
      seenTokens.add(tokenKey);
      dedupedTokens.push({
        sign: "-",
        namespace: hidden.namespace,
        value: hidden.value,
      });
    }
  }

  const blacklistSet = new Set<string>();
  for (let i = 0; i < dedupedTokens.length; i++) {
    const tok = dedupedTokens[i]!;
    if (tok.sign === "-") {
      blacklistSet.add(tok.value);
      blacklistSet.add(`${tok.namespace}:${tok.value}`);
    }
  }

  // 7. Build Native Path vs. /search/ & /advsearch/ URL
  const pageSuffix = safePage > 1 ? `?page=${safePage}` : "";

  if (keywords.length === 0 && !hasCategoryRestrictions) {
    if (dedupedTokens.length === 0) {
      if (effectiveLanguage === "all") {
        if (sort === "lt") {
          return {
            url: `${BASE_URL}/home/${pageSuffix}`,
            effectiveLanguage,
            enabledCategories,
            blacklistSet,
            sort,
            keywords,
            structuredTokens: dedupedTokens,
          };
        }
        if (sort === "pp") {
          return {
            url: `${BASE_URL}/popular/${pageSuffix}`,
            effectiveLanguage,
            enabledCategories,
            blacklistSet,
            sort,
            keywords,
            structuredTokens: dedupedTokens,
          };
        }
        if (sort === "tr") {
          return {
            url: `${BASE_URL}/top-rated/${pageSuffix}`,
            effectiveLanguage,
            enabledCategories,
            blacklistSet,
            sort,
            keywords,
            structuredTokens: dedupedTokens,
          };
        }
        if (sort === "dl") {
          return {
            url: `${BASE_URL}/downloaded/${pageSuffix}`,
            effectiveLanguage,
            enabledCategories,
            blacklistSet,
            sort,
            keywords,
            structuredTokens: dedupedTokens,
          };
        }
      } else if (sort === "lt" || sort === "pp") {
        const subPath = sort === "pp" ? "popular/" : "";
        return {
          url: `${BASE_URL}/language/${effectiveLanguage}/${subPath}${pageSuffix}`,
          effectiveLanguage,
          enabledCategories,
          blacklistSet,
          sort,
          keywords,
          structuredTokens: dedupedTokens,
        };
      }
    } else if (
      dedupedTokens.length === 1 &&
      dedupedTokens[0]!.sign === "+" &&
      effectiveLanguage === "all" &&
      (sort === "lt" || sort === "pp")
    ) {
      const single = dedupedTokens[0]!;
      const subPath = sort === "pp" ? "popular/" : "";
      return {
        url: `${BASE_URL}/${single.namespace}/${toUrlSlug(single.value)}/${subPath}${pageSuffix}`,
        effectiveLanguage,
        enabledCategories,
        blacklistSet,
        sort,
        keywords,
        structuredTokens: dedupedTokens,
      };
    }
  }

  // Build binary query flags for /search/ and /advsearch/
  const sortFlags = (["lt", "pp", "tr", "dl"] as const)
    .map((k) => `${k}=${k === sort ? 1 : 0}`)
    .join("&");

  const catFlags = CATEGORY_FLAG_ORDER.map(
    ({ slug, flag }) => `${flag}=${enabledCategories.has(slug) ? 1 : 0}`
  ).join("&");

  const activeLangFlag =
    effectiveLanguage === "all" || effectiveLanguage === "speechless"
      ? null
      : LANGUAGE_SLUG_TO_FLAG[effectiveLanguage] ?? "en";

  const langFlags = LANGUAGE_FLAG_KEYS.map(
    (k) => `${k}=${activeLangFlag === null || k === activeLangFlag ? 1 : 0}`
  ).join("&");

  const trailingParams = `apply=Search&${sortFlags}&${catFlags}&${langFlags}&page=${safePage}`;

  if (
    keywords.length === 0 &&
    (dedupedTokens.length > 0 || effectiveLanguage === "speechless")
  ) {
    const advParts = dedupedTokens.map(
      (t) => `${t.sign}${t.namespace}:"${t.value}"`
    );
    if (
      effectiveLanguage === "speechless" &&
      !advParts.some((p) => p.toLowerCase() === '+language:"speechless"')
    ) {
      advParts.push('+language:"speechless"');
    }
    const advKey = advParts.join(" ");
    const keyQuery = advKey ? `key=${encodeURIComponent(advKey)}&` : "";
    return {
      url: `${BASE_URL}/advsearch/?${keyQuery}${trailingParams}`,
      effectiveLanguage,
      enabledCategories,
      blacklistSet,
      sort,
      keywords,
      structuredTokens: dedupedTokens,
    };
  }

  const searchTerms: string[] = [...keywords];
  for (let i = 0; i < dedupedTokens.length; i++) {
    const t = dedupedTokens[i]!;
    if (t.sign === "+") {
      searchTerms.push(t.value);
    }
  }
  if (
    effectiveLanguage === "speechless" &&
    !searchTerms.includes("speechless")
  ) {
    searchTerms.push("speechless");
  }

  const keyQuery =
    searchTerms.length > 0
      ? `key=${encodeURIComponent(searchTerms.join(",")) }&`
      : "";

  return {
    url: `${BASE_URL}/search/?${keyQuery}${trailingParams}`,
    effectiveLanguage,
    enabledCategories,
    blacklistSet,
    sort,
    keywords,
    structuredTokens: dedupedTokens,
  };
}

/**
 * Convenience wrapper building a route plan from a feed key (browse feed,
 * home section, category slug, or tapped `ns:slug` tag destination).
 */
export function buildFeedRoute(
  feedKey: string,
  page: number,
  prefs: ImHentaiUserPreferences,
  sortBy?: string
): ResolvedRouteResult {
  const cleanKey = (feedKey || BROWSE_FEED_KEYS.LATEST).trim();
  const lowerKey = cleanKey.toLowerCase();

  let defaultSort: ImHentaiSortKey = "lt";
  let category: string | undefined;
  let taxonomyToken: { namespace: ImHentaiNamespace; value: string } | undefined;

  if (
    lowerKey === BROWSE_FEED_KEYS.POPULAR ||
    lowerKey === HOME_SECTION_KEYS.POPULAR
  ) {
    defaultSort = "pp";
  } else if (
    lowerKey === BROWSE_FEED_KEYS.TOP_RATED ||
    lowerKey === HOME_SECTION_KEYS.TOP_RATED
  ) {
    defaultSort = "tr";
  } else if (
    lowerKey === BROWSE_FEED_KEYS.DOWNLOADED ||
    lowerKey === HOME_SECTION_KEYS.DOWNLOADED
  ) {
    defaultSort = "dl";
  } else if (
    lowerKey === BROWSE_FEED_KEYS.LATEST ||
    lowerKey === HOME_SECTION_KEYS.LATEST ||
    lowerKey === BROWSE_FEED_KEYS.DISCOVER
  ) {
    defaultSort = "lt";
  } else {
    const colonIdx = cleanKey.indexOf(":");
    if (colonIdx > 0) {
      const ns = normalizeNamespace(cleanKey.slice(0, colonIdx));
      const rawVal = cleanKey.slice(colonIdx + 1).trim();
      if (ns && rawVal) {
        const decodedVal = rawVal.replace(/-/g, " ").trim();
        if (ns === "category") {
          category = normalizeCategorySlug(rawVal) ?? decodedVal;
        } else {
          taxonomyToken = { namespace: ns, value: decodedVal };
        }
      }
    } else {
      const maybeCat = normalizeCategorySlug(lowerKey);
      if (maybeCat) {
        category = maybeCat;
      }
    }
  }

  return buildRouteUrl(
    {
      page,
      sortBy: sortBy ? normalizeSortKey(sortBy) : defaultSort,
      category,
      taxonomyToken,
    },
    prefs
  );
}

export function buildFeedUrl(
  feedKey: string,
  page: number,
  prefs: ImHentaiUserPreferences,
  sortBy?: string
): string {
  return buildFeedRoute(feedKey, page, prefs, sortBy).url;
}

export function buildSearchUrl(
  params: ImHentaiExploreParams,
  prefs: ImHentaiUserPreferences
): string {
  return buildRouteUrl(params, prefs).url;
}

export function getCategoryFlagMap(): Readonly<
  Record<ImHentaiCategorySlug, string>
> {
  return CATEGORY_SLUG_TO_FLAG;
}

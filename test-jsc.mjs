import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import vm from "node:vm";
import {
  ChapterPageSchema,
  ChapterSchema,
  ContentSchema,
  HomePageSchema,
  ItemPageResponseSchema,
  PagedItemListSchema,
  SearchFilterSchema,
  SortOptionsSchema,
  SourceChapterTextSchema,
  SourceConfigurationSchema,
  SourceFeedSchema,
  SourceInfoSchema,
  UIFormSchema,
} from "./node_modules/@suwatte/toolchain/dist/validate/index.js";

console.log("=== Isolated JavaScriptCore Sandbox Test (Version 3.2) ===");

// 1. Read the compiled production bundle
const sttPath = path.resolve("./dist/sources/moe.atsu.stt");
assert.ok(fs.existsSync(sttPath), `Bundle file not found at ${sttPath}`);
const bundleCode = fs.readFileSync(sttPath, "utf8");
const bundleSize = Buffer.byteLength(bundleCode, "utf8");
console.log(`Loaded moe.atsu.stt: ${bundleSize} bytes`);
assert.ok(
  bundleSize > 100000,
  `Bundle size should be 100KB+, got ${bundleSize} bytes`
);

// 2. Set up a clean JavaScriptCore environment without Node.js runtime globals
const memoryStore = new Map();
let objectStoreQueryCount = 0;
let lastApiRequestHeaders = null;
let readChapterFetchCount = 0;
const recordedAtsuSearchRequests = [];
let atsuSearchMockMode = "ok";

const sampleItems = [
  {
    id: "solo-leveling",
    title: "Solo Leveling",
    englishTitle: "Solo Leveling",
    image: "posters/solo.webp",
    type: "Manwha",
    status: "Completed",
    mbRating: 9.5,
    views: 100000,
    mbContentRating: "Safe",
    genreIds: ["39"],
    tagIds: ["94"],
  },
  {
    id: "berserk-erotica",
    title: "Berserk",
    englishTitle: "Berserk",
    image: "posters/berserk.webp",
    type: "Manga",
    status: "Ongoing",
    mbRating: 9.8,
    views: 200000,
    isAdult: false,
    mbContentRating: "Erotica",
    genreIds: ["39"],
  },
  {
    id: "excluded-horror-manga",
    title: "Excluded Horror Series",
    image: "posters/horror.webp",
    type: "Manga",
    status: "Ongoing",
    mbContentRating: "Safe",
    genreIds: ["44"], // Horror
  },
  {
    id: "excluded-harem-manga",
    title: "Excluded Harem Series",
    image: "posters/harem.webp",
    type: "Manga",
    status: "Ongoing",
    mbContentRating: "Safe",
    tagIds: ["20"], // Harem
  },
  {
    id: "adult-only-manga",
    title: "Adult Only Series",
    image: "posters/adult.webp",
    type: "Manga",
    status: "Ongoing",
    isAdult: true,
    mbContentRating: "Pornographic",
  },
  {
    id: "omniscient-readers-viewpoint-novel",
    title: "Omniscient Reader's Viewpoint (Novel)",
    image: "posters/orv-novel.webp",
    type: "Novel",
    medium: "Novel",
    status: "Completed",
    mbContentRating: "Safe",
    mbRating: 9.9,
    views: 500000,
    genreIds: ["39"],
  },
  {
    id: "unordinary-oel",
    title: "unOrdinary",
    image: "posters/unordinary.webp",
    type: "OEL",
    medium: "Comic",
    status: "Ongoing",
    mbContentRating: "Safe",
    mbRating: 9.1,
    views: 150000,
  },
  {
    id: "anthology-other",
    title: "Indie Anthology Collection",
    image: "posters/anthology.webp",
    type: "OTHER",
    medium: "Comic",
    status: "Ongoing",
    mbContentRating: "Safe",
    mbRating: 8.7,
    views: 45000,
  },
  {
    id: "chinese-web-novel",
    title: "Martial Peak (Novel)",
    image: "posters/martial-peak.webp",
    type: "Manhua",
    medium: "Novel",
    status: "Ongoing",
    mbContentRating: "Safe",
    mbRating: 9.2,
    views: 600000,
  },
  {
    id: "japanese-light-novel",
    title: "Sword Art Online (Novel)",
    image: "posters/sao-novel.webp",
    type: "Manga",
    medium: "Novel",
    status: "Ongoing",
    mbContentRating: "Safe",
    mbRating: 9.0,
    views: 400000,
  },
  {
    id: "korean-web-novel",
    title: "The Second Coming of Gluttony (Novel)",
    image: "posters/scog-novel.webp",
    type: "Manwha",
    medium: "Novel",
    status: "Completed",
    mbContentRating: "Safe",
    mbRating: 9.4,
    views: 350000,
  },
  {
    id: "chinese-comic",
    title: "Tales of Demons and Gods",
    image: "posters/todag.webp",
    type: "Manhua",
    medium: "Comic",
    status: "Ongoing",
    mbContentRating: "Safe",
    mbRating: 9.3,
    views: 250000,
  },
];

class MockNetworkClient {
  constructor(builder) {
    this.builder = builder;
  }

  async get(url, config = {}) {
    lastApiRequestHeaders = config?.headers ? { ...config.headers } : null;
    if (url.includes("/api/novel/chapter")) {
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        data: JSON.stringify({
          novelChapter: {
            id: config?.params?.chapterId ?? "novel-ch-1",
            number: 1,
            title: "Prologue - Three Ways to Survive in a Ruined World",
            content: `
              <script>window.evilAdTracker = true;</script>
              <div class="ad-banner" id="sponsor-slot">Buy Coins Now!</div>
              <p class="novel-para" onclick="alert(1)">There are three ways to survive in a ruined world.</p>
              <p style="color:red">Now, I have forgotten a few, but one thing is certain: the fact that you who are reading this now will survive.</p>
              <ins class="adsbygoogle">Ad Slot</ins>
            `,
          },
        }),
      };
    }

    if (url.includes("/api/novel/page")) {
      const id = config?.params?.id ?? "omniscient-readers-viewpoint-novel";
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        data: JSON.stringify({
          novelPage: {
            id,
            title: "Omniscient Reader's Viewpoint",
            englishTitle: "Omniscient Reader's Viewpoint",
            image: "posters/orv-novel.webp",
            type: "Novel",
            medium: "Novel",
            status: "Completed",
            mbContentRating: "Safe",
            synopsis: "Only I know the end of this world.",
            authors: [{ name: "Sing N Song", type: "Author" }],
            genres: [{ id: "39", name: "Action" }],
          },
        }),
      };
    }

    if (url.includes("/api/novel/allChapters")) {
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        data: JSON.stringify({
          novelChapters: [
            {
              id: "novel-ch-1",
              number: 1,
              title: "Prologue - Three Ways to Survive",
              createdAt: 1710000000,
            },
            {
              id: "novel-ch-2",
              number: 2,
              title: "Episode 1 - Starting the Paid Service",
              createdAt: 1710086400,
            },
          ],
        }),
      };
    }

    if (url.includes("/api/manga/page")) {
      const id = config?.params?.id ?? "solo-leveling";
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        data: JSON.stringify({
          mangaPage: {
            id,
            title: "Solo Leveling",
            englishTitle: "Solo Leveling",
            image: "posters/solo.webp",
            type: "Manwha",
            medium: "Comic",
            status: "Completed",
            mbContentRating: "Safe",
            synopsis: "The weakest hunter of all mankind!",
            genres: [{ id: "39", name: "Action" }],
          },
        }),
      };
    }

    if (url.includes("/api/manga/allChapters")) {
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        data: JSON.stringify({
          chapters: [
            {
              id: "ch-100",
              number: 100,
              title: "Chapter 100",
              pageCount: 4,
              createdAt: 1710000000,
            },
          ],
        }),
      };
    }

    if (url.includes("/api/read/chapter")) {
      const chapterId = config?.params?.chapterId ?? "ch-100";
      const mangaId = config?.params?.mangaId ?? "";
      if (
        chapterId === "novel-ch-1" ||
        chapterId.includes("novel") ||
        mangaId.includes("novel")
      ) {
        return {
          status: 200,
          headers: { "content-type": "application/json" },
          data: JSON.stringify({
            novelChapter: {
              id: chapterId,
              number: 1,
              title: "Prologue - Three Ways to Survive in a Ruined World",
              content: `
              <script>window.evilAdTracker = true;</script>
              <div class="ad-banner" id="sponsor-slot">Buy Coins Now!</div>
              <p class="novel-para" onclick="alert(1)">There are three ways to survive in a ruined world.</p>
              <p style="color:red">Now, I have forgotten a few, but one thing is certain: the fact that you who are reading this now will survive.</p>
              <ins class="adsbygoogle">Ad Slot</ins>
            `,
            },
          }),
        };
      }
      readChapterFetchCount++;
      if (chapterId === "ch-err-14032") {
        throw new Error(
          "Socket hang up for /api/read/chapter?chapterId=14032&seq=50399"
        );
      }
      if (chapterId === "ch-err-429-cf") {
        return {
          status: 429,
          headers: { "cf-mitigated": "challenge" },
          data: "rate limited",
        };
      }
      if (chapterId === "ch-mixed-invalid") {
        return {
          status: 200,
          headers: { "content-type": "application/json" },
          data: JSON.stringify({
            readChapter: {
              id: chapterId,
              number: 1,
              pages: [
                null,
                { id: "p-empty", image: "   ", number: 1 },
                { id: "p-js", image: "javascript:alert(1)", number: 2 },
                { id: "p-valid-1", image: "pages/mixed/001.webp", number: 3 },
                { id: "p-data", image: "data:image/png;base64,AAA", number: 4 },
                {
                  id: "p-valid-2",
                  image: "HTTPS://atsu.moe/static/pages/mixed/002.webp",
                  number: 5,
                },
              ],
            },
          }),
        };
      }
      if (chapterId === "ch-all-invalid") {
        return {
          status: 200,
          headers: { "content-type": "application/json" },
          data: JSON.stringify({
            readChapter: {
              id: chapterId,
              number: 1,
              pages: [
                null,
                { id: "p-empty", image: "", number: 1 },
                { id: "p-js", image: "javascript:alert(1)", number: 2 },
                { id: "p-hostless", image: "https://ab", number: 3 },
              ],
            },
          }),
        };
      }
      if (chapterId === "ch-unordered") {
        return {
          status: 200,
          headers: { "content-type": "application/json" },
          data: JSON.stringify({
            readChapter: {
              id: chapterId,
              number: 1,
              pages: [
                null,
                { id: "p3", image: "pages/o/3.webp", number: 3 },
                { id: "pNan", image: "pages/o/nan.webp", number: NaN },
                { id: "p1", image: "pages/o/1.webp", number: 1 },
                { id: "pUndef", image: "pages/o/undef.webp" },
                { id: "p2", image: "pages/o/2.webp", number: 2 },
              ],
            },
          }),
        };
      }
      if (chapterId === "ch-numeric-lex") {
        return {
          status: 200,
          headers: { "content-type": "application/json" },
          data: JSON.stringify({
            readChapter: {
              id: chapterId,
              number: 1,
              pages: [
                { id: "p0", image: "pages/lex/0.webp", number: 1 },
                { id: "p1", image: "pages/lex/1.webp", number: 2 },
                { id: "p10", image: "pages/lex/10.webp", number: 3 },
                { id: "p2", image: "pages/lex/2.webp", number: 4 },
              ],
            },
          }),
        };
      }
      if (chapterId === "ch-numeric-padded") {
        return {
          status: 200,
          headers: { "content-type": "application/json" },
          data: JSON.stringify({
            readChapter: {
              id: chapterId,
              number: 1,
              pages: [
                { id: "p10", image: "pages/pad/010.webp?v=2", number: 1 },
                { id: "p2", image: "pages/pad/02.webp#top", number: 2 },
                { id: "p1", image: "pages/pad/001.webp", number: 3 },
                { id: "p0", image: "pages/pad/0.webp", number: 4 },
              ],
            },
          }),
        };
      }
      if (chapterId === "ch-numeric-dup") {
        return {
          status: 200,
          headers: { "content-type": "application/json" },
          data: JSON.stringify({
            readChapter: {
              id: chapterId,
              number: 1,
              pages: [
                { id: "p2", image: "pages/dup/2.webp", number: 1 },
                { id: "p01", image: "pages/dup/01.webp", number: 2 },
                { id: "p1", image: "pages/dup/1.webp", number: 3 },
              ],
            },
          }),
        };
      }
      if (chapterId === "ch-numeric-nonnumeric") {
        return {
          status: 200,
          headers: { "content-type": "application/json" },
          data: JSON.stringify({
            readChapter: {
              id: chapterId,
              number: 1,
              pages: [
                { id: "p10", image: "pages/non/10.webp", number: 1 },
                { id: "p2", image: "pages/non/2.webp", number: 2 },
                { id: "pcredits", image: "pages/non/credits.webp", number: 3 },
                { id: "p1", image: "pages/non/1.webp", number: 4 },
              ],
            },
          }),
        };
      }
      if (chapterId === "ch-numeric-mixed-invalid") {
        return {
          status: 200,
          headers: { "content-type": "application/json" },
          data: JSON.stringify({
            readChapter: {
              id: chapterId,
              number: 1,
              pages: [
                null,
                { id: "bad-js", image: "javascript:alert(1)", number: 1 },
                { id: "bad-empty", image: "", number: 2 },
                { id: "p10", image: "pages/mix/10.webp", number: 3 },
                { id: "p2", image: "pages/mix/2.webp", number: 4 },
                { id: "p0", image: "pages/mix/0.webp", number: 5 },
                { id: "p1", image: "pages/mix/1.webp", number: 6 },
              ],
            },
          }),
        };
      }
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        data: JSON.stringify({
          readChapter: {
            id: chapterId,
            number: 100,
            title: "Chapter 100",
            pages: [
              {
                id: "p1",
                image: "/static/pages/solo/100/001.webp",
                number: 1,
              },
              { id: "p2", image: "pages/solo/100/002.webp", number: 2 },
              {
                id: "p3",
                image: "https://atsu.moe/static/pages/solo/100/003.webp",
                number: 3,
              },
              {
                id: "p4",
                image: "https://cdn.atsu.moe/static/pages/solo/100/004.webp",
                number: 4,
              },
            ],
          },
        }),
      };
    }

    if (url.includes("/api/home2/")) {
      const tf = config?.params?.timeframe;
      if (
        tf !== undefined &&
        !["daily", "weekly", "monthly", "all"].includes(tf)
      ) {
        return {
          status: 400,
          headers: { "content-type": "application/json" },
          data: JSON.stringify({
            success: false,
            error: { name: "ZodError", message: `Invalid timeframe: ${tf}` },
          }),
        };
      }
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        data: JSON.stringify({
          items: sampleItems,
        }),
      };
    }

    if (url.includes("/collections/manga/documents/search")) {
      const recordedParams = { ...(config?.params ?? {}) };
      recordedAtsuSearchRequests.push({
        url,
        params: recordedParams,
      });

      if (atsuSearchMockMode === "reject_400_once") {
        atsuSearchMockMode = "ok";
        const err = new Error("Bad Request");
        err.response = {
          status: 400,
          headers: { "content-type": "application/json" },
          data: JSON.stringify({
            message:
              "Error with filter field `mbContentRating`: Filter value cannot be empty.",
          }),
        };
        throw err;
      }

      if (atsuSearchMockMode === "status_400_always") {
        return {
          status: 400,
          headers: { "content-type": "application/json" },
          data: JSON.stringify({
            message: "Simulated Typesense schema error",
          }),
        };
      }

      return {
        status: 200,
        headers: { "content-type": "application/json" },
        data: JSON.stringify({
          found: sampleItems.length,
          page: 1,
          hits: sampleItems.map((doc) => ({ document: doc })),
        }),
      };
    }

    return {
      status: 200,
      headers: { "content-type": "application/json" },
      data: JSON.stringify({}),
    };
  }
}

const jscSandbox = {
  console: {
    log: () => {},
    warn: () => {},
    error: () => {},
    info: () => {},
  },
  setTimeout,
  clearTimeout,
  NetworkClient: MockNetworkClient,
  ObjectStore: {
    get: async (key) => {
      objectStoreQueryCount++;
      return memoryStore.get(key) ?? null;
    },
    string: async (key) => {
      objectStoreQueryCount++;
      const v = memoryStore.get(key);
      return typeof v === "string" ? v : null;
    },
    boolean: async (key) => {
      objectStoreQueryCount++;
      const v = memoryStore.get(key);
      return typeof v === "boolean" ? v : null;
    },
    number: async (key) => {
      objectStoreQueryCount++;
      const v = memoryStore.get(key);
      return typeof v === "number" ? v : null;
    },
    stringArray: async (key) => {
      objectStoreQueryCount++;
      const v = memoryStore.get(key);
      return Array.isArray(v) ? v : null;
    },
    set: async (key, val) => memoryStore.set(key, val),
    remove: async (key) => memoryStore.delete(key),
  },
  CloudflareError: class CloudflareError extends Error {
    constructor(url) {
      super(`Cloudflare verification required for ${url}`);
      this.url = url;
    }
  },
  URL,
  encodeURI,
  decodeURI,
  encodeURIComponent,
  decodeURIComponent,
  Math,
  Date,
  JSON,
  Promise,
  Set,
  Map,
  WeakMap,
  Array,
  Object,
  Number,
  String,
  Boolean,
  RegExp,
  Error,
  TypeError,
  RangeError,
};

// Create pure VM context without Node globals (process, Buffer, require, etc.)
const jscContext = vm.createContext(jscSandbox);

// 3. Evaluate the .stt bundle in JavaScriptCore VM
vm.runInContext(bundleCode, jscContext);

const SourcePackage = jscContext.SourcePackage;
assert.ok(
  SourcePackage,
  "SourcePackage must be defined after bundle execution"
);
console.log(
  "PASS: Bundle evaluated cleanly in pure JSC environment (no Node globals)."
);

// 4. Verify SourceMetadata
const metadata = SourcePackage.SourceMetadata;
SourceInfoSchema.parse(metadata);
assert.equal(metadata.id, "moe.atsu", "Source ID must be moe.atsu");
assert.equal(metadata.name, "Atsumaru", "Source name must be Atsumaru");
assert.equal(metadata.version, 3.2, "Source version must be 3.2");
assert.equal(
  metadata.minSupportedAppVersion,
  undefined,
  "minSupportedAppVersion must not block install"
);
console.log(
  "PASS: SourceMetadata adheres to SourceInfoSchema with version 3.2."
);

// 5. Bootstrap runner instance
const runner = SourcePackage.bootstrap();
assert.ok(
  runner,
  "SourcePackage.bootstrap() returned a valid runner instance"
);
assert.equal(
  runner.info.version,
  3.2,
  "Runner instance info.version must be 3.2"
);
console.log("PASS: runner instantiated via SourcePackage.bootstrap().");

// 5b. Verify getItemEffectiveFormat is exported and mutually exclusive
const classifier =
  SourcePackage.getItemEffectiveFormat ??
  runner?.getItemEffectiveFormat ??
  runner?.api?.getItemEffectiveFormat;
assert.equal(
  typeof classifier,
  "function",
  "getItemEffectiveFormat must be exported on SourcePackage or runner"
);
assert.equal(
  classifier({ type: "Manhua", medium: "Novel" }),
  "Novel",
  "Chinese web novel format must be Novel"
);
assert.equal(
  classifier({ type: "Manga", medium: "Novel" }),
  "Novel",
  "Japanese light novel format must be Novel"
);
assert.equal(
  classifier({ type: "Manwha", medium: "Novel" }),
  "Novel",
  "Korean web novel format must be Novel"
);
assert.equal(
  classifier({ type: "Manhua", medium: "Comic" }),
  "Manhua",
  "Chinese comic format must be Manhua"
);
assert.equal(
  classifier({ type: "Manwha", medium: "Comic" }),
  "Manhwa",
  "Korean comic format must be Manhwa"
);
assert.equal(
  classifier({ type: "Manga", medium: "Comic" }),
  "Manga",
  "Japanese comic format must be Manga"
);
assert.equal(
  classifier({ type: "OEL", medium: "Comic" }),
  "OEL",
  "OEL format must be OEL"
);
assert.equal(
  classifier({ type: "OTHER", medium: "Comic" }),
  "OTHER",
  "OTHER format must be OTHER"
);
console.log(
  "PASS: getItemEffectiveFormat correctly classifies novel variants and comic mediums mutually exclusively."
);

// 6. Verify getConfiguration()
const config = runner.getConfiguration();
SourceConfigurationSchema.parse(config);
assert.equal(
  config.imageReferer,
  "https://atsu.moe/",
  "imageReferer must be strictly https://atsu.moe/"
);
assert.ok(
  !config.useClientForImageRequests,
  "useClientForImageRequests must be false or stripped"
);
assert.equal(config.cloudflareResolutionURL, "https://atsu.moe");
assert.equal(
  config.standardHeaders?.Referer,
  "https://atsu.moe/",
  "standardHeaders must initialize with mobile_safari Referer"
);
assert.equal(
  config.standardHeaders?.Origin,
  undefined,
  "standardHeaders must NOT include Origin on no-cors image requests"
);
assert.ok(
  config.standardHeaders?.["User-Agent"]?.includes("Version/18.3"),
  "standardHeaders must initialize with Mobile Safari 18.3 User-Agent"
);
console.log(
  "PASS: getConfiguration() adheres to SourceConfigurationSchema with standardHeaders and without useClientForImageRequests."
);

// 7. Verify Search Filters & Sort Options initialization and caching
const searchFilters = await runner.getSearchFilters();
assert.ok(
  Array.isArray(searchFilters) && searchFilters.length === 5,
  "Expected 5 search filters"
);
for (const filter of searchFilters) {
  SearchFilterSchema.parse(filter);
}
const searchFiltersCached = await runner.getSearchFilters();
assert.equal(
  searchFilters,
  searchFiltersCached,
  "Search filters must be cached in memory when preferences have not changed"
);

// Verify manual Format dropdown filter includes all 6 types: Manga, Manhwa, Manhua, Novel, OEL, OTHER
const formatFilter = searchFilters.find((f) => f.id === "format");
assert.ok(formatFilter, "Format search filter must exist");
const formatOptions = formatFilter.kind.picker.props;
assert.equal(
  JSON.stringify(formatOptions.map((o) => o.id)),
  JSON.stringify(["all", "Manga", "Manhwa", "Manhua", "Novel", "OEL", "OTHER"]),
  "Format filter must expose all 6 Atsumaru format types"
);

const sortOptions = await runner.getSortOptions();
SortOptionsSchema.parse(sortOptions);
const sortOptionsCached = await runner.getSortOptions();
assert.equal(
  sortOptions,
  sortOptionsCached,
  "Sort options must be cached in memory"
);
console.log(
  "PASS: Search filters and sort options initialize cleanly and use in-memory caching."
);

// 8. Verify PreferenceProvider (getSettingsPage & getPreferenceMenu alias)
assert.equal(
  typeof runner.getSettingsPage,
  "function",
  "runner must implement getSettingsPage()"
);
assert.equal(
  typeof runner.getPreferenceMenu,
  "function",
  "runner must implement getPreferenceMenu() as an alias"
);

const settingsForm = await runner.getSettingsPage();
UIFormSchema.parse(settingsForm);

const prefMenuForm = await runner.getPreferenceMenu();
UIFormSchema.parse(prefMenuForm);

assert.equal(
  settingsForm.sections.length,
  5,
  "Settings form must contain 5 sections"
);
assert.equal(
  settingsForm.sections[0].header,
  "Reader & Image Settings",
  "Section 1 header mismatch"
);
assert.equal(
  settingsForm.sections[1].header,
  "Chapter & Scanlator Management",
  "Section 2 header mismatch"
);
assert.equal(
  settingsForm.sections[2].header,
  "Content Maturity Ratings",
  "Section 3 header mismatch"
);
assert.equal(
  settingsForm.sections[3].header,
  "Content Exclusions / Filter Blacklist",
  "Section 4 header mismatch"
);
assert.equal(
  settingsForm.sections[4].header,
  "Format & Medium Preferences",
  "Section 5 header mismatch"
);

// Verify Section 1 (Reader & Image Settings) has Image Format, Connection / Browsing Mode, AND Sort by Numeric Filenames (and NO chapter_cache_buffer)
const readerSectionViews = settingsForm.sections[0].views;
assert.equal(
  readerSectionViews.length,
  3,
  "Reader & Image Settings must contain 3 controls (Image Quality / Format, Connection / Browsing Mode, and Sort by Numeric Filenames)"
);
const imageFormatView = readerSectionViews.find(
  (v) => (v.picker?.props?.id ?? v.id) === "atsu_pref_image_format"
);
assert.ok(
  imageFormatView,
  "getPreferenceMenu() must include atsu_pref_image_format in Reader & Image Settings"
);
const browsingModeView = readerSectionViews.find(
  (v) => (v.picker?.props?.id ?? v.id) === "connection_browsing_mode"
);
assert.ok(
  browsingModeView,
  "getPreferenceMenu() must include connection_browsing_mode in Reader & Image Settings"
);
const browsingModeProps = browsingModeView.picker?.props ?? browsingModeView;
assert.equal(
  browsingModeProps.title,
  "Connection / Browsing Mode",
  "connection_browsing_mode title mismatch"
);
assert.equal(
  browsingModeProps.defaultValue,
  "mobile_safari",
  "connection_browsing_mode default must be mobile_safari"
);
assert.equal(
  JSON.stringify(browsingModeProps.options),
  JSON.stringify([
    { id: "mobile_safari", title: "Mobile Safari Mimicry (Recommended)" },
    { id: "standard_native", title: "Standard / Native" },
    { id: "strict_browser", title: "Strict Browser" },
    { id: "official_app", title: "Mimic Official App" },
  ]),
  "connection_browsing_mode options must match the 4 required profiles"
);

const removedCacheBufferView = readerSectionViews.find(
  (v) =>
    (v.picker?.props?.id ?? v.toggle?.props?.id ?? v.id) ===
    "chapter_cache_buffer"
);
assert.equal(
  removedCacheBufferView,
  undefined,
  "chapter_cache_buffer must be removed from Reader & Image Settings"
);
assert.equal(
  runner.getChapterCacheBufferDurationMs,
  undefined,
  "runner.getChapterCacheBufferDurationMs must be removed"
);
assert.equal(
  SourcePackage.getChapterCacheBufferDurationMs,
  undefined,
  "SourcePackage.getChapterCacheBufferDurationMs must be removed"
);
assert.equal(
  runner.api.clearChapterPageCache,
  undefined,
  "runner.api.clearChapterPageCache must be removed"
);

const sortNumericView = readerSectionViews.find(
  (v) => (v.toggle?.props?.id ?? v.id) === "sort_by_numeric_filenames"
);
assert.ok(
  sortNumericView,
  "getPreferenceMenu() must include sort_by_numeric_filenames toggle in Reader & Image Settings"
);
const sortNumericProps = sortNumericView.toggle?.props ?? sortNumericView;
assert.equal(
  sortNumericProps.title,
  "Sort by Numeric Filenames",
  "sort_by_numeric_filenames title mismatch"
);
assert.equal(
  sortNumericProps.type,
  "toggle",
  "sort_by_numeric_filenames type must be toggle"
);
assert.equal(
  sortNumericProps.defaultValue,
  false,
  "sort_by_numeric_filenames defaultValue must be false"
);
assert.equal(
  sortNumericProps.currentValue,
  false,
  "sort_by_numeric_filenames currentValue must default to false"
);
assert.equal(
  runner.getCachedSortByNumericFilenames(),
  false,
  "getCachedSortByNumericFilenames() must default to false"
);
assert.equal(
  await runner.getSortByNumericFilenames(),
  false,
  "getSortByNumericFilenames() must default to false"
);

// Verify willRequestImage across all 4 Connection / Browsing Mode profiles, imageFormat Accept behavior, and header merging
const avifUrl = "https://cdn.atsu.moe/static/pages/solo/100/001.avif";
const defaultImgReq = await runner.willRequestImage(avifUrl);
assert.equal(
  defaultImgReq.url,
  avifUrl,
  "willRequestImage must preserve .avif URL without downgrading"
);
assert.equal(
  defaultImgReq.headers?.Referer,
  "https://atsu.moe/",
  "mobile_safari image headers must include Referer"
);
assert.equal(
  defaultImgReq.headers?.Origin,
  undefined,
  "mobile_safari image headers must NOT include Origin"
);
assert.equal(
  defaultImgReq.headers?.Accept,
  "image/webp,image/apng,image/*,*/*;q=0.8",
  "mobile_safari image headers under default imageFormat='webp' must use WEBP_ACCEPT_HEADER"
);
assert.equal(
  defaultImgReq.headers?.["Accept-Language"],
  "en-US,en;q=0.9",
  "mobile_safari image headers must include Accept-Language"
);
assert.ok(
  defaultImgReq.headers?.["User-Agent"]?.includes("iPhone OS 18_3"),
  "mobile_safari image headers must include iPhone OS 18_3 User-Agent"
);

// Verify non-destructive header merging in willRequestImage
const mergedImgReq = await runner.willRequestImage({
  url: avifUrl,
  headers: { "X-Custom": "keep", Referer: "https://old.example/" },
});
assert.equal(
  mergedImgReq.headers?.["X-Custom"],
  "keep",
  "willRequestImage must preserve existing request headers"
);
assert.equal(
  mergedImgReq.headers?.Referer,
  "https://atsu.moe/",
  "willRequestImage must enforce mode Referer over stale Referer"
);

// Switch to standard_native mode and verify immediate effect via willRequestImage and getConfiguration
await runner.onFormSubmitted("atsu_settings", {
  connection_browsing_mode: "standard_native",
});
const standardConfig = runner.getConfiguration();
SourceConfigurationSchema.parse(standardConfig);
assert.equal(standardConfig.imageReferer, "https://atsu.moe/");
assert.equal(standardConfig.cloudflareResolutionURL, "https://atsu.moe");
assert.ok(
  !standardConfig.useClientForImageRequests,
  "standard_native getConfiguration().useClientForImageRequests must be omitted or false"
);
const standardImgReq = await runner.willRequestImage({ url: avifUrl });
assert.equal(standardImgReq.url, avifUrl);
assert.equal(
  JSON.stringify(standardImgReq.headers),
  JSON.stringify({ Referer: "https://atsu.moe/" }),
  "standard_native image headers must strictly be { Referer: 'https://atsu.moe/' }"
);

// Switch to strict_browser mode and verify Sec-Fetch-* without Origin or Cache-Control: no-cache
await runner.onFormSubmitted("atsu_settings", {
  connection_browsing_mode: "strict_browser",
});
const strictConfig = runner.getConfiguration();
SourceConfigurationSchema.parse(strictConfig);
assert.equal(strictConfig.imageReferer, "https://atsu.moe/");
assert.equal(strictConfig.cloudflareResolutionURL, "https://atsu.moe");
assert.ok(
  !strictConfig.useClientForImageRequests,
  "strict_browser getConfiguration().useClientForImageRequests must be omitted or false"
);
const strictImgReq = await runner.willRequestImage(avifUrl);
assert.equal(strictImgReq.url, avifUrl);
assert.equal(strictImgReq.headers?.["Sec-Fetch-Dest"], "image");
assert.equal(strictImgReq.headers?.["Sec-Fetch-Mode"], "no-cors");
assert.equal(strictImgReq.headers?.["Sec-Fetch-Site"], "same-site");
assert.equal(strictImgReq.headers?.Origin, undefined);
assert.equal(strictImgReq.headers?.["Cache-Control"], undefined);
assert.equal(strictImgReq.headers?.Pragma, undefined);

// Switch to official_app mode + original imageFormat and verify AVIF Accept + split identity + useClientForImageRequests
await runner.onFormSubmitted("atsu_settings", {
  connection_browsing_mode: "official_app",
  atsu_pref_image_format: "original",
});
assert.equal(
  await runner.getConnectionBrowsingMode(),
  "official_app",
  "getConnectionBrowsingMode must return official_app"
);
const officialConfig = runner.getConfiguration();
SourceConfigurationSchema.parse(officialConfig);
assert.equal(officialConfig.imageReferer, "https://atsu.moe/");
assert.equal(officialConfig.cloudflareResolutionURL, "https://atsu.moe");
assert.equal(
  officialConfig.useClientForImageRequests,
  true,
  "official_app getConfiguration().useClientForImageRequests must be true"
);
assert.equal(
  officialConfig.standardHeaders?.Referer,
  "https://atsu.moe/",
  "official_app standardHeaders must preserve Referer"
);
assert.equal(
  officialConfig.standardHeaders?.Origin,
  undefined,
  "official_app standardHeaders must NOT include Origin"
);
assert.ok(
  officialConfig.standardHeaders?.["User-Agent"]?.includes("Linux; Android") &&
    officialConfig.standardHeaders?.["User-Agent"]?.includes("Chrome/"),
  "official_app standardHeaders must use Chrome-for-Android User-Agent"
);
const officialImgReq = await runner.willRequestImage(avifUrl);
assert.equal(
  officialImgReq.url,
  avifUrl,
  "official_app must preserve .avif URL without downgrading"
);
assert.equal(
  officialImgReq.headers?.Referer,
  "https://atsu.moe/",
  "official_app image headers must preserve Referer"
);
assert.ok(
  officialImgReq.headers?.["User-Agent"]?.includes("Linux; Android") &&
    officialImgReq.headers?.["User-Agent"]?.includes("Chrome/") &&
    officialImgReq.headers?.["User-Agent"]?.includes("Mobile Safari/537.36"),
  `official_app image headers must use Chrome-for-Android User-Agent, got ${officialImgReq.headers?.["User-Agent"]}`
);
assert.ok(
  officialImgReq.headers?.Accept?.includes("image/avif") &&
    officialImgReq.headers?.Accept?.includes("image/webp"),
  "official_app image headers under imageFormat='original' must include AVIF/WebP Accept support"
);

const officialApiHeaders1 = runner.getApiHeadersForMode("official_app");
const officialApiHeaders2 = runner.getApiHeadersForMode("official_app");
assert.equal(
  JSON.stringify(Object.keys(officialApiHeaders1)),
  JSON.stringify(["User-Agent"]),
  "official_app API headers must send ONLY User-Agent without browser client hints"
);
assert.match(
  officialApiHeaders1["User-Agent"],
  /^AtsuAndroid\/1\.0\.61 \((Google Pixel 9|Samsung SM-S931B|OnePlus CPH2653|Motorola moto g84 5G); Android \d+\)$/,
  `official_app API User-Agent format mismatch: ${officialApiHeaders1["User-Agent"]}`
);
assert.equal(
  officialApiHeaders1["User-Agent"],
  officialApiHeaders2["User-Agent"],
  "official_app must pick one Android device profile consistently per runner instance"
);

// Verify live API call in official_app mode sends ONLY AtsuAndroid User-Agent
lastApiRequestHeaders = null;
await runner.getItemList({ key: "popular" }, 1);
assert.equal(
  JSON.stringify(Object.keys(lastApiRequestHeaders ?? {})),
  JSON.stringify(["User-Agent"]),
  "Live API request in official_app mode must send ONLY User-Agent header"
);
assert.equal(
  lastApiRequestHeaders?.["User-Agent"],
  officialApiHeaders1["User-Agent"],
  "Live API request in official_app mode must use the consistent AtsuAndroid User-Agent"
);
assert.equal(lastApiRequestHeaders?.["Sec-CH-UA"], undefined);
assert.equal(lastApiRequestHeaders?.["Sec-Fetch-Mode"], undefined);
assert.equal(lastApiRequestHeaders?.["Content-Type"], undefined);

// Verify request interceptor replaces any stale browser headers with official_app headers
const requestInterceptor = runner.api.client.builder?.requestTransformers?.[0];
assert.equal(
  typeof requestInterceptor,
  "function",
  "AtsuApiClient must register a request interceptor"
);
const interceptedOfficialReq = await requestInterceptor({
  url: "https://atsu.moe/api/read/chapter",
  headers: {
    "Sec-CH-UA": '"Chromium";v="130"',
    "Sec-Fetch-Site": "same-origin",
    "Content-Type": "application/json",
    Referer: "https://atsu.moe/",
  },
});
assert.equal(
  JSON.stringify(Object.keys(interceptedOfficialReq.headers ?? {})),
  JSON.stringify(["User-Agent"]),
  "Request interceptor in official_app mode must strip browser hints and send ONLY User-Agent"
);
assert.equal(
  interceptedOfficialReq.headers?.["User-Agent"],
  officialApiHeaders1["User-Agent"]
);
console.log(
  `PASS: official_app mode verified (${officialApiHeaders1["User-Agent"]} for API, Chrome-for-Android + Referer + AVIF for images).`
);

// Restore default mobile_safari + webp mode
await runner.onFormSubmitted("atsu_settings", {
  connection_browsing_mode: "mobile_safari",
  atsu_pref_image_format: "webp",
});
const restoredMobileSafariConfig = runner.getConfiguration();
SourceConfigurationSchema.parse(restoredMobileSafariConfig);
assert.ok(
  !restoredMobileSafariConfig.useClientForImageRequests,
  "Restoring mobile_safari must omit or disable getConfiguration().useClientForImageRequests"
);

// Verify Section 5 (Format & Medium Preferences) has all 6 formats with default Manga, Manhwa, Manhua
const formatPrefSelect = settingsForm.sections[4].views[0];
const formatPrefProps = formatPrefSelect.select?.props ?? formatPrefSelect;
assert.equal(
  formatPrefProps.options.length,
  6,
  "Format & Medium Preferences must list all 6 Atsumaru formats"
);
assert.equal(
  JSON.stringify(formatPrefProps.options.map((o) => o.id)),
  JSON.stringify(["Manga", "Manhwa", "Manhua", "Novel", "OEL", "OTHER"]),
  "Format preference option IDs must strictly be Manga, Manhwa, Manhua, Novel, OEL, OTHER"
);
assert.equal(
  JSON.stringify(formatPrefProps.defaultValue.include),
  JSON.stringify(["Manga", "Manhwa", "Manhua"]),
  "Default enabled formats must be Manga, Manhwa, Manhua"
);

// Verify Section 3 has 4 consolidated maturity ratings (Safe, Suggestive, Erotica, Adult)
const ratingSelect = settingsForm.sections[2].views[0];
const ratingProps = ratingSelect.select?.props ?? ratingSelect;
assert.equal(
  ratingProps.options.length,
  4,
  "Content Maturity Ratings must have exactly 4 consolidated options"
);
assert.equal(
  JSON.stringify(ratingProps.options.map((o) => o.id)),
  JSON.stringify(["Safe", "Suggestive", "Erotica", "Adult"]),
  "Rating option IDs must strictly be Safe, Suggestive, Erotica, Adult"
);

// Verify Section 4 has 21 genres and 76 themes
const genreSelect = settingsForm.sections[3].views[0];
const genreProps = genreSelect.select?.props ?? genreSelect;
assert.equal(
  genreProps.options.length,
  21,
  "Excluded Genres must list all 21 official Atsu genres"
);
const tagSelect = settingsForm.sections[3].views[1];
const tagProps = tagSelect.select?.props ?? tagSelect;
assert.equal(
  tagProps.options.length,
  76,
  "Excluded Tags & Themes must list all 76 curated high-frequency themes"
);

console.log(
  "PASS: getSettingsPage() and getPreferenceMenu() return valid UIForm with 4 ratings and 21 genres / 76 tags."
);

// 9. Verify updating preferences via onFormSubmitted & memoization
await runner.onFormSubmitted("atsu_settings", {
  atsu_pref_content_ratings: {
    include: ["Safe", "Suggestive", "Erotica"],
    exclude: [],
  },
  atsu_pref_excluded_genres: {
    include: ["44"], // Horror
    exclude: [],
  },
  atsu_pref_excluded_tags: {
    include: ["20"], // Harem
    exclude: [],
  },
});

assert.equal(
  JSON.stringify(memoryStore.get("atsu_pref_content_ratings")),
  JSON.stringify(["Safe", "Suggestive", "Erotica"]),
  "Content ratings preference must be saved to ObjectStore"
);
assert.equal(
  JSON.stringify(memoryStore.get("atsu_pref_excluded_genres")),
  JSON.stringify(["44"]),
  "Excluded genres must be saved to ObjectStore"
);
assert.equal(
  JSON.stringify(memoryStore.get("atsu_pref_excluded_tags")),
  JSON.stringify(["20"]),
  "Excluded tags must be saved to ObjectStore"
);
console.log(
  "PASS: onFormSubmitted successfully parses and persists granular ratings and exclusions concurrently."
);

// 10. Verify defensive filtering, Erotica support, genre/tag exclusions, and zero redundant ObjectStore queries
objectStoreQueryCount = 0;
const popularFeed = await runner.getItemList({ key: "popular" }, 1);
PagedItemListSchema.parse(popularFeed);
assert.equal(
  objectStoreQueryCount,
  0,
  "Preferences must be memoized in memory without querying ObjectStore repeatedly on browse calls"
);

assert.equal(
  popularFeed.items.length,
  3,
  "Expected exactly 3 items to pass: solo-leveling, berserk-erotica, and chinese-comic"
);
assert.equal(
  popularFeed.items[0].id,
  "solo-leveling",
  "First item must be solo-leveling"
);
assert.equal(
  popularFeed.items[1].id,
  "berserk-erotica",
  "Second item must be berserk-erotica (Erotica title passes)"
);
assert.equal(
  popularFeed.items[2].id,
  "chinese-comic",
  "Third item must be chinese-comic"
);
console.log(
  "PASS: Erotica titles pass, genre/tag blacklists exclude items, and preferences are memoized (0 redundant store reads)."
);

// Test disabling Erotica
await runner.onFormSubmitted("atsu_settings", {
  atsu_pref_content_ratings: {
    include: ["Safe", "Suggestive"],
    exclude: [],
  },
  atsu_pref_excluded_genres: { include: ["44"], exclude: [] },
  atsu_pref_excluded_tags: { include: ["20"], exclude: [] },
});
const safeOnlyFeed = await runner.getItemList({ key: "popular" }, 1);
assert.equal(
  safeOnlyFeed.items.length,
  2,
  "solo-leveling and chinese-comic should pass when Erotica is disabled"
);
assert.equal(safeOnlyFeed.items[0].id, "solo-leveling");
assert.equal(safeOnlyFeed.items[1].id, "chinese-comic");
console.log("PASS: Disabling Erotica properly excludes Erotica titles.");

// Test enabling Adult (18+)
await runner.onFormSubmitted("atsu_settings", {
  atsu_pref_content_ratings: {
    include: ["Safe", "Suggestive", "Erotica", "Adult"],
    exclude: [],
  },
  atsu_pref_excluded_genres: { include: ["44"], exclude: [] },
  atsu_pref_excluded_tags: { include: ["20"], exclude: [] },
});
const adultFeed = await runner.getItemList({ key: "popular" }, 1);
assert.equal(
  adultFeed.items.length,
  4,
  "solo-leveling, berserk-erotica, adult-only-manga, and chinese-comic should pass when Adult is enabled"
);
assert.ok(adultFeed.items.some((i) => i.id === "adult-only-manga"));
console.log(
  "PASS: Enabling Adult allows adult/pornographic titles while maintaining genre/tag exclusions."
);

// Test Format Multi-Selector filtering: Novel-only selection
await runner.onFormSubmitted("atsu_settings", {
  atsu_pref_enabled_formats: {
    include: ["Novel"],
    exclude: [],
  },
});
assert.equal(
  JSON.stringify(memoryStore.get("atsu_pref_enabled_formats")),
  JSON.stringify(["Novel"]),
  "Enabled formats preference must be persisted to ObjectStore"
);
const novelOnlyFeed = await runner.getItemList({ key: "popular" }, 1);
PagedItemListSchema.parse(novelOnlyFeed);
assert.equal(
  novelOnlyFeed.items.length,
  4,
  "All 4 novels (omniscient-readers-viewpoint-novel, chinese-web-novel, japanese-light-novel, korean-web-novel) should pass when only Novel format is enabled"
);
const novelIds = novelOnlyFeed.items.map((i) => i.id);
assert.ok(novelIds.includes("omniscient-readers-viewpoint-novel"));
assert.ok(novelIds.includes("chinese-web-novel"));
assert.ok(novelIds.includes("japanese-light-novel"));
assert.ok(novelIds.includes("korean-web-novel"));
for (const item of novelOnlyFeed.items) {
  assert.ok(
    item.webUrl.includes("/novel/"),
    `Novel item ${item.id} webUrl must route to /novel/`
  );
}
console.log(
  "PASS: Novel-only selection successfully resolves Chinese web novels, Japanese light novels, Korean web novels, and generic novels, while discarding graphic comics."
);

// Test Manhua-only selection: only chinese-comic passes, chinese-web-novel is discarded
await runner.onFormSubmitted("atsu_settings", {
  atsu_pref_enabled_formats: {
    include: ["Manhua"],
    exclude: [],
  },
});
const manhuaOnlyFeed = await runner.getItemList({ key: "popular" }, 1);
PagedItemListSchema.parse(manhuaOnlyFeed);
assert.equal(
  manhuaOnlyFeed.items.length,
  1,
  "Only chinese-comic should pass when only Manhua format is enabled; chinese-web-novel must be excluded"
);
assert.equal(manhuaOnlyFeed.items[0].id, "chinese-comic");
assert.equal(
  manhuaOnlyFeed.items[0].webUrl,
  "https://atsu.moe/manga/chinese-comic"
);
console.log(
  "PASS: Manhua-only selection passes only comic manhua and discards Chinese web novels."
);

// Test Manga-only selection: berserk-erotica and adult-only-manga pass, japanese-light-novel is discarded
await runner.onFormSubmitted("atsu_settings", {
  atsu_pref_enabled_formats: {
    include: ["Manga"],
    exclude: [],
  },
});
const mangaOnlyFeed = await runner.getItemList({ key: "popular" }, 1);
PagedItemListSchema.parse(mangaOnlyFeed);
assert.equal(
  mangaOnlyFeed.items.length,
  2,
  "berserk-erotica and adult-only-manga should pass when only Manga format is enabled; japanese-light-novel must be excluded"
);
assert.ok(!mangaOnlyFeed.items.some((i) => i.id === "japanese-light-novel"));
console.log(
  "PASS: Manga-only selection passes only comic manga and discards Japanese light novels."
);

// Test Manhwa-only selection: solo-leveling passes, korean-web-novel is discarded
await runner.onFormSubmitted("atsu_settings", {
  atsu_pref_enabled_formats: {
    include: ["Manhwa"],
    exclude: [],
  },
});
const manhwaOnlyFeed = await runner.getItemList({ key: "popular" }, 1);
PagedItemListSchema.parse(manhwaOnlyFeed);
assert.equal(
  manhwaOnlyFeed.items.length,
  1,
  "Only solo-leveling should pass when only Manhwa format is enabled; korean-web-novel must be excluded"
);
assert.equal(manhwaOnlyFeed.items[0].id, "solo-leveling");
assert.ok(!manhwaOnlyFeed.items.some((i) => i.id === "korean-web-novel"));
console.log(
  "PASS: Manhwa-only selection passes only comic manhwa and discards Korean web novels."
);

// Test enabling all 6 formats (Manga, Manhwa, Manhua, Novel, OEL, OTHER)
await runner.onFormSubmitted("atsu_settings", {
  atsu_pref_enabled_formats: {
    include: ["Manga", "Manhwa", "Manhua", "Novel", "OEL", "OTHER"],
    exclude: [],
  },
});
const allFormatsFeed = await runner.getItemList({ key: "popular" }, 1);
assert.equal(
  allFormatsFeed.items.length,
  10,
  "All 10 non-blacklisted items across Manga, Manhwa, Novel, OEL, and OTHER should pass"
);

// Restore default formats (Manga, Manhwa, Manhua)
await runner.onFormSubmitted("atsu_settings", {
  atsu_pref_enabled_formats: {
    include: ["Manga", "Manhwa", "Manhua"],
    exclude: [],
  },
});
console.log(
  "PASS: Format & Medium multi-selector accurately filters catalog queries and post-filters mixed results in O(1)."
);

// 11. Verify getCustomFeeds() for all 14 requested categories in exact order
const customFeeds = await runner.getCustomFeeds();
assert.equal(customFeeds.length, 14, "Expected 14 category feeds");

const expectedCategories = [
  { id: "discover", title: "Discover" },
  { id: "popular_daily", title: "Popular (Today)" },
  { id: "popular_weekly", title: "Popular (This Week)" },
  { id: "popular_monthly", title: "Popular (This Month)" },
  { id: "popular_all", title: "Popular (All Time)" },
  { id: "bookmarked_daily", title: "Most Bookmarked (Today)" },
  { id: "bookmarked_weekly", title: "Most Bookmarked (This Week)" },
  { id: "bookmarked_monthly", title: "Most Bookmarked (This Month)" },
  { id: "bookmarked_all", title: "Most Bookmarked (All Time)" },
  { id: "trending", title: "Trending" },
  { id: "top_rated", title: "Top Rated" },
  { id: "latest", title: "Latest Updates" },
  { id: "hot_updates", title: "Hot Updates" },
  { id: "recently_added", title: "Recently Added" },
];

for (let i = 0; i < expectedCategories.length; i++) {
  const expected = expectedCategories[i];
  const actual = customFeeds[i];
  assert.equal(actual.id, expected.id, `Feed #${i + 1} id mismatch`);
  assert.equal(actual.title, expected.title, `Feed #${i + 1} title mismatch`);
  SourceFeedSchema.parse(actual);
}
console.log(
  "PASS: getCustomFeeds() returns all 14 categories with valid schemas in exact order."
);

// 12. Verify getHomePage() and Discover getItemPage("home", 1) Weekly Most Bookmarked carousel
const homePage = await runner.getHomePage();
HomePageSchema.parse(homePage);
assert.equal(
  homePage.feeds.length,
  14,
  "getHomePage() must also include all 14 feeds"
);
const discoverPage = await runner.getItemPage("home", 1);
ItemPageResponseSchema.parse(discoverPage);
assert.equal(
  discoverPage.sections.length,
  4,
  "Discover page must return 4 carousels"
);
const weeklyBookmarkedShelf = discoverPage.sections[3];
assert.equal(
  weeklyBookmarkedShelf.id,
  "weekly_most_bookmarked",
  "4th Discover carousel id must be weekly_most_bookmarked"
);
assert.equal(
  weeklyBookmarkedShelf.title,
  "Weekly Most Bookmarked",
  "4th Discover carousel title must be Weekly Most Bookmarked"
);
assert.equal(
  weeklyBookmarkedShelf.destination?.list?.props?.key,
  "bookmarked_weekly",
  "Weekly Most Bookmarked destination must link to bookmarked_weekly"
);
console.log(
  "PASS: getHomePage() & getItemPage('home', 1) adhere to schemas and render Weekly Most Bookmarked carousel."
);

// 13. Verify getItemList for each category
for (const cat of expectedCategories) {
  const pagedList = await runner.getItemList({ key: cat.id }, 1);
  PagedItemListSchema.parse(pagedList);
  assert.ok(
    Array.isArray(pagedList.items),
    `ItemList for ${cat.id} must return items array`
  );
}
console.log(
  "PASS: getItemList() successfully resolves all category keys with valid PagedItemListSchema."
);

// 14. Verify getChapterPages() always fetches fresh (no pageCache) & Toggleable Numeric Filename Sorting
readChapterFetchCount = 0;

const pages = await runner.getChapterPages("solo-leveling", "ch-100");
assert.equal(
  readChapterFetchCount,
  1,
  "First getChapterPages call must fetch /api/read/chapter once"
);
assert.ok(Array.isArray(pages) && pages.length === 4, "Expected 4 pages");

for (const page of pages) {
  ChapterPageSchema.parse(page);
  assert.ok(
    page.url.startsWith("https://cdn.atsu.moe/static/pages/"),
    `Page URL must be on CDN: ${page.url}`
  );
  assert.equal(
    page.headers,
    undefined,
    "ChapterPage must omit non-standard headers property"
  );
  assert.equal(
    page.context?.referer,
    "https://atsu.moe/",
    "Page context referer must match"
  );
}
assert.equal(
  pages[0].url,
  "https://cdn.atsu.moe/static/pages/solo/100/001.webp"
);
assert.equal(
  pages[1].url,
  "https://cdn.atsu.moe/static/pages/solo/100/002.webp"
);
assert.equal(
  pages[2].url,
  "https://cdn.atsu.moe/static/pages/solo/100/003.webp"
);
assert.equal(
  pages[3].url,
  "https://cdn.atsu.moe/static/pages/solo/100/004.webp"
);

// Consecutive calls must always hit /api/read/chapter fresh (even if stale chapter_cache_buffer exists in ObjectStore)
memoryStore.set("chapter_cache_buffer", "5m");
runner.invalidatePreferencesCache();
const pagesSecondCall = await runner.getChapterPages("solo-leveling", "ch-100");
const pagesThirdCall = await runner.getChapterPages("solo-leveling", "ch-100");
assert.equal(
  readChapterFetchCount,
  3,
  "Repeated getChapterPages calls must never replay a cached page buffer"
);
assert.deepEqual(pagesSecondCall, pages);
assert.deepEqual(pagesThirdCall, pages);
memoryStore.delete("chapter_cache_buffer");

// Numeric filename sorting is OFF by default: lexicographical order is preserved
assert.equal(runner.getCachedSortByNumericFilenames(), false);
const lexDefaultPages = await runner.getChapterPages(
  "solo-leveling",
  "ch-numeric-lex"
);
assert.deepEqual(
  lexDefaultPages.map((p) => p.url),
  [
    "https://cdn.atsu.moe/static/pages/lex/0.webp",
    "https://cdn.atsu.moe/static/pages/lex/1.webp",
    "https://cdn.atsu.moe/static/pages/lex/10.webp",
    "https://cdn.atsu.moe/static/pages/lex/2.webp",
  ],
  "With sort_by_numeric_filenames off by default, page order must remain unchanged"
);

// Toggle sort_by_numeric_filenames ON
await runner.onFormSubmitted("atsu_settings", {
  sort_by_numeric_filenames: true,
});
assert.equal(
  memoryStore.get("sort_by_numeric_filenames"),
  true,
  "sort_by_numeric_filenames must be persisted to ObjectStore"
);
assert.equal(runner.getCachedSortByNumericFilenames(), true);
assert.equal(await runner.getSortByNumericFilenames(), true);

const lexSortedPages = await runner.getChapterPages(
  "solo-leveling",
  "ch-numeric-lex"
);
assert.deepEqual(
  lexSortedPages.map((p) => p.url),
  [
    "https://cdn.atsu.moe/static/pages/lex/0.webp",
    "https://cdn.atsu.moe/static/pages/lex/1.webp",
    "https://cdn.atsu.moe/static/pages/lex/2.webp",
    "https://cdn.atsu.moe/static/pages/lex/10.webp",
  ],
  "With sort_by_numeric_filenames enabled, 0/1/10/2 must sort numerically as 0, 1, 2, 10"
);

// Padded zeros, query strings, and hash fragments
const paddedSortedPages = await runner.getChapterPages(
  "solo-leveling",
  "ch-numeric-padded"
);
assert.deepEqual(
  paddedSortedPages.map((p) => p.url),
  [
    "https://cdn.atsu.moe/static/pages/pad/0.webp",
    "https://cdn.atsu.moe/static/pages/pad/001.webp",
    "https://cdn.atsu.moe/static/pages/pad/02.webp#top",
    "https://cdn.atsu.moe/static/pages/pad/010.webp?v=2",
  ],
  "Numeric sorting must strip query/hash and normalize leading zeros"
);

// Duplicate numeric values (01 vs 1) must preserve existing order
const dupUnchangedPages = await runner.getChapterPages(
  "solo-leveling",
  "ch-numeric-dup"
);
assert.deepEqual(
  dupUnchangedPages.map((p) => p.url),
  [
    "https://cdn.atsu.moe/static/pages/dup/2.webp",
    "https://cdn.atsu.moe/static/pages/dup/01.webp",
    "https://cdn.atsu.moe/static/pages/dup/1.webp",
  ],
  "Duplicate normalized numeric filenames (01 and 1) must keep existing order"
);

// Any non-numeric filename stem must preserve existing order
const nonNumericUnchangedPages = await runner.getChapterPages(
  "solo-leveling",
  "ch-numeric-nonnumeric"
);
assert.deepEqual(
  nonNumericUnchangedPages.map((p) => p.url),
  [
    "https://cdn.atsu.moe/static/pages/non/10.webp",
    "https://cdn.atsu.moe/static/pages/non/2.webp",
    "https://cdn.atsu.moe/static/pages/non/credits.webp",
    "https://cdn.atsu.moe/static/pages/non/1.webp",
  ],
  "Chapters containing non-numeric filenames must keep existing order"
);

// Invalid entries skipped (no favicon.ico), remaining valid numeric pages sorted
const mixedNumericPages = await runner.getChapterPages(
  "solo-leveling",
  "ch-numeric-mixed-invalid"
);
assert.deepEqual(
  mixedNumericPages.map((p) => p.url),
  [
    "https://cdn.atsu.moe/static/pages/mix/0.webp",
    "https://cdn.atsu.moe/static/pages/mix/1.webp",
    "https://cdn.atsu.moe/static/pages/mix/2.webp",
    "https://cdn.atsu.moe/static/pages/mix/10.webp",
  ],
  "Invalid page entries must be excluded before numeric filename sorting"
);
assert.ok(
  mixedNumericPages.every((p) => !p.url.includes("favicon.ico")),
  "Numeric-sorted pages must never contain favicon.ico"
);

// ch-unordered contains nan.webp and undef.webp -> non-numeric, keeps finite-number-first order
const unorderedWithSortOn = await runner.getChapterPages(
  "solo-leveling",
  "ch-unordered"
);
assert.deepEqual(
  unorderedWithSortOn.map((p) => p.url),
  [
    "https://cdn.atsu.moe/static/pages/o/1.webp",
    "https://cdn.atsu.moe/static/pages/o/2.webp",
    "https://cdn.atsu.moe/static/pages/o/3.webp",
    "https://cdn.atsu.moe/static/pages/o/nan.webp",
    "https://cdn.atsu.moe/static/pages/o/undef.webp",
  ],
  "ch-unordered with non-numeric stems must keep existing finite-number-first order even when toggle is enabled"
);

// Verify invalidatePreferencesCache() clears and re-hydrates connection_browsing_mode & sort_by_numeric_filenames
memoryStore.set("connection_browsing_mode", "official_app");
memoryStore.set("sort_by_numeric_filenames", true);
runner.invalidatePreferencesCache();
assert.equal(
  await runner.getConnectionBrowsingMode(),
  "official_app",
  "invalidatePreferencesCache() must clear cached browsing mode so ObjectStore update takes effect immediately"
);
assert.equal(
  runner.getConfiguration().useClientForImageRequests,
  true,
  "getConfiguration().useClientForImageRequests must be true after hydrating official_app mode"
);
assert.equal(
  await runner.getSortByNumericFilenames(),
  true,
  "invalidatePreferencesCache() must re-hydrate sort_by_numeric_filenames from ObjectStore"
);

memoryStore.clear();
runner.invalidatePreferencesCache();
assert.equal(
  runner.getCachedSortByNumericFilenames(),
  false,
  "invalidatePreferencesCache() must reset cached sort_by_numeric_filenames to false when store is empty"
);
assert.equal(
  await runner.getSortByNumericFilenames(),
  false,
  "getSortByNumericFilenames() must reset to false when store is empty"
);

// Toggle back OFF explicitly and verify ch-numeric-lex returns original order
await runner.onFormSubmitted("atsu_settings", {
  connection_browsing_mode: "mobile_safari",
  atsu_pref_image_format: "webp",
  sort_by_numeric_filenames: false,
});
const lexRestoredPages = await runner.getChapterPages(
  "solo-leveling",
  "ch-numeric-lex"
);
assert.deepEqual(
  lexRestoredPages.map((p) => p.url),
  [
    "https://cdn.atsu.moe/static/pages/lex/0.webp",
    "https://cdn.atsu.moe/static/pages/lex/1.webp",
    "https://cdn.atsu.moe/static/pages/lex/10.webp",
    "https://cdn.atsu.moe/static/pages/lex/2.webp",
  ],
  "Toggling sort_by_numeric_filenames back off must restore original order"
);
assert.ok(
  !runner.getConfiguration().useClientForImageRequests,
  "Restoring mobile_safari must keep getConfiguration().useClientForImageRequests omitted or false"
);
console.log(
  "PASS: getChapterPages() fetches fresh without pageCache and honors sort_by_numeric_filenames toggle."
);

// 14a. Verify v2.9+ Audit Fixes: no favicon fallback, safe ordering, safeEncodeUrl/resolveImageUrl, CF detection
const mixedPages = await runner.getChapterPages("solo-leveling", "ch-mixed-invalid");
assert.equal(
  mixedPages.length,
  2,
  "Invalid/empty/dangerous page.image entries must be skipped rather than falling back to favicon.ico"
);
assert.ok(
  mixedPages.every((p) => !p.url.includes("favicon.ico")),
  "Chapter pages must never fall back to favicon.ico"
);
assert.equal(
  mixedPages[0].url,
  "https://cdn.atsu.moe/static/pages/mixed/001.webp"
);
assert.equal(
  mixedPages[1].url,
  "https://cdn.atsu.moe/static/pages/mixed/002.webp"
);

await assert.rejects(
  () => runner.getChapterPages("solo-leveling", "ch-all-invalid"),
  /No valid page images returned/,
  "Chapter with only invalid/empty page.image entries must throw"
);
await assert.rejects(
  () => runner.getChapterPages("solo-leveling", "ch-all-invalid"),
  /No valid page images returned/,
  "Repeated invalid-pages chapter must continue to throw"
);

const orderedPages = await runner.getChapterPages("solo-leveling", "ch-unordered");
assert.deepEqual(
  orderedPages.map((p) => p.url),
  [
    "https://cdn.atsu.moe/static/pages/o/1.webp",
    "https://cdn.atsu.moe/static/pages/o/2.webp",
    "https://cdn.atsu.moe/static/pages/o/3.webp",
    "https://cdn.atsu.moe/static/pages/o/nan.webp",
    "https://cdn.atsu.moe/static/pages/o/undef.webp",
  ],
  "Safe ordering must handle null/sparse items and place NaN/missing numbers after finite numbers in original order"
);

// Verify safeEncodeUrl & resolveImageUrl hardening
const encodeUrlFn =
  SourcePackage.safeEncodeUrl ?? runner.safeEncodeUrl;
const resolveImgFn =
  SourcePackage.resolveImageUrl ?? runner.resolveImageUrl;
assert.equal(typeof encodeUrlFn, "function", "safeEncodeUrl must be exported");
assert.equal(typeof resolveImgFn, "function", "resolveImageUrl must be exported");

const alreadyEncodedUrl =
  "https://cdn.atsu.moe/static/pages/a%2Fb%20c.webp?sig=x%2By%3D1";
assert.equal(
  encodeUrlFn(alreadyEncodedUrl),
  alreadyEncodedUrl,
  "safeEncodeUrl must not double-encode existing %XX escape sequences"
);
assert.equal(
  resolveImgFn("pages/my folder/100% [1].webp", "webp", ""),
  "https://cdn.atsu.moe/static/pages/my%20folder/100%25%20%5B1%5D.webp",
  "resolveImageUrl must encode spaces, brackets, and bare '%' without double-encoding"
);
assert.equal(resolveImgFn("javascript:alert(1)", "webp", ""), "");
assert.equal(resolveImgFn("data:image/png;base64,AAA", "webp", ""), "");
assert.equal(resolveImgFn("blob:https://atsu.moe/x", "webp", ""), "");
assert.equal(resolveImgFn("https://ab", "webp", ""), "");
assert.equal(
  resolveImgFn("HTTPS://atsu.moe/static/p.webp", "webp", ""),
  "https://cdn.atsu.moe/static/p.webp"
);

// Verify invalidatePreferencesCache() resets non-default in-memory prefs (imageFormat) back to defaults when store is empty
memoryStore.clear();
runner.invalidatePreferencesCache();
assert.ok(
  !runner.getConfiguration().useClientForImageRequests,
  "invalidatePreferencesCache() must reset getConfiguration().useClientForImageRequests back to default false/omitted"
);
assert.equal(
  await runner.api.configureImageRequest(avifUrl).then((r) => r.headers?.Accept),
  "image/webp,image/apng,image/*,*/*;q=0.8",
  "invalidatePreferencesCache() must reset imageFormat back to default 'webp'"
);

// Verify tightened Cloudflare detection: unrelated 14032/50399 IDs throw regular Error; 429 + cf-mitigated throws CloudflareError
await assert.rejects(
  () => runner.getChapterPages("solo-leveling", "ch-err-14032"),
  (err) =>
    err instanceof Error &&
    !(err instanceof jscContext.CloudflareError) &&
    err.message.includes("14032"),
  "Substrings like 14032/50399 in error messages must NOT trigger false CloudflareError"
);
await assert.rejects(
  () => runner.getChapterPages("solo-leveling", "ch-err-429-cf"),
  (err) => err instanceof jscContext.CloudflareError,
  "HTTP 429 with cf-mitigated: challenge must throw CloudflareError"
);

// Restore clean default state after audit tests
memoryStore.clear();
await runner.onFormSubmitted("atsu_settings", {
  connection_browsing_mode: "mobile_safari",
  atsu_pref_image_format: "webp",
  sort_by_numeric_filenames: false,
});
console.log(
  "PASS: Audit fixes verified (no favicon fallback, safe ordering, safeEncodeUrl, preference reset, tightened Cloudflare detection)."
);

// 14b. Verify Deep Linking (ContentResolver) for both /manga/ and /novel/ URLs, Dual-Route getContent/getChapters, and getChapterText()
assert.equal(
  runner.canResolveUrl("https://atsu.moe/manga/solo-leveling"),
  true,
  "canResolveUrl must match https://atsu.moe/manga/..."
);
assert.equal(
  runner.canResolveUrl("https://atsu.moe/novel/omniscient-readers-viewpoint-novel"),
  true,
  "canResolveUrl must match https://atsu.moe/novel/..."
);
assert.equal(
  runner.canResolveUrl("https://example.com/manga/solo-leveling"),
  false,
  "canResolveUrl must reject non-Atsu URLs"
);

const resolvedNovelContent = await runner.resolveUrl(
  "https://atsu.moe/novel/omniscient-readers-viewpoint-novel"
);
ContentSchema.parse(resolvedNovelContent);
assert.equal(
  resolvedNovelContent.contentType,
  4,
  "Novel content must have ContentType.NOVEL (4)"
);
assert.equal(
  resolvedNovelContent.webUrl,
  "https://atsu.moe/novel/omniscient-readers-viewpoint-novel",
  "Novel content webUrl must point to /novel/"
);

const novelChapters = await runner.getChapters(
  "https://atsu.moe/novel/omniscient-readers-viewpoint-novel"
);
assert.equal(novelChapters.length, 2, "Expected 2 novel chapters");
for (const ch of novelChapters) {
  ChapterSchema.parse(ch);
}

const chapterText = await runner.getChapterText(
  "omniscient-readers-viewpoint-novel",
  "novel-ch-1"
);
SourceChapterTextSchema.parse(chapterText);
assert.equal(chapterText.format, "html", "Chapter text format must be html");
assert.ok(
  !chapterText.body.includes("<script"),
  "getChapterText must strip <script> tags"
);
assert.ok(
  !chapterText.body.includes("ad-banner") &&
    !chapterText.body.includes("adsbygoogle"),
  "getChapterText must strip advertising blocks"
);
assert.ok(
  !chapterText.body.includes("onclick="),
  "getChapterText must strip inline event handlers"
);
assert.ok(
  chapterText.body.includes(
    "<p>There are three ways to survive in a ruined world.</p>"
  ),
  "getChapterText must sanitize paragraph tags cleanly"
);
console.log(
  "PASS: Deep linking (/manga/ & /novel/), dual-route novel getContent/getChapters, and getChapterText() pass schema validation."
);

// 14c. Verify Atsumaru Typesense Search Query Construction, Operators, Fallback, and Manual Format Override
recordedAtsuSearchRequests.length = 0;
atsuSearchMockMode = "ok";
memoryStore.clear();
await runner.onFormSubmitted("atsu_settings", {
  atsu_pref_content_ratings: {
    include: ["Safe", "Suggestive"],
    exclude: [],
  },
  atsu_pref_excluded_genres: { include: [], exclude: [] },
  atsu_pref_excluded_tags: { include: [], exclude: [] },
  atsu_pref_enabled_formats: {
    include: ["Manga", "Manhwa", "Manhua"],
    exclude: [],
  },
});

const defaultTextSearchRes = await runner.getSearchResults({ query: "solo" }, 1);
PagedItemListSchema.parse(defaultTextSearchRes);
assert.equal(recordedAtsuSearchRequests.length, 1);
const defaultSearchReq = recordedAtsuSearchRequests[0].params;
assert.equal(defaultSearchReq.q, "solo");
assert.equal(
  defaultSearchReq.query_by,
  "title,englishTitle,otherNames,authors,acronyms"
);
const queryByFields = String(defaultSearchReq.query_by).split(",");
const numTyposValues = String(defaultSearchReq.num_typos)
  .split(",")
  .map((v) => Number(v));
assert.equal(
  numTyposValues.length,
  queryByFields.length,
  "num_typos must match query_by field count"
);
assert.ok(
  numTyposValues.every((n) => Number.isInteger(n) && n >= 0 && n <= 2),
  `Every num_typos entry must be an integer <= 2, got ${defaultSearchReq.num_typos}`
);
assert.ok(
  !String(defaultSearchReq.filter_by).includes("!=*"),
  `filter_by must never include invalid '!=*' wildcard: ${defaultSearchReq.filter_by}`
);
assert.ok(
  !String(defaultSearchReq.filter_by).includes(":!=["),
  `filter_by must never include invalid ':!=[' syntax: ${defaultSearchReq.filter_by}`
);
assert.ok(
  String(defaultSearchReq.filter_by).includes("medium:!=`Novel`"),
  `Default comic-only search must exclude Novel via medium:!=\`Novel\`: ${defaultSearchReq.filter_by}`
);
assert.ok(
  String(defaultSearchReq.filter_by).includes(
    "mbContentRating:![`Erotica`,`Pornographic`,`Adult`]"
  ),
  `Default ratings must exclude Erotica/Pornographic/Adult via :![...]: ${defaultSearchReq.filter_by}`
);
assert.ok(
  String(defaultSearchReq.include_fields).includes("posterSmall") &&
    String(defaultSearchReq.include_fields).includes("posterMedium"),
  "include_fields must include posterSmall and posterMedium"
);

// All ratings enabled + includeNsfw: true must omit mbContentRating/isAdult exclusions and never emit !=*
recordedAtsuSearchRequests.length = 0;
await runner.onFormSubmitted("atsu_settings", {
  atsu_pref_content_ratings: {
    include: ["Safe", "Suggestive", "Erotica", "Adult"],
    exclude: [],
  },
});
await runner.getSearchResults(
  { query: "solo", filters: { nsfw: true } },
  1
);
const allRatingsFilterBy = String(recordedAtsuSearchRequests[0].params.filter_by);
assert.ok(!allRatingsFilterBy.includes("!=*"));
assert.ok(!allRatingsFilterBy.includes("mbContentRating"));
assert.ok(!allRatingsFilterBy.includes("isAdult:=false"));

// Single vs multi genre/tag exclusion operators (:!= vs :![...])
recordedAtsuSearchRequests.length = 0;
await runner.onFormSubmitted("atsu_settings", {
  atsu_pref_content_ratings: {
    include: ["Safe", "Suggestive"],
    exclude: [],
  },
  atsu_pref_excluded_genres: { include: ["44"], exclude: [] },
  atsu_pref_excluded_tags: { include: ["20"], exclude: [] },
});
await runner.getSearchResults({ query: "solo" }, 1);
const singleExclFilterBy = String(recordedAtsuSearchRequests[0].params.filter_by);
assert.ok(!singleExclFilterBy.includes(":!=["));
assert.ok(singleExclFilterBy.includes("genreIds:!=`44`"));
assert.ok(singleExclFilterBy.includes("tagIds:!=`20`"));

recordedAtsuSearchRequests.length = 0;
await runner.getSearchResults(
  {
    query: "solo",
    filters: {
      genres: { include: [], exclude: ["46"] },
      tags: { include: [], exclude: ["232"] },
    },
  },
  1
);
const multiExclFilterBy = String(recordedAtsuSearchRequests[0].params.filter_by);
assert.ok(!multiExclFilterBy.includes(":!=["));
assert.ok(multiExclFilterBy.includes("genreIds:![`44`,`46`]"));
assert.ok(multiExclFilterBy.includes("tagIds:![`20`,`232`]"));

// Manual format filter override (Novel chosen in search filters while Novel is disabled in preferences)
recordedAtsuSearchRequests.length = 0;
await runner.onFormSubmitted("atsu_settings", {
  atsu_pref_excluded_genres: { include: [], exclude: [] },
  atsu_pref_excluded_tags: { include: [], exclude: [] },
  atsu_pref_enabled_formats: {
    include: ["Manga", "Manhwa", "Manhua"],
    exclude: [],
  },
});
const manualNovelSearchRes = await runner.getSearchResults(
  { query: "solo", filters: { format: "Novel" } },
  1
);
PagedItemListSchema.parse(manualNovelSearchRes);
const manualNovelFilterBy = String(recordedAtsuSearchRequests[0].params.filter_by);
assert.ok(manualNovelFilterBy.includes("medium:=[`Novel`]"));
assert.ok(!manualNovelFilterBy.includes("medium:!=`Novel`"));
assert.equal(
  manualNovelSearchRes.items.length,
  4,
  "Manual format='Novel' filter must override saved enabledFormats and return all 4 novels"
);
assert.ok(
  manualNovelSearchRes.items.every((item) => item.webUrl.includes("/novel/")),
  "All items returned under manual format='Novel' must be novels"
);

// Resilient 400 fallback for text search + client-side manual filter enforcement
recordedAtsuSearchRequests.length = 0;
atsuSearchMockMode = "reject_400_once";
const fallbackSearchRes = await runner.getSearchResults(
  { query: "solo", filters: { format: "Novel" } },
  1
);
PagedItemListSchema.parse(fallbackSearchRes);
assert.equal(
  recordedAtsuSearchRequests.length,
  2,
  "400 on initial text search must trigger exactly one minimal fallback search"
);
const fallbackParams = recordedAtsuSearchRequests[1].params;
assert.equal(fallbackParams.q, "solo");
assert.equal(
  fallbackParams.query_by,
  "title,englishTitle,otherNames,authors,acronyms"
);
assert.equal(fallbackParams.page, 1);
assert.equal(fallbackParams.per_page, 40);
assert.equal(fallbackParams.filter_by, undefined);
assert.equal(fallbackParams.sort_by, undefined);
assert.equal(
  fallbackSearchRes.items.length,
  4,
  "Fallback text search must still enforce manual format='Novel' client-side"
);

// Preserve Typesense server error message when fallback also fails with 400
atsuSearchMockMode = "status_400_always";
await assert.rejects(
  () => runner.getSearchResults({ query: "solo" }, 1),
  (err) =>
    err instanceof Error &&
    err.message.includes("Simulated Typesense schema error"),
  "4xx/400 errors must surface server response message details"
);
atsuSearchMockMode = "ok";
memoryStore.clear();
await runner.onFormSubmitted("atsu_settings", {
  connection_browsing_mode: "mobile_safari",
  atsu_pref_image_format: "webp",
  sort_by_numeric_filenames: false,
  atsu_pref_content_ratings: {
    include: ["Safe", "Suggestive"],
    exclude: [],
  },
  atsu_pref_excluded_genres: { include: [], exclude: [] },
  atsu_pref_excluded_tags: { include: [], exclude: [] },
  atsu_pref_enabled_formats: {
    include: ["Manga", "Manhwa", "Manhua"],
    exclude: [],
  },
});
console.log(
  "PASS: Atsumaru Typesense search parameters, operators, 400 fallback, error detail preservation, and manual format override verified."
);

// 15. Performance Benchmark: Filtering a simulated array of 100 items (v2.0 legacy vs v2.1 optimized)
const simulated100Items = Array.from({ length: 100 }, (_, i) => {
  const ratings = ["Safe", "Suggestive", "Erotica", "Pornographic"];
  const rating = ratings[i % 4];
  return {
    id: `manga-item-${i}`,
    title: `Simulated Manga Title ${i}`,
    englishTitle: `Simulated Manga English Title ${i}`,
    image: `posters/manga-${i}.webp`,
    type: i % 2 === 0 ? "Manwha" : "Manga",
    status: i % 3 === 0 ? "Completed" : "Ongoing",
    mbRating: 8.5 + (i % 15) * 0.1,
    views: 10000 + i * 500,
    isAdult: rating === "Pornographic",
    mbContentRating: rating,
    genreIds: [
      String([39, 37, 6, 31, 36, 44, 9, 1, 7, 22][i % 10]),
      String([39, 37, 6, 31, 36, 45, 44, 29, 32, 18][(i + 3) % 10]),
    ],
    tagIds: [
      String([94, 126, 3495, 1010, 249, 363, 337, 121, 528, 20][i % 10]),
      String([236, 883, 267, 399, 1171, 500, 594, 42, 854, 162][(i + 5) % 10]),
      String([160, 395, 176, 229, 252, 413, 12, 167, 30, 11][(i + 7) % 10]),
    ],
    genres: [
      {
        id: String([39, 37, 6, 31, 36, 44, 9, 1, 7, 22][i % 10]),
        name: "Action",
      },
    ],
    tags: [
      {
        id: String([94, 126, 3495, 1010, 249, 363, 337, 121, 528, 20][i % 10]),
        name: "Isekai",
      },
    ],
  };
});

const benchPrefs = {
  imageFormat: "webp",
  deduplicateChapters: true,
  scanlatorWhitelist: ["Asura", "Official"],
  showNsfw: false,
  contentRatings: ["Safe", "Suggestive"],
  excludedGenres: ["44", "18", "5"],
  excludedTags: ["20", "232", "262", "830"],
};

// Evaluate faithful v2.0 implementation inside the same JSC VM context for an apples-to-apples comparison
const legacyFilterSummaryItemsV20 = vm.runInContext(
  `
  (function() {
    const v20GenreLookup = new Map([
      ["39", "Action"], ["37", "Adventure"], ["180", "Boys Love"], ["6", "Comedy"],
      ["31", "Drama"], ["36", "Fantasy"], ["4", "Girls Love"], ["45", "Historical"],
      ["44", "Horror"], ["29", "Martial Arts"], ["32", "Mystery"], ["18", "Psychological"],
      ["9", "Romance"], ["1", "Sci-Fi"], ["7", "Slice of Life"], ["22", "Supernatural"],
      ["19", "Thriller"], ["5", "Tragedy"], ["46", "Adult"], ["41", "Smut"], ["10", "Hentai"],
    ]);
    const v20ThemeLookup = new Map([
      ["94", "Isekai"], ["126", "Reincarnation"], ["3495", "Regressor Protagonist"],
      ["1010", "Transmigration"], ["249", "Time Travel"], ["363", "Cultivation"],
      ["337", "Swordplay"], ["121", "Magic"], ["528", "Necromancy"], ["20", "Harem"],
      ["232", "Netorare"], ["262", "Gore"], ["830", "Violence"],
    ]);

    return function legacyFilterSummaryItemsV20(items, prefs, allowNsfwOverride = false) {
      const excludedGenreSet = new Set(
        (prefs.excludedGenres ?? []).map((id) => String(id).trim()).filter(Boolean)
      );
      for (const id of Array.from(excludedGenreSet)) {
        const name = v20GenreLookup.get(id);
        if (name) excludedGenreSet.add(name);
      }

      const excludedTagSet = new Set(
        (prefs.excludedTags ?? []).map((id) => String(id).trim()).filter(Boolean)
      );
      for (const id of Array.from(excludedTagSet)) {
        const name = v20ThemeLookup.get(id);
        if (name) excludedTagSet.add(name);
      }

      const allowedRatings = allowNsfwOverride
        ? ["Safe", "Suggestive", "Erotica", "Pornographic", "Adult"]
        : prefs.contentRatings ?? ["Safe", "Suggestive"];

      return items.filter((manga) => {
        if (excludedGenreSet.size > 0) {
          if (Array.isArray(manga.genreIds)) {
            for (const id of manga.genreIds) {
              if (id && excludedGenreSet.has(String(id).trim())) return false;
            }
          }
          if (Array.isArray(manga.genres)) {
            for (const g of manga.genres) {
              if (typeof g === "string") {
                if (excludedGenreSet.has(g.trim())) return false;
              } else if (g && typeof g === "object") {
                if (g.id && excludedGenreSet.has(String(g.id).trim())) return false;
                if (g.name && excludedGenreSet.has(String(g.name).trim()))
                  return false;
              }
            }
          }
        }
        if (excludedTagSet.size > 0) {
          if (Array.isArray(manga.tagIds)) {
            for (const id of manga.tagIds) {
              if (id && excludedTagSet.has(String(id).trim())) return false;
            }
          }
          if (Array.isArray(manga.tags)) {
            for (const t of manga.tags) {
              if (typeof t === "string") {
                if (excludedTagSet.has(t.trim())) return false;
              } else if (t && typeof t === "object") {
                if (t.id && excludedTagSet.has(String(t.id).trim())) return false;
                if (t.name && excludedTagSet.has(String(t.name).trim()))
                  return false;
              }
            }
          }
        }
        if (allowNsfwOverride) return true;
        const allowsAdult = allowedRatings.includes("Adult");
        const allowsErotica = allowedRatings.includes("Erotica");
        const allowsSuggestive = allowedRatings.includes("Suggestive");
        const allowsSafe = allowedRatings.includes("Safe");
        if (manga.isAdult === true && !allowsAdult) return false;
        if (manga.mbContentRating) {
          const rawRating = manga.mbContentRating.trim().toLowerCase();
          if (rawRating === "safe" && !allowsSafe) return false;
          if (rawRating === "suggestive" && !allowsSuggestive) return false;
          if (rawRating === "erotica" && !allowsErotica) return false;
          if (rawRating === "pornographic" && !allowsAdult) return false;
        }
        const mbRating = (manga.mbContentRating ?? "").toLowerCase();
        const isMature =
          manga.isAdult === true ||
          mbRating === "erotica" ||
          mbRating === "pornographic";
        if (isMature && !allowsAdult && !allowsErotica) {
          return false;
        }
        return true;
      });
    };
  })()
  `,
  jscContext
);

// Warmup both inside JSC context
for (let i = 0; i < 100; i++) {
  legacyFilterSummaryItemsV20(simulated100Items, benchPrefs);
  runner.api.filterSummaryItems(simulated100Items, benchPrefs, false);
}

const BENCH_ITERATIONS = 1000;

const legacyStart = performance.now();
let legacyCount = 0;
for (let i = 0; i < BENCH_ITERATIONS; i++) {
  legacyCount = legacyFilterSummaryItemsV20(
    simulated100Items,
    benchPrefs
  ).length;
}
const legacyTotalMs = performance.now() - legacyStart;
const legacyPer100Ms = legacyTotalMs / BENCH_ITERATIONS;

const optStart = performance.now();
let optCount = 0;
for (let i = 0; i < BENCH_ITERATIONS; i++) {
  optCount = runner.api.filterSummaryItems(
    simulated100Items,
    benchPrefs,
    false
  ).length;
}
const optTotalMs = performance.now() - optStart;
const optPer100Ms = optTotalMs / BENCH_ITERATIONS;

assert.equal(
  optCount,
  legacyCount,
  "Optimized filter must return identical item count to baseline"
);

const speedup = (legacyTotalMs / optTotalMs).toFixed(2);
console.log(
  `BENCHMARK (100 items x ${BENCH_ITERATIONS} runs): v2.0=${legacyPer100Ms.toFixed(4)}ms/100-items (${legacyTotalMs.toFixed(2)}ms total) -> v2.1=${optPer100Ms.toFixed(4)}ms/100-items (${optTotalMs.toFixed(2)}ms total) [${speedup}x speedup]`
);

// ============================================================================
// PART 2: IMHentai (org.imhentai.stt) Isolated JavaScriptCore Sandbox Test
// ============================================================================

console.log("\n=== Isolated JavaScriptCore Sandbox Test: IMHentai (Version 2.0) ===");

const imSttPath = path.resolve("./dist/sources/org.imhentai.stt");
assert.ok(fs.existsSync(imSttPath), `Bundle file not found at ${imSttPath}`);
const imBundleCode = fs.readFileSync(imSttPath, "utf8");
const imBundleSize = Buffer.byteLength(imBundleCode, "utf8");
console.log(`Loaded org.imhentai.stt: ${imBundleSize} bytes`);
assert.ok(
  imBundleSize >= 50000,
  `IMHentai bundle size should be >= 50KB, got ${imBundleSize} bytes`
);

const imMemoryStore = new Map();
let imObjectStoreQueryCount = 0;
let imLastRequestedUrl = "";
let imGalleryFetchCount = 0;

const sampleListingHtml = `
<!DOCTYPE html>
<html>
<body>
  <div class="galleries">
    <div class="thumb" data-tags="big breasts,sole female,schoolgirl uniform">
      <div class="thumb_cat"><a href="/category/doujinshi/">Doujinshi</a></div>
      <div class="inner_thumb">
        <a href="/gallery/123456/">
          <img class="lazy" data-src="https://m2.imhentai.xxx/007/5uqtji3sho/thumb.webp" src="https://imhentai.xxx/assets/images/blank.gif" alt="Sample Doujin" />
        </a>
      </div>
      <div class="caption">
        <a href="/gallery/123456/">[Circle Alpha (Artist Beta)] Blue Archive Summer Special [English]</a>
      </div>
      <div class="subtitle">[サークルアルファ] ブルーアーカイブ夏コミ新刊</div>
      <a href="/language/english/">English</a>
    </div>

    <div class="thumb" data-tags="full color,romance,office lady">
      <div class="thumb_cat"><a href="/category/manga/">Manga</a></div>
      <div class="inner_thumb">
        <a href="/gallery/234567/">
          <img class="lazy" data-lazy-src="https://m1.imhentai.xxx/002/234567/thumb.jpg" src="/assets/images/pixel.gif" alt="Serialized Manga Sample" />
        </a>
      </div>
      <div class="caption">
        <a href="/gallery/234567/">[Author Gamma] Office Romance Tankoubon [English]</a>
      </div>
      <div class="subtitle">[著者ガンマ] オフィスロマンス単行本</div>
      <a href="/language/english/">English</a>
    </div>

    <div class="thumb" data-tags="netorare,cheating,big breasts">
      <div class="thumb_cat"><a href="/category/doujinshi/">Doujinshi</a></div>
      <div class="inner_thumb">
        <a href="/gallery/345678/">
          <img class="lazy" data-src="https://m1.imhentai.xxx/003/345678/thumb.jpg" src="about:blank" />
        </a>
      </div>
      <div class="caption">
        <a href="/gallery/345678/">[NTR Studio] Forbidden Netorare Story [English]</a>
      </div>
    </div>

    <div class="thumb" data-tags="futanari,dickgirl,full color">
      <div class="thumb_cat"><a href="/category/western/">Western</a></div>
      <div class="inner_thumb">
        <a href="/gallery/456789/">
          <img class="lazy" data-original="https://m3.imhentai.xxx/004/456789/thumb.png" src="/images/blank.gif" />
        </a>
      </div>
      <div class="caption">
        <a href="/gallery/456789/">[WestArtist] Futanari Chronicles [English]</a>
      </div>
    </div>

    <div class="thumb" data-tags="ugly bastard,mind break">
      <div class="thumb_cat"><a href="/category/manga/">Manga</a></div>
      <div class="inner_thumb">
        <a href="/gallery/567890/">
          <img class="lazy" data-src="https://m1.imhentai.xxx/005/567890/thumb.jpg" />
        </a>
      </div>
      <div class="caption">
        <a href="/gallery/567890/">[DarkAuthor] Custom Blacklisted Entry [English]</a>
      </div>
    </div>

    <div class="thumb" data-tags="japanese,raw,sole female">
      <div class="thumb_cat"><a href="/category/doujinshi/">Doujinshi</a></div>
      <div class="inner_thumb">
        <a href="/gallery/678901/">
          <img class="lazy" data-src="https://m2.imhentai.xxx/006/678901/thumb.jpg" />
        </a>
      </div>
      <div class="caption">
        <a href="/gallery/678901/">[Original] Raw Untranslated Japanese Gallery [RAW]</a>
      </div>
      <div class="subtitle">[オリジナル] 日本語の同人誌 raw</div>
      <a href="/language/japanese/">Japanese</a>
    </div>
  </div>
  <ul class="pagination">
    <li><a class="next" href="?page=2">Next</a></li>
  </ul>
</body>
</html>
`;

const sampleGalleryDetailHtml = `
<!DOCTYPE html>
<html>
<body>
  <div class="row">
    <div id="cover" class="left_cover">
      <a href="/view/123456/1/">
        <img class="lazy" data-src="https://m2.imhentai.xxx/007/5uqtji3sho/cover.jpg" src="https://imhentai.xxx/assets/images/blank.gif" alt="Cover" />
      </a>
    </div>
    <div class="right_details">
      <h1>[Circle Alpha (Artist Beta)] Blue Archive Summer Special [English]</h1>
      <p class="subtitle">[サークルアルファ (アーティストベータ)] ブルーアーカイブ夏コミ新刊</p>
      <ul class="galleries_info">
        <li>
          <span class="tags_text">Parodies:</span>
          <a class="tag" href="/parody/blue-archive/">blue archive <span class="badge">4,512</span></a>
        </li>
        <li>
          <span class="tags_text">Characters:</span>
          <a class="tag" href="/character/shiroko-sunaookami/">shiroko sunaookami <span class="badge">820</span></a>
          <a class="tag" href="/character/hoshino-takanashi/">hoshino takanashi <span class="badge">640</span></a>
        </li>
        <li>
          <span class="tags_text">Tags:</span>
          <a class="tag" href="/tag/big-breasts/">big breasts <span class="badge">125,000</span></a>
          <a class="tag" href="/tag/sole-female/">sole female <span class="badge">98,000</span></a>
          <a class="tag" href="/tag/swimsuit/">swimsuit <span class="badge">45,000</span></a>
        </li>
        <li>
          <span class="tags_text">Artists:</span>
          <a class="tag" href="/artist/artist-beta/">artist beta <span class="badge">42</span></a>
        </li>
        <li>
          <span class="tags_text">Groups:</span>
          <a class="tag" href="/group/circle-alpha/">circle alpha <span class="badge">38</span></a>
        </li>
        <li>
          <span class="tags_text">Languages:</span>
          <a class="tag" href="/language/english/">english <span class="badge">350,000</span></a>
          <a class="tag" href="/language/translated/">translated <span class="badge">340,000</span></a>
        </li>
        <li>
          <span class="tags_text">Category:</span>
          <a class="tag" href="/category/doujinshi/">doujinshi <span class="badge">500,000</span></a>
        </li>
        <li class="pages">Pages: 4</li>
      </ul>
    </div>
  </div>
  <div id="thumbnail-container">
    <img class="lazy" data-src="https://m2.imhentai.xxx/007/5uqtji3sho/1t.jpg" src="https://imhentai.xxx/assets/images/blank.gif" />
  </div>
  <div class="related_galleries">
    <div class="thumb">
      <div class="inner_thumb">
        <a href="/gallery/789012/">
          <img class="lazy" data-src="https://m2.imhentai.xxx/008/789012/thumb.jpg" src="/images/blank.gif" />
        </a>
      </div>
      <div class="caption">
        <a href="/gallery/789012/">[Circle Alpha (Artist Beta)] Related Work Title [English]</a>
      </div>
    </div>
  </div>
  <input type="hidden" id="gallery_id" value="123456" />
  <input type="hidden" id="load_dir" value="007/5uqtji3sho" />
  <input type="hidden" id="load_id" value="2" />
  <input type="hidden" id="load_pages" value="4" />
  <script type="text/javascript">
    var g_th = $.parseJSON('{"1":"j,1280,1810","2":"p,1280,1810","3":"w,1280,1810","4":"j,1280,1810"}');
  </script>
</body>
</html>
`;

class MockImHentaiNetworkClient {
  constructor(builder) {
    this.builder = builder;
  }

  async get(url, _config = {}) {
    if (url.includes("e-hentai.org") || url.includes("exhentai.org")) {
      throw new Error(`Unexpected E-Hentai request: ${url}`);
    }
    imLastRequestedUrl = url;
    if (url.includes("/gallery/")) {
      imGalleryFetchCount++;
      return {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
        data: sampleGalleryDetailHtml,
      };
    }
    return {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
      data: sampleListingHtml,
    };
  }
}

const imJscSandbox = {
  console: {
    log: () => {},
    warn: () => {},
    error: () => {},
    info: () => {},
  },
  setTimeout,
  clearTimeout,
  NetworkClient: MockImHentaiNetworkClient,
  ObjectStore: {
    get: async (key) => {
      imObjectStoreQueryCount++;
      return imMemoryStore.get(key) ?? null;
    },
    string: async (key) => {
      imObjectStoreQueryCount++;
      const v = imMemoryStore.get(key);
      return typeof v === "string" ? v : null;
    },
    boolean: async (key) => {
      imObjectStoreQueryCount++;
      const v = imMemoryStore.get(key);
      return typeof v === "boolean" ? v : null;
    },
    number: async (key) => {
      imObjectStoreQueryCount++;
      const v = imMemoryStore.get(key);
      return typeof v === "number" ? v : null;
    },
    stringArray: async (key) => {
      imObjectStoreQueryCount++;
      const v = imMemoryStore.get(key);
      return Array.isArray(v) ? v : null;
    },
    set: async (key, val) => imMemoryStore.set(key, val),
    remove: async (key) => imMemoryStore.delete(key),
  },
  CloudflareError: class CloudflareError extends Error {
    constructor(url) {
      super(`Cloudflare verification required for ${url}`);
      this.url = url;
    }
  },
  URL,
  encodeURI,
  decodeURI,
  encodeURIComponent,
  decodeURIComponent,
  Math,
  Date,
  JSON,
  Promise,
  Set,
  Map,
  WeakMap,
  Array,
  Object,
  Number,
  String,
  Boolean,
  RegExp,
  Error,
  TypeError,
  RangeError,
};

const imJscContext = vm.createContext(imJscSandbox);
vm.runInContext(imBundleCode, imJscContext);

const ImSourcePackage = imJscContext.SourcePackage;
assert.ok(
  ImSourcePackage,
  "ImSourcePackage must be defined after evaluating org.imhentai.stt"
);

// 1. Verify IMHentai SourceMetadata & Bootstrap
const imMetadata = ImSourcePackage.SourceMetadata;
assert.equal(imMetadata.id, "org.imhentai", "IMHentai ID must be org.imhentai");
assert.equal(imMetadata.name, "IMHentai", "IMHentai name must be IMHentai");
assert.equal(imMetadata.version, 2.0, "IMHentai version must be numeric 2.0");
assert.equal(imMetadata.website, "https://imhentai.xxx");
assert.equal(imMetadata.rating, 2, "IMHentai rating must be ContentRating.ADULT (2)");
assert.equal(imMetadata.thumbnail, "imhentai.png");
assert.equal(
  JSON.stringify(imMetadata.languages),
  JSON.stringify(["en", "ja", "es", "fr", "ko", "de", "ru"])
);
assert.equal(imMetadata.minSupportedAppVersion, undefined);
SourceInfoSchema.parse({
  ...imMetadata,
  thumbnail: `https://imhentai.xxx/assets/${imMetadata.thumbnail}`,
});

const imRunner = ImSourcePackage.bootstrap();
assert.ok(
  imRunner,
  "ImSourcePackage.bootstrap() must return a valid runner instance"
);
assert.equal(imRunner.info.version, 2.0, "Runner info.version must be 2.0");
console.log("PASS: org.imhentai.stt evaluated and bootstrapped cleanly in pure JSC sandbox (v2.0).");

// 2. Verify IMHentai getConfiguration()
const imConfig = imRunner.getConfiguration();
SourceConfigurationSchema.parse(imConfig);
assert.equal(imConfig.imageReferer, "https://imhentai.xxx/");
assert.equal(imConfig.cloudflareResolutionURL, "https://imhentai.xxx");
assert.equal(imConfig.standardHeaders?.Referer, "https://imhentai.xxx/");
assert.ok(
  imConfig.standardHeaders?.["User-Agent"]?.includes("iPhone") ||
    imConfig.standardHeaders?.["User-Agent"]?.includes("Mozilla"),
  "standardHeaders must include User-Agent"
);
assert.equal(
  imConfig.standardHeaders?.Origin,
  undefined,
  "Origin header must be omitted from image/standard headers to avoid CDN CORS failure"
);
assert.ok(
  !imConfig.useClientForImageRequests,
  "useClientForImageRequests must be omitted or false"
);
console.log("PASS: IMHentai getConfiguration() adheres to SourceConfigurationSchema.");

// 3. Verify IMHentai getCustomFeeds(), getHomePage(), getItemPage(), getItemList()
const imFeeds = await imRunner.getCustomFeeds();
const expectedImFeeds = [
  { id: "discover", title: "Discover" },
  { id: "latest", title: "Latest" },
  { id: "popular", title: "Popular" },
  { id: "top_rated", title: "Top Rated" },
  { id: "downloaded", title: "Most Downloaded" },
];
assert.equal(imFeeds.length, 5, "IMHentai must expose 5 custom browse feeds");
for (let i = 0; i < expectedImFeeds.length; i++) {
  assert.equal(imFeeds[i].id, expectedImFeeds[i].id);
  assert.equal(imFeeds[i].title, expectedImFeeds[i].title);
  SourceFeedSchema.parse(imFeeds[i]);
}

const imHomePage = await imRunner.getHomePage();
HomePageSchema.parse(imHomePage);
assert.equal(imHomePage.feeds.length, 5, "getHomePage() must include all 5 feeds");

const imHomeSections = await imRunner.getItemPage("home", 1);
ItemPageResponseSchema.parse(imHomeSections);
assert.equal(
  imHomeSections.sections.length,
  4,
  "IMHentai home page must have 4 curated sections (Latest, Popular, Top Rated, Most Downloaded)"
);
assert.equal(imHomeSections.sections[0].id, "latest");
assert.equal(imHomeSections.sections[1].id, "popular");
assert.equal(imHomeSections.sections[2].id, "top_rated");
assert.equal(imHomeSections.sections[3].id, "downloaded");

for (const feed of expectedImFeeds) {
  const listRes = await imRunner.getItemList({ key: feed.id }, 1);
  PagedItemListSchema.parse(listRes);
}
console.log("PASS: IMHentai getCustomFeeds(), getHomePage(), getItemPage(), and getItemList() pass schema validation.");

// 4. Verify IMHentai getPreferenceMenu() & Native Routing / Filtering
const imPrefMenu = await imRunner.getPreferenceMenu();
UIFormSchema.parse(imPrefMenu);
const imSettingsPage = await imRunner.getSettingsPage();
UIFormSchema.parse(imSettingsPage);
assert.equal(
  imPrefMenu.sections.length,
  4,
  "IMHentai preference menu must contain 4 sections (Language, Hidden Tags, Excluded Categories, Title Display)"
);

// Verify default English native routing
await imRunner.getItemList({ key: "latest" }, 1);
assert.equal(imLastRequestedUrl, "https://imhentai.xxx/language/english/");

await imRunner.getItemList({ key: "popular" }, 2);
assert.equal(imLastRequestedUrl, "https://imhentai.xxx/language/english/popular/?page=2");

await imRunner.getItemList({ key: "top_rated" }, 1);
assert.ok(imLastRequestedUrl.includes("/search/?") && imLastRequestedUrl.includes("tr=1"));

// 4b. Verify Search Filters (9) & Sort Options (4) (v2.0)
const imSearchFilters = await imRunner.getSearchFilters();
assert.equal(imSearchFilters.length, 9, "Expected 9 search filters");
for (const sf of imSearchFilters) {
  SearchFilterSchema.parse(sf);
}

const imSortOptions = await imRunner.getSortOptions();
SortOptionsSchema.parse(imSortOptions);
assert.equal(imSortOptions.options.length, 4, "Expected 4 sort options");
assert.deepEqual(
  Array.from(imSortOptions.options, (o) => o.id),
  ["lt", "pp", "tr", "dl"]
);
console.log("PASS: Search filters and sort options verified.");

// 4c. Verify In-App Search with Category Select, Sorting & Active Language (v2.0)
const filteredSearchRes = await imRunner.getSearchResults(
  {
    query: "naruto",
    filters: { category: "doujinshi" },
    sort: { key: "pp" },
  },
  1
);
PagedItemListSchema.parse(filteredSearchRes);
assert.ok(
  imLastRequestedUrl.includes("key=naruto"),
  `Search URL must contain search query: ${imLastRequestedUrl}`
);
assert.ok(
  imLastRequestedUrl.includes("apply=Search"),
  `Search URL MUST contain apply=Search trigger: ${imLastRequestedUrl}`
);
assert.ok(
  imLastRequestedUrl.includes("lt=0&pp=1&tr=0&dl=0"),
  `Search URL must contain popularity sort flag pp=1: ${imLastRequestedUrl}`
);
assert.ok(
  imLastRequestedUrl.includes("d=1&m=0&a=0&g=0&w=0&i=0"),
  `Search URL must contain full category flags d=1&m=0&a=0&g=0&w=0&i=0: ${imLastRequestedUrl}`
);
assert.ok(
  imLastRequestedUrl.includes("en=1&jp=0&es=0&fr=0&kr=0&de=0&ru=0"),
  `Search URL must contain full language flags en=1&jp=0...: ${imLastRequestedUrl}`
);

// 4d. Verify Client-Side Language Safety Guard & All Languages mode
const allSearchRes = await imRunner.getSearchResults({ query: "sample" }, 1);
PagedItemListSchema.parse(allSearchRes);
assert.equal(
  allSearchRes.items.length,
  5,
  "Japanese raw item must be dropped when English is preferred"
);

await imRunner.onFormSubmitted("settings", {
  pref_language: "all",
});
const allLangSearchRes = await imRunner.getSearchResults({ query: "sample" }, 1);
assert.equal(
  allLangSearchRes.items.length,
  6,
  "All 6 items must pass when All Languages is preferred"
);
assert.ok(
  imLastRequestedUrl.includes("en=1&jp=1&es=1&fr=1&kr=1&de=1&ru=1"),
  `All Languages search URL must set all language flags to 1: ${imLastRequestedUrl}`
);

await imRunner.onFormSubmitted("settings", {
  pref_language: "japanese",
});
await imRunner.getSearchResults({ query: "sample" }, 1);
assert.ok(
  imLastRequestedUrl.includes("en=0&jp=1&es=0&fr=0&kr=0&de=0&ru=0"),
  `Japanese search URL must set jp=1 and all others to 0: ${imLastRequestedUrl}`
);

// Title display modes
await imRunner.onFormSubmitted("settings", {
  pref_language: "english",
  pref_title_display: "subtitle",
});
const jpTitleSearchRes = await imRunner.getSearchResults({ query: "sample" }, 1);
assert.equal(
  jpTitleSearchRes.items[0].title,
  "[サークルアルファ] ブルーアーカイブ夏コミ新刊",
  "Subtitle title display must promote Japanese subtitle to primary title"
);

await imRunner.onFormSubmitted("settings", {
  pref_language: "english",
  pref_hidden_tags: "",
  pref_excluded_categories: { include: [], exclude: [] },
  pref_title_display: "full",
});
console.log("PASS: IMHentai preferences, native routing, and title formatting verified.");

// 5. Verify IMHentai Gallery Detail Parsing, Deep Linking, and Zero-Latency 1-Pass Chapter/Page Resolution
assert.equal(
  imRunner.canResolveUrl("https://imhentai.xxx/gallery/123456/"),
  true
);
assert.equal(
  imRunner.canResolveUrl("https://example.com/gallery/123456/"),
  false
);

imGalleryFetchCount = 0;
const imContent = await imRunner.resolveUrl(
  "https://imhentai.xxx/gallery/123456/"
);
ContentSchema.parse(imContent);
assert.equal(
  imContent.title,
  "[Circle Alpha (Artist Beta)] Blue Archive Summer Special [English]"
);
assert.equal(
  imContent.additionalTitles?.[0],
  "[サークルアルファ (アーティストベータ)] ブルーアーカイブ夏コミ新刊"
);
assert.equal(
  imContent.coverImage,
  "https://m2.imhentai.xxx/007/5uqtji3sho/cover.jpg"
);
assert.equal(
  JSON.stringify(imContent.creators),
  JSON.stringify(["artist beta"])
);
assert.equal(imContent.additionalDetails?.Pages, "4");
assert.equal(
  imContent.genres?.length,
  3,
  "Expected 3 general tags mapped to genres"
);
const propIds = (imContent.properties ?? []).map((p) => p.id);
assert.ok(
  propIds.includes("group") &&
    propIds.includes("parody") &&
    propIds.includes("character") &&
    propIds.includes("category") &&
    propIds.includes("language"),
  `Expected group, parody, character, category, language properties, got ${propIds.join(",")}`
);

const groupSection = imContent.properties.find((p) => p.id === "group");
assert.ok(groupSection, "Must have Groups property section");
assert.equal(groupSection.title, "Groups");

const parodySection = imContent.properties.find((p) => p.id === "parody");
assert.ok(parodySection, "Must have Parodies property section");
assert.equal(parodySection.title, "Parodies");

// Verify Collections: Related Galleries carousel
assert.ok(
  Array.isArray(imContent.collections) && imContent.collections.length > 0,
  "imContent.collections must contain Related Galleries"
);
assert.equal(imContent.collections[0].id, "related");
assert.equal(imContent.collections[0].title, "Related Galleries");
assert.ok(
  imContent.collections[0].items.length > 0,
  "Related Works collection must have at least 1 item"
);
assert.equal(imContent.collections[0].items[0].id, "789012");
assert.equal(imContent.collections[0].items[0].rating, 2);

const imChapters = await imRunner.getChapters("123456");
assert.equal(
  imChapters.length,
  1,
  "getChapters must return a single chapter entry for the gallery"
);
ChapterSchema.parse(imChapters[0]);

const imPages = await imRunner.getChapterPages("123456", imChapters[0].id);
assert.equal(
  imGalleryFetchCount,
  1,
  "Zero-latency 1-pass resolution must not make per-page HTTP requests"
);
assert.equal(imPages.length, 4, "Expected 4 resolved chapter pages");
for (const page of imPages) {
  ChapterPageSchema.parse(page);
  assert.ok(page.url.startsWith("https://"), `Page URL must start with https://: ${page.url}`);
  assert.ok(!page.url.includes("undefined"), `Page URL must not contain undefined: ${page.url}`);
  assert.ok(!page.url.includes("null"), `Page URL must not contain null: ${page.url}`);
  assert.ok(/\.(jpg|webp|png)$/i.test(page.url), `Page URL must have valid image extension: ${page.url}`);
  assert.equal(
    page.headers?.Referer,
    "https://imhentai.xxx/",
    "Page must attach Referer: https://imhentai.xxx/ header"
  );
  assert.equal(
    page.headers?.Origin,
    undefined,
    "Page headers must NOT contain Origin"
  );
}
assert.equal(
  imPages[0].url,
  "https://m2.imhentai.xxx/007/5uqtji3sho/1.jpg"
);
assert.equal(
  imPages[1].url,
  "https://m2.imhentai.xxx/007/5uqtji3sho/2.png"
);
assert.equal(
  imPages[2].url,
  "https://m2.imhentai.xxx/007/5uqtji3sho/3.webp"
);
assert.equal(
  imPages[3].url,
  "https://m2.imhentai.xxx/007/5uqtji3sho/4.jpg"
);

// Fallback extension test: ensure buildChapterPagesFromMeta never produces .undefined or .null
const fallbackResolver =
  imRunner.buildChapterPagesFromMeta ??
  ImSourcePackage.buildChapterPagesFromMeta;
assert.equal(
  typeof fallbackResolver,
  "function",
  "buildChapterPagesFromMeta must be available"
);
const fallbackPages = fallbackResolver({
  serverId: "1",
  loadDir: "001",
  galleryId: "999",
  totalPages: 3,
  extensionMap: {},
  defaultExt: "",
});
assert.equal(fallbackPages.length, 3);
assert.equal(fallbackPages[0].url, "https://m1.imhentai.xxx/001/1.jpg");
assert.equal(fallbackPages[1].url, "https://m1.imhentai.xxx/001/2.jpg");
assert.equal(fallbackPages[2].url, "https://m1.imhentai.xxx/001/3.jpg");
assert.ok(!fallbackPages[0].url.includes("undefined"));

console.log("PASS: IMHentai gallery detail parsing and zero-latency 1-pass page resolution verified.");

// 6. Verify Multi-Source Catalog Manifest (dist/sources.json)
const sourcesJsonRaw = fs.readFileSync(
  path.resolve("./dist/sources.json"),
  "utf8"
);
const sourcesCatalog = JSON.parse(sourcesJsonRaw);
assert.ok(
  Array.isArray(sourcesCatalog.sources) &&
    sourcesCatalog.sources.length >= 2,
  "dist/sources.json must contain manifest entries for BOTH moe.atsu and org.imhentai"
);
const atsuManifest = sourcesCatalog.sources.find((s) => s.id === "moe.atsu");
const imManifest = sourcesCatalog.sources.find((s) => s.id === "org.imhentai");
assert.ok(atsuManifest, "moe.atsu manifest entry must exist in dist/sources.json");
assert.equal(atsuManifest.version, 3.2);
assert.equal(atsuManifest.thumbnail, "Atsu.png");
assert.equal(atsuManifest.variantId, "moe.atsu");
assert.equal(atsuManifest.environment, "jsc");
assert.equal(atsuManifest.minSupportedAppVersion, undefined);

const novelfullManifest = sourcesCatalog.sources.find((s) => s.id === "org.novelfull");
assert.ok(novelfullManifest, "org.novelfull manifest entry must exist in dist/sources.json");
assert.equal(
  novelfullManifest.version,
  2.0,
  "novelfullManifest.version must be 2.0"
);

assert.ok(imManifest, "org.imhentai manifest entry must exist in dist/sources.json");
assert.equal(imManifest.version, 2.0, "imManifest.version must be 2.0");
assert.equal(imManifest.thumbnail, "imhentai.png");
assert.equal(imManifest.variantId, "org.imhentai");
assert.equal(imManifest.minSupportedAppVersion, undefined);

const wcManifest = sourcesCatalog.sources.find((s) => s.id === "org.weebcentral");
assert.ok(wcManifest, "org.weebcentral manifest entry must exist in dist/sources.json");
assert.equal(wcManifest.name, "Weeb Central");
assert.equal(wcManifest.version, 1.2);
assert.equal(wcManifest.thumbnail, "weebcentral.png");
assert.equal(wcManifest.variantId, "org.weebcentral");
assert.equal(wcManifest.environment, "jsc");
assert.equal(wcManifest.minSupportedAppVersion, undefined);

const mdManifest = sourcesCatalog.sources.find((s) => s.id === "org.mangadot");
assert.ok(mdManifest, "org.mangadot manifest entry must exist in dist/sources.json");
assert.equal(mdManifest.name, "MangaDotNet");
assert.equal(mdManifest.version, 1.1);
assert.equal(mdManifest.website, "https://mangadot.net");
assert.equal(mdManifest.rating, 0);
assert.equal(mdManifest.thumbnail, "mangadot.png");
assert.equal(mdManifest.variantId, "org.mangadot");
assert.equal(mdManifest.environment, "jsc");
assert.equal(mdManifest.minSupportedAppVersion, undefined);
console.log("PASS: dist/sources.json contains valid manifest entries for moe.atsu, org.imhentai, org.novelfull, org.weebcentral, and org.mangadot.");

// =========================================================================
// 7. Isolated JavaScriptCore Test Suite for WeebCentral (org.weebcentral v1.2)
// =========================================================================
console.log("\n=== Isolated JavaScriptCore Sandbox Test: WeebCentral (Version 1.2) ===");

const wcSttPath = path.resolve("./dist/sources/org.weebcentral.stt");
assert.ok(fs.existsSync(wcSttPath), `Bundle file not found at ${wcSttPath}`);
const wcBundleCode = fs.readFileSync(wcSttPath, "utf8");
const wcBundleSize = Buffer.byteLength(wcBundleCode, "utf8");
console.log(`Loaded org.weebcentral.stt: ${wcBundleSize} bytes`);
assert.ok(wcBundleSize > 10000, `Expected non-trivial WeebCentral bundle, got ${wcBundleSize} bytes`);

const wcMemoryStore = new Map();
let wcObjectStoreQueryCount = 0;
let wcLastRequestedUrl = "";
let wcLastRequestHeaders = null;
let wcChapterImagesFetchCount = 0;
let wcUseFreshChapterImages = false;
let wcFailLatestOnce = false;
const wcRecordedUrls = [];

const wcSampleHotHtml = `
<html>
  <head><title>Hot Updates</title></head>
  <body>
    <script>var u='/cdn-cgi/challenge-platform/scripts/jsd/main.js?ray=12345';</script>
    <section>
      <article class="hidden md:block tooltip" data-tip="Sakamoto Days">
        <a href="/chapters/01J76CH0000000000000000100">
          <div class="truncate text-white">Sakamoto Days</div>
          <div class="truncate text-white">Chapter 190</div>
        </a>
      </article>
      <article class="flex gap-4 md:hidden tooltip" data-tip="Sakamoto Days">
        <a href="/series/01J76XY9000000000000000001/Sakamoto-Days">
          <picture>
            <source srcset="https://temp.compsci88.com/cover/normal/01J76XY9000000000000000001.webp" />
            <img src="https://temp.compsci88.com/cover/fallback/01J76XY9000000000000000001.jpg" alt="Sakamoto Days cover" />
          </picture>
        </a>
        <a href="/chapters/01J76CH0000000000000000100">
          <div class="truncate font-semibold text-lg">Sakamoto Days</div>
          <div><span>Chapter 190</span></div>
          <div><time datetime="2026-12-12T17:34:55.259Z">2026-12-12T17:34:55.259Z</time></div>
        </a>
      </article>
      <article>
        <a href="/series/01J76XY9000000000000000002/Solo-Leveling-Ragnarok">
          <img src="/uploads/slr.webp" alt="Solo Leveling: Ragnarok cover" />
          <div class="truncate">Solo Leveling: Ragnarok</div>
        </a>
        <span>Chapter 35</span>
        <span>Manhwa</span>
      </article>
    </section>
  </body>
</html>
`;

const wcSampleLatestHtml = `
<section>
  <article data-tip="Kagurabachi">
    <a href="/series/01J76XY9000000000000000003/Kagurabachi">
      <img src="https://temp.compsci88.com/cover/normal/01J76XY9000000000000000003.webp" alt="Kagurabachi cover" />
    </a>
    <a href="/chapters/01J76CH0000000000000000200">
      <div class="truncate font-semibold text-lg">Kagurabachi</div>
      <div><span>Chapter 62</span></div>
      <div><time datetime="2026-12-12T21:50:28.068Z">2026-12-12T21:50:28.068Z</time></div>
    </a>
  </article>
  <button hx-get="https://weebcentral.com/latest-updates/2">View More...</button>
</section>
`;

const wcSampleSearchHtml = `
<section>
  <article class="bg-base-300 flex gap-4 p-4">
    <section>
      <a href="https://weebcentral.com/series/01J76XY9000000000000000001/Sakamoto-Days">
        <article class="hidden lg:block">
          <picture><source srcset="https://temp.compsci88.com/cover/normal/01J76XY9000000000000000001.webp" /></picture>
        </article>
        <article class="lg:hidden relative">
          <div class="font-semibold py-1">Official</div>
          <div class="text-ellipsis truncate">Sakamoto Days</div>
        </article>
      </a>
    </section>
    <section>
      <div><span class="tooltip"><a href="https://weebcentral.com/series/01J76XY9000000000000000001/Sakamoto-Days" class="line-clamp-1">Sakamoto Days</a></span></div>
      <div><strong>Year:</strong> <span>2020</span></div>
      <div><strong>Status:</strong> <span>Ongoing</span></div>
      <div><strong>Type:</strong> <span>Manga</span></div>
      <div><strong>Tag(s): </strong> <span>Action,</span> <span>Comedy</span></div>
    </section>
  </article>
  <article class="bg-base-300 flex gap-4 p-4">
    <a href="/series/01J76XY9000000000000000004/Adult-Series">
      <img src="https://temp.compsci88.com/cover/normal/01J76XY9000000000000000004.webp" />
      <div class="text-ellipsis">Mature Anthology</div>
    </a>
    <span>Manga</span>
    <span>Complete</span>
    <span>2021</span>
    <div><strong>Tag(s): </strong> <span>Adult</span></div>
  </article>
  <article class="bg-base-300 flex gap-4 p-4">
    <a href="/series/01J76XY9000000000000000005/Horror-Manhwa">
      <img src="https://temp.compsci88.com/cover/normal/01J76XY9000000000000000005.webp" />
      <div class="text-ellipsis">Nightmare Tower</div>
    </a>
    <span>Manhwa</span>
    <span>Ongoing</span>
    <span>2023</span>
    <div><strong>Tag(s): </strong> <span>Horror</span></div>
  </article>
  <article class="bg-base-300 flex gap-4 p-4">
    <a href="/series/01J76XY9000000000000000006/OEL-Comic">
      <img src="https://temp.compsci88.com/cover/normal/01J76XY9000000000000000006.webp" />
      <div class="text-ellipsis">TBATE</div>
    </a>
    <span>OEL</span>
    <span>Ongoing</span>
    <span>2018</span>
    <a href="/search?included_tag=Fantasy">Fantasy</a>
  </article>
  <button hx-get="/search/data?limit=32&offset=32">View More</button>
</section>
`;

const wcSampleSeriesHtml = `
<html>
  <body>
    <script>var u='/cdn-cgi/challenge-platform/scripts/jsd/main.js?ray=67890';</script>
    <section>
      <h1>Sakamoto Days</h1>
      <img src="https://temp.compsci88.com/cover/normal/01J76XY9000000000000000001.webp" alt="Sakamoto Days cover" />
      <ul>
        <li><strong>Author(s):</strong> <a href="/search?author=Yuto+Suzuki">Yuto Suzuki</a></li>
        <li><strong>Artist(s):</strong> <a href="/search?author=Yuto+Suzuki">Yuto Suzuki</a></li>
        <li><strong>Tags(s):</strong> <a href="/search?included_tag=Action">Action</a>, <a href="/search?included_tag=Comedy">Comedy</a>, <a href="/search?included_tag=Shounen">Shounen</a></li>
        <li><strong>Type:</strong> <a href="/search?included_type=Manga">Manga</a></li>
        <li><strong>Status:</strong> <a href="/search?included_status=Ongoing">Ongoing</a></li>
        <li><strong>Released:</strong> 2020</li>
        <li><strong>Official Translation:</strong> Yes</li>
        <li><strong>Adult Content:</strong> No</li>
        <li><strong>Description:</strong><p>Taro Sakamoto was the ultimate assassin, feared by villains and admired by hitmen.</p></li>
        <li><strong>Associated Name(s):</strong><ul><li>SAKAMOTO DAYS</li><li>サカモトデイズ</li></ul></li>
      </ul>
    </section>
  </body>
</html>
`;

const wcSampleFullChapterListHtml = `
<div>
  <div>
    <a href="https://weebcentral.com/chapters/01J76CH0000000000000000190">
      <span class="grow"><span>Vol. 20 Chapter 190</span></span>
      <time datetime="2026-11-24T12:00:00Z">Nov 24, 2026</time>
    </a>
  </div>
  <div>
    <a href="/chapters/01J76CH0000000000000000189">
      <span class="grow"><span>Chapter 189.5 - Extra</span></span>
      <time datetime="2026-11-17T12:00:00Z">Nov 17, 2026</time>
    </a>
  </div>
  <div>
    <a href="/chapters/01J76CH0000000000000000001">
      <span class="grow"><span>Chapter 1</span></span>
      <time datetime="invalid-date">Unknown</time>
    </a>
  </div>
</div>
`;

const wcSampleChapterImagesHtml = `
<section>
  <img src="/static/images/brand.png" />
  <img src="https://scans-hot.leanbox.us/manga/Sakamoto-Days/0190-001.png" />
  <img data-src="//scans-hot.leanbox.us/manga/Sakamoto-Days/0190-002.png" />
  <img src="HTTPS://scans-hot.leanbox.us/manga/Sakamoto-Days/0190-003.png" />
  <img src="javascript:alert(1)" />
</section>
`;

const wcSampleChapterImagesFreshHtml = `
<section>
  <img src="https://scans-hot.leanbox.us/manga/Sakamoto-Days/0190-001-fresh.png" />
  <img src="https://scans-hot.leanbox.us/manga/Sakamoto-Days/0190-002-fresh.png" />
</section>
`;

class MockWcNetworkClient {
  constructor(builder) {
    this.builder = builder;
  }

  async get(url, config = {}) {
    wcLastRequestedUrl = url;
    wcRecordedUrls.push(url);
    wcLastRequestHeaders = config?.headers ? { ...config.headers } : null;

    if (url.includes("/chapters/ch-cf-403/images")) {
      return {
        status: 403,
        headers: { "cf-mitigated": "challenge" },
        data: "Just a moment...",
      };
    }
    if (url.includes("/chapters/") && url.includes("/images")) {
      wcChapterImagesFetchCount++;
      return {
        status: 200,
        headers: { "content-type": "text/html" },
        data: wcUseFreshChapterImages
          ? wcSampleChapterImagesFreshHtml
          : wcSampleChapterImagesHtml,
      };
    }
    if (url.includes("/full-chapter-list")) {
      return {
        status: 200,
        headers: { "content-type": "text/html" },
        data: wcSampleFullChapterListHtml,
      };
    }
    if (url.includes("/series/")) {
      return {
        status: 200,
        headers: { "content-type": "text/html" },
        data: wcSampleSeriesHtml,
      };
    }
    if (url.includes("/hot-updates")) {
      return {
        status: 200,
        headers: { "content-type": "text/html" },
        data: wcSampleHotHtml,
      };
    }
    if (url.includes("/latest-updates/999")) {
      return {
        status: 200,
        headers: { "content-type": "text/html" },
        data: " ",
      };
    }
    if (url.includes("/latest-updates/")) {
      if (wcFailLatestOnce) {
        wcFailLatestOnce = false;
        return {
          status: 500,
          headers: {},
          data: "Upstream error",
        };
      }
      return {
        status: 200,
        headers: { "content-type": "text/html" },
        data: wcSampleLatestHtml,
      };
    }
    if (url.endsWith("/latest-updates")) {
      return {
        status: 307,
        headers: { location: "/404" },
        data: "",
      };
    }
    if (url.includes("/search/data")) {
      return {
        status: 200,
        headers: { "content-type": "text/html" },
        data: wcSampleSearchHtml,
      };
    }

    return {
      status: 404,
      headers: {},
      data: "",
    };
  }
}

const wcSandbox = {
  console: { log: () => {}, warn: () => {}, error: () => {}, info: () => {} },
  setTimeout,
  clearTimeout,
  NetworkClient: MockWcNetworkClient,
  ObjectStore: {
    get: async (key) => {
      wcObjectStoreQueryCount++;
      return wcMemoryStore.get(key) ?? null;
    },
    string: async (key) => {
      wcObjectStoreQueryCount++;
      const v = wcMemoryStore.get(key);
      return typeof v === "string" ? v : null;
    },
    boolean: async (key) => {
      wcObjectStoreQueryCount++;
      const v = wcMemoryStore.get(key);
      return typeof v === "boolean" ? v : null;
    },
    number: async (key) => {
      wcObjectStoreQueryCount++;
      const v = wcMemoryStore.get(key);
      return typeof v === "number" ? v : null;
    },
    stringArray: async (key) => {
      wcObjectStoreQueryCount++;
      const v = wcMemoryStore.get(key);
      return Array.isArray(v) ? v : null;
    },
    set: async (key, val) => wcMemoryStore.set(key, val),
    remove: async (key) => wcMemoryStore.delete(key),
  },
  CloudflareError: class CloudflareError extends Error {
    constructor(url) {
      super(`Cloudflare verification required for ${url}`);
      this.url = url;
    }
  },
  URL,
  encodeURI,
  decodeURI,
  encodeURIComponent,
  decodeURIComponent,
  Math,
  Date,
  JSON,
  Promise,
  Set,
  Map,
  WeakMap,
  Array,
  Object,
  Number,
  String,
  Boolean,
  RegExp,
  Error,
  TypeError,
  RangeError,
};

const wcContext = vm.createContext(wcSandbox);
vm.runInContext(wcBundleCode, wcContext);

const WcSourcePackage = wcContext.SourcePackage;
assert.ok(WcSourcePackage, "WeebCentral SourcePackage must be defined");

const wcMeta = WcSourcePackage.SourceMetadata;
SourceInfoSchema.parse(wcMeta);
assert.equal(wcMeta.id, "org.weebcentral");
assert.equal(wcMeta.name, "Weeb Central");
assert.equal(wcMeta.version, 1.2);
assert.equal(wcMeta.website, "https://weebcentral.com");
assert.equal(wcMeta.rating, 0);
assert.equal(wcMeta.minSupportedAppVersion, undefined);

const wcRunner = WcSourcePackage.bootstrap();
assert.ok(wcRunner, "WeebCentral bootstrap() must return a runner");
assert.equal(wcRunner.info.version, 1.2);
assert.equal(
  wcRunner.getChapterText,
  undefined,
  "WeebCentral graphic comic source must omit getChapterText()"
);

// Configuration invariants
const wcConfig = wcRunner.getConfiguration();
SourceConfigurationSchema.parse(wcConfig);
assert.equal(wcConfig.imageReferer, "https://weebcentral.com/");
assert.equal(wcConfig.cloudflareResolutionURL, "https://weebcentral.com");
assert.ok(!wcConfig.useClientForImageRequests);
assert.equal(wcConfig.standardHeaders?.Referer, "https://weebcentral.com/");
assert.equal(wcConfig.standardHeaders?.Origin, undefined);

// Preferences & browsing modes
const wcSettings = await wcRunner.getSettingsPage();
UIFormSchema.parse(wcSettings);
const wcPrefMenu = await wcRunner.getPreferenceMenu();
UIFormSchema.parse(wcPrefMenu);

const wcSettingsViewIds = (wcSettings?.sections ?? []).flatMap((s) =>
  (s?.views ?? []).map((v) => v?.id)
);
const wcPrefMenuViewIds = (wcPrefMenu?.sections ?? []).flatMap((s) =>
  (s?.views ?? []).map((v) => v?.id)
);
assert.ok(
  !wcSettingsViewIds.includes("chapter_cache_buffer"),
  "getSettingsPage() must not expose chapter_cache_buffer"
);
assert.ok(
  !wcPrefMenuViewIds.includes("chapter_cache_buffer"),
  "getPreferenceMenu() must not expose chapter_cache_buffer"
);
assert.equal(wcRunner.getChapterCacheBufferDurationMs, undefined);
assert.equal(WcSourcePackage.getChapterCacheBufferDurationMs, undefined);
assert.equal(wcRunner.api?.clearChapterPageCache, undefined);
assert.equal(wcRunner.api?.pageCache, undefined);
assert.equal(wcRunner.api?.chapterPageCache, undefined);
assert.ok(
  !wcBundleCode.includes("chapter_cache_buffer"),
  "Compiled org.weebcentral.stt bundle must not contain chapter_cache_buffer"
);
assert.ok(
  !wcBundleCode.includes("pageCache"),
  "Compiled org.weebcentral.stt bundle must not contain pageCache"
);
assert.ok(
  !wcBundleCode.includes("chapterPageCache"),
  "Compiled org.weebcentral.stt bundle must not contain chapterPageCache"
);
assert.ok(
  !wcBundleCode.includes("clearChapterPageCache"),
  "Compiled org.weebcentral.stt bundle must not contain clearChapterPageCache"
);

const imgReqDefault = await wcRunner.willRequestImage(
  "https://scans-hot.leanbox.us/manga/Sakamoto-Days/0190-001.png"
);
assert.equal(imgReqDefault.headers.Referer, "https://weebcentral.com/");
assert.equal(imgReqDefault.headers.Origin, undefined);
assert.ok(imgReqDefault.headers["User-Agent"].includes("Version/18.3"));

await wcRunner.onFormSubmitted("settings", {
  connection_browsing_mode: "strict_browser",
});
const imgReqStrict = await wcRunner.willRequestImage(
  "https://scans-hot.leanbox.us/manga/Sakamoto-Days/0190-001.png"
);
assert.equal(imgReqStrict.headers["Sec-Fetch-Dest"], "image");
assert.equal(imgReqStrict.headers.Referer, "https://weebcentral.com/");

await wcRunner.onFormSubmitted("settings", {
  connection_browsing_mode: "standard_native",
});
const imgReqNative = await wcRunner.willRequestImage(
  "https://scans-hot.leanbox.us/manga/Sakamoto-Days/0190-001.png"
);
assert.equal(imgReqNative.headers.Referer, "https://weebcentral.com/");
assert.equal(imgReqNative.headers["User-Agent"], undefined);

// Restore default browsing mode
await wcRunner.onFormSubmitted("settings", {
  connection_browsing_mode: "mobile_safari",
});

// Home page & Custom Feeds
const wcHome = await wcRunner.getHomePage();
HomePageSchema.parse(wcHome);
wcRecordedUrls.length = 0;
const wcHomePageRes = await wcRunner.getItemPage("home", 1);
ItemPageResponseSchema.parse(wcHomePageRes);
assert.equal(wcHomePageRes.sections.length, 5);
assert.equal(wcHomePageRes.sections[0].id, "hot_updates");
assert.equal(wcHomePageRes.sections[0].style, 8);
assert.equal(wcHomePageRes.sections[0].items[0].title, "Sakamoto Days");
assert.equal(wcHomePageRes.sections[0].items[0].subtitle, "Chapter 190");
assert.equal(wcHomePageRes.sections[1].id, "latest_updates");
assert.equal(wcHomePageRes.sections[1].items[0].title, "Kagurabachi");
assert.equal(wcHomePageRes.sections[1].items[0].subtitle, "Chapter 62");
assert.equal(wcHomePageRes.sections[2].id, "most_subscribed");
assert.equal(wcHomePageRes.sections[2].items[0].title, "Sakamoto Days");
assert.equal(wcHomePageRes.sections[3].id, "popular");
assert.equal(wcHomePageRes.sections[4].id, "recently_added");
assert.equal(
  wcHomePageRes.sections[0].items[1].coverImage,
  "https://weebcentral.com/uploads/slr.webp"
);
assert.ok(
  wcRecordedUrls.some((u) => u.endsWith("/latest-updates/1")),
  "Latest Updates page 1 must request /latest-updates/1"
);

// Partial failure tolerance on Discover page
wcFailLatestOnce = true;
const wcDegradedHome = await wcRunner.getItemPage("home", 1);
ItemPageResponseSchema.parse(wcDegradedHome);
assert.equal(wcDegradedHome.sections.length, 4);
assert.ok(!wcDegradedHome.sections.some((s) => s.id === "latest_updates"));

const wcFeeds = await wcRunner.getCustomFeeds();
assert.equal(wcFeeds.length, 6);
assert.deepEqual(
  Array.from(wcFeeds, (f) => f.id),
  [
    "discover",
    "hot_updates",
    "latest_updates",
    "popular",
    "recently_added",
    "most_subscribed",
  ]
);
for (const feed of wcFeeds) {
  SourceFeedSchema.parse(feed);
}

for (const feedKey of [
  "hot_updates",
  "latest_updates",
  "latest",
  "popular",
  "recently_added",
  "most_subscribed",
  "subscribers",
]) {
  const feedPage = await wcRunner.getItemList({ key: feedKey }, 1);
  PagedItemListSchema.parse(feedPage);
  assert.ok(feedPage.items.length > 0, `Feed ${feedKey} must return items`);
}

const wcLatestPage2 = await wcRunner.getItemList(
  { key: "latest_updates" },
  2
);
PagedItemListSchema.parse(wcLatestPage2);
assert.ok(wcLastRequestedUrl.includes("/latest-updates/2"));

const wcLatestPastEnd = await wcRunner.getItemList(
  { key: "latest_updates" },
  999
);
assert.equal(Array.isArray(wcLatestPastEnd.items), true);
assert.equal(wcLatestPastEnd.items.length, 0);
assert.equal(wcLatestPastEnd.isLastPage, true);

// Filters, Sorting & O(1) Preference Filtering
const wcFilters = await wcRunner.getSearchFilters();
assert.equal(wcFilters.length, 5);
for (const f of wcFilters) {
  SearchFilterSchema.parse(f);
}
const wcSortOpts = await wcRunner.getSortOptions();
SortOptionsSchema.parse(wcSortOpts);
assert.equal(wcSortOpts.disableOrdering, false);

// Default prefs: showAdult=false excludes Adult series
await wcRunner.onFormSubmitted("settings", {
  weebcentral_pref_show_adult: false,
  weebcentral_pref_excluded_tags: { include: ["Horror"], exclude: [] },
  weebcentral_pref_enabled_formats: {
    include: ["Manga", "Manhwa"],
    exclude: [],
  },
});

const wcSearchFiltered = await wcRunner.getSearchResults(
  {
    query: "sakamoto",
    sort: { key: "Popularity", ascending: false },
    filters: {
      status: "Completed",
      tags: { include: ["Action"], exclude: ["Harem"] },
    },
  },
  1
);
PagedItemListSchema.parse(wcSearchFiltered);
assert.ok(wcLastRequestedUrl.includes("/search/data?"));
assert.ok(wcLastRequestedUrl.includes("text=sakamoto"));
assert.ok(wcLastRequestedUrl.includes("sort=Popularity"));
assert.ok(wcLastRequestedUrl.includes("order=Descending"));
assert.ok(wcLastRequestedUrl.includes("included_status=Complete"));
assert.ok(wcLastRequestedUrl.includes("included_tag=Action"));
assert.ok(wcLastRequestedUrl.includes("excluded_tag=Harem"));
assert.ok(wcLastRequestedUrl.includes("excluded_tag=Horror"));
assert.equal(wcSearchFiltered.items.length, 1);
assert.equal(wcSearchFiltered.items[0].title, "Sakamoto Days");

// Deep linking, Content, Chapters & Fresh Chapter Page Fetches (No Cache Buffer)
assert.equal(
  wcRunner.canResolveUrl("https://weebcentral.com/series/01J76XY9000000000000000001/Sakamoto-Days"),
  true
);
assert.equal(
  wcRunner.canResolveUrl("https://example.com/series/123"),
  false
);

const wcContent = await wcRunner.resolveUrl(
  "https://weebcentral.com/series/01J76XY9000000000000000001/Sakamoto-Days"
);
ContentSchema.parse(wcContent);
assert.equal(wcContent.title, "Sakamoto Days");
assert.equal(wcContent.credits.length, 2);
assert.equal(wcContent.additionalDetails.Format, "Manga");
assert.equal(wcContent.additionalDetails.Status, "Ongoing");
assert.equal(wcContent.additionalDetails.Released, "2020");
assert.ok(wcContent.additionalTitles.includes("サカモトデイズ"));

const wcChapters = await wcRunner.getChapters("01J76XY9000000000000000001");
assert.equal(wcChapters.length, 3);
for (const ch of wcChapters) {
  ChapterSchema.parse(ch);
}
assert.equal(wcChapters[0].number, 190);
assert.equal(wcChapters[0].volume, 20);
assert.equal(wcChapters[1].number, 189.5);
assert.equal(wcChapters[2].date, undefined);

// Fresh chapter page fetch test (always fetches fresh, no pageCache)
wcChapterImagesFetchCount = 0;
wcUseFreshChapterImages = false;
const wcPages1 = await wcRunner.getChapterPages(
  "01J76XY9000000000000000001",
  "01J76CH0000000000000000190"
);
assert.equal(wcChapterImagesFetchCount, 1);
assert.equal(wcPages1.length, 3);
for (const p of wcPages1) {
  ChapterPageSchema.parse(p);
  assert.ok(p.url.startsWith("https://"));
}
assert.equal(
  wcPages1[1].url,
  "https://scans-hot.leanbox.us/manga/Sakamoto-Days/0190-002.png"
);
assert.equal(
  wcPages1[2].url,
  "https://scans-hot.leanbox.us/manga/Sakamoto-Days/0190-003.png"
);

// Mutate returned page and flip upstream fixture to verify immediate repeat fetch queries fresh data
wcPages1[0].url = "https://mutated.invalid/test.png";
wcUseFreshChapterImages = true;
const wcPages2 = await wcRunner.getChapterPages(
  "01J76XY9000000000000000001",
  "01J76CH0000000000000000190"
);
assert.equal(
  wcChapterImagesFetchCount,
  2,
  "Repeated getChapterPages() calls must always perform a fresh network fetch"
);
assert.equal(wcPages2.length, 2);
assert.equal(
  wcPages2[0].url,
  "https://scans-hot.leanbox.us/manga/Sakamoto-Days/0190-001-fresh.png"
);
assert.equal(
  wcPages2[1].url,
  "https://scans-hot.leanbox.us/manga/Sakamoto-Days/0190-002-fresh.png"
);
wcUseFreshChapterImages = false;

// Legacy chapter_cache_buffer submission must be ignored and not enable caching
await wcRunner.onFormSubmitted("settings", { chapter_cache_buffer: "15m" });
assert.equal(wcMemoryStore.has("chapter_cache_buffer"), false);
const wcPages3 = await wcRunner.getChapterPages(
  "01J76XY9000000000000000001",
  "01J76CH0000000000000000190"
);
const wcPages4 = await wcRunner.getChapterPages(
  "01J76XY9000000000000000001",
  "01J76CH0000000000000000190"
);
assert.equal(wcChapterImagesFetchCount, 4);
assert.equal(wcPages3.length, 3);
assert.equal(wcPages4.length, 3);
assert.equal(
  wcPages3[0].url,
  "https://scans-hot.leanbox.us/manga/Sakamoto-Days/0190-001.png"
);
assert.equal(
  wcPages4[0].url,
  "https://scans-hot.leanbox.us/manga/Sakamoto-Days/0190-001.png"
);

// Stale ObjectStore chapter_cache_buffer entry must not enable caching either
wcMemoryStore.set("chapter_cache_buffer", "15m");
wcRunner.invalidatePreferencesCache();
await wcRunner.getChapterPages(
  "01J76XY9000000000000000001",
  "01J76CH0000000000000000190"
);
await wcRunner.getChapterPages(
  "01J76XY9000000000000000001",
  "01J76CH0000000000000000190"
);
assert.equal(
  wcChapterImagesFetchCount,
  6,
  "Stale ObjectStore chapter_cache_buffer must not cache chapter pages"
);
wcMemoryStore.delete("chapter_cache_buffer");

// CloudflareError propagation check
await assert.rejects(
  async () => wcRunner.getChapterPages("01J76XY9000000000000000001", "ch-cf-403"),
  (err) => err instanceof wcContext.CloudflareError
);

// Preference memoization check (ObjectStore queried once per lifecycle)
wcRunner.invalidatePreferencesCache();
wcObjectStoreQueryCount = 0;
await wcRunner.getHomePage();
await wcRunner.getItemPage("home", 1);
const countAfterHome = wcObjectStoreQueryCount;
await wcRunner.getSearchResults({ query: "test" }, 1);
assert.equal(
  wcObjectStoreQueryCount,
  countAfterHome,
  "Preferences must remain memoized across requests without re-reading ObjectStore"
);

console.log("PASS: WeebCentral (org.weebcentral v1.2) verified in isolated JSC VM.");

// =========================================================================
// 8. Isolated JavaScriptCore Test Suite for MangaDotNet (org.mangadot v1.1)
// =========================================================================
console.log("\n=== Isolated JavaScriptCore Sandbox Test: MangaDotNet (Version 1.1) ===");

const mdSttPath = path.resolve("./dist/sources/org.mangadot.stt");
assert.ok(fs.existsSync(mdSttPath), `Bundle file not found at ${mdSttPath}`);
const mdBundleCode = fs.readFileSync(mdSttPath, "utf8");
const mdBundleSize = Buffer.byteLength(mdBundleCode, "utf8");
console.log(`Loaded org.mangadot.stt: ${mdBundleSize} bytes`);
assert.ok(mdBundleSize > 10000, `Expected non-trivial MangaDotNet bundle, got ${mdBundleSize} bytes`);

const mdMemoryStore = new Map();
let mdObjectStoreQueryCount = 0;
let mdLastRequestedUrl = "";
let mdLastRequestedParams = null;
let mdLastRequestHeaders = null;
let mdImagesFetchCount = 0;
let mdUseFreshUserImages = false;
let mdFailTopRatedSection = false;

const mdSampleItems = [
  {
    id: 47,
    title: "Overgeared",
    title_romanized: "Temppal",
    title_native: "템빨",
    photo: "/uploads/1796401960_e25753eb27b3.webp",
    genres: ["Action", "Adventure", "Fantasy"],
    status: "Ongoing",
    country_of_origin: "KR",
    chapter_count: 353,
    latest_chapter_number: 352,
    content_rating: "safe",
    is_adult: false,
    is_longstrip: true,
    avg_rating: 7.9,
  },
  {
    id: 118,
    title: "Solo Leveling",
    photo: "/uploads/cover_9494d20d2f1e108e.webp",
    genres: ["Action", "Fantasy"],
    status: "Completed",
    country_of_origin: "KR",
    chapter_count: 239,
    latest_chapter_number: 200,
    content_rating: "safe",
    is_adult: false,
    is_longstrip: true,
    avg_rating: 9.2,
  },
  {
    id: 9001,
    title: "Horror Nightmare",
    photo: "/uploads/horror.webp",
    genres: ["Horror", "Thriller"],
    status: "Ongoing",
    country_of_origin: "JP",
    chapter_count: 20,
    latest_chapter_number: 20,
    content_rating: "safe",
    is_adult: false,
    is_longstrip: false,
  },
  {
    id: 9002,
    title: "Adult Erotica Title",
    photo: "/uploads/adult.webp",
    genres: ["Romance", "Smut"],
    status: "Ongoing",
    country_of_origin: "JP",
    chapter_count: 10,
    latest_chapter_number: 10,
    content_rating: "pornographic",
    is_adult: true,
    is_longstrip: false,
  },
  {
    id: 9003,
    title: "Chinese Cultivation Saga",
    photo: "/uploads/cn.webp",
    genres: ["Action", "Martial Arts"],
    status: "Ongoing",
    country_of_origin: "CN",
    chapter_count: 150,
    latest_chapter_number: 150,
    content_rating: "safe",
    is_adult: false,
    is_longstrip: true,
  },
];

class MockMdNetworkClient {
  constructor(builder) {
    this.builder = builder;
  }

  async get(url, config = {}) {
    mdLastRequestedUrl = url;
    mdLastRequestedParams = config?.params ? { ...config.params } : null;
    mdLastRequestHeaders = config?.headers ? { ...config.headers } : null;

    if (url.includes("/api/uploads/999403/images")) {
      return {
        status: 403,
        headers: { "cf-mitigated": "challenge" },
        data: "Just a moment...",
      };
    }

    if (url.includes("/api/uploads/1384214/images")) {
      mdImagesFetchCount++;
      const images = mdUseFreshUserImages
        ? [
            { url: "/chapters/manga_47/user_3764/001-fresh.webp", w: 940, h: 1843 },
            { url: "https://mangadot.net/chapters/manga_47/user_3764/002-fresh.webp", w: 940, h: 1843 },
          ]
        : [
            { url: "/chapters/manga_47/user_3764/001.webp", w: 940, h: 1843 },
            { url: "https://mangadot.net/chapters/manga_47/user_3764/002.webp", w: 940, h: 1843 },
            { url: "javascript:alert(1)" },
            { url: "" },
          ];
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        data: JSON.stringify({
          chapter: { id: 1384214, manga_id: 47, chapter_number: "0.00" },
          images,
        }),
      };
    }

    if (url.includes("/api/chapters/777001/images")) {
      mdImagesFetchCount++;
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        data: JSON.stringify({
          chapter: { id: 777001, manga_id: 47, chapter_number: "1.00" },
          images: [
            { url: "/chapters/manga_47/scraper_777001/001.webp", w: 800, h: 1200 },
            { url: "//mangadot.net/chapters/manga_47/scraper_777001/002.webp", w: 800, h: 1200 },
          ],
        }),
      };
    }

    if (url.includes("/api/manga/47/chapters/list")) {
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        data: JSON.stringify([
          {
            id: 1384214,
            chapter_number: 1,
            volume_number: 1,
            chapter_title: "Episode 1 (Tapas)",
            language: "en",
            groups: [{ id: 16168, name: "Tapas", slug: "tapas" }],
            date_added: "2026-12-11 14:47:54.515967+00",
            page_count: 62,
            source: "user",
          },
          {
            id: 3264199,
            chapter_number: 1,
            volume_number: null,
            chapter_title: "Chapter 1 (Other)",
            language: "en",
            group_name: "Random Group",
            date_added: "2026-12-10 10:00:00+00",
            page_count: 50,
            source: "user",
          },
          {
            id: 777001,
            chapter_number: 2,
            volume_number: null,
            chapter_title: "Chapter 2 (Scraper)",
            language: "en",
            scanlator_name: "Mirror Scan",
            date_added: "2026-12-11 16:00:00+00",
            page_count: 40,
            source: "scraper",
          },
        ]),
      };
    }

    if (url.includes("/api/manga/47")) {
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        data: JSON.stringify({
          manga: {
            id: 47,
            title: "Overgeared",
            title_romanized: "Temppal",
            title_native: "템빨",
            description: "Shin Youngwoo plays Satisfy as Grid.",
            alt_titles: ["Grid's Item Peak", "Temppal"],
            genres: ["Action", "Adventure", "Fantasy"],
            tags: [
              {
                category: "Activities",
                is_adult: false,
                tags: [
                  { name: "Swordplay", weight: "defining", is_adult: false },
                  { name: "VRMMO", weight: "core", is_adult: false },
                ],
              },
            ],
            status: "Ongoing",
            photo: "/uploads/1796401960_e25753eb27b3.webp",
            country_of_origin: "KR",
            year: 2020,
            content_rating: "safe",
            is_adult: false,
            is_longstrip: true,
            avg_rating: 7.9,
            authors: '["LEE Dong Wook/ PARK Saenal"]',
            artists: '["REDICE Studio"]',
          },
        }),
      };
    }

    if (url.includes("/api/manga/section/")) {
      if (url.includes("top-rated") && mdFailTopRatedSection) {
        return {
          status: 500,
          headers: { "content-type": "application/json" },
          data: JSON.stringify({ error: "Simulated section outage" }),
        };
      }
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        data: JSON.stringify({
          manga_list: mdSampleItems,
          pagination: {
            current_page: Number(config?.params?.page ?? 1),
            total_pages: 5,
            total_manga: 100,
            per_page: 21,
            next_cursor: "cursor-next",
          },
        }),
      };
    }

    if (url.includes("/api/search")) {
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        data: JSON.stringify({
          manga_list: mdSampleItems,
          pagination: {
            current_page: Number(config?.params?.page ?? 1),
            total_pages: 3,
            total_results: 60,
            per_page: 28,
            next_cursor: "search-cursor-2",
          },
          query: config?.params?.search ?? "",
          search_engine: "elasticsearch",
        }),
      };
    }

    return {
      status: 404,
      headers: {},
      data: "",
    };
  }
}

const mdSandbox = {
  console: { log: () => {}, warn: () => {}, error: () => {}, info: () => {} },
  setTimeout,
  clearTimeout,
  NetworkClient: MockMdNetworkClient,
  ObjectStore: {
    get: async (key) => {
      mdObjectStoreQueryCount++;
      return mdMemoryStore.get(key) ?? null;
    },
    string: async (key) => {
      mdObjectStoreQueryCount++;
      const v = mdMemoryStore.get(key);
      return typeof v === "string" ? v : null;
    },
    boolean: async (key) => {
      mdObjectStoreQueryCount++;
      const v = mdMemoryStore.get(key);
      return typeof v === "boolean" ? v : null;
    },
    number: async (key) => {
      mdObjectStoreQueryCount++;
      const v = mdMemoryStore.get(key);
      return typeof v === "number" ? v : null;
    },
    stringArray: async (key) => {
      mdObjectStoreQueryCount++;
      const v = mdMemoryStore.get(key);
      return Array.isArray(v) ? v : null;
    },
    set: async (key, val) => mdMemoryStore.set(key, val),
    remove: async (key) => mdMemoryStore.delete(key),
  },
  CloudflareError: class CloudflareError extends Error {
    constructor(url) {
      super(`Cloudflare verification required for ${url}`);
      this.url = url;
    }
  },
  URL,
  encodeURI,
  decodeURI,
  encodeURIComponent,
  decodeURIComponent,
  Math,
  Date,
  JSON,
  Promise,
  Set,
  Map,
  WeakMap,
  Array,
  Object,
  Number,
  String,
  Boolean,
  RegExp,
  Error,
  TypeError,
  RangeError,
};

const mdContext = vm.createContext(mdSandbox);
vm.runInContext(mdBundleCode, mdContext);

const MdSourcePackage = mdContext.SourcePackage;
assert.ok(MdSourcePackage, "MangaDotNet SourcePackage must be defined");

const mdMeta = MdSourcePackage.SourceMetadata;
SourceInfoSchema.parse(mdMeta);
assert.equal(mdMeta.id, "org.mangadot");
assert.equal(mdMeta.name, "MangaDotNet");
assert.equal(mdMeta.version, 1.1);
assert.equal(mdMeta.website, "https://mangadot.net");
assert.equal(mdMeta.rating, 0);
assert.equal(mdMeta.minSupportedAppVersion, undefined);

const mdRunner = MdSourcePackage.bootstrap();
assert.ok(mdRunner, "MangaDotNet bootstrap() must return a runner");
assert.equal(mdRunner.info.version, 1.1);
assert.equal(
  mdRunner.getChapterText,
  undefined,
  "MangaDotNet graphic comic source must omit getChapterText()"
);

// Configuration invariants
const mdConfig = mdRunner.getConfiguration();
SourceConfigurationSchema.parse(mdConfig);
assert.equal(mdConfig.imageReferer, "https://mangadot.net/");
assert.equal(mdConfig.cloudflareResolutionURL, "https://mangadot.net");
assert.ok(!mdConfig.useClientForImageRequests);
assert.equal(mdConfig.standardHeaders?.Referer, "https://mangadot.net/");
assert.equal(mdConfig.standardHeaders?.Origin, undefined);

// Preferences & browsing modes
const mdSettings = await mdRunner.getSettingsPage();
UIFormSchema.parse(mdSettings);
const mdPrefMenu = await mdRunner.getPreferenceMenu();
UIFormSchema.parse(mdPrefMenu);

const mdSettingsViewIds = (mdSettings?.sections ?? []).flatMap((s) =>
  (s?.views ?? []).map((v) => v?.id)
);
const mdPrefMenuViewIds = (mdPrefMenu?.sections ?? []).flatMap((s) =>
  (s?.views ?? []).map((v) => v?.id)
);
assert.ok(
  !mdSettingsViewIds.includes("chapter_cache_buffer"),
  "getSettingsPage() must not expose chapter_cache_buffer"
);
assert.ok(
  !mdPrefMenuViewIds.includes("chapter_cache_buffer"),
  "getPreferenceMenu() must not expose chapter_cache_buffer"
);
assert.equal(mdRunner.getChapterCacheBufferDurationMs, undefined);
assert.equal(MdSourcePackage.getChapterCacheBufferDurationMs, undefined);
assert.equal(mdRunner.api?.chapterPageCache, undefined);
assert.equal(mdRunner.api?.pageCache, undefined);
assert.ok(
  !mdBundleCode.includes("chapter_cache_buffer"),
  "Compiled org.mangadot.stt bundle must not contain chapter_cache_buffer"
);
assert.ok(
  !mdBundleCode.includes("chapterPageCache"),
  "Compiled org.mangadot.stt bundle must not contain chapterPageCache"
);
assert.ok(
  !mdBundleCode.includes("pageCache"),
  "Compiled org.mangadot.stt bundle must not contain pageCache"
);

const mdImgReqDefault = await mdRunner.willRequestImage(
  "https://mangadot.net/chapters/manga_47/user_3764/001.webp"
);
assert.equal(mdImgReqDefault.headers.Referer, "https://mangadot.net/");
assert.equal(mdImgReqDefault.headers.Origin, undefined);
assert.ok(mdImgReqDefault.headers["User-Agent"].includes("Version/18.3"));

await mdRunner.onFormSubmitted("settings", {
  connection_browsing_mode: "strict_browser",
});
const mdImgReqStrict = await mdRunner.willRequestImage(
  "https://mangadot.net/chapters/manga_47/user_3764/001.webp"
);
assert.equal(mdImgReqStrict.headers["Sec-Fetch-Dest"], "image");
assert.equal(mdImgReqStrict.headers.Referer, "https://mangadot.net/");

await mdRunner.onFormSubmitted("settings", {
  connection_browsing_mode: "standard_native",
});
const mdImgReqNative = await mdRunner.willRequestImage(
  "https://mangadot.net/chapters/manga_47/user_3764/001.webp"
);
assert.equal(mdImgReqNative.headers.Referer, "https://mangadot.net/");
assert.equal(mdImgReqNative.headers["User-Agent"], undefined);

// Restore default browsing mode
await mdRunner.onFormSubmitted("settings", {
  connection_browsing_mode: "mobile_safari",
});

// Home page & fault-isolated Promise.allSettled shelves
const mdHome = await mdRunner.getHomePage();
HomePageSchema.parse(mdHome);
mdFailTopRatedSection = true;
const mdHomePageRes = await mdRunner.getItemPage("home", 1);
ItemPageResponseSchema.parse(mdHomePageRes);
assert.equal(
  mdHomePageRes.sections.length,
  3,
  "Failed top_rated shelf must be omitted without breaking Discover"
);
assert.equal(mdHomePageRes.sections[0].id, "most_tracked");
assert.equal(mdHomePageRes.sections[1].id, "latest_updates");
assert.equal(mdHomePageRes.sections[2].id, "recently_added");
assert.equal(
  mdHomePageRes.sections[0].items[0].coverImage,
  "https://mangadot.net/uploads/1796401960_e25753eb27b3.webp"
);
mdFailTopRatedSection = false;

const mdHomePageFull = await mdRunner.getItemPage("home", 1);
assert.equal(mdHomePageFull.sections.length, 4);

const mdFeeds = await mdRunner.getCustomFeeds();
assert.ok(mdFeeds.length >= 5);
for (const feed of mdFeeds) {
  SourceFeedSchema.parse(feed);
}

const mdLatestPage2 = await mdRunner.getItemList({ key: "latest_updates" }, 2);
PagedItemListSchema.parse(mdLatestPage2);
assert.ok(mdLastRequestedUrl.includes("/api/manga/section/latest-updates"));
assert.equal(mdLastRequestedParams?.page, 2);

// Filters, Sorting & O(1) Preference Filtering
const mdFilters = await mdRunner.getSearchFilters();
assert.equal(mdFilters.length, 6);
for (const f of mdFilters) {
  SearchFilterSchema.parse(f);
}
const mdSortOpts = await mdRunner.getSortOptions();
SortOptionsSchema.parse(mdSortOpts);
assert.equal(mdSortOpts.disableOrdering, false);

await mdRunner.onFormSubmitted("settings", {
  mangadot_pref_content_ratings: { include: ["safe", "suggestive"], exclude: [] },
  mangadot_pref_excluded_genres: { include: ["Horror"], exclude: [] },
  mangadot_pref_enabled_formats: {
    include: ["Manga", "Manhwa"],
    exclude: [],
  },
});

const mdSearchFiltered = await mdRunner.getSearchResults(
  {
    query: "overgeared",
    sort: { key: "tracked", ascending: false },
    filters: {
      status: "Ongoing",
      origin: "KR",
      longstrip: true,
      genres: { include: ["Action"], exclude: ["Harem"] },
      tags: { include: ["Swordplay"], exclude: ["Gore"] },
    },
  },
  1
);
PagedItemListSchema.parse(mdSearchFiltered);
assert.ok(mdLastRequestedUrl.includes("/api/search"));
assert.equal(mdLastRequestedParams?.search, "overgeared");
assert.equal(mdLastRequestedParams?.sortBy, "tracked");
assert.equal(mdLastRequestedParams?.sortOrder, "desc");
assert.equal(mdLastRequestedParams?.status, "Ongoing");
assert.equal(mdLastRequestedParams?.origin, "KR");
assert.equal(mdLastRequestedParams?.format, "longstrip");
assert.ok(String(mdLastRequestedParams?.genres).includes("Action"));
assert.ok(String(mdLastRequestedParams?.genres).includes("-Horror"));
assert.ok(String(mdLastRequestedParams?.tags).includes("Swordplay"));
assert.equal(mdLastRequestedParams?.hide_adult, "1");
assert.equal(
  mdSearchFiltered.items.length,
  2,
  "O(1) client-side filtering must keep only safe KR items without Horror"
);
assert.equal(mdSearchFiltered.items[0].title, "Overgeared");

// Deep linking, Content, Chapters & Fresh Chapter Page Fetches (No Cache Buffer)
assert.equal(mdRunner.canResolveUrl("https://mangadot.net/manga/47"), true);
assert.equal(mdRunner.canResolveUrl("https://mangadot.net/series/47/overgeared"), true);
assert.equal(mdRunner.canResolveUrl("https://en.mangadot.net/manga/47"), true);
assert.equal(mdRunner.canResolveUrl("https://example.com/manga/47"), false);

const mdContent = await mdRunner.resolveUrl("https://mangadot.net/series/47/overgeared");
ContentSchema.parse(mdContent);
assert.equal(mdContent.webUrl, "https://mangadot.net/manga/47");
assert.equal(mdContent.title, "Overgeared");
assert.equal(mdContent.credits.length, 2);
assert.equal(mdContent.credits[0].name, "LEE Dong Wook/ PARK Saenal");
assert.equal(mdContent.credits[1].name, "REDICE Studio");
assert.equal(mdContent.additionalDetails.Format, "Manhwa");
assert.equal(mdContent.additionalDetails.Status, "Ongoing");
assert.equal(mdContent.additionalDetails.Released, "2020");
assert.ok(mdContent.additionalTitles.includes("Temppal"));
assert.ok(mdContent.additionalTitles.includes("템빨"));

// Chapters with PostgreSQL timestamp parsing & scanlator whitelist prioritization
await mdRunner.onFormSubmitted("settings", {
  mangadot_pref_deduplicate_chapters: true,
  mangadot_pref_scanlator_whitelist: "Tapas, Asura",
});
const mdChapters = await mdRunner.getChapters("47");
assert.equal(mdChapters.length, 2);
for (const ch of mdChapters) {
  ChapterSchema.parse(ch);
}
assert.equal(mdChapters[0].id, "scraper:777001");
assert.equal(mdChapters[0].number, 2);
assert.ok(mdChapters[0].date instanceof Date);
assert.equal(mdChapters[1].id, "user:1384214");
assert.equal(mdChapters[1].number, 1);
assert.equal(mdChapters[1].volume, 1);

// Fresh chapter page fetches (no chapter page cache) & dual source (user: vs scraper:) endpoints
mdImagesFetchCount = 0;
mdUseFreshUserImages = false;
const mdPages1 = await mdRunner.getChapterPages("47", "user:1384214");
assert.equal(mdImagesFetchCount, 1);
assert.equal(mdPages1.length, 2);
for (const p of mdPages1) {
  ChapterPageSchema.parse(p);
  assert.ok(p.url.startsWith("https://"));
}
assert.equal(
  mdPages1[0].url,
  "https://mangadot.net/chapters/manga_47/user_3764/001.webp"
);

// Immediate repeat fetch must query fresh data instead of replaying a cached page list
mdUseFreshUserImages = true;
const mdPages2 = await mdRunner.getChapterPages("47", "user:1384214");
assert.equal(
  mdImagesFetchCount,
  2,
  "Repeated getChapterPages() calls must always perform a fresh network fetch"
);
assert.equal(mdPages2.length, 2);
assert.equal(
  mdPages2[0].url,
  "https://mangadot.net/chapters/manga_47/user_3764/001-fresh.webp"
);
assert.equal(
  mdPages2[1].url,
  "https://mangadot.net/chapters/manga_47/user_3764/002-fresh.webp"
);
mdUseFreshUserImages = false;

// Legacy chapter_cache_buffer submission must be ignored and not enable caching
await mdRunner.onFormSubmitted("settings", { chapter_cache_buffer: "15m" });
assert.equal(mdMemoryStore.has("chapter_cache_buffer"), false);
const mdPages3 = await mdRunner.getChapterPages("47", "user:1384214");
assert.equal(mdImagesFetchCount, 3);
assert.equal(
  mdPages3[0].url,
  "https://mangadot.net/chapters/manga_47/user_3764/001.webp"
);

// Scraper chapter route must also always fetch fresh
const mdScraperPages1 = await mdRunner.getChapterPages("47", "scraper:777001");
assert.equal(mdImagesFetchCount, 4);
assert.equal(mdScraperPages1.length, 2);
assert.equal(
  mdScraperPages1[1].url,
  "https://mangadot.net/chapters/manga_47/scraper_777001/002.webp"
);
const mdScraperPages2 = await mdRunner.getChapterPages("47", "scraper:777001");
assert.equal(mdImagesFetchCount, 5);
assert.equal(mdScraperPages2.length, 2);

// CloudflareError propagation check
await assert.rejects(
  async () => mdRunner.getChapterPages("47", "user:999403"),
  (err) => err instanceof mdContext.CloudflareError
);

// Preference memoization check (ObjectStore queried once per lifecycle)
mdRunner.invalidatePreferencesCache();
mdObjectStoreQueryCount = 0;
await mdRunner.getHomePage();
await mdRunner.getItemPage("home", 1);
const mdCountAfterHome = mdObjectStoreQueryCount;
await mdRunner.getSearchResults({ query: "test" }, 1);
assert.equal(
  mdObjectStoreQueryCount,
  mdCountAfterHome,
  "Preferences must remain memoized across requests without re-reading ObjectStore"
);

console.log("PASS: MangaDotNet (org.mangadot v1.1) verified in isolated JSC VM.");

console.log("=== ALL ISOLATED JAVASCRIPTCORE TESTS PASSED ===");

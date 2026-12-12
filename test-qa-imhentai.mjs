import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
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
  SourceConfigurationSchema,
  SourceFeedSchema,
  SourceInfoSchema,
  UIFormSchema,
} from "./node_modules/@suwatte/toolchain/dist/validate/index.js";

console.log("=== IMHentai QA Automated Sandboxed Validation Loop (v2.0) ===");

// 1. Read the compiled production bundle for IMHentai
const sttPath = path.resolve("./dist/sources/org.imhentai.stt");
assert.ok(fs.existsSync(sttPath), `Bundle file not found at ${sttPath}`);
const bundleCode = fs.readFileSync(sttPath, "utf8");
const bundleSize = Buffer.byteLength(bundleCode, "utf8");
console.log(`Loaded org.imhentai.stt: ${bundleSize} bytes`);
assert.ok(
  bundleSize > 50000,
  `Bundle size should be > 50KB, got ${bundleSize} bytes`
);

// 2. Execution Safety & Zero E-Hentai Bridge Checks
const forbiddenPatterns = [
  /\bprocess\.env\b/,
  /\bprocess\.exit\b/,
  /\bprocess\.cwd\b/,
  /\bBuffer\.from\b/,
  /\bBuffer\.alloc\b/,
  /\bfs\.readFileSync\b/,
  /\bpath\.resolve\b/,
  /e-hentai/i,
  /ehentai/i,
  /exhentai/i,
  /toplist\.php/i,
  /\bgdata\b/i,
  /hentaiathome/i,
  /page_buffer_depth/i,
];
for (const pattern of forbiddenPatterns) {
  assert.ok(
    !pattern.test(bundleCode),
    `Bundle must not contain Node globals or E-Hentai bridge code: ${pattern}`
  );
}
console.log(
  "PASS: Execution safety verified (zero Node globals and zero E-Hentai bridge references)."
);

// 3. Isolated JavaScriptCore Sandbox Environment Setup
let imObjectStoreQueryCount = 0;
const imMemoryStore = new Map();
let imGalleryFetchCount = 0;
let imLastRequestedUrl = "";
const imRequestedUrls = [];

const sampleListingHtml = `
<!DOCTYPE html>
<html>
<head><title>IMHentai Listing</title></head>
<body>
  <div class="ranking_list">
    <div class="thumb">
      <div class="thumb_cat"><a href="/category/doujinshi/">Doujinshi</a></div>
      <div class="inner_thumb">
        <a href="/gallery/999999/"><img src="https://m1.imhentai.xxx/001/999999/thumb.jpg" /></a>
      </div>
      <div class="caption"><a href="/gallery/999999/">Sidebar Ranking Polluter [English]</a></div>
    </div>
  </div>

  <div class="results_info">Results: 1,240</div>
  <div class="row">
    <div class="thumb" data-tags="blue archive,summer,swimsuit,big breasts">
      <div class="thumb_cat"><a href="/category/doujinshi/">Doujinshi</a></div>
      <img class="flag" src="/images/flags/en.png" alt="flag" />
      <div class="inner_thumb">
        <a href="/gallery/123456/">
          <img class="lazy" data-cfsrc="https://m2.imhentai.xxx/007/5uqtji3sho/thumb.webp" data-src="https://m2.imhentai.xxx/007/5uqtji3sho/old.jpg" src="https://imhentai.xxx/assets/images/blank.gif" alt="Sample Doujin" />
        </a>
      </div>
      <div class="caption">
        <a href="/gallery/123456/">[Circle Alpha &amp; Artist Beta] Blue Archive &amp;quot;Summer Special&amp;quot; &amp;#039;26 [English]</a>
      </div>
      <div class="subtitle">[サークルアルファ] ブルーアーカイブ夏コミ新刊</div>
      <a class="lang_tag" href="/language/english/">English</a>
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
      <a class="lang_tag" href="/language/english/">English</a>
    </div>

    <div class="thumb" data-tags="yaoi,male only,big breasts">
      <div class="thumb_cat"><a href="/category/doujinshi/">Doujinshi</a></div>
      <div class="inner_thumb">
        <a href="/gallery/345678/">
          <img class="lazy" data-src="https://m1.imhentai.xxx/003/345678/thumb.jpg" src="about:blank" />
        </a>
      </div>
      <div class="caption">
        <a href="/gallery/345678/">[Yaoi Studio] Male Only Story [English]</a>
      </div>
      <a href="/language/english/">English</a>
    </div>

    <div class="thumb" data-tags="speechless,full color">
      <div class="thumb_cat"><a href="/category/artist-cg/">Artist CG</a></div>
      <div class="inner_thumb">
        <a href="/gallery/456789/">
          <img class="lazy" data-original="https://m3.imhentai.xxx/004/456789/thumb.png" src="/images/blank.gif" />
        </a>
      </div>
      <div class="caption">
        <a href="/gallery/456789/">[SilentArtist] Textless Artbook [Speechless]</a>
      </div>
      <a href="/language/speechless/">Speechless</a>
    </div>

    <div class="thumb" data-tags="japanese,raw,sole female">
      <div class="thumb_cat"><a href="/category/doujinshi/">Doujinshi</a></div>
      <div class="inner_thumb">
        <a href="/gallery/678901/">
          <img class="lazy" data-src="https://m2.imhentai.xxx/006/678901/thumb.jpg" />
        </a>
      </div>
      <div class="caption">
        <a href="/gallery/678901/">[Original] Raw Untranslated Japanese Gallery [Japanese]</a>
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

const filteredOutMidPageHtml = `
<!DOCTYPE html>
<html>
<body>
  <div class="row">
    <div class="thumb" data-tags="yaoi,japanese">
      <div class="thumb_cat"><a href="/category/doujinshi/">Doujinshi</a></div>
      <div class="inner_thumb">
        <a href="/gallery/888001/"><img src="https://m1.imhentai.xxx/001/888001/thumb.jpg" /></a>
      </div>
      <div class="caption"><a href="/gallery/888001/">[Circle] Filtered Out Entry [Japanese]</a></div>
      <a href="/language/japanese/">Japanese</a>
    </div>
  </div>
  <ul class="pagination">
    <li><a class="next" href="?page=3">Next</a></li>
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
      <h1>[Circle Alpha (Artist Beta)] Blue Archive Summer Special &amp; More [English]</h1>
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
        <li class="posted">Posted: 3 days ago</li>
      </ul>
      <div class="gallery_stats">
        <button id="like_btn"><span class="badge">90</span></button>
        <button id="dislike_btn"><span class="badge">10</span></button>
        <button id="fav_btn"><span class="badge">420</span></button>
      </div>
    </div>
  </div>
  <div id="thumbnail-container">
    <div class="gthumb">
      <img class="lazy" data-src="https://m2.imhentai.xxx/007/5uqtji3sho/1t.jpg" src="https://imhentai.xxx/assets/images/blank.gif" />
    </div>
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
      <div class="thumb_cat"><a href="/category/doujinshi/">Doujinshi</a></div>
    </div>
  </div>
  <input type="hidden" id="gallery_id" value="123456" />
  <input type="hidden" id="load_dir" value="007/5uqtji3sho" />
  <input type="hidden" id="load_id" value="2" />
  <input type="hidden" id="load_pages" value="4" />
  <script type="text/javascript">
    var g_th = $.parseJSON('{"1":"j,1280,1810","2":"p,1280,1810","3":"w,1280,1810","4":"a,1280,1810"}');
  </script>
</body>
</html>
`;

const sampleVerticalDetailHtml = `
<!DOCTYPE html>
<html>
<body>
  <div id="cover"><img data-src="https://m5.imhentai.xxx/012/abc123/cover.jpg" /></div>
  <div class="right_details">
    <h1>Vertical Webtoon Sample [English]</h1>
    <ul class="galleries_info">
      <li><span class="tags_text">Tags:</span><a class="tag" href="/tag/webtoon/">webtoon</a></li>
      <li><span class="tags_text">Category:</span><a class="tag" href="/category/artist-cg/">artist cg</a></li>
      <li><span class="tags_text">Languages:</span><a class="tag" href="/language/english/">english</a></li>
    </ul>
  </div>
  <input type="hidden" id="gallery_id" value="700000" />
  <input type="hidden" id="load_server" value="5" />
  <input type="hidden" id="load_dir" value="012" />
  <input type="hidden" id="load_id" value="abc123" />
  <input type="hidden" id="load_pages" value="2" />
  <script>var g_th = $.parseJSON('{"1":"g,800,3200","2":"b,800,3200"}');</script>
</body>
</html>
`;

class MockImHentaiNetworkClient {
  constructor(builder) {
    this.builder = builder;
  }

  async get(url, _config = {}) {
    if (url.includes("e-hentai.org") || url.includes("exhentai.org")) {
      throw new Error(`Forbidden E-Hentai network call attempted: ${url}`);
    }
    imLastRequestedUrl = url;
    imRequestedUrls.push(url);

    if (url.includes("/gallery/700000/")) {
      imGalleryFetchCount++;
      return {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
        data: sampleVerticalDetailHtml,
      };
    }
    if (url.includes("/gallery/") || url.includes("/random/")) {
      imGalleryFetchCount++;
      return {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
        data: sampleGalleryDetailHtml,
      };
    }
    if (url.includes("filteredmidpage")) {
      return {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
        data: filteredOutMidPageHtml,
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
vm.runInContext(bundleCode, imJscContext);

const ImSourcePackage = imJscContext.SourcePackage;
assert.ok(
  ImSourcePackage,
  "SourcePackage must be defined after evaluating org.imhentai.stt"
);

// 4. Verify Single-Source Identity & Bootstrap (v2.0, No Split Variants)
const imMetadata = ImSourcePackage.SourceMetadata;
assert.equal(imMetadata.id, "org.imhentai");
assert.equal(imMetadata.name, "IMHentai");
assert.equal(imMetadata.version, 2.0, "IMHentai version must be numeric 2.0");
assert.equal(imMetadata.website, "https://imhentai.xxx");
assert.equal(imMetadata.rating, 2);
assert.equal(imMetadata.thumbnail, "imhentai.png");
assert.equal(
  JSON.stringify(imMetadata.languages),
  JSON.stringify(["en", "ja", "es", "fr", "ko", "de", "ru"])
);
assert.equal(imMetadata.minSupportedAppVersion, undefined);
assert.equal(
  ImSourcePackage.Target?.variants,
  undefined,
  "Must NOT split into per-language SourceVariants"
);
SourceInfoSchema.parse({
  ...imMetadata,
  thumbnail: `https://imhentai.xxx/assets/${imMetadata.thumbnail}`,
});

const imRunner = ImSourcePackage.bootstrap();
assert.ok(imRunner);
assert.equal(imRunner.info.version, 2.0);
console.log("PASS: Single-source IMHentai v2.0 metadata & bootstrap verified.");

// 5. Configuration Validation
const imConfig = imRunner.getConfiguration();
SourceConfigurationSchema.parse(imConfig);
assert.equal(imConfig.imageReferer, "https://imhentai.xxx/");
assert.equal(imConfig.useClientForImageRequests, undefined);
assert.equal(imConfig.standardHeaders?.Referer, "https://imhentai.xxx/");
assert.equal(imConfig.standardHeaders?.Origin, undefined);
console.log("PASS: getConfiguration() adheres to schema specifications.");

// 6. Settings Form (Language Selector, Hidden Tags, Excluded Categories, Title Display)
const imPrefMenu = await imRunner.getPreferenceMenu();
const imSettingsPage = await imRunner.getSettingsPage();
UIFormSchema.parse(imPrefMenu);
UIFormSchema.parse(imSettingsPage);
assert.equal(imPrefMenu.sections.length, 4, "Settings form must have 4 sections");
const langPicker = imPrefMenu.sections[0].views[0].picker.props;
assert.equal(langPicker.id, "pref_language");
assert.equal(langPicker.defaultValue, "english");
assert.equal(langPicker.options.length, 9);
assert.equal(langPicker.options[0].id, "english");
assert.equal(langPicker.options[1].id, "all");
assert.equal(langPicker.options[8].id, "speechless");

assert.equal(imPrefMenu.sections[1].views[0].textfield.props.id, "pref_hidden_tags");
assert.equal(
  imPrefMenu.sections[2].views[0].select.props.id,
  "pref_excluded_categories"
);
assert.equal(
  imPrefMenu.sections[2].views[0].select.props.options.length,
  6
);
assert.equal(
  imPrefMenu.sections[3].views[0].picker.props.id,
  "pref_title_display"
);
assert.equal(
  imPrefMenu.sections[3].views[0].picker.props.defaultValue,
  "full"
);
console.log("PASS: Settings UI form v2.0 preferences verified.");

// 7. Custom Feeds & 4-Shelf Discover Home Page
const imFeeds = await imRunner.getCustomFeeds();
assert.equal(imFeeds.length, 5, "Expected 5 native browse feeds");
const expectedFeedIds = [
  "discover",
  "latest",
  "popular",
  "top_rated",
  "downloaded",
];
for (let i = 0; i < expectedFeedIds.length; i++) {
  assert.equal(imFeeds[i].id, expectedFeedIds[i]);
  SourceFeedSchema.parse(imFeeds[i]);
}

const imHomePage = await imRunner.getHomePage();
HomePageSchema.parse(imHomePage);
const imHomeSections = await imRunner.getItemPage("home", 1);
ItemPageResponseSchema.parse(imHomeSections);
assert.equal(imHomeSections.sections.length, 4);
assert.deepEqual(
  Array.from(imHomeSections.sections, (s) => s.id),
  ["latest", "popular", "top_rated", "downloaded"]
);
console.log("PASS: 5 feeds and 4-shelf Discover home page verified.");

// 8. Search Filters (9) & Sort Options (4)
const imSearchFilters = await imRunner.getSearchFilters();
assert.equal(imSearchFilters.length, 9);
for (const f of imSearchFilters) {
  SearchFilterSchema.parse(f);
}
assert.deepEqual(
  Array.from(imSearchFilters, (f) => f.id),
  [
    "category",
    "language",
    "tags",
    "artists",
    "groups",
    "parodies",
    "characters",
    "speechless",
    "random",
  ]
);

const imSortOptions = await imRunner.getSortOptions();
SortOptionsSchema.parse(imSortOptions);
assert.deepEqual(
  Array.from(imSortOptions.options, (o) => o.id),
  ["lt", "pp", "tr", "dl"]
);
console.log("PASS: Search filters (9) and sort options (4) verified.");

// 9. Native Routing, /advsearch/ Tag Exclusions & Language Priority
// Default English browsing -> /language/english/ & /language/english/popular/
await imRunner.getItemList({ key: "latest" }, 1);
assert.equal(imLastRequestedUrl, "https://imhentai.xxx/language/english/");

await imRunner.getItemList({ key: "popular" }, 2);
assert.equal(
  imLastRequestedUrl,
  "https://imhentai.xxx/language/english/popular/?page=2"
);

// Sidebar .ranking_list stripped + double-encoded entity decoded + .inner_thumb data-cfsrc used
const engList = await imRunner.getItemList({ key: "latest" }, 1);
PagedItemListSchema.parse(engList);
assert.ok(
  !engList.items.some((it) => it.id === "999999"),
  ".ranking_list sidebar items must be stripped"
);
const card123 = engList.items.find((it) => it.id === "123456");
assert.ok(card123);
assert.equal(
  card123.coverImage,
  "https://m2.imhentai.xxx/007/5uqtji3sho/thumb.webp",
  "Must prioritize .inner_thumb data-cfsrc over data-src and flag icons"
);
assert.ok(
  card123.title.includes("'26") && card123.title.includes('"Summer Special"'),
  `Double-encoded entities must decode cleanly: ${card123.title}`
);
assert.equal(
  card123.subtitle,
  "Doujinshi",
  "Subtitle must omit redundant language when locked to English"
);
// Speechless card survives English lock, Japanese card dropped
assert.ok(engList.items.some((it) => it.id === "456789"));
assert.ok(!engList.items.some((it) => it.id === "678901"));

// Hidden tags -> /advsearch/ with apply=Search and negative tokens + en=1&jp=0...
await imRunner.onFormSubmitted("settings", {
  pref_language: "english",
  pref_hidden_tags: "yaoi, artist:bad_artist, , ",
  pref_excluded_categories: { include: [], exclude: [] },
  pref_title_display: "full",
});

const advRes = await imRunner.getSearchResults({}, 1);
assert.ok(
  imLastRequestedUrl.startsWith("https://imhentai.xxx/advsearch/?"),
  `Expected /advsearch/ route when hidden tags are active, got ${imLastRequestedUrl}`
);
assert.ok(imLastRequestedUrl.includes("apply=Search"));
assert.ok(
  decodeURIComponent(imLastRequestedUrl).includes('-tag:"yaoi"') &&
    decodeURIComponent(imLastRequestedUrl).includes('-artist:"bad artist"'),
  `Expected negative advsearch tokens in URL: ${decodeURIComponent(imLastRequestedUrl)}`
);
assert.ok(
  imLastRequestedUrl.includes("en=1&jp=0&es=0&fr=0&kr=0&de=0&ru=0"),
  `Expected English-only binary flags: ${imLastRequestedUrl}`
);
assert.ok(
  !advRes.items.some((it) => it.id === "345678"),
  "Client-side safety filter must drop hidden yaoi gallery 345678"
);

// Positive query overrides hidden tag exclusion
await imRunner.getSearchResults({ query: "yaoi" }, 1);
assert.ok(
  imLastRequestedUrl.startsWith("https://imhentai.xxx/search/?key=yaoi&"),
  `Expected /search/?key=yaoi when plain keyword overrides hidden tag: ${imLastRequestedUrl}`
);
assert.ok(!decodeURIComponent(imLastRequestedUrl).includes('-tag:"yaoi"'));

// Language priority: explicit language: token > manual language filter > prefs.language
await imRunner.getSearchResults(
  {
    query: "language:japanese",
    filters: { language: "french" },
  },
  1
);
assert.ok(
  imLastRequestedUrl.includes("en=0&jp=1&es=0&fr=0&kr=0&de=0&ru=0"),
  `Query language:japanese must take priority over filter: ${imLastRequestedUrl}`
);

// All languages setting -> clean directory routes & subtitle includes language
await imRunner.onFormSubmitted("settings", {
  pref_language: "all",
  pref_hidden_tags: "",
  pref_excluded_categories: { include: [], exclude: [] },
  pref_title_display: "clean",
});

const allLangRes = await imRunner.getItemList({ key: "popular" }, 1);
assert.equal(imLastRequestedUrl, "https://imhentai.xxx/popular/");
const allCard123 = allLangRes.items.find((it) => it.id === "123456");
assert.ok(allCard123);
assert.equal(
  allCard123.title,
  `Blue Archive "Summer Special" '26`,
  `Clean title mode must strip brackets: ${allCard123.title}`
);
assert.equal(
  allCard123.subtitle,
  "Doujinshi · English",
  "All Languages mode must display Category · Language subtitle"
);

await imRunner.getItemList({ key: "top_rated" }, 1);
assert.equal(imLastRequestedUrl, "https://imhentai.xxx/top-rated/");
await imRunner.getItemList({ key: "downloaded" }, 1);
assert.equal(imLastRequestedUrl, "https://imhentai.xxx/downloaded/");
await imRunner.getItemList({ key: "parody:blue-archive" }, 1);
assert.equal(imLastRequestedUrl, "https://imhentai.xxx/parody/blue-archive/");

// Speechless toggle
await imRunner.getSearchResults({ filters: { speechless: true } }, 1);
assert.equal(imLastRequestedUrl, "https://imhentai.xxx/language/speechless/");

// Subtitle title display mode
await imRunner.onFormSubmitted("settings", {
  pref_language: "english",
  pref_title_display: "subtitle",
});
const subRes = await imRunner.getItemList({ key: "latest" }, 1);
assert.equal(
  subRes.items.find((it) => it.id === "123456")?.title,
  "[サークルアルファ] ブルーアーカイブ夏コミ新刊"
);

// Reset to full title display
await imRunner.onFormSubmitted("settings", {
  pref_language: "english",
  pref_hidden_tags: "",
  pref_excluded_categories: { include: [], exclude: [] },
  pref_title_display: "full",
});
console.log("PASS: Native routing, /advsearch/ exclusions, language priority, and title modes verified.");

// 10. Deep Links, IDs & Random Search Shortcuts
assert.ok(imRunner.canResolveUrl("https://imhentai.xxx/gallery/123456/"));
assert.ok(imRunner.canResolveUrl("https://imhentai.xxx/view/123456/2/"));
assert.ok(!imRunner.canResolveUrl("https://e-hentai.org/g/123456/abc/"));

for (const shortcutQuery of [
  "#123456",
  "id:123456",
  "123456",
  "https://imhentai.xxx/gallery/123456/",
  "/view/123456/1/",
]) {
  const res = await imRunner.getSearchResults({ query: shortcutQuery }, 1);
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].id, "123456");
  assert.ok(imLastRequestedUrl.includes("/gallery/123456/"));
}

const randomRes = await imRunner.getSearchResults(
  { filters: { random: true } },
  1
);
assert.equal(randomRes.items.length, 1);
assert.ok(imLastRequestedUrl.endsWith("/random/"));
console.log("PASS: Direct ID, deep link, and random shortcuts verified.");

// 11. Pagination Guards (Empty Grid vs Filtered Mid-Stream Page)
class EmptyGridNetworkClient {
  async get(url) {
    imLastRequestedUrl = url;
    return {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
      data: "<html><body><div class='row'></div></body></html>",
    };
  }
}
const emptyRunner = new imRunner.constructor(
  new (class extends imRunner.scraper.constructor {
    constructor() {
      super();
      this.client = new EmptyGridNetworkClient();
    }
  })()
);
const emptyResult = await emptyRunner.getItemList({ key: "latest" }, 999);
assert.equal(emptyResult.items.length, 0);
assert.equal(emptyResult.isLastPage, true);

const midFilteredResult = await imRunner.getSearchResults(
  { query: "filteredmidpage" },
  2
);
assert.equal(midFilteredResult.items.length, 0);
assert.equal(
  midFilteredResult.isLastPage,
  false,
  "Empty filtered mid-stream page with Next link must keep isLastPage: false"
);
console.log("PASS: Pagination boundaries verified.");

// 12. Gallery Detail, Tappable TagSections, Statistics, ReadingMode & 1-Pass CDN Reader
imGalleryFetchCount = 0;
const imContent = await imRunner.resolveUrl(
  "https://imhentai.xxx/gallery/123456/"
);
ContentSchema.parse(imContent);
assert.equal(imContent.rating, 2);
assert.equal(imContent.readingMode, 0, "Doujinshi must use PAGED_MANGA (0)");
assert.equal(imContent.statistics?.rating, 4.5);
assert.equal(imContent.statistics?.favorites, 420);
assert.equal(imContent.additionalDetails?.Posted, "3 days ago");
assert.ok(imContent.collections && imContent.collections.length > 0);
assert.equal(imContent.collections[0].title, "Related Galleries");
assert.equal(imContent.collections[0].items[0].id, "789012");
assert.deepEqual(
  Array.from(imContent.properties, (p) => p.title),
  ["Parodies", "Characters", "Artists", "Groups", "Category", "Languages"]
);
assert.equal(
  imContent.properties[0].tags[0].destination.list.props.key,
  "parody:blue-archive"
);

// Vertical webtoon ReadingMode check + load_server + load_id path
const vertContent = await imRunner.getContent("700000");
ContentSchema.parse(vertContent);
assert.equal(vertContent.readingMode, 3, "Webtoon tag must use VERTICAL (3)");
const vertPages = await imRunner.getChapterPages("700000", "700000");
assert.equal(vertPages[0].url, "https://m5.imhentai.xxx/012/abc123/1.gif");
assert.equal(vertPages[1].url, "https://m5.imhentai.xxx/012/abc123/2.bmp");

const imChapters = await imRunner.getChapters("123456");
assert.equal(imChapters.length, 1);
ChapterSchema.parse(imChapters[0]);

imGalleryFetchCount = 0;
const imPages = await imRunner.getChapterPages("123456", imChapters[0].id);
assert.equal(
  imGalleryFetchCount,
  0,
  "Cached gallery detail must provide 1-pass zero-fetch page resolution"
);
assert.equal(imPages.length, 4);
for (const p of imPages) {
  ChapterPageSchema.parse(p);
  assert.ok(p.url.startsWith("https://"));
  assert.equal(p.headers.Referer, "https://imhentai.xxx/");
  assert.equal(p.headers.Origin, undefined);
}
assert.equal(imPages[0].url, "https://m2.imhentai.xxx/007/5uqtji3sho/1.jpg");
assert.equal(imPages[1].url, "https://m2.imhentai.xxx/007/5uqtji3sho/2.png");
assert.equal(imPages[2].url, "https://m2.imhentai.xxx/007/5uqtji3sho/3.webp");
assert.equal(imPages[3].url, "https://m2.imhentai.xxx/007/5uqtji3sho/4.avif");

// Fallback server resolution across m1..m11
assert.equal(imRunner.resolveServerFromGalleryId("200000"), "1");
assert.equal(imRunner.resolveServerFromGalleryId("500000"), "3");
assert.equal(imRunner.resolveServerFromGalleryId("1600000"), "11");
const fallbackPages = imRunner.buildChapterPagesFromMeta({
  serverId: "",
  loadDir: "001",
  galleryId: "1600000",
  totalPages: 2,
  extensionMap: {},
  defaultExt: "",
});
assert.equal(fallbackPages[0].url, "https://m11.imhentai.xxx/001/1.jpg");
assert.equal(fallbackPages[1].url, "https://m11.imhentai.xxx/001/2.jpg");
console.log("PASS: Gallery detail, statistics, ReadingMode, and 1-pass CDN reader verified.");

// 13. Undefined ObjectStore Resilience Check
const noStoreSandbox = { ...imJscSandbox, ObjectStore: undefined };
const noStoreCtx = vm.createContext(noStoreSandbox);
vm.runInContext(bundleCode, noStoreCtx);
const noStoreRunner = noStoreCtx.SourcePackage.bootstrap();
const noStoreForm = await noStoreRunner.getSettingsPage();
UIFormSchema.parse(noStoreForm);
await noStoreRunner.onFormSubmitted("settings", { pref_language: "japanese" });
await noStoreRunner.getItemList({ key: "latest" }, 1);
assert.equal(imLastRequestedUrl, "https://imhentai.xxx/language/japanese/");
console.log("PASS: Graceful degradation when ObjectStore is undefined verified.");

// 14. Assert zero E-Hentai URLs were ever requested
assert.ok(
  imRequestedUrls.every(
    (u) => !u.includes("e-hentai.org") && !u.includes("exhentai.org")
  ),
  "Zero network requests may target e-hentai.org or exhentai.org"
);

// 15. Verify dist/sources.json Manifest Alignment
const sourcesCatalog = JSON.parse(
  fs.readFileSync(path.resolve("./dist/sources.json"), "utf8")
);
const imEntries = sourcesCatalog.sources.filter(
  (s) => s.id === "org.imhentai" || s.sourceId === "org.imhentai"
);
assert.equal(
  imEntries.length,
  1,
  "dist/sources.json must contain exactly one unified org.imhentai entry"
);
const imManifest = imEntries[0];
assert.equal(imManifest.version, 2.0);
assert.equal(imManifest.thumbnail, "imhentai.png");
assert.equal(imManifest.path, "org.imhentai");
assert.equal(imManifest.variantId, "org.imhentai");
assert.deepEqual(imManifest.languages, ["en", "ja", "es", "fr", "ko", "de", "ru"]);
assert.equal(imManifest.minSupportedAppVersion, undefined);
console.log("PASS: dist/sources.json manifest aligned to IMHentai v2.0.");
console.log("=== ALL IMHENTAI QA AUTOMATED VALIDATION CHECKS PASSED ===");

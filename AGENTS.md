# AGENTS.md

## 1. Purpose & Handoff Protocol

This file is the shared, authoritative operational guide for any AI coding agent (AntiGravity, Claude Code, GPT Codex, etc.) or human collaborator working on `suwatte-src` across machines (e.g., MacBook and desktop PC) and fresh sessions.

- **Read Before Acting:** Inspect `AGENTS.md` and read the relevant files on disk before making assumptions or editing code. Never rely on stale memory across sessions.
- **Avoid Collaborator/Agent Collisions:** Check `git status` and `git log -n 5 --oneline` before editing so you do not overwrite or conflict with recent commits or in-flight work.
- **Strict Task Scope:** Keep edits strictly scoped to the requested task and target source(s). Do not refactor unrelated runners, shared scripts, or formatting unless explicitly requested.
- **Handoff Summary:** At the end of every session, clearly summarize:
  1. What files changed and why.
  2. Exact verification commands run and their observed results.
  3. Any remaining caveats, follow-ups, or open items.

---

## 2. Repository Architecture & Build/Delivery Pipeline

### Directory Layout

- `src/sources/` — Active TypeScript source runners (note: `src/runners/` has been retired and does not exist):
  - `src/sources/moe.atsu/` — **Atsumaru** (manga + novel JSON API & Typesense search, connection browsing modes, optional numeric filename page sorting)
  - `src/sources/org.imhentai/` — **IMHentai** (pure native HTML scraping, single-source settings Language Selector, `/advsearch/` tag exclusions, 1-pass `g_th` + `m1`..`m11` CDN reader)
  - `src/sources/org.mangadot/` — **MangaDotNet** (`constants.ts`, `types.ts`, `api.ts`, `filters.ts`, `preferences.ts`, `index.ts`; JSON API & Elasticsearch search, connection browsing modes, chapter cache buffer, chapter deduplication)
  - `src/sources/org.novelfull/` — **NovelFull** (HTML scraping for text novels with chapter HTML sanitization & smart typography)
  - `src/sources/org.weebcentral/` — **Weeb Central** (HTML scraping, connection browsing modes, chapter cache buffer)
- `vendor/cheerio/` — Vendored, JSC-safe Cheerio implementation (`index.js`, `index.d.ts`, `package.json`), wired in `package.json` as `"cheerio": "file:vendor/cheerio"`.
- `scripts/postbuild.cjs` — Post-build synchronization and catalog normalization script.
- `sources/` — Tracked compiled `.stt` bundles served by GitHub Pages.
- `sources.json` — Tracked root catalog v2 manifest served by GitHub Pages.
- `assets/` — Tracked source icons (`Atsu.png`, `imhentai.png`, `mangadot.png`, `novelfull.png`, `weebcentral.png`).
- `index.html` & `.nojekyll` — GitHub Pages landing page (iOS deep-link `suwatte://add-source-list?url=https://asianpockyz.github.io/suwatte-src/sources.json`) and Jekyll bypass marker.
- `test-jsc.mjs`, `test-qa-imhentai.mjs`, `test-qa-novelfull.mjs` — Isolated `node:vm` test harnesses validating compiled `.stt` bundles against `@suwatte/toolchain` schemas.
- `dist/` & `__temp__/` — Gitignored build output and temporary scratch directories (see `.gitignore`).

### Source Catalog Summary

| Source ID | Name | Version | Rating | Thumbnail | Test Harness |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `moe.atsu` | Atsumaru | `3.2` | `1` | `Atsu.png` | `node test-jsc.mjs` |
| `org.imhentai` | IMHentai | `2` (`2.0`) | `2` | `imhentai.png` | `node test-qa-imhentai.mjs` |
| `org.mangadot` | MangaDotNet | `1` (`1.0`) | `0` | `mangadot.png` | `node test-jsc.mjs` |
| `org.novelfull` | NovelFull | `2` (`2.0`) | `0` | `novelfull.png` | `node test-qa-novelfull.mjs` |
| `org.weebcentral` | Weeb Central | `1` (`1.0`) | `0` | `weebcentral.png` | `node test-jsc.mjs` |

### IMHentai (`org.imhentai`) Notes & Architecture (v2.0)

- **Pure Native Single-Source Routing:** All E-Hentai bridge files (`discovery.ts`, `ehentai.ts`) and `e-hentai.org` requests are retired. `org.imhentai` ships as a single unified source (`languages: ["en", "ja", "es", "fr", "ko", "de", "ru"]`) with an in-app **Language** selector (`pref_language`, defaulting to `"english"`).
- **Routing & `/advsearch/` Exclusions:**
  - Language priority: explicit `language:` query token -> `language` / `speechless` search filter -> `pref_language`.
  - Clean directory paths (`/home/`, `/popular/`, `/top-rated/`, `/downloaded/`, `/language/{lang}/[popular/]`, `/{ns}/{slug}/[popular/]`) are used when no keywords, tag exclusions, or category exclusions are active.
  - Filtered queries and `pref_hidden_tags` (injected as `-${ns}:"${val}"`, unless explicitly included positively) route to `/advsearch/` (when no plain keywords exist) or `/search/` with `apply=Search`, sort flags (`lt`/`pp`/`tr`/`dl`), category flags (`d`/`m`/`a`/`g`/`w`/`i`), and binary language flags (`en`/`jp`/`es`/`fr`/`kr`/`de`/`ru`).
- **Parsing & 1-Pass CDN Reader:** `.ranking_list` sidebars are stripped before card parsing; covers read strictly from `.inner_thumb img`; gallery details cache up to `100` entries (`5 min` TTL); page URLs resolve in 1 pass from `g_th` JSON + `load_server`/`load_dir`/`load_id` with `m1`..`m11.imhentai.xxx` gallery-ID range fallback.

### MangaDotNet (`org.mangadot`) Notes & Gotchas

- **Verified `https://mangadot.net` API Endpoints:**
  - Sections: `GET /api/manga/section/{most-tracked,latest-updates,top-rated,recently-added}?page=&limit=`
  - Search: `GET /api/search` (Elasticsearch-backed: `search`, `page`, `limit`, `lang`, `sortBy`, `sortOrder`, `genres`, `tags`, `origin`, `status`, `format=longstrip`, `content_rating`, `hide_adult`)
  - Details & Chapters: `GET /api/manga/{id}` and `GET /api/manga/{id}/chapters/list` (note: `/api/manga/{id}/chapters` returns `401`)
  - Chapter Pages: `GET /api/uploads/{id}/images` (`user:` chapters) and `GET /api/chapters/{id}/images` (`scraper:` chapters); relative `/uploads/...` and `/chapters/...` image paths must be resolved to `https://mangadot.net/...`
- **Parsing & Runtime Quirks:**
  - `authors`/`artists` may arrive as JSON-encoded string arrays; `date_added` uses PostgreSQL timestamps that must be normalized to ISO-8601 for JSC `Date` parsing.
  - Catalog/filter breadth is lighter than Atsumaru (comic origins `JP`/`KR`/`CN`/`EN`, no novel text chapters) and can hit rate-limit/background update contention if polled aggressively.
- **Build & Test Wiring:** `scripts/postbuild.cjs` syncs `assets/mangadot.png` and normalizes `org.mangadot` (`1.0`, `en`), and `test-jsc.mjs` validates the compiled `org.mangadot.stt` bundle and manifest entry.

### Two-Stage Build & GitHub Pages Delivery

GitHub Pages serves directly from the repository root (`https://asianpockyz.github.io/suwatte-src/`), reading root `sources.json`, `sources/*.stt`, `assets/*.png`, `index.html`, and `.nojekyll`.

Running `npm run build` executes two stages:
1. **`suwatte build`:** Compiles each `src/sources/<id>/` runner into gitignored `dist/sources/<id>.stt` and generates `dist/sources.json` (alongside `dist/catalog.js`, `dist/index.html`, `dist/main.css`).
2. **`postbuild` (`node scripts/postbuild.cjs`):**
   - Copies compiled `dist/sources/*.stt` into both `dist/<id>.stt` and tracked root `sources/<id>.stt` (byte-compared before writing).
   - Syncs `assets/{Atsu,imhentai,mangadot,novelfull,weebcentral}.png` into `dist/assets/` (normalizing `NovelFull.png` -> `novelfull.png` if needed).
   - Normalizes `dist/sources.json` to the catalog v2 schema (`id`, `name`, `version`, `website`, `rating`, `thumbnail`, `languages`, `path`, `variantId`, `sourceId`, `environment: "jsc"`), strips `minSupportedAppVersion`, and writes the exact same JSON to both `dist/sources.json` and tracked root `sources.json`.

> **Critical Pitfall (`scripts/postbuild.cjs`):** `scripts/postbuild.cjs` explicitly hardcodes per-source manifest overrides (including `version`) and falls back to `moe.atsu` in its `else` branch.
> - When bumping a source version, update **both** `src/sources/<id>/constants.ts` (`SOURCE_VERSION`) **and** `scripts/postbuild.cjs`.
> - When adding a new source, add an explicit branch and asset copy rule in `scripts/postbuild.cjs` before building.

---

## 3. Non-Negotiable Suwatte JavaScriptCore (`jsc`) & Toolchain Guardrails

### CommonJS Package Root Only
- **Never add `"type": "module"` to `package.json`.** It breaks `@suwatte/toolchain`'s `SourcePackage` IIFE wrapper.
- Keep root test scripts as `.mjs` and build scripts as `.cjs`.
- Inside `src/sources/**/*.ts`, use `.js` extensions on relative imports (e.g., `import { ... } from "./api.js"`) to match `tsconfig.json` (`"module": "ESNext"`, `"moduleResolution": "bundler"`, `"strict": true`).

### Zero Node/Browser Globals in Runner Code
- **Never use** `Buffer`, `process`, `fs`, `path`, `global`, `window`, `document`, `fetch`, or `XMLHttpRequest` anywhere inside `src/sources/**` or `vendor/cheerio/**`.
- Use Suwatte's `NetworkClient` / `NetworkClientBuilder` for all HTTP/network requests.
- Always guard `ObjectStore` access before use (`typeof ObjectStore !== "undefined" && ObjectStore !== null`) so runners degrade gracefully in isolated sandboxes.
- **Never replace `"cheerio": "file:vendor/cheerio"`** with upstream npm `cheerio`; upstream packages introduce Node/browser globals that fail in Suwatte's `jsc` runtime.

### Image Requests, Referers & Schema Validation
- Keep `useClientForImageRequests` omitted or `false` unless explicitly proven necessary on-device.
- Preserve `imageReferer`, `cloudflareResolutionURL`, `standardHeaders`, and `willRequestImage` (including browsing-mode-aware headers where implemented).
- Validate runner outputs and catalog manifests against `@suwatte/toolchain/validate` (`./node_modules/@suwatte/toolchain/dist/validate/index.js`).
- Always return safe empty fallbacks (`[]`, `{ items: [] }`, `{ sections: [], isLastPage: true }`) on missing/empty data—never return `null` or `undefined` where a typed collection or response object is expected.

### Manifest & Version Rules
- Keep source `version` values as **numeric floats or integers** (e.g., `2.9`, `1.9`, `2.0`, `1.0`)—never semver strings (`"2.9.0"`).
- Always bump the numeric version (in both `constants.ts` and `scripts/postbuild.cjs`) on shipped source changes so Suwatte detects updates.
- Preserve exact `id`, `sourceId`, `variantId`, `path`, and case-exact `thumbnail` filenames (`Atsu.png`, `imhentai.png`, `mangadot.png`, `novelfull.png`, `weebcentral.png`).
- **Never add restrictive `minSupportedAppVersion` gates** (`scripts/postbuild.cjs` explicitly deletes `minSupportedAppVersion`).

---

## 4. Scope Isolation & Performance Habits

- **Target-Only Edits:** Keep changes strictly isolated to the target runner directory (`src/sources/moe.atsu/`, `src/sources/org.imhentai/`, `src/sources/org.mangadot/`, `src/sources/org.novelfull/`, or `src/sources/org.weebcentral/`) unless explicitly asked to modify shared infrastructure (`scripts/postbuild.cjs`, `vendor/cheerio/`, `package.json`, `tsconfig.json`) or multiple sources.
- **Async Concurrency:** Use `Promise.all` for independent async work (e.g., parallel home shelves, multi-key `ObjectStore` hydration).
- **Fast Filtering:** Use `Set` lookups for tag/genre exclusions, blacklists, and deduplication rather than repeated linear array scans.
- **Pre-Compiled Regexes:** Define `RegExp` constants at module scope rather than inside hot parsing loops.
- **Memoization & Static Objects:** Memoize user preferences per request/lifecycle and invalidate on `updateUserPreferences`; freeze static configuration/header maps with `Object.freeze`; preserve bounded chapter/page caching buffers where implemented.

---

## 5. Verification Commands & Handoff Checklist

### Verification Commands

Run these from the repository root (`/Users/kevin/Documents/GitHub/suwatte-src` or equivalent workspace root):

```bash
# 1. Strict TypeScript check across src/**/*.ts (safe, read-only)
npx tsc --noEmit

# 2. Build .stt bundles into dist/ and sync root sources/ + sources.json
npm run build

# 3. Run isolated JSC-like VM validation suites (require dist/sources/*.stt from step 2)
node test-jsc.mjs          # Validates moe.atsu, org.weebcentral, org.mangadot, and dist/sources.json
node test-qa-imhentai.mjs  # Validates org.imhentai + Node-global leakage checks
node test-qa-novelfull.mjs # Validates org.novelfull + HTML sanitization + Node-global leakage checks
```

> **Note:** All `node test-*.mjs` harnesses load `./dist/sources/*.stt` (and `test-jsc.mjs` also validates `./dist/sources.json`), so run `npm run build` before running the test suites after any source edit. Conversely, if you only modified documentation (like `AGENTS.md`) and did not touch `src/`, avoid running `npm run build` unnecessarily so `sources.json`'s `generatedAt` timestamp is not dirtied.

### End-of-Session Handoff Checklist

- [ ] If any `src/` or build-config files changed, `npx tsc --noEmit` and `npm run build` succeeded without errors.
- [ ] Relevant VM test suite(s) (`test-jsc.mjs`, `test-qa-imhentai.mjs`, `test-qa-novelfull.mjs`) passed after the final build.
- [ ] `dist/sources/*.stt` + `dist/sources.json` are aligned with tracked root `sources/*.stt` + `sources.json` (handled by `scripts/postbuild.cjs`).
- [ ] `git status` / `git diff` (or GitHub Desktop) reviewed to confirm only intended files were modified and no temporary/debug files (`__temp__/`, `*.tmp`, `*.log`) are staged.
- [ ] Handoff reply reports exact files touched, commands run, observed test/build output, and any caveats.

---

## 6. Maintaining `AGENTS.md`

Update this document as part of the relevant PR/commit whenever:
- A new source is added under `src/sources/` or an existing source's version/thumbnail/manifest schema changes.
- A new `jsc` runtime pitfall, toolchain constraint, or Cloudflare/image-header quirk is discovered.
- Build scripts, directory layouts, or verification test harnesses (`test-*.mjs`) change.

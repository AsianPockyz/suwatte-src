const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const distDir = path.join(root, "dist");
const distSourcesDir = path.join(distDir, "sources");
const sourcesJsonPath = path.join(distDir, "sources.json");
const rootSourcesDir = path.join(root, "sources");
const rootSourcesJsonPath = path.join(root, "sources.json");

// 1. Ensure all compiled .stt files are synced to dist/ and root sources/ for GitHub Pages deployment
if (fs.existsSync(distSourcesDir)) {
  if (!fs.existsSync(rootSourcesDir)) {
    fs.mkdirSync(rootSourcesDir, { recursive: true });
  }
  for (const file of fs.readdirSync(distSourcesDir)) {
    if (!file.endsWith(".stt")) continue;
    const srcPath = path.join(distSourcesDir, file);
    const distFlatPath = path.join(distDir, file);
    const rootSttPath = path.join(rootSourcesDir, file);
    const srcBuf = fs.readFileSync(srcPath);
    if (!fs.existsSync(distFlatPath) || Buffer.compare(srcBuf, fs.readFileSync(distFlatPath)) !== 0) {
      fs.writeFileSync(distFlatPath, srcBuf);
    }
    if (!fs.existsSync(rootSttPath) || Buffer.compare(srcBuf, fs.readFileSync(rootSttPath)) !== 0) {
      fs.writeFileSync(rootSttPath, srcBuf);
    }
  }
}

// 2. Ensure assets/ and dist/assets/ contain Atsu.png, imhentai.png, novelfull.png, weebcentral.png, and mangadot.png
const assetsDir = path.join(root, "assets");
const distAssetsDir = path.join(root, "dist", "assets");
if (!fs.existsSync(distAssetsDir)) {
  fs.mkdirSync(distAssetsDir, { recursive: true });
}
const srcAtsuPng = path.join(assetsDir, "Atsu.png");
const srcImhentaiPng = path.join(assetsDir, "imhentai.png");
const srcNovelfullPng = fs.existsSync(path.join(assetsDir, "novelfull.png"))
  ? path.join(assetsDir, "novelfull.png")
  : path.join(assetsDir, "NovelFull.png");
const srcWeebcentralPng = path.join(assetsDir, "weebcentral.png");
const srcMangadotPng = path.join(assetsDir, "mangadot.png");

if (fs.existsSync(srcAtsuPng) && !fs.existsSync(srcImhentaiPng)) {
  fs.copyFileSync(srcAtsuPng, srcImhentaiPng);
}
if (fs.existsSync(srcAtsuPng)) {
  fs.copyFileSync(srcAtsuPng, path.join(distAssetsDir, "Atsu.png"));
}
if (fs.existsSync(srcImhentaiPng)) {
  fs.copyFileSync(srcImhentaiPng, path.join(distAssetsDir, "imhentai.png"));
}
if (fs.existsSync(srcNovelfullPng)) {
  const destUpper = path.join(distAssetsDir, "NovelFull.png");
  const destLower = path.join(distAssetsDir, "novelfull.png");
  if (fs.existsSync(destUpper)) {
    fs.unlinkSync(destUpper);
  }
  fs.copyFileSync(srcNovelfullPng, destLower);
}
if (fs.existsSync(srcWeebcentralPng)) {
  fs.copyFileSync(
    srcWeebcentralPng,
    path.join(distAssetsDir, "weebcentral.png")
  );
}
if (fs.existsSync(srcMangadotPng)) {
  fs.copyFileSync(srcMangadotPng, path.join(distAssetsDir, "mangadot.png"));
}

// 3. Normalize dist/sources.json to catalog manifest schema for moe.atsu, org.imhentai, org.novelfull, org.weebcentral, and org.mangadot
if (fs.existsSync(sourcesJsonPath)) {
  const data = JSON.parse(fs.readFileSync(sourcesJsonPath, "utf8"));
  if (Array.isArray(data.sources)) {
    data.sources = data.sources.map((source) => {
      const cleanSource = { ...source };
      const sourceKey =
        cleanSource.id || cleanSource.sourceId || cleanSource.path;

      if (sourceKey === "org.imhentai") {
        cleanSource.id = "org.imhentai";
        cleanSource.name = "IMHentai";
        cleanSource.version = 1.9;
        cleanSource.website = "https://imhentai.xxx";
        cleanSource.rating = 2;
        cleanSource.thumbnail = "imhentai.png";
        cleanSource.languages = ["en", "ja", "zh", "es", "fr", "de", "ru"];
        cleanSource.path = "org.imhentai";
        cleanSource.variantId = "org.imhentai";
        cleanSource.sourceId = "org.imhentai";
        cleanSource.environment = "jsc";
      } else if (sourceKey === "org.novelfull") {
        cleanSource.id = "org.novelfull";
        cleanSource.name = "NovelFull";
        cleanSource.version = 2.0;
        cleanSource.website = "https://novelfull.com";
        cleanSource.rating = 0;
        cleanSource.thumbnail = "novelfull.png";
        cleanSource.languages = ["en"];
        cleanSource.path = "org.novelfull";
        cleanSource.variantId = "org.novelfull";
        cleanSource.sourceId = "org.novelfull";
        cleanSource.environment = "jsc";
      } else if (sourceKey === "org.weebcentral") {
        cleanSource.id = "org.weebcentral";
        cleanSource.name = "Weeb Central";
        cleanSource.version = 1.0;
        cleanSource.website = "https://weebcentral.com";
        cleanSource.rating = 0;
        cleanSource.thumbnail = "weebcentral.png";
        cleanSource.languages = ["en"];
        cleanSource.path = "org.weebcentral";
        cleanSource.variantId = "org.weebcentral";
        cleanSource.sourceId = "org.weebcentral";
        cleanSource.environment = "jsc";
      } else if (sourceKey === "org.mangadot") {
        cleanSource.id = "org.mangadot";
        cleanSource.name = "MangaDotNet";
        cleanSource.version = 1.0;
        cleanSource.website = "https://mangadot.net";
        cleanSource.rating = 0;
        cleanSource.thumbnail = "mangadot.png";
        cleanSource.languages = ["en"];
        cleanSource.path = "org.mangadot";
        cleanSource.variantId = "org.mangadot";
        cleanSource.sourceId = "org.mangadot";
        cleanSource.environment = "jsc";
      } else {
        cleanSource.id = "moe.atsu";
        cleanSource.name = "Atsumaru";
        cleanSource.version = 3.2;
        cleanSource.website = "https://atsu.moe";
        cleanSource.rating = 1;
        cleanSource.thumbnail = "Atsu.png";
        cleanSource.languages = ["en"];
        cleanSource.path = "moe.atsu";
        cleanSource.variantId = "moe.atsu";
        cleanSource.sourceId = "moe.atsu";
        cleanSource.environment = "jsc";
      }

      delete cleanSource.minSupportedAppVersion;
      return cleanSource;
    });
  }
  const serialized = JSON.stringify(data, null, 2);
  fs.writeFileSync(sourcesJsonPath, serialized + "\n");
  fs.writeFileSync(rootSourcesJsonPath, serialized + "\n");
}

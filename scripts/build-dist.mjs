import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/*
 * 生成可直接托管的 dist/：
 *   - index.html（注入构建号、绝对站点 URL）
 *   - assets/**（含本地 Chart.js、品牌图）
 *   - data/*.json（不含 Excel、不含 .js 回退）
 *   - data/build.json（构建信息，供公开健康检查）
 *   - robots.txt / sitemap.xml / 404.html / .nojekyll
 *
 * 站点 URL 默认是 GitHub Pages；自定义域名时用 SITE_URL 覆盖：
 *   SITE_URL="https://example.com" node scripts/build-dist.mjs
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const site = (process.env.SITE_URL || "https://starplume141592.github.io/carbon-query").replace(/\/+$/, "");
const commit = process.env.GITHUB_SHA || "";
const buildId = commit ? commit.slice(0, 7) : "local-" + new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
const builtAt = new Date().toISOString();
const lastmod = builtAt.slice(0, 10);

function rmrf(p) { fs.rmSync(p, { recursive: true, force: true }); }
function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name);
    const d = path.join(dest, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else if (e.isFile()) fs.copyFileSync(s, d);
  }
}
function mustExist(rel) {
  if (!fs.existsSync(path.join(root, rel))) {
    console.error("缺少构建必需文件：" + rel);
    process.exit(1);
  }
}

["index.html", "assets/app.js", "assets/forecast-model.js", "assets/vendor/chart.umd.min.js",
  "data/carbon-inventory.json", "data/energy-inventory.json", "data/policies.json",
  "data/regions.json", "data/validation.json", "data/china-provinces.json"].forEach(mustExist);

rmrf(dist);
fs.mkdirSync(dist, { recursive: true });

/* 入口页：替换构建占位符；占位符在本地开发时保持原样，app.js 会当作 dev */
let html = fs.readFileSync(path.join(root, "index.html"), "utf8");
html = html
  .replaceAll("__BUILD_TOKEN__", buildId)
  .replaceAll("__BUILD_TIME_TOKEN__", builtAt)
  .replaceAll("__SITE_URL__", site);
fs.writeFileSync(path.join(dist, "index.html"), html);

copyDir(path.join(root, "assets"), path.join(dist, "assets"));
fs.mkdirSync(path.join(dist, "data"), { recursive: true });
for (const f of fs.readdirSync(path.join(root, "data"))) {
  if (f.endsWith(".json")) fs.copyFileSync(path.join(root, "data", f), path.join(dist, "data", f));
}

const buildInfo = {
  buildId,
  builtAt,
  commit,
  site,
  node: process.version,
  note: "静态站点构建信息；用于公开健康检查与缓存定位。"
};
fs.writeFileSync(path.join(dist, "data", "build.json"), JSON.stringify(buildInfo, null, 2));
fs.writeFileSync(path.join(dist, ".nojekyll"), "");

fs.writeFileSync(path.join(dist, "robots.txt"),
  "User-agent: *\nAllow: /\n\nSitemap: " + site + "/sitemap.xml\n");

fs.writeFileSync(path.join(dist, "sitemap.xml"),
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  "  <url>\n" +
  "    <loc>" + site + "/</loc>\n" +
  "    <lastmod>" + lastmod + "</lastmod>\n" +
  "    <changefreq>weekly</changefreq>\n" +
  "    <priority>1.0</priority>\n" +
  "  </url>\n" +
  "</urlset>\n");

/* 静态站用 hash 路由，正常不会产生深路径；保留 404 作为兜底 */
fs.writeFileSync(path.join(dist, "404.html"),
  '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>页面不存在 · 省级分部门碳排放与能源查询</title>' +
  '<style>body{margin:0;padding:48px 24px;background:#f4f5f0;color:#141b1f;font:400 15px/1.8 system-ui,sans-serif}' +
  'main{max-width:640px;margin:0 auto}h1{font-size:24px;margin:0 0 12px}p{color:#5f6e76}a{color:#0e7a57}</style>' +
  '</head><body><main><h1>页面不存在</h1><p>本站使用 <code>#/页面</code> 形式的地址；如果你访问的是旧链接，' +
  '请回到首页重新进入。</p><p><a href="./">返回站点首页 →</a></p></main></body></html>');

let files = 0, bytes = 0;
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else { files++; bytes += fs.statSync(p).size; }
  }
})(dist);

console.log(`dist/ 就绪：${files} 个文件，${(bytes / 1024 / 1024).toFixed(1)} MB`);
console.log(`build ${buildId} · ${site}`);
console.log("把这个目录拖进 Netlify Drop / Cloudflare Pages，或让 GitHub Actions 部署 GitHub Pages。");

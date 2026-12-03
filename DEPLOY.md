# 发布与维护手册

## 当前架构

```
本地编辑 / Excel
      │
      ▼
node scripts/check.mjs       56 项数据与模型断言
      │
      ▼
node scripts/build-dist.mjs  只打包 index.html + assets + data/*.json
      │
      ▼
GitHub Actions (.github/workflows/deploy.yml)
      │
      ▼
GitHub Pages  https://starplume141592.github.io/carbon-query/
```

- 站点是纯静态的，没有后端、数据库或定时任务；数据更新 = 重新生成 JSON + 重新部署。
- GitHub Pages 只接收 `dist/` 产物；`scripts/`、`docs/`、原始 Excel、论文不会进入公开站点。
- 每次构建都会生成新的 `buildId`，页面 footer 显示构建号；`data/build.json` 可供健康检查与排障。
- 数据请求带 `?v=<buildId>`，避免 CDN/浏览器把旧 JSON 缓存到新版本上。

## 日常更新

### 1. 更新年度清单

```bash
# 把新 Excel 放到 data/（碳）或 data2/（能源）
node scripts/convert_inventory.mjs
node scripts/check.mjs
git add data/carbon-inventory.* data/energy-inventory.*
git commit -m "data: 更新至 20XX 年"
git push
```

推送后 Actions 自动测试、构建、部署。失败不会覆盖线上版本。

### 2. 更新政策库

```bash
# 修改 .policy-parts/policy-*.json（新增文件记得在 build_policies 的输入列表里）
node scripts/build_policies.mjs
node scripts/check.mjs
git add .policy-parts data/policies.*
git commit -m "policy: 新增/复核省级碳达峰文件"
git push
```

### 3. 改页面 / 结构 / 预测模型

```bash
# 修改 index.html / assets/app.js / assets/forecast-model.js
node scripts/check.mjs
npm run dist          # 本地检查 dist/
git add index.html assets scripts data
git commit -m "feat: ..."
git push
```

先在本地 `node scripts/serve.mjs` + 浏览器检查，再推送。结构改动较大时建议单独一个 commit，方便回滚。

### 4. 只改文案

`index.html` 的文案、`assets/app.js` 的页面内容都可以直接改；`node scripts/check.mjs` 不依赖文案，但仍建议跑一次构建确认没有 HTML/JS 语法问题。

## 回滚

三种方式，按代价从低到高：

1. **重跑上一版成功的 workflow**：GitHub → Actions → Deploy GitHub Pages → 选择上一版成功运行 → Re-run all jobs。Pages 会重新部署那一版的 `dist`。
2. **revert 一个 commit**：`git revert <sha>`，推送后自动部署回退版本；历史保留。
3. **本地构建 + 手动上传**：`npm run dist` 后把 `dist/` 拖到 Netlify Drop 作为临时镜像（不改变 GitHub Pages）。

## 缓存与生效时间

- GitHub Pages 对 HTML/JSON 通常有约 10 分钟缓存；`buildId` 查询参数会让新构建的数据绕过旧缓存。
- 如果发布后仍看到旧页面，先强制刷新（Ctrl/Cmd+Shift+R）；仍不生效时检查 Actions 是否成功、Pages 是否已完成部署。
- GitHub Pages 不支持自定义响应头；需要秒级缓存清除或自定义 header 时，可把 `dist/` 部署到 Cloudflare Pages（见下文）。

## 健康检查

`.github/workflows/health.yml` 每天 03:17 UTC 检查：

- 首页返回 200 且包含站点标题与「模型与校验」；
- `data/build.json` 有 `buildId`；
- 碳清单年份覆盖 ≥ 2022；
- 政策库 ≥ 30 份；
- `sitemap.xml` 可访问。

失败会在 Actions 里留下记录。外部可用 UptimeRobot / Cloudflare Health Check 监控同一 URL。

## 自定义域名

1. 仓库 Settings → Pages → Custom domain 填入域名；
2. DNS 添加 `CNAME` 指向 `starplume141592.github.io`（根域名用 ALIAS/ANAME 或 A 记录，按 GitHub 文档）；
3. 开启 Enforce HTTPS；
4. 仓库 Settings → Secrets and variables → Actions → Variables 新增 `SITE_URL=https://你的域名`；
5. 重新运行 Deploy workflow，让 canonical / og:image / sitemap 使用新域名。

## 何时换 Cloudflare Pages

GitHub Pages 对本站足够：静态、23 MB、无后端、免费。若出现以下需求，再考虑 Cloudflare Pages：

- 需要秒级全球缓存清除 / 自定义 headers；
- 需要 PR 预览环境；
- 需要中国大陆访问优化（Cloudflare 仍受网络环境影响，需实测）；
- 需要 WAF / 访问统计。

`dist/` 是标准静态目录，`wrangler pages deploy dist` 即可；不需要改代码。

## 安全与边界

- 站点无登录、无用户输入存储、无后端；CSV 导出在浏览器本地生成。
- 不要把 `data/*.xlsx`、`docs/paper/`、论文 `.docx/.pdf` 提交到公开仓库；`.gitignore` 已覆盖 Excel、论文目录与 `dist/`。
- 数据许可遵循 CEADs 非商业使用说明；Chart.js 为 MIT（见 `assets/vendor/CHARTJS-LICENSE.md`）。
- 公开页面的「2023 官方口径」是推导值，不是官方排放总量；修改文案时不要把它写成官方统计。

# 省级分部门碳排放与能源查询网站

基于 CEADs 中国省级分部门碳/能源清单（30 个省区市，2010–2022）的单页应用，附带**省级碳达峰政策库**、**政策锚定的趋势预测**与**2023 官方口径校验 / 多模型回测**。无框架、无后端，原生 HTML/CSS/JS + 本地 Chart.js；GitHub Actions 自动部署 GitHub Pages。

## 启动

```bash
node scripts/serve.mjs        # 或 npm start → http://127.0.0.1:5173/
node scripts/check.mjs        # 数据断言 + 预测模型单测（56 项）
npm run release               # check + dist，发布前本地自检
```

- 服务器绑定 `127.0.0.1`，默认 5173 端口，被占用时自动顺延并打印实际地址。
- 文本资源在传输时自动 brotli/gzip 压缩（能源 JSON 20.7 MB → 约 1.0 MB），并带 ETag 协商缓存。
- 也可直接用 `file://` 打开 `index.html`：fetch 失败时自动回退到 `data/*.js`（`window.__CARBON__` 等）。

## 分享与部署

- **公网（已配置）**：<https://starplume141592.github.io/carbon-query/>。仓库 `main` 分支推送后，`.github/workflows/deploy.yml` 自动跑 56 项断言、构建 `dist/`、部署 GitHub Pages；测试失败不会覆盖线上。
- **访问范围**：GitHub Pages 只发布 `dist/`（`index.html`、`assets/`、`data/*.json`、SEO 文件）；`scripts/`、`docs/`、原始 Excel、论文不会进入公开站点。
- **更新**：数据更新跑 `npm run convert`，政策更新跑 `npm run policies`，结构更新直接改 `index.html` / `assets/*.js`；统一 `npm run release` 后提交推送。完整 runbook 见 `DEPLOY.md`。
- **稳定性**：构建号写入 footer 与 `data/build.json`；数据请求带 `?v=<buildId>` 绕开旧缓存；`.github/workflows/health.yml` 每日检查公开站点的首页、构建号、碳清单、政策库与 sitemap。
- **回滚**：Actions 里重跑上一版成功 workflow，或 `git revert` 对应 commit。
- **本地分享**：`$env:HOST="0.0.0.0"; npm start`，启动日志打印局域网 IPv4 地址；校园网/公共 Wi-Fi 若开 AP 隔离，设备之间仍互不可达。
- **自定义域名**：Settings → Pages 绑定域名，仓库 Actions 变量设 `SITE_URL=https://域名`，重跑部署 workflow；`canonical`、`og:image`、`sitemap` 会使用新域名。
- **只暴露站点本身（本地服务器）**：`scripts/serve.mjs` 白名单拒绝 `/scripts/`、`/docs/`、`/.policy-parts/`、`CLAUDE.md`、`data/*.xlsx`；新增资源目录时同步改白名单。

## 数据流水线

```bash
node scripts/convert_inventory.mjs   # Excel → JSON + .js 回退
node scripts/build_policies.mjs      # .policy-parts/*.json → data/policies.json + .js
```

- 碳排放 Excel 放 `data/`，能源清单 Excel 放 `data2/`；两者都不进 git（见 `.gitignore`）。
- `convert_inventory.mjs` 为自实现的 xlsx 解析器，**同时生成 `data/*.js` 回退文件**（file:// 模式依赖它）。
- `build_policies.mjs` 只做机械合并与规则抽取，不新增政策事实；输入是 `.policy-parts/policy-*.json`（人工检索结果），输出含 `aggregate` 政策锚点。
- `data/validation.json` 是人工核对后的 2023 官方口径资料（CEADs 发布状态、国家统计局/国务院原文与链接），配套 `.js` 用于 file://；改一处要同步另一处。

## 数据文件

| 文件 | 内容 | 加载时机 |
|---|---|---|
| `data/carbon-inventory.json` / `.js` | 碳排放：`meta/provinces/byYear[年][省] = {total, sectors[]}` | 首屏必需 |
| `data/energy-inventory.json` / `.js` | 能源：`byYear[年][省] = {summary:{finalConsumption,totalConsumption}, sectors[{fuels[]}]}` | 后台懒加载（20.7 MB） |
| `data/policies.json` / `.js` | 政策库：30 省 × 38 份文件，含核验状态、原文链接、达峰锚点 | 与碳清单并行 |
| `data/regions.json` / `.js` | 清单外 4 个地区（西藏、香港、澳门、台湾）的排放总量 | 与碳清单并行 |
| `data/validation.json` / `.js` | 2023 官方口径核对：CEADs 碳/能源清单发布状态、官方原文、口径告警 | 与碳清单并行（「模型与校验」页使用） |
| `data/china-provinces.json` / `.js` | 省级边界 GeoJSON（DataV.GeoAtlas，582 KB），供排放地图投影用 | 首次打开地图时懒加载 |

政策库字段：`docs[].{title,docNo,issuer,issuedAt,category,url,sourceType,verified,peakStatement,goals[],summary,commitment,analysis}`，
`provinces[].aggregate` 是给预测引擎用的政策锚点（`peakYear / declineRate / peakSentence / scope / sourceVerified`）。

清单外地区字段：`regions[].{name,basis,confidence,sectoral,series[{year,value}],sources[],note}`。
这些地区**只有总量、没有分部门拆分**，口径与 CEADs 分部门清单不同（香港/台湾为 CO₂e 温室气体总量、西藏为约数、澳门为第三方化石燃料估算），
因此不进入排名、对比、行业分析与趋势预测；界面用虚线卡片和「口径不同」标注区分。

> **数据覆盖**：分部门碳清单为 2010–2022（`meta.coverage` 与 `meta.generatedAt` 由转换脚本写入）。
> CEADs 于 2026-11-16 发布的是 **2023 年省级能源清单**；**2023 年省级碳排放清单尚未发布**（最新碳清单为 2022，2025-09-20 发布）。
> 因此站内不含 2023 年碳数据，也不把能源清单反推成碳排放——排放因子、部门归并与水泥过程排放都要重选，结果会变成「本站估算」而非「官方实绩」。
> 2023 年全国口径校验与 2022 年留出检验见 `#/validation`；把新 Excel 放进 `data/`、`data2/` 后运行 `npm run convert` 即可扩展，无需改代码。
> 分部门口径的 2024/2025 年数据尚未发布，站内不做外推填充。

## 代码结构

- `index.html` — 标记 + 浅色多色设计系统的全部 CSS（纸底 `#f4f5f0`、墨字、蓝/绿/黄三色强调 + 渐变；KPI 四色顶线、地图蓝→绿→黄分级；含响应式与打印样式），不含业务 JS
- `assets/app.js` — 应用主逻辑：页面注册表、数据加载、9 个页面渲染（含地图投影与 2023 校验）、交互、转场、路由、可分享查询 URL 与 CSV 导出；内置线性 SVG 图标表（`ICONS`/`iconSvg`）与图表浅色调色板（`CHART_COLORS`/`chartDefaults`）
- `assets/forecast-model.js` — 预测引擎 + 政策文本规则，UMD 写法（浏览器 `window.CarbonForecast` / Node `require`），7 个可比模型 + 政策锚定 + 回测，可单测
- `assets/vendor/chart.umd.min.js` — 本地 Chart.js 4.4.1（MIT），不依赖 CDN；`CHARTJS-LICENSE.md` 为许可证
- `scripts/build-dist.mjs` — 打包 `dist/`：注入 buildId / 站点 URL，生成 `robots.txt`、`sitemap.xml`、`404.html`、`.nojekyll`、`data/build.json`
- `.github/workflows/deploy.yml` — 推送 main 后跑断言、构建并部署 GitHub Pages
- `.github/workflows/health.yml` — 每日检查公开站点、构建号、碳清单、政策库与 sitemap
- `README.md` / `DEPLOY.md` — 公开项目说明与发布/回滚 runbook
- `scripts/serve.mjs` — 静态服务器：压缩、ETag、异常兜底、路径校验
- `scripts/convert_inventory.mjs` — ETL（Excel → JSON/JS）
- `scripts/build_policies.mjs` — 政策库合并与规则抽取
- `scripts/check.mjs` — 数据断言与模型单测（56 项）
- `.policy-parts/` — 政策检索的原始 JSON（政策库的可追溯来源）
- `assets/brand/` — 品牌资产：ComfyUI 生成的球形标记（`mark-512/128/64/32.png`）、简化矢量 `favicon.svg`、位图回退 `favicon-32/64.png`、`apple-touch-180.png`、分享卡 `og-1200x630.png`，以及报头底纹 `masthead-mesh.jpg`（三色晕染、已兑白 45%，CSS 里与渐变 multiply 混合）。`og:image` 在构建时由 `__SITE_URL__` 注入为绝对 URL；部署到新域名后设置 `SITE_URL` 重新构建。
- `docs/screenshots/` — 各页面真实渲染截图（1600px / 430px）

## 页面

侧边栏四个分组、九个页面：**概览**（首页 / 省份总览）、**分析**（数据查询 / 省份对比 / 行业分析 / 排放地图）、**预测**（趋势预测 / 模型与校验）、**政策**（政策文件）。

- 路由用 `#/page`，刷新与前进后退可用；每个页面的查询结果与视图模式分别保存（`state.lastQueryByPage`）。
- **查询结果可分享**：提交后地址栏写成 `#/data?province=Guangdong&year=2019&type=energy`、`#/compare?provinces=A,B&year=2019`、`#/industry?category=utilities&year=2019`、`#/forecast?province=Shanxi&until=2030&model=ensemble`；深链在数据加载后由 `applyDeepLink()` 还原下拉框并直接渲染，打开深链时不自动滚动（`state.suppressScroll`）。
- 首页：全国年度总量、同比、Top5、政策动态、入口卡片、清单外地区卡片、数据覆盖说明。
- 政策页：省份 pills + 类别 + 搜索 + 只看已核验；选中省份显示政策锚点卡（达峰年、下降节奏、原文引用、核验状态）与"用该省做预测"。
- 预测页：统计曲线 + 政策路径融合 + 不确定区间 + 回测三档（当前模型/旧线性/持平）；方法区可切换 7 个模型，默认保留论文口径的 Theil–Sen，模型参数与来源全部展示。
- **模型与校验页**（`#/validation`）：2023 官方数据核对（省级碳清单未发布、2023 能源清单已发布、全国强度持平）、2023 各模型增速 vs 官方口径推算、2023 分省一步预测（前 5/后 5，含历史达峰状态）、2022 留出散点与 30 省误差表、1/1–3 年与留出 MAPE 对比、2023/2030 合计、CSV 下载（面板/分部门/留出/模型/政策锚点）与来源清单。
- 侧边栏可收起（`.app-layout.sidebar-collapsed`，状态存 `localStorage["carbonQuery.sidebarCollapsed"]`）；≤900px 变成顶部横向导航，≤560px 去图标去标识、9 个入口换成两行，避免最后一个入口被裁掉。
- 搜索框在报头（masthead）内、文档流中，不做 fixed 定位，因此不会压住标题或状态栏。
- 表格容器 `.table-wrap` 用 `width: fit-content; max-width: 100%`：窄表贴着内容收拢，宽表（分部门能源消费，20+ 列）横向滚动；数值列表头统一加 `.num` 右对齐。
- **排放地图**（`#/map`）：`buildGeoShapes()` 把 GeoJSON 墨卡托投影成 SVG 路径（主图剔除 17°N 以南的岛礁，另由右下角「南海诸岛」插图交代），按 20/40/60/80 分位分 5 档蓝→绿→黄填色；悬停更新读数、点击开省份速览。港澳台与西藏按清单外口径画虚线灰块，不参与配色与排名。
- **省份速览抽屉**（`.prov-drawer`）：从总览卡片或地图省份点开，含排放总量/同比/全国排名、13 年折线、前 5 部门条形与「查看清单 / 看预测」入口；支持 ESC、遮罩关闭，打开时锁背景滚动。
- **页面转场**：`switchToPage()` 换页时播 250ms 墨色面板（`#pageVeil`）遮蔽再退场；`prefers-reduced-motion` 下直接换页。
- **复制链接**：结果区右上角 `#copyLink` 复制当前深链，底部 `.toast` 给出「已复制」反馈（Clipboard API 失败时回退 `execCommand`）。
- **说明性长文默认不出现**：口径/来源/方法等 `.unit-note` 段落统一隐藏，只保留两处必须交代的（能源品种单位、清单外地区口径），对应元素加 `.is-kept`；要放出某条说明时改这一处即可。

## 预测方法（`assets/forecast-model.js`）

1. 默认模型：近 8 年窗口 + Theil–Sen 稳健斜率（抗 2020 疫情这类离群年），斜率按 R² 收缩（下限 0.25），远期增量按 φ=0.82 阻尼；
2. 多模型对照：`naive` 持平、`linear` 全窗口线性、`theil-sen`、`log-damped` 对数阻尼、`ar1` 差分自回归、`holt` 阻尼指数平滑、`ensemble` 三模型等权集成；所有模型共用同一套回测口径；
3. 政策锚定：按句子规则从政策原文抽取达峰年与达峰后节奏（"稳中有降"→1.0%/年、"持续下降"→2.0%/年），生成政策路径；
4. 融合：`综合 = (1−α)·统计 + α·政策`，α 随步长从 0.2 升到 0.72；历史已过峰的省份不叠加（避免把预测抬高）；
5. **预测期一致性**：统计路径与政策路径先算到 `max(untilYear, 政策达峰年)` 再裁到 `untilYear`，避免「预测到 2025」与「预测到 2030」在 2023 年给出不同数值；
6. 区间：统计残差与政策不确定性按平方和合成；`backtest()` 保留论文口径的 3 年逐点回测，`compareModels()` 提供 1–3 年多起点、多模型与留出年检验。

已知结果（2026-12 重算）：

- 1 年期（2019–2022）30 省平均 MAPE：持平 4.51%、Theil–Sen 4.32%、AR(1) 4.19%、集成 4.24%；
- 1–3 年期：持平 5.93%、Theil–Sen 5.48%、AR(1) 5.13%、集成 5.26%；
- 2022 年留出（训练到 2021）：Theil–Sen 4.19%、集成 4.18%、Holt 3.93%；
- **2023 年校验**：本站 30 省合计 +1.39%（11,567.5 Mt），官方口径推算约 +5.2%（GDP +5.2% × 单位 GDP CO₂ 持平），低 3.8 个百分点；7 个模型的 2023 增速全在 +0.04%–+2.04%，没有模型能提前看到 2022 低基数后的反弹；
- 2030 年 30 省合计：默认 12,240.5 Mt（+7.3%）；7 个模型从 11,493.7 到 13,030.2 Mt，跨度约 13%，是模型不确定性的直接证据。

结论：换更复杂的模型不会把 2023 年从 +1.4% 变成 +5.2%；短期误差的瓶颈是**缺少活动水平数据与拐点信息**，不是模型类别。界面据此把 2023 校验、2022 留出与 2030 模型区间并列展示，不把 4.x% 的 MAPE 包装成精确预测。

## 已知限制

- **2023 年省级碳清单缺失**：CEADs 最新碳清单为 2022；2023 年只有能源清单。页面对 2023 年不做省级官方对比，只做全国口径一致性检验与 2022 留出检验；全国 +5.2% 是由官方两条表述推算的增速，不是官方排放总量。
- 本地没有 2023 及以后的碳 Excel；下载到新清单后运行 `npm run convert` 即可扩展数据页。「模型与校验」页的 2023/2022 对照是为当前数据写的，接入 2023 碳清单后要把 `buildValidation` 里的校验年（2023）与留出年（2022）改成新末年和前一年，并重算全国口径。
- 清单外 4 个地区只有总量、没有分部门数据，口径各不相同（见上表说明），不参与任何跨省计算；澳门的绝对数值来自第三方估算，置信度标为 `low`。
- 能源品种物理单位不同（万吨 / 亿立方米 / 亿千瓦时 / 百亿千焦 / 万吨标准煤），**不能同轴相加或比较**；界面只把同单位品种放进一张图，其余进表格。
- 政策库 38 份文件中 35 份已核验全文/主要目标，3 份仅有检索摘要（`verified: false`，界面标"仅摘要"）：湖北、宁夏实施意见、新疆实施方案。
- 政策库只覆盖 30 个省区市，未收录西藏/香港/澳门/台湾的气候文件（已定位到《西藏自治区碳达峰实施方案》《香港气候行动蓝图2050》《澳门长期减碳策略》《臺灣2050淨零排放路徑》，但未取得可核验全文）。
- 政策锚点以省级文件为主；新疆因省级方案全文不可达，锚点来自其工业领域方案（界面标"行业口径"）。
- 政策抽取只认原文中"年份 + 达峰/达到峰值"的共现句，文件没写年份就不推断（例：山西实施方案的"力争达到峰值"无年份，靠其实施意见的 2030 年）。
- **没有人口/GDP/能源活动水平面板**，因此暂不做人均、碳强度、Kaya 分解；这些是比换模型更值得补的数据维度。
- 年度样本只有 13 个点，LSTM/Transformer/Prophet 一类模型无法可靠验证；本项目只用适合短年度序列的统计模型，并在页面上解释原因。
- GitHub Pages 对 HTML/JSON 通常有约 10 分钟缓存；构建号查询参数只能保证新构建的数据 URL 变化，不能让已缓存的旧 HTML 立刻失效。需要秒级生效/自定义 header 时改用 Cloudflare Pages。
- Chart.js 已本地化到 `assets/vendor/chart.umd.min.js`，不再依赖 CDN；5 个 CSV 在浏览器本地生成，没有后端。

## 待办

- [ ] 下载 CEADs 2023 年省级**碳排放** Excel，重跑 `npm run convert`，并把「模型与校验」页的校验年/留出年改到新末年与上一年（当前为 2023 校验 / 2022 留出）
- [ ] 补省级人口与 GDP 面板，做人均排放、碳排放强度与 Kaya 分解（面向科研用户）
- [ ] 2023 年省级能源清单接入（可选）：单独做「能源→碳」复算，并在页面标明与官方碳清单的口径差
- [x] 数据地图（省份填色，`#/map`，DataV 边界 + 分位配色 + 省份速览抽屉）
- [x] CSV 导出（省级面板、分部门面板、2022 留出、模型指标、政策锚点）
- [ ] 同比增幅/降幅分析
- [ ] 能源数据结构归一化（燃料字典 + 值数组，可把 20 MB 降到约 2 MB）与按年拆文件
- [ ] 政策库增量更新流程（新增年份文件时的复核清单）

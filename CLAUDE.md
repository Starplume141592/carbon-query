# 省级分部门碳排放与能源查询网站

基于 CEADs 中国省级分部门碳/能源清单（30 个省区市，2010–2022）的单页应用，附带**省级碳达峰政策库**与**政策锚定的趋势预测**。无构建步骤，原生 HTML/CSS/JS + Chart.js。

## 启动

```bash
node scripts/serve.mjs        # 或 npm start → http://127.0.0.1:5173/
node scripts/check.mjs        # 数据断言 + 预测模型单测（39 项）
```

- 服务器绑定 `127.0.0.1`，默认 5173 端口，被占用时自动顺延并打印实际地址。
- 文本资源在传输时自动 brotli/gzip 压缩（能源 JSON 20.7 MB → 约 1.0 MB），并带 ETag 协商缓存。
- 也可直接用 `file://` 打开 `index.html`：fetch 失败时自动回退到 `data/*.js`（`window.__CARBON__` 等）。

## 数据流水线

```bash
node scripts/convert_inventory.mjs   # Excel → JSON + .js 回退
node scripts/build_policies.mjs      # .policy-parts/*.json → data/policies.json + .js
```

- 碳排放 Excel 放 `data/`，能源清单 Excel 放 `data2/`；两者都不进 git（见 `.gitignore`）。
- `convert_inventory.mjs` 为自实现的 xlsx 解析器，**同时生成 `data/*.js` 回退文件**（file:// 模式依赖它）。
- `build_policies.mjs` 只做机械合并与规则抽取，不新增政策事实；输入是 `.policy-parts/policy-*.json`（人工检索结果），输出含 `aggregate` 政策锚点。

## 数据文件

| 文件 | 内容 | 加载时机 |
|---|---|---|
| `data/carbon-inventory.json` / `.js` | 碳排放：`meta/provinces/byYear[年][省] = {total, sectors[]}` | 首屏必需 |
| `data/energy-inventory.json` / `.js` | 能源：`byYear[年][省] = {summary:{finalConsumption,totalConsumption}, sectors[{fuels[]}]}` | 后台懒加载（20.7 MB） |
| `data/policies.json` / `.js` | 政策库：30 省 × 38 份文件，含核验状态、原文链接、达峰锚点 | 与碳清单并行 |
| `data/regions.json` / `.js` | 清单外 4 个地区（西藏、香港、澳门、台湾）的排放总量 | 与碳清单并行 |

政策库字段：`docs[].{title,docNo,issuer,issuedAt,category,url,sourceType,verified,peakStatement,goals[],summary,commitment,analysis}`，
`provinces[].aggregate` 是给预测引擎用的政策锚点（`peakYear / declineRate / peakSentence / scope / sourceVerified`）。

清单外地区字段：`regions[].{name,basis,confidence,sectoral,series[{year,value}],sources[],note}`。
这些地区**只有总量、没有分部门拆分**，口径与 CEADs 分部门清单不同（香港/台湾为 CO₂e 温室气体总量、西藏为约数、澳门为第三方化石燃料估算），
因此不进入排名、对比、行业分析与趋势预测；界面用虚线卡片和「口径不同」标注区分。

> **数据覆盖**：清单为 2010–2022（`meta.coverage` 与 `meta.generatedAt` 由转换脚本写入）。
> CEADs 已于 2026-11-16 更新 2023 年省级清单，但本仓库 `data/`、`data2/` 只有 2010–2022 的 Excel，
> 因此页面不含 2023 年数据。把新 Excel 放进对应目录后运行 `npm run convert` 即可自动扩展，无需改代码。
> 分部门口径的 2024/2025 年数据尚未发布，站内不做外推填充。

## 代码结构

- `index.html` — 标记 + 全部 CSS（~1000 行），不含业务 JS
- `assets/app.js` — 应用主逻辑：页面注册表、数据加载、7 个页面渲染、交互与路由
- `assets/forecast-model.js` — 预测引擎 + 政策文本规则，UMD 写法（浏览器 `window.CarbonForecast` / Node `require`），可单测
- `scripts/serve.mjs` — 静态服务器：压缩、ETag、异常兜底、路径校验
- `scripts/convert_inventory.mjs` — ETL（Excel → JSON/JS）
- `scripts/build_policies.mjs` — 政策库合并与规则抽取
- `scripts/check.mjs` — 数据断言与模型单测
- `.policy-parts/` — 政策检索的原始 JSON（政策库的可追溯来源）

## 页面

侧边栏四个分组、七个页面：**概览**（首页 / 省份总览）、**分析**（数据查询 / 省份对比 / 行业分析）、**预测**（趋势预测）、**政策**（政策文件）。

- 路由用 `#/page`，刷新与前进后退可用；每个页面的查询结果与视图模式分别保存（`state.lastQueryByPage`）。
- 首页：全国年度总量、同比、Top5、政策动态、入口卡片、清单外地区卡片、数据覆盖说明。
- 政策页：省份 pills + 类别 + 搜索 + 只看已核验；选中省份显示政策锚点卡（达峰年、下降节奏、原文引用、核验状态）与"用该省做预测"。
- 预测页：统计曲线 + 政策路径融合 + 不确定区间 + 回测三档（模型/旧线性/持平），方法参数全部展示。
- 侧边栏可收起（`.app-layout.sidebar-collapsed`，状态存 `localStorage["carbonQuery.sidebarCollapsed"]`）；小屏自动变成横向 chips。
- 搜索框在 header 内、文档流中，不再是 fixed 定位，因此不会压住标题或状态栏。
- 宽表格（分部门能源消费，20+ 列）用 `width: max-content` + 首列 sticky + `nowrap`，横向滚动而不是把首列挤成竖排。

## 预测方法（`assets/forecast-model.js`）

1. 近 8 年窗口 + Theil–Sen 稳健斜率（抗 2020 疫情这类离群年）；
2. 斜率按 R² 收缩（下限 0.25），低信噪比序列趋近"持平"；
3. 阻尼趋势：远期增量按 φ=0.82 衰减，避免线性外推无限增长；
4. 政策锚定：按句子规则从政策原文抽取达峰年与达峰后节奏（"稳中有降"→1.0%/年、"持续下降"→2.0%/年），生成政策路径；
5. 融合：`综合 = (1−α)·统计 + α·政策`，α 随步长从 0.2 升到 0.72；历史已过峰的省份不叠加（避免把预测抬高）；
6. 区间：统计残差与政策不确定性按平方和合成；回测用 1–3 年滚动原点，同时给出旧线性模型与"持平"基准的 MAPE。

已知结果：30 省 1–3 年滚动回测均值 MAPE ≈ 4.6%（旧线性 5.5%，持平基准 4.7%），**只略优于持平**——说明短期可预测性有限，这一点在界面上如实标注。

## 已知限制

- **清单只到 2022 年**：本地没有 2023 及以后的 Excel，页面对 2023–2026 不做任何推断填充；数据覆盖与更新入口在首页「数据覆盖与更新」块。
- 清单外 4 个地区只有总量、没有分部门数据，口径各不相同（见上表说明），不参与任何跨省计算；澳门的绝对数值来自第三方估算，置信度标为 `low`。
- 能源品种物理单位不同（万吨 / 亿立方米 / 亿千瓦时 / 百亿千焦 / 万吨标准煤），**不能同轴相加或比较**；界面只把同单位品种放进一张图，其余进表格。
- 政策库 38 份文件中 35 份已核验全文/主要目标，3 份仅有检索摘要（`verified: false`，界面标"仅摘要"）：湖北、宁夏实施意见、新疆实施方案。
- 政策库只覆盖 30 个省区市，未收录西藏/香港/澳门/台湾的气候文件（已定位到《西藏自治区碳达峰实施方案》《香港气候行动蓝图2050》《澳门长期减碳策略》《臺灣2050淨零排放路徑》，但未取得可核验全文）。
- 政策锚点以省级文件为主；新疆因省级方案全文不可达，锚点来自其工业领域方案（界面标"行业口径"）。
- 政策抽取只认原文中"年份 + 达峰/达到峰值"的共现句，文件没写年份就不推断（例：山西实施方案的"力争达到峰值"无年份，靠其实施意见的 2030 年）。
- Chart.js 走 CDN，离线环境图表不可用（页面会给出提示）；如需完全离线，把 `chart.umd.min.js` 放到 `assets/` 并改引用。

## 待办

- [ ] 下载 CEADs 2023 年省级清单 Excel 并重跑 `npm run convert`（代码已就绪）
- [ ] 数据地图（省份填色）
- [ ] 同比增幅/降幅分析
- [ ] CSV/Excel 导出
- [ ] 能源数据结构归一化（燃料字典 + 值数组，可把 20 MB 降到约 2 MB）与按年拆文件
- [ ] 政策库增量更新流程（新增年份文件时的复核清单）

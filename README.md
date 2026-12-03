# 省级分部门碳排放与能源查询

面向公众与科研爱好者的省级碳数据查询站：把 CEADs 中国省级分部门碳排放/能源清单（30 个省区市，2010–2022）、省级碳达峰政策库、政策锚定的趋势预测，以及 **2023 官方口径校验 / 2022 留出检验 / 多模型回测** 放在同一个静态站点里。

**在线访问：** <https://starplume141592.github.io/carbon-query/>

> 2023 年省级官方碳排放清单尚未发布。站点不把 2023 年能源清单反推成碳数据；2023 年只做全国口径一致性检验（GDP +5.2%、单位 GDP CO₂ 持平 → 隐含排放约 +5.2%），并用 2022 年做真正的样本外检验。详见站内「模型与校验」页。

## 功能

- 分部门碳清单 / 能源清单查询、省份对比、行业排名、排放地图
- 30 省碳达峰政策库，含原文链接、核验状态与达峰锚点
- 趋势预测：Theil–Sen 稳健趋势 + 政策锚定 + 不确定区间；7 个模型可切换
- 模型与校验：2023 全国口径校验、2022 留出误差、1/1–3 年 MAPE、2030 模型区间
- 研究数据导出：省级年度面板、分部门面板、2022 留出、模型指标、政策锚点（CSV）

## 本地运行

```bash
node scripts/serve.mjs     # http://127.0.0.1:5173/
node scripts/check.mjs     # 56 项数据/模型断言
```

也可以直接用 `file://` 打开 `index.html`：fetch 失败时会回退到 `data/*.js`。

## 更新内容

数据更新：

```bash
# 1. 把新的年度 Excel 放进 data/（碳）或 data2/（能源）
node scripts/convert_inventory.mjs
node scripts/check.mjs
npm run dist
```

政策更新：

```bash
# 修改 .policy-parts/policy-*.json 后
node scripts/build_policies.mjs
node scripts/check.mjs
npm run dist
```

页面结构 / 功能更新：直接修改 `index.html`、`assets/app.js`、`assets/forecast-model.js`，跑 `npm run check && npm run dist`。

## 发布

仓库已配置 GitHub Actions：

1. 推送到 `main`；
2. `.github/workflows/deploy.yml` 自动执行 56 项断言、构建 `dist/`、部署 GitHub Pages；
3. 任何测试失败都不会发布，线上保留上一版；
4. 需要回滚时，在 Actions 里重跑上一版成功的 workflow，或 revert 对应 commit。

`dist/` 只包含 `index.html`、`assets/`、`data/*.json` 与 `robots.txt`/`sitemap.xml`/`404.html`，不会把脚本、Excel、论文或截图发布到站点。

自定义域名：在仓库 Settings → Pages 绑定域名，并把仓库变量 `SITE_URL` 设为 `https://你的域名`，再重新运行部署 workflow（`canonical`、`og:image`、`sitemap` 会随之更新）。

## 目录

| 路径 | 作用 |
|---|---|
| `index.html` | 页面标记与全部 CSS |
| `assets/app.js` | 页面注册、数据加载、9 个页面渲染、CSV 导出 |
| `assets/forecast-model.js` | 预测引擎、政策文本规则、多模型回测 |
| `assets/vendor/chart.umd.min.js` | 本地 Chart.js 4.4.1（MIT），不依赖 CDN |
| `data/*.json` | 站点运行时数据 |
| `data/*.xlsx` | 原始 Excel（不进入 git） |
| `scripts/` | ETL、断言、静态服务器、构建 |
| `.github/workflows/` | 自动部署与公开站点健康检查 |

## 数据与引用

- 碳排放/能源清单：CEADs 中国碳核算数据库，2010–2022，30 个省区市；使用请遵循 CEADs 的非商业使用说明与引用规范。
- 政策文件：各省政府/发改委官网，站内逐份标注核验状态与原文链接。
- 2023 全国口径：国家统计局《2023 年国民经济和社会发展统计公报》、国务院《2023 年度环境状况和环境保护目标完成情况的报告》。
- Chart.js：MIT License，见 `assets/vendor/CHARTJS-LICENSE.md`。

## 已知限制

- 2023 年省级碳清单未发布，站内没有 2023 年省级官方实绩；
- 没有人口/GDP/能源活动水平面板，暂不做人均、碳强度与 Kaya 分解；
- 13 个年度点不足以可靠训练 LSTM/Transformer，站内只使用适合短年度序列的统计模型；
- 政策锚点只使用原文中明确写出的达峰年份与节奏，不做推断。

# 省级分部门碳排放与能源查询网站

## 项目概览
基于 CEADs 中国省级分部门碳/能源清单的单文件 SPA 网站，覆盖 30 个省区市 2010–2022 年数据。无框架，原生 HTML/CSS/JS + Chart.js。

## 启动方式
```bash
node scripts/serve.mjs          # 启动本地服务器 → http://localhost:5173
```

## 数据转换
原始 Excel → JSON/JS 回退文件：
```bash
node scripts/convert_inventory.mjs
```
- 碳排放 Excel 放入 `data/` 目录
- 能源清单 Excel 放入 `data2/` 目录
- 输出：`data/carbon-inventory.json` + `.js`，`data/energy-inventory.json` + `.js`

## 架构

### 文件职责
- `index.html` — 全部 HTML + CSS + JS（~1380行），单文件应用
- `data/carbon-inventory.json` — 碳排放数据（fetch 优先加载）
- `data/carbon-inventory.js` — `window.__CARBON__` 回退（file:// 协议兼容）
- `data/energy-inventory.json` — 能源数据（懒加载：仅在用户查询能源/预测时加载）
- `data/energy-inventory.js` — `window.__ENERGY__` 回退
- `scripts/serve.mjs` — 静态文件服务器，CORS 放行，端口 5173
- `scripts/convert_inventory.mjs` — ETL 脚本：Excel → JSON

### 数据结构

**carbon 对象：**
```
meta: { unit, unitZh, source, years: [2010..2022] }
provinces: { "Shanghai": {id, name}, ... }     // 30个省
byYear[year][provinceId]: { total, sectors: [{name, nameZh, value}, ...] }
```

**energy 对象：**
```
meta: { source, note, years }
provinces: { ... }                              // 同上
byYear[year][provinceId]: {
  summary: {
    finalConsumption: [{id, name, nameZh, unit, unitZh, value}, ...],   // 20+ 能源品种
    totalConsumption: [...]
  },
  sectors: [{ name, nameZh, fuels: [{id, name, nameZh, unit, unitZh, value}, ...] }, ...]
}
```

### JS 架构（index.html 内联脚本）

**全局状态：**
- `carbon` / `energy` — 已加载的数据对象
- `currentMode` — `"data"` | `"forecast"` （当前双模式）
- `viewMode` — `"both"` | `"chart"` | `"table"`
- `lastQuery` — `{type, rawRecord, provinceId, year, categoryId, ...}` 用于重新渲染
- `chartInstances` — Chart.js 实例数组，用于跨模式销毁

**核心函数流水线：**
1. `loadInventory()` → 加载 carbon → `initSelectors()` → 后台 `ensureEnergy()`
2. `handleQuery()` → 验证输入 → `destroyCharts()` → 按模式分派渲染
3. `renderLastQuery()` → 筛选条件变更时重新渲染（行业分类、查看模式切换等）
4. 渲染函数：`renderCarbonResult()` / `renderEnergyResult()` / `renderForecastResult()`

**行业分类映射：** `getIndustryCategory(sectorName)` 通过英文正则匹配将 CEADs 部门归入 9 大类：agriculture, mining, manufacturing, utilities, construction, transport, trade, other_service, residential。

## 设计系统
- 暗色主题，CSS 变量定义在 `:root`
- 主色调：绿色 `#3d9a6e`（碳排放）/ 蓝色 `#5bb8e8`（能源）
- 侧边栏 `240px`，sticky 定位
- Chart.js 全局默认配置在 `chartDefaults()`
- 响应式断点：900px / 768px / 560px / 480px / 360px

## 待办：多级页面改造
计划将 2 页导航扩展为 5 页：省份总览、数据查询、省份对比、行业分析、趋势预测。
详见 `.claude/progress.md`。

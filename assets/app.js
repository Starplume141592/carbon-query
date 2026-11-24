/*!
 * app.js — 省级碳排放与能源查询 · 应用主逻辑
 *
 * 数据流：carbon（必选）→ policies（政策库）→ energy（后台懒加载）
 * 依赖：assets/forecast-model.js（window.CarbonForecast）
 *
 * 说明：所有数据来自 data/*.json，文本一律经 esc() 转义后再进 innerHTML。
 */
(function () {
  "use strict";

  var CF = window.CarbonForecast;
  if (!CF) {
    document.body.insertAdjacentHTML(
      "afterbegin",
      '<div style="padding:1rem;margin:1rem;border:1px solid #c05555;border-radius:8px;color:#f0a8a8;background:#2a1515">' +
        "预测模型 assets/forecast-model.js 未加载，页面无法启动。" +
        "</div>"
    );
    throw new Error("CarbonForecast missing");
  }

  /* ============ 基础工具 ============ */
  var CHART_COLORS = [
    "#3d9a6e", "#5bb8e8", "#e8a84a", "#e85d6d", "#9b7ddb",
    "#6b8cae", "#56c9a8", "#f0a060", "#c77dff", "#78d4a8",
    "#ff8fab", "#a8d8ea"
  ];
  function colorAt(i, alpha) {
    var c = CHART_COLORS[((i % CHART_COLORS.length) + CHART_COLORS.length) % CHART_COLORS.length];
    return alpha == null ? c : c + alpha;
  }

  var ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  function esc(value) {
    if (value == null) return "";
    return String(value).replace(/[&<>"']/g, function (ch) { return ENTITIES[ch]; });
  }

  function fmt(n, digits) {
    if (n == null || !isFinite(n)) return "—";
    return Number(n).toLocaleString("zh-CN", {
      maximumFractionDigits: digits == null ? 2 : digits,
      minimumFractionDigits: 0
    });
  }
  function pct(n, digits) {
    if (n == null || !isFinite(n)) return "—";
    return (n >= 0 ? "+" : "") + n.toFixed(digits == null ? 2 : digits) + "%";
  }
  function qs(sel, root) { return (root || document).querySelector(sel); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  var REDUCED_MOTION = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ============ DOM ============ */
  var dom = {
    appLayout: qs("#appLayout"),
    sidebar: qs("#sidebar"),
    sidebarToggle: qs("#sidebarToggle"),
    coverageBadge: qs("#coverageBadge"),
    sidebarNav: qs("#sidebarNav"),
    panelLabel: qs("#panelLabel"),
    submitBtn: qs("#submitBtn"),
    form: qs("#queryForm"),
    provinceEl: qs("#province"),
    yearEl: qs("#year"),
    listTypeEl: qs("#listType"),
    industryCategoryEl: qs("#industryCategory"),
    forecastUntilEl: qs("#forecastUntil"),
    forecastScopeEl: qs("#forecastScope"),
    forecastFieldsEl: qs("#forecastFields"),
    forecastHintEl: qs("#forecastHint"),
    provinceFieldEl: qs("#provinceField"),
    yearFieldEl: qs("#yearField"),
    listTypeFieldEl: qs("#listTypeField"),
    categoryFieldEl: qs("#categoryField"),
    sortFieldEl: qs("#sortField"),
    viewModeFieldEl: qs("#viewModeField"),
    provinceMultiFieldEl: qs("#provinceMultiField"),
    provinceMultiListEl: qs("#provinceMultiList"),
    provinceMultiCountEl: qs("#provinceMultiCount"),
    viewModeEl: qs("#viewMode"),
    resultTitle: qs("#resultTitle"),
    resultMeta: qs("#resultMeta"),
    resultBody: qs("#resultBody"),
    searchInput: qs("#searchInput"),
    searchBtn: qs("#searchBtn"),
    dataStatus: qs("#dataStatus")
  };

  /* ============ 状态 ============ */
  var state = {
    carbon: null,
    policies: null,
    regions: null,
    energy: null,
    energyStatus: "idle", // idle | loading | ready | error
    energyError: null,
    pageId: "home",
    viewModeByPage: {},
    lastQueryByPage: {},
    charts: [],
    sortBy: "emission-desc",
    policyFilter: { province: "", category: "", q: "", verifiedOnly: false },
    forecastView: { showBand: true, showStat: false },
    selectedProvinces: []
  };

  var INDUSTRY_CATEGORIES = [
    { id: "all", label: "全部行业" }, { id: "agriculture", label: "农林牧渔水利" },
    { id: "mining", label: "采矿业" }, { id: "manufacturing", label: "制造业" },
    { id: "utilities", label: "电力、热力、燃气及水" }, { id: "construction", label: "建筑业" },
    { id: "transport", label: "交通运输仓储邮政" }, { id: "trade", label: "批发零售住宿餐饮" },
    { id: "other_service", label: "其他服务业" }, { id: "residential", label: "居民生活" }
  ];
  var POLICY_CATEGORIES = [
    { id: "", label: "全部类别" },
    { id: "碳达峰顶层设计", label: "碳达峰实施方案" },
    { id: "实施意见", label: "实施意见" },
    { id: "能源", label: "能源" },
    { id: "工业", label: "工业" },
    { id: "建筑", label: "城乡建设" },
    { id: "交通", label: "交通" },
    { id: "节能降碳", label: "节能降碳" }
  ];

  /* ============ 数据加载 ============ */
  function loadJSON(fetchUrl, scriptSrc, globalName) {
    if (window[globalName]) return Promise.resolve(window[globalName]);
    return fetch(fetchUrl)
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .catch(function () {
        return new Promise(function (resolve, reject) {
          var script = document.createElement("script");
          script.src = scriptSrc;
          script.onload = function () {
            var data = window[globalName];
            if (data) resolve(data);
            else reject(new Error(scriptSrc + " 已加载但未设置 " + globalName));
          };
          script.onerror = function () {
            reject(new Error("无法加载 " + scriptSrc + "；请用 node scripts/serve.mjs 启动本地服务后访问 http://127.0.0.1:5173/"));
          };
          document.head.appendChild(script);
        });
      });
  }

  function loadEnergy() {
    if (state.energy) return Promise.resolve(state.energy);
    if (state.energyStatus === "loading") return state.energyPromise;
    state.energyStatus = "loading";
    state.energyError = null;
    state.energyPromise = loadJSON("data/energy-inventory.json", "data/energy-inventory.js", "__ENERGY__")
      .then(function (data) {
        state.energy = data;
        state.energyStatus = "ready";
        updateDataStatus();
        rerenderAfterEnergy();
        return data;
      })
      .catch(function (err) {
        state.energyStatus = "error";
        state.energyError = err;
        updateDataStatus();
        var page = currentPage();
        if (page && page.needsEnergy && page.autoRender) page.render(lastParams(page));
        return null;
      });
    return state.energyPromise;
  }

  function rerenderAfterEnergy() {
    var page = currentPage();
    if (!page) return;
    // 只重渲依赖能源数据、且已有查询结果的页面，避免打断用户正在填写的表单
    if (page.needsEnergy && state.lastQueryByPage[page.id]) {
      page.render(state.lastQueryByPage[page.id]);
    } else if (page.energyRefresh) {
      page.energyRefresh();
    }
  }

  function updateDataStatus() {
    if (!dom.dataStatus) return;
    var bits = [];
    if (state.carbon) {
      var years = state.carbon.meta.years;
      bits.push("清单 " + years[0] + "–" + years[years.length - 1]);
    }
    if (state.regions) bits.push("清单外 " + Object.keys(state.regions.regions).length + " 地区");
    if (state.policies) bits.push("政策 " + state.policies.meta.totalDocs + " 份");
    if (state.energyStatus === "ready") bits.push("能源已加载");
    else if (state.energyStatus === "loading") bits.push("能源加载中…");
    else if (state.energyStatus === "error") bits.push("能源加载失败");
    dom.dataStatus.textContent = bits.join(" · ");
    dom.dataStatus.dataset.status = state.energyStatus;
    if (state.carbon && state.carbon.meta.generatedAt) {
      dom.dataStatus.title = "清单生成日期 " + state.carbon.meta.generatedAt;
    }
    if (dom.coverageBadge && state.carbon) {
      var c = state.carbon.meta.coverage;
      var from = c ? c.from : state.carbon.meta.years[0];
      var to = c ? c.to : state.carbon.meta.years.slice(-1)[0];
      dom.coverageBadge.textContent = "碳排放 · " + from + "–" + to;
    }
  }

  /* ============ 页面注册表 ============ */
  var PAGES = [
    {
      id: "home",
      label: "首页",
      icon: "🏠",
      navSection: "overview",
      panelLabel: "",
      submitLabel: "",
      resultTitle: "总览",
      visibleFields: [],
      requiredFields: [],
      autoRender: true,
      hidePanel: true,
      validate: function () { return { valid: true }; },
      render: function () { renderHome(); }
    },
    {
      id: "overview",
      label: "省份总览",
      icon: "🌍",
      navSection: "overview",
      panelLabel: "",
      submitLabel: "",
      resultTitle: "省份碳排放与能源总览",
      visibleFields: [],
      requiredFields: [],
      autoRender: true,
      hidePanel: true,
      needsEnergy: true,
      validate: function () { return { valid: true }; },
      render: function (params) { renderOverview(params || { sortBy: state.sortBy }); }
    },
    {
      id: "data",
      label: "数据查询",
      icon: "📊",
      navSection: "analysis",
      panelLabel: "查询条件",
      submitLabel: "查询",
      resultTitle: "查询结果",
      visibleFields: ["province", "year", "listType", "category", "viewMode"],
      requiredFields: ["province", "year"],
      validate: function (vals) {
        if (!vals.provinceId) return { valid: false, icon: "📍", message: "请选择省份" };
        if (!vals.year) return { valid: false, icon: "📅", message: "请选择年份" };
        return { valid: true };
      },
      render: function (params) { renderDataQuery(params); }
    },
    {
      id: "compare",
      label: "省份对比",
      icon: "⚖️",
      navSection: "analysis",
      panelLabel: "对比条件",
      submitLabel: "开始对比",
      resultTitle: "省份对比分析",
      visibleFields: ["provinceMulti", "year", "category"],
      requiredFields: ["provinceMulti", "year"],
      needsEnergy: true,
      validate: function (vals) {
        var ids = vals.selectedProvinceIds || [];
        if (ids.length < 2) return { valid: false, icon: "📍", message: "请至少选择 2 个省份" };
        if (ids.length > 5) return { valid: false, message: "最多选择 5 个省份" };
        if (!vals.year) return { valid: false, icon: "📅", message: "请选择年份" };
        return { valid: true };
      },
      render: function (params) { renderCompare(params); }
    },
    {
      id: "industry",
      label: "行业分析",
      icon: "🏭",
      navSection: "analysis",
      panelLabel: "行业分析条件",
      submitLabel: "查看排名",
      resultTitle: "行业碳排放排名",
      visibleFields: ["category", "year"],
      requiredFields: ["category", "year"],
      validate: function (vals) {
        if (!vals.categoryId || vals.categoryId === "all") return { valid: false, icon: "🏭", message: "请选择具体行业分类（非「全部行业」）" };
        if (!vals.year) return { valid: false, icon: "📅", message: "请选择年份" };
        return { valid: true };
      },
      render: function (params) { renderIndustry(params); }
    },
    {
      id: "forecast",
      label: "趋势预测",
      icon: "📈",
      navSection: "forecast",
      panelLabel: "预测条件",
      submitLabel: "开始预测",
      resultTitle: "趋势预测",
      visibleFields: ["province", "category", "forecastUntil", "forecastScope"],
      requiredFields: ["province"],
      needsEnergy: true,
      validate: function (vals) {
        if (!vals.provinceId) return { valid: false, icon: "📍", message: "请选择省份" };
        return { valid: true };
      },
      render: function (params) { renderForecast(params); }
    },
    {
      id: "policy",
      label: "政策文件",
      icon: "📜",
      navSection: "policy",
      panelLabel: "政策筛选",
      submitLabel: "",
      resultTitle: "省级碳排放政策库",
      visibleFields: [],
      requiredFields: [],
      autoRender: true,
      hidePanel: true,
      validate: function () { return { valid: true }; },
      render: function () { renderPolicy(); }
    }
  ];

  var SECTIONS = [
    { id: "overview", label: "概览" },
    { id: "analysis", label: "分析" },
    { id: "forecast", label: "预测" },
    { id: "policy", label: "政策" }
  ];

  function currentPage() {
    return PAGES.filter(function (p) { return p.id === state.pageId; })[0];
  }
  function pageById(id) {
    return PAGES.filter(function (p) { return p.id === id; })[0];
  }

  /* ============ 行业分类 ============ */
  function getIndustryCategory(sectorName) {
    var n = sectorName || "";
    if (/Farming|Forestry|Animal|Fishery|Water Conservancy/i.test(n)) return "agriculture";
    if (/Mining|Dressing|Extraction|Logging|Transport of Wood/i.test(n)) return "mining";
    if (n === "Construction") return "construction";
    if (/Electric Power|Steam|Hot Water|Supply of Gas|Tap Water|Gas Production/i.test(n)) return "utilities";
    if (/Transportation|Transport, Storage|Postal|Telecommunication/i.test(n)) return "transport";
    if (/Wholesale|Retail Trade|Catering/i.test(n)) return "trade";
    if (n === "Urban" || n === "Rural") return "residential";
    if (n === "Others" || n === "Other") return "other_service";
    if (/Processing|Production|Manufacturing|Industry|Products|Smelting|Machinery|Equipment|Chemical|Textile|Garments|Leather|Timber|Furniture|Papermaking|Printing|Cultural|Rubber|Plastic|Metal|Scrap|Beverage|Tobacco|Fiber|Pharmaceutical|Coking/i.test(n)) return "manufacturing";
    return "other_service";
  }
  function categoryLabel(id) {
    var hit = INDUSTRY_CATEGORIES.filter(function (c) { return c.id === id; })[0];
    return hit ? hit.label : "";
  }

  /* ============ 数据访问 ============ */
  function carbonAt(pid, year) {
    var y = state.carbon && state.carbon.byYear[String(year)];
    return y ? y[pid] : null;
  }
  function energyAt(pid, year) {
    var y = state.energy && state.energy.byYear[String(year)];
    return y ? y[pid] : null;
  }
  function provinceName(pid) {
    if (state.carbon && state.carbon.provinces[pid]) return state.carbon.provinces[pid].name;
    var r = regionById(pid);
    return r ? r.name : pid;
  }
  function regionOrder() {
    return (state.regions && state.regions.order) || [];
  }
  function isRegion(id) {
    return !!(state.regions && state.regions.regions && state.regions.regions[id]);
  }
  function regionById(id) {
    return state.regions && state.regions.regions ? state.regions.regions[id] : null;
  }
  function confidenceLabel(c) {
    return { high: "官方数据", medium: "官方开放数据", low: "第三方估算" }[c] || "口径待核";
  }
  function latestPoint(series) {
    if (!series || !series.length) return null;
    return series.slice().sort(function (a, b) { return (b.year || 0) - (a.year || 0); })[0];
  }
  function pointYearLabel(p) {
    return p.yearLabel || (p.year != null ? p.year + " 年" : "—");
  }
  function provinceList() {
    if (!state.carbon) return [];
    return Object.keys(state.carbon.provinces)
      .map(function (id) { return { id: id, name: state.carbon.provinces[id].name }; })
      .sort(function (a, b) { return a.name.localeCompare(b.name, "zh-CN"); });
  }
  function yearsOf() {
    return state.carbon ? state.carbon.meta.years.slice() : [];
  }
  function nationalTotal(year) {
    var sum = 0;
    Object.keys(state.carbon.provinces).forEach(function (pid) {
      var r = carbonAt(pid, year);
      if (r && r.total != null) sum += r.total;
    });
    return sum;
  }
  function carbonSeries(pid, categoryId) {
    return yearsOf().map(function (y) {
      var rec = carbonAt(pid, y);
      if (!rec) return null;
      if (categoryId === "all") return rec.total == null ? null : { year: y, value: rec.total };
      var hit = rec.sectors.filter(function (s) { return getIndustryCategory(s.name) === categoryId; });
      if (!hit.length) return null; // 该年该分类没有部门：返回空值，不要伪造 0
      return { year: y, value: hit.reduce(function (s, x) { return s + x.value; }, 0) };
    }).filter(Boolean);
  }
  function energySeries(pid, categoryId, fuelId) {
    return yearsOf().map(function (y) {
      var rec = energyAt(pid, y);
      if (!rec) return null;
      var value = null;
      if (categoryId === "all") {
        var f = (rec.summary && rec.summary.finalConsumption || []).filter(function (x) { return x.id === fuelId; })[0];
        value = f ? f.value : null;
      } else {
        var sum = 0, found = false;
        (rec.sectors || []).forEach(function (s) {
          if (getIndustryCategory(s.name) !== categoryId) return;
          var f = (s.fuels || []).filter(function (x) { return x.id === fuelId; })[0];
          if (f) { sum += f.value; found = true; }
        });
        value = found ? sum : null;
      }
      return value == null ? null : { year: y, value: value };
    }).filter(Boolean);
  }

  /* ============ 图表 ============ */
  function chartDefaults() {
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: REDUCED_MOTION ? false : { duration: 400 },
      plugins: {
        legend: { labels: { color: "#8b9cb3", font: { family: "'PingFang SC','Microsoft YaHei',sans-serif" } } }
      },
      scales: {
        x: { ticks: { color: "#8b9cb3" }, grid: { color: "rgba(45,58,79,0.4)" } },
        y: { ticks: { color: "#8b9cb3" }, grid: { color: "rgba(45,58,79,0.4)" } }
      }
    };
  }
  function destroyCharts() {
    state.charts.forEach(function (c) { try { c.destroy(); } catch (e) {} });
    state.charts = [];
  }
  function makeChart(canvasId, config) {
    var canvas = document.getElementById(canvasId);
    if (!canvas) return null;
    var chart = new Chart(canvas, config);
    state.charts.push(chart);
    return chart;
  }
  function afterRender(cb) {
    requestAnimationFrame(function () { requestAnimationFrame(cb); });
  }
  /* 预测页的图表配置在拼 HTML 时生成，等 DOM 挂载后再统一绘制 */
  var chartQueue = [];
  function flushCharts() {
    chartQueue.forEach(function (item) { makeChart(item.id, item.config); });
    chartQueue = [];
  }
  function scrollToResults() {
    var panel = qs(".result-panel");
    if (!panel) return;
    panel.scrollIntoView({ behavior: REDUCED_MOTION ? "auto" : "smooth", block: "start" });
  }

  /* ============ 侧边栏 ============ */
  function buildSidebar() {
    if (!dom.sidebarNav) return;
    dom.sidebarNav.innerHTML = SECTIONS.map(function (sec) {
      var items = PAGES.filter(function (p) { return p.navSection === sec.id; });
      if (!items.length) return "";
      return (
        '<div class="nav-section">' +
        '<div class="nav-section-label">' + esc(sec.label) + "</div>" +
        items.map(function (p) {
          return (
            '<button type="button" class="nav-item' + (p.id === state.pageId ? " active" : "") + '"' +
            ' data-page="' + esc(p.id) + '" title="' + esc(p.label) + '"' +
            ' aria-current="' + (p.id === state.pageId ? "page" : "false") + '">' +
            '<span class="nav-icon" aria-hidden="true">' + p.icon + "</span>" +
            '<span class="nav-label">' + esc(p.label) + "</span>" +
            "</button>"
          );
        }).join("") +
        "</div>"
      );
    }).join("");
  }

  /* ============ 表单面板 ============ */
  function configurePanel(page) {
    var fields = [
      ["province", dom.provinceFieldEl],
      ["year", dom.yearFieldEl],
      ["listType", dom.listTypeFieldEl],
      ["category", dom.categoryFieldEl],
      ["sort", dom.sortFieldEl],
      ["viewMode", dom.viewModeFieldEl],
      ["provinceMulti", dom.provinceMultiFieldEl]
    ];
    fields.forEach(function (pair) {
      if (!pair[1]) return;
      pair[1].classList.toggle("form-field-hidden", page.visibleFields.indexOf(pair[0]) === -1);
    });
    var needForecast = page.visibleFields.indexOf("forecastUntil") !== -1;
    dom.forecastFieldsEl.classList.toggle("form-field-hidden", !needForecast);
    dom.forecastHintEl.classList.toggle("form-field-hidden", !needForecast);

    var panel = qs("#queryPanel");
    if (panel) panel.classList.toggle("query-panel-hidden", !!page.hidePanel);

    dom.provinceEl.required = page.requiredFields.indexOf("province") !== -1;
    dom.yearEl.required = page.requiredFields.indexOf("year") !== -1;

    if (dom.panelLabel) dom.panelLabel.textContent = page.panelLabel;
    if (dom.submitBtn) {
      dom.submitBtn.textContent = page.submitLabel || "查询";
      dom.submitBtn.classList.toggle("form-field-hidden", !page.submitLabel);
    }

    var mode = state.viewModeByPage[page.id] || (page.id === "forecast" ? "chart" : "both");
    state.viewModeByPage[page.id] = mode;
    qsa("button[data-view]", dom.viewModeEl).forEach(function (b) {
      b.classList.toggle("active", b.dataset.view === mode);
    });
  }

  function readForm(page) {
    var vals = {};
    if (page.visibleFields.indexOf("province") !== -1) vals.provinceId = dom.provinceEl.value;
    if (page.visibleFields.indexOf("year") !== -1) vals.year = dom.yearEl.value;
    if (page.visibleFields.indexOf("listType") !== -1) vals.listType = dom.listTypeEl.value;
    if (page.visibleFields.indexOf("category") !== -1) vals.categoryId = dom.industryCategoryEl.value;
    if (page.visibleFields.indexOf("forecastUntil") !== -1) vals.forecastUntil = dom.forecastUntilEl.value || "2030";
    if (page.visibleFields.indexOf("forecastScope") !== -1) vals.forecastScope = dom.forecastScopeEl.value || "carbon";
    if (page.visibleFields.indexOf("provinceMulti") !== -1) vals.selectedProvinceIds = getSelectedProvinces();
    if (page.id === "overview") vals.sortBy = state.sortBy;
    return vals;
  }

  function getSelectedProvinces() {
    return state.selectedProvinces.slice();
  }
  function setSelectedProvinces(ids) {
    state.selectedProvinces = (ids || []).slice(0, 5);
    syncMultiSelectUI();
  }
  function syncMultiSelectUI() {
    qsa("input[type='checkbox']", dom.provinceMultiListEl).forEach(function (cb) {
      var on = state.selectedProvinces.indexOf(cb.value) !== -1;
      cb.checked = on;
      if (cb.closest("label")) cb.closest("label").classList.toggle("selected", on);
    });
    var n = state.selectedProvinces.length;
    if (dom.provinceMultiCountEl) dom.provinceMultiCountEl.textContent = String(n);
    qsa("label", dom.provinceMultiListEl).forEach(function (l) {
      l.classList.toggle("locked", !l.classList.contains("selected") && n >= 5);
    });
  }
  function buildMultiSelect() {
    if (!dom.provinceMultiListEl) return;
    dom.provinceMultiListEl.innerHTML = provinceList().map(function (p) {
      return '<label><input type="checkbox" value="' + esc(p.id) + '" />' + esc(p.name) + "</label>";
    }).join("");
    syncMultiSelectUI();
  }

  /* ============ 页面切换 ============ */
  function switchToPage(pageId, opts) {
    var page = pageById(pageId);
    if (!page) return;
    var changed = state.pageId !== pageId;
    state.pageId = pageId;
    if (changed) destroyCharts();
    configurePanel(page);
    buildSidebar();

    if (opts && opts.hash !== false) {
      var hash = "#/" + pageId;
      if (window.location.hash !== hash) {
        try { history.replaceState(null, "", hash); } catch (e) { window.location.hash = hash; }
      }
    }

    if (pageId === "home") {
      dom.resultTitle.textContent = "总览";
    } else {
      dom.resultTitle.textContent = page.resultTitle;
    }

    var saved = state.lastQueryByPage[pageId];
    if (saved) {
      page.render(saved);
    } else if (page.autoRender) {
      dom.resultMeta.textContent = "正在准备…";
      page.render(lastParams(page));
    } else {
      dom.resultMeta.textContent = page.submitLabel ? '选择条件后点击「' + page.submitLabel + "」" : "";
      dom.resultBody.innerHTML = emptyStateHTML(page);
    }
    if (opts && opts.scroll) scrollToResults();
  }

  function lastParams(page) {
    if (page.id === "overview") return { sortBy: state.sortBy };
    if (page.id === "home" || page.id === "policy") return {};
    return readForm(page);
  }

  function emptyStateHTML(page) {
    var map = {
      data: ["📊", "选择省份与年份后点击「查询」", "可查看碳排放分部门清单或能源清单"],
      compare: ["⚖️", "选择 2–5 个省份和年份后点击「开始对比」", "支持碳排放与能源消费的横向对比"],
      industry: ["🏭", "选择行业分类和年份后点击「查看排名」", "将展示该行业在全国各省的排名"],
      forecast: ["📈", "选择省份后点击「开始预测」", "综合历史趋势与省级碳达峰文件做外推"],
      policy: ["📜", "正在整理政策库…", ""]
    };
    var m = map[page.id] || ["🔎", "请在左侧选择条件", ""];
    return '<div class="empty-state anim-fade"><div class="empty-icon">' + m[0] + "</div><p>" + esc(m[1]) + "</p>" +
      (m[2] ? '<p class="empty-hint">' + esc(m[2]) + "</p>" : "") + "</div>";
  }

  /* ============ 渲染：首页 ============ */
  function renderHome() {
    if (!state.carbon) return;
    destroyCharts();
    var years = yearsOf();
    var lastYear = years[years.length - 1];
    var prevYear = years[years.length - 2];
    var totals = years.map(nationalTotal);
    var lastTotal = totals[totals.length - 1];
    var prevTotal = totals[totals.length - 2];
    var yoy = prevTotal ? (lastTotal / prevTotal - 1) * 100 : null;
    var ranked = provinceList().map(function (p) {
      var r = carbonAt(p.id, lastYear);
      return { id: p.id, name: p.name, value: r && r.total != null ? r.total : 0 };
    }).sort(function (a, b) { return b.value - a.value; });
    var top = ranked.slice(0, 5);
    var maxTop = top.length ? top[0].value : 1;

    var policyMeta = state.policies && state.policies.meta;
    var recentDocs = [];
    if (state.policies) {
      state.policies.order.forEach(function (pid) {
        state.policies.provinces[pid].docs.forEach(function (d) {
          recentDocs.push({ pid: pid, province: state.policies.provinces[pid].name, doc: d });
        });
      });
      recentDocs.sort(function (a, b) { return String(b.doc.issuedAt || "").localeCompare(String(a.doc.issuedAt || "")); });
    }

    dom.resultMeta.textContent = lastYear + " 年 · " + ranked.length + " 个省区市";
    dom.resultTitle.textContent = "省级碳排放与能源数据总览";

    var kpi = [
      ["最新年度排放总量", fmt(lastTotal, 1), "Mt CO₂ · " + lastYear + " 年"],
      ["同比变化", pct(yoy), (prevYear || "上年") + " → " + lastYear],
      ["覆盖省区市", String(ranked.length), "另有 4 个清单外地区"],
      ["政策文件", policyMeta ? String(policyMeta.totalDocs) : "—",
        policyMeta ? policyMeta.verifiedDocs + " 份已核验" : "加载中"]
    ];

    var html = "";
    html += '<section class="home-hero">' +
      '<div class="hero-copy">' +
      '<p class="eyebrow">CEADs 省级分部门清单</p>' +
      "<h2>中国 30 个省区市的碳排放、能源与政策，一处查询</h2>" +
      "<p>2010–2022 年分部门碳排放与能源清单，叠加 30 个省级行政区已印发的碳达峰政策文件；" +
      "趋势预测在历史统计之外引入政策原文中的达峰承诺。</p>" +
      "</div>" +
      '<div class="hero-actions">' +
      '<button type="button" class="btn-primary" data-go="data">查询某省某年</button>' +
      '<button type="button" class="btn-ghost" data-go="forecast">看趋势预测</button>' +
      "</div></section>";

    html += '<div class="kpi-row">' + kpi.map(function (k) {
      return '<div class="kpi"><div class="kpi-label">' + esc(k[0]) + '</div><div class="kpi-value">' +
        esc(k[1]) + '</div><div class="kpi-unit">' + esc(k[2]) + "</div></div>";
    }).join("") + "</div>";

    html += '<div class="home-grid">' +
      '<div class="chart-card"><h3>全国年度排放总量（Mt CO₂）</h3><div class="chart-wrap"><canvas id="chartHomeTrend"></canvas></div></div>' +
      '<div class="chart-card"><h3>' + lastYear + ' 年排放最高的 5 个省</h3><div class="bar-list">' +
      top.map(function (t) {
        return '<button type="button" class="bar-row" data-go-overview="' + esc(t.id) + '">' +
          '<span class="bar-name">' + esc(t.name) + "</span>" +
          '<span class="bar-track"><span class="bar-fill" style="width:' + Math.max(4, (t.value / maxTop) * 100).toFixed(1) + '%"></span></span>' +
          '<span class="bar-value">' + fmt(t.value, 1) + "</span></button>";
      }).join("") + "</div></div>" +
      "</div>";

    if (recentDocs.length) {
      html += '<div class="home-section"><div class="section-head"><h3>政策动态</h3>' +
        '<button type="button" class="link-btn" data-go="policy">查看全部 ' + policyMeta.totalDocs + " 份 →</button></div>" +
        '<ul class="timeline">' + recentDocs.slice(0, 6).map(function (item) {
          return '<li><button type="button" class="timeline-item" data-go-policy="' + esc(item.pid) + '">' +
            '<span class="timeline-date">' + esc(item.doc.issuedAt || "—") + "</span>" +
            '<span class="timeline-body"><strong>' + esc(item.doc.title) + "</strong>" +
            '<span class="timeline-meta">' + esc(item.province) + " · " + esc(item.doc.issuer || "") +
            (item.doc.verified ? ' · <span class="ok">已核验</span>' : ' · <span class="warn">未核验</span>') +
            "</span></span></button></li>";
        }).join("") + "</ul></div>";
    }

    html += '<div class="home-section"><div class="section-head"><h3>开始使用</h3></div><div class="entry-grid">' +
      [
        ["data", "📊", "数据查询", "按省份 + 年份查看分部门碳排放或能源清单"],
        ["compare", "⚖️", "省份对比", "2–5 个省份同一年份横向对比"],
        ["industry", "🏭", "行业分析", "某行业在全国 30 省的排名"],
        ["forecast", "📈", "趋势预测", "历史趋势 + 政策达峰锚点的综合外推"],
        ["policy", "📜", "政策文件", "按省份检索碳达峰文件与关键目标"]
      ].map(function (e) {
        return '<button type="button" class="entry-card" data-go="' + esc(e[0]) + '">' +
          '<span class="entry-icon" aria-hidden="true">' + e[1] + "</span>" +
          '<span class="entry-title">' + esc(e[2]) + "</span>" +
          '<span class="entry-desc">' + esc(e[3]) + "</span></button>";
      }).join("") + "</div></div>";

    html += regionBlockHTML();
    html += coverageBlockHTML();

    html += '<p class="unit-note">数据口径：CEADs 省级分部门 CO₂ 清单与能源清单（2010–2022）。' +
      "政策条目来自各省政府或转载页面，均附原文链接与核验状态；预测方法为启发式组合模型，" +
      "不代表官方或学术结论。</p>";

    dom.resultBody.innerHTML = html;

    afterRender(function () {
      makeChart("chartHomeTrend", {
        type: "line",
        data: {
          labels: years.map(String),
          datasets: [{
            label: "全国排放总量 (Mt CO₂)",
            data: totals,
            borderColor: colorAt(0),
            backgroundColor: "rgba(61,154,110,0.15)",
            fill: true, tension: 0.3, pointRadius: 3, pointHoverRadius: 6, borderWidth: 2.5
          }]
        },
        options: Object.assign({}, chartDefaults(), { plugins: { legend: { display: false } } })
      });
    });
  }

  /* ============ 渲染：省份总览 ============ */
  function renderOverview(params) {
    if (!state.carbon) return;
    destroyCharts();
    var years = yearsOf();
    var lastYear = years[years.length - 1];
    var sortBy = (params && params.sortBy) || state.sortBy;
    state.sortBy = sortBy;
    state.lastQueryByPage.overview = { sortBy: sortBy };

    var cards = provinceList().map(function (p) {
      var rec = carbonAt(p.id, lastYear);
      var er = energyAt(p.id, lastYear);
      /* 能源品种物理单位不同（原煤万吨、天然气亿立方米、热力百亿千焦…），
         直接比数值会让热力/天然气永远排第一，因此只在「万吨」口径内比较 */
      var topFuel = null, topFuelUnit = "";
      if (er && er.summary && er.summary.finalConsumption) {
        var fuels = er.summary.finalConsumption.filter(function (f) {
          return f.value > 0 && (f.unitZh || f.unit) === "万吨";
        });
        if (fuels.length) {
          topFuel = fuels.reduce(function (a, b) { return b.value > a.value ? b : a; });
          topFuelUnit = " 万吨";
        }
      }
      return {
        id: p.id, name: p.name,
        carbonTotal: rec && rec.total != null ? rec.total : null,
        topFuelName: topFuel ? topFuel.nameZh + " " + fmt(topFuel.value, 1) : null,
        topFuelUnit: topFuelUnit,
        energyState: state.energyStatus
      };
    });

    if (sortBy === "emission-desc") cards.sort(function (a, b) { return (b.carbonTotal || 0) - (a.carbonTotal || 0); });
    else if (sortBy === "emission-asc") cards.sort(function (a, b) { return (a.carbonTotal || 0) - (b.carbonTotal || 0); });
    else cards.sort(function (a, b) { return a.name.localeCompare(b.name, "zh-CN"); });

    dom.resultTitle.textContent = "省份碳排放与能源总览";
    dom.resultMeta.textContent = lastYear + " 年 · " + cards.length + " 个省区市";

    var energyHint = state.energyStatus === "error"
      ? '<span class="status-chip error">能源数据加载失败，最大能源品种不可用</span>'
      : state.energyStatus === "ready" ? "" : '<span class="status-chip">能源后台加载中…</span>';

    var html = '<div class="overview-controls">' +
      '<span class="result-meta">' + lastYear + " 年 · " + cards.length + " 个省区市 · 点击卡片查看详情 " + energyHint + "</span>" +
      '<div class="sort-tabs" role="tablist">' +
      [["emission-desc", "碳排↓"], ["emission-asc", "碳排↑"], ["name-asc", "名称"]].map(function (t) {
        return '<button type="button" class="sort-tab' + (sortBy === t[0] ? " active" : "") + '" data-sort="' + t[0] + '">' + t[1] + "</button>";
      }).join("") + "</div></div>" +
      '<div class="province-cards">' + cards.map(function (c, i) {
        var rank = i + 1;
        var rankClass = rank === 1 ? " top" : rank === 2 ? " top2" : rank === 3 ? " top3" : "";
        var fuelText = c.topFuelName != null
          ? esc(c.topFuelName) + '<span class="unit-tail">' + esc(c.topFuelUnit) + "</span>"
          : (c.energyState === "error" ? "—" : c.energyState === "ready" ? "—" : "加载中…");
        return '<button type="button" class="province-card" data-province="' + esc(c.id) + '">' +
          '<span class="card-rank' + rankClass + '">' + (sortBy === "name-asc" ? "·" : rank) + "</span>" +
          '<span class="card-name">' + esc(c.name) + "</span>" +
          '<span class="card-stats">' +
          '<span class="card-stat"><span class="card-stat-label">碳排放</span><span class="card-stat-value">' +
          (c.carbonTotal != null ? fmt(c.carbonTotal, 1) + " Mt" : "—") + "</span></span>" +
          '<span class="card-stat"><span class="card-stat-label">最大化石能源</span><span class="card-stat-value energy">' +
          fuelText + "</span></span></span></button>";
      }).join("") + "</div>" +
      regionBlockHTML() +
      '<p class="unit-note">数据来源：CEADs 省级分部门碳排放清单与能源清单（' + lastYear + " 年）。" +
      "「最大化石能源」只在单位为万吨的品种之间比较——各能源品种物理单位不同，跨单位比大小没有意义。" +
      "点击省份卡片可跳到数据查询页查看分部门明细。</p>";

    dom.resultBody.innerHTML = html;
  }

  /* ============ 渲染：数据查询 ============ */
  function renderDataQuery(params) {
    var page = pageById("data");
    var pid = params.provinceId, year = params.year;
    var categoryId = params.categoryId || "all";
    var listType = params.listType || "carbon";
    state.lastQueryByPage[page.id] = params;

    if (isRegion(pid)) { renderRegionDetail(pid); return; }

    if (listType === "energy") {
      if (!state.energy) {
        if (state.energyStatus === "error") { failEnergy(params); return; }
        dom.resultBody.innerHTML = loadingHTML("正在加载能源清单（20 MB，首次较慢）");
        dom.resultMeta.textContent = provinceName(pid) + " · " + year + " 年 · 能源清单";
        state.lastQueryByPage[page.id] = params;
        loadEnergy().then(function (ok) { if (ok) renderDataQuery(params); });
        return;
      }
      var recE = energyAt(pid, year);
      if (!recE) { noData(provinceName(pid) + " · " + year + " 年 · 能源清单"); return; }
      var filteredE = filterEnergy(recE, categoryId);
      if (!filteredE.sectors.length) {
        noData("「" + categoryLabel(categoryId) + "」下暂无能源数据");
        return;
      }
      renderEnergyResult(filteredE, params);
      return;
    }

    var rec = carbonAt(pid, year);
    if (!rec) { noData(provinceName(pid) + " · " + year + " 年 · 碳排放清单"); return; }
    var filtered = filterCarbon(rec, categoryId);
    if (!filtered.sectors.length) { noData("「" + categoryLabel(categoryId) + "」下暂无排放数据"); return; }
    renderCarbonResult(filtered, params);
  }

  function failEnergy(params) {
    dom.resultBody.innerHTML = '<div class="banner error"><strong>能源清单加载失败</strong><p>' +
      esc((state.energyError && state.energyError.message) || "未知错误") + "</p>" +
      '<button type="button" class="btn-ghost" data-action="retry-energy">重试加载</button></div>';
    dom.resultMeta.textContent = provinceName(params.provinceId) + " · " + params.year + " 年 · 能源清单";
  }
  function loadingHTML(text) {
    return '<div class="loading-state">' + esc(text || "加载中") + '</div><div class="skeleton skeleton-chart"></div>';
  }
  function noData(meta) {
    destroyCharts();
    dom.resultTitle.textContent = "无数据";
    dom.resultMeta.textContent = meta || "";
    dom.resultBody.innerHTML = '<div class="no-data">该省份年份暂无数据</div>';
  }

  function filterCarbon(rec, categoryId) {
    var sectors = rec.sectors.slice().sort(function (a, b) { return b.value - a.value; });
    if (categoryId !== "all") sectors = sectors.filter(function (s) { return getIndustryCategory(s.name) === categoryId; });
    var total = categoryId === "all" ? rec.total : sectors.reduce(function (s, x) { return s + x.value; }, 0);
    return { sectors: sectors, total: total, provinceTotal: rec.total, filtered: categoryId !== "all" };
  }
  function filterEnergy(rec, categoryId) {
    var sectors = (rec.sectors || []).slice();
    if (categoryId !== "all") sectors = sectors.filter(function (s) { return getIndustryCategory(s.name) === categoryId; });
    return { summary: rec.summary, sectors: sectors, filtered: categoryId !== "all" };
  }

  /* ---- 清单外地区（西藏 / 香港 / 澳门 / 台湾） ----
     这批数据只有总量、口径与 CEADs 不同，所以单独成块，且不进入排名、对比与预测 */
  function regionBlockHTML() {
    if (!state.regions) return "";
    var order = regionOrder();
    if (!order.length) return "";
    return '<div class="region-block"><div class="region-head"><h3>清单外地区（' + order.length + " 个）</h3>" +
      "<p>口径与 CEADs 分部门清单不同，不参与排名、对比与趋势预测 · 点击查看明细</p></div>" +
      '<div class="region-grid">' + order.map(function (id) {
        var r = state.regions.regions[id];
        var latest = latestPoint(r.series);
        return '<button type="button" class="region-card" data-region="' + esc(id) + '">' +
          '<span class="region-name">' + esc(r.name) +
          '<span class="quality ' + esc(r.confidence) + '">' + esc(confidenceLabel(r.confidence)) + "</span></span>" +
          '<span class="region-value">' + (latest ? fmt(latest.value, 2) : "—") + '<span class="u">Mt CO₂e</span></span>' +
          '<span class="region-basis">' + esc(latest ? pointYearLabel(latest) : "无年度数据") + " · " + esc(r.basis) + "</span>" +
          "</button>";
      }).join("") + "</div>" +
      '<p class="region-note">' + esc(state.regions.meta.methodWarning) + "</p></div>";
  }

  function coverageBlockHTML() {
    if (!state.carbon) return "";
    var meta = state.carbon.meta;
    var c = meta.coverage || { from: meta.years[0], to: meta.years.slice(-1)[0] };
    var stamp = meta.generatedAt ? "清单生成于 " + esc(meta.generatedAt) + "。" : "";
    return '<div class="coverage-block">' +
      "<strong>数据覆盖与更新</strong>" +
      "<p>碳排放与能源清单覆盖 " + c.from + "–" + c.to + " 年（30 个省区市）。" + stamp +
      "按年度清单的发布节奏，2023 年及以后的分部门数据需要单独导入。</p>" +
      "<p>CEADs 已发布「中国省级分部门能源清单（2023）」（站点更新于 2026-11-16），但本项目 <code>data/</code>、" +
      "<code>data2/</code> 目录目前只有 2010–2022 的 Excel，所以页面还没有 2023 年数据。" +
      "把对应年份的 Excel 放进这两个目录后运行 <code>npm run convert</code>，再刷新页面即可自动纳入，无需改代码。</p>" +
      '<p>下载入口：<a href="https://www.ceads.net.cn/data/carbon-inventory/provincial-level/" target="_blank" rel="noopener noreferrer">CEADs 省级清单页 ↗</a>' +
      " · 分部门口径的 2024/2025 年数据目前尚未发布，因此站内不做外推填充。</p>" +
      "</div>";
  }

  function renderRegionDetail(pid) {
    var r = regionById(pid);
    if (!r) return;
    destroyCharts();
    var page = pageById("data");
    state.lastQueryByPage[page.id] = { provinceId: pid, year: "", listType: "carbon", categoryId: "all" };
    var latest = latestPoint(r.series);

    dom.resultTitle.textContent = r.name + " · 清单外排放数据";
    dom.resultMeta.textContent = r.basis + " · " + confidenceLabel(r.confidence);

    var rows = r.series.slice().sort(function (a, b) { return (a.year || 0) - (b.year || 0); }).map(function (p) {
      return "<tr><td>" + esc(pointYearLabel(p)) + '</td><td class="num">' + fmt(p.value, 3) + "</td><td>Mt CO₂e</td></tr>";
    }).join("");

    var sources = (r.sources || []).map(function (s) {
      return "<li>" + (s.url ? '<a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title) + " ↗</a>" : esc(s.title)) +
        '<span class="muted"> · ' + esc(s.publisher || "") + (s.verified ? ' · <span class="ok">已核验</span>' : ' · <span class="warn">未核验</span>') + "</span>" +
        (s.note ? '<div class="muted" style="margin-left:1rem">' + esc(s.note) + "</div>" : "") + "</li>";
    }).join("");

    dom.resultBody.innerHTML =
      '<div class="stats-row">' +
      '<div class="stat-card"><div class="label">最新数值</div><div class="value">' + (latest ? fmt(latest.value, 2) : "—") +
      '</div><div class="unit">Mt CO₂e · ' + esc(latest ? pointYearLabel(latest) : "—") + "</div></div>" +
      '<div class="stat-card"><div class="label">统计口径</div><div class="value" style="font-size:1rem">' + esc(r.basis) +
      '</div><div class="unit">' + esc(confidenceLabel(r.confidence)) + "</div></div>" +
      '<div class="stat-card"><div class="label">分部门数据</div><div class="value" style="font-size:1rem">无</div>' +
      '<div class="unit">CEADs 清单未覆盖</div></div>' +
      "</div>" +
      '<p class="section-title">年度数值</p>' +
      '<div class="table-wrap"><table><thead><tr><th>年份</th><th>数值</th><th>单位</th></tr></thead><tbody>' + rows + "</tbody></table></div>" +
      (r.note ? '<p class="unit-note" style="border-left-color:#e8a84a">' + esc(r.note) + "</p>" : "") +
      '<p class="section-title">数据来源</p><ul class="source-list">' + sources + "</ul>" +
      '<p class="unit-note">' + esc(state.regions.meta.methodWarning) + "</p>";

    afterRender(function () { scrollToResults(); });
  }

  function regionNoticeHTML(pid, action) {
    var r = regionById(pid);
    dom.resultTitle.textContent = r.name + " · " + action;
    dom.resultMeta.textContent = "清单外地区 · " + r.basis;
    return '<div class="banner"><strong>' + esc(r.name) + " 不提供" + esc(action) + "</strong>" +
      "<p>该地区不在 CEADs 省级分部门清单内，只有 " + r.series.length + " 个总量数据点（" + esc(r.basis) +
      "），既没有分部门拆分，口径也与 30 省的 Mt CO₂ 不同。</p>" +
      "<p>可用的数据量为 " + r.series.length + " 个点，做趋势外推没有统计意义，因此这里只展示已有数值。</p>" +
      '<button type="button" class="btn-ghost" data-region="' + esc(pid) + '">查看该地区数值 →</button></div>';
  }

  function viewClass(section) {
    var mode = state.viewModeByPage[state.pageId] || "both";
    return mode === "both" || mode === section ? "" : " hidden";
  }

  function renderCarbonResult(rec, params) {
    destroyCharts();
    var page = pageById("data");
    var unit = state.carbon.meta.unitZh || "Mt CO₂";
    dom.resultTitle.textContent = "碳排放清单";
    dom.resultMeta.textContent = provinceName(params.provinceId) + " · " + params.year + " 年 · 碳排放清单" +
      (params.categoryId !== "all" ? " · " + categoryLabel(params.categoryId) : "");

    var topSector = rec.sectors[0];
    var stats = '' +
      '<div class="stat-card"><div class="label">' + (rec.filtered ? categoryLabel(params.categoryId) + "排放" : "排放总量") +
      '</div><div class="value">' + fmt(rec.total) + '</div><div class="unit">' + esc(unit) + "</div></div>" +
      (rec.filtered ? '<div class="stat-card"><div class="label">全省排放总量</div><div class="value">' + fmt(rec.provinceTotal) + '</div><div class="unit">' + esc(unit) + "</div></div>" : "") +
      '<div class="stat-card"><div class="label">' + (rec.filtered ? "分类内部门数" : "非零部门数") + '</div><div class="value">' +
      rec.sectors.length + '</div><div class="unit">个部门</div></div>' +
      (topSector ? '<div class="stat-card"><div class="label">最大排放部门</div><div class="value" style="font-size:1rem">' +
        esc(topSector.nameZh) + '</div><div class="unit">' + fmt(topSector.value) + " " + esc(unit) + "</div></div>" : "");

    var rows = rec.sectors.map(function (s) {
      return "<tr><td>" + esc(s.nameZh) + '</td><td class="num">' + fmt(s.value) + "</td></tr>";
    }).join("");
    var provinceRow = rec.filtered && rec.provinceTotal != null
      ? '<tr><td>全省二氧化碳排放总量</td><td class="num">' + fmt(rec.provinceTotal) + "</td></tr>" : "";

    dom.resultBody.innerHTML =
      '<div class="stats-row">' + stats + "</div>" +
      '<div class="chart-section' + viewClass("chart") + '">' +
      '<div class="chart-grid">' +
      '<div class="chart-card"><h3>分部门排放 Top 12</h3><div class="chart-wrap tall"><canvas id="chartCarbonBar"></canvas></div></div>' +
      '<div class="chart-card"><h3>排放结构</h3><div class="chart-wrap"><canvas id="chartCarbonPie"></canvas></div></div>' +
      '<div class="chart-card" style="grid-column:1/-1"><h3>历年排放趋势（' + esc(provinceName(params.provinceId)) +
      (rec.filtered ? " · " + esc(categoryLabel(params.categoryId)) : "") + '）</h3><div class="chart-wrap"><canvas id="chartCarbonTrend"></canvas></div></div>' +
      "</div></div>" +
      '<div class="table-section' + viewClass("table") + '">' +
      '<p class="section-title">排放总量</p><div class="table-wrap"><table><thead><tr><th>指标</th><th>数值（' + esc(unit) +
      '）</th></tr></thead><tbody><tr><td>' + (rec.filtered ? esc(categoryLabel(params.categoryId)) + "排放合计" : "二氧化碳排放总量") +
      '</td><td class="num">' + fmt(rec.total) + "</td></tr>" + provinceRow + "</tbody></table></div>" +
      '<p class="section-title">分部门排放</p><div class="table-wrap"><table><thead><tr><th>部门</th><th>排放量（' + esc(unit) +
      '）</th></tr></thead><tbody>' + rows + "</tbody></table></div></div>" +
      '<p class="unit-note">数据口径：CEADs 省级分部门 CO₂ 清单；行业分类按国民经济行业大类归并。</p>';

    if ((state.viewModeByPage[page.id] || "both") !== "table") {
      afterRender(function () { renderCarbonCharts(rec, params); });
    }
  }

  function renderCarbonCharts(rec, params) {
    var unit = "Mt CO₂";
    var top = rec.sectors.slice(0, 12);
    makeChart("chartCarbonBar", {
      type: "bar",
      data: {
        labels: top.map(function (s) { return s.nameZh; }),
        datasets: [{
          label: "排放量 (" + unit + ")",
          data: top.map(function (s) { return s.value; }),
          backgroundColor: top.map(function (s, i) { return colorAt(i, i < 3 ? "cc" : "88"); }),
          borderRadius: 4, maxBarThickness: 20
        }]
      },
      options: Object.assign({}, chartDefaults(), {
        indexAxis: "y",
        plugins: Object.assign({}, chartDefaults().plugins, { legend: { display: false } })
      })
    });

    var pieTop = rec.sectors.slice(0, 8);
    var pieSum = pieTop.reduce(function (s, x) { return s + x.value; }, 0);
    var labels = pieTop.map(function (s) { return s.nameZh; });
    var data = pieTop.map(function (s) { return s.value; });
    var other = (rec.total || 0) - pieSum;
    if (other > 0.01 && pieTop.length < rec.sectors.length) { labels.push("本分类其他部门"); data.push(other); }
    makeChart("chartCarbonPie", {
      type: "doughnut",
      data: {
        labels: labels,
        datasets: [{ data: data, backgroundColor: labels.map(function (_, i) { return colorAt(i); }), borderWidth: 0 }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { position: "right", labels: { color: "#8b9cb3", boxWidth: 12, font: { size: 11 } } } }
      }
    });

    var hist = carbonSeries(params.provinceId, params.categoryId);
    makeChart("chartCarbonTrend", {
      type: "line",
      data: {
        labels: hist.map(function (p) { return String(p.year); }),
        datasets: [{
          label: (params.categoryId === "all" ? "全省排放总量" : categoryLabel(params.categoryId) + "排放") + " (" + unit + ")",
          data: hist.map(function (p) { return p.value; }),
          borderColor: colorAt(0), backgroundColor: "rgba(61,154,110,0.15)",
          fill: true, tension: 0.3, pointRadius: 4, pointHoverRadius: 6
        }]
      },
      options: Object.assign({}, chartDefaults(), { plugins: Object.assign({}, chartDefaults().plugins, { legend: { display: false } }) })
    });
  }

  function renderEnergyResult(rec, params) {
    destroyCharts();
    var page = pageById("data");
    var summary = (rec.summary && rec.summary.finalConsumption) || [];
    var total = (rec.summary && rec.summary.totalConsumption) || [];
    var showProvince = !rec.filtered;
    dom.resultTitle.textContent = "能源清单";
    dom.resultMeta.textContent = provinceName(params.provinceId) + " · " + params.year + " 年 · 能源清单" +
      (params.categoryId !== "all" ? " · " + categoryLabel(params.categoryId) : "");

    var nonzero = summary.filter(function (f) { return f.value > 0; });
    var topFuel = nonzero.slice().sort(function (a, b) { return b.value - a.value; })[0];
    var stats =
      (showProvince
        ? '<div class="stat-card"><div class="label">终端消费品种</div><div class="value">' + nonzero.length + '</div><div class="unit">类非零品种</div></div>'
        : '<div class="stat-card"><div class="label">行业分类</div><div class="value" style="font-size:1rem">' +
          esc(categoryLabel(params.categoryId)) + '</div><div class="unit">已筛选</div></div>') +
      '<div class="stat-card"><div class="label">' + (rec.filtered ? "分类内部门数" : "行业部门") + '</div><div class="value">' +
      rec.sectors.length + '</div><div class="unit">个部门</div></div>' +
      (showProvince && topFuel
        ? '<div class="stat-card"><div class="label">最大终端消费品种</div><div class="value" style="font-size:1rem">' +
          esc(topFuel.nameZh) + '</div><div class="unit">' + fmt(topFuel.value) + " " + esc(topFuel.unitZh || topFuel.unit) + "</div></div>"
        : "");

    var tableHTML = buildEnergyTable(rec);
    dom.resultBody.innerHTML =
      '<div class="stats-row">' + stats + "</div>" +
      '<div class="chart-section' + viewClass("chart") + '">' +
      '<div class="chart-grid">' +
      (showProvince ? '<div class="chart-card"><h3 id="energyFuelTitle">终端消费分品种</h3><div class="chart-wrap tall"><canvas id="chartEnergyFuel"></canvas></div><p class="chart-hint" id="energyFuelHint"></p></div>' : "") +
      '<div class="chart-card"' + (showProvince ? "" : ' style="grid-column:1/-1"') + '><h3>分部门电力消费 Top 12（亿千瓦时）</h3><div class="chart-wrap tall"><canvas id="chartEnergySector"></canvas></div></div>' +
      "</div></div>" +
      '<div class="table-section' + viewClass("table") + '">' + tableHTML + "</div>" +
      '<p class="unit-note">数据口径：CEADs 省级能源清单。各能源品种物理单位不同，不能直接同轴相加或比较；' +
      '"消费总量"含加工转换投入与损失，高于终端消费。</p>';

    if ((state.viewModeByPage[page.id] || "both") !== "table") {
      afterRender(function () { renderEnergyCharts(rec, showProvince); });
    }
  }

  function renderEnergyCharts(rec, showProvince) {
    if (showProvince) {
      var fuels = ((rec.summary && rec.summary.finalConsumption) || []).filter(function (f) { return f.value > 0; });
      // 品种单位不同，只把「出现最多的单位」放进同一张图，其余在提示里说明
      var unitCount = {};
      fuels.forEach(function (f) { var u = f.unitZh || f.unit; unitCount[u] = (unitCount[u] || 0) + 1; });
      var dominant = Object.keys(unitCount).sort(function (a, b) { return unitCount[b] - unitCount[a]; })[0];
      var shown = fuels.filter(function (f) { return (f.unitZh || f.unit) === dominant; });
      var hidden = fuels.filter(function (f) { return (f.unitZh || f.unit) !== dominant; });

      var title = document.getElementById("energyFuelTitle");
      if (title) title.textContent = "终端消费分品种（" + dominant + "）";
      var hint = document.getElementById("energyFuelHint");
      if (hint) {
        hint.textContent = hidden.length
          ? "同单位排序展示；另有 " + hidden.map(function (f) { return f.nameZh + "（" + (f.unitZh || f.unit) + "）"; }).join("、") +
            " 单位不同，未并入同轴，数据见下方表格。"
          : "全部品种单位一致。";
      }
      makeChart("chartEnergyFuel", {
        type: "bar",
        data: {
          labels: shown.map(function (f) { return f.nameZh; }),
          datasets: [{
            label: "终端消费（" + dominant + "）",
            data: shown.map(function (f) { return f.value; }),
            backgroundColor: shown.map(function (f, i) { return colorAt(i, "cc"); }),
            borderRadius: 6, maxBarThickness: 42
          }]
        },
        options: Object.assign({}, chartDefaults(), {
          plugins: Object.assign({}, chartDefaults().plugins, {
            legend: { display: false },
            tooltip: { callbacks: { label: function (ctx) { return fmt(ctx.raw) + " " + dominant; } } }
          })
        })
      });
    }

    var elec = (rec.sectors || []).map(function (s) {
      var f = (s.fuels || []).filter(function (x) { return x.id === "Electricity"; })[0];
      return { name: s.nameZh, value: f ? f.value : 0 };
    }).filter(function (s) { return s.value > 0; }).sort(function (a, b) { return b.value - a.value; }).slice(0, 12);

    if (elec.length) {
      makeChart("chartEnergySector", {
        type: "bar",
        data: {
          labels: elec.map(function (s) { return s.name; }),
          datasets: [{ label: "电力消费（亿千瓦时）", data: elec.map(function (s) { return s.value; }), backgroundColor: colorAt(1, "cc"), borderRadius: 4, maxBarThickness: 20 }]
        },
        options: Object.assign({}, chartDefaults(), {
          indexAxis: "y",
          plugins: Object.assign({}, chartDefaults().plugins, { legend: { display: false } })
        })
      });
    }
  }

  function fuelTable(fuels, title) {
    if (!fuels || !fuels.length) return "";
    return '<p class="section-title">' + esc(title) + '</p><div class="table-wrap"><table><thead><tr><th>能源品种</th><th>数量</th><th>单位</th></tr></thead><tbody>' +
      fuels.map(function (f) {
        return "<tr><td>" + esc(f.nameZh) + '</td><td class="num">' + fmt(f.value) + "</td><td>" + esc(f.unitZh || f.unit) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
  }

  function buildEnergyTable(rec) {
    var summary = (rec.summary && rec.summary.finalConsumption) || [];
    var totalConsumption = (rec.summary && rec.summary.totalConsumption) || [];
    var head = rec.filtered
      ? '<p class="unit-note" style="margin-top:0;margin-bottom:1rem">已按行业分类筛选：下表仅含该分类部门；终端消费总量为全省全口径，仅供参考。</p>'
      : fuelTable(summary, "终端消费总量") + fuelTable(totalConsumption, "消费总量（含加工转换投入与损失）");

    var fuelCols = rec.filtered
      ? summary.filter(function (f) {
          return rec.sectors.some(function (s) { return (s.fuels || []).some(function (x) { return x.id === f.id && Math.abs(x.value) >= 1e-12; }); });
        })
      : summary.filter(function (f) { return f.value > 0; });

    var sectorTable = "";
    if (rec.sectors.length && fuelCols.length) {
      var header = fuelCols.map(function (f) { return "<th>" + esc(f.nameZh) + "</th>"; }).join("");
      var body = rec.sectors.map(function (s) {
        var map = {};
        (s.fuels || []).forEach(function (f) { map[f.id] = f.value; });
        return "<tr><td>" + esc(s.nameZh) + "</td>" + fuelCols.map(function (f) {
          var v = map[f.id];
          return '<td class="num">' + (v != null && Math.abs(v) >= 1e-12 ? fmt(v) : "—") + "</td>";
        }).join("") + "</tr>";
      }).join("");
      sectorTable = '<p class="section-title">分部门能源消费</p><div class="table-wrap"><table><thead><tr><th>部门</th>' +
        header + "</tr></thead><tbody>" + body + "</tbody></table></div>";
    }

    var details = rec.sectors.map(function (s) {
      var rows = (s.fuels || []).map(function (f) {
        return "<tr><td>" + esc(f.nameZh) + '</td><td class="num">' + fmt(f.value) + "</td><td>" + esc(f.unitZh || f.unit) + "</td></tr>";
      }).join("");
      return '<details class="fuel-detail"><summary>' + esc(s.nameZh) + "（" + (s.fuels || []).length +
        ' 项）</summary><table><thead><tr><th>品种</th><th>数量</th><th>单位</th></tr></thead><tbody>' + rows + "</tbody></table></details>";
    }).join("");

    return head + sectorTable + '<p class="section-title">分部门明细</p>' + (details || '<p class="unit-note">无分部门数据</p>');
  }

  /* ============ 渲染：省份对比 ============ */
  function renderCompare(params) {
    destroyCharts();
    var page = pageById("compare");
    state.lastQueryByPage[page.id] = params;
    var ids = params.selectedProvinceIds || [];
    var year = params.year, categoryId = params.categoryId || "all";
    var names = ids.map(provinceName);

    dom.resultTitle.textContent = "省份对比分析";
    dom.resultMeta.textContent = ids.length + " 个省份 · " + year + " 年 · " + (categoryId === "all" ? "全部行业" : categoryLabel(categoryId));

    var records = ids.map(function (id) {
      var rec = carbonAt(id, year);
      return rec ? filterCarbon(rec, categoryId) : null;
    });

    var isValid = records.filter(Boolean);
    if (!isValid.length) { noData("所选省份在该年份暂无数据"); return; }

    var totals = records.map(function (r) { return r ? r.total : 0; });
    var maxTotal = Math.max.apply(null, totals.concat([1]));

    var html = '<p class="section-title">碳排放对比（' + esc(categoryId === "all" ? "全部行业" : categoryLabel(categoryId)) + '）</p>' +
      '<div class="compare-chart-full"><div class="chart-card"><h3>碳排放总量（Mt CO₂ · ' + esc(year) + ' 年）</h3>' +
      '<div class="chart-wrap"><canvas id="chartCompareCarbon"></canvas></div></div></div>' +
      '<div class="table-wrap" style="margin-top:1rem"><table><thead><tr><th>省份</th><th>排放量（Mt CO₂）</th><th>占所选省份合计</th></tr></thead><tbody>' +
      ids.map(function (id, i) {
        var total = totals.reduce(function (a, b) { return a + b; }, 0);
        return "<tr><td>" + esc(names[i]) + '</td><td class="num">' + fmt(totals[i]) + '</td><td class="num">' +
          (total ? ((totals[i] / total) * 100).toFixed(1) + "%" : "—") + "</td></tr>";
      }).join("") + "</tbody></table></div>";

    // 按行业大类分组的对比表：所有省份共用同一批行，才具备可比性
    var cats = INDUSTRY_CATEGORIES.filter(function (c) { return c.id !== "all"; });
    var matrix = ids.map(function (id) {
      var rec = carbonAt(id, year);
      var m = {};
      cats.forEach(function (c) {
        if (!rec) { m[c.id] = null; return; }
        m[c.id] = rec.sectors.filter(function (s) { return getIndustryCategory(s.name) === c.id; })
          .reduce(function (a, s) { return a + s.value; }, 0);
      });
      return m;
    });
    var hasAny = cats.some(function (c) { return matrix.some(function (m) { return (m[c.id] || 0) > 0; }); });
    if (hasAny) {
      html += '<p class="section-title">分行业大类对比（Mt CO₂）</p><div class="table-wrap"><table><thead><tr><th>行业大类</th>' +
        names.map(function (n) { return "<th>" + esc(n) + "</th>"; }).join("") + "</tr></thead><tbody>" +
        cats.map(function (c) {
          return "<tr><td>" + esc(c.label) + "</td>" + matrix.map(function (m) {
            var v = m[c.id];
            return '<td class="num">' + (v == null ? "—" : fmt(v)) + "</td>";
          }).join("") + "</tr>";
        }).join("") + "</tbody></table></div>";
    }

    if (state.energyStatus === "ready") {
      var elec = records.map(function (r, i) {
        var rec = energyAt(ids[i], year);
        var f = rec && rec.summary && (rec.summary.finalConsumption || []).filter(function (x) { return x.id === "Electricity"; })[0];
        return { name: names[i], value: f ? f.value : 0 };
      });
      if (elec.some(function (e) { return e.value > 0; })) {
        html += '<p class="section-title">电力消费对比（亿千瓦时）</p><div class="compare-chart-full"><div class="chart-card">' +
          '<div class="chart-wrap"><canvas id="chartCompareElec"></canvas></div></div></div>';
      }
    } else if (state.energyStatus === "loading") {
      html += '<p class="unit-note">能源数据加载中，完成后会自动补上电力消费对比。</p>';
    } else if (state.energyStatus === "error") {
      html += '<p class="unit-note">能源数据加载失败，未展示电力消费对比。</p>';
    }

    html += '<p class="unit-note">数据来源：CEADs 省级清单。行业分类按国民经济行业大类归并，' +
      "分行业对比表使用同一批行业大类，各行可直接横向比较。</p>";

    dom.resultBody.innerHTML = html;

    afterRender(function () {
      makeChart("chartCompareCarbon", {
        type: "bar",
        data: {
          labels: names,
          datasets: [{
            label: "碳排放 (Mt CO₂) · " + year + " 年",
            data: totals,
            backgroundColor: names.map(function (_, i) { return colorAt(i); }),
            borderRadius: 6, maxBarThickness: 96
          }]
        },
        options: Object.assign({}, chartDefaults(), { plugins: Object.assign({}, chartDefaults().plugins, { legend: { display: false } }) })
      });
      var elecCanvas = document.getElementById("chartCompareElec");
      if (elecCanvas) {
        var elecData = [];
        ids.forEach(function (id, i) {
          var rec = energyAt(id, year);
          var f = rec && rec.summary && (rec.summary.finalConsumption || []).filter(function (x) { return x.id === "Electricity"; })[0];
          elecData.push(f ? f.value : 0);
        });
        makeChart("chartCompareElec", {
          type: "bar",
          data: {
            labels: names,
            datasets: [{ label: "电力消费（亿千瓦时）", data: elecData, backgroundColor: names.map(function (_, i) { return colorAt(i, "bb"); }), borderRadius: 6, maxBarThickness: 96 }]
          },
          options: Object.assign({}, chartDefaults(), { plugins: Object.assign({}, chartDefaults().plugins, { legend: { display: false } }) })
        });
      }
    });
    if (!state.energy && state.energyStatus === "idle") loadEnergy();
  }

  /* ============ 渲染：行业分析 ============ */
  function renderIndustry(params) {
    destroyCharts();
    var page = pageById("industry");
    state.lastQueryByPage[page.id] = params;
    var year = params.year, categoryId = params.categoryId;

    var rankings = provinceList().map(function (p) {
      var rec = carbonAt(p.id, year);
      var value = null;
      if (rec) {
        var hit = rec.sectors.filter(function (s) { return getIndustryCategory(s.name) === categoryId; });
        if (hit.length) value = hit.reduce(function (a, s) { return a + s.value; }, 0);
      }
      return { id: p.id, name: p.name, value: value };
    }).filter(function (r) { return r.value != null; })
      .sort(function (a, b) { return b.value - a.value; });

    if (!rankings.length) { noData(categoryLabel(categoryId) + " · " + year + " 年"); return; }

    dom.resultTitle.textContent = "行业碳排放排名";
    dom.resultMeta.textContent = categoryLabel(categoryId) + " · " + year + " 年 · " + rankings.length + " 省参与排名";

    var top5 = rankings.slice(0, 5);
    var bottom5 = rankings.slice(-5).reverse();

    var html = '<div class="ranking-chart-full"><div class="chart-card"><h3>' + esc(categoryLabel(categoryId)) +
      " · 碳排放排名（" + esc(year) + ' 年）</h3><div class="chart-wrap" style="height:' + Math.max(320, rankings.length * 26) +
      'px"><canvas id="chartIndustryRank"></canvas></div></div></div>' +
      '<div class="ranking-top-bottom">' +
      '<div><p class="section-title">排放最高 Top 5</p><div class="table-wrap"><table><thead><tr><th>#</th><th>省份</th><th>排放量（Mt CO₂）</th></tr></thead><tbody>' +
      top5.map(function (r, i) {
        return "<tr><td>" + (i + 1) + "</td><td>" + esc(r.name) + '</td><td class="num">' + fmt(r.value) + "</td></tr>";
      }).join("") + "</tbody></table></div></div>" +
      '<div><p class="section-title">排放最低 Bottom 5</p><div class="table-wrap"><table><thead><tr><th>#</th><th>省份</th><th>排放量（Mt CO₂）</th></tr></thead><tbody>' +
      bottom5.map(function (r, i) {
        // 名次与榜单一致：最低者排在最后一位，向上递减
        var rank = rankings.length - i;
        return "<tr><td>" + rank + "</td><td>" + esc(r.name) + '</td><td class="num">' + fmt(r.value) + "</td></tr>";
      }).join("") + "</tbody></table></div></div></div>" +
      '<p class="section-title">完整排名（' + rankings.length + " 省）</p>" +
      '<div class="table-wrap"><table><thead><tr><th>排名</th><th>省份</th><th>' + esc(categoryLabel(categoryId)) +
      ' 排放量（Mt CO₂）</th></tr></thead><tbody>' +
      rankings.map(function (r, i) {
        return "<tr><td>" + (i + 1) + "</td><td>" + esc(r.name) + '</td><td class="num">' + fmt(r.value) + "</td></tr>";
      }).join("") + "</tbody></table></div>" +
      '<p class="unit-note">数据来源：CEADs 省级分部门碳排放清单。该年该分类无部门的省份不参与排名（不做 0 处理）。</p>';

    dom.resultBody.innerHTML = html;

    afterRender(function () {
      makeChart("chartIndustryRank", {
        type: "bar",
        data: {
          labels: rankings.map(function (r) { return r.name; }),
          datasets: [{
            label: categoryLabel(categoryId) + " 排放 (Mt CO₂)",
            data: rankings.map(function (r) { return r.value; }),
            backgroundColor: rankings.map(function (r, i) { return i < 5 ? colorAt(i, "cc") : "rgba(61,154,110,0.42)"; }),
            borderRadius: 3, maxBarThickness: 16
          }]
        },
        options: Object.assign({}, chartDefaults(), {
          indexAxis: "y",
          plugins: Object.assign({}, chartDefaults().plugins, { legend: { display: false } }),
          scales: {
            x: { ticks: { color: "#8b9cb3" }, grid: { color: "rgba(45,58,79,0.4)" } },
            y: { ticks: { color: "#8b9cb3", font: { size: 10 } }, grid: { display: false } }
          }
        })
      });
    });
  }

  /* ============ 渲染：政策库 ============ */
  function renderPolicy() {
    var page = pageById("policy");
    if (!state.policies) {
      dom.resultTitle.textContent = "省级碳排放政策库";
      dom.resultMeta.textContent = "正在加载政策数据…";
      dom.resultBody.innerHTML = emptyStateHTML(page);
      return;
    }
    var meta = state.policies.meta;
    var filter = state.policyFilter;
    // 政策库只覆盖 30 个省区市；若之前选的是清单外地区，回落到全部
    if (filter.province && isRegion(filter.province)) filter.province = "";
    var provinces = state.policies.order.map(function (pid) { return state.policies.provinces[pid]; });

    var docs = [];
    provinces.forEach(function (p) {
      if (filter.province && p.id !== filter.province) return;
      p.docs.forEach(function (d) {
        if (filter.category && d.category !== filter.category) return;
        if (filter.verifiedOnly && !d.verified) return;
        if (filter.q) {
          var hay = [d.title, d.issuer, d.docNo, d.peakStatement, (d.goals || []).join(" "), d.summary, p.name].join(" ").toLowerCase();
          if (hay.indexOf(filter.q.toLowerCase()) === -1) return;
        }
        docs.push({ province: p, doc: d });
      });
    });
    docs.sort(function (a, b) {
      return String(b.doc.issuedAt || "").localeCompare(String(a.doc.issuedAt || ""));
    });

    dom.resultTitle.textContent = filter.province ? provinceName(filter.province) + " · 碳达峰政策" : "省级碳排放政策库";
    dom.resultMeta.textContent = docs.length + " 份文件 · 覆盖 " +
      new Set(docs.map(function (x) { return x.province.id; })).size + " 个省区市 · " +
      docs.filter(function (x) { return x.doc.verified; }).length + " 份已核验";

    var catCounts = {};
    provinces.forEach(function (p) {
      if (filter.province && p.id !== filter.province) return;
      p.docs.forEach(function (d) { catCounts[d.category] = (catCounts[d.category] || 0) + 1; });
    });

    var html = "";
    html += '<div class="policy-toolbar">' +
      '<input type="search" id="policySearch" class="policy-search" placeholder="搜索标题、发文机关、目标措辞…" value="' + esc(filter.q) + '" />' +
      '<label class="switch"><input type="checkbox" id="policyVerified"' + (filter.verifiedOnly ? " checked" : "") + " /> 只看已核验</label>" +
      '<span class="toolbar-count">' + meta.totalDocs + " 份文件 · " + meta.verifiedDocs + " 份已核验 · " + meta.officialDocs + " 份官方站点</span>" +
      "</div>";
    html += '<div class="pill-row" id="policyCats">' +
      POLICY_CATEGORIES.filter(function (c) {
        if (!c.id) return true;
        return (catCounts[c.id] || 0) > 0; // 空类别不占位置
      }).map(function (c) {
        var count = c.id ? (catCounts[c.id] || 0) : Object.keys(catCounts).reduce(function (s, k) { return s + catCounts[k]; }, 0);
        return '<button type="button" class="pill' + ((filter.category || "") === c.id ? " active" : "") + '" data-cat="' +
          esc(c.id) + '">' + esc(c.label) + ' <span class="pill-count">' + count + "</span></button>";
      }).join("") + "</div>";

    html += '<div class="pill-row province-pills">' + provinces.map(function (p) {
      return '<button type="button" class="pill small' + (filter.province === p.id ? " active" : "") + '" data-province-pill="' +
        esc(p.id) + '">' + esc(p.name) + '<span class="pill-count">' + p.docs.length + "</span></button>";
    }).join("") + "</div>";

    if (filter.province) {
      var p = state.policies.provinces[filter.province];
      var a = p.aggregate;
      html += '<div class="anchor-card">' +
        '<div class="anchor-head"><h3>' + esc(p.name) + " · 政策锚点</h3>" +
        '<button type="button" class="btn-ghost small" data-go-forecast="' + esc(p.id) + '">用该省政策做预测 →</button></div>' +
        '<div class="anchor-grid">' +
        '<div><span class="anchor-label">达峰年（原文抽取）</span><span class="anchor-value">' +
        (a.available ? a.peakYear + " 年" : "未检出") + "</span></div>" +
        '<div><span class="anchor-label">达峰后节奏</span><span class="anchor-value">' +
        (a.declineRate != null ? (a.declineRate * 100).toFixed(1) + "%/年" : "—") + "</span></div>" +
        '<div><span class="anchor-label">口径</span><span class="anchor-value">' +
        (a.scope === "sector" ? "行业口径（该省仅检索到行业文件给出年份）" : "全省口径") + "</span></div>" +
        '<div><span class="anchor-label">文件核验</span><span class="anchor-value">' +
        p.stats.verifiedCount + " / " + p.stats.docCount + " 份已核验</span></div>" +
        "</div>" +
        (a.peakSentence ? '<blockquote class="anchor-quote">「' + esc(a.peakSentence) + "」" +
          (a.sourceUrl ? ' <a href="' + esc(a.sourceUrl) + '" target="_blank" rel="noopener noreferrer">原文</a>' : "") + "</blockquote>" : "") +
        (a.declineBasis ? '<p class="anchor-note">下降节奏依据：' + esc(a.declineBasis) + "</p>" : "") +
        (p.notes ? '<p class="anchor-note">检索说明：' + esc(p.notes) + "</p>" : "") +
        "</div>";
    }

    if (!docs.length) {
      html += '<div class="empty-state"><div class="empty-icon">📭</div><p>没有匹配的政策文件</p>' +
        '<p class="empty-hint">试试清空搜索词或取消「只看已核验」</p></div>';
    } else {
      html += '<div class="doc-list">' + docs.map(function (x) {
        var d = x.doc;
        return '<article class="doc-card">' +
          '<div class="doc-head">' +
          '<span class="doc-cat">' + esc(d.category) + "</span>" +
          '<h4>' + esc(d.title) + "</h4>" +
          '<span class="verify ' + (d.verified ? "ok" : "warn") + '">' + (d.verified ? "已核验" : "仅摘要") + "</span>" +
          "</div>" +
          '<div class="doc-meta"><span>' + esc(x.province.name) + "</span><span>" + esc(d.issuer || "—") + "</span>" +
          (d.docNo ? "<span>" + esc(d.docNo) + "</span>" : "") + "<span>" + esc(d.issuedAt || "印发日期未确认") + "</span>" +
          '<span class="src ' + (d.sourceType === "official" ? "ok" : "warn") + '">' +
          (d.sourceType === "official" ? "官方站点" : "转载页面") + "</span></div>" +
          (d.peakStatement ? '<p class="doc-peak"><span>达峰表述</span>' + esc(d.peakStatement) + "</p>" : "") +
          (d.analysis && d.analysis.peakYear ? '<p class="doc-derived"><span>规则抽取</span>' + d.analysis.peakYear +
            " 年前达峰 · 承诺措辞 " + esc(d.commitment.label) + "</p>" : "") +
          (d.goals && d.goals.length
            ? '<details class="doc-goals"><summary>关键目标（' + d.goals.length + ' 条）</summary><ul>' +
              d.goals.map(function (g) { return "<li>" + esc(g) + "</li>"; }).join("") + "</ul></details>"
            : "") +
          (d.summary ? '<p class="doc-summary">' + esc(d.summary) + "</p>" : "") +
          '<div class="doc-actions"><a class="btn-link" href="' + esc(d.url) + '" target="_blank" rel="noopener noreferrer">查看原文 ↗</a>' +
          '<button type="button" class="btn-link" data-go-forecast="' + esc(x.province.id) + '">用该省做预测</button></div>' +
          "</article>";
      }).join("") + "</div>";
    }

    html += '<p class="unit-note">核验状态说明：<b>已核验</b> = 检索时已打开页面读到正文或主要目标；<b>仅摘要</b> = 只读到检索摘要。' +
      "来源类型按链接主机名判定（*.gov.cn 记为官方站点，其余为转载）。达峰年与达峰后节奏由规则从原文表述中抽取，" +
      "原文若未写明则不做推断。" + (meta.generatedAt ? "政策库生成日期 " + esc(meta.generatedAt) + "。" : "") + "</p>";

    dom.resultBody.innerHTML = html;

    // 控件绑定
    var search = document.getElementById("policySearch");
    if (search) {
      search.addEventListener("input", debounce(function () {
        state.policyFilter.q = search.value.trim();
        renderPolicy();
        var again = document.getElementById("policySearch");
        if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
      }, 220));
    }
    var verified = document.getElementById("policyVerified");
    if (verified) {
      verified.addEventListener("change", function () {
        state.policyFilter.verifiedOnly = verified.checked;
        renderPolicy();
      });
    }
    var cats = document.getElementById("policyCats");
    if (cats) {
      cats.addEventListener("click", function (e) {
        var btn = e.target.closest("button[data-cat]");
        if (!btn) return;
        state.policyFilter.category = btn.dataset.cat;
        renderPolicy();
      });
    }
    var pills = qs(".province-pills");
    if (pills) {
      pills.addEventListener("click", function (e) {
        var btn = e.target.closest("button[data-province-pill]");
        if (!btn) return;
        var id = btn.dataset.provincePill;
        state.policyFilter.province = state.policyFilter.province === id ? "" : id;
        dom.provinceEl.value = state.policyFilter.province;
        renderPolicy();
      });
    }
  }

  /* ============ 渲染：趋势预测 ============ */
  var ENERGY_FORECAST_FUELS = [
    { id: "Electricity", label: "电力" },
    { id: "Raw_Coal", label: "原煤" },
    { id: "Natural_Gas", label: "天然气" },
    { id: "Gasoline", label: "汽油" },
    { id: "Diesel_Oil", label: "柴油" },
    { id: "Coke", label: "焦炭" }
  ];

  function policyAnchorFor(pid) {
    if (!state.policies || !state.policies.provinces[pid]) return null;
    var agg = state.policies.provinces[pid].aggregate;
    return agg && agg.available ? agg : null;
  }


  function renderForecast(params) {
    destroyCharts();
    var page = pageById("forecast");
    state.lastQueryByPage[page.id] = params;
    var pid = params.provinceId;
    var categoryId = params.categoryId || "all";
    var until = parseInt(params.forecastUntil, 10) || 2030;
    var scope = params.forecastScope || "carbon";

    dom.resultTitle.textContent = "趋势预测";
    dom.resultMeta.textContent = provinceName(pid) + " · " + (categoryId === "all" ? "全部行业" : categoryLabel(categoryId)) +
      " · 预测至 " + until + " 年";

    if (isRegion(pid)) {
      dom.resultBody.innerHTML = regionNoticeHTML(pid, "趋势预测");
      return;
    }

    if (scope !== "carbon" && !state.energy) {
      if (state.energyStatus === "error") {
        dom.resultBody.innerHTML = '<div class="banner error"><strong>能源清单加载失败</strong><p>' +
          esc((state.energyError && state.energyError.message) || "") +
          '</p><button type="button" class="btn-ghost" data-action="retry-energy">重试</button></div>';
        return;
      }
      dom.resultBody.innerHTML = loadingHTML("正在加载能源清单（20 MB，首次较慢）");
      loadEnergy().then(function (ok) { if (ok) renderForecast(params); });
      return;
    }

    chartQueue = [];
    var sections = [];
    if (scope === "carbon" || scope === "both") sections.push(forecastCarbonBlock(pid, categoryId, until));
    if (scope === "energy" || scope === "both") sections.push(forecastEnergyBlock(pid, categoryId, until));

    var html = sections.filter(Boolean).join("");
    if (!html) {
      dom.resultBody.innerHTML = '<div class="no-data">所选省份历史数据不足，无法生成预测</div>';
      return;
    }
    dom.resultBody.innerHTML = html;
    afterRender(flushCharts);
  }

  function forecastCarbonBlock(pid, categoryId, until) {
    var series = carbonSeries(pid, categoryId);
    var anchor = (state.policies && state.policies.provinces[pid])
      ? state.policies.provinces[pid].aggregate
      : null;
    var res = CF.composeForecast(series, { untilYear: until, policy: anchor });
    if (!res) {
      return '<p class="unit-note">' + esc(provinceName(pid)) + " 在「" +
        esc(categoryId === "all" ? "全部行业" : categoryLabel(categoryId)) +
        "」的有效历史点不足 3 个，无法预测。</p>";
    }
    var bt = CF.backtest(series, { policy: anchor, holdout: 3 });
    var lastHist = res.historical[res.historical.length - 1];
    var end = res.forecast[res.forecast.length - 1];
    var policyAvailable = !!(anchor && anchor.available);

    var stats = [
      ["基准年实际", fmt(lastHist.value, 1), lastHist.year + " 年 · Mt CO₂"],
      [until + " 年预测", fmt(end.value, 1), "区间 " + fmt(end.lo, 1) + "–" + fmt(end.hi, 1) + " Mt"],
      ["年均变化", res.stats.cagr == null ? "—" : pct(res.stats.cagr), "预测期复合增速"],
      ["拟合 R²", res.stats.r2 == null ? "—" : res.stats.r2.toFixed(3), "窗口 " + res.stats.windowStart + "–" + res.stats.windowEnd],
      ["回测误差", bt && bt.model != null ? bt.model.toFixed(2) + "%" : "—", "1–3 年滚动 MAPE"]
    ].map(function (k) {
      return '<div class="stat-card"><div class="label">' + esc(k[0]) + '</div><div class="value" style="font-size:1.15rem">' +
        esc(k[1]) + '</div><div class="unit">' + esc(k[2]) + "</div></div>";
    }).join("");

    var chart = '<div class="chart-card"><h3>历史与综合预测（Mt CO₂）' +
      '<span class="chart-tags"><span class="tag solid">历史</span><span class="tag dashed">综合预测</span>' +
      (state.forecastView.showBand ? '<span class="tag band">不确定区间</span>' : "") +
      (state.forecastView.showStat ? '<span class="tag dotted">纯统计趋势</span>' : "") + "</span></h3>" +
      '<div class="chart-wrap" style="height:400px"><canvas id="chartForecastMain"></canvas></div></div>';

    chartQueue.push({ id: "chartForecastMain", config: buildForecastChartConfig(res) });

    return '<p class="section-title" style="margin-top:0">碳排放 · ' + esc(provinceName(pid)) +
      (categoryId !== "all" ? " · " + esc(categoryLabel(categoryId)) : "") + "</p>" +
      '<div class="stats-row">' + stats + "</div>" + chart +
      methodBlock(res, bt, anchor, policyAvailable, until);
  }

  function buildForecastChartConfig(res) {
    var years = [];
    for (var y = res.historical[0].year; y <= res.forecast[res.forecast.length - 1].year; y++) years.push(y);
    var histMap = {}, foreMap = {}, loMap = {}, hiMap = {}, statMap = {};
    res.historical.forEach(function (p) { histMap[p.year] = p.value; });
    res.forecast.forEach(function (p) {
      foreMap[p.year] = p.value; loMap[p.year] = p.lo; hiMap[p.year] = p.hi; statMap[p.year] = p.statValue;
    });
    var joinYear = res.historical[res.historical.length - 1].year;
    var datasets = [{
      label: "历史",
      data: years.map(function (y) { return histMap[y] == null ? null : histMap[y]; }),
      borderColor: colorAt(0), backgroundColor: "rgba(61,154,110,0.10)",
      borderWidth: 2.5, pointRadius: 3, pointHoverRadius: 6, tension: 0.2, fill: false, spanGaps: true
    }, {
      label: "综合预测",
      data: years.map(function (y) {
        if (foreMap[y] != null) return foreMap[y];
        return y === joinYear ? histMap[y] : null;
      }),
      borderColor: colorAt(2), borderWidth: 2.5, borderDash: [7, 4],
      pointRadius: 4, pointBackgroundColor: colorAt(2), pointBorderColor: "#0f1419", pointBorderWidth: 1.5,
      tension: 0.2, fill: false, spanGaps: true
    }];

    if (state.forecastView.showBand) {
      datasets.push({
        label: "区间上限", data: years.map(function (y) { return hiMap[y] == null ? null : hiMap[y]; }),
        borderColor: "transparent", backgroundColor: "transparent", pointRadius: 0, fill: false, spanGaps: true
      });
      datasets.push({
        label: "区间下限", data: years.map(function (y) { return loMap[y] == null ? null : loMap[y]; }),
        borderColor: "transparent", backgroundColor: "rgba(232,168,74,0.15)", pointRadius: 0, fill: "-1", spanGaps: true
      });
    }
    if (state.forecastView.showStat) {
      datasets.push({
        label: "纯统计趋势", data: years.map(function (y) { return statMap[y] == null ? null : statMap[y]; }),
        borderColor: colorAt(1), borderWidth: 1.5, borderDash: [2, 3], pointRadius: 0, fill: false, spanGaps: true
      });
    }

    return {
      type: "line",
      data: { labels: years.map(String), datasets: datasets },
      options: Object.assign({}, chartDefaults(), {
        interaction: { mode: "index", intersect: false },
        plugins: Object.assign({}, chartDefaults().plugins, {
          legend: {
            labels: {
              color: "#8b9cb3",
              filter: function (item) { return item.text !== "区间上限" && item.text !== "区间下限"; }
            }
          },
          tooltip: {
            filter: function (item) { return item.dataset.label !== "区间上限"; },
            callbacks: {
              title: function (items) { return items.length ? items[0].label + " 年" : ""; },
              label: function (ctx) {
                var label = ctx.dataset.label;
                var val = fmt(ctx.raw, 1) + " Mt CO₂";
                if (label === "区间下限") return "区间下限 " + val;
                return label + " " + val;
              }
            }
          }
        })
      })
    };
  }

  function forecastEnergyBlock(pid, categoryId, until) {
    var cards = [];
    ENERGY_FORECAST_FUELS.forEach(function (fuel) {
      var series = energySeries(pid, categoryId, fuel.id);
      var res = CF.composeForecast(series, { untilYear: until, policy: null });
      if (!res) {
        cards.push('<div class="mini-card"><div class="mini-title">' + esc(fuel.label) + '</div>' +
          '<div class="mini-empty">历史数据不足</div></div>');
        return;
      }
      var last = res.historical[res.historical.length - 1];
      var end = res.forecast[res.forecast.length - 1];
      cards.push('<div class="mini-card"><div class="mini-title">' + esc(fuel.label) + '</div>' +
        '<div class="mini-value">' + fmt(end.value, 1) + '</div>' +
        '<div class="mini-note">' + until + " 年预测 · 基准 " + last.year + " " + fmt(last.value, 1) +
        " · " + (res.stats.cagr == null ? "—" : pct(res.stats.cagr)) + "</div>" +
        '<div class="chart-wrap mini"><canvas id="chartFuel_' + fuel.id + '"></canvas></div></div>');
      chartQueue.push({ id: "chartFuel_" + fuel.id, config: miniForecastConfig(res) });
    });

    return '<p class="section-title">能源消费预测</p>' +
      '<p class="unit-note" style="margin-top:0">能源品种与碳达峰文件的目标口径不同（政策文件约束的是碳排放与能耗强度），' +
      "因此能源部分只使用统计模型，不叠加政策锚点。</p>" +
      '<div class="mini-grid">' + cards.join("") + "</div>";
  }

  function miniForecastConfig(res) {
    var years = [];
    for (var y = res.historical[0].year; y <= res.forecast[res.forecast.length - 1].year; y++) years.push(y);
    var histMap = {}, foreMap = {};
    res.historical.forEach(function (p) { histMap[p.year] = p.value; });
    res.forecast.forEach(function (p) { foreMap[p.year] = p.value; });
    var joinYear = res.historical[res.historical.length - 1].year;
    return {
      type: "line",
      data: {
        labels: years.map(String),
        datasets: [{
          data: years.map(function (y) { return histMap[y] == null ? null : histMap[y]; }),
          borderColor: colorAt(0), borderWidth: 2, pointRadius: 2, fill: false, tension: 0.2
        }, {
          data: years.map(function (y) { return foreMap[y] != null ? foreMap[y] : (y === joinYear ? histMap[y] : null); }),
          borderColor: colorAt(2), borderWidth: 2, borderDash: [6, 4], pointRadius: 2, fill: false, tension: 0.2
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        animation: REDUCED_MOTION ? false : { duration: 300 },
        plugins: { legend: { display: false } },
        scales: { x: { display: false }, y: { display: false } }
      }
    };
  }

  function methodBlock(res, bt, anchor, policyAvailable, until) {
    var rows = [
      ["拟合窗口", res.stats.windowStart + "–" + res.stats.windowEnd + "（" + res.stats.windowYears + " 年）"],
      ["斜率（原始 / 收缩后）", res.stats.slopeRaw + " / " + res.stats.slope + " Mt/年（R² 收缩系数 " + res.stats.shrink + "）"],
      ["阻尼系数 φ", String(res.stats.phi) + "（远期增量按 φ 衰减）"],
      ["残差标准差 σ", res.stats.sigma + " Mt"],
      ["政策锚点", res.policy.applied
        ? res.policy.peakYear + " 年达峰，达峰后 " + (res.policy.declineRate * 100).toFixed(1) + "%/年"
        : (res.policy.reason || "未启用")],
      ["回测（模型 / 旧线性 / 持平）", bt && bt.model != null
        ? bt.model.toFixed(2) + "% / " + (bt.linear == null ? "—" : bt.linear.toFixed(2) + "%") + " / " +
          (bt.naive == null ? "—" : bt.naive.toFixed(2) + "%")
        : "样本不足"]
    ];

    return '<div class="method-block">' +
      '<div class="method-head"><h3>方法与依据</h3>' +
      '<div class="method-toggles">' +
      '<label class="switch"><input type="checkbox" id="toggleBand"' + (state.forecastView.showBand ? " checked" : "") + " /> 不确定区间</label>" +
      '<label class="switch"><input type="checkbox" id="toggleStat"' + (state.forecastView.showStat ? " checked" : "") + " /> 纯统计趋势</label>" +
      "</div></div>" +
      '<div class="method-grid">' + rows.map(function (r) {
        return '<div class="method-row"><span class="method-key">' + esc(r[0]) +
          '</span><span class="method-val">' + esc(r[1]) + "</span></div>";
      }).join("") + "</div>" +
      '<div class="method-policy">' +
      (policyAvailable
        ? "<p><strong>政策依据</strong>（" + (anchor.scope === "sector" ? "行业口径" : "全省口径") + " · " +
          (anchor.sourceVerified ? "已核验" : "仅摘要") + "）：《" + esc(anchor.sourceTitle || "") + "》" +
          (anchor.sourceUrl ? ' <a href="' + esc(anchor.sourceUrl) + '" target="_blank" rel="noopener noreferrer">原文 ↗</a>' : "") + "</p>" +
          (anchor.peakSentence ? '<blockquote class="anchor-quote">「' + esc(anchor.peakSentence) + "」</blockquote>" : "") +
          '<p class="muted">融合方式：综合值 = (1−α)·统计趋势 + α·政策路径，α 随预测步长从 20% 升到 72%；' +
          "达峰年前的统计与政策曲线基本重合，差异主要体现在达峰年之后。" +
          (res.policy.applied ? "" : "当前省份：" + esc(res.policy.reason || "") + "，因此未叠加。") + "</p>"
        : "<p><strong>未找到可用政策锚点</strong>：" + esc(res.policy.reason || "") + "。预测仅为统计外推。</p>") +
      "</div>" +
      '<details class="method-detail"><summary>局限与口径</summary><ul>' +
      "<li>阻尼趋势无法表达结构性突变（能源转型、产业迁移），只作参考区间。</li>" +
      "<li>回测是 1–3 年的短期滚动误差；" + until + " 年的长期误差必然更大，区间已按步长放大。</li>" +
      "<li>政策锚点只使用原文中明确写出的达峰年份与达峰后节奏；文件未写明的省份不做推断。</li>" +
      "<li>斜率按 R² 收缩（下限 0.25），低信噪比序列会更接近「持平」，避免把噪声当趋势。</li>" +
      "<li>30 个省级行政区的碳达峰文件在达峰年份上高度一致（多为 2030 年），因此政策层主要作用于达峰后的路径形状。</li>" +
      "</ul></details></div>";
  }

  /* ============ 表单事件 ============ */
  function handleSubmit(e) {
    if (e) e.preventDefault();
    var page = currentPage();
    if (!page) return;
    var vals = readForm(page);
    var v = page.validate(vals);
    if (!v.valid) {
      dom.resultBody.innerHTML = '<div class="empty-state anim-fade"><div class="empty-icon">' +
        (v.icon || "⚠️") + "</div><p>" + esc(v.message) + "</p></div>";
      return;
    }
    destroyCharts();
    var target = page;
    if (target.needsEnergy && !state.energy && state.energyStatus !== "error") {
      // 让 render 自己处理加载态，这里不阻塞
      loadEnergy();
    }
    state.lastQueryByPage[target.id] = vals;
    target.render(vals);
    scrollToResults();
  }

  /* ============ 事件绑定 ============ */
  function bindEvents() {
    dom.form.addEventListener("submit", handleSubmit);

    if (dom.sidebarNav) {
      dom.sidebarNav.addEventListener("click", function (e) {
        var btn = e.target.closest("button[data-page]");
        if (!btn) return;
        switchToPage(btn.dataset.page);
      });
    }

    dom.resultBody.addEventListener("click", function (e) {
      var go = e.target.closest("[data-go]");
      if (go) { switchToPage(go.dataset.go); return; }
      var goOverview = e.target.closest("[data-go-overview]");
      if (goOverview) { switchToPage("overview"); return; }
      var goPolicy = e.target.closest("[data-go-policy]");
      if (goPolicy) {
        state.policyFilter.province = goPolicy.dataset.goPolicy || "";
        dom.provinceEl.value = state.policyFilter.province;
        switchToPage("policy");
        return;
      }
      var goForecast = e.target.closest("[data-go-forecast]");
      if (goForecast) {
        var pid = goForecast.dataset.goForecast;
        dom.provinceEl.value = pid;
        state.policyFilter.province = pid;
        switchToPage("forecast");
        dom.form.requestSubmit();
        return;
      }
      var card = e.target.closest(".province-card[data-province]");
      if (card) {
        var latest = yearsOf().slice(-1)[0];
        dom.provinceEl.value = card.dataset.province;
        dom.yearEl.value = String(latest);
        dom.listTypeEl.value = "carbon";
        dom.industryCategoryEl.value = "all";
        state.lastQueryByPage.overview = { sortBy: state.sortBy };
        switchToPage("data");
        dom.form.requestSubmit();
        return;
      }
      var regionCard = e.target.closest("[data-region]");
      if (regionCard) {
        dom.provinceEl.value = regionCard.dataset.region;
        switchToPage("data");
        renderRegionDetail(regionCard.dataset.region);
        scrollToResults();
        return;
      }
      var tab = e.target.closest(".sort-tab[data-sort]");
      if (tab) {
        state.sortBy = tab.dataset.sort;
        renderOverview({ sortBy: state.sortBy });
        return;
      }
      var retry = e.target.closest('[data-action="retry-energy"]');
      if (retry) {
        state.energyStatus = "idle";
        loadEnergy();
        var page = currentPage();
        if (page && state.lastQueryByPage[page.id]) page.render(state.lastQueryByPage[page.id]);
        return;
      }
    });

    dom.viewModeEl.addEventListener("click", function (e) {
      var btn = e.target.closest("button[data-view]");
      if (!btn) return;
      state.viewModeByPage[state.pageId] = btn.dataset.view;
      qsa("button[data-view]", dom.viewModeEl).forEach(function (b) { b.classList.toggle("active", b === btn); });
      var page = currentPage();
      if (page && state.lastQueryByPage[page.id]) page.render(state.lastQueryByPage[page.id]);
    });

    dom.industryCategoryEl.addEventListener("change", function () {
      var page = currentPage();
      if (page && state.lastQueryByPage[page.id] && (page.id === "data" || page.id === "industry" || page.id === "forecast" || page.id === "compare")) {
        dom.form.requestSubmit();
      }
    });
    [dom.forecastUntilEl, dom.forecastScopeEl].forEach(function (el) {
      el.addEventListener("change", function () {
        var page = currentPage();
        if (page.id === "forecast" && state.lastQueryByPage[page.id]) dom.form.requestSubmit();
      });
    });

    dom.provinceEl.addEventListener("change", function () {
      var page = currentPage();
      if (page.id === "policy") {
        state.policyFilter.province = dom.provinceEl.value;
        renderPolicy();
      } else if (state.lastQueryByPage[page.id] && page.id !== "home") {
        dom.form.requestSubmit();
      }
    });

    dom.provinceMultiListEl.addEventListener("change", function (e) {
      var cb = e.target.closest("input[type='checkbox']");
      if (!cb) return;
      if (cb.checked) {
        if (state.selectedProvinces.length >= 5) { cb.checked = false; return; }
        if (state.selectedProvinces.indexOf(cb.value) === -1) state.selectedProvinces.push(cb.value);
      } else {
        state.selectedProvinces = state.selectedProvinces.filter(function (v) { return v !== cb.value; });
      }
      syncMultiSelectUI();
    });

    // 预测页的区间/统计曲线开关
    dom.resultBody.addEventListener("change", function (e) {
      if (e.target.id === "toggleBand") {
        state.forecastView.showBand = e.target.checked;
        var page = currentPage();
        if (state.lastQueryByPage[page.id]) page.render(state.lastQueryByPage[page.id]);
      } else if (e.target.id === "toggleStat") {
        state.forecastView.showStat = e.target.checked;
        var p2 = currentPage();
        if (state.lastQueryByPage[p2.id]) p2.render(state.lastQueryByPage[p2.id]);
      }
    });

    if (dom.searchBtn) {
      dom.searchBtn.addEventListener("click", function () {
        var q = dom.searchInput.value.trim();
        if (!q) return;
        window.open("https://cn.bing.com/search?q=" + encodeURIComponent(q), "_blank", "noopener");
      });
    }
    if (dom.searchInput) {
      dom.searchInput.addEventListener("keydown", function (e) { if (e.key === "Enter") dom.searchBtn.click(); });
    }

    window.addEventListener("hashchange", function () {
      var id = (window.location.hash || "").replace(/^#\/?/, "").split("?")[0];
      if (id && pageById(id) && id !== state.pageId) switchToPage(id, { hash: false });
    });
  }

  function debounce(fn, wait) {
    var timer = null;
    return function () {
      var args = arguments;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(null, args); }, wait);
    };
  }

  /* ============ 侧边栏收起 ============ */
  var SIDEBAR_KEY = "carbonQuery.sidebarCollapsed";

  function applySidebar(collapsed, persist) {
    if (dom.appLayout) dom.appLayout.classList.toggle("sidebar-collapsed", collapsed);
    if (dom.sidebarToggle) {
      dom.sidebarToggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
      dom.sidebarToggle.setAttribute("aria-label", collapsed ? "展开侧边栏" : "收起侧边栏");
      dom.sidebarToggle.title = collapsed ? "展开侧边栏" : "收起侧边栏";
      var glyph = dom.sidebarToggle.querySelector(".toggle-glyph");
      if (glyph) glyph.textContent = collapsed ? "»" : "«";
    }
    if (persist) {
      try { localStorage.setItem(SIDEBAR_KEY, collapsed ? "1" : "0"); } catch (e) { /* 隐私模式忽略 */ }
    }
  }

  function initSidebar() {
    var collapsed = false;
    try { collapsed = localStorage.getItem(SIDEBAR_KEY) === "1"; } catch (e) { /* ignore */ }
    applySidebar(collapsed, false);
    if (dom.sidebarToggle) {
      dom.sidebarToggle.addEventListener("click", function () {
        var next = !(dom.appLayout && dom.appLayout.classList.contains("sidebar-collapsed"));
        applySidebar(next, true);
      });
    }
  }

  /* ============ 初始化 ============ */
  function fillSelectors() {
    if (!state.carbon) return;
    var provinces = provinceList();
    var prevProvince = dom.provinceEl.value;
    var options = '<option value="">请选择</option>' + provinces.map(function (p) {
      return '<option value="' + esc(p.id) + '">' + esc(p.name) + "</option>";
    }).join("");
    if (state.regions) {
      options += '<optgroup label="清单外地区（口径不同）">' + regionOrder().map(function (id) {
        var r = state.regions.regions[id];
        return '<option value="' + esc(id) + '">' + esc(r.name) + "</option>";
      }).join("") + "</optgroup>";
    }
    dom.provinceEl.innerHTML = options;
    if (prevProvince) dom.provinceEl.value = prevProvince;
    dom.provinceEl.disabled = false;

    var years = yearsOf().slice().sort(function (a, b) { return b - a; });
    var prevYear = dom.yearEl.value;
    dom.yearEl.innerHTML = years.map(function (y) { return '<option value="' + y + '">' + y + " 年</option>"; }).join("");
    if (prevYear && years.indexOf(Number(prevYear)) !== -1) dom.yearEl.value = prevYear;
    dom.yearEl.disabled = false;

    dom.submitBtn.disabled = false;
    buildMultiSelect();
  }

  function init() {
    bindEvents();
    initSidebar();
    var initial = (window.location.hash || "").replace(/^#\/?/, "").split("?")[0];
    if (!pageById(initial)) initial = "home";
    state.pageId = initial;
    buildSidebar();
    configurePanel(currentPage());
    dom.resultMeta.textContent = "正在加载数据…";
    dom.resultBody.innerHTML = loadingHTML("正在读取 CEADs 清单");

    loadJSON("data/carbon-inventory.json", "data/carbon-inventory.js", "__CARBON__")
      .then(function (carbon) {
        state.carbon = carbon;
        updateDataStatus();
        fillSelectors();
        return loadJSON("data/policies.json", "data/policies.js", "__POLICIES__")
          .then(function (pol) { state.policies = pol; })
          .catch(function () { state.policies = null; });
      })
      .then(function () {
        // 清单外地区是补充数据，加载失败不影响主功能
        return loadJSON("data/regions.json", "data/regions.js", "__REGIONS__")
          .then(function (regions) {
            state.regions = regions;
            // 地区是后加载的，必须重建省份下拉才能出现「清单外地区」分组
            fillSelectors();
            updateDataStatus();
          })
          .catch(function () { state.regions = null; });
      })
      .then(function () {
        updateDataStatus();
        var page = currentPage();
        page.render(lastParams(page));
        // 能源数据延后加载，先让首屏渲染出来
        setTimeout(function () { loadEnergy(); }, 120);
      })
      .catch(function (err) {
        dom.resultMeta.textContent = "数据加载失败";
        dom.resultBody.innerHTML = '<div class="banner error"><strong>无法加载清单数据</strong><p>' + esc(err.message) +
          '</p><p>请在项目根目录运行：</p><code>node scripts/serve.mjs</code>' +
          '<p>然后访问 <a href="http://127.0.0.1:5173/" rel="noopener">http://127.0.0.1:5173/</a></p></div>';
        dom.provinceEl.innerHTML = '<option value="">加载失败</option>';
        dom.yearEl.innerHTML = '<option value="">—</option>';
      });
  }

  /* 调试/自动化测试句柄：暴露状态与页面切换，便于无头浏览器做冒烟测试 */
  window.__carbonApp = {
    state: state,
    pages: PAGES,
    switchToPage: switchToPage,
    currentPage: currentPage,
    submit: function () { dom.form.requestSubmit(); }
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();

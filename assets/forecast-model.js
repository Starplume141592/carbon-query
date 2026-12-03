/*!
 * forecast-model.js — 省级碳排放/能源趋势预测引擎（浏览器 + Node 双用）
 *
 * 设计目标（相对旧版「13 年一元线性回归直接外推到 2030」）：
 *  1. 稳健拟合：Theil–Sen 中位数斜率，抵抗 2020 疫情这类异常年；
 *  2. 近期窗口：只用最近 windowYears 年拟合，避免 2010–2013 高增长段把斜率抬高；
 *  3. 阻尼趋势：远期增量按 φ 衰减，避免线性外推无限增长；
 *  4. 政策锚定：从省级碳达峰文件原文用可解释规则提取达峰年与达峰后下降节奏，
 *     生成政策曲线，与统计曲线按预测步长加权融合（远期更相信政策约束）；
 *  5. 不确定区间：残差标准差 + 政策不确定性按平方和合成；
 *  6. 滚动回测：给出模型 / 旧线性模型 / 持平基准的 MAPE，用于诚实披露精度；
 *  7. 多模型比较：短年度序列上可用的 Holt 阻尼、AR(1) 差分、对数阻尼与等权集成，
 *     全部走同一套回测口径，避免把「模型更复杂」误当成「预测更准」。
 *
 * 注意：这是启发式组合模型，不是官方或学术预测。所有参数都可由 UI 展示与复核。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CarbonForecast = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var DEFAULTS = {
    windowYears: 8,       // 拟合窗口
    phi: 0.82,            // 阻尼系数：远期增量衰减
    bandZ: 1.96,          // 区间倍数
    policyWeightMax: 0.72,// 远期政策权重上限
    policyWeightBase: 0.2,// 起点政策权重
    policyWeightSpan: 10, // 权重从 base 线性升到 max 的年数
    defaultPeakYear: 2030,
    defaultDeclineRate: 0.012, // 达峰后年均下降 1.2%
    /* 默认保留论文口径（Theil–Sen）；集成模型由 UI 显式选择，避免悄悄改掉已发表数字 */
    model: "theil-sen",
    ensembleWeights: { "theil-sen": 1 / 3, "log-damped": 1 / 3, "ar1": 1 / 3 }
  };

  /* 模型注册表：顺序即对比表的展示顺序（由弱到强，集成放最后） */
  var MODELS = {
    "naive": {
      label: "持平基准",
      short: "持平",
      note: "下一年等于本年，作为「预测是否真的有用」的下限。"
    },
    "linear": {
      label: "全窗口线性外推",
      short: "线性",
      note: "对全部年份做最小二乘直线外推，即改造前的旧模型。"
    },
    "theil-sen": {
      label: "Theil–Sen 阻尼趋势",
      short: "稳健趋势",
      note: "近 8 年中位数斜率 + R² 收缩 + φ 阻尼，抗离群年。"
    },
    "log-damped": {
      label: "对数阻尼增长",
      short: "对数增长",
      note: "在对数尺度上估计增长率并阻尼，适合仍处上升期的省份。"
    },
    "ar1": {
      label: "AR(1) 差分自回归",
      short: "AR(1)",
      note: "对年度增量建模，捕捉短期动量；系数做稳定性和步长约束。"
    },
    "holt": {
      label: "Holt 阻尼指数平滑",
      short: "Holt",
      note: "水平 + 趋势的指数平滑，α/β/φ 用窗口内一步误差网格搜索。"
    },
    "ensemble": {
      label: "三模型等权集成",
      short: "集成",
      note: "稳健趋势、对数增长、AR(1) 等权平均，降低单一结构误设的风险。"
    }
  };

  var COMPARE_MODELS = ["naive", "linear", "theil-sen", "log-damped", "ar1", "holt", "ensemble"];

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function median(arr) {
    if (!arr.length) return NaN;
    var s = arr.slice().sort(function (a, b) { return a - b; });
    var mid = s.length >> 1;
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }

  /* ---------- 1. 稳健拟合 ---------- */

  /** Theil–Sen：所有点对斜率的中位数，抗离群值 */
  function theilSen(points) {
    var slopes = [];
    for (var i = 0; i < points.length; i++) {
      for (var j = i + 1; j < points.length; j++) {
        var dx = points[j].year - points[i].year;
        if (!dx) continue;
        slopes.push((points[j].value - points[i].value) / dx);
      }
    }
    if (!slopes.length) return null;
    var slope = median(slopes);
    var intercept = median(points.map(function (p) { return p.value - slope * p.year; }));
    return { slope: slope, intercept: intercept, predict: function (y) { return intercept + slope * y; } };
  }

  /** 最小二乘：用于全窗口线性基准与 AR(1) 差分回归 */
  function leastSquares(points) {
    var n = points.length;
    if (n < 2) return null;
    var sX = 0, sY = 0, sXY = 0, sXX = 0;
    points.forEach(function (p) {
      sX += p.x; sY += p.y; sXY += p.x * p.y; sXX += p.x * p.x;
    });
    var denom = n * sXX - sX * sX;
    if (Math.abs(denom) < 1e-12) return null;
    var slope = (n * sXY - sX * sY) / denom;
    var intercept = (sY - slope * sX) / n;
    return { slope: slope, intercept: intercept, predict: function (x) { return intercept + slope * x; } };
  }

  /** R²：相对拟合窗口均值的解释度（可能为负，不截断） */
  function rSquared(points, predictFn) {
    var mean = points.reduce(function (s, p) { return s + p.value; }, 0) / points.length;
    var ssTot = 0, ssRes = 0;
    points.forEach(function (p) {
      ssTot += Math.pow(p.value - mean, 2);
      ssRes += Math.pow(p.value - predictFn(p.year), 2);
    });
    if (ssTot < 1e-12) return 1;
    return 1 - ssRes / ssTot;
  }

  /** 残差标准差（自由度 n-2） */
  function residualSigma(points, predictFn) {
    if (points.length <= 2) return 0;
    var ss = points.reduce(function (s, p) { return s + Math.pow(p.value - predictFn(p.year), 2); }, 0);
    return Math.sqrt(ss / (points.length - 2));
  }

  /* ---------- 2. 阻尼趋势 ---------- */

  /** 从 lastValue 出发，按 slope 增量并以 φ 衰减，返回各年数值 */
  function dampedPath(lastYear, lastValue, slope, untilYear, phi) {
    var out = [], acc = 0, factor = 1;
    for (var y = lastYear + 1; y <= untilYear; y++) {
      factor *= phi;
      acc += factor;
      out.push({ year: y, value: lastValue + slope * acc });
    }
    return out;
  }

  /* ---------- 3. 单模型统计路径 ---------- */

  /**
   * 取序列的拟合窗口（最后 windowYears 个点）。
   * 所有模型共用同一个窗口长度，保证横向比较时信息量一致。
   */
  function fitWindow(clean, options) {
    return clean.slice(Math.max(0, clean.length - options.windowYears));
  }

  function flatPath(lastYear, lastValue, untilYear) {
    var out = [];
    for (var y = lastYear + 1; y <= untilYear; y++) out.push({ year: y, value: lastValue });
    return out;
  }

  /** Theil–Sen + R² 收缩 + φ 阻尼 */
  function theilSenPath(clean, untilYear, options) {
    var window = fitWindow(clean, options);
    var fit = theilSen(window);
    if (!fit) return null;
    var slopeRaw = fit.slope;
    var r2 = rSquared(window, fit.predict);
    var sigma = residualSigma(window, fit.predict);
    var shrink = clamp(r2, 0.25, 1);
    var slope = slopeRaw * shrink;
    var last = clean[clean.length - 1];
    return {
      points: dampedPath(last.year, last.value, slope, untilYear, options.phi),
      detail: {
        slopeRaw: slopeRaw, slope: slope, shrink: shrink, r2: r2, sigma: sigma,
        windowStart: window[0].year, windowEnd: window[window.length - 1].year
      }
    };
  }

  /** 对数尺度上的阻尼增长：y_t = exp(a + b·t)，b 同样按 R² 收缩与 φ 阻尼 */
  function logDampedPath(clean, untilYear, options) {
    var window = fitWindow(clean, options);
    // 对数变换要求正值；排放/能源序列理论上都 > 0，异常 0 值用 1e-6 兜底
    var logPoints = window.map(function (p) {
      return { year: p.year, value: Math.log(Math.max(p.value, 1e-6)) };
    });
    var fit = theilSen(logPoints);
    if (!fit) return null;
    var r2 = rSquared(logPoints, fit.predict);
    var shrink = clamp(r2, 0.25, 1);
    var slope = fit.slope * shrink;
    var last = clean[clean.length - 1];
    var logLast = Math.log(Math.max(last.value, 1e-6));
    var path = [];
    var acc = 0, factor = 1;
    for (var y = last.year + 1; y <= untilYear; y++) {
      factor *= options.phi;
      acc += factor;
      path.push({ year: y, value: Math.exp(logLast + slope * acc) });
    }
    return {
      points: path,
      detail: { logSlopeRaw: fit.slope, logSlope: slope, shrink: shrink, r2: r2 }
    };
  }

  /**
   * AR(1) 差分：d_t = c + ρ·d_{t-1} + ε，再把增量累加回水平值。
   * 年度排放的增量序列常有正自相关，因此它能捕捉「恢复/回落」的短期动量；
   * 但 ρ 接近 ±1 时外推会爆炸，所以对 ρ、漂移和单年步长都设有界约束。
   */
  function ar1Path(clean, untilYear, options) {
    var y = clean.map(function (p) { return p.value; });
    var n = y.length;
    var last = clean[n - 1];
    if (n < 6) return { points: flatPath(last.year, last.value, untilYear), detail: { rho: 0, drift: 0, note: "样本不足" } };

    var d = [];
    for (var i = 1; i < n; i++) d.push(y[i] - y[i - 1]);
    var xs = d.slice(0, d.length - 1);
    var ys = d.slice(1);
    var m = xs.length;
    var mx = 0, my = 0;
    for (var j = 0; j < m; j++) { mx += xs[j]; my += ys[j]; }
    mx /= m; my /= m;
    var sxx = 0, sxy = 0;
    for (var k = 0; k < m; k++) {
      sxx += Math.pow(xs[k] - mx, 2);
      sxy += (xs[k] - mx) * (ys[k] - my);
    }
    var rho = sxx > 1e-9 ? sxy / sxx : 0;
    var drift = my - rho * mx;
    rho = clamp(rho, -0.5, 0.9);
    drift = clamp(drift, -0.08 * last.value, 0.08 * last.value);

    var stepCap = Math.max(0.12 * last.value, 1e-6);
    var levelCap = Math.max(3 * last.value, last.value + 1e-6);
    var lastDiff = d[d.length - 1];
    var value = last.value;
    var path = [];
    for (var yr = last.year + 1; yr <= untilYear; yr++) {
      lastDiff = clamp(drift + rho * lastDiff, -stepCap, stepCap);
      value = clamp(value + lastDiff, 0, levelCap);
      path.push({ year: yr, value: value });
    }
    return {
      points: path,
      detail: { rho: rho, drift: drift, stepCap: stepCap }
    };
  }

  /** Holt 阻尼指数平滑：α/β/φ 用窗口内一步预测误差做粗网格搜索 */
  function holtPath(clean, untilYear, options) {
    var window = fitWindow(clean, options);
    var n = window.length;
    var last = clean[clean.length - 1];
    if (n < 4) return null;

    var alphas = [0.2, 0.35, 0.5, 0.65, 0.8];
    var betas = [0, 0.05, 0.1, 0.2, 0.3];
    var phis = [0.7, 0.8, 0.9, 0.95];
    var best = null;

    for (var ai = 0; ai < alphas.length; ai++) {
      for (var bi = 0; bi < betas.length; bi++) {
        for (var pi = 0; pi < phis.length; pi++) {
          var alpha = alphas[ai], beta = betas[bi], phi = phis[pi];
          var level = window[0].value;
          var trend = window[1].value - window[0].value;
          var sse = 0;
          for (var t = 1; t < n; t++) {
            var pred = level + phi * trend;
            var err = window[t].value - pred;
            sse += err * err;
            var prevLevel = level;
            level = alpha * window[t].value + (1 - alpha) * pred;
            trend = beta * (level - prevLevel) + (1 - beta) * phi * trend;
          }
          if (!best || sse < best.sse) best = { sse: sse, alpha: alpha, beta: beta, phi: phi, level: level, trend: trend };
        }
      }
    }
    if (!best) return null;

    var stepCap = Math.max(0.25 * last.value, 1e-6);
    var levelCap = Math.max(3 * last.value, last.value + 1e-6);
    var acc = 0, factor = 1, value = best.level;
    var path = [];
    for (var yr = last.year + 1; yr <= untilYear; yr++) {
      factor *= best.phi;
      acc += factor;
      value = clamp(best.level + best.trend * acc, 0, levelCap);
      path.push({ year: yr, value: value });
    }
    return {
      points: path,
      detail: { alpha: best.alpha, beta: best.beta, phi: best.phi, sse: best.sse }
    };
  }

  /** 全窗口最小二乘线性外推（旧模型，保留为对照） */
  function linearPath(clean, untilYear) {
    var points = clean.map(function (p) { return { x: p.year, y: p.value }; });
    var fit = leastSquares(points);
    if (!fit) return null;
    var last = clean[clean.length - 1];
    var path = [];
    for (var y = last.year + 1; y <= untilYear; y++) {
      path.push({ year: y, value: Math.max(0, fit.intercept + fit.slope * y) });
    }
    return { points: path, detail: { slope: fit.slope } };
  }

  /** 统一入口：返回 {points, detail} */
  function buildModelPath(clean, untilYear, model, options) {
    var id = MODELS[model] ? model : DEFAULTS.model;
    var last = clean[clean.length - 1];
    if (id === "naive") return { points: flatPath(last.year, last.value, untilYear), detail: {} };
    if (id === "linear") return linearPath(clean, untilYear);
    if (id === "log-damped") return logDampedPath(clean, untilYear, options);
    if (id === "ar1") return ar1Path(clean, untilYear, options);
    if (id === "holt") return holtPath(clean, untilYear, options);
    if (id === "ensemble") {
      var weights = options.ensembleWeights || DEFAULTS.ensembleWeights;
      var ids = Object.keys(weights).filter(function (k) { return MODELS[k]; });
      if (!ids.length) return theilSenPath(clean, untilYear, options);
      var parts = ids.map(function (key) {
        return { id: key, built: buildModelPath(clean, untilYear, key, options) };
      }).filter(function (p) { return p.built && p.built.points.length; });
      if (!parts.length) return null;
      var totalWeight = parts.reduce(function (s, p) { return s + weights[p.id]; }, 0);
      var points = parts[0].built.points.map(function (point, idx) {
        var value = 0;
        parts.forEach(function (p) {
          value += (weights[p.id] / totalWeight) * p.built.points[idx].value;
        });
        return { year: point.year, value: value };
      });
      return {
        points: points,
        detail: {
          weights: parts.map(function (p) { return { id: p.id, weight: weights[p.id] / totalWeight }; }),
          components: parts.map(function (p) { return p.id; })
        }
      };
    }
    return theilSenPath(clean, untilYear, options);
  }

  /* ---------- 4. 政策文本分析 ---------- */

  var DECLINE_RULES = [
    { re: /稳中有降/, rate: 0.010, basis: "达峰后稳中有降（按 1.0%/年）" },
    { re: /持续下降|稳步下降/, rate: 0.020, basis: "达峰后持续下降（按 2.0%/年）" },
    { re: /逐步下降|缓慢下降/, rate: 0.015, basis: "达峰后逐步下降（按 1.5%/年）" }
  ];

  /**
   * 句子级抽取达峰年：
   *  - 按 。；; 切句，只看同时含「达峰/峰值」与年份的句子；
   *  - 排除「碳达峰取得进展/奠定基础」这类阶段性表述（不是达峰承诺）；
   *  - 排除「部分领域/重点行业/园区/企业率先达峰」这类子口径（不是全省承诺）；
   *  - 年份限定 2024–2040（2005/2010/2015/2020 是基准年）；
   *  - 多个候选句时优先承诺语气最强的（确保/如期/顺利 > 力争 > 平述），同强度取最早年份。
   * 返回的 sentence 保留原文，供界面展示依据。
   */
  var SUB_SCOPE_RE = /(部分|重点|有条件|鼓励|支持|推动|率先建成)[^。；]{0,14}(领域|行业|地区|区域|园区|企业|城市|市县?|基地)[^。；]{0,14}(率先|提前|先行)?[^。；]{0,8}达峰/;

  function findPeakCandidates(text) {
    var frags = String(text || "").split(/[。；;\n]/);
    var yearsIn = function (s) {
      return (s.match(/20\d{2}/g) || []).map(Number).filter(function (y) { return y >= 2024 && y <= 2040; });
    };
    var out = [];
    for (var i = 0; i < frags.length; i++) {
      var s = frags[i];
      if (!/碳达峰|达峰|达到峰值/.test(s)) continue;
      // 「碳达峰取得进展 / 碳达峰基础夯实 / 为达峰奠定基础」是过程表述，不是达峰承诺
      if (/(碳达峰|达峰)[^。；，]{0,6}(取得[^。；]{0,6}(进展|成效|突破)|(奠定|打好|夯实)?[^。；，]{0,3}基础)/.test(s)) continue;
      if (SUB_SCOPE_RE.test(s)) continue;

      var years = yearsIn(s);
      // 年份常写在同一句的前一分句里（如"到2030年，…；…二氧化碳排放达到峰值"），向前最多回溯 3 个分句
      if (!years.length) {
        for (var j = i - 1; j >= 0 && j >= i - 3; j--) {
          years = yearsIn(frags[j]);
          if (years.length) break;
        }
      }
      if (!years.length) continue;

      var strength = /确保|如期|顺利/.test(s) ? 3 : /力争|争取|努力/.test(s) ? 2 : 1;
      out.push({
        year: Math.min.apply(null, years),
        strength: strength,
        sentence: s.trim().slice(0, 80)
      });
    }
    out.sort(function (a, b) { return (b.strength - a.strength) || (a.year - b.year); });
    return out;
  }

  /** 从政策原文抽取结构化参数；只依赖命中的原文，不做猜测 */
  function analyzePolicyText(text) {
    var src = String(text || "");
    var cands = findPeakCandidates(src);
    var best = cands.length ? cands[0] : null;

    var decline = null;
    for (var k = 0; k < DECLINE_RULES.length; k++) {
      if (DECLINE_RULES[k].re.test(src)) { decline = DECLINE_RULES[k]; break; }
    }
    return {
      peakYear: best ? best.year : null,
      peakBasis: best ? best.year + "年前达峰（语气强度 " + best.strength + "/3）" : null,
      peakSentence: best ? best.sentence : null,
      declineRate: decline ? decline.rate : null,
      declineBasis: decline ? decline.basis : null,
      candidates: cands.length
    };
  }

  /**
   * 汇总某省全部政策的分析结果。
   * @param {Array} docs 政策文件数组（含 title/peakStatement/goals/summary/url/verified/sourceType）
   */
  function buildPolicyAnchor(docs) {
    var list = Array.isArray(docs) ? docs : [];
    var hits = [];
    list.forEach(function (doc) {
      /* 只用政策原文（peakStatement / goals）；summary 是二次概括，不作为锚点依据 */
      var text = [doc.peakStatement || "", (doc.goals || []).join("；")].join("；");
      var a = analyzePolicyText(text);
      if (a.peakYear) hits.push({ doc: doc, analysis: a });
    });

    if (!hits.length) {
      return {
        available: false,
        peakYear: null,
        declineRate: null,
        basis: "未检索到含达峰年份表述的政策原文",
        sources: [],
        docCount: list.length
      };
    }
    // 排序：已核验 → 官方站点 → 全省口径文件优先 → 达峰年更早
    var CATEGORY_RANK = { "碳达峰顶层设计": 3, "实施意见": 2 };
    hits.sort(function (a, b) {
      var va = a.doc.verified === true ? 1 : 0, vb = b.doc.verified === true ? 1 : 0;
      if (va !== vb) return vb - va;
      var oa = a.doc.sourceType === "official" ? 1 : 0, ob = b.doc.sourceType === "official" ? 1 : 0;
      if (oa !== ob) return ob - oa;
      var ca = CATEGORY_RANK[a.doc.category] || 1, cb = CATEGORY_RANK[b.doc.category] || 1;
      if (ca !== cb) return cb - ca;
      return a.analysis.peakYear - b.analysis.peakYear;
    });
    var best = hits[0];
    var declineHit = hits.map(function (h) { return h.analysis; }).filter(function (a) { return a.declineRate; })[0];
    return {
      available: true,
      peakYear: best.analysis.peakYear,
      peakBasis: best.analysis.peakBasis,
      peakSentence: best.analysis.peakSentence,
      scope: (CATEGORY_RANK[best.doc.category] || 0) ? "province" : "sector",
      declineRate: declineHit ? declineHit.declineRate : DEFAULTS.defaultDeclineRate,
      declineBasis: declineHit ? declineHit.declineBasis : "文件未明确达峰后节奏，按默认 1.2%/年",
      basis: best.analysis.peakBasis,
      sourceTitle: best.doc.title,
      sourceUrl: best.doc.url || "",
      sourceVerified: best.doc.verified === true,
      sourceType: best.doc.sourceType || "unknown",
      matchedCount: hits.length,
      docCount: list.length,
      sources: hits.map(function (h) {
        return {
          title: h.doc.title,
          url: h.doc.url || "",
          peakYear: h.analysis.peakYear,
          verified: h.doc.verified === true,
          sentence: h.analysis.peakSentence
        };
      })
    };
  }

  /* ---------- 5. 组合预测 ---------- */

  /**
   * @param {Array<{year:number,value:number}>} series 历史序列（升序，可含空洞）
   * @param {Object} opts { untilYear, policy, model, options }
   */
  function composeForecast(series, opts) {
    var options = Object.assign({}, DEFAULTS, (opts && opts.options) || {});
    if (opts && opts.model) options.model = opts.model;
    var untilYear = (opts && opts.untilYear) || 2030;
    var policy = (opts && opts.policy) || null;
    var model = MODELS[options.model] ? options.model : DEFAULTS.model;

    var clean = (series || [])
      .filter(function (p) { return p && p.value != null && isFinite(p.value) && p.value >= 0; })
      .sort(function (a, b) { return a.year - b.year; });
    if (clean.length < 3) return null;

    var last = clean[clean.length - 1];
    var window = fitWindow(clean, options);
    var fit = theilSen(window);
    if (!fit) return null;

    var slopeRaw = fit.slope;
    var r2 = rSquared(window, fit.predict);
    var sigma = residualSigma(window, fit.predict);
    // 低信噪比序列收缩斜率：R² 越低越接近「持平」，避免把噪声当趋势外推
    var shrink = clamp(r2, 0.25, 1);
    var slope = slopeRaw * shrink;

    // 政策路径的终点可能晚于用户请求的 untilYear。为了让「预测到 2025」与
    // 「预测到 2030」在重叠年份给出同一个值，统计路径与政策路径都先算到
    // max(untilYear, 政策达峰年)，再裁到 untilYear；否则 1 步预测会因为
    // 看不到达峰年而使用不同的峰值，重叠年份对不上。
    var alreadyDeclining = slopeRaw <= 0;
    var policyPeak = (policy && policy.available && policy.peakYear && !alreadyDeclining)
      ? Math.max(policy.peakYear, last.year + 1)
      : null;
    var pathEndYear = Math.max(untilYear, policyPeak || untilYear);

    var built = buildModelPath(clean, pathEndYear, model, options);
    if (!built || !built.points.length) return null;
    var statPath = built.points;

    // 政策曲线：达峰年沿用上升路径，达峰后按政策节奏下降。
    // 历史序列本身已在下降时不再叠加政策（否则会把预测往上抬），只做说明。
    var policyApplied = false, peakYear = null, policyPath = null, peakValue = null;
    var policyReason = "";

    if (!policy || !policy.available || !policy.peakYear) {
      policyReason = "未从政策原文中检出达峰年份，仅使用统计趋势";
    } else if (alreadyDeclining) {
      policyReason = "历史序列已过峰并下降，政策锚点与统计趋势一致，未额外调整";
    } else {
      var py = policyPeak;
      var statAtPeak = statPath.find(function (p) { return p.year === py; });
      var levelAtPeak = statAtPeak ? statAtPeak.value : last.value;
      // 达峰平台不低于近 6 年历史峰值，避免"达峰"低于已有排放
      var recent = clean.filter(function (p) { return p.year >= last.year - 6; });
      var histMax = Math.max.apply(null, recent.map(function (p) { return p.value; }));
      peakValue = Math.max(levelAtPeak, histMax * 0.98);

      var rate = policy.declineRate || options.defaultDeclineRate;
      var path = [];
      for (var y = last.year + 1; y <= pathEndYear; y++) {
        var v;
        if (y <= py) {
          v = last.value + (peakValue - last.value) * ((y - last.year) / (py - last.year));
        } else {
          v = peakValue * Math.pow(1 - rate, y - py);
        }
        path.push({ year: y, value: Math.max(v, 0) });
      }
      policyPath = path;
      peakYear = py;
      policyApplied = true;
    }

    // 融合：α 随步长增长，远期更信政策约束；只输出 untilYear 及以前的年份
    var forecast = statPath.filter(function (p) { return p.year <= untilYear; }).map(function (p) {
      var h = p.year - last.year;
      var alpha = policyApplied
        ? clamp(options.policyWeightBase + (h / options.policyWeightSpan) * (options.policyWeightMax - options.policyWeightBase), 0, options.policyWeightMax)
        : 0;
      var policyVal = policyPath ? (policyPath.find(function (q) { return q.year === p.year; }) || {}).value : null;
      var value = policyVal == null ? p.value : (1 - alpha) * p.value + alpha * policyVal;
      value = Math.max(0, value);

      // 区间：统计不确定 + 政策不确定（平方和）
      var statBand = options.bandZ * sigma * Math.sqrt(1 + h / 2);
      var policyBand = value * 0.02 * h * alpha;
      var band = Math.sqrt(Math.pow(statBand, 2) + Math.pow(policyBand, 2));
      return {
        year: p.year,
        value: round(value),
        lo: round(Math.max(0, value - band)),
        hi: round(value + band),
        alpha: round(alpha, 3),
        statValue: round(p.value),
        policyValue: policyVal == null ? null : round(policyVal)
      };
    });

    var historical = clean.map(function (p) { return { year: p.year, value: round(p.value) }; });
    var endValue = forecast.length ? forecast[forecast.length - 1].value : last.value;
    var span = Math.max(forecast.length, 1);
    var cagr = last.value > 0 && endValue > 0
      ? (Math.pow(endValue / last.value, 1 / span) - 1) * 100
      : null;

    return {
      historical: historical,
      forecast: forecast,
      stats: {
        method: policyApplied ? "多模型统计趋势 + 政策锚定融合" : "多模型统计趋势",
        model: model,
        modelLabel: MODELS[model].label,
        modelNote: MODELS[model].note,
        modelDetail: built.detail,
        windowStart: window[0].year,
        windowEnd: window[window.length - 1].year,
        slope: round(slope, 4),
        slopeRaw: round(slopeRaw, 4),
        r2: round(r2, 4),
        sigma: round(sigma, 3),
        shrink: round(shrink, 3),
        lastYear: last.year,
        lastValue: round(last.value),
        cagr: cagr == null ? null : round(cagr, 2),
        phi: options.phi,
        windowYears: window.length
      },
      policy: {
        applied: policyApplied,
        peakYear: peakYear,
        peakValue: peakValue == null ? null : round(peakValue),
        declineRate: policy && policy.declineRate != null ? policy.declineRate : null,
        basis: policy ? policy.basis || policy.peakBasis || "" : "",
        declineBasis: policy ? policy.declineBasis || "" : "",
        sourceTitle: policy ? policy.sourceTitle || "" : "",
        sourceUrl: policy ? policy.sourceUrl || "" : "",
        matchedCount: policy ? policy.matchedCount || 0 : 0,
        docCount: policy ? policy.docCount || 0 : 0,
        reason: policyReason
      }
    };
  }

  /* ---------- 6. 回测与模型比较 ---------- */

  /** 旧模型：全窗口一元最小二乘线性外推（用于对比披露） */
  function linearBaseline(series, untilYear) {
    var points = series.map(function (p) { return { x: p.year, y: p.value }; });
    var fit = leastSquares(points);
    if (!fit) return null;
    var out = [];
    for (var y = series[series.length - 1].year + 1; y <= untilYear; y++) {
      out.push({ year: y, value: Math.max(0, fit.intercept + fit.slope * y) });
    }
    return out;
  }

  function mape(pairs) {
    var valid = pairs.filter(function (p) { return p.actual > 1e-9; });
    if (!valid.length) return null;
    var sum = valid.reduce(function (s, p) { return s + Math.abs(p.predicted - p.actual) / p.actual; }, 0);
    return (sum / valid.length) * 100;
  }

  /**
   * 滚动原点回测：留出最后 holdout 年，用更早的数据预测这些年份。
   * @returns {{model:number|null, linear:number|null, naive:number|null, points:Array}}
   */
  function backtest(series, opts) {
    var options = Object.assign({}, DEFAULTS, (opts && opts.options) || {});
    if (opts && opts.model) options.model = opts.model;
    var holdout = (opts && opts.holdout) || 3;
    var clean = (series || []).filter(function (p) { return p && p.value != null && isFinite(p.value); })
      .sort(function (a, b) { return a.year - b.year; });
    if (clean.length < 6) return { model: null, linear: null, naive: null, points: [], holdout: holdout };

    var points = [], modelErr = [], linearErr = [], naiveErr = [];
    for (var k = holdout; k >= 1; k--) {
      var trainEnd = clean.length - 1 - k; // index of last training point
      if (trainEnd < 3) continue;
      var train = clean.slice(0, trainEnd + 1);
      var test = clean.slice(trainEnd + 1, clean.length - k + 1); // 只评 1 个点，逐点滚动
      if (!test.length) continue;
      var target = test[0];
      var until = target.year;

      var composed = composeForecast(train, { untilYear: until, policy: (opts && opts.policy) || null, options: options });
      var lin = linearBaseline(train, until);
      var predModel = composed && composed.forecast.length ? composed.forecast[composed.forecast.length - 1].value : null;
      var predLinear = lin && lin.length ? lin[lin.length - 1].value : null;
      var predNaive = train[train.length - 1].value;

      points.push({
        year: target.year,
        actual: round(target.value),
        model: predModel == null ? null : round(predModel),
        linear: predLinear == null ? null : round(predLinear),
        naive: round(predNaive)
      });
      if (predModel != null) modelErr.push({ predicted: predModel, actual: target.value });
      if (predLinear != null) linearErr.push({ predicted: predLinear, actual: target.value });
      naiveErr.push({ predicted: predNaive, actual: target.value });
    }

    return {
      holdout: points.length,
      model: mape(modelErr) == null ? null : round(mape(modelErr), 2),
      linear: mape(linearErr) == null ? null : round(mape(linearErr), 2),
      naive: mape(naiveErr) == null ? null : round(mape(naiveErr), 2),
      points: points
    };
  }

  /**
   * 多模型滚动回测（同一套留出年与提前期，保证可比）：
   *  - 对每个起点 origin，用 ≤origin 的数据预测 origin+1…origin+maxHorizon；
   *  - 另做一次「留出最后一年」的点预测，对应最新官方年份的样本外检验；
   *  - 返回每个模型的 MAPE/MAE/RMSE/偏差与逐点明细，供页面自行汇总。
   *
   * @param {Array} series 完整序列
   * @param {Object} opts { policy, origins, maxHorizon, holdoutYear, models, options }
   */
  function compareModels(series, opts) {
    opts = opts || {};
    var options = Object.assign({}, DEFAULTS, opts.options || {});
    var clean = (series || [])
      .filter(function (p) { return p && p.value != null && isFinite(p.value) && p.value >= 0; })
      .sort(function (a, b) { return a.year - b.year; });
    if (clean.length < 6) return null;

    var lastYear = clean[clean.length - 1].year;
    var firstYear = clean[0].year;
    var holdoutYear = opts.holdoutYear || lastYear;
    var maxHorizon = opts.maxHorizon || 3;
    var modelIds = (opts.models || COMPARE_MODELS).filter(function (id) { return MODELS[id]; });

    // 默认起点：最后 4 年之前，且保证至少 6 个训练点
    var startOrigin = Math.max(firstYear + 5, lastYear - 4);
    var origins = opts.origins || [];
    if (!origins.length) {
      for (var y = startOrigin; y < lastYear; y++) origins.push(y);
    }

    var acc = {};
    modelIds.forEach(function (id) {
      acc[id] = { apes1: [], apes3: [], signed: [], abs: [], sq: [], n1: 0, n3: 0, holdout: null };
    });
    var points = [];
    var actualByYear = {};
    clean.forEach(function (p) { actualByYear[p.year] = p.value; });

    function valueAt(actuals, year) {
      return actuals[year] == null ? null : actuals[year];
    }

    modelIds.forEach(function (id) {
      origins.forEach(function (origin) {
        var train = clean.filter(function (p) { return p.year <= origin; });
        if (train.length < 5) return;
        for (var h = 1; h <= maxHorizon; h++) {
          var target = origin + h;
          if (target > lastYear) break;
          var actual = valueAt(actualByYear, target);
          if (actual == null || actual <= 0) continue;
          var fc = composeForecast(train, {
            untilYear: target,
            policy: opts.policy || null,
            options: Object.assign({}, options, { model: id })
          });
          if (!fc || !fc.forecast.length) continue;
          var pred = fc.forecast[fc.forecast.length - 1].value;
          var ape = Math.abs(pred - actual) / actual * 100;
          var a = acc[id];
          a.apes3.push(ape);
          a.signed.push(pred - actual);
          a.abs.push(Math.abs(pred - actual));
          a.sq.push(Math.pow(pred - actual, 2));
          a.n3++;
          if (h === 1) { a.apes1.push(ape); a.n1++; }
          points.push({ model: id, origin: origin, year: target, horizon: h, actual: actual, predicted: pred, ape: ape });
        }
      });

      // 最新一年的留出检验：只使用 holdoutYear 之前的数据
      var trainHoldout = clean.filter(function (p) { return p.year < holdoutYear; });
      var actualHoldout = valueAt(actualByYear, holdoutYear);
      if (trainHoldout.length >= 5 && actualHoldout != null && actualHoldout > 0) {
        var fcH = composeForecast(trainHoldout, {
          untilYear: holdoutYear,
          policy: opts.policy || null,
          options: Object.assign({}, options, { model: id })
        });
        if (fcH && fcH.forecast.length) {
          var predH = fcH.forecast[fcH.forecast.length - 1].value;
          acc[id].holdout = {
            year: holdoutYear,
            actual: actualHoldout,
            predicted: predH,
            ape: Math.abs(predH - actualHoldout) / actualHoldout * 100
          };
        }
      }
    });

    function metric(id) {
      var a = acc[id];
      var mape1 = a.apes1.length ? a.apes1.reduce(function (s, v) { return s + v; }, 0) / a.apes1.length : null;
      var mape3 = a.apes3.length ? a.apes3.reduce(function (s, v) { return s + v; }, 0) / a.apes3.length : null;
      var mae = a.abs.length ? a.abs.reduce(function (s, v) { return s + v; }, 0) / a.abs.length : null;
      var rmse = a.sq.length ? Math.sqrt(a.sq.reduce(function (s, v) { return s + v; }, 0) / a.sq.length) : null;
      var bias = a.signed.length ? a.signed.reduce(function (s, v) { return s + v; }, 0) / a.signed.length : null;
      return {
        id: id,
        label: MODELS[id].label,
        short: MODELS[id].short,
        mape1: mape1 == null ? null : round(mape1, 3),
        mape3: mape3 == null ? null : round(mape3, 3),
        mae: mae == null ? null : round(mae, 2),
        rmse: rmse == null ? null : round(rmse, 2),
        bias: bias == null ? null : round(bias, 2),
        n1: a.n1,
        n3: a.n3,
        holdout: a.holdout
      };
    }

    return {
      yearRange: [firstYear, lastYear],
      origins: origins,
      maxHorizon: maxHorizon,
      models: modelIds.map(metric),
      points: points
    };
  }

  function round(v, digits) {
    if (v == null || !isFinite(v)) return v == null ? null : 0;
    var f = Math.pow(10, digits == null ? 4 : digits);
    return Math.round(v * f) / f;
  }

  return {
    DEFAULTS: DEFAULTS,
    MODELS: MODELS,
    COMPARE_MODELS: COMPARE_MODELS,
    theilSen: theilSen,
    leastSquares: leastSquares,
    rSquared: rSquared,
    residualSigma: residualSigma,
    dampedPath: dampedPath,
    analyzePolicyText: analyzePolicyText,
    buildPolicyAnchor: buildPolicyAnchor,
    composeForecast: composeForecast,
    linearBaseline: linearBaseline,
    backtest: backtest,
    compareModels: compareModels,
    median: median,
    round: round
  };
});

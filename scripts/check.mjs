/**
 * check.mjs — 数据断言 + 预测模型单测（不需要浏览器）
 *
 * 用法：node scripts/check.mjs
 * 依赖：data/carbon-inventory.json、data/energy-inventory.json、data/policies.json
 *
 * 这些断言正好覆盖了本次修复的问题，避免以后再退化：
 *   - 能源清单必须解析出 totalConsumption（旧版在第 53 行 break，全部丢失）
 *   - 部门中文名不能漏（旧版没解码 &amp;，4 个部门名留在英文）
 *   - 碳清单 total 必须等于分部门之和
 *   - 政策锚点必须能追溯到原文句子、且达峰年可解释
 */
import fs from "fs";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const model = require("../assets/forecast-model.js");

let failed = 0, passed = 0;
function check(name, condition, detail) {
  if (condition) {
    passed++;
    console.log("  ✓ " + name);
  } else {
    failed++;
    console.log("  ✗ " + name + (detail ? " — " + detail : ""));
  }
}

function readJSON(p) {
  if (!fs.existsSync(p)) {
    console.error("缺少数据文件：" + p);
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

const carbon = readJSON("data/carbon-inventory.json");
const energy = readJSON("data/energy-inventory.json");
const policies = readJSON("data/policies.json");
const regions = readJSON("data/regions.json");

/* ---------- 1. 碳排放清单 ---------- */
console.log("\n[1] 碳排放清单");
check("13 个年份", carbon.meta.years.length === 13, "实际 " + carbon.meta.years.length);
check("30 个省份", Object.keys(carbon.provinces).length === 30);
let yearComplete = true, maxDelta = 0, untranslated = new Set();
for (const y of carbon.meta.years) {
  const recs = carbon.byYear[String(y)] || {};
  if (Object.keys(recs).length !== 30) yearComplete = false;
  for (const rec of Object.values(recs)) {
    const sum = rec.sectors.reduce((s, x) => s + x.value, 0);
    maxDelta = Math.max(maxDelta, Math.abs(sum - rec.total));
    rec.sectors.forEach(s => { if (s.nameZh === s.name) untranslated.add(s.name); });
  }
}
check("每个年份 30 省齐全", yearComplete);
check("total 与分部门之和一致（误差 < 0.01 Mt）", maxDelta < 0.01, "最大偏差 " + maxDelta);
check("分部门中文名无遗漏", untranslated.size === 0, [...untranslated].join(", "));

/* ---------- 2. 能源清单 ---------- */
console.log("\n[2] 能源清单");
let totalCoverage = 0, records = 0, energyUntranslated = new Set();
const unitById = {};
for (const provs of Object.values(energy.byYear)) {
  for (const rec of Object.values(provs)) {
    if (!rec) continue;
    records++;
    if (rec.summary && rec.summary.totalConsumption) totalCoverage++;
    (rec.sectors || []).forEach(s => {
      if (s.nameZh === s.name) energyUntranslated.add(s.name);
      (s.fuels || []).forEach(f => {
        const u = f.unitZh || f.unit;
        (unitById[f.id] = unitById[f.id] || new Set()).add(u);
      });
    });
  }
}
check("390 条省份-年份记录", records === 390, "实际 " + records);
check("每条都有 totalConsumption（消费总量）", totalCoverage === records, totalCoverage + "/" + records);
check("分部门中文名无遗漏", energyUntranslated.size === 0, [...energyUntranslated].join(", "));
const multiUnit = Object.entries(unitById).filter(([, set]) => set.size > 1);
check("同一能源品种的单位唯一", multiUnit.length === 0,
  multiUnit.map(([id, set]) => id + ":" + [...set].join("/")).join(", "));

/* ---------- 3. 政策库 ---------- */
console.log("\n[3] 政策库");
check("覆盖 30 个省区市", Object.keys(policies.provinces).length === 30);
check("文件数 ≥ 30", policies.meta.totalDocs >= 30, "实际 " + policies.meta.totalDocs);
const withUrl = Object.values(policies.provinces).every(p => p.docs.every(d => /^https?:\/\//.test(d.url)));
check("每份文件都有可点开的原文链接", withUrl);
const anchored = Object.values(policies.provinces).filter(p => p.aggregate.available);
check("每个省都能抽出达峰锚点", anchored.length === 30, "实际 " + anchored.length);
const traced = anchored.filter(p => p.aggregate.peakSentence && p.aggregate.peakSentence.length > 4);
check("每个锚点都带原文依据句", traced.length === anchored.length);
const badYear = anchored.filter(p => !(p.aggregate.peakYear >= 2024 && p.aggregate.peakYear <= 2040));
check("达峰年份在合理区间（2024–2040）", badYear.length === 0,
  badYear.map(p => p.name + ":" + p.aggregate.peakYear).join(", "));
const verifiedShare = policies.meta.verifiedDocs / policies.meta.totalDocs;
check("已核验文件占比 ≥ 80%", verifiedShare >= 0.8, (verifiedShare * 100).toFixed(1) + "%");

/* ---------- 4. 清单外地区 ---------- */
console.log("\n[4] 清单外地区（西藏 / 香港 / 澳门 / 台湾）");
const regionIds = regions.order || [];
check("4 个地区齐全", regionIds.length === 4, regionIds.join(", "));
check("与 CEADs 30 省不重叠", regionIds.every(id => !carbon.provinces[id]));
check("每个地区都标明不在 CEADs 清单内", regionIds.every(id => regions.regions[id].inCeadds === false));
check("每个地区都写明口径与置信度", regionIds.every(id => regions.regions[id].basis && regions.regions[id].confidence));
check("每个地区都有可点开的来源链接",
  regionIds.every(id => regions.regions[id].sources.every(s => /^https?:\/\//.test(s.url))));
check("全部明确标注无分部门数据", regionIds.every(id => regions.regions[id].sectoral === false));
const badValue = [];
regionIds.forEach(id => {
  regions.regions[id].series.forEach(p => {
    if (!(p.value > 0 && p.value < 5000)) badValue.push(id + ":" + p.value);
  });
});
check("数值量级合理（0–5000 Mt CO₂e）", badValue.length === 0, badValue.join(", "));
check("meta 写明口径与排名限制", /口径/.test(regions.meta.methodWarning) && /不参与|不能与/.test(regions.meta.methodWarning));

/* ---------- 5. 预测模型单元测试 ---------- */
console.log("\n[5] 预测模型");

// Theil–Sen：完美直线应还原斜率
const perfect = [2010, 2011, 2012, 2013, 2014].map((y, i) => ({ year: y, value: 100 + 5 * i }));
const ts = model.theilSen(perfect);
check("Theil–Sen 还原直线斜率", Math.abs(ts.slope - 5) < 1e-9, "slope=" + ts.slope);

// 离群值不应带偏斜率太多（对比最小二乘会明显抬高）
const spiky = perfect.map((p, i) => i === 2 ? { year: p.year, value: 500 } : p);
const robust = model.theilSen(spiky);
check("Theil–Sen 抗离群值", robust.slope < 20, "slope=" + robust.slope.toFixed(2));

// 政策文本抽取
const cases = [
  ["确保如期实现2030年前碳达峰目标", 2030],
  ["到2030年，在保障国家能源安全的前提下，二氧化碳排放量力争达到峰值", 2030],
  ["到2025年，绿色低碳循环发展的经济体系基本形成，部分领域和行业率先达峰", null],
  ["到2025年，重点行业碳达峰取得明显进展", null],
  ["发展改革委：2030年前碳达峰目标不变", 2030]
];
cases.forEach(([text, expected]) => {
  const got = model.analyzePolicyText(text).peakYear;
  check('政策抽取：' + text.slice(0, 18) + "…=" + expected, got === expected, "实际 " + got);
});

// 组合预测：无政策时不应出现负值；区间必须包含点估计
const series = carbon.meta.years.map(y => ({ year: y, value: carbon.byYear[String(y)].Shanxi.total }));
const plain = model.composeForecast(series, { untilYear: 2030 });
check("预测值非负", plain.forecast.every(f => f.value >= 0));
check("区间包含点估计", plain.forecast.every(f => f.lo <= f.value + 1e-9 && f.value <= f.hi + 1e-9));
check("历史长度等于序列长度", plain.historical.length === series.length);

const anchoredFc = model.composeForecast(series, { untilYear: 2035, policy: policies.provinces.Shanxi.aggregate });
check("政策锚定生效（2035 有政策路径）", anchoredFc.policy.applied === true);
check("达峰后预测低于纯统计外推", anchoredFc.forecast[anchoredFc.forecast.length - 1].value <
  model.composeForecast(series, { untilYear: 2035 }).forecast.slice(-1)[0].value,
  "综合=" + anchoredFc.forecast.slice(-1)[0].value + " 统计=" + model.composeForecast(series, { untilYear: 2035 }).forecast.slice(-1)[0].value);

// 已过峰省份（北京）不应被政策曲线抬高
const bjSeries = carbon.meta.years.map(y => ({ year: y, value: carbon.byYear[String(y)].Beijing.total }));
const bjPolicy = model.composeForecast(bjSeries, { untilYear: 2035, policy: policies.provinces.Beijing.aggregate });
const bjPlain = model.composeForecast(bjSeries, { untilYear: 2035 });
check("已过峰省份不被政策抬高", bjPolicy.forecast.slice(-1)[0].value <= bjPlain.forecast.slice(-1)[0].value + 1e-6,
  "综合=" + bjPolicy.forecast.slice(-1)[0].value + " 统计=" + bjPlain.forecast.slice(-1)[0].value);
check("已过峰省份给出未叠加原因", /已过峰|已下降/.test(bjPolicy.policy.reason), bjPolicy.policy.reason);

// 回测三档都存在
const bt = model.backtest(series, { holdout: 3 });
check("回测返回模型/旧线性/持平三档", bt.model != null && bt.linear != null && bt.naive != null);

/* ---------- 6. 多模型与 2023 校验资料 ---------- */
console.log("\n[6] 多模型与校验资料");

check("注册 7 个可比模型", model.COMPARE_MODELS.length === 7, model.COMPARE_MODELS.join(","));
check("默认模型仍为论文口径", model.DEFAULTS.model === "theil-sen");

const modelIds = ["naive", "linear", "theil-sen", "log-damped", "ar1", "holt", "ensemble"];
const paths = {};
modelIds.forEach((id) => {
  const r = model.composeForecast(series, { untilYear: 2030, policy: policies.provinces.Shanxi.aggregate, model: id });
  paths[id] = r;
  const ok = r && r.forecast.length === 8 &&
    r.forecast.every(f => isFinite(f.value) && f.value >= 0 && f.lo <= f.value + 1e-9 && f.value <= f.hi + 1e-9);
  check("模型 " + id + " 输出有限、非负且区间包含点估计", ok);
});

// 集成的纯统计路径应是三个分量的等权平均（政策融合对三者相同）
const ens = paths.ensemble.forecast;
const comps = ["theil-sen", "log-damped", "ar1"].map(id => paths[id].forecast);
const ensDiff = Math.max(...ens.map((f, i) =>
  Math.abs(f.statValue - comps.reduce((s, c) => s + c[i].statValue, 0) / comps.length)));
check("集成统计路径等于三分量等权平均", ensDiff < 0.02, "最大差 " + ensDiff);

// AR(1) 的稳定性约束：不能出现负值或超过 3 倍基准年
const ar1 = paths.ar1;
check("AR(1) 路径有界（0–3 倍基准年）", ar1.forecast.every(f => f.value >= 0 && f.value <= ar1.stats.lastValue * 3 + 1e-6));

const cmp = model.compareModels(series, {
  policy: policies.provinces.Shanxi.aggregate,
  origins: [2018, 2019, 2020, 2021],
  maxHorizon: 3,
  holdoutYear: 2022
});
check("多模型回测返回全部模型", cmp && cmp.models.length === 7);
check("多模型回测含 1–3 年误差与 2022 留出", cmp.models.every(m => m.mape3 != null && m.holdout && m.holdout.year === 2022));
check("2022 留出预测覆盖 30 省", (() => {
  const ids = Object.keys(carbon.provinces);
  return ids.every(id => {
    const s = carbon.meta.years.map(y => ({ year: y, value: carbon.byYear[String(y)][id].total }));
    const r = model.compareModels(s, { policy: policies.provinces[id].aggregate, holdoutYear: 2022 });
    return r && r.models.every(m => m.holdout && m.holdout.actual === carbon.byYear["2022"][id].total);
  });
})());

const validation = readJSON("data/validation.json");
check("2023 校验资料写入碳/能源清单年份", validation.ceads.carbon.latestYear === 2022 && validation.ceads.energy.latestYear === 2023);
check("2023 校验资料含两条官方来源", validation.national2023.sources.length === 2 &&
  validation.national2023.sources.every(s => /^https?:\/\//.test(s.url) && s.quote));
check("2023 官方口径推算为 +5.2%", Math.abs(validation.national2023.impliedEmissionGrowthPct - 5.2) < 1e-9);

/* ---------- 汇总 ---------- */
console.log("\n" + "=".repeat(48));
console.log(`通过 ${passed} 项，失败 ${failed} 项`);
process.exit(failed ? 1 : 0);

/**
 * build_policies.mjs — 把 .policy-parts/*.json 合并成 data/policies.json
 *
 * 只做机械整理，不新增任何政策事实：
 *  - 校验 30 个省级行政区齐全、文档字段完整、URL 去重
 *  - 根据 URL 主机名标注来源类型（*.gov.cn = 官方站点，其余 = 转载）
 *  - 用与前端完全相同的 forecast-model 规则，从原文表述里抽取达峰年/下降节奏
 *  - 输出 province.aggregate，供预测页直接作为政策锚点
 *
 * 用法：node scripts/build_policies.mjs
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const model = require("../assets/forecast-model.js");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PARTS_DIR = path.join(ROOT, ".policy-parts");

const EXPECTED = [
  ["Beijing", "北京市"], ["Tianjin", "天津市"], ["Hebei", "河北省"], ["Shanxi", "山西省"],
  ["InnerMongolia", "内蒙古自治区"], ["Liaoning", "辽宁省"], ["Jilin", "吉林省"],
  ["Heilongjiang", "黑龙江省"], ["Shanghai", "上海市"], ["Jiangsu", "江苏省"],
  ["Zhejiang", "浙江省"], ["Anhui", "安徽省"], ["Fujian", "福建省"], ["Jiangxi", "江西省"],
  ["Shandong", "山东省"], ["Henan", "河南省"], ["Hubei", "湖北省"], ["Hunan", "湖南省"],
  ["Guangdong", "广东省"], ["Guangxi", "广西壮族自治区"], ["Hainan", "海南省"],
  ["Chongqing", "重庆市"], ["Sichuan", "四川省"], ["Guizhou", "贵州省"], ["Yunnan", "云南省"],
  ["Shaanxi", "陕西省"], ["Gansu", "甘肃省"], ["Qinghai", "青海省"],
  ["Ningxia", "宁夏回族自治区"], ["Xinjiang", "新疆维吾尔自治区"],
];

const CATEGORIES = ["碳达峰顶层设计", "实施意见", "能源", "工业", "建筑", "交通", "节能降碳"];

function sourceTypeOf(url) {
  try {
    const host = new URL(url).hostname;
    return /(^|\.)gov\.cn$/i.test(host) ? "official" : "reprint";
  } catch {
    return "unknown";
  }
}

/* 承诺措辞强度：只用于界面展示，不参与任何数值计算 */
function commitmentOf(text) {
  const src = String(text || "");
  if (/确保|如期|顺利/.test(src)) return { level: "strong", label: "确保/如期" };
  if (/力争|争取|努力/.test(src)) return { level: "medium", label: "力争/争取" };
  return { level: "basic", label: "表述达峰" };
}

function slugOf(id, index) {
  return id.toLowerCase() + "-" + String(index + 1).padStart(2, "0");
}

function loadParts() {
  if (!fs.existsSync(PARTS_DIR)) throw new Error("缺少 .policy-parts 目录");
  const files = fs.readdirSync(PARTS_DIR).filter((f) => f.endsWith(".json"));
  if (!files.length) throw new Error(".policy-parts 下没有 json 文件");
  const provinces = new Map();
  for (const file of files) {
    const raw = fs.readFileSync(path.join(PARTS_DIR, file), "utf8");
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new Error(`${file} 不是合法 JSON：${err.message}`);
    }
    for (const p of parsed.provinces || []) {
      if (provinces.has(p.id)) throw new Error(`省份重复：${p.id}（${file}）`);
      provinces.set(p.id, { ...p, _file: file });
    }
  }
  return provinces;
}

function normalizeDoc(doc, provinceId, index) {
  const url = String(doc.url || "").trim();
  /* 只用原文摘录做分析：peakStatement 与 goals 都是政策原文，
     summary 是检索者自己写的概括，不能当证据喂进规则 */
  const text = [doc.peakStatement || "", (doc.goals || []).join("；")].join("；");
  const analysis = model.analyzePolicyText(text);
  const commitment = commitmentOf(text);
  return {
    id: `${provinceId.toLowerCase()}-${slugOf(provinceId, index).split("-").pop()}`,
    title: String(doc.title || "").trim(),
    docNo: doc.docNo ? String(doc.docNo).trim() : null,
    issuer: String(doc.issuer || "").trim(),
    issuedAt: doc.issuedAt || null,
    level: String(doc.level || "").trim(),
    category: CATEGORIES.includes(doc.category) ? doc.category : "碳达峰顶层设计",
    url,
    sourceType: sourceTypeOf(url),
    verified: doc.verified === true,
    peakStatement: doc.peakStatement || null,
    goals: Array.isArray(doc.goals) ? doc.goals.filter(Boolean) : [],
    summary: String(doc.summary || "").trim(),
    commitment,
    analysis,
  };
}

function build() {
  const found = loadParts();
  const missing = EXPECTED.filter(([id]) => !found.has(id)).map(([id, name]) => `${id}(${name})`);
  const extra = [...found.keys()].filter((id) => !EXPECTED.some(([e]) => e === id));
  if (missing.length) throw new Error("缺少省份：" + missing.join(", "));
  if (extra.length) throw new Error("未知省份 id：" + extra.join(", "));

  const provinces = {};
  const order = [];
  let totalDocs = 0, verifiedDocs = 0, officialDocs = 0;
  const warnings = [];

  EXPECTED.forEach(([id, name]) => {
    const part = found.get(id);
    const seen = new Set();
    const docs = (part.docs || [])
      .filter((d) => {
        if (!d || !d.title) { warnings.push(`${id}: 跳过缺标题条目`); return false; }
        if (!d.url) { warnings.push(`${id}: 《${d.title}》缺 URL，已跳过`); return false; }
        if (seen.has(d.url)) { warnings.push(`${id}: 重复 URL ${d.url}，已去重`); return false; }
        seen.add(d.url);
        return true;
      })
      .map((d, i) => normalizeDoc(d, id, i))
      .sort((a, b) => String(b.issuedAt || "").localeCompare(String(a.issuedAt || "")));

    if (!docs.length) warnings.push(`${id}: 没有任何可用文件`);
    if (docs.length && !docs.some((d) => d.verified)) warnings.push(`${id}: 无已核验文件`);

    const aggregate = model.buildPolicyAnchor(docs);
    const verifiedCount = docs.filter((d) => d.verified).length;
    const officialCount = docs.filter((d) => d.sourceType === "official").length;

    provinces[id] = {
      id,
      name,
      notes: part.notes || "",
      docs,
      stats: {
        docCount: docs.length,
        verifiedCount,
        officialCount,
        categories: [...new Set(docs.map((d) => d.category))],
        earliest: docs.map((d) => d.issuedAt).filter(Boolean).sort()[0] || null,
      },
      aggregate,
    };
    order.push(id);
    totalDocs += docs.length;
    verifiedDocs += verifiedCount;
    officialDocs += officialCount;
  });

  const out = {
    meta: {
      title: "省级碳排放政策文件库",
      scope: "30 个省级行政区（不含港澳台），每条记录均附原文链接与核验状态",
      generatedAt: new Date().toISOString().slice(0, 10),
      methodNote:
        "政策条目由检索获得，verified=true 表示已打开页面读到正文或主要目标；sourceType=official 表示发布链接位于 *.gov.cn。" +
        "达峰年份与达峰后节奏由 forecast-model.js 用可解释规则从原文表述中抽取，不是人工臆断的数值。",
      totalDocs,
      verifiedDocs,
      officialDocs,
      warningCount: warnings.length,
    },
    order,
    provinces,
  };

  const outPath = path.join(ROOT, "data", "policies.json");
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + "\n", "utf8");
  fs.writeFileSync(
    path.join(ROOT, "data", "policies.js"),
    `window.__POLICIES__=${JSON.stringify(out)};\n`,
    "utf8"
  );

  console.log(`写入 ${outPath}（${Math.round(fs.statSync(outPath).size / 1024)} KB）`);
  console.log(`省份 ${order.length} · 文件 ${totalDocs} · 已核验 ${verifiedDocs} · 官方站点 ${officialDocs}`);
  if (warnings.length) {
    console.log(`\n警告 ${warnings.length} 条：`);
    warnings.forEach((w) => console.log("  - " + w));
  }

  console.log("\n各省政策锚点（原文抽取）：");
  order.forEach((id) => {
    const p = provinces[id];
    const a = p.aggregate;
    console.log(
      `  ${p.name.padEnd(9, "　")} 文件 ${String(p.stats.docCount).padStart(2)} · 达峰 ${
        a.available ? a.peakYear + " 年" : "未检出"
      } · 达峰后 ${a.declineRate ? (a.declineRate * 100).toFixed(1) + "%/年" : "—"} · ${
        p.stats.verifiedCount === p.stats.docCount ? "全部核验" : p.stats.verifiedCount + " 份核验"
      }`
    );
  });
}

try {
  build();
} catch (err) {
  console.error("构建失败：", err.message);
  process.exit(1);
}

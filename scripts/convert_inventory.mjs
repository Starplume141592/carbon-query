import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createReadStream } from "fs";
import { createWriteStream } from "fs";
import { pipeline } from "stream/promises";
import { createInflateRaw } from "zlib";
import { Readable } from "stream";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";

const PROVINCE_NAMES = {
  Beijing: "北京市",
  Tianjin: "天津市",
  Hebei: "河北省",
  Shanxi: "山西省",
  InnerMongolia: "内蒙古自治区",
  Liaoning: "辽宁省",
  Jilin: "吉林省",
  Heilongjiang: "黑龙江省",
  Shanghai: "上海市",
  Jiangsu: "江苏省",
  Zhejiang: "浙江省",
  Anhui: "安徽省",
  Fujian: "福建省",
  Jiangxi: "江西省",
  Shandong: "山东省",
  Henan: "河南省",
  Hubei: "湖北省",
  Hunan: "湖南省",
  Guangdong: "广东省",
  Guangxi: "广西壮族自治区",
  Hainan: "海南省",
  Chongqing: "重庆市",
  Sichuan: "四川省",
  Guizhou: "贵州省",
  Yunnan: "云南省",
  Shaanxi: "陕西省",
  Gansu: "甘肃省",
  Qinghai: "青海省",
  Ningxia: "宁夏回族自治区",
  Xinjiang: "新疆维吾尔自治区",
};

const SECTOR_ZH = {
  TotalEmissions: "排放总量",
  "Farming, Forestry, Animal Husbandry, Fishery and Water Conservancy": "农、林、牧、渔、水利",
  "Coal Mining and Dressing": "煤炭开采和洗选业",
  "Petroleum and Natural Gas Extraction": "石油和天然气开采业",
  "Ferrous Metals Mining and Dressing": "黑色金属矿采选业",
  "Nonferrous Metals Mining and Dressing": "有色金属矿采选业",
  "Nonmetal Minerals Mining and Dressing": "非金属矿采选业",
  "Other Minerals Mining and Dressing": "其他采矿业",
  "Logging and Transport of Wood and Bamboo": "木材及竹材采运业",
  "Food Processing": "食品加工业",
  "Food Production": "食品制造业",
  "Beverage Production": "饮料制造业",
  "Tobacco Processing": "烟草制品业",
  "Textile Industry": "纺织业",
  "Garments and Other Fiber Products": "服装及其他纤维制品",
  "Leather, Furs, Down and Related Products": "皮革、毛皮、羽绒及其制品",
  "Timber Processing, Bamboo, Cane, Palm Fiber & Straw Products": "木材加工及竹藤棕草制品",
  "Furniture Manufacturing": "家具制造业",
  "Papermaking and Paper Products": "造纸及纸制品业",
  "Printing and Record Medium Reproduction": "印刷业",
  "Cultural, Educational and Sports Articles": "文教体育用品制造业",
  "Petroleum Processing and Coking": "石油加工及炼焦业",
  "Raw Chemical Materials and Chemical Products": "化学原料及化学制品",
  "Medical and Pharmaceutical Products": "医药制造业",
  "Chemical Fiber": "化学纤维制造业",
  "Rubber Products": "橡胶制品业",
  "Plastic Products": "塑料制品业",
  "Nonmetal Mineral Products": "非金属矿物制品业",
  "Smelting and Pressing of Ferrous Metals": "黑色金属冶炼及压延加工",
  "Smelting and Pressing of Nonferrous Metals": "有色金属冶炼及压延加工",
  "Metal Products": "金属制品业",
  "Ordinary Machinery": "普通机械制造业",
  "Equipment for Special Purposes": "专用设备制造业",
  "Transportation Equipment": "交通运输设备制造业",
  "Electric Equipment and Machinery": "电气机械及器材制造业",
  "Electronic and Telecommunications Equipment": "电子及通信设备制造业",
  "Instruments, Meters, Cultural and Office Machinery": "仪器仪表及文化办公用机械",
  "Other Manufacturing Industry": "其他制造业",
  "Scrap and waste": "废品废料",
  "Production and Supply of Electric Power, Steam and Hot Water": "电力、蒸汽、热水生产和供应",
  "Production and Supply of Gas": "煤气生产和供应业",
  "Production and Supply of Tap Water": "自来水的生产和供应",
  Construction: "建筑业",
  "Transportation, Storage, Post and Telecommunication Services": "交通运输、仓储及邮电通信",
  "Wholesale, Retail Trade and Catering Services": "批发零售贸易餐饮业",
  Others: "其他行业",
  Urban: "城镇居民生活",
  Rural: "农村居民生活",
  "Total Final Consumption": "终端消费总量",
  "Total Consumption": "消费总量",
  "Farming, Forestry, Animal Husbandry, Fishery & Water Conservancy": "农、林、牧、渔、水利",
  "Petroleum and Naturl Gas Extraction": "石油和天然气开采业",
  "Timber Processing, Bamboo, Cane, Palm & Straw Products": "木材加工及竹藤棕草制品",
  "Equipment for Special Purpose": "专用设备制造业",
  "Instruments, Meters Cultural and Office Machinery": "仪器仪表及文化办公用机械",
  "Electric Power, Steam and Hot Water Production and Supply": "电力、蒸汽、热水生产和供应",
  "Gas Production and Supply": "煤气生产和供应业",
  "Tap Water Production and Supply": "自来水的生产和供应",
  "Transport, Storage, Postal & Telecommunications Services": "交通运输、仓储及邮电通信",
  "Wholesale, Retail Trade and Catering Service": "批发零售贸易餐饮业",
  Other: "其他行业",
};

const FUEL_ZH = {
  Raw_Coal: "原煤",
  Cleaned_Coal: "洗精煤",
  Other_Washed_Coal: "其他洗选煤",
  Briquettes: "煤制品",
  Coke: "焦炭",
  Coke_Oven_Gas: "焦炉煤气",
  Other_Gas: "其他煤气",
  Other_Coking_Products: "其他焦化产品",
  Crude_Oil: "原油",
  Gasoline: "汽油",
  Kerosene: "煤油",
  Diesel_Oil: "柴油",
  Fuel_Oil: "燃料油",
  LPG: "液化石油气",
  Refinery_Gas: "炼厂干气",
  Other_Petroleum_Products: "其他石油制品",
  Natural_Gas: "天然气",
  Heat: "热力",
  Electricity: "电力",
  Other_Energy: "其他能源",
};

const UNIT_ZH = {
  "10^4 ton": "万吨",
  "10^8 cu.m": "亿立方米",
  "10^10 kj": "百亿千焦",
  // 2021/2022 工作表的单位单元格丢失了上标，实际仍是 10^10 kJ（量级与往年均值一致）
  "1010 kj": "百亿千焦",
  "10^8 kwh": "亿千瓦时",
  "10^4 tce": "万吨标准煤",
  Mt: "百万吨",
  "Mt CO2": "百万吨二氧化碳",
};

/* XLSX 的 <t> 里存的是 XML 转义后的文本（&amp; 等），不还原会导致
   SECTOR_ZH / FUEL_ZH 的中文名匹配失败，界面里漏出英文原名 */
const XML_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeEntities(input) {
  if (!input || input.indexOf("&") === -1) return input;
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, body) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X"
        ? parseInt(body.slice(2), 16)
        : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : match;
    }
    return Object.prototype.hasOwnProperty.call(XML_ENTITIES, body) ? XML_ENTITIES[body] : match;
  });
}

/* 能源清单工作表结构（列 A 为行标签，列 B..U 为 20 个能源品种）：
     row 3                 Total Final Consumption
     row 4..50             终端消费部门（真正的部门行）
     row 53                Inputs(+) outputs(-)  ← 其后是加工转换/损失/非能源用途，不是部门
     row 65                Total Consumption     ← 消费总量，必须读到
   旧实现在 row 53 直接 break，导致 totalConsumption 永远为 null。 */

function writeFallback(jsonPath, globalName) {
  const json = fs.readFileSync(jsonPath, "utf8");
  const jsPath = jsonPath.replace(/\.json$/, ".js");
  fs.writeFileSync(jsPath, `window.${globalName}=${json};\n`, "utf8");
  console.log(`Wrote ${jsPath} (${Math.round(fs.statSync(jsPath).size / 1024)} KB)`);
}

function findInventoryDirs() {
  const dirs = fs
    .readdirSync(ROOT)
    .map((name) => path.join(ROOT, name))
    .filter((p) => {
      try {
        return fs.statSync(p).isDirectory() && !["scripts", "node_modules"].includes(path.basename(p));
      } catch {
        return false;
      }
    })
    .filter((p) => fs.readdirSync(p).filter((f) => f.endsWith(".xlsx")).length >= 10);

  let carbonDir = path.join(ROOT, "data");
  let energyDir = path.join(ROOT, "data2");
  if (!fs.existsSync(carbonDir) || fs.readdirSync(carbonDir).filter((f) => f.endsWith(".xlsx")).length < 10) {
    carbonDir = dirs.find((d) => d !== energyDir && fs.existsSync(d)) || null;
  }
  if (!fs.existsSync(energyDir) || fs.readdirSync(energyDir).filter((f) => f.endsWith(".xlsx")).length < 10) {
    energyDir = dirs.find((d) => d !== carbonDir) || null;
  }
  if (!carbonDir) throw new Error("Carbon xlsx folder not found (data/)");
  if (!energyDir) throw new Error("Energy xlsx folder not found (data2/)");
  return { carbonDir, energyDir };
}

function colLettersToIndex(col) {
  let n = 0;
  for (const c of col) n = n * 26 + (c.toUpperCase().charCodeAt(0) - 64);
  return n;
}

function parseCellRef(ref) {
  const m = ref.match(/^([A-Z]+)(\d+)$/);
  if (!m) return [null, null];
  return [colLettersToIndex(m[1]), parseInt(m[2], 10)];
}

function parseXml(buf) {
  const text = buf.toString("utf8");
  return { text, getTagContent: (tag) => {
    const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "g");
    const out = [];
    let m;
    while ((m = re.exec(text))) out.push(m[1]);
    return out;
  }, getAttrs: (snippet) => {
    const attrs = {};
    const re = /(\w+)="([^"]*)"/g;
    let m;
    while ((m = re.exec(snippet))) attrs[m[1]] = m[2];
    return attrs;
  }};
}

function readSharedStrings(zf) {
  const entry = zf["xl/sharedStrings.xml"];
  if (!entry) return [];
  const xml = parseXml(entry);
  const strings = [];
  const siRe = /<si>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = siRe.exec(xml.text))) {
    const tRe = /<t[^>]*>([\s\S]*?)<\/t>/g;
    let parts = "";
    let t;
    while ((t = tRe.exec(m[1]))) parts += t[1];
    strings.push(decodeEntities(parts));
  }
  return strings;
}

function cellValue(cSnippet, shared) {
  const attrs = parseXml("").getAttrs(cSnippet);
  const vM = cSnippet.match(/<v>([\s\S]*?)<\/v>/);
  if (!vM) return null;
  const raw = vM[1];
  if (attrs.t === "s") return shared[parseInt(raw, 10)] ?? raw;
  const n = Number(raw);
  return Number.isFinite(n) ? n : decodeEntities(raw);
}

function readWorkbookSheets(zf) {
  const wb = parseXml(zf["xl/workbook.xml"]);
  const rels = parseXml(zf["xl/_rels/workbook.xml.rels"]);
  const ridToTarget = {};
  const relRe = /<Relationship[^>]+>/g;
  let rm;
  while ((rm = relRe.exec(rels.text))) {
    const a = wb.getAttrs(rm[0]);
    if (a.Target && a.Target.includes("worksheets/")) {
      ridToTarget[a.Id] = "xl/" + a.Target.replace(/^\.\.\//, "");
    }
  }
  const sheets = [];
  const shRe = /<sheet [^>]+>/g;
  while ((rm = shRe.exec(wb.text))) {
    const a = wb.getAttrs(rm[0]);
    const name = a.name;
    const rid = a["r:id"] || a.id;
    if (name === "NOTE" || !rid) continue;
    const target = ridToTarget[rid];
    if (target) sheets.push([name, target]);
  }
  return sheets;
}

function parseSheetRows(xmlBuf, shared) {
  const xml = parseXml(xmlBuf);
  const rows = {};
  const rowRe = /<row r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g;
  let rm;
  while ((rm = rowRe.exec(xml.text))) {
    const rowNum = parseInt(rm[1], 10);
    const cells = {};
    const cRe = /<c r="([A-Z]+\d+)"([^>]*)>([\s\S]*?)<\/c>/g;
    let cm;
    while ((cm = cRe.exec(rm[2]))) {
      const [col] = parseCellRef(cm[1]);
      cells[col] = cellValue(cm[0], shared);
    }
    if (Object.keys(cells).length) rows[rowNum] = cells;
  }
  return rows;
}

function parseCarbonProvinceSheet(xmlBuf, shared) {
  const rows = parseSheetRows(xmlBuf, shared);
  const sectors = [];
  let total = null;
  for (const rowNum of Object.keys(rows).map(Number).sort((a, b) => a - b)) {
    if (rowNum < 4) continue;
    const cells = rows[rowNum];
    const name = cells[1];
    const value = cells[23];
    if (typeof name !== "string" || typeof value !== "number") continue;
    if (Math.abs(value) < 1e-12) continue;
    const entry = {
      name,
      nameZh: SECTOR_ZH[name] || name,
      value: Math.round(value * 1e6) / 1e6,
    };
    if (name === "TotalEmissions") total = entry.value;
    else sectors.push(entry);
  }
  sectors.sort((a, b) => b.value - a.value);
  if (total == null && sectors.length) {
    total = Math.round(sectors.reduce((s, x) => s + x.value, 0) * 1e6) / 1e6;
  }
  if (!sectors.length && total == null) return null;
  return { total, sectors };
}

function parseEnergyProvinceSheet(xmlBuf, shared) {
  const rows = parseSheetRows(xmlBuf, shared);
  const headerRow = rows[1];
  const unitRow = rows[2];
  if (!headerRow) return null;

  const fuels = [];
  for (let col = 2; col <= 21; col++) {
    const name = headerRow[col];
    if (typeof name !== "string" || name === "unit") continue;
    const unit = typeof unitRow?.[col] === "string" ? unitRow[col] : "";
    fuels.push({
      id: name,
      name,
      nameZh: FUEL_ZH[name] || name,
      unit,
      unitZh: UNIT_ZH[unit] || unit,
    });
  }

  function rowToFuels(cells) {
    const list = [];
    fuels.forEach((f, i) => {
      const col = i + 2;
      const value = cells[col];
      if (typeof value !== "number" || Math.abs(value) < 1e-12) return;
      list.push({
        id: f.id,
        name: f.name,
        nameZh: f.nameZh,
        unit: f.unit,
        unitZh: f.unitZh,
        value: Math.round(value * 1e6) / 1e6,
      });
    });
    return list;
  }

  let summary = { finalConsumption: null, totalConsumption: null };
  const sectors = [];
  // "Inputs(+) outputs(-)" 之后是加工转换、损失、非能源用途等汇总行，不是部门
  let inSectors = true;

  for (const rowNum of Object.keys(rows).map(Number).sort((a, b) => a - b)) {
    if (rowNum < 3) continue;
    const cells = rows[rowNum];
    const name = cells[1];
    if (typeof name !== "string") continue;
    if (name.startsWith("Inputs")) { inSectors = false; continue; }

    const fuelValues = rowToFuels(cells);
    if (!fuelValues.length) continue;

    if (name === "Total Final Consumption") {
      summary.finalConsumption = fuelValues;
      continue;
    }
    if (name === "Total Consumption") {
      summary.totalConsumption = fuelValues;
      continue;
    }
    if (!inSectors) continue;

    sectors.push({
      name,
      nameZh: SECTOR_ZH[name] || name,
      fuels: fuelValues,
    });
  }

  sectors.sort((a, b) => {
    const ta = a.fuels.reduce((s, x) => s + Math.abs(x.value), 0);
    const tb = b.fuels.reduce((s, x) => s + Math.abs(x.value), 0);
    return tb - ta;
  });

  if (!summary.finalConsumption && !summary.totalConsumption && !sectors.length) return null;
  return { summary, sectors };
}

function parseSheetName(name) {
  const m = name.match(/^(.+?)(\d{4})$/);
  if (!m) return null;
  const en = m[1];
  const zh = PROVINCE_NAMES[en];
  if (!zh) return null;
  return { en, zh, year: parseInt(m[2], 10) };
}

// Minimal ZIP reader for local xlsx
async function readZip(filePath) {
  const buf = fs.readFileSync(filePath);
  const entries = {};
  let offset = 0;
  while (offset < buf.length - 4) {
    const sig = buf.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;
    const compMethod = buf.readUInt16LE(offset + 8);
    const compSize = buf.readUInt32LE(offset + 18);
    const fileSize = buf.readUInt32LE(offset + 22);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const name = buf.toString("utf8", offset + 30, offset + 30 + nameLen);
    const dataStart = offset + 30 + nameLen + extraLen;
    const data = buf.subarray(dataStart, dataStart + compSize);
    offset = dataStart + compSize;

    let content;
    if (compMethod === 0) content = data;
    else if (compMethod === 8) {
      content = await inflateRaw(data);
    } else continue;
    entries[name] = content;
  }
  return entries;
}

function inflateRaw(data) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const inf = createInflateRaw();
    inf.on("data", (c) => chunks.push(c));
    inf.on("end", () => resolve(Buffer.concat(chunks)));
    inf.on("error", reject);
    inf.end(data);
  });
}

async function convertType(dataDir, metaDefaults, parseSheet) {
  const out = {
    meta: { ...metaDefaults, years: [] },
    provinces: {},
    byYear: {},
  };

  const files = fs
    .readdirSync(dataDir)
    .filter((f) => f.endsWith(".xlsx"))
    .map((f) => path.join(dataDir, f))
    .sort();

  for (const xlsxPath of files) {
    const yearM = xlsxPath.match(/(20\d{2})/);
    if (!yearM) continue;
    const fileYear = parseInt(yearM[1], 10);
    out.meta.years.push(fileYear);

    const zf = await readZip(xlsxPath);
    const shared = readSharedStrings(zf);
    for (const [sheetName, sheetPath] of readWorkbookSheets(zf)) {
      const info = parseSheetName(sheetName);
      if (!info) continue;
      const year = info.year || fileYear;
      const parsed = parseSheet(zf[sheetPath], shared);
      if (!parsed) continue;

      if (!out.provinces[info.en]) {
        out.provinces[info.en] = { id: info.en, name: info.zh };
      }
      const yearKey = String(year);
      if (!out.byYear[yearKey]) out.byYear[yearKey] = {};
      out.byYear[yearKey][info.en] = parsed;
    }
  }

  out.meta.years = [...new Set(out.meta.years)].sort((a, b) => a - b);
  return out;
}

async function convert() {
  const { carbonDir, energyDir } = findInventoryDirs();
  fs.mkdirSync(path.join(ROOT, "data"), { recursive: true });

  const carbon = await convertType(
    carbonDir,
    {
      unit: "Mt CO2",
      unitZh: "百万吨二氧化碳",
      source: "CEADs 中国省级分部门二氧化碳排放清单",
    },
    parseCarbonProvinceSheet
  );

  const energy = await convertType(
    energyDir,
    {
      source: "CEADs 中国省级分部门能源清单",
      note: "各能源品种物理单位见表中单位列",
    },
    parseEnergyProvinceSheet
  );

  const carbonPath = path.join(ROOT, "data", "carbon-inventory.json");
  const energyPath = path.join(ROOT, "data", "energy-inventory.json");
  // 记录生成日期与覆盖年份，界面用它显示"数据截至哪一年"
  const stamp = new Date().toISOString().slice(0, 10);
  carbon.meta.generatedAt = stamp;
  energy.meta.generatedAt = stamp;
  carbon.meta.coverage = { from: carbon.meta.years[0], to: carbon.meta.years[carbon.meta.years.length - 1] };
  energy.meta.coverage = { from: energy.meta.years[0], to: energy.meta.years[energy.meta.years.length - 1] };
  fs.writeFileSync(carbonPath, JSON.stringify(carbon), "utf8");
  fs.writeFileSync(energyPath, JSON.stringify(energy), "utf8");

  /* file:// 协议下 fetch 会被拦，index.html 会退回到 <script> 注入，
     因此必须把同一份数据写成 window.__CARBON__ / window.__ENERGY__ 回退文件。
     旧脚本不生成这两个文件，克隆仓库后 file:// 模式直接失效（本地残留的还可能是过期数据）。 */
  writeFallback(carbonPath, "__CARBON__");
  writeFallback(energyPath, "__ENERGY__");
  for (const [name, globalName] of [["policies.json", "__POLICIES__"], ["regions.json", "__REGIONS__"]]) {
    const p = path.join(ROOT, "data", name);
    if (fs.existsSync(p)) writeFallback(p, globalName);
  }

  console.log(`Wrote ${carbonPath} (${Math.round(fs.statSync(carbonPath).size / 1024)} KB)`);
  console.log(`  Carbon years: ${carbon.meta.years.join(", ")} · provinces: ${Object.keys(carbon.provinces).length}`);
  console.log(`Wrote ${energyPath} (${Math.round(fs.statSync(energyPath).size / 1024)} KB)`);
  console.log(`  Energy years: ${energy.meta.years.join(", ")} · provinces: ${Object.keys(energy.provinces).length}`);
}

convert().catch((e) => {
  console.error(e);
  process.exit(1);
});

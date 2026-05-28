# -*- coding: utf-8 -*-
"""Convert CEADs provincial sectoral CO2 xlsx files to data/carbon-inventory.json."""
import json
import os
import re
import shutil
import tempfile
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}

PROVINCE_NAMES = {
    "Beijing": "北京市",
    "Tianjin": "天津市",
    "Hebei": "河北省",
    "Shanxi": "山西省",
    "InnerMongolia": "内蒙古自治区",
    "Liaoning": "辽宁省",
    "Jilin": "吉林省",
    "Heilongjiang": "黑龙江省",
    "Shanghai": "上海市",
    "Jiangsu": "江苏省",
    "Zhejiang": "浙江省",
    "Anhui": "安徽省",
    "Fujian": "福建省",
    "Jiangxi": "江西省",
    "Shandong": "山东省",
    "Henan": "河南省",
    "Hubei": "湖北省",
    "Hunan": "湖南省",
    "Guangdong": "广东省",
    "Guangxi": "广西壮族自治区",
    "Hainan": "海南省",
    "Chongqing": "重庆市",
    "Sichuan": "四川省",
    "Guizhou": "贵州省",
    "Yunnan": "云南省",
    "Shaanxi": "陕西省",
    "Gansu": "甘肃省",
    "Qinghai": "青海省",
    "Ningxia": "宁夏回族自治区",
    "Xinjiang": "新疆维吾尔自治区",
}

SECTOR_ZH = {
    "TotalEmissions": "排放总量",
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
    "Construction": "建筑业",
    "Transportation, Storage, Post and Telecommunication Services": "交通运输、仓储及邮电通信",
    "Wholesale, Retail Trade and Catering Services": "批发零售贸易餐饮业",
    "Others": "其他行业",
    "Urban": "城镇居民生活",
    "Rural": "农村居民生活",
}


def find_data_dir():
    candidates = [ROOT / "data", *ROOT.iterdir()]
    for p in candidates:
        if not p.is_dir() or p.name == "scripts":
            continue
        xlsx = list(p.glob("*.xlsx"))
        if len(xlsx) >= 10:
            return p
    raise FileNotFoundError("Cannot find xlsx data folder (put yearly .xlsx in data/)")


def col_letters_to_index(col: str) -> int:
    n = 0
    for c in col:
        n = n * 26 + (ord(c.upper()) - ord("A") + 1)
    return n


def parse_cell_ref(ref: str):
    m = re.match(r"^([A-Z]+)(\d+)$", ref)
    if not m:
        return None, None
    return col_letters_to_index(m.group(1)), int(m.group(2))


def read_shared_strings(zf: zipfile.ZipFile):
    try:
        xml = zf.read("xl/sharedStrings.xml")
    except KeyError:
        return []
    root = ET.fromstring(xml)
    strings = []
    for si in root.findall(".//m:si", NS):
        parts = []
        for t in si.iter("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t"):
            if t.text:
                parts.append(t.text)
        strings.append("".join(parts))
    return strings


def cell_value(c, shared_strings):
    t = c.get("t")
    v_el = c.find("m:v", NS)
    if v_el is None or v_el.text is None:
        return None
    raw = v_el.text
    if t == "s":
        idx = int(raw)
        return shared_strings[idx] if idx < len(shared_strings) else raw
    try:
        return float(raw)
    except ValueError:
        return raw


def read_workbook_sheets(zf: zipfile.ZipFile):
    wb = ET.fromstring(zf.read("xl/workbook.xml"))
    rels = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
    rid_to_target = {}
    for rel in rels:
        rid = rel.get("Id")
        target = rel.get("Target")
        if target and "worksheets/" in target:
            rid_to_target[rid] = "xl/" + target.replace("../", "")
    sheets = []
    for sh in wb.findall(".//m:sheet", NS):
        name = sh.get("name")
        rid = sh.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id")
        if name == "NOTE" or not rid:
            continue
        path = rid_to_target.get(rid)
        if path:
            sheets.append((name, path))
    return sheets


def parse_province_sheet(zf: zipfile.ZipFile, sheet_path: str, shared_strings):
    xml = zf.read(sheet_path)
    root = ET.fromstring(xml)
    rows = {}
    for row in root.findall(".//m:sheetData/m:row", NS):
        cells = {}
        for c in row.findall("m:c", NS):
            ref = c.get("r")
            if not ref:
                continue
            col_i, row_i = parse_cell_ref(ref)
            if col_i is None:
                continue
            cells[col_i] = cell_value(c, shared_strings)
        if not cells:
            continue
        row_num = min(
            int(re.search(r"\d+", c.get("r", "")).group())
            for c in row.findall("m:c", NS)
            if c.get("r")
        )
        rows[row_num] = cells

    sectors = []
    total = None
    for row_i in sorted(rows.keys()):
        if row_i < 4:
            continue
        cells = rows[row_i]
        name = cells.get(1)
        value = cells.get(23)  # column W
        if not isinstance(name, str) or value is None:
            continue
        if not isinstance(value, (int, float)):
            continue
        if abs(value) < 1e-12:
            continue
        entry = {
            "name": name,
            "nameZh": SECTOR_ZH.get(name, name),
            "value": round(float(value), 6),
        }
        if name == "TotalEmissions":
            total = entry["value"]
        else:
            sectors.append(entry)

    sectors.sort(key=lambda x: -x["value"])
    if total is None and sectors:
        total = round(sum(s["value"] for s in sectors), 6)
    return {"total": total, "sectors": sectors}


def parse_sheet_name(name: str):
    m = re.match(r"^(.+?)(\d{4})$", name)
    if not m:
        return None, None
    en, year = m.group(1), int(m.group(2))
    zh = PROVINCE_NAMES.get(en)
    if not zh:
        return None, None
    return en, zh, year


def convert():
    data_dir = find_data_dir()
    out = {"meta": {"unit": "Mt CO2", "unitZh": "百万吨二氧化碳", "years": [], "source": "CEADs 中国省级分部门二氧化碳排放清单"}, "provinces": {}, "byYear": {}}

    files = sorted(data_dir.glob("*.xlsx"), key=lambda p: p.name)
    for xlsx_path in files:
        year_m = re.search(r"(20\d{2})", xlsx_path.stem)
        if not year_m:
            continue
        file_year = int(year_m.group(1))
        out["meta"]["years"].append(file_year)

        with zipfile.ZipFile(xlsx_path, "r") as zf:
            shared = read_shared_strings(zf)
            for sheet_name, sheet_path in read_workbook_sheets(zf):
                en, zh, sheet_year = parse_sheet_name(sheet_name)
                if not en:
                    continue
                year = sheet_year if sheet_year else file_year
                parsed = parse_province_sheet(zf, sheet_path, shared)
                if not parsed["sectors"] and parsed["total"] is None:
                    continue

                if en not in out["provinces"]:
                    out["provinces"][en] = {"id": en, "name": zh}
                year_key = str(year)
                if year_key not in out["byYear"]:
                    out["byYear"][year_key] = {}
                out["byYear"][year_key][en] = parsed

    out["meta"]["years"] = sorted(set(out["meta"]["years"]))
    out_path = ROOT / "data" / "carbon-inventory.json"
    out_path.parent.mkdir(exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"Wrote {out_path} ({out_path.stat().st_size // 1024} KB)")
    print(f"Years: {out['meta']['years']}")
    print(f"Provinces: {len(out['provinces'])}")


if __name__ == "__main__":
    convert()

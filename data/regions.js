window.__REGIONS__={
  "meta": {
    "title": "清单外地区补充数据",
    "generatedAt": "2026-11-24",
    "unit": "Mt CO₂e",
    "coverageNote": "CEADs 中国省级分部门碳排放清单只覆盖 30 个省区市，不含西藏、香港、澳门、台湾。本文件补充这四个地区对外公布的排放总量，仅有总量、没有分部门拆分。",
    "methodWarning": "口径与 CEADs 分部门清单不同：香港、台湾为温室气体排放总量（CO₂e，含非 CO₂ 气体），西藏为全区二氧化碳排放量约数，澳门为第三方化石燃料 CO₂ 估算。因此这四个地区不参与 30 省的排名、对比与分部门分析，也不能与 CEADs 的 Mt CO₂ 数值直接相减。",
    "confidenceLegend": {
      "high": "当地统计部门直接公布，逐字核对",
      "medium": "当地官方开放数据，字段口径需按页面表头理解",
      "low": "非官方估算或媒体报道约数"
    }
  },
  "order": ["Tibet", "HongKong", "Macao", "Taiwan"],
  "regions": {
    "Tibet": {
      "id": "Tibet",
      "name": "西藏自治区",
      "shortName": "西藏",
      "inCeadds": false,
      "basis": "全区年碳排放量（约数）",
      "confidence": "low",
      "sectoral": false,
      "note": "CEADs 省级分部门清单未覆盖西藏，因此无分部门数据。当地报道同时给出生态系统年碳汇约 4769 万吨 CO₂，据此表述为「全区已实际处于碳中和状态」。",
      "series": [
        { "year": null, "yearLabel": "近年（2023 年报道）", "value": 11.5 }
      ],
      "sources": [
        {
          "title": "西藏开启2023年节能宣传周活动：全区年碳排放量约为1150万吨二氧化碳",
          "publisher": "中国西藏网",
          "url": "http://ttt.tibet.cn/cn/ecology/202307/t20230711_7447857.html",
          "verified": true
        },
        {
          "title": "西藏自治区碳达峰实施方案（2023 年自治区人民政府印发）",
          "publisher": "西藏自治区人民政府",
          "url": "https://www.xizang.gov.cn/xwzx_406/bmkx/202404/t20240411_411529.html",
          "verified": false,
          "note": "仅见政府网站对该方案的报道，未取得方案全文与文号"
        }
      ]
    },
    "HongKong": {
      "id": "HongKong",
      "name": "香港特别行政区",
      "shortName": "香港",
      "inCeadds": false,
      "basis": "温室气体排放总量（CO₂e）",
      "confidence": "high",
      "sectoral": false,
      "note": "政府统计处「温室气体排放量及碳强度」表（950-92054），单位为千公吨二氧化碳当量，已含全部温室气体。",
      "series": [
        { "year": 2021, "value": 36.3 },
        { "year": 2022, "value": 34.6 },
        { "year": 2023, "value": 34.5 },
        { "year": 2024, "value": 33.2 }
      ],
      "sources": [
        {
          "title": "表950-92054：温室气体排放量及碳强度",
          "publisher": "香港特别行政区政府统计处",
          "url": "https://www.censtatd.gov.hk/sc/web_table.html?id=950-92054",
          "verified": true
        },
        {
          "title": "香港气候行动蓝图2050",
          "publisher": "香港特别行政区环境保护署",
          "url": "https://www.epd.gov.hk/epd/misc/ehk22/sc/pdf1/web/Environment_Hong_Kong_2022_SC.pdf",
          "verified": false,
          "note": "仅从《香港环境保护2022》读到该蓝图的存在与四大减碳策略，未取得蓝图全文"
        }
      ]
    },
    "Macao": {
      "id": "Macao",
      "name": "澳门特别行政区",
      "shortName": "澳门",
      "inCeadds": false,
      "basis": "化石燃料 CO₂（第三方估算）",
      "confidence": "low",
      "sectoral": false,
      "note": "澳门环境保护局《澳门环境状况报告》公布的是相对变化与结构（2022 年 CO₂ 占温室气体 94.7%），未在可核验范围内给出绝对总量，因此此处采用第三方化石燃料 CO₂ 估算，仅作量级参考。",
      "series": [
        { "year": 2021, "value": 2.21175 },
        { "year": 2023, "value": 2.2474 }
      ],
      "sources": [
        {
          "title": "澳门二氧化碳排放量（化石燃料，Global Carbon Budget 口径）",
          "publisher": "Worldometer 汇编",
          "url": "https://www.worldometers.info/zh/%E4%BA%8C%E6%B0%A7%E5%8C%96%E7%A2%B3%E6%8E%92%E6%94%BE/%E4%B8%AD%E5%9B%BD%E6%BE%B3%E9%97%A8%E7%89%B9%E5%88%AB%E8%A1%8C%E6%94%BF%E5%8C%BA-%E4%BA%8C%E6%B0%A7%E5%8C%96%E7%A2%B3%E6%8E%92%E6%94%BE/",
          "verified": false,
          "note": "第三方汇编，非澳门官方数值"
        },
        {
          "title": "澳门环境状况报告 2022（CO₂ 占温室气体 94.7%）",
          "publisher": "澳门特别行政区环境保护局",
          "url": "https://www.fpace.gov.mo/Publications/StateReport/2022/2022_sc.pdf",
          "verified": false,
          "note": "官方报告，但公开摘要未给出绝对总量"
        },
        {
          "title": "环保局公布《澳门长期减碳策略》",
          "publisher": "澳门特别行政区政府",
          "url": "https://www.gov.mo/zh-hant/news/1035015/",
          "verified": true,
          "note": "2020 年碳强度已比 2005 年下降 40%–45%，2025 年目标为下降超过 55%"
        }
      ]
    },
    "Taiwan": {
      "id": "Taiwan",
      "name": "台湾地区",
      "shortName": "台湾",
      "inCeadds": false,
      "basis": "温室气体总排放量（不含碳汇，CO₂e）",
      "confidence": "medium",
      "sectoral": false,
      "note": "取自台湾环境部「国家温室气体排放清册」开放数据，单位为千公吨二氧化碳当量；表中另有「含碳汇」净排放量，此处取不含碳汇的总排放量。",
      "series": [
        { "year": 2022, "value": 278.044 },
        { "year": 2023, "value": 273.161 }
      ],
      "sources": [
        {
          "title": "国家温室气体排放清册（National Greenhouse Gas Inventory）",
          "publisher": "台湾环境部环境资料开放平台",
          "url": "https://data.moenv.gov.tw/en/dataset/detail/GHG_P_02",
          "verified": true
        },
        {
          "title": "台湾2050净零排放路径及策略总说明（2022-03-30）",
          "publisher": "台湾行政院国家永续发展委员会",
          "url": "https://ncsd.ndc.gov.tw/_ofu/meet/2f0cdb8d-2604-4818-9e2d-df9cd703b109/files/%E5%A0%B1%E5%91%8A%E6%A1%88%E4%B8%89%E3%80%8C%E8%87%BA%E7%81%A32050%E6%B7%A8%E9%9B%B6%E8%B7%AF%E5%BE%91%E8%A6%8F%E5%8A%83%E3%80%8D.pdf",
          "verified": false,
          "note": "仅从会议文件读到该路径规划的公布日期（2022-03-30），未取得文本全文"
        }
      ]
    }
  }
}
;

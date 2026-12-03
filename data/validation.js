/* file:// 回退数据：与 validation.json 同源，由人工同步 */
window.__VALIDATION__ = {
  meta: {
    checkedAt: "2026-12-03",
    title: "2023 年官方数据核对",
    scope: "30 个省级行政区（不含西藏、香港、澳门、台湾）"
  },
  ceads: {
    carbon: {
      latestYear: 2022,
      publishedAt: "2025-09-20",
      name: "中国省级分部门碳排放清单（2022）",
      url: "https://www.ceads.net.cn/data/carbon-inventory/provincial-level/",
      note: "2023 年省级碳排放清单尚未发布。"
    },
    energy: {
      latestYear: 2023,
      publishedAt: "2026-11-16",
      name: "中国省级分部门能源清单（2023）",
      url: "https://www.ceads.net.cn/data/carbon-inventory/provincial-level/",
      note: "能源消费量不等于碳排放量，需另行选择排放因子核算。"
    }
  },
  national2023: {
    gdpGrowthPct: 5.2,
    intensityChangePct: 0,
    intensityStatement: "与上年持平",
    impliedEmissionGrowthPct: 5.2,
    derivation: "GDP 增长 5.2% × 单位 GDP 二氧化碳排放与上年持平 ≈ 排放增长 5.2%",
    contextQuote: "疫情防控转段后经济活动明显回升、部分领域污染物和煤炭消费较快增长。",
    sources: [
      {
        title: "中华人民共和国2023年国民经济和社会发展统计公报",
        publisher: "国家统计局",
        date: "2024-02-29",
        url: "https://www.stats.gov.cn/sj/zxfb/202402/t20240228_1947915.html",
        quote: "全年全国万元国内生产总值二氧化碳排放与上年持平。"
      },
      {
        title: "国务院关于2023年度环境状况和环境保护目标完成情况的报告",
        publisher: "中国人大网",
        date: "2024-04-24",
        url: "http://www.npc.gov.cn/npc/c2/c30834/202404/t20240424_436701.html",
        quote: "2023年全国单位GDP二氧化碳排放与上年持平。"
      }
    ]
  },
  caveats: [
    "省级 2023 年碳排放清单尚未发布，本站不做省级点对点比较。",
    "2023 年只发布了省级能源清单；用能源清单反推碳排放属于自行核算，不是官方碳清单。",
    "全国口径的 +5.2% 是由官方「GDP +5.2%」与「单位 GDP 二氧化碳排放持平」推算的增速，不是官方公布的排放总量。",
    "30 省清单覆盖份额与全国口径不完全一致，因此只比较增速，不比较绝对量。"
  ]
};

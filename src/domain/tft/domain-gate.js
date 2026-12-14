import { normalizeText } from "../../core/normalizer.js";

const OUT_OF_DOMAIN_PATTERNS = [
  /请假.*(?:邮件|郵件)|(?:邮件|郵件).*请假/u,
  /天气|氣象|菜谱|食谱|翻译这段|写一首诗|机票|酒店/u,
  /(?:javascript|python|java|c\+\+).*(?:代码|程式)|(?:代码|程式).*(?:javascript|python|java|c\+\+)/iu
];

const TFT_PATTERNS = [
  /云顶|金铲铲|tft|阵容|陣容|羁绊|羈絆|赛季|版本|棋子|英雄|装备|裝備|转职|轉職|纹章|紋章|海克斯|强化符文|符文|城邦|奇遇|传送门|神器|光明装/u,
  /出装|神装|三件套|单件榜|散件|前四率|吃鸡率|均名|登顶|上分|运营|運營|赌狗|賭狗|连败|連敗|连胜|連勝|利息|拉人口|升人口|d牌|搜牌|[2-6]-[1-7]\s*(?:要不要|该不该|怎么|是否|能|可以)?\s*(?:拉|升|上|d|搜|[4-9])/iu,
  /霞|逆羽|剑圣|劍聖|卡莎|羊刀|杨刀|羊到|巨九|巨9|炼刀|练刀|九五|95|八四|84|观星|觀星/u,
  /样本|樣本|場|场|数据源|數據源|接口|接囗|新榜|最新|阵荣|玩家.*(?:数据|資料|数据库|資料庫|信息)|数剧库|數劇庫/u
];

// Generic cues such as "latest", "data" or "hero" are useful for the legacy
// gate but are not authoritative domain anchors for overriding a classifier.
// Unmistakable TFT-specific game names and mechanics terms are safe anchors.
export function hasExplicitTftDomain(input) {
  return /云顶|金铲铲|\btft\b|teamfight\s+tactics|海克斯|强化符文|羁绊|转职|纹章|城邦|开局奇遇|赌狗阵容|三件套|[2-6]-[1-7]\s*(?:要不要|该不该|怎么|是否|能|可以)?\s*(?:拉|升|上|d牌|搜牌|[4-9])|(?:走出|前期).{0,4}(?:连败|连胜)|(?:连败|连胜).{0,4}运营/iu.test(normalizeText(input));
}

export function classifyDomain(input, options = {}) {
  const text = normalizeText(input);
  const contextText = (options.conversation ?? [])
    .map((message) => normalizeText(message?.content))
    .join("");
  const combined = `${contextText}${text}`;
  if (OUT_OF_DOMAIN_PATTERNS.some((pattern) => pattern.test(combined))) {
    return { domain: "out_of_domain", confidence: 0.99, source: "explicit_out_of_domain_pattern" };
  }
  if (TFT_PATTERNS.some((pattern) => pattern.test(combined))) {
    return { domain: "tft", confidence: 0.99, source: "tft_domain_pattern" };
  }
  return {
    domain: options.defaultDomain === "tft" ? "tft" : "out_of_domain",
    confidence: options.defaultDomain === "tft" ? 0.55 : 0.7,
    source: "domain_default"
  };
}

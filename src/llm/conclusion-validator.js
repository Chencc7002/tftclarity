export const CONCLUSION_SCHEMA_VERSION = "llm_conclusion.v2";
export const LEGACY_CONCLUSION_SCHEMA_VERSION = "llm_conclusion.v1";
export const CONCLUSION_VALIDATION_FEEDBACK_SCHEMA_VERSION = "conclusion_validation_feedback.v1";

export const CONCLUSION_ERROR_CATEGORIES = Object.freeze([
  "format_error",
  "unsupported_number",
  "unsupported_entity",
  "missing_coverage",
  "missing_risk_notice",
  "analysis_boundary",
  "stale_or_missing_evidence",
  "intent_or_entity_error",
  "provider_unavailable",
  "contract_id_mismatch",
  "missing_answer_dimension",
  "unsupported_answer_dimension",
  "dimension_without_evidence",
  "wrong_target",
  "current_fact_used_as_history",
  "unsupported_causal_claim",
  "question_focus_mismatch"
]);

const ROOT_KEYS = new Set([
  "schemaVersion", "contractId", "status", "addressedDimensions", "missingDimensions", "missingEvidence",
  "headline", "summary", "reasons", "alternatives", "nextAction", "riskNotice"
]);
const ENTRY_KEYS = new Set(["dimension", "evidenceIds", "text"]);
const ABSOLUTE_OR_CAUSAL = /(?:(?<!不)(?<!未)必定|(?<!不)(?<!未)必然|(?<!不)(?<!不能)(?<!无法)(?<!难以)(?<!不可)(?<!优先)保证|(?<!非)(?<!不是)(?<!并非)(?<!不能视为)必备|(?<!非)(?<!不是)(?<!并非)必出|必须出|稳操胜券|唯一(?:最强|核心)|绝对最强|百分之百|100%胜率|导致(?:胜率|前四率|登顶率|平均名次|名次|数据|表现).{0,12}(?:变化|更好|提高|提升|增加|改善)|使(?:胜率|前四率|登顶率|平均名次|名次|数据|表现).{0,12}(?:变化|更好|提高|提升|增加|改善))/u;
const WINNER_CLAIM = /(?:更优|胜出|优于|领先|最佳|首选|更好|最强)/u;
const LOW_SAMPLE_CLAIM = /(?:低样本|样本(?:量)?不足|不能视为稳定推荐|不稳定推荐)/u;
const CORE_CLAIM = /核心(?:装备|装|选择|趋势|倾向|单件)/u;
const PRIORITY_CLAIM = /(?:优先保证|优先补|区分度最高|最大区分装备)/u;
const EQUIPMENT_CONCLUSION_INTENTS = new Set([
  "unit_build_rankings", "unit_build_completion", "unit_best_3_items"
]);
const DEFAULT_ENTRY_EVIDENCE_LIMIT = 3;
const EQUIPMENT_ENTRY_EVIDENCE_LIMIT = 12;
const ITEM_MECHANISM_CLAIM = /(?:(?:提供|增加|获得|带来|补充|赋予|触发|造成|降低|减少).{0,20}(?:攻击力|攻速|攻击速度|法强|法术强度|暴击|破甲|生命值|护盾|伤害|增伤|减伤|回复|吸血|容错|保命|启动|持续输出)|(?:攻击力|攻速|攻击速度|法强|法术强度|暴击|破甲|生命值|护盾|增伤|减伤|回复|吸血|容错|保命|启动|持续输出).{0,12}(?:效果|能力|属性|面板|价值))/u;
const ROLE_CLAIM = /(?:官方)?定位|物理战士|法术战士|坦克|射手|法师|刺客|辅助|近战|远程|前排|后排/u;
const FORBIDDEN_EQUIPMENT_SCOPE = /(?:羁绊|羁绊档位|散件|选秀|合成路线|(?:大剑|拳套|反曲弓|锁子甲|斗篷|腰带|眼泪).{0,10}(?:紧缺|不够|留给|占用|省下|优先拿)|不占用.{0,10}(?:大剑|拳套|反曲弓|锁子甲|斗篷|腰带|眼泪))/u;
const API_NAME = /\bTFT\w*_[A-Za-z0-9_]+\b/gu;
const QUOTED_ENTITY = /[“"]([^”"\n]{1,24}(?:刀|弓|剑|甲|杖|冠|拳|刃|矛|锤|盾|盔|铠|爪|枪|炮|帽|纹章|徽章))[”"]/gu;
const GENERIC_CATALOG_ALIASES = new Set([
  "攻速", "攻击速度", "攻击力", "法强", "法术强度", "护甲", "魔抗", "魔法抗性",
  "生命", "生命值", "法力", "法力值", "回蓝", "回血", "吸血", "暴击", "暴击率", "射程", "移速"
]);

function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function unknownKeys(value, allowed, path, errors) {
  for (const key of Object.keys(value ?? {})) {
    if (!allowed.has(key)) errors.push(`${path}.${key} is not allowed`);
  }
}

function naturalizeTechnicalTerms(value) {
  return String(value)
    .replace(/\bgames\s*=\s*(\d+)\b/giu, "$1场")
    .replace(/\btop4Rate\s*=\s*(\d+(?:\.\d+)?)\s*%/giu, "前四率$1%")
    .replace(/\bwinRate\s*=\s*(\d+(?:\.\d+)?)\s*%/giu, "登顶率$1%")
    .replace(/\bavgPlacement\s*=\s*(\d+(?:\.\d+)?)/giu, "平均名次$1")
    .replace(/\bcoverage\s*=\s*(\d+(?:\.\d+)?)\s*%/giu, "覆盖率$1%")
    .replace(/\b(?:build|item(?:-signal)?):\d+\b/giu, "")
    .replace(/\bavgPlacementChange\s*[:=]?\s*(-?\d+(?:\.\d+)?)/giu, "近3天平均名次变化 $1")
    .replace(/[（(]\s*(?:分别)?\s*(?:见|引用|来自)?\s*(?:与|和|及|、|,|，|\s)*[)）]/gu, "")
    .replace(/([,，、；;:：])\s*([)）])/gu, "$2")
    .replace(/\s*[（(]\s*core\s*=\s*(?:true|false)\s*[)）]/giu, "")
    .replace(/(?:为\s*)?core\s*=\s*true\b/giu, "属于核心信号")
    .replace(/(?:为\s*)?core\s*=\s*false\b/giu, "属于非核心信号")
    .replace(/\brecommendationCount\b/gu, "推荐方案数")
    .replace(/\bappearanceRate\b/gu, "出现比例")
    .replace(/\bstable\s*(?:=|为)\s*(?:true|真)(?=$|[\s,，。；;）)])/giu, "被标记为稳定")
    .replace(/\bstable\s*(?:=|为)\s*(?:false|假)(?=$|[\s,，。；;）)])/giu, "被标记为不稳定")
    .replace(/\blowSample\s*(?:=|为)\s*(?:true|真)(?=$|[\s,，。；;）)])/giu, "被标记为低样本")
    .replace(/\blowSample\s*(?:=|为)\s*(?:false|假)(?=$|[\s,，。；;）)])/giu, "未标记为低样本")
    .replace(/标记为\s*unstable\b/giu, "标记为不稳定")
    .replace(/标记为\s*stable\b/giu, "标记为稳定")
    .replace(/\blowSample\b/gu, "低样本")
    .replace(/\bunstable\b/gu, "不稳定")
    .replace(/\bstable\b/gu, "稳定")
    .replace(/被标(?:记)?为\s+(稳定|不稳定|低样本)/gu, "被标记为$1");
}

function naturalizeEvidenceReferences(value, records) {
  let text = String(value ?? "");
  for (const [evidenceId, record] of records ?? []) {
    if (!record?.name || !String(evidenceId).startsWith("comp:")) continue;
    text = text.replace(new RegExp(`(?<![A-Za-z0-9_-])${escapedPattern(evidenceId)}(?![A-Za-z0-9_-])`, "gu"), record.name);
  }
  return text;
}

function readText(value, path, errors, { nullable = false, records = null } = {}) {
  if (nullable && value === null) return null;
  if (typeof value !== "string") {
    errors.push(`${path} must be a string${nullable ? " or null" : ""}`);
    return "";
  }
  const text = naturalizeEvidenceReferences(naturalizeTechnicalTerms(value), records).trim();
  if (!text) errors.push(`${path} must not be empty`);
  return text;
}

function evidenceRecords(evidence) {
  const records = new Map();
  for (const record of evidence?.structuredEvidence ?? []) {
    if (record?.evidenceId) records.set(record.evidenceId, record);
  }
  for (const record of evidence?.recommendations ?? []) {
    if (record?.evidenceId) records.set(record.evidenceId, record);
  }
  for (const record of evidence?.itemSignals ?? []) {
    if (record?.evidenceId) records.set(record.evidenceId, record);
  }
  for (const record of evidence?.itemDifferentiation?.pairSignals ?? []) {
    if (record?.evidenceId) records.set(record.evidenceId, record);
  }
  for (const record of evidence?.itemDifferentiation?.itemSignals ?? []) {
    if (record?.evidenceId) records.set(record.evidenceId, record);
  }
  for (const record of evidence?.itemMechanics ?? []) {
    if (record?.evidenceId) records.set(record.evidenceId, record);
  }
  for (const record of evidence?.unitMechanics ?? []) {
    if (record?.evidenceId) records.set(record.evidenceId, record);
  }
  for (const record of evidence?.comparison?.options ?? []) {
    if (record?.evidenceId) records.set(record.evidenceId, record);
  }
  for (const record of evidence?.semanticEvidence ?? []) {
    if (record?.evidenceId) records.set(record.evidenceId, record);
  }
  return records;
}

function allStrings(value, output = []) {
  if (typeof value === "string") output.push(value);
  else if (Array.isArray(value)) value.forEach((entry) => allStrings(entry, output));
  else if (isObject(value)) Object.values(value).forEach((entry) => allStrings(entry, output));
  return output;
}

function recordNames(record) {
  const names = [];
  const collect = (value) => {
    if (!value) return;
    if (typeof value.apiName === "string") names.push(value.apiName);
    if (typeof value.name === "string") names.push(value.name);
  };
  collect(record?.item);
  collect(record?.unit);
  collect(record);
  collect(record?.metadata);
  if (record?.metadata?.canonicalName) names.push(record.metadata.canonicalName);
  for (const alias of record?.metadata?.aliases ?? []) names.push(alias);
  for (const item of record?.items ?? []) collect(item);
  for (const item of record?.representativeItems ?? []) collect(item);
  for (const pairing of record?.commonPairings ?? []) {
    for (const item of pairing?.items ?? []) collect(item);
  }
  if (record?.compId) names.push(record.compId);
  if (record?.name) names.push(record.name);
  for (const unit of record?.units ?? []) {
    collect(unit);
    for (const item of unit?.items ?? []) collect(item);
  }
  for (const trait of record?.traits ?? []) collect(trait);
  return names.filter(Boolean);
}

function naturalEntityVariants(value) {
  const name = String(value ?? "").trim();
  if (!name) return [];
  const values = new Set([name]);
  const emblemBase = name.replace(/(?:纹章|徽章|转职|转)$/u, "").trim();
  if (emblemBase && emblemBase !== name) {
    values.add(emblemBase);
    values.add(`${emblemBase}纹章`);
    values.add(`${emblemBase}转`);
    values.add(`${emblemBase}转职`);
  }
  return [...values];
}

function catalogEntityNames(entity) {
  return [
    entity?.apiName,
    entity?.filterId,
    entity?.preferredDisplayName,
    entity?.zhName,
    entity?.displayName,
    entity?.shortName,
    ...(entity?.aliases ?? [])
  ].filter(Boolean).flatMap(naturalEntityVariants);
}

function allowedNames(evidence, records = null, catalog = null) {
  const values = new Set();
  const add = (value) => {
    if (value?.apiName) naturalEntityVariants(value.apiName).forEach((name) => values.add(name));
    if (value?.name) naturalEntityVariants(value.name).forEach((name) => values.add(name));
  };
  add(evidence?.query?.unit);
  for (const key of ["lockedItems", "excludedItems", "comparisonItems", "traits"]) {
    for (const value of evidence?.query?.[key] ?? []) add(value);
  }
  for (const record of records ?? evidenceRecords(evidence).values()) {
    for (const name of recordNames(record)) values.add(name);
  }
  for (const name of [...values]) naturalEntityVariants(name).forEach((variant) => values.add(variant));
  for (const collection of [catalog?.items, catalog?.units, catalog?.traits]) {
    for (const entity of collection ?? []) {
      const names = catalogEntityNames(entity);
      if (names.some((name) => values.has(name))) names.forEach((name) => values.add(name));
    }
  }
  return values;
}

function catalogNames(catalog) {
  const names = new Set();
  for (const collection of [catalog?.items, catalog?.units, catalog?.traits]) {
    for (const entity of collection ?? []) {
      const canonicalNames = [
        entity?.apiName,
        entity?.filterId,
        entity?.preferredDisplayName,
        entity?.zhName,
        entity?.displayName,
        entity?.shortName
      ].filter(Boolean).flatMap(naturalEntityVariants);
      canonicalNames
        .filter((name) => !GENERIC_CATALOG_ALIASES.has(name))
        .forEach((name) => names.add(name));
      (entity?.aliases ?? [])
        .filter((name) => [...String(name).trim()].length >= 3)
        .flatMap(naturalEntityVariants)
        .filter((name) => !GENERIC_CATALOG_ALIASES.has(name))
        .forEach((name) => names.add(name));
    }
  }
  return names;
}

function entityNameOccurrences(text, name) {
  const source = String(text ?? "");
  const value = String(name ?? "");
  if (!value) return [];
  const output = [];
  const asciiName = /^[A-Za-z0-9_ .'-]+$/u.test(value);
  if (asciiName) {
    const pattern = new RegExp(`(?<![A-Za-z0-9_])${escapedPattern(value)}(?![A-Za-z0-9_])`, "gu");
    for (const match of source.matchAll(pattern)) {
      output.push({ name: value, start: match.index, end: match.index + match[0].length });
    }
    return output;
  }
  let start = source.indexOf(value);
  while (start >= 0) {
    output.push({ name: value, start, end: start + value.length });
    start = source.indexOf(value, start + 1);
  }
  return output;
}

function catalogEntityMentions(text, knownCatalogNames) {
  const mentions = [...knownCatalogNames]
    .filter((name) => String(name).length >= 2)
    .flatMap((name) => entityNameOccurrences(text, name));
  return mentions
    .filter((mention) => !mentions.some((candidate) => (
      candidate.start <= mention.start
      && candidate.end >= mention.end
      && candidate.end - candidate.start > mention.end - mention.start
    )))
    .sort((left, right) => left.start - right.start || right.end - right.start - (left.end - left.start));
}

function statsFor(records) {
  return [...records].map((record) => record?.stats).filter(Boolean);
}

function collectNumericValues(value, output = new Set(), seen = new Set()) {
  if (typeof value === "number" && Number.isFinite(value)) {
    output.add(value);
    return output;
  }
  if (!value || typeof value !== "object" || seen.has(value)) return output;
  seen.add(value);
  if (Array.isArray(value)) {
    value.forEach((entry) => collectNumericValues(entry, output, seen));
  } else {
    Object.values(value).forEach((entry) => collectNumericValues(entry, output, seen));
  }
  return output;
}

function textNumericValues(value, output = new Set()) {
  for (const match of String(value ?? "").matchAll(/(?<![A-Za-z0-9_])(-?\d+(?:\.\d+)?)(?![A-Za-z0-9_])/gu)) {
    output.add(Number(match[1]));
  }
  return output;
}

function collectEntityCopyCounts(record, output) {
  const collections = [
    record?.items,
    record?.representativeItems,
    ...(record?.units ?? []).map((unit) => unit?.items),
    ...(record?.commonPairings ?? []).map((pairing) => pairing?.items)
  ];
  for (const collection of collections) {
    if (!Array.isArray(collection)) continue;
    const counts = new Map();
    for (const entity of collection) {
      const key = typeof entity === "string"
        ? entity
        : entity?.apiName ?? entity?.name ?? null;
      if (!key) continue;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const count of counts.values()) {
      if (count > 1) output.add(count);
    }
  }
  return output;
}

function comparisonPracticalPreference(evidence) {
  return evidence?.comparison?.decision?.practicalPreference
    ?? evidence?.derivedSignals?.comparison?.decision?.practicalPreference
    ?? null;
}

function allowedNumericValues(records, evidence) {
  const values = new Set();
  for (const record of records) {
    collectNumericValues(record, values);
    collectEntityCopyCounts(record, values);
    if (record?.authority === "official_static_catalog" || /description/u.test(String(record?.type ?? ""))) {
      textNumericValues(record?.text, values);
    }
  }
  collectNumericValues(evidence?.query, values);
  const days = Number(evidence?.query?.days);
  if (Number.isFinite(days) && days > 0) values.add(days * 24);
  const sampleRatio = Number(comparisonPracticalPreference(evidence)?.sampleRatio);
  const comparedCount = [...records].filter((record) => String(record?.evidenceId ?? "").startsWith("comparison:")).length;
  if (Number.isFinite(sampleRatio) && sampleRatio > 0 && comparedCount >= 2) {
    values.add(sampleRatio);
  }
  return values;
}

function stableRound(value, digits = 0) {
  const number = Number(value);
  if (!Number.isFinite(number)) return Number.NaN;
  const factor = 10 ** digits;
  const adjustment = Math.sign(number || 1) * Number.EPSILON * Math.max(1, Math.abs(number)) * 8;
  return Math.round((number + adjustment) * factor) / factor;
}

function numericRepresentations(candidate) {
  const values = new Set([Number(candidate)]);
  for (const digits of [0, 1, 2, 3, 4]) values.add(stableRound(candidate, digits));
  if (candidate >= 0 && candidate <= 1) {
    const percentage = candidate * 100;
    values.add(percentage);
    for (const digits of [0, 1, 2]) values.add(stableRound(percentage, digits));
  }
  return values;
}

function matchesAllowedNumber(value, allowed) {
  for (const candidate of allowed) {
    if ([...numericRepresentations(candidate)]
      .some((entry) => Math.abs(entry - value) <= 0.00005)) return true;
  }
  return false;
}

function decimalPlaces(value) {
  const text = String(value ?? "");
  return text.includes(".") ? text.split(".")[1].length : 0;
}

function supportsDisplayedNumber(candidate, value, digits) {
  return stableRound(candidate, digits) === value
    || Math.abs(Number(candidate) - value) <= (0.5 * (10 ** -digits)) + 0.0000001;
}

function comparisonContext(text, index = 0) {
  const source = String(text ?? "");
  const start = Math.max(0, Number(index ?? 0) - 28);
  const end = Math.min(source.length, Number(index ?? 0) + 36);
  return /(?:相差|差值|高于|低于|领先|落后|提升|下降|增加|减少|多出|少于|个百分点|\bpp\b)/iu
    .test(source.slice(start, end));
}

function pairwiseDerivedValues(records) {
  const output = new Set();
  const metricSeries = [
    ["rate", [...records].map((record) => record?.stats?.top4Rate)],
    ["rate", [...records].map((record) => record?.stats?.winRate)],
    ["rate", [...records].map((record) => record?.stats?.pickRate)],
    ["rate", [...records].map((record) => record?.appearanceRate)],
    ["rate", [...records].map((record) => record?.coverage)],
    ["number", [...records].map((record) => record?.stats?.avgPlacement)],
    ["number", [...records].map((record) => record?.stats?.games)]
  ];
  for (const [kind, rawValues] of metricSeries) {
    const values = rawValues.map(Number).filter(Number.isFinite);
    for (let left = 0; left < values.length; left += 1) {
      for (let right = left + 1; right < values.length; right += 1) {
        for (const digits of kind === "rate" ? [0, 1, 2] : [0, 1, 2, 3]) {
          const leftValue = stableRound(kind === "rate" ? values[left] * 100 : values[left], digits);
          const rightValue = stableRound(kind === "rate" ? values[right] * 100 : values[right], digits);
          output.add(stableRound(Math.abs(leftValue - rightValue), digits));
        }
      }
    }
  }
  return output;
}

function isApproximateSampleMention(text, mention) {
  const source = String(text ?? "");
  const start = Math.max(0, Number(mention.index ?? 0) - 8);
  return /(?:约|大约|大概|接近|近似|约为)\s*$/u.test(source.slice(start, Number(mention.index ?? 0)));
}

function supportsApproximateSample(value, games) {
  const text = String(Math.trunc(Math.abs(value)));
  const trailingZeros = text.match(/0+$/u)?.[0]?.length ?? 0;
  if (trailingZeros === 0) return false;
  const factor = 10 ** trailingZeros;
  return games.some((candidate) => stableRound(candidate / factor, 0) * factor === value);
}

function sampleCountMentions(text) {
  const mentions = [];
  let remaining = String(text ?? "");
  remaining = remaining.replace(/(\d+)\s*(?:场|局)(?:样本)?/gu, (full, value, offset) => {
    mentions.push({ text: full, value: Number(value), index: offset });
    return " ";
  });
  remaining = remaining.replace(/样本(?:数|量)?\s*(?:为|是|有|[:：=])?\s*(\d+)(?!\d)/gu, (full, value, offset) => {
    mentions.push({ text: full, value: Number(value), index: offset });
    return " ";
  });
  return { mentions, remaining };
}

function isQuerySampleThresholdMention(text, mention, evidence) {
  const threshold = Number(evidence?.query?.minSamples);
  if (!Number.isFinite(threshold) || mention.value !== threshold) return false;
  const start = Math.max(0, Number(mention.index ?? 0) - 12);
  const end = Math.min(String(text ?? "").length, Number(mention.index ?? 0) + mention.text.length + 12);
  return /(?:至少|最低|不少于|筛选|过滤|门槛|阈值|下限)/u.test(String(text ?? "").slice(start, end));
}

function stripSupportedDateLiterals(text, evidence) {
  let output = String(text ?? "");
  const updatedAt = String(evidence?.dataStatus?.updatedAt ?? "").trim();
  const date = updatedAt.match(/^(\d{4})-(\d{2})-(\d{2})/u);
  if (!date) return output;
  const [, year, month, day] = date;
  for (const value of [
    `${year}-${month}-${day}`,
    `${year}/${month}/${day}`,
    `${year}年${Number(month)}月${Number(day)}日`,
    `${year}年${month}月${day}日`
  ]) {
    output = output.replace(new RegExp(escapedPattern(value), "gu"), " ");
  }
  return output;
}

function stripStructuralNumbers(text) {
  return String(text ?? "")
    .replace(/(?:第|方案|选项|候选|备选|推荐|组合|套装)\s*\d+(?:\s*(?:个|项|套))?/gu, " ")
    .replace(/\d+\s*(?:种|套|项)(?=$|[\s,，。；;、])/gu, " ");
}

function containsPositiveLowSampleClaim(text) {
  const remaining = String(text ?? "")
    .replace(/(?:并非|不是|不属于|不算|非|没有|无|未标记为)\s*(?:低样本|样本(?:量)?不足|不稳定推荐)/gu, " ")
    .replace(/样本(?:量)?\s*(?:并不|不算|并非|不是)\s*不足/gu, " ")
    .replace(/(?:低|小)样本(?:波动)?\s*(?:校正|修正|调整)/gu, " ")
    .replace(/(?:校正|修正|调整|降低|避免)(?:了|过|后的)?\s*(?:低|小)样本(?:波动|影响|偏差)?/gu, " ");
  return LOW_SAMPLE_CLAIM.test(remaining);
}

function evidenceCollectionCounts(records, evidence) {
  const counts = new Set();
  const scoped = [...records].filter((record) => record?.evidenceId);
  if (scoped.length > 0) counts.add(scoped.length);
  const families = new Map();
  for (const [evidenceId] of evidenceRecords(evidence)) {
    const family = String(evidenceId).split(":", 1)[0];
    if (!["build", "item", "comparison", "comp"].includes(family)) continue;
    families.set(family, (families.get(family) ?? 0) + 1);
  }
  for (const count of families.values()) {
    if (count > 0) counts.add(count);
  }
  return counts;
}

function supportsEvidenceCollectionCount(text, index, tokenLength, value, records, evidence) {
  if (!Number.isInteger(value) || value <= 0 || !evidenceCollectionCounts(records, evidence).has(value)) return false;
  const source = String(text ?? "");
  const before = source.slice(Math.max(0, index - 10), index);
  const after = source.slice(index + tokenLength, Math.min(source.length, index + tokenLength + 18));
  const countPrefix = /(?:共|总共|共有|返回|展示|列出|其中|上述|当前|前)?\s*$/u.test(before);
  const countSuffix = /^\s*(?:个|件|项|种|套)(?:候选|装备|神器|光明(?:装|装备)|转职|纹章|阵容|方案|结果|记录|排名项)?/u.test(after);
  const rankingCount = /前\s*$/u.test(before) && /^\s*(?:名|项)/u.test(after);
  return (countPrefix && countSuffix) || rankingCount;
}

function validateGenericNumbers(text, records, evidence, path, errors) {
  let remaining = String(text ?? "")
    .replace(/\d+(?:\.\d+)?\s*%/gu, " ")
    .replace(/(?:均名|平均名次)\s*(?:为|是|[:：])?\s*\d+(?:\.\d+)?/gu, " ")
    .replace(/(?:提升|改善)(?:幅度)?\s*(?:为|是|[:：])?\s*\d+(?:\.\d+)?/gu, " ");
  remaining = sampleCountMentions(remaining).remaining;
  remaining = stripStructuralNumbers(stripSupportedDateLiterals(remaining, evidence));
  for (const name of [...records].flatMap(recordNames).filter((name) => /\d/u.test(name))) {
    remaining = remaining.replace(new RegExp(escapedPattern(name), "gu"), " ");
  }
  const allowed = allowedNumericValues(records, evidence);
  const derived = pairwiseDerivedValues(records);
  for (const match of remaining.matchAll(/(?<![A-Za-z0-9_])(-?\d+(?:\.\d+)?)(?![A-Za-z0-9_])/gu)) {
    const value = Number(match[1]);
    const supportedDerived = comparisonContext(remaining, match.index)
      && matchesAllowedNumber(value, derived);
    const supportedCollectionCount = supportsEvidenceCollectionCount(
      remaining,
      match.index,
      match[0].length,
      value,
      records,
      evidence
    );
    if (!matchesAllowedNumber(value, allowed) && !supportedDerived && !supportedCollectionCount) {
      errors.push(`${path} contains unsupported number: ${match[0]}`);
    }
  }
}

function validateNumbers(text, records, evidence, path, errors) {
  const stats = statsFor(records);
  const semanticRates = [...records].flatMap((record) => (
    record?.authority === "official_static_catalog" || /description/u.test(String(record?.type ?? ""))
      ? [...String(record?.text ?? "").matchAll(/(\d+(?:\.\d+)?)\s*%/gu)].map((match) => Number(match[1]))
      : []
  ));
  const rates = stats.flatMap((entry) => [entry.top4Rate, entry.winRate, entry.pickRate])
    .concat([...records].flatMap((record) => [record?.appearanceRate, record?.coverage]))
    .filter(Number.isFinite)
    .map((value) => value * 100)
    .concat(semanticRates);
  const games = stats.map((entry) => Number(entry.games))
    .concat([...records].flatMap((record) => [
      ...(record?.commonPairings ?? []).map((pairing) => Number(pairing?.games)),
      ...(record?.copyCounts ?? []).map((copy) => Number(copy?.games))
    ]))
    .filter(Number.isFinite);
  const placements = stats.map((entry) => Number(entry.avgPlacement)).filter(Number.isFinite);
  const improvements = [...records]
    .map((record) => Number(record?.trend?.placementImprovement))
    .filter(Number.isFinite);

  for (const match of text.matchAll(/(\d+(?:\.\d+)?)\s*%/gu)) {
    const value = Number(match[1]);
    const digits = decimalPlaces(match[1]);
    const metric = percentageMetricFromText(text, value, match.index);
    const metricRates = metric
      ? [...records].map((record) => recordMetricValue(record, metric))
        .filter(Number.isFinite)
        .map((candidate) => candidate * 100)
      : rates;
    const supportedDirect = metricRates.some((allowed) => supportsDisplayedNumber(allowed, value, digits));
    const supportedDerived = comparisonContext(text, match.index)
      && matchesAllowedNumber(value, pairwiseDerivedValues(records));
    const supported = supportedDirect || supportedDerived;
    if (!supported) {
      errors.push(`${path} contains unsupported percentage: ${match[0]}`);
    }
  }
  for (const mention of sampleCountMentions(text).mentions) {
    const approximate = isApproximateSampleMention(text, mention)
      && supportsApproximateSample(mention.value, games);
    if (!games.includes(mention.value)
      && !approximate
      && !isQuerySampleThresholdMention(text, mention, evidence)) {
      errors.push(`${path} contains unsupported sample count: ${mention.text}`);
    }
  }
  for (const match of text.matchAll(/(?:均名|平均名次)\s*(?:为|是|[:：])?\s*(\d+(?:\.\d+)?)/gu)) {
    const value = Number(match[1]);
    const digits = decimalPlaces(match[1]);
    if (!placements.some((allowed) => supportsDisplayedNumber(allowed, value, digits))) {
      errors.push(`${path} contains unsupported average placement: ${match[0]}`);
    }
  }
  for (const match of text.matchAll(/(?:提升|改善)(?:幅度)?\s*(?:为|是|[:：])?\s*(\d+(?:\.\d+)?)/gu)) {
    const value = Number(match[1]);
    if (!improvements.some((allowed) => Math.abs(Number(allowed.toFixed(4)) - value) <= 0.00005)) {
      errors.push(`${path} contains unsupported trend improvement: ${match[0]}`);
    }
  }
  validateGenericNumbers(text, records, evidence, path, errors);
}

function validateNames(text, names, knownCatalogNames, path, errors) {
  for (const match of text.matchAll(API_NAME)) {
    if (!names.has(match[0])) errors.push(`${path} contains an API name absent from evidence: ${match[0]}`);
  }
  for (const mention of catalogEntityMentions(text, knownCatalogNames)) {
    if (!names.has(mention.name)) {
      errors.push(`${path} contains a catalog entity absent from evidence: ${mention.name}`);
    }
  }
  for (const match of text.matchAll(QUOTED_ENTITY)) {
    const quoted = match[1];
    const parts = quoted.split(/\s*(?:\+|＋|、|\/|和|与)\s*/u).filter(Boolean);
    const supportedCompound = parts.length > 1 && parts.every((part) => names.has(part));
    if (!names.has(quoted) && !supportedCompound) {
      errors.push(`${path} contains a quoted entity absent from evidence: ${quoted}`);
    }
  }
}

function primaryRecordNames(record) {
  return [
    record?.item?.apiName,
    record?.item?.name,
    record?.compId,
    record?.name
  ].filter(Boolean).map(String);
}

function maxEvidenceIdsForEvidence(evidence) {
  const intent = evidence?.request?.requestedIntent ?? evidence?.request?.intent;
  return EQUIPMENT_CONCLUSION_INTENTS.has(intent)
    ? EQUIPMENT_ENTRY_EVIDENCE_LIMIT
    : DEFAULT_ENTRY_EVIDENCE_LIMIT;
}

function inferEvidenceIds(entry, records, maxEvidenceIds = DEFAULT_ENTRY_EVIDENCE_LIMIT) {
  const explicitIds = Array.isArray(entry?.evidenceIds)
    ? [...new Set(entry.evidenceIds.map(String))]
    : [];
  if (explicitIds.length > maxEvidenceIds) {
    return { ids: explicitIds, inferred: false, explicitCount: explicitIds.length };
  }
  const ids = [...explicitIds];
  const text = String(entry?.text ?? "");
  for (const [id, record] of records) {
    if (ids.length >= maxEvidenceIds) break;
    const explicitlyReferenced = new RegExp(`(?<![A-Za-z0-9_-])${escapedPattern(id)}(?![A-Za-z0-9_-])`, "u").test(text);
    const candidateNamed = !["item_core_signal", "official_item_mechanics"].includes(record?.kind)
      && primaryRecordNames(record)
      .some((name) => name.length >= 2 && text.includes(name));
    if ((explicitlyReferenced || candidateNamed) && !ids.includes(id)) ids.push(id);
  }
  return { ids, inferred: explicitIds.length === 0, explicitCount: explicitIds.length };
}

function expandEvidenceLineage(ids, records) {
  const expanded = [];
  const seen = new Set();
  const add = (id) => {
    if (seen.has(id) || !records.has(id)) return;
    seen.add(id);
    const record = records.get(id);
    expanded.push(record);
    if (record?.kind === "item_core_signal" || record?.kind === "locked_condition_signal") {
      for (const buildId of record.buildEvidenceIds ?? []) add(String(buildId));
    }
    if (record?.kind === "item_differentiation_signal") {
      for (const pairId of record.pairEvidenceIds ?? []) add(String(pairId));
    }
  };
  ids.forEach(add);
  return expanded;
}

function escapedPattern(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function describesItemAsCore(text, item) {
  return [item?.apiName, item?.name].filter(Boolean).some((name) => {
    const escaped = escapedPattern(name);
    return new RegExp(
      `(?:${escaped}[^。；！？\\n]{0,20}核心(?:装备|装|选择|趋势|倾向|单件)|核心(?:装备|装|选择|趋势|倾向|单件)(?:方面[，,]?|(?:主要)?(?:集中在|是|为|包括|包含|有)|[:：])?\\s*${escaped})`,
      "u"
    ).test(text);
  });
}

function validateCoreClaim(text, records, evidence, path, errors) {
  if (!CORE_CLAIM.test(text)) return;
  const intent = evidence?.request?.requestedIntent ?? evidence?.request?.intent;
  if (["unit_item_rankings", "unit_emblem_rankings"].includes(intent)) {
    return;
  }
  const allSignals = evidence?.itemSignals ?? [];
  const scopedSignals = [...records].filter((record) => record?.kind === "item_core_signal");
  const entryScoped = /^(?:reasons|alternatives)\[/u.test(path);
  const namedGlobalCoreSignal = allSignals.some((signal) => (
    signal.core === true && describesItemAsCore(text, signal.item)
  ));
  const hasLinkedCoreSignal = scopedSignals.some((signal) => signal.core === true);
  if (!(entryScoped ? hasLinkedCoreSignal || namedGlobalCoreSignal : allSignals.some((signal) => signal.core === true))) {
    errors.push(`${path} contains a core-item claim without a linked core signal`);
  }
  for (const signal of allSignals) {
    if (signal.core !== true && describesItemAsCore(text, signal.item)) {
      errors.push(`${path} describes a non-core item as core: ${signal.item?.name ?? signal.item?.apiName}`);
    }
  }
}

function itemNamedInText(text, item) {
  return [item?.apiName, item?.name].filter(Boolean).some((name) => String(text).includes(String(name)));
}

function containsTargetUnitRoleClaim(text, evidence) {
  if (!ROLE_CLAIM.test(text)) return false;
  if (/(?:官方)?定位/u.test(text)) return true;
  const unit = evidence?.query?.unit;
  return [unit?.apiName, unit?.name]
    .filter(Boolean)
    .some((name) => String(text).includes(String(name)));
}

function isOfficialItemMechanicsRecordForItem(record, item) {
  const official = record?.kind === "official_item_mechanics"
    || record?.authority === "official_static_catalog"
    || /official|tencent/u.test(String(record?.source ?? ""));
  return official && recordNames(record).some((name) => (
    name === item?.apiName || name === item?.name
  ));
}

function officialItemMechanicsEvidenceIdsForText(text, evidence) {
  if (!ITEM_MECHANISM_CLAIM.test(String(text ?? ""))) return [];
  const records = evidenceRecords(evidence);
  const evidenceIds = [];
  for (const signal of evidence?.itemSignals ?? []) {
    if (!itemNamedInText(text, signal.item)) continue;
    for (const [evidenceId, record] of records) {
      if (isOfficialItemMechanicsRecordForItem(record, signal.item)
        && !evidenceIds.includes(evidenceId)) {
        evidenceIds.push(evidenceId);
      }
    }
  }
  return evidenceIds;
}

function describesLockedAsDecision(text, item) {
  const names = [item?.apiName, item?.name].filter(Boolean).map(escapedPattern);
  return names.some((name) => new RegExp(
    `(?:(?:核心装备|优先保证|候选装备|候选项|差异来源|区分度最高)(?:是|为|包括|包含|[:：])?\\s*${name}|${name}(?:是|为|应作为|作为|属于).{0,8}(?:核心|优先保证|候选|差异来源|区分度最高))`,
    "u"
  ).test(text));
}

function describesItemAsCompletionPriority(text, item) {
  const names = [item?.apiName, item?.name].filter(Boolean).map(escapedPattern);
  return names.some((name) => new RegExp(
    `(?:(?:优先考虑|建议优先(?:选择)?|优先选择|补装倾向(?!不明确)(?:是|为)?|补装首选).{0,10}${name}|${name}.{0,10}(?:应优先|优先补|优先考虑|补装首选))`,
    "u"
  ).test(text));
}

function validateEquipmentBoundaries(text, records, evidence, path, errors) {
  const intent = evidence?.request?.requestedIntent ?? evidence?.request?.intent;
  if (!EQUIPMENT_CONCLUSION_INTENTS.has(intent)) return;
  if (FORBIDDEN_EQUIPMENT_SCOPE.test(text)) {
    errors.push(`${path} contains forbidden equipment-planning or trait reasoning`);
  }

  for (const lockedItem of evidence?.query?.lockedItems ?? []) {
    if (describesLockedAsDecision(text, lockedItem)) {
      errors.push(`${path} describes a locked item as core, priority, candidate, or differentiator: ${lockedItem.name ?? lockedItem.apiName}`);
    }
  }

  if (PRIORITY_CLAIM.test(text)) {
    const keySignals = (evidence?.itemDifferentiation?.itemSignals ?? [])
      .filter((signal) => signal?.keyDifferentiator === true);
    const linkedKeySignals = [...records].filter((record) => (
      record?.kind === "item_differentiation_signal" && record?.keyDifferentiator === true
    ));
    const keyNamed = keySignals.some((signal) => itemNamedInText(text, signal.item));
    if (!keyNamed || (/^(?:reasons|alternatives)\[/u.test(path) && linkedKeySignals.length === 0)) {
      errors.push(`${path} contains a priority claim without a linked key differentiator`);
    }
  }

  if (ITEM_MECHANISM_CLAIM.test(text)) {
    const mentionedVisibleItems = (evidence?.itemSignals ?? [])
      .filter((signal) => itemNamedInText(text, signal.item));
    for (const signal of mentionedVisibleItems) {
      const supportsItem = (record) => isOfficialItemMechanicsRecordForItem(record, signal.item);
      const available = [...evidenceRecords(evidence).values()].some(supportsItem);
      const linked = [...records].some(supportsItem);
      if (!available || (/^(?:reasons|alternatives)\[/u.test(path) && !linked)) {
        errors.push(`${path} contains an item-mechanism claim without linked official item mechanics`);
      }
    }
  }

  if (containsTargetUnitRoleClaim(text, evidence)) {
    const hasOfficialRole = [...records].some((record) => record?.kind === "official_unit_mechanics");
    if (!hasOfficialRole) {
      errors.push(`${path} contains a role claim without linked official unit mechanics`);
    }
  }
}

function validateTextFacts(text, records, evidence, catalog, path, errors) {
  if (ABSOLUTE_OR_CAUSAL.test(text)) errors.push(`${path} contains an absolute or causal claim`);
  validateCoreClaim(text, records, evidence, path, errors);
  validateEquipmentBoundaries(text, records, evidence, path, errors);
  const names = allowedNames(evidence, records, catalog);
  validateNames(text, names, catalogNames(catalog), path, errors);
  validateNumbers(text, records, evidence, path, errors);
}

function readEntries(value, path, maxEntries, records, evidence, catalog, errors, contract = null) {
  if (!Array.isArray(value)) {
    errors.push(`${path} must be an array`);
    return [];
  }
  if (value.length > maxEntries) errors.push(`${path} contains more than ${maxEntries} entries`);
  return value.slice(0, maxEntries).map((entry, index) => {
    const entryPath = `${path}[${index}]`;
    if (!isObject(entry)) {
      errors.push(`${entryPath} must be an object`);
      return null;
    }
    unknownKeys(entry, ENTRY_KEYS, entryPath, errors);
    const dimension = entry.dimension === undefined && !contract ? null : String(entry.dimension ?? "").trim();
    if (contract && !dimension) errors.push(`${entryPath}.dimension is required`);
    const maxEvidenceIds = maxEvidenceIdsForEvidence(evidence);
    const resolvedIds = inferEvidenceIds(entry, records, maxEvidenceIds);
    if (!Array.isArray(entry.evidenceIds)
      || resolvedIds.ids.length === 0
      || resolvedIds.explicitCount > maxEvidenceIds) {
      errors.push(`${entryPath}.evidenceIds must contain 1 to ${maxEvidenceIds} entries`);
    }
    const ids = resolvedIds.ids.slice(0, maxEvidenceIds);
    for (const id of ids) {
      if (!records.has(id)) errors.push(`${entryPath}.evidenceIds contains unknown evidence: ${id}`);
    }
    const text = readText(entry.text, `${entryPath}.text`, errors, { records });
    const validationRecords = expandEvidenceLineage(ids, records);
    validateTextFacts(text, validationRecords, evidence, catalog, `${entryPath}.text`, errors);
    return { ...(dimension ? { dimension } : {}), evidenceIds: ids, text };
  }).filter(Boolean);
}

function readStringArray(value, path, errors) {
  if (!Array.isArray(value)) {
    errors.push(`${path} must be an array`);
    return [];
  }
  const output = [];
  for (const entry of value) {
    if (typeof entry !== "string" || !entry.trim()) errors.push(`${path} must contain non-empty strings`);
    else if (!output.includes(entry.trim())) output.push(entry.trim());
  }
  return output;
}

function recordMetric(record, key) {
  return record?.stats?.[key]
    ?? record?.details?.metrics?.[key]
    ?? record?.details?.[key]
    ?? null;
}

function recordMatchesRequirement(record, requirement, evidence) {
  const id = String(record?.evidenceId ?? "");
  if (requirement === "visible_builds") {
    if (id.startsWith("build:")) return true;
    if (record?.kind !== "item_core_signal") return false;
    const buildIds = Array.isArray(record.buildEvidenceIds) ? record.buildEvidenceIds.map(String) : [];
    const records = evidenceRecords(evidence);
    return buildIds.length > 0 && buildIds.every((buildId) => buildId.startsWith("build:") && records.has(buildId));
  }
  if (requirement === "visible_items" || requirement === "visible_emblems") return id.startsWith("item:");
  if (requirement === "visible_comps" || requirement === "visible_trends") return id.startsWith("comp:");
  if (requirement === "comparison_options" || requirement === "exclusive_samples") {
    const optionCount = [...evidenceRecords(evidence).keys()].filter((evidenceId) => evidenceId.startsWith("comparison:")).length;
    return optionCount >= 2 && id.startsWith("comparison:");
  }
  if (requirement === "winner") return id.startsWith("comparison:");
  if (requirement === "target_item") {
    const target = evidence?.questionContract?.targets?.items?.[0] ?? evidence?.query?.performanceItem?.apiName;
    return Boolean(target && (record?.item?.apiName === target || record?.apiName === target));
  }
  if (requirement === "target_comp") {
    const targets = new Set(evidence?.questionContract?.targets?.comps ?? []);
    return targets.has(record?.compId) || targets.has(record?.name) || record?.type === "metatft_fact";
  }
  if (requirement === "metatft_fact") return record?.type === "metatft_fact" || record?.authority === "primary_statistics";
  if (requirement === "historical_fact" || requirement === "historicalComparison") return record?.type === "historical_fact";
  if (requirement === "official_patch" || requirement === "officialPatch") return record?.type === "official_patch" || record?.authority === "official_patch";
  if (requirement === "sample_status") return record?.lowSample !== undefined || Number.isFinite(Number(recordMetric(record, "games")));
  if (requirement === "lockedItems") {
    return (evidence?.query?.lockedItems ?? []).length > 0
      && (id.startsWith("build:") || record?.kind === "locked_condition_signal");
  }
  if (requirement === "coverage") return Number.isFinite(Number(record?.coverage));
  if (requirement === "placementImprovement") return Number.isFinite(Number(record?.trend?.placementImprovement));
  if (requirement === "trendScore") return Number.isFinite(Number(record?.trend?.emergenceScore));
  return Number.isFinite(Number(recordMetric(record, requirement)));
}

function validateQuestionContractBinding(rawValue, entries, evidence, errors) {
  const contract = evidence?.questionContract;
  if (!contract) return { addressedDimensions: [], missingDimensions: [], missingEvidence: [] };
  if (rawValue.contractId !== contract.contractId) errors.push("contract_id_mismatch: output.contractId does not match Question Contract");
  const allowed = new Set(contract.allowedAnswerDimensions ?? contract.requiredAnswerDimensions ?? []);
  const required = new Set(contract.requiredAnswerDimensions ?? []);
  const addressedDimensions = readStringArray(rawValue.addressedDimensions, "addressedDimensions", errors);
  const missingDimensions = readStringArray(rawValue.missingDimensions, "missingDimensions", errors);
  const missingEvidence = Array.isArray(rawValue.missingEvidence) ? rawValue.missingEvidence.map((entry, index) => {
    if (!isObject(entry)) {
      errors.push(`missingEvidence[${index}] must be an object`);
      return null;
    }
    unknownKeys(entry, new Set(["dimension", "requiredEvidence"]), `missingEvidence[${index}]`, errors);
    const dimension = String(entry.dimension ?? "").trim();
    if (!dimension) errors.push(`missingEvidence[${index}].dimension is required`);
    const requiredEvidence = readStringArray(entry.requiredEvidence, `missingEvidence[${index}].requiredEvidence`, errors);
    return { dimension, requiredEvidence };
  }).filter(Boolean) : (errors.push("missingEvidence must be an array"), []);

  for (const dimension of [...addressedDimensions, ...missingDimensions, ...entries.map((entry) => entry.dimension).filter(Boolean)]) {
    if (!allowed.has(dimension)) errors.push(`unsupported_answer_dimension: ${dimension}`);
  }
  const entryDimensions = new Set(entries.map((entry) => entry.dimension).filter(Boolean));
  for (const dimension of addressedDimensions) {
    if (!entryDimensions.has(dimension)) errors.push(`missing_answer_dimension: ${dimension} has no structured content`);
  }
  for (const entry of entries) {
    if (!entry.dimension || !allowed.has(entry.dimension)) continue;
    const requirements = contract.requiredEvidence?.[entry.dimension] ?? [];
    const linked = entry.evidenceIds.map((id) => evidenceRecords(evidence).get(id)).filter(Boolean);
    const missing = requirements.filter((requirement) => !linked.some((record) => recordMatchesRequirement(record, requirement, evidence)));
    if (missing.length) errors.push(`dimension_without_evidence: ${entry.dimension} missing ${missing.join(",")}`);
    if (/historical|history/u.test(entry.dimension) && !linked.some((record) => recordMatchesRequirement(record, "historical_fact", evidence))) {
      errors.push(`current_fact_used_as_history: ${entry.dimension}`);
    }
  }
  const allRequired = [...required];
  if (rawValue.status === "ok") {
    for (const dimension of allRequired) {
      if (!addressedDimensions.includes(dimension)) errors.push(`missing_answer_dimension: ${dimension}`);
    }
    if (missingDimensions.length || missingEvidence.length) errors.push("status ok cannot declare missing dimensions or evidence");
  } else if (rawValue.status === "insufficient_evidence") {
    for (const dimension of allRequired) {
      if (!addressedDimensions.includes(dimension) && !missingDimensions.includes(dimension)) {
        errors.push(`missing_answer_dimension: ${dimension} must be addressed or declared missing`);
      }
    }
    for (const dimension of missingDimensions) {
      const declaration = missingEvidence.find((entry) => entry.dimension === dimension);
      if (!declaration) errors.push(`dimension_without_evidence: missingEvidence declaration required for ${dimension}`);
      const expected = contract.requiredEvidence?.[dimension] ?? [];
      if (declaration && expected.some((requirement) => !declaration.requiredEvidence.includes(requirement))) {
        errors.push(`dimension_without_evidence: incomplete missingEvidence declaration for ${dimension}`);
      }
      const availableRecords = [...evidenceRecords(evidence).values()];
      if (expected.length > 0 && expected.every((requirement) => availableRecords.some((record) => recordMatchesRequirement(record, requirement, evidence)))) {
        errors.push(`dimension_without_evidence: ${dimension} declared missing despite available evidence`);
      }
    }
    if (missingDimensions.length === 0) errors.push("insufficient_evidence requires missingDimensions");
  }
  return { addressedDimensions, missingDimensions, missingEvidence };
}

function validateQuestionFocus(entries, combined, evidence, errors) {
  const questionType = evidence?.questionContract?.questionType;
  const specId = evidence?.conclusionSpec?.id;
  if (["popularity_drop", "contested"].includes(questionType)) {
    const focusText = entries.filter((entry) => entry.dimension === "current_popularity" || entry.dimension === "contest_level")
      .map((entry) => entry.text).join(" ");
    if (focusText && !/(?:热度|登场|选择率|使用率|玩|同行|竞争)/u.test(focusText)) {
      errors.push("question_focus_mismatch: popularity question was answered as strength");
    }
  }
  if (specId === "unit_item_rankings.item_performance" && /(?:完整|整套|三件套).{0,8}(?:出装|装备|推荐)|(?:出装|三件套).{0,8}(?:完整|整套|推荐)/u.test(combined)) {
    errors.push("question_focus_mismatch: item performance was answered as a full build recommendation");
  }
}

const GENERIC_MECHANIC_BIGRAMS = new Set([
  "装备", "效果", "提供", "获得", "增加", "提升", "降低", "造成", "可以", "使其"
]);

function normalizedMechanicComparisonText(value, item) {
  let text = String(value ?? "").toLowerCase();
  for (const name of [item?.apiName, item?.name].filter(Boolean)) {
    text = text.replaceAll(String(name).toLowerCase(), "");
  }
  return text.replace(/[^\p{L}\p{N}%]+/gu, "");
}

function characterNgrams(value, size) {
  const characters = [...String(value ?? "")];
  const grams = new Set();
  for (let index = 0; index <= characters.length - size; index += 1) {
    grams.add(characters.slice(index, index + size).join(""));
  }
  return grams;
}

function hasOfficialMechanicContentOverlap(text, record, item) {
  const outputText = normalizedMechanicComparisonText(text, item);
  const officialText = normalizedMechanicComparisonText(
    record?.officialEffect ?? record?.text,
    item
  );
  if (!outputText || !officialText) return false;

  const outputFourGrams = characterNgrams(outputText, 4);
  if ([...characterNgrams(officialText, 4)].some((gram) => (
    /\p{L}/u.test(gram) && outputFourGrams.has(gram)
  ))) {
    return true;
  }

  const outputBigrams = characterNgrams(outputText, 2);
  const sharedSpecificBigrams = [...characterNgrams(officialText, 2)]
    .filter((gram) => (
      /\p{L}/u.test(gram)
      && !GENERIC_MECHANIC_BIGRAMS.has(gram)
      && outputBigrams.has(gram)
    ));
  return sharedSpecificBigrams.length >= 2;
}

function itemEffectTextSegments(text, item) {
  return String(text ?? "")
    .split(/[。！？；;\n]+/u)
    .map((segment) => segment.trim())
    .filter((segment) => segment && itemNamedInText(segment, item));
}

function entryExplainsOfficialItemEffect(entry, item, evidence) {
  if (!entry || !itemNamedInText(entry.text, item)) return false;
  const records = evidenceRecords(evidence);
  const relevantText = itemEffectTextSegments(entry.text, item).join(" ");
  return (entry.evidenceIds ?? [])
    .map((evidenceId) => records.get(evidenceId))
    .some((record) => (
      isOfficialItemMechanicsRecordForItem(record, item)
      && hasOfficialMechanicContentOverlap(relevantText, record, item)
  ));
}

function conciseOfficialItemEffect(record) {
  const itemName = String(record?.item?.name ?? "").trim();
  let effect = String(record?.officialEffect ?? record?.text ?? "")
    .replace(/\s+/gu, " ")
    .trim();
  if (itemName && effect.startsWith(`${itemName}：`)) {
    effect = effect.slice(itemName.length + 1).trim();
  }
  if (!effect) return "";

  const mechanicClause = effect
    .split(/[;；]/u)
    .map((clause) => clause.trim())
    .find((clause) => clause && !/^\+\s*\d/u.test(clause));
  if (mechanicClause) effect = mechanicClause;

  const clauses = effect.match(/[^。！？；;\n]+[。！？；;]?/gu) ?? [effect];
  let compact = "";
  for (const clause of clauses) {
    const next = `${compact}${clause}`.trim();
    if (compact && next.length > 180) break;
    compact = next;
    if (compact.length >= 80) break;
  }
  return compact || effect.slice(0, 180);
}

function validateRequiredEquipmentEffectCoverage(entries, evidence, errors) {
  if (!evidence?.questionContract) return;
  const intent = evidence?.request?.requestedIntent ?? evidence?.request?.intent;
  if (!EQUIPMENT_CONCLUSION_INTENTS.has(intent)) return;

  const availableMechanicItems = (evidence?.itemMechanics ?? []).map((record) => record.item);
  const hasOfficialMechanics = (item) => availableMechanicItems.some((availableItem) => (
    availableItem?.apiName === item?.apiName || availableItem?.name === item?.name
  ));
  const requireEffect = (signal, dimensions, label) => {
    if (!signal?.item || !hasOfficialMechanics(signal.item)) return;
    const matchingEntries = entries.filter((entry) => dimensions.includes(entry.dimension));
    if (!matchingEntries.some((entry) => entryExplainsOfficialItemEffect(entry, signal.item, evidence))) {
      errors.push(`${dimensions.join("/")} must discuss the official item effect for ${label}: ${signal.item.name ?? signal.item.apiName}`);
    }
  };

  for (const signal of evidence?.itemSignals ?? []) {
    if (signal.core === true) {
      requireEffect(signal, ["core_item_tendency"], "core item");
      continue;
    }
    if (signal.exclusionReason === "user_locked") continue;
    const dimensions = intent === "unit_build_completion"
      ? ["completion_options", "locked_item_compatibility"]
      : ["build_performance"];
    requireEffect(signal, dimensions, "candidate item");
  }
}

function repairRequiredEquipmentEffectCoverage(value, validation, evidence, records, maxEvidenceIds, repairs) {
  const entries = [
    ...(value?.reasons ?? []),
    ...(value?.alternatives ?? [])
  ];
  let changed = false;
  for (const issue of validation?.issues ?? []) {
    const match = String(issue.message).match(
      /^([a-z_]+(?:\/[a-z_]+)*) must discuss the official item effect for (?:core|candidate) item: (.+)$/u
    );
    if (!match) continue;
    const dimensions = match[1].split("/");
    const itemName = match[2].trim();
    const mechanic = (evidence?.itemMechanics ?? []).find((record) => (
      record?.item?.name === itemName || record?.item?.apiName === itemName
    ));
    const signal = (evidence?.itemSignals ?? []).find((record) => (
      record?.item?.name === itemName || record?.item?.apiName === itemName
    ));
    const entry = entries.find((candidate) => dimensions.includes(candidate?.dimension));
    const effect = conciseOfficialItemEffect(mechanic);
    if (!entry || !mechanic?.evidenceId || !effect) continue;

    const alreadyCoreClaimed = String(entry.text ?? "")
      .split(/[。！？；;\n]/u)
      .some((segment) => itemNamedInText(segment, mechanic.item) && CORE_CLAIM.test(segment));
    const itemLabel = /core item/u.test(issue.message) && !alreadyCoreClaimed
      ? `${mechanic.item.name}也是当前前三套的核心倾向，其官方效果为`
      : `${mechanic.item.name}的官方效果为`;
    entry.text = `${String(entry.text ?? "").replace(/[。；;\s]+$/u, "")}；${itemLabel}：${effect}`;
    entry.evidenceIds = Array.isArray(entry.evidenceIds) ? [...entry.evidenceIds] : [];
    for (const evidenceId of [signal?.evidenceId, mechanic.evidenceId].filter(Boolean)) {
      if (!entry.evidenceIds.includes(evidenceId)) entry.evidenceIds.push(evidenceId);
    }
    if (entry.evidenceIds.length > maxEvidenceIds) {
      const normalized = normalizeEntryEvidenceIds(entry, records, evidence);
      entry.evidenceIds = normalized.includes(mechanic.evidenceId)
        ? normalized
        : [...normalized.slice(0, Math.max(0, maxEvidenceIds - 1)), mechanic.evidenceId];
    }
    repairs.push({
      path: issue.path,
      evidenceId: mechanic.evidenceId,
      signalEvidenceId: signal?.evidenceId ?? null,
      item: mechanic.item.name,
      kind: "required_item_effect"
    });
    changed = true;
  }
  return changed;
}

function pathFromError(message) {
  const match = String(message).match(/^([A-Za-z][A-Za-z0-9_.\[\]-]*)\s/u);
  return match?.[1] ?? "output";
}

function categoryForError(message) {
  const value = String(message);
  for (const category of [
    "contract_id_mismatch", "missing_answer_dimension", "unsupported_answer_dimension",
    "dimension_without_evidence", "wrong_target", "current_fact_used_as_history",
    "unsupported_causal_claim", "question_focus_mismatch"
  ]) {
    if (value.startsWith(`${category}:`)) return category;
  }
  if (/unsupported (?:number|percentage|sample count|average placement|trend improvement)/u.test(value)) return "unsupported_number";
  if (/catalog entity absent|quoted entity absent/u.test(value)) return "wrong_target";
  if (/entity absent|API name absent|unknown evidence/u.test(value)) return "unsupported_entity";
  if (/omits displayed evidence/u.test(value)) return "missing_coverage";
  if (/risk notice|freshness risk/u.test(value)) return "missing_risk_notice";
  if (/absolute or causal/u.test(value)) return "unsupported_causal_claim";
  if (/core-item claim|non-core item|locked item|locked condition|priority claim|item-mechanism claim|role claim|forbidden equipment-planning|build-completion conclusion|cannot claim a winner|must note that metrics are close|practical preference must recommend|stable evidence cannot|must discuss/u.test(value)) return "analysis_boundary";
  return "format_error";
}

function idsFromError(message) {
  const values = String(message).match(/(?:build|item|item-signal|comparison|comp):\d+/gu) ?? [];
  return [...new Set(values)];
}

function allowedNumbers(evidence) {
  const values = new Set();
  for (const record of evidenceRecords(evidence).values()) {
    collectNumericValues(record, values);
    if (record?.authority === "official_static_catalog" || /description/u.test(String(record?.type ?? ""))) {
      textNumericValues(record?.text, values);
    }
    for (const value of Object.values(record?.stats ?? {})) {
      if (Number.isFinite(Number(value))) values.add(Number(value));
    }
    for (const value of [record?.coverage, record?.appearanceRate, record?.trend?.placementImprovement, record?.trend?.emergenceScore]) {
      if (Number.isFinite(Number(value))) values.add(Number(value));
    }
  }
  return [...values].sort((left, right) => left - right);
}

function issueEvidenceScope(message, evidence, output) {
  const records = evidenceRecords(evidence);
  const match = String(message).match(/^(reasons|alternatives)\[(\d+)\]/u);
  if (!match) {
    return {
      evidenceIds: [...records.keys()],
      records: [...records.values()]
    };
  }
  const entry = output?.[match[1]]?.[Number(match[2])];
  if (!entry) return { evidenceIds: [], records: [] };
  const maxEvidenceIds = maxEvidenceIdsForEvidence(evidence);
  const resolved = inferEvidenceIds(entry, records, maxEvidenceIds);
  const evidenceIds = resolved.ids.slice(0, maxEvidenceIds).filter((id) => records.has(id));
  return {
    evidenceIds,
    records: evidenceIds.map((id) => records.get(id))
  };
}

function allowedFeedbackNumbers(records, evidence) {
  const values = new Set(allowedNumericValues(records, evidence));
  for (const value of [...values]) {
    if (value >= 0 && value <= 1) {
      values.add(stableRound(value * 100, 0));
      values.add(stableRound(value * 100, 1));
      values.add(stableRound(value * 100, 2));
    }
  }
  return [...values].sort((left, right) => left - right);
}

function validationOutputText(output, path) {
  const entryMatch = String(path).match(/^(reasons|alternatives)\[(\d+)\]\.text$/u);
  if (entryMatch) return String(output?.[entryMatch[1]]?.[Number(entryMatch[2])]?.text ?? "");
  return typeof output?.[path] === "string" ? output[path] : "";
}

function rawRecordPercentageValues(record, metric = null) {
  if (metric) {
    const value = recordMetricValue(record, metric);
    return Number.isFinite(value) ? [value * 100] : [];
  }
  const values = [
    record?.stats?.top4Rate,
    record?.stats?.winRate,
    record?.stats?.pickRate,
    record?.appearanceRate,
    record?.coverage
  ].filter(Number.isFinite).map((value) => value * 100);
  if (record?.authority === "official_static_catalog" || /description/u.test(String(record?.type ?? ""))) {
    for (const match of String(record?.text ?? "").matchAll(/(\d+(?:\.\d+)?)\s*%/gu)) {
      values.push(Number(match[1]));
    }
  }
  return values;
}

function allowedPercentageFeedbackValues(message, text, records) {
  const token = validationErrorNumberToken(message);
  const value = token === null ? null : Number(token);
  const digits = decimalPlaces(token ?? "");
  const metric = Number.isFinite(value) ? percentageMetricFromText(text, value) : null;
  const values = new Set(
    [...records]
      .flatMap((record) => rawRecordPercentageValues(record, metric))
      .filter(Number.isFinite)
      .map((candidate) => stableRound(candidate, digits))
  );
  return [...values].sort((left, right) => left - right);
}

function allowedPlacementFeedbackValues(message, records) {
  const digits = decimalPlaces(validationErrorNumberToken(message) ?? "");
  return [...new Set([...records]
    .map((record) => Number(record?.stats?.avgPlacement))
    .filter(Number.isFinite)
    .map((value) => stableRound(value, digits)))]
    .sort((left, right) => left - right);
}

function allowedTrendFeedbackValues(records) {
  return [...new Set([...records]
    .map((record) => Number(record?.trend?.placementImprovement))
    .filter(Number.isFinite)
    .map((value) => Number(value.toFixed(4))))]
    .sort((left, right) => left - right);
}

function allowedSampleCounts(records) {
  return [...new Set([...records].flatMap((record) => [
    Number(record?.stats?.games),
    ...(record?.commonPairings ?? []).map((pairing) => Number(pairing?.games)),
    ...(record?.copyCounts ?? []).map((copy) => Number(copy?.games))
  ]).filter(Number.isFinite))].sort((left, right) => left - right);
}

function validationErrorNumberToken(message) {
  const detail = String(message).split(":").slice(1).join(":");
  const match = detail.match(/-?\d+(?:\.\d+)?/u);
  return match?.[0] ?? null;
}

function validationErrorNumber(message) {
  const token = validationErrorNumberToken(message);
  return token === null ? null : Number(token);
}

function recordPercentageValues(record) {
  const stats = record?.stats ?? {};
  const values = [stats.top4Rate, stats.winRate, stats.pickRate, record?.appearanceRate, record?.coverage]
    .filter(Number.isFinite)
    .flatMap((value) => [0, 1, 2].map((digits) => stableRound(value * 100, digits)));
  if (record?.authority === "official_static_catalog" || /description/u.test(String(record?.type ?? ""))) {
    for (const match of String(record?.text ?? "").matchAll(/(\d+(?:\.\d+)?)\s*%/gu)) {
      values.push(Number(match[1]));
    }
  }
  return values;
}

function recordSupportsValidationNumber(record, message, value) {
  if (!Number.isFinite(value)) return false;
  if (/unsupported percentage/u.test(message)) {
    const digits = decimalPlaces(validationErrorNumberToken(message) ?? value);
    return rawRecordPercentageValues(record).some((candidate) => supportsDisplayedNumber(candidate, value, digits));
  }
  if (/unsupported sample count/u.test(message)) {
    return allowedSampleCounts([record]).includes(value);
  }
  if (/unsupported average placement/u.test(message)) {
    const placement = Number(record?.stats?.avgPlacement);
    const digits = decimalPlaces(validationErrorNumberToken(message) ?? value);
    return Number.isFinite(placement) && supportsDisplayedNumber(placement, value, digits);
  }
  if (/unsupported trend improvement/u.test(message)) {
    const improvement = Number(record?.trend?.placementImprovement);
    return Number.isFinite(improvement) && Math.abs(Number(improvement.toFixed(4)) - value) <= 0.00005;
  }
  const allowed = new Set();
  collectNumericValues(record, allowed);
  collectEntityCopyCounts(record, allowed);
  if (record?.authority === "official_static_catalog" || /description/u.test(String(record?.type ?? ""))) {
    textNumericValues(record?.text, allowed);
  }
  return matchesAllowedNumber(value, allowed);
}

function missingEvidenceForUnsupportedNumber(message, evidence, linkedEvidenceIds) {
  const value = validationErrorNumber(message);
  if (!Number.isFinite(value)) return [];
  const linked = new Set(linkedEvidenceIds);
  const remainingSlots = Math.max(0, maxEvidenceIdsForEvidence(evidence) - linked.size);
  if (remainingSlots === 0) return [];
  return [...evidenceRecords(evidence)]
    .filter(([evidenceId, record]) => !linked.has(evidenceId) && recordSupportsValidationNumber(record, message, value))
    .map(([evidenceId]) => evidenceId)
    .slice(0, remainingSlots);
}

function validationErrorEntity(message) {
  const match = String(message).match(/entity absent from evidence:\s*([^；\n]+?)(?:；|$)/u);
  return match?.[1]?.trim() || null;
}

function recordSupportsValidationEntity(record, entityName, catalog) {
  if (!entityName) return false;
  const names = new Set(recordNames(record).flatMap(naturalEntityVariants));
  for (const collection of [catalog?.items, catalog?.units, catalog?.traits]) {
    for (const entity of collection ?? []) {
      const aliases = catalogEntityNames(entity);
      if (aliases.some((name) => names.has(name))) aliases.forEach((name) => names.add(name));
    }
  }
  return names.has(entityName);
}

function citationEvidenceFamily(evidenceId) {
  const prefix = String(evidenceId ?? "").split(":", 1)[0];
  return prefix === "item-signal" ? "build" : prefix;
}

function citationFamilyMatches(evidenceId, linkedEvidenceIds) {
  const linkedFamilies = new Set(linkedEvidenceIds.map(citationEvidenceFamily).filter(Boolean));
  return linkedFamilies.size === 1 && linkedFamilies.has(citationEvidenceFamily(evidenceId));
}

function entityRepairEvidenceIds(message, evidence, linkedEvidenceIds, catalog) {
  const entityName = validationErrorEntity(message);
  if (!entityName) return [];
  const linked = new Set(linkedEvidenceIds);
  const records = evidenceRecords(evidence);
  const candidates = new Set();
  for (const [evidenceId, record] of records) {
    if (linked.has(evidenceId)
      || !citationFamilyMatches(evidenceId, linkedEvidenceIds)
      || !recordSupportsValidationEntity(record, entityName, catalog)) continue;
    if (record?.kind === "item_core_signal" && (record.buildEvidenceIds ?? []).length > 0) {
      const lineageIds = record.buildEvidenceIds.map(String)
        .filter((buildId) => !linked.has(buildId)
          && records.has(buildId)
          && recordSupportsValidationEntity(records.get(buildId), entityName, catalog));
      if (lineageIds.length > 0) lineageIds.forEach((buildId) => candidates.add(buildId));
      else candidates.add(evidenceId);
    } else {
      candidates.add(evidenceId);
    }
  }
  return [...candidates];
}

const PERCENTAGE_METRICS = [
  { key: "top4Rate", pattern: /前四率/u },
  { key: "winRate", pattern: /(?:登顶率|吃鸡率|胜率)/u },
  { key: "pickRate", pattern: /(?:登场率|选择率|使用率)/u },
  { key: "appearanceRate", pattern: /出现率/u },
  { key: "coverage", pattern: /覆盖率/u }
];

function percentageMetricFromText(text, value, targetIndex = null) {
  const source = String(text ?? "");
  const allNumberMatches = [...source.matchAll(/(\d+(?:\.\d+)?)\s*%/gu)];
  const numberMatches = allNumberMatches
    .filter((match) => Math.abs(Number(match[1]) - value) <= 0.051
      && (targetIndex === null || match.index === targetIndex));
  const allLabels = PERCENTAGE_METRICS.flatMap((metric) => (
    [...source.matchAll(new RegExp(metric.pattern.source, "gu"))]
      .map((match) => ({ key: metric.key, index: match.index }))
  )).sort((left, right) => left.index - right.index);
  const inferred = new Set();
  for (const numberMatch of numberMatches) {
    const numberIndex = allNumberMatches.findIndex((match) => match.index === numberMatch.index);
    if (/分别/u.test(source) && allLabels.length === allNumberMatches.length && allLabels[numberIndex]) {
      inferred.add(allLabels[numberIndex].key);
      continue;
    }
    let nearest = null;
    for (const labelMatch of allLabels) {
        if (labelMatch.index <= numberMatch.index) {
          const between = source.slice(labelMatch.index, numberMatch.index);
          if (/[。；;！？!?]/u.test(between)) continue;
          if (!nearest || labelMatch.index > nearest.index) nearest = labelMatch;
          continue;
        }
        const numberEnd = numberMatch.index + numberMatch[0].length;
        const between = source.slice(numberEnd, labelMatch.index);
        if (/^[\s的为是:：]*$/u.test(between)
          && (!nearest || labelMatch.index - numberEnd < numberMatch.index - nearest.index)) {
          nearest = labelMatch;
        }
    }
    if (nearest) inferred.add(nearest.key);
  }
  return inferred.size === 1 ? [...inferred][0] : null;
}

function recordMetricValue(record, metric) {
  const value = metric === "appearanceRate" || metric === "coverage"
    ? record?.[metric]
    : record?.stats?.[metric];
  return value === null || value === undefined || value === "" ? Number.NaN : Number(value);
}

function numberRepairMatches(message, text, evidence, linkedEvidenceIds) {
  const value = validationErrorNumber(message);
  if (!Number.isFinite(value)) return [];
  const linked = new Set(linkedEvidenceIds);
  const matches = [];
  if (/unsupported percentage/u.test(message)) {
    const metric = percentageMetricFromText(text, value);
    if (!metric) return [];
    const digits = decimalPlaces(validationErrorNumberToken(message) ?? value);
    for (const [evidenceId, record] of evidenceRecords(evidence)) {
      if (linked.has(evidenceId) || !citationFamilyMatches(evidenceId, linkedEvidenceIds)) continue;
      const candidate = recordMetricValue(record, metric);
      if (Number.isFinite(candidate) && supportsDisplayedNumber(candidate * 100, value, digits)) {
        matches.push({ evidenceId, metric });
      }
    }
    return matches;
  }
  if (/unsupported sample count/u.test(message)) {
    for (const [evidenceId, record] of evidenceRecords(evidence)) {
      if (!linked.has(evidenceId)
        && citationFamilyMatches(evidenceId, linkedEvidenceIds)
        && Number(record?.stats?.games) === value) {
        matches.push({ evidenceId, metric: "games" });
      }
    }
    return matches;
  }
  if (/unsupported average placement/u.test(message)) {
    const digits = decimalPlaces(validationErrorNumberToken(message) ?? value);
    for (const [evidenceId, record] of evidenceRecords(evidence)) {
      const candidate = Number(record?.stats?.avgPlacement);
      if (!linked.has(evidenceId)
        && citationFamilyMatches(evidenceId, linkedEvidenceIds)
        && Number.isFinite(candidate)
        && supportsDisplayedNumber(candidate, value, digits)) {
        matches.push({ evidenceId, metric: "avgPlacement" });
      }
    }
  }
  return matches;
}

export function findConclusionCitationCandidates(issue, text, evidence, options = {}) {
  const message = String(issue?.message ?? issue ?? "");
  const linkedEvidenceIds = issue?.linkedEvidenceIds ?? [];
  if (/entity absent from evidence/u.test(message)) {
    return entityRepairEvidenceIds(message, evidence, linkedEvidenceIds, options.catalog)
      .map((evidenceId) => ({ evidenceId, kind: "entity" }));
  }
  if (/unsupported (?:percentage|sample count|average placement)/u.test(message)) {
    return numberRepairMatches(message, text, evidence, linkedEvidenceIds)
      .map((match) => ({ ...match, kind: "number" }));
  }
  return [];
}

export function classifyConclusionValidationErrors(errors, evidence, options = {}) {
  return [...new Set((errors ?? []).map(String))].map((message) => {
    const category = categoryForError(message);
    const scope = issueEvidenceScope(message, evidence, options.output);
    const issue = {
      category,
      path: pathFromError(message),
      message,
      missingEvidenceIds: category === "missing_coverage" ? idsFromError(message) : [],
      allowedValues: [],
      linkedEvidenceIds: scope.evidenceIds
    };
    if (category === "unsupported_number") {
      issue.missingEvidenceIds = missingEvidenceForUnsupportedNumber(message, evidence, scope.evidenceIds);
      const scopedRecords = scope.records.length > 0 ? scope.records : [...evidenceRecords(evidence).values()];
      const outputText = validationOutputText(options.output, issue.path);
      issue.allowedValues = /unsupported sample count/u.test(message)
        ? allowedSampleCounts(scopedRecords)
        : /unsupported percentage/u.test(message)
          ? allowedPercentageFeedbackValues(message, outputText, scopedRecords)
          : /unsupported average placement/u.test(message)
            ? allowedPlacementFeedbackValues(message, scopedRecords)
            : /unsupported trend improvement/u.test(message)
              ? allowedTrendFeedbackValues(scopedRecords)
              : scope.records.length > 0
                ? allowedFeedbackNumbers(scope.records, evidence)
                : allowedNumbers(evidence);
      if (issue.missingEvidenceIds.length > 0) {
        issue.message = `${message}；该数值可由 ${issue.missingEvidenceIds.join(", ")} 支持。请在本条 evidenceIds 中补充实际使用的对应证据，或删除该数值及相关比较。`;
      }
    }
    if (category === "unsupported_entity" || category === "wrong_target") {
      const remainingSlots = Math.max(0, maxEvidenceIdsForEvidence(evidence) - scope.evidenceIds.length);
      issue.missingEvidenceIds = entityRepairEvidenceIds(
        message,
        evidence,
        scope.evidenceIds,
        options.catalog
      ).slice(0, remainingSlots);
      if (issue.missingEvidenceIds.length > 0) {
        issue.message = `${message}；该实体可由 ${issue.missingEvidenceIds.join(", ")} 支持。请在本条 evidenceIds 中补充实际使用的对应证据，或删除该实体。`;
      }
    }
    if (category === "unsupported_entity") {
      issue.allowedValues = [...allowedNames(
        evidence,
        scope.records.length > 0 ? scope.records : null,
        options.catalog
      )].sort().slice(0, 120);
    }
    return issue;
  });
}

export function createConclusionValidationFeedback(validation, evidence, options = {}) {
  const maxErrors = Math.max(1, Number(options.maxErrors ?? 8));
  const issues = validation?.issues ?? classifyConclusionValidationErrors(validation?.errors ?? [], evidence, options);
  return {
    schemaVersion: CONCLUSION_VALIDATION_FEEDBACK_SCHEMA_VERSION,
    valid: false,
    errors: issues.slice(0, maxErrors)
  };
}

function citationEntryAtPath(value, path) {
  const match = String(path).match(/^(reasons|alternatives)\[(\d+)\]\.text$/u);
  return match ? value?.[match[1]]?.[Number(match[2])] : null;
}

function evidenceRelevanceScore(evidenceId, record, text, evidence) {
  const source = String(text ?? "");
  let score = 0;
  if (new RegExp(`(?<![A-Za-z0-9_-])${escapedPattern(evidenceId)}(?![A-Za-z0-9_-])`, "u").test(source)) {
    score += 12;
  }
  if (recordNames(record).some((name) => name.length >= 2 && source.includes(name))) score += 8;
  for (const match of source.matchAll(/(\d+(?:\.\d+)?)\s*%/gu)) {
    const value = Number(match[1]);
    const digits = decimalPlaces(match[1]);
    if (recordPercentageValues(record).some((candidate) => supportsDisplayedNumber(candidate, value, digits))) {
      score += 5;
    }
  }
  for (const mention of sampleCountMentions(source).mentions) {
    const games = allowedSampleCounts([record]);
    if (games.includes(mention.value)
      || (isApproximateSampleMention(source, mention) && supportsApproximateSample(mention.value, games))) {
      score += 5;
    }
  }
  for (const match of source.matchAll(/(?:均名|平均名次)\s*(?:为|是|[:：])?\s*(\d+(?:\.\d+)?)/gu)) {
    const placement = Number(record?.stats?.avgPlacement);
    if (Number.isFinite(placement)
      && supportsDisplayedNumber(placement, Number(match[1]), decimalPlaces(match[1]))) {
      score += 5;
    }
  }
  if (evidence?.itemRankingContext?.directAnalysisEvidenceIds?.includes(evidenceId)
    || evidence?.compRankingContext?.directAnalysisEvidenceIds?.includes(evidenceId)) {
    score += 2;
  }
  return score;
}

function normalizeEntryEvidenceIds(entry, records, evidence) {
  if (!Array.isArray(entry?.evidenceIds)) return null;
  const original = [...new Set(entry.evidenceIds.map(String))].filter((id) => records.has(id));
  const maxEvidenceIds = maxEvidenceIdsForEvidence(evidence);
  if (original.length <= maxEvidenceIds) return original;
  return original
    .map((evidenceId, index) => ({
      evidenceId,
      index,
      score: evidenceRelevanceScore(evidenceId, records.get(evidenceId), entry.text, evidence)
    }))
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .slice(0, maxEvidenceIds)
    .sort((left, right) => left.index - right.index)
    .map((entry) => entry.evidenceId);
}

export function repairConclusionCitations(rawValue, evidence, options = {}) {
  const initialValidation = options.validation
    ?? validateConclusionOutput(rawValue, evidence, options);
  if (initialValidation.valid || !isObject(rawValue)) {
    return { changed: false, value: rawValue, validation: initialValidation, repairs: [] };
  }

  const value = structuredClone(rawValue);
  const repairs = [];
  const records = evidenceRecords(evidence);
  for (const collectionName of ["reasons", "alternatives"]) {
    for (let index = 0; index < (value?.[collectionName]?.length ?? 0); index += 1) {
      const entry = value[collectionName][index];
      const normalized = normalizeEntryEvidenceIds(entry, records, evidence);
      if (!normalized || normalized.length === entry.evidenceIds.length) continue;
      entry.evidenceIds = normalized;
      repairs.push({
        path: `${collectionName}[${index}].evidenceIds`,
        kind: "evidence_scope",
        evidenceIds: normalized
      });
    }
  }
  let workingValidation = repairs.length > 0
    ? validateConclusionOutput(value, evidence, options)
    : initialValidation;
  const maxEvidenceIds = maxEvidenceIdsForEvidence(evidence);
  const evidenceOrder = new Map([...records.keys()].map((id, index) => [id, index]));
  for (const issue of workingValidation.issues ?? []) {
    if (!/item-mechanism claim without linked official item mechanics/u.test(issue.message)) continue;
    const entry = citationEntryAtPath(value, issue.path);
    if (!entry || !Array.isArray(entry.evidenceIds)) continue;
    const addedEvidenceIds = [];
    for (const evidenceId of officialItemMechanicsEvidenceIdsForText(entry.text, evidence)) {
      if (entry.evidenceIds.includes(evidenceId)) continue;
      entry.evidenceIds.push(evidenceId);
      if (entry.evidenceIds.length > maxEvidenceIds) {
        entry.evidenceIds = normalizeEntryEvidenceIds(entry, records, evidence);
      }
      if (!entry.evidenceIds.includes(evidenceId)) continue;
      addedEvidenceIds.push(evidenceId);
    }
    if (addedEvidenceIds.length === 0) continue;
    entry.evidenceIds.sort((left, right) => (
      (evidenceOrder.get(left) ?? Number.MAX_SAFE_INTEGER)
      - (evidenceOrder.get(right) ?? Number.MAX_SAFE_INTEGER)
    ));
    repairs.push({
      path: issue.path,
      evidenceIds: addedEvidenceIds,
      kind: "item_mechanics"
    });
  }
  if (repairs.some((repair) => repair.kind === "item_mechanics")) {
    workingValidation = validateConclusionOutput(value, evidence, options);
  }
  if (repairRequiredEquipmentEffectCoverage(
    value,
    workingValidation,
    evidence,
    records,
    maxEvidenceIds,
    repairs
  )) {
    workingValidation = validateConclusionOutput(value, evidence, options);
  }
  for (const issue of workingValidation.issues ?? []) {
    if (!["unsupported_number", "unsupported_entity", "wrong_target"].includes(issue.category)) continue;
    const entry = citationEntryAtPath(value, issue.path);
    if (!entry || !Array.isArray(entry.evidenceIds)) continue;
    const candidates = findConclusionCitationCandidates(issue, entry.text, evidence, options);
    if (candidates.length !== 1) continue;
    const evidenceId = candidates[0].evidenceId;
    if (entry.evidenceIds.includes(evidenceId) || entry.evidenceIds.length >= maxEvidenceIds) continue;
    entry.evidenceIds.push(evidenceId);
    entry.evidenceIds.sort((left, right) => (
      (evidenceOrder.get(left) ?? Number.MAX_SAFE_INTEGER)
      - (evidenceOrder.get(right) ?? Number.MAX_SAFE_INTEGER)
    ));
    repairs.push({ path: issue.path, evidenceId, kind: candidates[0].kind, metric: candidates[0].metric ?? null });
    workingValidation = validateConclusionOutput(value, evidence, options);
  }

  if (repairs.length === 0) {
    return { changed: false, value: rawValue, validation: initialValidation, repairs };
  }
  const validation = validateConclusionOutput(value, evidence, options);
  return { changed: true, value, validation, repairs };
}

export function validateConclusionOutput(rawValue, evidence, options = {}) {
  const errors = [];
  if (!isObject(rawValue)) {
    const objectErrors = ["conclusion output must be an object"];
    return {
      valid: false,
      errors: objectErrors,
      issues: classifyConclusionValidationErrors(objectErrors, evidence, options),
      value: null
    };
  }
  const contract = evidence?.questionContract ?? options.questionContract ?? null;
  unknownKeys(rawValue, ROOT_KEYS, "output", errors);
  const expectedSchemaVersion = contract ? CONCLUSION_SCHEMA_VERSION : LEGACY_CONCLUSION_SCHEMA_VERSION;
  if (rawValue.schemaVersion !== expectedSchemaVersion) errors.push(`schemaVersion must be ${expectedSchemaVersion}`);
  if (rawValue.status !== "ok" && rawValue.status !== "insufficient_evidence") {
    errors.push("status must be ok or insufficient_evidence");
  }

  const records = evidenceRecords(evidence);
  const headline = readText(rawValue.headline, "headline", errors, { records });
  const summary = readText(rawValue.summary, "summary", errors, { records });
  const reasons = readEntries(rawValue.reasons, "reasons", 8, records, evidence, options.catalog, errors, contract);
  const alternatives = readEntries(rawValue.alternatives, "alternatives", 6, records, evidence, options.catalog, errors, contract);
  const nextAction = readText(rawValue.nextAction, "nextAction", errors, { records });
  const riskNotice = readText(rawValue.riskNotice, "riskNotice", errors, { nullable: true, records });

  const globalRecords = [...records.values()];
  for (const [path, text] of [["headline", headline], ["summary", summary], ["nextAction", nextAction], ["riskNotice", riskNotice ?? ""]]) {
    validateTextFacts(text, globalRecords, evidence, options.catalog, path, errors);
  }
  const combined = [headline, summary, nextAction, riskNotice, ...reasons.map((entry) => entry.text), ...alternatives.map((entry) => entry.text)].filter(Boolean).join("\n");
  const contractFields = validateQuestionContractBinding(rawValue, [...reasons, ...alternatives], evidence, errors);
  validateQuestionFocus([...reasons, ...alternatives], combined, evidence, errors);
  validateRequiredEquipmentEffectCoverage([...reasons, ...alternatives], evidence, errors);
  const requestedIntent = evidence?.request?.requestedIntent ?? evidence?.request?.intent;
  if (rawValue.status === "ok" && requestedIntent === "unit_build_completion") {
    const lockedItems = evidence?.query?.lockedItems ?? [];
    if (lockedItems.length > 0 && (
      !/(?:已携带|已锁定|查询条件|前置条件)/u.test(combined)
      || lockedItems.some((item) => !itemNamedInText(combined, item))
    )) {
      errors.push("locked condition must be displayed separately in a build-completion conclusion");
    }
    const keySignals = (evidence?.itemDifferentiation?.itemSignals ?? [])
      .filter((signal) => signal?.keyDifferentiator === true);
    if (keySignals.length === 0) {
      if (!combined.includes("补装倾向不明确")) {
        errors.push("build-completion conclusion without a key differentiator must state 补装倾向不明确");
      }
      const forcedPriority = (evidence?.itemDifferentiation?.itemSignals ?? [])
        .find((signal) => describesItemAsCompletionPriority(combined, signal?.item));
      if (forcedPriority) {
        errors.push(`build-completion conclusion forces an item priority without a key differentiator: ${forcedPriority.item?.name ?? forcedPriority.item?.apiName}`);
      }
    }
  }
  if (rawValue.status === "ok" && evidence?.generationRules?.mustAnalyzeRepresentativeItemRankings) {
    const referencedIds = new Set([...reasons, ...alternatives].flatMap((entry) => entry.evidenceIds));
    const requiredIds = evidence?.itemRankingContext?.directAnalysisEvidenceIds ?? [];
    const missing = requiredIds.map((evidenceId) => records.get(evidenceId)).filter((record) => {
      if (!record) return false;
      if (referencedIds.has(record.evidenceId)) return false;
      return ![record?.item?.name, record?.item?.apiName]
        .filter(Boolean)
        .some((name) => combined.includes(name));
    });
    if (missing.length > 0) {
      errors.push(`item-ranking conclusion omits representative evidence: ${missing.map((record) => record.evidenceId).join(", ")}`);
    }
  }
  if (rawValue.status === "ok" && evidence?.generationRules?.mustAnalyzeDisplayedCompRankings) {
    const referencedIds = new Set([...reasons, ...alternatives].flatMap((entry) => entry.evidenceIds));
    const requiredIds = evidence?.compRankingContext?.directAnalysisEvidenceIds ?? [];
    const missing = requiredIds.filter((evidenceId) => !referencedIds.has(evidenceId));
    if (missing.length > 0) {
      errors.push(`comp-ranking conclusion omits displayed evidence: ${missing.join(",")}`);
    }
  }
  if (evidence?.generationRules?.mustMentionLowSample
    && !containsPositiveLowSampleClaim(combined)
    && !/(?:仅供参考|不稳定)/u.test(combined)) {
    errors.push("low-sample evidence requires a risk notice");
  }
  if (!evidence?.generationRules?.mustMentionLowSample && containsPositiveLowSampleClaim(combined)) {
    errors.push("stable evidence cannot be described as low-sample");
  }
  if (evidence?.generationRules?.mustMentionStaleData && !/(?:过期|时效|非最新|旧缓存)/u.test(combined)) {
    errors.push("stale evidence requires a freshness risk notice");
  }
  if (evidence?.generationRules?.mustAvoidWinnerClaim && WINNER_CLAIM.test(combined)) {
    errors.push("unresolved comparison cannot claim a winner");
  }
  if (evidence?.generationRules?.mustAcknowledgeCloseMetrics) {
    if (!/(?:接近|相近|差距(?:较|很)?小|差距不大|小幅|微弱|小优|平替|都能用|均可|未达(?:到)?实质)/u.test(combined)) {
      errors.push("close comparison with practical preference must note that metrics are close");
    }
    const pref = comparisonPracticalPreference(evidence);
    const prefName = String(pref?.itemName ?? "").trim();
    const leadText = [headline, summary].filter(Boolean).join("\n");
    const indecisiveLead = /(?:无法稳定判定|无法判定(?:谁更强|哪件更优|优劣)?|不能判定|暂不判断胜者|不强行选边)/u.test(leadText);
    const statesPracticalLean = /(?:优先|首选|倾向|更推荐|推荐|小优)/u.test(headline)
      && (!prefName || headline.includes(prefName));
    if (indecisiveLead || !statesPracticalLean) {
      errors.push(`close comparison with practical preference must recommend ${prefName || "the preferred option"} in headline instead of claiming unable to determine`);
    }
  }
  if (evidence?.generationRules?.mustUseStandardizedTrendImprovement) {
    if (!/(?:提升|改善)/u.test(combined)) errors.push("comp-trend conclusion must discuss standardized placement improvement");
    if (!/(?:登场|热度|使用基础|使用率)/u.test(combined)) errors.push("comp-trend conclusion must discuss pick-rate foundation");
  }

  const value = {
    schemaVersion: expectedSchemaVersion,
    ...(contract ? {
      contractId: rawValue.contractId,
      addressedDimensions: contractFields.addressedDimensions,
      missingDimensions: contractFields.missingDimensions,
      missingEvidence: contractFields.missingEvidence
    } : {}),
    status: rawValue.status,
    headline,
    summary,
    reasons,
    alternatives,
    nextAction,
    riskNotice
  };
  return {
    valid: errors.length === 0,
    errors,
    issues: classifyConclusionValidationErrors(errors, evidence, { ...options, output: rawValue }),
    value: errors.length === 0 ? value : null
  };
}

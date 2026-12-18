import { createHash } from "node:crypto";
import { parseDays, parseItemCount, parseMinSamples, parseRankFilter, parseStarLevels } from "../core/query-parser.js";
import { akaliForm, akaliSelection, currentSelectionText } from "../react/entity-confirmation.js";

const SINGLE_UNIT_EQUIPMENT_TYPES = new Set([
  "unit_build_rankings",
  "unit_best_3_items",
  "unit_item_rankings",
  "unit_emblem_rankings",
  "unit_build_completion",
  "unit_item_comparison"
]);

const EQUIPMENT_TYPES = new Set(["unit_builds", "unit_builds_batch", "unit_builds_batch_results", "unit_best_3_items", "unit_build_rankings", "unit_item_rankings", "unit_emblem_rankings", "unit_build_completion", "unit_item_comparison"]);
const COMPOSITION_TYPES = new Set(["comps_rankings", "comps_analysis", "comp_rankings", "comp_analysis", "composition_rankings"]);
const SESSION_EVIDENCE_TTL_MS = 7 * 86400_000;
const MAX_SESSION_EVIDENCE_ENTRIES = 8;
const MAX_SESSION_EVIDENCE_BYTES = 64_000;
const METRIC_FIELDS = { 均名: ["avg"], 平均名次: ["avg"], 前四率: ["top4"], 登顶率: ["win"], 吃鸡率: ["win"] };
const EQUIPMENT_ASSESSMENT = /^(?:那|所以)?(?:为什么|为啥|怎么)(?:会|说|觉得)?(?<item>[\p{Script=Han}]{0,14}?)(?:表现)?(?:比较|这么|那么|很|偏|不太)?(?:弱|差|强|好)[呢啊吗？?。]*$/u;
const CORE_BUILD_FOLLOW_UP = /^(?:那|那么|所以|它|他|她)(?:它|他|她)?(?:的)?(?:有(?:什么|哪些)|要出什么|推荐的)?(?:核心装备|核心装|核心三件套)(?:是什么|有哪些|怎么出)?[呢啊？?。]*$/u;
// Match a judgement about a quoted result. An additional entity, filter or
// refresh request must go through normal query planning.
const METRIC_JUDGEMENT = /^(?:(?:刚才|上面)的?)?\s*(?:(?<label>均名|平均名次|前四率|登顶率|吃鸡率)\s*)?(?<number>\d{1,3}(?:\.\d{1,2})?)(?<percent>[%％]?)\s*[,，]?\s*(?:其实|感觉|看起来)?(?:是不是|算不算|算是|已经|也)?(?:有点|太|很|挺|比较|偏|还|不)?(?:差|弱|低|高|强|不错|好)(?:了|的)?(?:吧|吗|啊|么)?[？?！!。]*$/u;
const EXPLANATION_FOLLOW_UP = /(?:通俗(?:地|的)?(?:解释|讲|说)|简单(?:地|的)?(?:解释|讲|说)|解释一下|讲明白|说人话|什么意思|没看懂|看不懂|再(?:解释|讲|说|概括|总结)(?:一下)?|重新(?:解释|讲|说)(?:一下)?|in plain (?:language|terms)|explain (?:that|it|again)|what does (?:that|it) mean)/iu;
const CURRENT_DATA_REQUEST = /(?:当前|现在|目前|最新|实时|今天|今日|本周|最近|这版本|胜率|前四率|登顶率|平均名次|选择率|出场率|样本数|场次|排名|排行|最优|最好|最高|最强|推荐|current|latest|today|recent|win\s*rate|top\s*4|pick\s*rate|ranking|best)/iu;
const DATA_PROVENANCE_FOLLOW_UP = /(?:从哪(?:里|儿)?来的|哪(?:里|儿)来的|(?:数据|样本|对局|统计|口径|结果).{0,6}(?:来源|怎么来的|怎么统计|怎么算|出处)|来源是什么|where\s+do(?:es)?\s+(?:the\s+)?(?:data|samples?|stats?|numbers?)\s+come\s+from|(?:data|sample)\s+source)/iu;
const PROVENANCE_DISQUALIFYING_REQUEST = /(?:当前|现在|目前|最新|实时|今天|今日|排名|排行|最优|最好|最高|最强|推荐|换成|改成|调整为|查一下|帮我查|current|latest|today|ranking|best|recommend)/iu;
const list = (value) => Array.isArray(value) ? value : [];
const unitId = (value) => typeof value === "string" ? value : value?.apiName ?? value?.characterId;

function deliveredEntries(result) {
  const ids = new Set([...(result.evidenceIds ?? []), ...(result.cardEvidenceIds ?? [])]);
  return list(result.evidence).filter(entry => entry.temporalStatus !== "historical"
    && entry.metadata?.temporalStatus !== "historical"
    && (result.compositionCardScope !== true || ids.has(entry.evidenceId)));
}

function usable(result) {
  return result && result.ok !== false && !result.clarification?.blocking
    && (!result.status || ["completed", "completed_with_warning", "ok", "success", "available"].includes(result.status))
    && !["insufficient_evidence", "ask_user"].includes(result.terminationReason);
}

// This is presentation progress only. Historical responses never enter the
// Evidence Ledger and cannot support current statistical claims.
export function unitResultCoverage(result, apiName) {
  const covered = { equipment: false, composition: false, video: false };
  if (!usable(result)) return covered;
  const entries = Array.isArray(result.evidence)
    ? deliveredEntries(result)
    : [{ toolName: result.type, value: result }];
  for (const entry of entries) {
    const value = entry.value;
    if (!usable(value)) continue;
    const type = entry.toolName ?? value.type;
    if (EQUIPMENT_TYPES.has(type)) {
      const options = [value, ...list(value.results), ...list(value.units)];
      covered.equipment ||= options.some((option) =>
        usable(option) && [unitId(option.unit), option.apiName, option.query?.unit].includes(apiName)
        && (list(option.cards).length > 0 || list(option.builds).length > 0 || list(option.buildOptions).length > 0 || list(option.itemRankings).length > 0
          || list(option.comparison?.entries).some((row) => Number(row.stats?.games ?? row.games) > 0)));
    }
    if (COMPOSITION_TYPES.has(type) && !["ambiguous", "not_found"].includes(value.resolution?.status)
      && !["ambiguous", "not_found"].includes(value.analysis?.resolution?.status)) {
      const comps = [...list(value.results), ...Object.values(value.rankings ?? {}).flatMap(list), ...list(value.references)];
      covered.composition ||= comps.some((comp) => [...list(comp.units), ...list(comp.members)].some((unit) => unitId(unit) === apiName));
    }
    if (type === "strategy_video_search") {
      covered.video ||= [unitId(value.unit), value.query?.unit].includes(apiName)
        && list(value.results ?? value.videos).length > 0;
    }
  }
  return covered;
}

// Tracks fine-grained equipment sub-facets (ordinary 3-item builds, artifacts,
// emblems, radiant items) for contextual follow-up deduplication only.
export function unitEquipmentFacetCoverage(result, apiName) {
  const facets = { ordinary: false, artifact: false, radiant: false, emblem: false };
  if (!usable(result)) return facets;
  const entries = Array.isArray(result.evidence)
    ? deliveredEntries(result)
    : [{ toolName: result.type, value: result }];
  for (const entry of entries) {
    const value = entry.value;
    if (!usable(value)) continue;
    const type = entry.toolName ?? value.type;
    if (!EQUIPMENT_TYPES.has(type)) continue;
    const options = [value, ...list(value.results), ...list(value.units)];
    for (const option of options) {
      if (!usable(option) || ![unitId(option.unit), option.apiName, option.query?.unit].includes(apiName)) continue;
      const hasRows = list(option.cards).length > 0
        || list(option.builds).length > 0
        || list(option.buildOptions).length > 0
        || list(option.itemRankings).length > 0
        || list(option.comparison?.entries).some((row) => Number(row.stats?.games ?? row.games) > 0);
      if (!hasRows) continue;
      const optionType = option.type ?? type;
      const categories = new Set(list(option.query?.itemCategories).map((c) => String(c).toLowerCase()));
      const policy = String(option.query?.itemPolicy ?? "").toLowerCase();
      const hasArtifactRows = list(option.itemRankings).some((row) => String(row.category ?? "").toLowerCase() === "artifact");
      const hasRadiantRows = list(option.itemRankings).some((row) => String(row.category ?? "").toLowerCase() === "radiant");
      const hasEmblemRows = list(option.itemRankings).some((row) => String(row.category ?? "").toLowerCase() === "emblem");

      const isArtifact = categories.has("artifact") || policy === "include_artifact" || (optionType === "unit_item_rankings" && hasArtifactRows && categories.size === 0);
      const isRadiant = categories.has("radiant") || policy === "include_radiant" || (optionType === "unit_item_rankings" && hasRadiantRows && categories.size === 0);
      const isEmblem = optionType === "unit_emblem_rankings" || categories.has("emblem") || policy === "include_emblem" || (optionType === "unit_item_rankings" && hasEmblemRows && categories.size === 0);

      if (isArtifact) facets.artifact = true;
      if (isRadiant) facets.radiant = true;
      if (isEmblem) facets.emblem = true;
      if (!isArtifact && !isRadiant && !isEmblem) {
        facets.ordinary = true;
      } else if (list(option.cards).length > 0 || list(option.builds).length > 0 || list(option.buildOptions).length > 0) {
        if (policy === "ordinary_only" || !categories.size) facets.ordinary = true;
      }
    }
  }
  return facets;
}

export function singleEquipmentResultSubject(result) {
  if (!usable(result)) return null;
  const subjects = new Map();
  for (const entry of deliveredEntries(result)) {
    if (entry.temporalStatus === "historical" || entry.toolName !== "unit_builds" || !usable(entry.value)) continue;
    const value = entry.value;
    const apiName = unitId(value.unit) ?? value.query?.unit;
    const name = value.unit?.name ?? value.unit?.zhName ?? value.query?.unitName;
    if (apiName && name && unitResultCoverage({ evidence: [entry] }, apiName).equipment) {
      subjects.set(apiName, { entityType: "unit", apiName, name });
    }
  }
  return subjects.size === 1 ? [...subjects.values()][0] : null;
}

export async function loadFollowUpHistory(request, runtime, scope) {
  const records = await loadFollowUpRecords(request, runtime, scope);
  return records.map((record) => record.response);
}

async function loadFollowUpRecords(request, runtime, scope, now = Date.now()) {
  if (request.startNewTask || !runtime.cacheStore?.getQueryEvent) return [];
  const records = await Promise.all((request.historyQueryIds ?? []).map(async (id) => {
    try { return await runtime.cacheStore.getQueryEvent(id); } catch { return null; }
  }));
  return records.filter((record) => record
    && record.visitorScope === scope
    && record.conversationId === request.conversationId
    && record.seasonContextId === request.seasonContextId
    && Number.isFinite(Date.parse(record.createdAt))
    && now - Date.parse(record.createdAt) >= 0
    && now - Date.parse(record.createdAt) < SESSION_EVIDENCE_TTL_MS);
}

export function isSessionEvidenceExplanationFollowUp(input) {
  const text = String(input ?? "").trim();
  return text.length > 0
    && text.length <= 240
    && EXPLANATION_FOLLOW_UP.test(text)
    && !CURRENT_DATA_REQUEST.test(text);
}

export function isSessionEvidenceProvenanceFollowUp(input) {
  const text = String(input ?? "").trim();
  return text.length > 0
    && text.length <= 240
    && DATA_PROVENANCE_FOLLOW_UP.test(text)
    && !PROVENANCE_DISQUALIFYING_REQUEST.test(text);
}

function canonicalJsonValue(value) {
  if (Array.isArray(value)) return value.map(canonicalJsonValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalJsonValue(value[key])]));
}

function sessionEvidenceSnapshotHash(entry) {
  return createHash("sha256").update(JSON.stringify(canonicalJsonValue({
    evidenceId: entry?.evidenceId,
    toolCallId: entry?.toolCallId,
    toolName: entry?.toolName,
    type: entry?.type,
    source: entry?.source,
    updatedAt: entry?.updatedAt ?? null,
    value: entry?.value,
    metadata: entry?.metadata,
    fingerprint: entry?.fingerprint,
    validatedAt: entry?.validatedAt
  }))).digest("hex");
}

export function attachSessionEvidenceSnapshotHashes(response) {
  for (const entry of list(response?.evidence)) {
    entry.sessionSnapshotHash = sessionEvidenceSnapshotHash(entry);
  }
  return response;
}

function hasValidStoredEvidenceSnapshot(entry) {
  return typeof entry?.fingerprint === "string"
    && /^[a-f0-9]{64}$/u.test(entry.fingerprint)
    && typeof entry?.sessionSnapshotHash === "string"
    && entry.sessionSnapshotHash === sessionEvidenceSnapshotHash(entry);
}

async function originalCitations(record, request, runtime, scope, now) {
  const citedIds = new Set(list(record.response.evidenceIds));
  const carried = list(record.response.evidence).filter(entry => citedIds.has(entry.evidenceId)
    && entry.metadata?.sessionCarryover && entry.temporalStatus === "historical" && hasValidStoredEvidenceSnapshot(entry));
  if (carried.length !== 1 || citedIds.size !== 1) return { record, citedIds };
  const origin = carried[0].metadata;
  const [original] = await loadFollowUpRecords({ ...request, historyQueryIds: [origin.originQueryId] }, runtime, scope, now);
  if (!usable(original?.response) || !list(original.response.evidenceIds).includes(origin.originEvidenceId)) return null;
  return { record: original, citedIds: new Set([origin.originEvidenceId]) };
}

function parseEquipmentConditionEdit(rawInput) {
  const text = String(rawInput ?? "").trim();
  if (!text || text.length > 80) return null;
  const startsWithConditionCue = /^(?:修改|改成|改为|调整|设为|设置|取消|移除|关闭|不设|不要|(?:最低)?样本(?:>=|≥|大于等于|不少于|至少|下限|门槛|限制|数|量)?(?:\s*\d{1,6})?\s*(?:[:：=]|改为|改成|设为|调整为|变成)|样本(?:不限|无下限)|(?:无|没有)样本(?:下限|门槛|限制)|change\s+)/iu.test(text);
  if (!startsWithConditionCue) return null;
  const scrubbed = text.replace(/^(?:修改|change\s+)\d+\s*(?:件完整出装|completed\s+items)\s*[:：=]/iu, "修改件数：");
  if (/(?:阵容|装备|英雄|棋子|羁绊|神器|光明|转职|纹章|视频|攻略|\bcomp\b|\btrait\b|\bartifact\b|\bradiant\b|\bemblem\b)/iu.test(scrubbed)) {
    return null;
  }
  const edits = {};
  const minSamples = parseMinSamples(text);
  if (minSamples !== undefined) edits.minSamples = minSamples;
  const days = parseDays(text);
  if (days !== undefined) edits.days = days;
  const starLevels = parseStarLevels(text);
  if (starLevels.length) edits.starLevel = starLevels;
  const tail = text.includes("：") || text.includes(":")
    ? text.split(/[：:]/u).slice(1).join(":").trim() || text
    : text;
  const rank = parseRankFilter(tail) ?? parseRankFilter(text);
  if (rank?.length) edits.rank = rank;
  if (/(?:完整出装|completed\s+items)/iu.test(text)) {
    const itemCount = parseItemCount(text);
    if (itemCount !== undefined) edits.itemCount = itemCount;
  }
  return Object.keys(edits).length ? edits : null;
}

function hasExplicitPriorConstraint(query, key) {
  const sources = new Set(["current_input", "conversation", "user", "session"]);
  return Boolean(
    query?.assumptions?.some((a) => a.key === key && sources.has(a.origin))
    || sources.has(query?.constraints?.[key]?.source)
  );
}

function buildPriorEquipmentFilters(query = {}) {
  const filters = {};
  for (const [key, source, arg] of [
    ["star_level", "starLevel", "starLevel"],
    ["days", "days", "days"],
    ["rank_filter", "rankFilter", "rank"],
    ["min_samples", "minSamples", "minSamples"],
    ["item_count", "itemCount", "itemCount"]
  ]) {
    if (query[source] != null && hasExplicitPriorConstraint(query, key)) {
      filters[arg] = query[source];
    }
  }
  if (Array.isArray(query.itemCategories) && query.itemCategories.length) {
    filters.itemCategories = [...query.itemCategories];
  }
  if (query.itemPolicy && (query.itemPolicy !== "ordinary_only" || hasExplicitPriorConstraint(query, "item_policy"))) {
    filters.itemPolicy = query.itemPolicy;
  }
  if (Array.isArray(query.lockedItems) && query.lockedItems.length) {
    filters.lockedItems = [...query.lockedItems];
  } else if (Array.isArray(query.ownedItems) && query.ownedItems.length) {
    filters.lockedItems = [...query.ownedItems];
  }
  if (Array.isArray(query.excludedItems) && query.excludedItems.length) {
    filters.excludedItems = [...query.excludedItems];
  }
  if (Array.isArray(query.comparisonItems) && query.comparisonItems.length) {
    filters.comparisonItems = [...query.comparisonItems];
  }
  if (query.performanceItem) filters.performanceItem = query.performanceItem;
  if (Array.isArray(query.traitFilters) && query.traitFilters.length) {
    filters.traitFilters = [...query.traitFilters];
  }
  if (Array.isArray(query.includeUnits) && query.includeUnits.length) {
    filters.includeUnits = [...query.includeUnits];
  }
  if (Array.isArray(query.excludeUnits) && query.excludeUnits.length) {
    filters.excludeUnits = [...query.excludeUnits];
  }
  const explicitComp = typeof query.comp === "string"
    ? query.comp
    : query.comp?.value?.selection === "explicit"
      ? query.comp.value.name
      : null;
  if (explicitComp) filters.comp = explicitComp;
  return filters;
}

export async function loadEquipmentQueryContinuation(request, runtime, scope, now) {
  const text = String(request.input ?? "").trim();
  const conditionEdit = parseEquipmentConditionEdit(text);
  if (!conditionEdit && runtime.sessionMetricReviewMode === "off") return null;
  const star = !conditionEdit
    ? /^(?:那|那么)?(?:如果)?(?:换成?|改成?|看)?([一二三123])星(?:的)?[呢啊？?。]*$/u.exec(text)
    : null;
  if (!conditionEdit && !star && !CORE_BUILD_FOLLOW_UP.test(text)) return null;
  const [record] = await loadFollowUpRecords({ ...request, historyQueryIds: (request.historyQueryIds ?? []).slice(-1) }, runtime, scope, now);
  if (!usable(record?.response)) return null;

  if (conditionEdit) {
    if (Array.isArray(record.response.evidence)) {
      const origin = await originalCitations(record, request, runtime, scope, now);
      if (!origin) return null;
      const trusted = list(origin.record.response.evidence).filter(entry => origin.citedIds.has(entry.evidenceId)
        && entry.temporalStatus !== "historical" && entry.metadata?.temporalStatus !== "historical" && hasValidStoredEvidenceSnapshot(entry));
      const subject = singleEquipmentResultSubject({ evidence: trusted });
      if (!subject) return null;
      const rankings = trusted.filter(entry => entry.toolName === "unit_builds" && entry.value?.query?.unit === subject.apiName);
      if (rankings.length !== 1) return null;
      const priorFilters = buildPriorEquipmentFilters(rankings[0].value.query);
      return { ...subject, kind: "equipment_condition_edit", filters: { ...priorFilters, ...conditionEdit } };
    }
    if (SINGLE_UNIT_EQUIPMENT_TYPES.has(record.response.type)) {
      const apiName = unitId(record.response.unit) ?? record.response.query?.unit;
      const name = record.response.unit?.name ?? record.response.unit?.zhName ?? record.response.query?.unitName;
      if (!apiName || !name || !unitResultCoverage(record.response, apiName).equipment) return null;
      const priorFilters = buildPriorEquipmentFilters(record.response.query);
      return {
        entityType: "unit",
        apiName,
        name,
        kind: "equipment_condition_edit",
        filters: { ...priorFilters, ...conditionEdit }
      };
    }
    return null;
  }

  const origin = await originalCitations(record, request, runtime, scope, now);
  if (!origin) return null;
  const trusted = list(origin.record.response.evidence).filter(entry => origin.citedIds.has(entry.evidenceId)
    && entry.temporalStatus !== "historical" && entry.metadata?.temporalStatus !== "historical" && hasValidStoredEvidenceSnapshot(entry));
  const subject = singleEquipmentResultSubject({ evidence: trusted });
  if (!subject) return null;
  const rankings = trusted.filter(entry => entry.toolName === "unit_builds" && entry.value?.query?.unit === subject.apiName);
  if (rankings.length !== 1) return null;
  const query = rankings[0].value.query;
  if (query.intent !== "unit_item_rankings" || query.comp || query.traitNames?.length || query.ownedItems?.length
    || query.excludedItems?.length || query.lockedItems?.length) return null;
  const filters = {};
  for (const [key, source, arg] of [["star_level","starLevel","starLevel"], ["days","days","days"],
    ["rank_filter","rankFilter","rank"], ["min_samples","minSamples","minSamples"]]) {
    if (query[source] != null && query.assumptions?.some(a => a.key === key && a.origin === "current_input")) filters[arg] = query[source];
  }
  if (!star) return { ...subject, kind: "core_build_subject", filters: { ...filters, itemCount: 3, itemPolicy: "ordinary_only" } };
  if (!query.performanceItem || !rankings[0].value.itemRankings?.some(row => row.apiName === query.performanceItem)) return null;
  const level = Number(star[1]) || "一二三".indexOf(star[1]) + 1;
  return { ...subject, kind: "equipment_star_change", filters: { ...filters, performanceItem: query.performanceItem,
    itemPolicy: query.itemPolicy, itemCategories: query.itemCategories ?? [], starLevel: [level] } };
}

export async function loadAkaliVariant(request, runtime, scope, pending, now) {
  if (!/^set19-/iu.test(String(request.seasonContextId ?? "")) || runtime.akaliVariantMode === "off") return null;
  const selection = akaliSelection(request.input, pending);
  if (selection?.apiName || (selection && pending)) return selection;
  const text = currentSelectionText(request.input);
  if (/(?:另一个|另一|另外|换个英雄|换英雄|哪(?:一个|个|种)(?:形态|阿卡[丽莉])|不是这个|不要这个|切换|分别|对比|比较|真伤|真实伤害|k\s*\/?\s*da|true\s*damage)/iu.test(text)) return selection;
  if (!selection && !/^(?:(?:执行|继续(?:查询)?|确认|可以|好(?:的)?|是的|对|yes|ok)[吧啊。！？!?\s]*$|那?(?:她|这个英雄)|(?:那|如果)?(?:锁定|带上|给她))/iu.test(text)) return null;
  const [last] = await loadFollowUpRecords({ ...request, historyQueryIds: (request.historyQueryIds ?? []).slice(-1) }, runtime, scope, now);
  if (!usable(last?.response)) return selection;
  const origin = await originalCitations(last, request, runtime, scope, now);
  if (!origin) return selection;
  const evidence = list(origin.record.response.evidence).filter(entry => origin.citedIds.has(entry.evidenceId)
    && entry.temporalStatus !== "historical" && entry.metadata?.temporalStatus !== "historical" && hasValidStoredEvidenceSnapshot(entry));
  const form = akaliForm(singleEquipmentResultSubject({ evidence })?.apiName);
  if (form) return { ...form, origin: "last_equipment_result" };
  const lastForm = akaliForm(origin.record.response.akaliVariantSelection?.apiName);
  if (lastForm && evidence.some(entry => entry.toolName === "unit_details"
    && [entry.value?.apiName, ...list(entry.value?.results).map(unitId)].includes(lastForm.apiName))) {
    return { ...lastForm, origin: "last_unit_details" };
  }
  return selection;
}

// A query event is a server-owned, scoped receipt. For an explanation-only
// follow-up, carry forward only evidence that the prior answer actually cited.
// The historical marker is intentional: this snapshot can explain the earlier
// answer, but it can never become current/live evidence.
export async function loadSessionEvidenceCarryover(request, runtime, scope, options = {}) {
  const metric = !options.refresh && runtime.sessionMetricReviewMode !== "off"
    && METRIC_JUDGEMENT.exec(String(request.input ?? "").trim())?.groups;
  const assessment = !options.refresh && runtime.sessionMetricReviewMode !== "off"
    && EQUIPMENT_ASSESSMENT.exec(String(request.input ?? "").trim())?.groups;
  const review = metric || assessment;
  const provenance = !options.refresh && !review && isSessionEvidenceProvenanceFollowUp(request.input);
  if (!review && !provenance && !isSessionEvidenceExplanationFollowUp(request.input)) return [];
  const historyRequest = review ? { ...request, historyQueryIds: (request.historyQueryIds ?? []).slice(-1) } : request;
  const records = await loadFollowUpRecords(historyRequest, runtime, scope, options.now ?? Date.now());
  const usableRecords = records
    .filter((candidate) => usable(candidate.response))
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
  let record;
  if (provenance) {
    const citedRecords = usableRecords.filter((candidate) => list(candidate.response.evidenceIds).length > 0);
    const quotedNumbers = String(request.input ?? "").match(/\b\d{3,}\b/gu) ?? [];
    record = (quotedNumbers.length
      ? citedRecords.find((candidate) => {
        const serialized = `${String(candidate.response?.answer ?? "")}\n${JSON.stringify(candidate.response?.evidence ?? [])}`;
        return quotedNumbers.some((token) => serialized.includes(token));
      })
      : null) ?? citedRecords[0];
  } else {
    record = usableRecords[0];
  }
  if (!record) return [];

  const displayedAnswer = String(record.response.answer ?? "");
  const quotedMetric = metric && metric.number + (metric.percent ? "%" : "");
  if (metric) {
    const displayedNumbers = displayedAnswer.replaceAll("％", "%").match(/\d+(?:\.\d+)?%?/gu) ?? [];
    if (!displayedNumbers.some(token => token.endsWith("%") === Boolean(metric.percent)
      && Number(token.replace("%", "")) === Number(metric.number))) return [];
  }
  let citedIds = new Set(list(record.response.evidenceIds));
  if (review) {
    const origin = await originalCitations(record, request, runtime, scope, options.now);
    if (!origin) return [];
    ({ record, citedIds } = origin);
  }
  const response = record.response;
  if (!citedIds.size) return [];
  let totalBytes = 0;
  const promoted = [];
  for (const entry of list(response.evidence)) {
    if (promoted.length >= MAX_SESSION_EVIDENCE_ENTRIES) break;
    if (!citedIds.has(entry?.evidenceId)
      || entry?.temporalStatus === "historical"
      || entry?.metadata?.temporalStatus === "historical"
      || !hasValidStoredEvidenceSnapshot(entry)) continue;
    let reviewField;
    if (review) {
      if (entry.toolName !== "unit_builds") continue;
      const target = entry.value?.query?.performanceItem;
      const row = target && list(entry.value.itemRankings).find(row => row.apiName === target);
      if (!row?.stats) continue;
      if (metric) {
        const keys = METRIC_FIELDS[metric.label] ?? (metric.percent ? ["top4", "win"] : ["avg"]);
        const matches = keys.filter(key => row.stats[key] === Number(metric.number) && !(key === "avg" && metric.percent));
        if (matches.length !== 1) continue;
        [reviewField] = matches;
      } else if (assessment.item && !["它", "这件", "这件装备", row.name].includes(assessment.item)) continue;
      else reviewField = "avg";
    }
    const valueBytes = Buffer.byteLength(JSON.stringify(entry.value ?? null), "utf8");
    if (valueBytes <= 0 || totalBytes + valueBytes > MAX_SESSION_EVIDENCE_BYTES) continue;
    totalBytes += valueBytes;
    promoted.push({
      evidenceId: `session:${record.queryId}:${entry.evidenceId}`,
      toolCallId: `session:${record.queryId}:${entry.toolCallId}`,
      toolName: entry.toolName,
      type: entry.type,
      source: entry.source,
      updatedAt: entry.updatedAt ?? null,
      temporalStatus: "historical",
      value: structuredClone(entry.value),
      metadata: {
        ...(structuredClone(entry.metadata ?? {})),
        temporalStatus: "historical",
        sourceSurface: "session_query_event",
        sessionCarryover: true,
        ...(metric ? { quotedMetric } : {}),
        ...(assessment ? { equipmentAssessment: true } : {}),
        ...(provenance ? { provenanceFollowUp: true } : {}),
        ...(reviewField ? { reviewField } : {}),
        originQueryId: record.queryId,
        originEvidenceId: entry.evidenceId,
        originCreatedAt: record.createdAt,
        originFingerprint: entry.fingerprint,
        sessionSnapshotHash: entry.sessionSnapshotHash
      }
    });
  }
  return promoted;
}

import { randomUUID } from "node:crypto";
import { validateToolEvidence } from "../agent/tool-evidence-validator.js";
import { validateToolInput } from "../agent/tools/contracts.js";
import { parseCompTrendDirection } from "../core/comp-trend-intent.js";
import { itemDetailsBatchMatchesPlan } from "../domain/tft/differentiating-item-selector.js";
import { isItemCarrierRequest } from "../domain/tft/intent-patterns.js";
import { isBroadCompositionOverviewMention } from "../domain/tft/composition-resolution.js";
import { itemPolicyForCategories, requestedEquipmentCategoryScope } from "../domain/tft/equipment-category-scope.js";
import { validateReactAction } from "./react-action.js";
import { DuplicateCallGuard } from "./duplicate-call-guard.js";
import { EvidenceLedger } from "./evidence-ledger.js";
import { validateFinishAction, validateGroundedBuildNarrative } from "./termination-policy.js";
import { ReactWorkingState } from "./working-state.js";
import { currentDeadlineEvidence } from "./deadline-evidence.js";
import { buildPartialEvidenceAnswer, partialEvidenceSummary } from "./partial-evidence-answer.js";
import { akaliForm, selectedEntityConfirmation } from "./entity-confirmation.js";
import { buildPatchAnnouncementRecovery, buildPatchDetailAnswer, buildPatchSummaryAnswer } from "./patch-summary-answer.js";

export const REACT_STREAM_EVENT_SCHEMA_VERSION = "react-stream-event.v1";

export const DEFAULT_REACT_LOOP_BUDGET = Object.freeze({
  deadlineMs: 30_000,
  maxDecisions: 24,
  maxToolCalls: null,
  maxRetriesPerTool: 1,
  maxConsecutiveNoProgress: 3
});

export function normalizeGroundingMode(value) {
  return String(value ?? "strict").trim().toLowerCase() === "observe"
    ? "observe"
    : "strict";
}

const SUMMARY_REQUEST_SIGNAL = /(?:总结|概括|摘要|归纳|梳理|(?:版本|补丁).{0,8}(?:更新|改动)|summari[sz]e|summary|recap|patch\s*notes?)/iu;
const SOFT_SUMMARY_VALIDATION_ERROR = /(?:answer statistic is not present in cited evidence|semantic knowledge evidence cannot support a current statistical or best-ranking claim|historical quick-tool evidence cannot support a current statistical or best-ranking claim)/iu;

function canPublishSummaryWithValidationWarnings(request, action, validation, ledger) {
  if (action?.reasonCode !== "sufficient_evidence" || !action.evidenceIds?.length) return false;
  const userText = [
    request?.input,
    request?.question,
    ...(Array.isArray(request?.messages) ? request.messages.map((message) => message?.content) : [])
  ].map((value) => String(value ?? "")).join("\n");
  if (!SUMMARY_REQUEST_SIGNAL.test(userText)) return false;
  const entries = ledger.resolve(action.evidenceIds);
  if (entries.length !== action.evidenceIds.length || entries.length === 0) return false;
  return validation.errors.length > 0
    && validation.errors.every((error) => SOFT_SUMMARY_VALIDATION_ERROR.test(String(error)));
}

function isSessionCarryoverTemporalValidation(action, validation, ledger) {
  if (action?.reasonCode !== "sufficient_evidence" || !action.evidenceIds?.length) return false;
  if (!validation?.errors?.length || !validation.errors.every((error) => (
    String(error) === "historical quick-tool evidence cannot support a current statistical or best-ranking claim"
  ))) return false;
  const entries = ledger.resolve(action.evidenceIds);
  return entries.length === action.evidenceIds.length
    && entries.every((entry) => (
      entry.temporalStatus === "historical"
      && entry.metadata?.sessionCarryover === true
    ));
}

function equipmentReviewFinish(ledger, request) {
  if (String(request.locale ?? "").startsWith("en")) return null;
  const entries = ledger.snapshot().entries.filter(entry => entry.temporalStatus === "historical"
    && entry.toolName === "unit_builds" && entry.metadata?.sessionCarryover && entry.metadata.reviewField);
  if (entries.length !== 1) return null;
  const [entry] = entries;
  const field = entry.metadata.reviewField;
  const label = { avg: "均名", top4: "进前四的比例", win: "拿第一的比例" }[field];
  if (!label) return null;
  const rows = entry.value.itemRankings;
  const target = rows.find(row => row.apiName === entry.value.query.performanceItem);
  if (!target?.name || !Number.isFinite(target.stats?.[field])) return null;
  const peers = rows.filter(row => row.apiName !== target.apiName && row.name && row.category === target.category
    && Number.isFinite(row.stats?.[field])).slice(0, 2);
  if (!peers.length) return null;
  const metricText = row => row.name + "为" + row.stats[field] + (field === "avg" ? "" : "%");
  const worse = peers.filter(row => field === "avg" ? target.stats.avg > row.stats.avg : target.stats[field] < row.stats[field]);
  const verdict = worse.length === peers.length ? "在这组对比里偏弱"
    : worse.length ? "在这几件装备中表现居中" : "在这组对比里没有落后";
  const unit = entry.value.unit?.name ?? entry.value.query.unitName;
  const answer = `按刚才${unit ? unit + "的" : "的"}出装数据看，${target.name}${verdict}。${label}${field === "avg" ? "越低越好" : "越高越好"}，${[target, ...peers].map(metricText).join("，")}。`;
  return { schemaVersion: "react-action.v1", type: "finish", answer, evidenceIds: [entry.evidenceId], reasonCode: "sufficient_evidence" };
}

const DATA_PROVENANCE_QUESTION_SIGNAL = /(?:从哪(?:里|儿)?来的|哪(?:里|儿)来的|(?:数据|样本|对局|统计|口径|结果).{0,6}(?:来源|怎么来的|怎么统计|怎么算|出处)|来源是什么|where\s+do(?:es)?\s+(?:the\s+)?(?:data|samples?|stats?|numbers?)\s+come\s+from|(?:data|sample)\s+source)/iu;

function currentTurnUserText(request = {}) {
  return [request.input, request.question]
    .map((value) => String(value ?? "").trim())
    .filter(Boolean)
    .join("\n");
}

function entityConfirmationContext(request = {}) {
  return selectedEntityConfirmation(currentTurnUserText(request), request.bridgeContext);
}

function equipmentScopeUserText(request = {}) {
  const current = currentTurnUserText(request);
  const confirmation = entityConfirmationContext(request);
  if (confirmation?.originalInput) return `${current}\n${confirmation.originalInput}`;
  const bridgeView = request.bridgeContext?.view ?? request.bridgeContext;
  if (!requestedEquipmentCategoryScope(current)
    && ["modify", "continue"].includes(bridgeView?.relation)
    && bridgeView.records?.[0]?.operation === "unit_build_completion") {
    const prior = [...(request.messages ?? [])].reverse().find(message => (
      message?.role === "user" && requestedEquipmentCategoryScope(message.content)
    ));
    if (prior) return `${prior.content}\n${current}`;
  }
  return current;
}

function hasConfirmedEntityResolution(ledger, confirmation) {
  const candidate = confirmation?.candidates?.[0];
  return ledger.snapshot().entries.some((entry) => (
    entry?.temporalStatus !== "historical"
    && entry?.toolName === "entity_catalog_query"
    && entry.value?.entityType === confirmation.entityType
    && entry.value?.resolution?.requests?.some((request) => (
      request?.status === "resolved"
      && request.candidates?.some((resolved) => resolved.apiName === candidate.apiName)
    ))
  ));
}

function confirmedEntityCatalogAction(request, availableToolNames, ledger) {
  const confirmation = entityConfirmationContext(request);
  if (
    !confirmation
    || !availableToolNames.has("entity_catalog_query")
    || hasConfirmedEntityResolution(ledger, confirmation)
  ) return null;
  const confirmed = confirmation.candidates[0];
  const useApiName = request.bridgeContext?.view?.akaliVariant?.apiName === confirmed.apiName
    || Boolean(akaliForm(confirmed.apiName));
  return {
    schemaVersion: "react-action.v1",
    type: "call_tool",
    tool: "entity_catalog_query",
    arguments: {
      entityType: confirmation.entityType,
      filters: { names: [useApiName ? confirmed.apiName : confirmed.name] }
    },
    purposeCode: "retrieve_entity_details"
  };
}

function redundantEntityConfirmationErrors(action, request, ledger) {
  if (action?.type !== "ask_user") return [];
  const confirmation = entityConfirmationContext(request);
  const candidate = confirmation?.candidates?.[0];
  if (!confirmation || !candidate || !hasConfirmedEntityResolution(ledger, confirmation)) return [];
  const missingField = confirmation.entityType === "unit"
    ? "unit"
    : confirmation.entityType === "item"
      ? "item"
      : confirmation.entityType === "augment"
        ? "augment"
        : "trait";
  const question = String(action.question ?? "");
  const mentionsConfirmed = [confirmation.inputName, candidate.name, candidate.apiName]
    .filter(Boolean)
    .some((token) => question.includes(String(token)));
  const missingMatches = Array.isArray(action.missingFields) && action.missingFields.includes(missingField);
  if (!mentionsConfirmed && !missingMatches && action.reasonCode !== "ambiguous_entity") return [];
  return [
    `The user already confirmed ${candidate.name} (${candidate.apiName}) for ${confirmation.inputName} and current entity_catalog_query evidence resolved it.`
  ];
}

function disambiguatedCandidateLabels(candidates, catalogResults = []) {
  const resultByApiName = new Map(
    (Array.isArray(catalogResults) ? catalogResults : [])
      .filter((row) => row?.apiName)
      .map((row) => [String(row.apiName), row])
  );
  const baseLabels = candidates.map((candidate) => String(
    akaliForm(candidate.apiName)?.name || candidate.name || candidate.apiName
  ));
  if (candidates.length <= 1 || new Set(baseLabels).size === candidates.length) {
    return baseLabels;
  }
  const countByLabel = new Map();
  for (const label of baseLabels) countByLabel.set(label, (countByLabel.get(label) ?? 0) + 1);
  return candidates.map((candidate, index) => {
    const base = baseLabels[index];
    if ((countByLabel.get(base) ?? 0) <= 1) return base;
    const peers = candidates.filter((_, peerIndex) => baseLabels[peerIndex] === base);
    const ownTraits = Array.isArray(resultByApiName.get(String(candidate.apiName))?.traitNames)
      ? resultByApiName.get(String(candidate.apiName)).traitNames.map(String).filter(Boolean)
      : [];
    const peerTraitSets = peers.map((peer) => new Set(
      Array.isArray(resultByApiName.get(String(peer.apiName))?.traitNames)
        ? resultByApiName.get(String(peer.apiName)).traitNames.map(String).filter(Boolean)
        : []
    ));
    const distinguishing = ownTraits.find((trait) => peerTraitSets.some((set) => !set.has(trait)));
    if (distinguishing) {
      return /[a-z0-9]$/iu.test(distinguishing) ? `${distinguishing} ${base}` : `${distinguishing}${base}`;
    }
    return `${base} (${candidate.apiName})`;
  });
}

function pendingEntityConfirmation(ledger, request = {}) {
  const entries = ledger.snapshot().entries;
  for (let entryIndex = entries.length - 1; entryIndex >= 0; entryIndex -= 1) {
    const entry = entries[entryIndex];
    if (entry?.temporalStatus === "historical" || entry?.toolName !== "entity_catalog_query") continue;
    const requests = entry.value?.resolution?.requests ?? [];
    const pending = requests.find((request) => request?.status === "ambiguous" && request.candidates?.length);
    if (!pending) continue;
    const candidates = [...new Map(pending.candidates.map((candidate) => [
      candidate.apiName, candidate
    ])).values()];
    const labels = disambiguatedCandidateLabels(candidates, entry.value?.results);
    const names = [...new Set(labels.filter(Boolean))];
    const entityType = String(entry.value?.entityType ?? "");
    const entityLabel = entityType === "unit"
      ? "英雄"
      : entityType === "item"
        ? "装备"
        : entityType === "augment"
          ? "强化符文"
          : "羁绊";
    const missingField = entityType === "unit"
      ? "unit"
      : entityType === "item"
        ? "item"
        : entityType === "augment"
          ? "augment"
          : "trait";
    const inputName = String(pending.inputName ?? pending.normalizedName ?? "这个名称");
    const question = candidates.length === 1
      ? `“${inputName}”可能指“${names[0]}”，请确认是否是这个${entityLabel}。`
      : `“${inputName}”有多个可能：${names.join(" / ")}。请确认你指的是哪个${entityLabel}。`;
    return {
      question,
      missingFields: [missingField],
      reasonCode: "ambiguous_entity",
      confirmationContext: {
        type: "entity_candidate",
        entityType,
        inputName,
        originalInput: currentTurnUserText(request),
        equipmentCategoryScope: requestedEquipmentCategoryScope(currentTurnUserText(request)),
        candidates: candidates.slice(0, 5).map((candidate, index) => ({
          apiName: String(candidate.apiName),
          name: String(labels[index])
        }))
      }
    };
  }
  return null;
}

function applyRequestBoundVideoScope(action, request = {}) {
  if (action?.type !== "call_tool" || action.tool !== "strategy_video_search") return action;
  const userText = currentTurnUserText(request);
  const requestsTft = /(?:云顶之弈|teamfight\s*tactics|\btft\b)/iu.test(userText);
  const requestsGoldenSpatula = /(?:金铲铲(?:之战)?|golden\s*spatula)/iu.test(userText);
  if (!requestsTft || !requestsGoldenSpatula) return action;
  return {
    ...action,
    arguments: { ...(action.arguments ?? {}), ecosystem: "both" }
  };
}

function applyRequestBoundTrendDirection(action, request = {}) {
  if (action?.type !== "call_tool" || action.tool !== "comps_trends") return action;
  const direction = parseCompTrendDirection(currentTurnUserText(request));
  const argumentsValue = { ...(action.arguments ?? {}) };
  if (direction) argumentsValue.direction = direction;
  else delete argumentsValue.direction;
  return { ...action, arguments: argumentsValue };
}

function applyRequestBoundCompositionOverview(action, request = {}) {
  if (action?.type !== "call_tool" || !["comps_analysis", "comps_rankings"].includes(action.tool)) {
    return action;
  }
  const userText = currentTurnUserText(request);
  const requestsDailyOverview = (
    /(?:解析|分析|看看|查看|盘点).{0,6}(?:今天|今日).{0,6}(?:阵容|环境)/u.test(userText)
    || /(?:今天|今日).{0,6}(?:阵容|环境).{0,6}(?:解析|分析|盘点)/u.test(userText)
  );
  const genericMentionOnly = Boolean(action.arguments?.mention)
    && isBroadCompositionOverviewMention(action.arguments.mention);
  if (!requestsDailyOverview && !genericMentionOnly) return action;
  const argumentsValue = { ...(action.arguments ?? {}) };
  delete argumentsValue.mention;
  return { ...action, tool: "comps_rankings", arguments: argumentsValue };
}

function applyRequestBoundEquipmentScope(action, request = {}) {
  if (action?.type !== "call_tool" || action.tool !== "unit_builds") return action;
  const userText = equipmentScopeUserText(request);
  const categoryScope = requestedEquipmentCategoryScope(userText);
  const singleItemRankingSignal = /(?:单(?:件)?装备(?:数据|排行|排名|榜)|装备(?:单件)?(?:排行|排名|榜))/u;
  const requestsSingleItemRanking = singleItemRankingSignal.test(userText);
  if (!categoryScope && !requestsSingleItemRanking) return action;
  const scope = categoryScope ?? {
    itemPolicy: "ordinary_only", itemCategories: ["ordinary_completed"]
  };
  const completeBuildSignal = /完整出装|[三3]件(?:套|装(?:备)?)|整套|补装|补齐|complete\s+build/iu;
  // User-authored query shape is context only, never equipment identity/evidence.
  // Do not let a stale model category convert an ordinary-only build edit into a ranking.
  const previousUserQuery = [...(request.messages ?? [])].reverse().find((message) => (
    message?.role === "user" && (
      completeBuildSignal.test(String(message.content ?? ""))
      || singleItemRankingSignal.test(String(message.content ?? ""))
    )
  ));
  const bridgeView = request.bridgeContext?.view ?? request.bridgeContext;
  const priorBuildOperation = ["modify", "continue"].includes(bridgeView?.relation)
    && ["unit_build_rankings", "unit_build_completion"].includes(bridgeView.records?.[0]?.operation);
  const ordinaryBuildRequest = categoryScope?.itemPolicy === "ordinary_only"
    && !requestsSingleItemRanking && (
      !action.arguments?.itemCategories?.length
      || completeBuildSignal.test(String(previousUserQuery?.content ?? ""))
      || priorBuildOperation
    );
  // Complete builds / owned-item completion keep their operation; only widen the allowed category.
  const completeBuildRequest = !requestsSingleItemRanking && (
    completeBuildSignal.test(userText)
    || action.arguments?.lockedItems?.length > 0
  );
  return {
    ...action,
    arguments: {
      ...(action.arguments ?? {}),
      ...scope,
      ...(completeBuildRequest || ordinaryBuildRequest ? { itemCategories: [] } : {})
    }
  };
}

function unnecessaryEquipmentClarificationErrors(action, request = {}, ledger = null) {
  if (action?.type !== "ask_user") return [];
  const userText = equipmentScopeUserText(request);
  // Named comparisons, owned-item completion, and item-identity encyclopedia lookups can legitimately ask for clarification.
  if (/对比|比较|二选一|哪两个|已有|已经有|compare|versus|\bvs\b/iu.test(userText)) return [];
  if (/(?:叫什么|叫甚麼|叫啥|是什么装备|什么效果|怎么合成|原名|全称|图鉴|圖鑑|武器图|武器圖)/u.test(userText)) return [];
  if ((action.missingFields ?? []).some((field) => ["unit", "unitName", "champion", "hero"].includes(field))) return [];
  if (/(?:哪个|哪位|什么)\s*(?:英雄|弈子|棋子|角色)/u.test(String(action.question ?? ""))) return [];
  if (ledger) {
    const entries = ledger.snapshot?.()?.entries ?? [];
    const hasUnresolvedUnit = entries.some((entry) => (
      entry?.temporalStatus !== "historical"
      && entry?.toolName === "entity_catalog_query"
      && entry?.value?.entityType === "unit"
      && (entry?.value?.resolution?.requests ?? []).some((req) => ["not_found", "ambiguous"].includes(req?.status))
    ));
    if (hasUnresolvedUnit) return [];
  }
  const categoryRankingRequest = (
    requestedEquipmentCategoryScope(userText)?.itemCategories.some((category) => category !== "ordinary_completed")
    || /(?:我想查的是|我想看|查看|查询|返回|给出|列出)?\s*单(?:件)?装备(?:数据|排行榜|排行|排名)\s*[，,。.!！]?$/u.test(userText)
  );
  if (!categoryRankingRequest) return [];
  const asksForSpecificItem = (
    /(?:哪件|哪个|具体|提供).{0,12}(?:装备|神器|名称)|(?:装备|神器).{0,8}(?:名称|名字|哪一类)/u.test(String(action.question ?? ""))
    || (action.missingFields ?? []).some((field) => (
      ["item", "itemName", "performanceItem"].includes(String(field))
    ))
  );
  return asksForSpecificItem
    ? ["category-wide single-item rankings do not require a named performanceItem"]
    : [];
}

function unnecessaryCompositionForUnitBuildErrors(action, request = {}, availableToolNames = new Set()) {
  if (action?.type !== "ask_user" || !availableToolNames.has("unit_builds")) return [];
  const userText = currentTurnUserText(request);
  if (!/(?:出装|三件套|装备推荐|怎么出装|带什么装备|装备怎么出|怎么带装备)/u.test(userText)) return [];
  if (/(?:阵容|体系|这套|那套)/u.test(userText)) return [];
  if ((action.missingFields ?? []).some((field) => ["unit", "unitName", "champion", "hero"].includes(String(field)))) {
    return [];
  }
  const asksForComposition = (
    /(?:具体阵容|哪个阵容|哪套阵容|对应的.{0,6}阵容|确认.{0,12}阵容)/u.test(String(action.question ?? ""))
    || (action.missingFields ?? []).some((field) => (
      ["comp", "composition", "compositionId", "compName"].includes(String(field))
    ))
  );
  return asksForComposition
    ? ["single-champion build queries do not require specifying a composition"]
    : [];
}

function unnecessarySeasonClarificationErrors(action, request = {}) {
  if (action?.type !== "ask_user") return [];
  const lockedSeason = String(request.seasonContextId ?? "").trim();
  if (!lockedSeason) return [];
  const questionText = String(action.question ?? "");
  const asksForSeasonOrVersion = (
    /(?:哪个(?:赛季|版本)|哪(?:一)?个?赛季|不同赛季|明确.{0,8}(?:版本|赛季)|具体(?:的)?(?:版本|赛季)|确认.{0,6}(?:版本|赛季)|which\s+(?:season|set|patch|version)|specify.{0,16}(?:season|set|patch|version))/iu.test(questionText)
    || (action.missingFields ?? []).some((field) => (
      ["season", "set", "version", "patch", "seasonContextId", "gameVersion"].includes(String(field))
    ))
  );
  if (asksForSeasonOrVersion) {
    return [`season context is already locked by the server to ${lockedSeason}; do not ask the user which season or version`];
  }
  const asksForGameClient = (
    /(?:云顶(?:之弈)?\s*(?:还是|或者|或)\s*金铲铲|金铲铲(?:之战)?\s*(?:还是|或者|或)\s*云顶|端游\s*(?:还是|或者|或)\s*手游|手游\s*(?:还是|或者|或)\s*端游|哪(?:一)?款游戏|哪个游戏|哪个客户端|which\s+(?:game|client|platform))/iu.test(questionText)
    || (action.missingFields ?? []).some((field) => (
      ["game", "client", "platform", "ecosystem"].includes(String(field))
    ))
  );
  return asksForGameClient
    ? [`this assistant exclusively serves PC Teamfight Tactics locked to ${lockedSeason}; never ask the user to distinguish between 云顶之弈 and 金铲铲之战`]
    : [];
}

function hasCurrentTurnAmbiguousOrNotFoundEntity(ledger) {
  const entries = ledger.snapshot().entries.filter((entry) => entry.temporalStatus !== "historical");
  return entries.some((entry) => (
    entry.toolName === "entity_catalog_query"
    && (entry.value?.resolution?.requests ?? []).some((req) => ["ambiguous", "not_found"].includes(req?.status))
  ));
}

function unnecessaryGameplayNarrowingGuidance(action, request = {}, ledger, availableToolNames = new Set(), handlers = {}) {
  if (action?.type !== "ask_user") return null;
  if (hasCurrentTurnAmbiguousResolution(ledger)) return null;
  const userText = currentTurnUserText(request);
  const questionText = String(action.question ?? "");
  const currentEntries = ledger.snapshot().entries.filter((entry) => entry.temporalStatus !== "historical");
  const calledTools = new Set(currentEntries.map((entry) => entry.toolName));
  const hasTool = (name) => availableToolNames.has(name) && typeof handlers?.[name] === "function";

  if (/(?:城邦|开局奇遇|传送门)/u.test(userText)) {
    const needsMechanicsTable = hasTool("game_mechanics_tables") && !calledTools.has("game_mechanics_tables");
    const needsCompsRankings = /(?:阵容|玩什么|适合|推荐|强力|强势|上分)/u.test(userText)
      && hasTool("comps_rankings")
      && !calledTools.has("comps_rankings");
    if (needsMechanicsTable || needsCompsRankings) {
      return {
        error: "opening portal/encounter queries must retrieve game_mechanics_tables(category='encounters') instead of asking narrowing questions first",
        repairInstruction: "In TFT terminology, 城邦 / 城邦开局 / 传送门 refers to the active season's opening encounters (开局奇遇). Do NOT ask the user to specify a single portal/encounter — immediately call game_mechanics_tables with category='encounters' (and comps_rankings({}) if composition suitability is requested) and analyze by encounter category."
      };
    }
    const asksBroadEncounterOverview = /(?:不同|每个|各个|什么|哪些|所有).{0,8}(?:城邦|奇遇|传送门)|结合.{0,8}(?:城邦|奇遇|传送门)/u.test(userText);
    const asksUserToPickOneEncounter = /(?:哪(?:一)?(?:个|种|类)|具体).{0,12}(?:城邦|奇遇|传送门)/u.test(questionText);
    if (asksBroadEncounterOverview && asksUserToPickOneEncounter && calledTools.has("game_mechanics_tables")) {
      return {
        error: "broad portal/encounter overview must finish from retrieved encounters evidence instead of asking the user to pick one portal",
        repairInstruction: "You have already retrieved the active season's opening encounters (and composition rankings if applicable). Do NOT ask the user to pick a single portal/encounter. Finish immediately with reasonCode='sufficient_evidence', grouping the encounters by effect type (economy/gold, item/artifact/emblem, prismatic/augment, tempo) and mapping them to matching meta archetypes."
      };
    }
  }

  if (
    /(?:走出连败|前期.*连败|连败.*运营|连胜.*运营|[2-6]-[1-7]\s*(?:要不要|该不该|怎么|是否|能|可以)?\s*(?:拉|升|上|d|搜)|升人口节奏)/iu.test(userText)
    && hasTool("game_mechanics_tables")
    && !calledTools.has("game_mechanics_tables")
    && !calledTools.has("semantic_search")
    && !hasCurrentTurnAmbiguousOrNotFoundEntity(ledger)
  ) {
    return {
      error: "economy and stage leveling tempo queries should retrieve level_xp / strategy knowledge instead of asking zero-tool narrowing questions",
      repairInstruction: "For TFT streak economy or stage leveling tempo questions (such as 前期连败 or 2-1要不要拉4), do NOT ask narrowing questions without checking tools first. Immediately call game_mechanics_tables with category='level_xp' (and semantic_search if available) to give grounded conditional economy/tempo advice."
    };
  }

  if (
    /(?:^|[，,。！？\s])(?:那我|我想|我要|如果|决定|准备|打算)\s*玩\s*[\p{Script=Han}A-Za-z]{1,10}/u.test(userText)
    && /(?:出装.{0,6}还是.{0,6}阵容|阵容.{0,6}还是.{0,6}出装|具体哪方面|哪一方面|想了解.{0,12}(?:什么|哪))/u.test(questionText)
    && !hasCurrentTurnAmbiguousOrNotFoundEntity(ledger)
    && (hasTool("comps_rankings") || hasTool("unit_builds"))
  ) {
    return {
      error: "colloquial play-choice queries should provide composition and core build guidance directly instead of asking builds-vs-comps",
      repairInstruction: "When the user declares they want to play a champion or trait (e.g. 那我玩天使), do NOT ask whether they want builds or compositions. Resolve the entity via entity_catalog_query and call comps_rankings and unit_builds to present both its meta composition and core equipment."
    };
  }

  if (
    (
      /(?:[，,、和与或]\s*[\p{Script=Han}A-Za-z]{2,12}){1,}.*(?:符文|海克斯|强化|纹章|转职).*(?:选什么|玩什么|哪套|推荐).*阵容/u.test(userText)
      || /^[\p{Script=Han}A-Za-z0-9]{2,12}(?:纹章|转职)?(?:玩什么|选什么|适合什么|最强|胜率最高|前四率最高)的?阵容/u.test(userText.trim())
    )
    && hasTool("comps_rankings")
    && !calledTools.has("comps_rankings")
    && !hasCurrentTurnAmbiguousOrNotFoundEntity(ledger)
  ) {
    return {
      error: "trait/emblem or multi-option augment composition questions must query comps_rankings before asking narrowing questions",
      repairInstruction: "The user asked which composition fits specific trait/emblem/augment choices or has the highest win rate. Call comps_rankings (with the concise trait mention or {} for broad comparison) to ground your recommendation in current meta statistics instead of asking zero-tool narrowing questions."
    };
  }

  return null;
}

function isAssistantClarificationMessage(message) {
  if (!message || message.role !== "assistant") return false;
  if (message.status === "clarification_required" || message.clarification?.needsClarification === true) {
    return true;
  }
  const text = String(message.content ?? message.text ?? "").trim();
  if (!text || text.length > 260) return false;
  const explicitConfirmationPrompt = /(?:请确认|请说明|请补充|请告诉|请选择|可能指.{0,30}请确认|有多个可能|是否是这个|please confirm|could you clarify|which .{0,24} do you mean)/iu.test(text);
  if (explicitConfirmationPrompt) return true;
  const hasQuestionMark = /[?？]/u.test(text);
  return hasQuestionMark && /(?:请问|你想了解|具体哪方面|哪一方面|哪个版本|哪一个|哪套阵容|是否指|是否是|是不是|还是|具体内容|which|do you mean)/iu.test(text);
}

function isAssistantDegradedFallbackMessage(message) {
  if (!message || message.role !== "assistant") return false;
  if (
    message.status === "failed"
    || message.status === "completed_with_warning"
    || message.systemFallback === true
  ) {
    return true;
  }
  const text = String(message.content ?? message.text ?? "").trim();
  return /^(?:不再继续追问|###\s*已确认的信息|连续步骤没有产生新的有效证据|系统已拦截重复)/u.test(text);
}

function priorAssistantClarificationInfo(request = {}) {
  const bridgeView = request.bridgeContext?.view ?? request.bridgeContext;
  const bridgeQuestion = String(bridgeView?.pendingClarification?.question ?? "").trim();
  const hasPendingBridgeClarification = Boolean(bridgeView?.pendingClarification);
  const messages = Array.isArray(request.messages) ? request.messages : [];
  const currentInput = currentTurnUserText(request).trim();
  let endIndex = messages.length - 1;
  if (endIndex >= 0 && messages[endIndex]?.role === "user") {
    const lastContent = String(messages[endIndex]?.content ?? messages[endIndex]?.text ?? "").trim();
    if (!currentInput || lastContent === currentInput) endIndex -= 1;
  }
  let consecutive = 0;
  let unresolvedTotal = 0;
  let assistantSeen = 0;
  let stillConsecutive = true;
  let lastClarificationText = bridgeQuestion;
  for (let index = endIndex; index >= 0; index -= 1) {
    const message = messages[index];
    if (!message) continue;
    if (message.role === "user") continue;
    if (message.role === "assistant") {
      assistantSeen += 1;
      if (isAssistantClarificationMessage(message)) {
        if (!lastClarificationText) {
          lastClarificationText = String(message.content ?? message.text ?? "").trim();
        }
        if (stillConsecutive) consecutive += 1;
        if (assistantSeen <= 4) unresolvedTotal += 1;
        continue;
      }
      stillConsecutive = false;
      if (isAssistantDegradedFallbackMessage(message)) {
        if (assistantSeen >= 4) break;
        continue;
      }
      // A normal completed assistant answer resolves prior clarifications; do not leak older history into new topics.
      break;
    }
  }
  return {
    count: Math.max(consecutive, hasPendingBridgeClarification ? 1 : 0),
    unresolvedTotal: Math.max(unresolvedTotal, hasPendingBridgeClarification ? 1 : 0),
    lastClarificationText
  };
}

function isBroadOrAffirmativeUserReply(text) {
  const normalized = String(text ?? "").normalize("NFKC").trim();
  if (!normalized) return false;
  if (/(?:结合每个|每个.{0,8}(?:分析|讲|说|看|推荐)|每一个|全部分析|所有.{0,8}(?:城邦|奇遇|符文|阵容|都)|逐个|逐一|分别.{0,8}(?:分析|讲|说|看|推荐)|analyze\s+each|every\s+(?:portal|encounter|option))/iu.test(normalized)) {
    return true;
  }
  if (normalized.length > 24) return false;
  return /^(?:是(?:的|啊|呀|哦)?|对(?:的|啊|呀)?|嗯+|好(?:的|啊)?|行|可以|没错|确定|确认|都想知道|都要|全部|都可以|都说说|都讲讲|整体|大概|随便|都可以看看|yes|yeah|yep|all|both|everything|any|sure|ok|okay)[，,。.!！~～\s]*$/iu.test(normalized);
}

function isCandidateSelectionReply(userText, priorClarificationText) {
  const normalizedUser = String(userText ?? "").normalize("NFKC").trim().replace(/^[“"「『【\s]+|[”"」』】\s。.!！?？]+$/gu, "");
  const normalizedPrior = String(priorClarificationText ?? "").normalize("NFKC").trim();
  if (!normalizedUser || !normalizedPrior || normalizedUser.length > 30) return false;
  return normalizedPrior.toLowerCase().includes(normalizedUser.toLowerCase());
}

function hasCurrentTurnAmbiguousResolution(ledger) {
  const entries = ledger.snapshot().entries.filter((entry) => entry.temporalStatus !== "historical");
  return entries.some((entry) => {
    if (entry.toolName === "entity_catalog_query") {
      return (entry.value?.resolution?.requests ?? []).some((req) => req?.status === "ambiguous");
    }
    if (entry.toolName === "comps_rankings") {
      return entry.value?.resolution?.status === "ambiguous";
    }
    return false;
  });
}

function repeatedClarificationLoopErrors(action, request = {}, ledger) {
  if (action?.type !== "ask_user") return [];
  if (hasCurrentTurnAmbiguousResolution(ledger)) return [];
  const { count: priorClarifications, unresolvedTotal, lastClarificationText } = priorAssistantClarificationInfo(request);
  if (priorClarifications < 1 && unresolvedTotal < 1) return [];
  const userText = currentTurnUserText(request);
  const questionText = String(action.question ?? "");
  const isSubtopicNarrowing = action.reasonCode === "missing_context"
    && /(?:具体哪方面|哪一方面|具体内容|前期、中期还是后期|前期还是中期|中期还是后期|前期还是后期|哪部分|什么方面|具体哪(?:一)?个|哪(?:一)?(?:个|种|类|套)(?:城邦|奇遇|传送门|符文|海克斯|强化|羁绊|阵容)?|出装.{0,6}还是.{0,6}阵容|阵容.{0,6}还是.{0,6}出装|specific aspect|which part|early.*mid.*late)/iu.test(questionText);
  const isRepeatedEntityConfirmation = action.reasonCode === "ambiguous_entity"
    || /(?:请确认|是否指|是否是这个|可能指|please confirm)/iu.test(questionText);
  const isCandidateReply = isCandidateSelectionReply(userText, lastClarificationText);
  const hasConcreteFollowUpExample = /^(?:比如|例如|譬如|那我|我想|如果是)/u.test(userText.trim());
  if (
    priorClarifications >= 2
    || unresolvedTotal >= 2
    || isBroadOrAffirmativeUserReply(userText)
    || isCandidateReply
    || (unresolvedTotal >= 1 && hasConcreteFollowUpExample && !hasCurrentTurnAmbiguousOrNotFoundEntity(ledger))
    || isSubtopicNarrowing
    || isRepeatedEntityConfirmation
  ) {
    return ["repeated ask_user clarification blocked after prior clarification turn"];
  }
  return [];
}

function deterministicStrategyVideoFallback(request, availableToolNames, ledger) {
  if (!availableToolNames.has("strategy_video_search")) return null;
  if (ledger.snapshot().entries.some((entry) => entry.temporalStatus !== "historical")) return null;
  const userText = currentTurnUserText(request);
  if (!/(?:\u89c6\u9891|\u653b\u7565|bilibili|\u54d4\u54e9\u54d4\u54e9|b\u7ad9)/iu.test(userText)) return null;
  const requestsTft = /(?:\u4e91\u9876\u4e4b\u5f08|teamfight\s*tactics|\btft\b)/iu.test(userText);
  const requestsGoldenSpatula = /(?:\u91d1\u94f2\u94f2(?:\u4e4b\u6218)?|golden\s*spatula)/iu.test(userText);
  const ecosystem = requestsTft && requestsGoldenSpatula
    ? "both"
    : requestsGoldenSpatula
      ? "golden_spatula"
      : requestsTft
        ? "tft_pc"
        : undefined;
  return {
    schemaVersion: "react-action.v1",
    type: "call_tool",
    tool: "strategy_video_search",
    arguments: { query: userText, ...(ecosystem ? { ecosystem } : {}) },
    purposeCode: "retrieve_supporting_knowledge"
  };
}

function boundedInteger(value, fallback, min, max) {
  const number = Number(value);
  return Number.isInteger(number) && number >= min ? Math.min(number, max) : fallback;
}

export function normalizeReactLoopBudget(value = {}) {
  return Object.freeze({
    deadlineMs: boundedInteger(value.deadlineMs, DEFAULT_REACT_LOOP_BUDGET.deadlineMs, 1, 120_000),
    maxDecisions: boundedInteger(value.maxDecisions, DEFAULT_REACT_LOOP_BUDGET.maxDecisions, 1, 50),
    // Tool calls are an observability metric, not a completion budget. Keep the
    // field for backwards-compatible runtime snapshots, but never cap it here.
    maxToolCalls: null,
    maxRetriesPerTool: boundedInteger(value.maxRetriesPerTool, DEFAULT_REACT_LOOP_BUDGET.maxRetriesPerTool, 0, 5),
    maxConsecutiveNoProgress: boundedInteger(
      value.maxConsecutiveNoProgress,
      DEFAULT_REACT_LOOP_BUDGET.maxConsecutiveNoProgress,
      1,
      10
    )
  });
}

function publicToolCatalog(registry, availableToolNames) {
  return registry.list().filter((definition) => availableToolNames.has(definition.name)).map((definition) => ({
    name: definition.name,
    description: definition.description,
    inputSchema: structuredClone(definition.inputSchema),
    argumentPolicy: {
      allowedKeys: Object.keys(definition.inputSchema?.properties ?? {}),
      serverScopedKeys: definition.name === "unit_builds_batch"
        ? ["seasonContextId", "patch", "scopeKey"]
        : definition.name.startsWith("emblem_") ? ["seasonContextId", "patch", "queue", "scopeKey"]
        : []
    },
    source: definition.source,
    evidenceType: definition.evidenceType,
    readOnly: definition.readOnly,
    sideEffect: definition.sideEffect,
    requiresApproval: definition.requiresApproval
  }));
}

function safeError(error) {
  return {
    code: String(error?.code ?? error?.name ?? "tool_failed"),
    recoverable: Boolean(error?.recoverable),
    message: String(error?.message ?? "Tool execution failed").slice(0, 300)
  };
}

function decisionEventData(action, state, budget) {
  return {
    type: action.type,
    tool: action.type === "call_tool" ? action.tool : null,
    purposeCode: action.type === "call_tool" ? action.purposeCode : null,
    iteration: state.decisions.length,
    remainingBudget: {
      decisions: Math.max(0, budget.maxDecisions - state.decisions.length),
      toolCalls: null
    }
  };
}

function validateItemDetailsBatchAction(action, ledger, request) {
  if (action.tool !== "item_details_batch") return { valid: true, errors: [] };
  const currentEntries = ledger.snapshot().entries.filter((entry) => (
    entry.temporalStatus !== "historical"
  ));
  const contentionEntry = currentEntries.find((entry) => (
    entry.toolName === "unit_builds_batch"
    && entry.value?.itemContentionPlan?.status === "available"
    && entry.value.itemContentionPlan.apiNames?.length
  ));
  const buildEntry = currentEntries.find((entry) => (
    entry.toolName === "unit_builds_batch"
    && (entry.value?.results ?? []).some((result) => result.mechanismQueryPlan?.apiNames?.length)
  ));
  const unitPlayBuildEntry = currentEntries.find((entry) => (
    entry.toolName === "unit_builds"
    && entry.value?.mechanismQueryPlan?.schemaVersion === "unit-play-item-mechanism-query-plan.v1"
    && entry.value.mechanismQueryPlan.status === "available"
    && entry.value.mechanismQueryPlan.apiNames?.length
  ));
  const plan = contentionEntry?.value?.itemContentionPlan
    ?? buildEntry?.value?.results?.find((result) => (
      result.mechanismQueryPlan?.apiNames?.length
    ))?.mechanismQueryPlan
    ?? unitPlayBuildEntry?.value?.mechanismQueryPlan;
  const errors = [];
  if (!plan) errors.push("item_details_batch requires a deterministic item-selection plan");
  else if (!itemDetailsBatchMatchesPlan(action.arguments?.apiNames, plan)) {
    errors.push("item_details_batch apiNames must exactly match the deterministic item-selection plan");
  }
  if (String(action.arguments?.seasonContextId ?? "") !== String(request.seasonContextId ?? "")) {
    errors.push("item_details_batch seasonContextId must match the current request");
  }
  return { valid: errors.length === 0, errors };
}

function compositionItemContentionRequest(request = {}) {
  const text = String(request.input ?? request.question ?? "");
  return /(?:(?:阵容|成员|棋子).{0,24}(?:装备|散件).{0,16}(?:竞争|冲突|抢|共用)|(?:装备|散件).{0,24}(?:竞争|冲突|抢|共用).{0,16}(?:阵容|成员|棋子)|composition.{0,24}(?:item|equipment).{0,16}(?:contention|conflict|compete))/iu
    .test(text);
}

function validateCompositionItemContentionBuildAction(action, ledger, request) {
  if (action.tool !== "unit_builds_batch") return { valid: true, errors: [] };
  const requested = compositionItemContentionRequest(request);
  const compositionId = String(action.arguments?.compositionId ?? "");
  if (!requested && !compositionId) return { valid: true, errors: [] };
  const entries = ledger.snapshot().entries.filter((entry) => entry.temporalStatus !== "historical");
  const compositionEntry = entries.find((entry) => (
    entry.toolName === "comps_rankings"
    && entry.value?.resolution?.status === "resolved"
    && (entry.value?.results ?? []).some((result) => (
      String(result.compositionRef?.compId ?? "") === compositionId
    ))
  ));
  const composition = compositionEntry?.value?.results?.find((result) => (
    String(result.compositionRef?.compId ?? "") === compositionId
  ));
  const plan = composition?.itemContentionQueryPlan ?? null;
  const actualApiNames = (action.arguments?.entities ?? []).map((entity) => String(entity?.apiName ?? ""));
  const expectedApiNames = (plan?.apiNames ?? []).map(String);
  const errors = [];
  if (!compositionId) errors.push("composition item contention requires compositionId");
  if (!compositionEntry) errors.push("compositionId must reference prior resolved current comps_rankings evidence");
  if (plan?.status !== "ready") errors.push("composition does not have a ready deterministic item-contention candidate plan");
  if (
    actualApiNames.length !== expectedApiNames.length
    || actualApiNames.some((apiName, index) => apiName !== expectedApiNames[index])
  ) {
    errors.push("unit_builds_batch entities must exactly match itemContentionQueryPlan apiNames in order");
  }
  if (Number(action.arguments?.optionsPerUnit) !== Number(plan?.optionsPerUnit)) {
    errors.push("unit_builds_batch optionsPerUnit must match itemContentionQueryPlan");
  }
  return { valid: errors.length === 0, errors };
}

function unitBuildBatchConstraintItems(action) {
  const constraints = action.arguments?.constraints ?? {};
  const unique = (values) => [...new Set((Array.isArray(values) ? values : [])
    .map((value) => String(value ?? "").trim())
    .filter(Boolean))];
  return {
    lockedItems: unique(constraints.lockedItems),
    excludedItems: unique(constraints.excludedItems)
  };
}

function unitBuildBatchNextActionAffordance(action, toolResult, addition, ledger) {
  if (action.tool !== "unit_builds_batch") return null;
  const value = toolResult?.value ?? {};
  const constraints = value.query?.constraints
    ?? value.constraints
    ?? action.arguments?.constraints
    ?? {};
  const lockedItems = [...new Set((Array.isArray(constraints.lockedItems) ? constraints.lockedItems : [])
    .map(String).filter(Boolean))];
  const excludedItems = [...new Set((Array.isArray(constraints.excludedItems) ? constraints.excludedItems : [])
    .map(String).filter(Boolean))];
  if (!lockedItems.length && !excludedItems.length) return null;

  const results = Array.isArray(value.results) ? value.results : [];
  const returnedOptionCount = results.reduce((total, result) => (
    total + (Array.isArray(result?.buildOptions) ? result.buildOptions.length : 0)
  ), 0);
  const successfulAudits = results
    .filter((result) => result?.available !== false)
    .map((result) => result?.constraintAudit)
    .filter(Boolean);
  const constraintApplied = successfulAudits.length > 0 && successfulAudits.every((audit) => (
    audit.applicationMode === "deterministic_source_row_filter_before_ranking"
    || audit.appliedBeforeRanking === true
  ));
  const evidenceIds = ledger.snapshot().entries
    .filter((entry) => entry.temporalStatus !== "historical" && entry.toolName === "unit_builds_batch")
    .map((entry) => entry.evidenceId);
  if (addition?.entry?.evidenceId && !evidenceIds.includes(addition.entry.evidenceId)) {
    evidenceIds.push(addition.entry.evidenceId);
  }

  return {
    schemaVersion: "react-next-action-affordance.v1",
    resultStatus: addition?.added && constraintApplied
      ? returnedOptionCount > 0 ? "sufficient" : "constrained_empty"
      : "invalid_or_unverified",
    constraintApplied,
    returnedOptionCount,
    constraints: { lockedItems, excludedItems },
    recommendedAction: "finish",
    finish: {
      reasonCode: returnedOptionCount > 0 ? "sufficient_evidence" : "insufficient_evidence",
      requiredEvidenceIds: evidenceIds
    },
    mechanismLookup: {
      required: false,
      allowedItemApiNames: []
    }
  };
}

function compositionTacticalNextActionAffordance(action, toolResult, request) {
  if (action.tool !== "comps_rankings") return null;
  if (!/(?:站位|棋盘|海克斯|强化符文|position|positioning|augment)/iu.test(
    String(request.input ?? request.question ?? "")
  )) return null;
  const value = toolResult?.value ?? {};
  if (value.resolution?.status !== "resolved") return null;
  const plan = value.results?.[0]?.tacticalDetailQueryPlan;
  if (plan?.status !== "ready") return null;
  return {
    schemaVersion: "react-next-action-affordance.v1",
    resultStatus: "composition_resolved",
    recommendedAction: "call_tool",
    callTool: {
      tool: "composition_tactical_details",
      purposeCode: "retrieve_current_statistics",
      arguments: {
        compositionId: plan.compositionId,
        clusterId: plan.clusterId,
        units: [...(plan.units ?? [])],
        seasonContextId: plan.seasonContextId
      }
    }
  };
}

function unitPlayFixedCardCompletionAffordance(action, addition, ledger, context) {
  if (context?.unitPlayFixedCardCompletionAffordance !== true) return null;
  if (action.tool !== "composition_tactical_details" || !addition?.added) return null;
  const requiredCardCount = Number.isInteger(context.unitPlayFixedCardCount)
    && context.unitPlayFixedCardCount > 0 ? context.unitPlayFixedCardCount : 2;
  const entries = ledger.snapshot().entries.filter((entry) => entry.temporalStatus !== "historical");
  const tacticalEntries = entries.filter((entry) => (
    entry.toolName === "composition_tactical_details"
    && Array.isArray(entry.value?.formation?.units)
  ));
  if (tacticalEntries.length < requiredCardCount) return null;
  return {
    schemaVersion: "react-next-action-affordance.v1",
    resultStatus: "unit_play_fixed_composition_cards_complete",
    recommendedAction: "finish",
    finish: {
      reasonCode: "sufficient_evidence",
      requiredEvidenceIds: entries.map((entry) => entry.evidenceId).filter(Boolean)
    },
    compositionCards: {
      requiredCardCount,
      observedTacticalEvidenceCount: tacticalEntries.length,
      positioningProseAllowed: false
    }
  };
}

function compositionTrendNextActionAffordance(action, toolResult, addition) {
  if (action.tool !== "comps_trends" || !addition?.added || !addition.entry?.evidenceId) return null;
  const value = toolResult?.value ?? {};
  const requestedDirection = value.requestedDirection ?? value.query?.trendDirection ?? null;
  const risingCount = Array.isArray(value.rising) ? value.rising.length : 0;
  const fallingCount = Array.isArray(value.falling) ? value.falling.length : 0;
  const popularityCount = Array.isArray(value.rankings?.popularity)
    ? value.rankings.popularity.length
    : 0;
  const requestedSectionCount = requestedDirection === "rising"
    ? risingCount
    : requestedDirection === "falling"
      ? fallingCount
      : risingCount + fallingCount + popularityCount;
  if (requestedSectionCount === 0) return null;
  return {
    schemaVersion: "react-next-action-affordance.v1",
    resultStatus: requestedDirection
      ? "requested_trend_available"
      : risingCount && fallingCount && popularityCount
        ? "trend_overview_complete"
        : "trend_overview_partial",
    requestedDirection,
    sectionAvailability: {
      rising: { status: risingCount ? "available" : "empty", count: risingCount },
      falling: { status: fallingCount ? "available" : "empty", count: fallingCount },
      popularity: { status: popularityCount ? "available" : "empty", count: popularityCount }
    },
    recommendedAction: "finish",
    finish: {
      reasonCode: "sufficient_evidence",
      requiredEvidenceIds: [addition.entry.evidenceId]
    }
  };
}

function resolvedCatalogItem(entries, apiName) {
  return entries.some((entry) => (
    entry.toolName === "entity_catalog_query"
    && entry.value?.entityType === "item"
    && (entry.value?.resolution?.requests ?? []).some((resolution) => (
      resolution.status === "resolved"
      && resolution.candidates?.length === 1
      && String(resolution.candidates[0]?.apiName ?? "") === apiName
    ))
  ));
}

function resolvedCatalogItemRecord(entries, apiName) {
  // Category and resolution must belong to the same current evidence entry.
  for (const entry of [...entries].reverse()) {
    if (entry.temporalStatus === "historical" || !resolvedCatalogItem([entry], apiName)) continue;
    const item = entry.value?.results?.find(item => item.apiName === apiName);
    if (item) return item;
  }
  return null;
}

function applyNamedPerformanceItemScope(action, ledger, request) {
  if (action.type !== "call_tool" || action.tool !== "unit_builds") return action;
  const apiName = action.arguments?.performanceItem;
  if (!apiName || requestedEquipmentCategoryScope(equipmentScopeUserText(request))) return action;
  const entries = ledger.snapshot().entries.filter(entry => entry.temporalStatus !== "historical");
  if (!currentRequestMentionsCatalogItem(entries, apiName, request)) return action;
  const item = resolvedCatalogItemRecord(entries, apiName);
  if (!item?.category || item.current === false || item.obtainable === false) return action;
  // A named-item performance query must include that item's category. Model defaults
  // are not user constraints; explicit user category restrictions remain authoritative.
  return { ...action, arguments: { ...action.arguments,
    itemPolicy: itemPolicyForCategories([item.category]), itemCategories: [item.category] } };
}

function resolvedCatalogEntity(entries, entityType, apiName) {
  return entries.some((entry) => (
    entry.toolName === "entity_catalog_query"
    && entry.value?.entityType === entityType
    && (entry.value?.resolution?.requests ?? []).some((resolution) => (
      resolution.status === "resolved"
      && resolution.candidates?.length === 1
      && String(resolution.candidates[0]?.apiName ?? "") === apiName
    ))
  ));
}

function catalogResolutionNames(entries, entityType, apiName) {
  const names = [];
  for (const entry of entries) {
    if (entry.toolName !== "entity_catalog_query" || entry.value?.entityType !== entityType) continue;
    for (const resolution of entry.value?.resolution?.requests ?? []) {
      const candidate = resolution.candidates?.length === 1 ? resolution.candidates[0] : null;
      if (
        resolution.status !== "resolved"
        || String(candidate?.apiName ?? "") !== apiName
      ) continue;
      names.push(
        resolution.inputName,
        resolution.normalizedName,
        candidate.apiName,
        candidate.name,
        candidate.zhName,
        candidate.enName,
        candidate.shortName,
        candidate.matchedAlias,
        ...(Array.isArray(candidate.aliases) ? candidate.aliases : [])
      );
    }
  }
  return [...new Set(names.map((name) => String(name ?? "").trim()).filter(Boolean))];
}

function currentRequestMentionsCatalogItem(entries, apiName, request = {}) {
  const userText = currentTurnUserText(request).toLocaleLowerCase().replace(/\s+/gu, "");
  return catalogResolutionNames(entries, "item", apiName).some((name) => (
    userText.includes(name.toLocaleLowerCase().replace(/\s+/gu, ""))
  ));
}

function validateUnitBuildsAction(action, ledger, request = {}) {
  const bridgeView = request.bridgeContext?.view ?? request.bridgeContext;
  const continuingCompletion = ["modify", "continue"].includes(bridgeView?.relation)
    && bridgeView.records?.[0]?.operation === "unit_build_completion";
  if (action.tool === "unit_builds_batch"
    && action.arguments?.entities?.length === 1
    && !action.arguments?.compositionId
    && (requestedEquipmentCategoryScope(equipmentScopeUserText(request)) || continuingCompletion)) {
    return { valid: false, errors: [
      "A single-champion equipment scope edit or owned-item completion must use unit_builds, not unit_builds_batch. Preserve the user's carried lockedItems and changed days; resolve their identities with current entity_catalog_query evidence before re-querying."
    ] };
  }
  if (action.tool !== "unit_builds") return { valid: true, errors: [] };
  const question = String(request.input ?? request.question ?? "");
  if (!/(?:\u88c5\u5907|\u51fa\u88c5|\u5355\u4ef6|\u795e\u5668|\u5149\u660e|\u7f8a\u5200|\u65e0\u5c3d|\u54ea\u4e2a\u597d|\u6bd4\u8f83|\bbuild\b|\bitem\b|equipment)/iu.test(question)) {
    return { valid: true, errors: [] };
  }
  const entries = ledger.snapshot().entries.filter((entry) => entry.temporalStatus !== "historical");
  const unitApiName = String(action.arguments?.unit ?? "");
  const itemApiNames = [...new Set([
    ...(action.arguments?.lockedItems ?? []),
    ...(action.arguments?.excludedItems ?? []),
    ...(action.arguments?.comparisonItems ?? []),
    action.arguments?.performanceItem
  ].map((value) => String(value ?? "").trim()).filter(Boolean))];
  const errors = [];
  const controlledUnitPlayId = request.semanticAdvisory?.goal === "recommend_unit_play"
    && request.semanticAdvisory?.action === "recommend"
    ? String(request.semanticAdvisory?.subject?.resolvedId ?? "")
    : "";
  const continuation = request.bridgeContext?.view?.equipmentQueryContinuation;
  const continuationMatchesUnit = continuation?.apiName === unitApiName;
  const continuationItems = continuationMatchesUnit
    ? new Set([
      ...(continuation.filters?.lockedItems ?? []),
      ...(continuation.filters?.excludedItems ?? []),
      ...(continuation.filters?.comparisonItems ?? []),
      continuation.filters?.performanceItem
    ].map((value) => String(value ?? "").trim()).filter(Boolean))
    : new Set();
  if (!resolvedCatalogEntity(entries, "unit", unitApiName) && controlledUnitPlayId !== unitApiName && !continuationMatchesUnit) {
    errors.push("unit_builds unit requires prior exact unit entity_catalog_query resolution");
  }
  for (const apiName of itemApiNames) {
    if (!resolvedCatalogItem(entries, apiName) && !continuationItems.has(apiName)) {
      errors.push(`unit_builds item requires prior exact item entity_catalog_query resolution: ${apiName}`);
    }
  }
  const performanceItem = String(action.arguments?.performanceItem ?? "").trim();
  const performanceRecord = resolvedCatalogItemRecord(entries, performanceItem);
  const explicitScope = requestedEquipmentCategoryScope(equipmentScopeUserText(request));
  if (performanceRecord?.category && explicitScope
    && !explicitScope.itemCategories.includes(performanceRecord.category)) {
    errors.push("unit_builds performanceItem conflicts with the user's explicit equipment category; ask about conflicting_constraints instead of querying an excluded item");
  }
  if (
    performanceItem
    && resolvedCatalogItem(entries, performanceItem)
    && !(continuationMatchesUnit && continuation.filters?.performanceItem === performanceItem)
    && !currentRequestMentionsCatalogItem(entries, performanceItem, request)
  ) {
    errors.push(
      "unit_builds performanceItem requires an item name explicitly present in the current user request; historical assistant messages cannot authorize it"
    );
  }
  return { valid: errors.length === 0, errors };
}

function validateItemCarrierAction(action, ledger) {
  if (!["item_carrier_rankings", "emblem_carriers", "emblem_rankings"].includes(action.tool)) return { valid: true, errors: [] };
  const apiNames = action.tool === "emblem_rankings" ? action.arguments?.apiNames ?? [] : [String(action.arguments?.item ?? "")];
  const entries = ledger.snapshot().entries.filter((entry) => entry.temporalStatus !== "historical");
  const errors = [];
  for (const apiName of apiNames) {
    const fromEmblemRanking = action.tool.startsWith("emblem_") && entries.some(entry => entry.toolName === "emblem_rankings"
      && entry.value?.rows?.some(row => row.item.apiName === apiName));
    if (!resolvedCatalogItem(entries, apiName) && !fromEmblemRanking) {
      errors.push(`${action.tool} item requires prior exact item entity_catalog_query resolution or current emblem_rankings evidence`);
    }
    const item = resolvedCatalogItemRecord(entries, apiName);
    if (action.tool.startsWith("emblem_") && item?.category && item.category !== "emblem") {
      errors.push(`${action.tool} requires category=emblem (转职纹章), but ${apiName} has category=${item.category}. This is a tool/category mismatch, not missing source data. Use item_carrier_rankings for non-emblem carriers; emblem_rankings cannot rank artifacts.`);
    }
  }
  return { valid: errors.length === 0, errors };
}

function itemCarrierNextActionAffordance(action, toolResult, addition, ledger) {
  if (action.tool !== "item_carrier_rankings" || !addition?.added) return null;
  const value = toolResult?.value ?? {};
  const apiName = String(value.item?.apiName ?? value.item ?? value.query?.item ?? "").trim();
  if (!apiName) return null;
  const entries = ledger.snapshot().entries.filter((entry) => entry.temporalStatus !== "historical");
  const hasDetails = entries.some((entry) => (
    entry.toolName === "item_details"
    && String(entry.value?.apiName ?? "") === apiName
    && ["found", "partial"].includes(entry.value?.status)
  ));
  if (hasDetails) return null;
  return {
    schemaVersion: "react-next-action-affordance.v1",
    resultStatus: "carrier_ranking_available",
    recommendedAction: "call_tool",
    callTool: {
      tool: "item_details",
      purposeCode: "retrieve_entity_details",
      arguments: { apiName }
    }
  };
}

function requestsComparisonItemDetails(request = {}) {
  const text = String(request.input ?? request.question ?? "");
  return /(?:详情|说明|效果|属性|details?|effects?)/iu.test(text);
}

function comparisonItemApiNames(entry) {
  return [...new Set((
    entry?.value?.comparison?.entries
    ?? entry?.value?.comparison?.rankedEntries
    ?? []
  ).map((item) => String(item?.apiName ?? "").trim()).filter(Boolean))];
}

function comparisonItemDetailsNextActionAffordance(action, _toolResult, addition, ledger, request) {
  if (!addition?.added || !requestsComparisonItemDetails(request)) return null;
  if (!["unit_builds", "item_details"].includes(action.tool)) return null;
  const entries = ledger.snapshot().entries.filter((entry) => entry.temporalStatus !== "historical");
  const comparisonEntry = [...entries].reverse().find((entry) => (
    entry.toolName === "unit_builds"
    && entry.value?.type === "unit_item_comparison"
  ));
  const apiNames = comparisonItemApiNames(comparisonEntry);
  if (!apiNames.length) return null;
  const detailed = new Set(entries.filter((entry) => (
    entry.toolName === "item_details"
    && ["found", "partial"].includes(entry.value?.status)
  )).map((entry) => String(entry.value?.apiName ?? "")));
  const apiName = apiNames.find((candidate) => !detailed.has(candidate));
  if (!apiName) return null;
  return {
    schemaVersion: "react-next-action-affordance.v1",
    resultStatus: "item_comparison_details_incomplete",
    recommendedAction: "call_tool",
    callTool: {
      tool: "item_details",
      purposeCode: "retrieve_entity_details",
      arguments: { apiName }
    }
  };
}

function validateItemCarrierWorkflowFinish(request, action, ledger) {
  if (!isItemCarrierRequest(request.input ?? request.question ?? "")) {
    return { valid: true, errors: [] };
  }
  if (action.reasonCode === "insufficient_evidence") {
    return { valid: true, errors: [] };
  }
  const cited = ledger.resolve(action.evidenceIds ?? []).filter(entry => entry.temporalStatus !== "historical");
  const carrierEntries = cited.filter((entry) => ["item_carrier_rankings", "emblem_carriers"].includes(entry.toolName));
  const detailEntries = cited.filter((entry) => entry.toolName === "item_details");
  const carrierItems = new Set(carrierEntries.map((entry) => String(
    entry.value?.item?.apiName ?? entry.value?.item ?? entry.value?.query?.item ?? ""
  )).filter(Boolean));
  const matchingDetails = detailEntries.some((entry) => carrierItems.has(String(entry.value?.apiName ?? "")));
  const errors = [];
  if (!carrierEntries.length) errors.push("item carrier request requires cited current carrier ranking evidence");
  // Emblem popularity is a statistics-only contract. The existing suitability
  // workflow still requires official effects; do not impose it on popularity.
  const requiresDetails = carrierEntries.some(entry => entry.toolName === "item_carrier_rankings");
  if (requiresDetails && !matchingDetails) errors.push("item carrier request requires cited matching item_details evidence");
  return { valid: errors.length === 0, errors };
}

function validateComparisonItemDetailsFinish(request, action, ledger) {
  if (!requestsComparisonItemDetails(request) || action.reasonCode === "insufficient_evidence") {
    return { valid: true, errors: [] };
  }
  const currentEntries = ledger.snapshot().entries.filter((entry) => entry.temporalStatus !== "historical");
  const hasComparisonWorkflow = currentEntries.some((entry) => (
    entry.toolName === "unit_builds"
    && entry.value?.type === "unit_item_comparison"
  ));
  if (!hasComparisonWorkflow) return { valid: true, errors: [] };

  const cited = ledger.resolve(action.evidenceIds ?? []);
  const comparisonEntry = cited.find((entry) => (
    entry.toolName === "unit_builds"
    && entry.value?.type === "unit_item_comparison"
  ));
  if (!comparisonEntry) {
    return { valid: false, errors: ["item comparison details request requires cited unit_builds comparison evidence"] };
  }
  const apiNames = comparisonItemApiNames(comparisonEntry);
  const detailApiNames = new Set(cited.filter((entry) => (
    entry.toolName === "item_details"
    && ["found", "partial"].includes(entry.value?.status)
  )).map((entry) => String(entry.value?.apiName ?? "")));
  const missing = apiNames.filter((apiName) => !detailApiNames.has(apiName));
  return missing.length
    ? { valid: false, errors: [`item comparison details request is missing cited item_details evidence: ${missing.join(", ")}`] }
    : { valid: true, errors: [] };
}

function knownItemApiNames(entries) {
  const known = new Set();
  const add = (value) => {
    const apiName = String(value ?? "").trim();
    if (apiName) known.add(apiName);
  };
  for (const entry of entries) {
    if (entry.toolName === "entity_catalog_query" && entry.value?.entityType === "item") {
      for (const request of entry.value?.resolution?.requests ?? []) {
        if (request?.status !== "resolved") continue;
        for (const candidate of request.candidates ?? []) add(candidate?.apiName);
      }
      for (const result of entry.value?.results ?? []) add(result?.apiName);
    }
    if (entry.toolName === "item_details") add(entry.value?.apiName);
    if (entry.toolName === "item_details_batch") {
      for (const item of entry.value?.items ?? []) add(item?.apiName);
    }
    if (entry.toolName === "unit_builds_batch") {
      for (const result of entry.value?.results ?? []) {
        for (const option of result?.buildOptions ?? []) {
          for (const item of option?.items ?? []) add(typeof item === "string" ? item : item?.apiName);
        }
      }
      for (const item of entry.value?.itemContentionPlan?.contestedItems ?? []) {
        add(item?.itemRef?.apiName);
      }
    }
    if (entry.toolName === "comps_rankings") {
      for (const result of entry.value?.results ?? []) {
        for (const member of result?.members ?? []) {
          for (const item of member?.itemizationEvidence?.items ?? []) add(item);
        }
      }
    }
  }
  return known;
}

function sameUnitBuildBatchScope(entry, action) {
  const expectedEntities = (action.arguments?.entities ?? []).map((entity) => String(entity?.apiName ?? ""));
  const priorEntities = (entry.value?.query?.entities ?? entry.value?.results ?? [])
    .map((entity) => String(entity?.apiName ?? entity?.unit?.apiName ?? ""));
  if (
    expectedEntities.length !== priorEntities.length
    || expectedEntities.some((apiName, index) => apiName !== priorEntities[index])
  ) return false;
  const expectedCompositionId = String(action.arguments?.compositionId ?? "");
  const priorCompositionId = String(entry.value?.query?.compositionId ?? "");
  return !expectedCompositionId || expectedCompositionId === priorCompositionId;
}

function explicitUnitBuildConstraintRequest(request = {}) {
  return /(?:固定|锁定|保留|排除|不考虑|不要|去掉|移除|分配给|给.{0,12}(?:之后|以后|后)|\b(?:lock|locked|exclude|excluded|without|remove|assign|fixed)\b)/iu
    .test(String(request.input ?? request.question ?? ""));
}

function validateUnitBuildBatchConstraintAction(action, ledger, request) {
  if (action.tool !== "unit_builds_batch") return { valid: true, errors: [] };
  const constraints = unitBuildBatchConstraintItems(action);
  const constrainedItems = [...new Set([...constraints.lockedItems, ...constraints.excludedItems])];
  if (!constrainedItems.length) return { valid: true, errors: [] };
  const entries = ledger.snapshot().entries;
  const errors = [];
  const overlap = constraints.lockedItems.filter((apiName) => constraints.excludedItems.includes(apiName));
  if (overlap.length) {
    errors.push("unit_builds_batch constraints cannot lock and exclude the same item");
  }
  const explicitConstraintIntent = explicitUnitBuildConstraintRequest(request);
  if (!explicitConstraintIntent) {
    errors.push("unit_builds_batch constraints require an explicit user lock or exclusion instruction");
  }
  const knownItems = knownItemApiNames(entries);
  const ungrounded = constrainedItems.filter((apiName) => !knownItems.has(apiName));
  if (ungrounded.length) {
    errors.push("unit_builds_batch constraint items require prior resolved item or build evidence");
  }
  const baseline = entries.findLast((entry) => {
    if (entry.toolName !== "unit_builds_batch" || !sameUnitBuildBatchScope(entry, action)) return false;
    const priorConstraints = entry.value?.query?.constraints ?? entry.value?.constraints ?? {};
    return !(priorConstraints.lockedItems?.length || priorConstraints.excludedItems?.length);
  });
  if (!baseline) {
    errors.push("constrained unit_builds_batch requires prior unconstrained evidence for the same unit scope");
  }
  return { valid: errors.length === 0, errors };
}

function validateCompositionReplacementAction(action, ledger, request) {
  if (![
    "composition_change_evaluation",
    "composition_replacement_evaluation"
  ].includes(action.tool)) {
    return { valid: true, errors: [] };
  }
  const legacyReplacement = action.tool === "composition_replacement_evaluation";
  const operation = legacyReplacement ? "replace" : String(action.arguments?.operation ?? "");
  const snapshot = ledger.snapshot().entries.filter((entry) => entry.temporalStatus !== "historical");
  const compositionId = String(action.arguments?.compositionId ?? "");
  const targetApiName = String(action.arguments?.targetApiName ?? "");
  const incomingApiName = String(
    legacyReplacement
      ? action.arguments?.replacementApiName
      : action.arguments?.incomingApiName
    ?? ""
  );
  const targetRequired = operation === "remove" || operation === "replace";
  const incomingRequired = operation === "add" || operation === "replace";
  const compositionEntry = snapshot.find((entry) => (
    entry.toolName === "comps_rankings"
    && entry.value?.resolution?.status === "resolved"
    && (entry.value?.results ?? []).some((result) => (
      String(result.compositionRef?.compId ?? "") === compositionId
    ))
  ));
  const composition = compositionEntry?.value?.results?.find((result) => (
    String(result.compositionRef?.compId ?? "") === compositionId
  ));
  const catalogResolved = (apiName) => snapshot.some((entry) => (
    entry.toolName === "entity_catalog_query"
    && entry.value?.entityType === "unit"
    && (entry.value?.resolution?.requests ?? []).some((resolution) => (
      resolution.status === "resolved"
      && resolution.candidates?.length === 1
      && String(resolution.candidates[0]?.apiName ?? "") === apiName
    ))
  ));
  const detailResolved = (apiName) => snapshot.some((entry) => (
    entry.toolName === "unit_details"
    && entry.value?.status === "found"
    && String(entry.value?.apiName ?? "") === apiName
  ));
  const errors = [];
  if (!["add", "remove", "replace"].includes(operation)) {
    errors.push("composition change operation must be add, remove, or replace");
  }
  if (targetRequired && !targetApiName) {
    errors.push(`${operation} composition change requires targetApiName`);
  }
  if (incomingRequired && !incomingApiName) {
    errors.push(`${operation} composition change requires incomingApiName`);
  }
  if (!legacyReplacement && operation === "add" && targetApiName) {
    errors.push("add composition change must not include targetApiName");
  }
  if (!legacyReplacement && operation === "remove" && incomingApiName) {
    errors.push("remove composition change must not include incomingApiName");
  }
  if (!compositionEntry) {
    errors.push("compositionId must reference prior resolved current comps_rankings evidence");
  }
  if (targetRequired && targetApiName && !catalogResolved(targetApiName)) {
    errors.push("targetApiName requires prior resolved unit entity_catalog_query evidence");
  }
  if (incomingRequired && incomingApiName && !catalogResolved(incomingApiName)) {
    errors.push("incomingApiName requires prior resolved unit entity_catalog_query evidence");
  }
  if (targetRequired && targetApiName && !detailResolved(targetApiName)) {
    errors.push("targetApiName requires prior current unit_details evidence");
  }
  if (incomingRequired && incomingApiName && !detailResolved(incomingApiName)) {
    errors.push("incomingApiName requires prior current unit_details evidence");
  }
  if (String(action.arguments?.seasonContextId ?? "") !== String(request.seasonContextId ?? "")) {
    errors.push("composition change seasonContextId must match the current request");
  }
  return { valid: errors.length === 0, errors };
}

function validateCompositionTacticalDetailsAction(action, ledger, request) {
  if (action.tool !== "composition_tactical_details") return { valid: true, errors: [] };
  const entries = ledger.snapshot().entries.filter((entry) => entry.temporalStatus !== "historical");
  const compositionId = String(action.arguments?.compositionId ?? "");
  const composition = entries
    .filter((entry) => entry.toolName === "comps_rankings" && entry.value?.resolution?.status === "resolved")
    .flatMap((entry) => entry.value?.results ?? [])
    .find((result) => String(result.tacticalDetailQueryPlan?.compositionId ?? "") === compositionId);
  const plan = composition?.tacticalDetailQueryPlan ?? null;
  const actualUnits = (action.arguments?.units ?? []).map(String);
  const expectedUnits = (plan?.units ?? []).map(String);
  const errors = [];
  if (!composition) errors.push("compositionId must reference prior resolved current comps_rankings evidence");
  if (plan?.status !== "ready") errors.push("composition does not have a ready tacticalDetailQueryPlan");
  if (String(action.arguments?.clusterId ?? "") !== String(plan?.clusterId ?? "")) {
    errors.push("clusterId must exactly match tacticalDetailQueryPlan");
  }
  if (
    actualUnits.length !== expectedUnits.length
    || actualUnits.some((apiName, index) => apiName !== expectedUnits[index])
  ) {
    errors.push("units must exactly match tacticalDetailQueryPlan in order");
  }
  if (
    String(action.arguments?.seasonContextId ?? "") !== String(plan?.seasonContextId ?? "")
    || String(action.arguments?.seasonContextId ?? "") !== String(request.seasonContextId ?? "")
  ) {
    errors.push("seasonContextId must match the current request and tacticalDetailQueryPlan");
  }
  return { valid: errors.length === 0, errors };
}

function displayNameForBuildResult(result = {}) {
  return String(
    result.unit?.displayName
    ?? result.name
    ?? result.displayName
    ?? result.apiName
    ?? ""
  ).trim();
}

function buildConstrainedBatchFallback(entries, buildEntries) {
  const constrainedEntry = buildEntries.findLast((entry) => {
    const constraints = entry.value?.query?.constraints ?? entry.value?.constraints ?? {};
    return constraints.lockedItems?.length || constraints.excludedItems?.length;
  });
  if (!constrainedEntry) return null;
  const value = constrainedEntry.value ?? {};
  const constraints = value.query?.constraints ?? value.constraints ?? {};
  const lockedItems = (constraints.lockedItems ?? []).map(String);
  const excludedItems = (constraints.excludedItems ?? []).map(String);
  const itemNames = new Map();
  for (const entry of entries) {
    for (const item of entry.value?.itemContentionPlan?.contestedItems ?? []) {
      const apiName = String(item.itemRef?.apiName ?? "");
      const name = String(item.itemRef?.name ?? "");
      if (apiName && name) itemNames.set(apiName, name);
    }
    for (const item of entry.value?.items ?? []) {
      const apiName = String(item.apiName ?? "");
      const name = String(item.name ?? item.displayName ?? "");
      if (apiName && name) itemNames.set(apiName, name);
    }
  }
  const itemLabel = (apiName) => {
    const name = itemNames.get(apiName);
    return name ? `“${name}”（${apiName}）` : apiName;
  };
  const constraintParts = [];
  if (excludedItems.length) {
    constraintParts.push(`排除${excludedItems.map(itemLabel).join("、")}`);
  }
  if (lockedItems.length) {
    constraintParts.push(`锁定${lockedItems.map(itemLabel).join("、")}`);
  }

  const results = Array.isArray(value.results) ? value.results : [];
  const successfulResults = results.filter((result) => (
    result?.available === true && result.buildOptions?.length
  ));
  const failedResults = results.filter((result) => result?.available === false);
  const returnedOptions = successfulResults.flatMap((result) => result.buildOptions ?? []);
  const auditChanges = successfulResults.flatMap((result) => {
    const audit = result.constraintAudit;
    if (
      !Number.isInteger(audit?.eligibleBeforeConstraints)
      || !Number.isInteger(audit?.eligibleAfterConstraints)
    ) return [];
    const name = displayNameForBuildResult(result) || "该成员";
    return [`${name}候选行 ${audit.eligibleBeforeConstraints}→${audit.eligibleAfterConstraints}`];
  });
  const failedNames = [...new Set(failedResults.map(displayNameForBuildResult).filter(Boolean))];
  const coverageText = failedNames.length
    ? `${failedNames.map((name) => `“${name}”`).join("、")}的构筑数据本次不可用；因此证据覆盖不完整，无法判断整个阵容在该约束下的完整出装结果，整个阵容可能仍有未观测情况。`
    : "本次目标成员均取得了可验证的约束后构筑数据。";
  const resultText = returnedOptions.length
    ? `约束后仍返回 ${returnedOptions.length} 个可验证构筑选项。`
    : "约束后没有返回匹配的可验证构筑，不能据此推荐替代方案。";
  const auditText = auditChanges.length
    ? `约束审计显示过滤在排序前生效：${auditChanges.join("；")}。`
    : "约束已在来源行排序前应用，但本次没有足够的成功成员行数可供比较。";
  return {
    answer: `已按相同阵容、成员顺序和统计范围重新查询，并${constraintParts.join("、")}。${auditText}${resultText}${coverageText}`,
    evidenceIds: buildEntries
      .filter((entry) => entry.temporalStatus !== "historical")
      .map((entry) => entry.evidenceId)
  };
}

export function buildConstrainedBatchEvidenceFallback(ledger) {
  const entries = ledger.snapshot().entries;
  return buildConstrainedBatchFallback(
    entries,
    entries.filter((entry) => entry.toolName === "unit_builds_batch")
  );
}

export function buildInsufficientEvidenceFallback(ledger) {
  const entries = ledger.snapshot().entries;
  const buildEntries = entries.filter((entry) => entry.toolName === "unit_builds_batch");
  const constrainedFallback = buildConstrainedBatchEvidenceFallback(ledger);
  if (constrainedFallback) return constrainedFallback;
  const partialFallback = buildGeneralEvidenceFallback(ledger, "完整回答的证据仍不足，以上只覆盖本次已经确认的部分。");
  if (partialFallback) return partialFallback;
  const unavailableResults = buildEntries.flatMap((entry) => (
    Array.isArray(entry.value?.results)
      ? entry.value.results.filter((result) => result?.available === false)
      : []
  ));
  const names = [...new Set(unavailableResults.map(displayNameForBuildResult).filter(Boolean))];
  const risks = buildEntries.flatMap((entry) => (
    Array.isArray(entry.value?.source?.risks) ? entry.value.source.risks : []
  ));
  const warnings = unavailableResults.map((result) => String(result.warning ?? ""));
  const failureText = [...risks, ...warnings].join(" ");
  const timedOut = /(?:timed?\s*out|timeout|超时)/iu.test(failureText);
  const provider = buildEntries
    .map((entry) => String(entry.value?.source?.provider ?? "").trim())
    .find(Boolean);
  const evidenceIds = (buildEntries.length ? buildEntries : entries)
    .filter((entry) => entry.temporalStatus !== "historical")
    .map((entry) => entry.evidenceId);

  if (names.length) {
    const subject = names.map((name) => `“${name}”`).join("、");
    const source = provider ? `${provider} ` : "";
    const failure = timedOut ? "请求超时" : "暂时不可用";
    return {
      answer: `已识别到${subject}，但当前 ${source}出装统计${failure}，证据不足，暂时无法生成可靠的当前版本出装方案。请稍后重试。`,
      evidenceIds
    };
  }

  return {
    answer: "当前可用数据证据不足，暂时无法可靠回答这个问题。请稍后重试。",
    evidenceIds
  };
}

function trendCompName(row) {
  return String(row?.name ?? row?.compositionRef?.name ?? row?.compId ?? "未知阵容").trim();
}

function trendPlacementLabel(row, direction) {
  const change = row?.trend?.avgPlacementChange;
  if (typeof change !== "number" || !Number.isFinite(change)) return "";
  return direction === "rising"
    ? `（平均名次改善 ${Math.abs(change).toFixed(2)}）`
    : `（平均名次变差 ${Math.abs(change).toFixed(2)}）`;
}

function trendPopularityLabel(row) {
  const selectionRate = row?.stats?.selectionRate;
  return typeof selectionRate === "number" && Number.isFinite(selectionRate)
    ? `（选取率 ${(selectionRate * 100).toFixed(1)}%）`
    : "";
}

function trendRowsText(rows, formatter) {
  return rows.slice(0, 3)
    .map((row) => `${trendCompName(row)}${formatter(row)}`)
    .join("、");
}

const SELECTION_RATE_LEADER_SIGNAL = /(?:(?:选择率|选取率|出场率).{0,18}(?:最高|第一|第\s*1)|(?:最高|第一|第\s*1).{0,18}(?:选择率|选取率|出场率)|(?:选择率|选取率)排行|最热门)/u;
const WIN_RATE_LEADER_SIGNAL = /(?:(?:吃鸡率|登顶率|胜率).{0,18}(?:最高|第一|第\s*1)|(?:最高|第一|第\s*1).{0,18}(?:吃鸡率|登顶率|胜率))/u;
const SELECTION_RATE_EXPLANATION_SIGNAL = /(?:同行|内卷|抢牌|装备竞争|竞争更激烈)/u;
const WIN_RATE_EXPLANATION_SIGNAL = /(?:夺冠上限|吃鸡上限|成型后的?上限|上限更高)/u;

export function enrichMetricLeaderInterpretations(answer) {
  const text = String(answer ?? "").trim();
  if (!text) return text;
  let selectionExplained = SELECTION_RATE_EXPLANATION_SIGNAL.test(text);
  let winExplained = WIN_RATE_EXPLANATION_SIGNAL.test(text);
  const clauses = text.match(/[^。！？；\n]+[。！？；]?|\n+/gu) ?? [text];
  return clauses.map((clause) => {
    if (/^\n+$/u.test(clause)) return clause;
    const additions = [];
    if (!selectionExplained && SELECTION_RATE_LEADER_SIGNAL.test(clause)) {
      additions.push("选择率领先说明该阵容当前热度最高，实战中更可能遇到同行，抢牌和关键装备竞争也可能更激烈。");
      selectionExplained = true;
    }
    if (!winExplained && WIN_RATE_LEADER_SIGNAL.test(clause)) {
      additions.push("吃鸡率领先说明该阵容成型后的夺冠上限更高，但不代表吃分最稳定，稳定性仍需结合前四率判断。");
      winExplained = true;
    }
    return additions.length ? `${clause}\n${additions.join("\n")}` : clause;
  }).join("").trim();
}

export function buildCompositionTrendFallback(ledger) {
  const entry = ledger.snapshot().entries.findLast((candidate) => (
    candidate.temporalStatus !== "historical"
    && candidate.toolName === "comps_trends"
    && candidate.value?.type === "comp_trends"
  ));
  if (!entry) return null;
  const value = entry.value;
  const requestedDirection = value.requestedDirection ?? value.query?.trendDirection ?? null;
  const rising = Array.isArray(value.rising) ? value.rising : [];
  const falling = Array.isArray(value.falling) ? value.falling : [];
  const popularity = Array.isArray(value.rankings?.popularity) ? value.rankings.popularity : [];
  if (requestedDirection === "rising" && !rising.length) return null;
  if (requestedDirection === "falling" && !falling.length) return null;
  if (!requestedDirection && !rising.length && !falling.length && !popularity.length) return null;

  const sections = [];
  if (requestedDirection !== "falling") {
    sections.push(rising.length
      ? `上升阵容：${trendRowsText(rising, (row) => trendPlacementLabel(row, "rising"))}`
      : falling.length
        ? "上升阵容：当前没有检测到符合条件的阵容"
        : "上升/下降变化榜：当前暂无可用数据");
  }
  if (requestedDirection !== "rising" && falling.length) {
    sections.push(`下降阵容：${trendRowsText(falling, (row) => trendPlacementLabel(row, "falling"))}`);
  }
  if (!requestedDirection && popularity.length) {
    sections.push(`选取率排行：${trendRowsText(popularity, trendPopularityLabel)}`);
  }
  return {
    answer: enrichMetricLeaderInterpretations(
      `今日阵容趋势中，${sections.join("；")}。各榜单按当前返回结果独立展示。`
    ),
    evidenceIds: [entry.evidenceId]
  };
}

function buildGeneralEvidenceFallback(ledger, explanation) {
  const entries = ledger.snapshot().entries;
  return partialEvidenceSummary(entries).findings.length
    ? buildPartialEvidenceAnswer(entries, { explanation })
    : null;
}

function buildAvailableEvidenceFallback(ledger) {
  const entries = ledger.snapshot().entries;
  const buildEntries = entries.filter((entry) => entry.toolName === "unit_builds_batch");
  const results = buildEntries.flatMap((entry) => (
    Array.isArray(entry.value?.results)
      ? entry.value.results.filter((result) => result?.available === true && result.buildOptions?.length)
      : []
  ));
  if (!results.length) return null;
  const summary = partialEvidenceSummary(buildEntries);
  if (!summary.findings.length) return null;
  return {
    ...buildPartialEvidenceAnswer(buildEntries, { explanation: "出装机制解读尚未完成，现有统计不能解释装备效果或完整玩法。" }),
    findings: summary.findings
  };
}

function buildSingleUnitBuildFallback(ledger) {
  const entries = ledger.snapshot().entries;
  const entry = entries.findLast((candidate) => (
    candidate.toolName === "unit_builds"
    && candidate.temporalStatus !== "historical"
    && Array.isArray(candidate.value?.cards)
    && candidate.value.cards.length > 0
  ));
  if (!entry) return null;
  const value = entry.value;
  const unitName = value.unit?.name ?? value.query?.unitName ?? "该棋子";
  const cards = value.cards.slice(0, 3);
  const cardText = cards.map((card) => {
    const items = (card.items ?? []).map((item) => item.name ?? item.apiName).filter(Boolean).join("、");
    const stats = card.stats ?? {};
    return `${card.title ?? "方案"}：${items || "装备数据"}（场次 ${stats.games ?? "-"}，平均名次 ${stats.avg ?? "-"}，前四率 ${stats.top4 ?? "-"}，登顶率 ${stats.win ?? "-"}）`;
  }).join("；");
  return {
    answer: `${unitName}当前可参考的出装：${cardText}。`,
    evidenceIds: [entry.evidenceId]
  };
}

function rankingPercent(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? `${numeric}%` : "-";
}

export function buildSingleUnitItemRankingFallback(ledger) {
  const entry = ledger.snapshot().entries.findLast((candidate) => (
    candidate.toolName === "unit_builds"
    && candidate.temporalStatus !== "historical"
    && candidate.value?.type === "unit_item_rankings"
    && Array.isArray(candidate.value?.itemRankings)
    && candidate.value.itemRankings.length > 0
  ));
  if (!entry) return null;
  const value = entry.value;
  const unitName = value.unit?.name ?? value.query?.unitName ?? "该棋子";
  const categoryNames = { ordinary_completed: "普通装备", artifact: "神器", radiant: "光明装备", emblem: "纹章", support: "辅助装备", set_special: "赛季特殊装备" };
  const categoryLabel = (value.query?.itemCategories ?? []).map((category) => categoryNames[category]).filter(Boolean).join(" + ");
  const rows = value.itemRankings.slice(0, 6).map((item, index) => {
    const category = item.category === "artifact" ? "（神器）" : "";
    const stats = item.stats ?? {};
    return `${index + 1}. ${item.name ?? item.apiName ?? "装备"}${category} `
      + `前四率${rankingPercent(stats.top4)}、吃鸡率${rankingPercent(stats.win)}、平均名次${stats.avg ?? "-"}、样本${stats.games ?? "-"}`;
  });
  return {
    answer: `${unitName}单装备排行榜${categoryLabel ? `（${categoryLabel}）` : ""}：${rows.join("；")}。`,
    evidenceIds: [entry.evidenceId]
  };
}

export function buildItemContentionFallback(ledger) {
  const entry = ledger.snapshot().entries.findLast((candidate) => (
    candidate.toolName === "unit_builds_batch"
    && candidate.value?.itemContentionPlan
    && candidate.temporalStatus !== "historical"
  ));
  if (!entry) return null;
  const plan = entry.value.itemContentionPlan;
  const successfulNames = (plan.successfulUnits ?? plan.eligibleUnits ?? [])
    .map((unit) => unit.name ?? unit.apiName)
    .filter(Boolean);
  const failedNames = (plan.failedUnits ?? [])
    .map((failure) => failure.unit?.name ?? failure.unit?.apiName)
    .filter(Boolean);
  const successfulSubject = successfulNames.length
    ? successfulNames.map((name) => `“${name}”`).join("、")
    : "已成功返回的成员";
  const failedSubject = failedNames.length
    ? failedNames.map((name) => `“${name}”`).join("、")
    : "其他候选成员";
  const coverageWarning = plan.coverageStatus === "partial"
    ? `${failedSubject}的构筑数据本次不可用，因此无法判断整个阵容是否还存在其他装备冲突。`
    : "";

  if (plan.status === "available") {
    const conflicts = (plan.contestedItems ?? []).map((item) => {
      const itemName = item.itemRef?.name ?? item.itemRef?.apiName ?? "该装备";
      const participantNames = (item.participants ?? [])
        .map((participant) => participant.unitRef?.name ?? participant.unitRef?.apiName)
        .filter(Boolean);
      return `${itemName}（${participantNames.join("、")}）`;
    }).filter(Boolean);
    if (!conflicts.length) return null;
    return {
      answer: `当前构筑数据已检测到装备竞争：${conflicts.join("；")}。${coverageWarning}装备优先级未评估，不能据此判断必须优先给谁。`,
      evidenceIds: [entry.evidenceId]
    };
  }
  if (plan.status === "no_contention") {
    return {
      answer: plan.coverageStatus === "partial"
        ? `在已成功取得构筑数据的${successfulSubject}中，暂未检测到共享装备竞争；${coverageWarning}`
        : `在本次纳入分析且成功返回构筑数据的${successfulSubject}中，未检测到共享装备竞争。该结论仅覆盖当前统计构筑选项。`,
      evidenceIds: [entry.evidenceId]
    };
  }
  if (plan.status === "insufficient_build_data") {
    return {
      answer: `当前只有${Number(plan.successfulUnitCount ?? successfulNames.length)}名阵容成员取得有效构筑数据，不足以判断阵容内是否存在装备竞争。${coverageWarning}`,
      evidenceIds: [entry.evidenceId]
    };
  }
  return null;
}

export function buildCompositionReplacementFallback(ledger) {
  const entry = ledger.snapshot().entries.findLast((candidate) => (
    ["composition_change_evaluation", "composition_replacement_evaluation"].includes(
      candidate.toolName
    )
    && candidate.temporalStatus !== "historical"
  ));
  if (!entry) return null;
  const value = entry.value ?? {};
  const operation = value.operation
    ?? (entry.toolName === "composition_replacement_evaluation" ? "replace" : null);
  const compositionName = value.compositionRef?.name ?? "当前阵容";
  const targetName = value.target?.name ?? value.target?.apiName ?? "目标棋子";
  const incoming = value.incoming ?? value.replacement;
  const incomingName = incoming?.name ?? incoming?.apiName ?? "新增棋子";
  if (value.status === "invalid_target") {
    return {
      answer: `${targetName}不是“${compositionName}”的阵容成员，因此无法执行本次${operation === "remove" ? "下人" : "换人"}评估。`,
      evidenceIds: [entry.evidenceId]
    };
  }
  if (["invalid_incoming", "invalid_replacement", "invalid_change", "invalid_operation"].includes(value.status)) {
    const reason = ["incoming_already_in_composition", "replacement_already_in_composition"].includes(
      value.failureReason
    )
      ? `${incomingName}已经是“${compositionName}”的阵容成员，因此本次变更不成立。`
      : ["incoming_matches_target", "replacement_matches_target"].includes(value.failureReason)
        ? `${targetName}与${incomingName}是同一名棋子，因此阵容不会发生变化。`
        : `当前官方棋子证据或参数无法支持本次${operation === "add" ? "加人" : operation === "remove" ? "下人" : "换人"}评估。`;
    return { answer: reason, evidenceIds: [entry.evidenceId] };
  }
  if (value.status !== "evaluated") return null;
  const changeText = (delta) => {
    const beforeTier = Number(delta.beforeBreakpoint?.tierIndex ?? 0);
    const afterTier = Number(delta.afterBreakpoint?.tierIndex ?? 0);
    if (delta.breakpointChange === "activated") return `由未激活变为第${afterTier}档`;
    if (delta.breakpointChange === "deactivated") return `由第${beforeTier}档变为未激活`;
    if (delta.breakpointChange === "advanced") return `由第${beforeTier}档升至第${afterTier}档`;
    if (delta.breakpointChange === "regressed") return `由第${beforeTier}档降至第${afterTier}档`;
    return "激活档位未变化";
  };
  const deltas = (value.traitDeltas ?? []).map((delta) => (
    `${delta.traitRef?.name ?? delta.traitRef?.apiName ?? "羁绊"} ${delta.beforeCount}→${delta.afterCount}（${changeText(delta)}）`
  ));
  const actionText = operation === "add"
    ? `向“${compositionName}”加入${incomingName}`
    : operation === "remove"
      ? `从“${compositionName}”移除${targetName}`
      : `将${targetName}替换为${incomingName}`;
  return {
    answer: `${actionText}后的确定性结构变化：${deltas.length ? deltas.join("；") : "没有羁绊数量或档位变化"}。该评估不包含强弱结论。`,
    evidenceIds: [entry.evidenceId]
  };
}

function buildRejectedNarrativeFallback(ledger) {
  return buildConstrainedBatchEvidenceFallback(ledger)
    ?? buildItemContentionFallback(ledger)
    ?? buildSingleUnitItemRankingFallback(ledger)
    ?? buildSingleUnitBuildFallback(ledger)
    ?? buildAvailableEvidenceFallback(ledger)
    ?? buildPartialEvidenceAnswer(ledger.snapshot().entries);
}

export class ReactLoop {
  constructor(options = {}) {
    if (typeof options.decisionProvider !== "function") {
      throw new TypeError("ReactLoop requires a decisionProvider");
    }
    if (!options.registry) throw new TypeError("ReactLoop requires a ToolRegistry");
    if (!options.toolExecutor) throw new TypeError("ReactLoop requires a ToolExecutor");
    this.decisionProvider = options.decisionProvider;
    this.registry = options.registry;
    this.toolExecutor = options.toolExecutor;
    this.handlers = { ...(options.handlers ?? {}) };
    this.resolveHandler = options.resolveHandler ?? null;
    this.availableToolNames = new Set(
      (options.availableToolNames ?? Object.keys(this.handlers)).map(String)
    );
    for (const name of this.availableToolNames) {
      if (!this.registry.get(name)) {
        throw new TypeError(`Available ReAct tool is not registered: ${name}`);
      }
    }
    this.createId = options.createId ?? randomUUID;
    this.now = options.now ?? Date.now;
    this.budget = normalizeReactLoopBudget(options.budget);
    this.groundingMode = normalizeGroundingMode(options.groundingMode);
    this.validateEvidence = options.validateEvidence ?? validateToolEvidence;
  }

  async run(request = {}, context = {}) {
    const budget = normalizeReactLoopBudget({ ...this.budget, ...(context.budget ?? {}) });
    const groundingMode = normalizeGroundingMode(context.groundingMode ?? this.groundingMode);
    const state = new ReactWorkingState(request, budget);
    const ledger = new EvidenceLedger({
      createId: context.createEvidenceId ?? this.createId,
      now: this.now,
      validate: this.validateEvidence
    });
    const duplicateGuard = new DuplicateCallGuard();
    const runId = String(context.run?.runId ?? context.runId ?? this.createId());
    const onEvent = context.onEvent ?? null;
    let insufficientFinishRepairCount = 0;
    let sufficientFinishRepairCount = 0;
    let directAnswerRepairCount = 0;
    let responseLanguageRepairCount = 0;
    let consecutiveToolFailures = 0;
    let modelConclusion = null;
    const failuresByCapability = new Map();
    let sequence = 0;
    let recoveryClosed = false;
    const assertRecoveryActive = () => {
      if (!context.registerDeadlineRecovery) return;
      context.signal?.throwIfAborted();
      context.run?.assertActive?.();
    };
    const emit = (type, data = {}) => {
      if (recoveryClosed) return null;
      const event = {
        schemaVersion: REACT_STREAM_EVENT_SCHEMA_VERSION,
        runId,
        sequence: ++sequence,
        type,
        timestamp: new Date(this.now()).toISOString(),
        data: structuredClone(data)
      };
      try {
        onEvent?.(event);
      } catch {
        // Observability must never change the run result.
      }
      return event;
    };
    const terminate = (terminationReason, extra = {}) => {
      state.terminate(terminationReason);
      emit("termination", { terminationReason, ...extra });
      return {
        schemaVersion: "react-run-result.v1",
        status: extra.status ?? "failed",
        terminationReason,
        answer: extra.answer ?? null,
        answerOrigin: extra.answerOrigin ?? null,
        modelConclusion: modelConclusion ? structuredClone(modelConclusion) : null,
        narrative: extra.narrative ?? null,
        narrativeWarnings: extra.narrativeWarnings ?? [],
        groundingAudit: extra.groundingAudit ?? null,
        question: extra.question ?? null,
        missingFields: extra.missingFields ?? [],
        clarificationContext: extra.clarificationContext ?? null,
        evidenceIds: extra.evidenceIds ?? [],
        evidence: ledger.snapshot().entries,
        observations: structuredClone(state.observations),
        warnings: [...state.warnings],
        safetyMetrics: {
          actualToolCalls: state.toolCallCount,
          uniqueToolFingerprints: duplicateGuard.size,
          duplicateCallsBlocked: state.duplicateCallsBlocked,
          decisions: state.decisions.length,
          progressDecisions: state.progressDecisionCount,
          maxConsecutiveNoProgress: state.maxObservedConsecutiveNoProgress,
          toolFailures: state.toolFailureCount
        }
      };
    };
    const terminateForNoProgress = (reason = "no_progress") => {
      const entries = ledger.snapshot().entries.filter((entry) => entry.temporalStatus !== "historical");
      const currentLedger = { snapshot: () => ({ entries }) };
      const available = buildConstrainedBatchEvidenceFallback(currentLedger)
        ?? buildItemContentionFallback(currentLedger)
        ?? buildSingleUnitItemRankingFallback(currentLedger)
        ?? buildSingleUnitBuildFallback(currentLedger)
        ?? buildAvailableEvidenceFallback(currentLedger);
      const stopExplanation = reason === "duplicate_call"
        ? "模型尝试重复同一查询，但没有新的条件或证据可支持再次执行；系统已拦截重复调用。"
        : reason === "capability_failure_circuit_open"
          ? "同一查询能力已连续失败，系统已停止继续调用该能力。"
          : reason === "tool_failure_circuit_open"
            ? "多个工具连续失败，系统已停止继续执行，避免无效重试。"
            : reason === "clarification_loop_blocked"
              ? "系统已拦截重复追问，避免在缺少对应统计工具或已确认上下文后继续循环反问。"
              : reason === "runaway_loop_fuse"
                ? "任务在较长的决策链中仍未形成可交付结论，系统已触发异常循环熔断。"
                : "连续步骤没有产生新的有效证据或可交付结论，系统已停止继续执行。";
      const fallback = reason === "clarification_loop_blocked" && entries.length === 0
        ? {
          answer: String(request.locale ?? "zh-CN").toLowerCase().startsWith("en")
            ? "No further clarification will be asked. Current data tools do not directly cover that granular detail (such as turn-by-turn economy tactics). You can ask for a specific composition's early transition boards, leveling/reroll pace, positioning, augments, or a champion's item builds."
            : "不再继续追问。当前数据工具暂未直接覆盖该细分问题（例如精细的对局阶段经济操作）；你可以直接指定具体阵容名称查看前期 4~7 级过渡、拉人口与 D 牌节奏、站位与强化符文，或查询具体英雄的出装数据。",
          evidenceIds: []
        }
        : buildPartialEvidenceAnswer(entries, {
          fallback: available,
          observations: state.observations,
          explanation: `${stopExplanation}完整回答仍缺少经过校验的补充结论；以上信息仅覆盖本次已确认的部分。`
        });
      state.warn(reason);
      emit("answer", {
        answer: fallback.answer,
        evidenceIds: fallback.evidenceIds,
        reasonCode: entries.length ? "partial_evidence" : "insufficient_evidence",
        narrativeAccepted: false,
        systemFallback: true
      });
      return terminate(reason, {
        status: "completed_with_warning",
        answer: fallback.answer,
        evidenceIds: fallback.evidenceIds,
        answerOrigin: "system_evidence_fallback"
      });
    };

    // Registered only by an explicitly opted-in ChatAgent. Take the snapshot
    // synchronously after the runtime stops, before any late promise can resume.
    context.registerDeadlineRecovery?.((error) => {
      if (recoveryClosed) return null;
      if (error.code !== "run_timed_out" || state.terminationReason) {
        recoveryClosed = true;
        return null;
      }
      const entries = currentDeadlineEvidence(ledger.snapshot().entries, this.now(), state.seasonContextId);
      if (!entries.length) { recoveryClosed = true; return null; }
      const evidenceIds = entries.map((entry) => entry.evidenceId);
      const safeLedger = { snapshot: () => ({ entries }) };
      const { answer } = buildPartialEvidenceAnswer(entries, {
        observations: state.observations,
        fallback: buildConstrainedBatchEvidenceFallback(safeLedger)
          ?? buildItemContentionFallback(safeLedger)
          ?? buildSingleUnitItemRankingFallback(safeLedger)
          ?? buildSingleUnitBuildFallback(safeLedger)
          ?? buildAvailableEvidenceFallback(safeLedger),
        explanation: "本次查询已超时，以上为截止前取得并通过校验的部分结果；未完成的补充解读仍缺少证据，无法作为完整建议。"
      });
      state.warn("deadline_partial_evidence");
      emit("answer", { answer, evidenceIds, reasonCode: "partial_evidence", narrativeAccepted: false, systemFallback: true });
      const result = terminate("deadline_exceeded", { status: "completed_with_warning", answer,
        evidenceIds, answerOrigin: "system_evidence_fallback" });
      // Do not expose any unaccepted model conclusion as an alternative answer.
      result.modelConclusion = null;
      recoveryClosed = true;
      return result;
    });

    emit("run_started", { budget });
    for (const promoted of request.bridgeContext?.promotedEvidence ?? []) {
      const addition = ledger.addHistorical(promoted);
      if (addition.added) {
        emit("evidence_promoted", {
          evidenceId: addition.entry.evidenceId,
          tool: addition.entry.toolName,
          type: addition.entry.type,
          source: addition.entry.source,
          temporalStatus: addition.entry.temporalStatus
        });
      }
    }
    if (request.bridgeContext?.warning) state.warn(request.bridgeContext.warning);
    if (request.bridgeContext?.requiredClarification) {
      const clarification = request.bridgeContext.requiredClarification;
      state.recordDecision({
        schemaVersion: "react-action.v1",
        type: "ask_user",
        question: clarification.question,
        missingFields: clarification.missingFields,
        reasonCode: "missing_context"
      });
      emit("decision", {
        type: "ask_user",
        tool: null,
        purposeCode: null,
        iteration: state.decisions.length,
        remainingBudget: {
          decisions: Math.max(0, budget.maxDecisions - state.decisions.length),
          toolCalls: null
        }
      });
      emit("ask_user", {
        question: clarification.question,
        missingFields: clarification.missingFields,
        reasonCode: "missing_context"
      });
      return terminate("ask_user", {
        status: "clarification_required",
        question: clarification.question,
        missingFields: clarification.missingFields
      });
    }
    const catalog = publicToolCatalog(this.registry, this.availableToolNames);

    while (state.decisions.length < budget.maxDecisions) {
      context.run?.assertActive?.();
      state.recordRuntimeState();
      const reviewFinish = state.decisions.length === 0 ? equipmentReviewFinish(ledger, request) : null;
      const continuation = state.decisions.length === 0 && this.availableToolNames.has("unit_builds")
        ? request.bridgeContext?.view?.equipmentQueryContinuation : null;
      const continuationAction = continuation ? { schemaVersion: "react-action.v1", type: "call_tool", tool: "unit_builds",
        arguments: { unit: continuation.apiName, ...continuation.filters },
        purposeCode: "retrieve_current_statistics" } : null;
      const variant = request.bridgeContext?.view?.akaliVariant;
      const variantLookup = variant && state.decisions.length === 0 && this.availableToolNames.has("entity_catalog_query")
        ? { schemaVersion: "react-action.v1", type: "call_tool", tool: "entity_catalog_query",
          arguments: { entityType: "unit", filters: { names: [variant.apiName ?? "阿卡丽"] } }, purposeCode: "retrieve_entity_details" } : null;
      let provided;
      try {
        provided = reviewFinish ?? continuationAction ?? variantLookup ?? await this.decisionProvider({
          schemaVersion: "react-decision-request.v1",
          state: state.snapshot(ledger),
          toolCatalog: catalog
        }, {
          signal: context.signal,
          runId
        });
        assertRecoveryActive();
      } catch (error) {
        assertRecoveryActive();
        if (error?.code === "llm_quota_exceeded") throw error;
        const normalized = safeError(error);
        emit("error", { code: normalized.code, message: normalized.message });
        const deterministicVideoAction = deterministicStrategyVideoFallback(
          request,
          this.availableToolNames,
          ledger
        );
        if (deterministicVideoAction) {
          state.warn("decision_provider_video_fallback");
          provided = { action: deterministicVideoAction };
        } else {
        const fallback = buildItemContentionFallback(ledger)
          ?? buildSingleUnitItemRankingFallback(ledger)
          ?? buildSingleUnitBuildFallback(ledger)
          ?? buildAvailableEvidenceFallback(ledger)
          ?? buildGeneralEvidenceFallback(ledger, "补充解读生成中断，以上仅为本次已确认的信息，完整回答仍需补全。");
        if (fallback) {
          state.warn("decision_provider_answer_fallback");
          emit("answer", {
            answer: fallback.answer,
            evidenceIds: fallback.evidenceIds,
            reasonCode: "sufficient_evidence",
            narrativeAccepted: false,
            systemFallback: true
          });
          return terminate("decision_provider_fallback", {
            status: "completed_with_warning",
            answer: fallback.answer,
            evidenceIds: fallback.evidenceIds,
            answerOrigin: "system_evidence_fallback"
          });
        }
        return terminate("decision_provider_failed", { status: "failed" });
        }
      }

      let candidate = confirmedEntityCatalogAction(request, this.availableToolNames, ledger)
        ?? provided?.action
        ?? provided;
      if (variant?.apiName && candidate?.tool === "entity_catalog_query" && candidate.arguments?.entityType === "unit"
        && Array.isArray(candidate.arguments.filters?.names)) {
        const filters = candidate.arguments.filters;
        candidate = { ...candidate, arguments: { ...candidate.arguments, filters: { ...filters,
          names: filters.names.map(name => /^(?:阿卡[丽莉]|akali)$/iu.test(name) ? variant.apiName : name) } } };
      }
      const validation = validateReactAction(candidate, {
        registry: this.registry,
        availableToolNames: this.availableToolNames
      });
      if (!validation.valid) {
        if (candidate?.type === "finish" && typeof candidate?.answer === "string" && candidate.answer.trim()) {
          modelConclusion = {
            schemaVersion: "react-model-conclusion.v1",
            answer: candidate.answer.trim(),
            reasonCode: typeof candidate.reasonCode === "string" ? candidate.reasonCode : null,
            evidenceIds: Array.isArray(candidate.evidenceIds)
              ? candidate.evidenceIds.map(String)
              : [],
            status: "rejected",
            validationErrors: validation.errors.map(String)
          };
        }
        state.recordDecision({
          schemaVersion: "react-action.v1",
          type: "rejected",
          errors: validation.errors
        });
        state.recordObservation({ type: "decision_rejected", errors: validation.errors });
        emit("decision_rejected", {
          iteration: state.decisions.length,
          errors: validation.errors.map((error) => String(error).slice(0, 200))
        });
        if (state.consecutiveNoProgress >= budget.maxConsecutiveNoProgress) {
          return terminateForNoProgress();
        }
        continue;
      }

      let action = applyNamedPerformanceItemScope(applyRequestBoundEquipmentScope(
        applyRequestBoundCompositionOverview(
          applyRequestBoundTrendDirection(
            applyRequestBoundVideoScope(validation.value, request),
            request
          ),
          request
        ),
        request
      ), ledger, request);
      state.recordDecision(action);
      emit("decision", decisionEventData(action, state, budget));

      const entityConfirmation = pendingEntityConfirmation(ledger, request);
      if (entityConfirmation) {
        emit("ask_user", entityConfirmation);
        return terminate("ask_user", {
          status: "clarification_required",
          question: entityConfirmation.question,
          missingFields: entityConfirmation.missingFields,
          clarificationContext: entityConfirmation.confirmationContext
        });
      }

      const equipmentClarificationErrors = unnecessaryEquipmentClarificationErrors(action, request, ledger);
      if (equipmentClarificationErrors.length) {
        state.recordObservation({
          type: "decision_rejected",
          actionType: "ask_user",
          errors: equipmentClarificationErrors,
          repairInstruction: "This is a category-wide single-item ranking (such as 神器 / artifact or 光明装备 / radiant). Only 神器 is the artifact category token; in 奥恩神器, 神器 supplies that category while 奥恩 alone remains the champion Ornn, and 光明装备 selects the radiant category. Do not ask for one item name and do not set performanceItem. Keep the champion from user conversation context and resolve it through entity_catalog_query; if the champion is not in the active season catalog, specify missingFields=['unit'] and state clearly that the champion is absent in this season. Otherwise call unit_builds with the requested category scope."
        }, { progress: false });
        emit("decision_rejected", {
          iteration: state.decisions.length,
          code: "unnecessary_equipment_item_clarification",
          errors: equipmentClarificationErrors,
          repairable: true
        });
        if (state.consecutiveNoProgress >= budget.maxConsecutiveNoProgress) {
          return terminateForNoProgress("unnecessary_equipment_item_clarification");
        }
        continue;
      }

      const seasonClarificationErrors = unnecessarySeasonClarificationErrors(action, request);
      if (seasonClarificationErrors.length) {
        state.recordObservation({
          type: "decision_rejected",
          actionType: "ask_user",
          errors: seasonClarificationErrors,
          repairInstruction: `The active PC Teamfight Tactics (云顶之弈) season/set is strictly locked by the server to "${request.seasonContextId}". NEVER ask the user which season, set, version, or game client (云顶之弈 vs 金铲铲之战 / 端游 vs 手游) they mean — always answer for PC Teamfight Tactics in "${request.seasonContextId}" without distinguishing clients. Immediately call the relevant registered tool (entity_catalog_query, comps_rankings, unit_builds, game_mechanics_tables, or semantic_search).`
        }, { progress: false });
        emit("decision_rejected", {
          iteration: state.decisions.length,
          code: "unnecessary_season_clarification",
          errors: seasonClarificationErrors,
          repairable: true
        });
        if (state.consecutiveNoProgress >= budget.maxConsecutiveNoProgress) {
          return terminateForNoProgress("unnecessary_season_clarification");
        }
        continue;
      }

      const gameplayNarrowing = unnecessaryGameplayNarrowingGuidance(
        action,
        request,
        ledger,
        this.availableToolNames,
        this.handlers
      );
      if (gameplayNarrowing) {
        state.recordObservation({
          type: "decision_rejected",
          actionType: "ask_user",
          errors: [gameplayNarrowing.error],
          repairInstruction: gameplayNarrowing.repairInstruction
        }, { progress: false });
        emit("decision_rejected", {
          iteration: state.decisions.length,
          code: "unnecessary_gameplay_narrowing",
          errors: [gameplayNarrowing.error],
          repairable: true
        });
        if (state.consecutiveNoProgress >= budget.maxConsecutiveNoProgress) {
          return terminateForNoProgress("unnecessary_gameplay_narrowing");
        }
        continue;
      }

      const compositionForBuildErrors = unnecessaryCompositionForUnitBuildErrors(
        action,
        request,
        this.availableToolNames
      );
      if (compositionForBuildErrors.length) {
        state.recordObservation({
          type: "decision_rejected",
          actionType: "ask_user",
          errors: compositionForBuildErrors,
          repairInstruction: "The user is asking for a single champion's equipment builds, which does NOT require a composition. Resolve the champion via entity_catalog_query (or reuse current resolved unit evidence) and call unit_builds directly without asking for a composition."
        }, { progress: false });
        emit("decision_rejected", {
          iteration: state.decisions.length,
          code: "unnecessary_composition_clarification",
          errors: compositionForBuildErrors,
          repairable: true
        });
        if (state.consecutiveNoProgress >= budget.maxConsecutiveNoProgress) {
          return terminateForNoProgress("unnecessary_composition_clarification");
        }
        continue;
      }

      const redundantConfirmationErrors = redundantEntityConfirmationErrors(action, request, ledger);
      if (redundantConfirmationErrors.length) {
        const confirmation = entityConfirmationContext(request);
        const candidate = confirmation?.candidates?.[0];
        state.recordObservation({
          type: "decision_rejected",
          actionType: "ask_user",
          errors: redundantConfirmationErrors,
          repairInstruction: `The user already confirmed ${candidate?.name ?? ""} (${candidate?.apiName ?? ""}) for ${confirmation?.inputName ?? ""}, and current entity_catalog_query evidence already resolved it. Do NOT ask for confirmation again and never expose internal apiName in user-facing text. Immediately call the next data tool to answer the original user request: ${confirmation?.originalInput ?? currentTurnUserText(request)}`
        }, { progress: false });
        emit("decision_rejected", {
          iteration: state.decisions.length,
          code: "redundant_entity_confirmation",
          errors: redundantConfirmationErrors,
          repairable: true
        });
        if (state.consecutiveNoProgress >= budget.maxConsecutiveNoProgress) {
          return terminateForNoProgress("redundant_entity_confirmation");
        }
        continue;
      }

      const clarificationLoopErrors = repeatedClarificationLoopErrors(action, request, ledger);
      if (clarificationLoopErrors.length) {
        state.recordObservation({
          type: "decision_rejected",
          actionType: "ask_user",
          errors: clarificationLoopErrors,
          repairInstruction: "Repeated ask_user clarification is blocked. The user already replied to the previous clarification. Do NOT ask another narrowing or confirmation question, and never expose internal apiNames. Immediately call the relevant available tool: for a composition name (including Trait + Champion names such as 古典乐 锤石) or transition/leveling/reroll/positioning/augments, resolve via comps_rankings and call composition_tactical_details when needed; for a confirmed champion or item, resolve its canonical name via entity_catalog_query and call the requested stats tool (e.g. unit_builds); for videos, call strategy_video_search if available. If no available tool covers the requested granular detail, finish immediately with reasonCode='insufficient_evidence' and clearly state the data limitation."
        }, { progress: false });
        emit("decision_rejected", {
          iteration: state.decisions.length,
          code: "clarification_loop_blocked",
          errors: clarificationLoopErrors,
          repairable: true
        });
        if (state.consecutiveNoProgress >= budget.maxConsecutiveNoProgress) {
          return terminateForNoProgress("clarification_loop_blocked");
        }
        continue;
      }

      if (action.type === "ask_user") {
        emit("ask_user", {
          question: action.question,
          missingFields: action.missingFields,
          reasonCode: action.reasonCode
        });
        return terminate("ask_user", {
          status: "clarification_required",
          question: action.question,
          missingFields: action.missingFields
        });
      }

      if (action.type === "finish") {
        // Normalize direct_answer that cites validated current evidence into sufficient_evidence
        // so it goes through strict grounded validation and repair instead of failing invalid_finish.
        if (
          action.reasonCode === "direct_answer"
          && Array.isArray(action.evidenceIds)
          && action.evidenceIds.length > 0
          && action.evidenceIds.every((id) => {
            const entry = ledger.get(id);
            return Boolean(entry) && entry.temporalStatus !== "historical";
          })
        ) {
          action = { ...action, reasonCode: "sufficient_evidence" };
          state.warn("direct_answer_with_evidence_normalized");
        }
        modelConclusion = {
          schemaVersion: "react-model-conclusion.v1",
          answer: action.answer,
          reasonCode: action.reasonCode,
          evidenceIds: [...action.evidenceIds],
          status: "submitted",
          validationErrors: []
        };
        const carrierFinishValidation = validateItemCarrierWorkflowFinish(request, action, ledger);
        if (!carrierFinishValidation.valid) {
          modelConclusion.status = "rejected";
          modelConclusion.validationErrors = carrierFinishValidation.errors.map(String);
          state.recordObservation({
            type: "decision_rejected",
            actionType: "finish",
            reasonCode: action.reasonCode,
            errors: carrierFinishValidation.errors,
            repairInstruction: "Cite current carrier ranking evidence. item_carrier_rankings suitability also requires matching item_details; emblem_carriers popularity does not require effects unless you discuss them."
          }, { progress: false });
          emit("decision_rejected", {
            iteration: state.decisions.length,
            code: "incomplete_item_carrier_workflow",
            errors: carrierFinishValidation.errors,
            repairable: true
          });
          if (state.consecutiveNoProgress >= budget.maxConsecutiveNoProgress) {
            return terminateForNoProgress("incomplete_item_carrier_workflow");
          }
          continue;
        }
        const comparisonDetailFinishValidation = validateComparisonItemDetailsFinish(
          request,
          action,
          ledger
        );
        if (!comparisonDetailFinishValidation.valid) {
          modelConclusion.status = "rejected";
          modelConclusion.validationErrors = comparisonDetailFinishValidation.errors.map(String);
          state.recordObservation({
            type: "decision_rejected",
            actionType: "finish",
            reasonCode: action.reasonCode,
            errors: comparisonDetailFinishValidation.errors,
            repairInstruction: "Continue the item-comparison workflow: retrieve and cite item_details for every compared item before finishing."
          }, { progress: false });
          emit("decision_rejected", {
            iteration: state.decisions.length,
            code: "incomplete_item_comparison_details",
            errors: comparisonDetailFinishValidation.errors,
            repairable: true
          });
          if (state.consecutiveNoProgress >= budget.maxConsecutiveNoProgress) {
            return terminateForNoProgress("incomplete_item_comparison_details");
          }
          continue;
        }
        const finishOptions = { compositionCardScope: context.compositionCardScope,
          compositionCardsOwnPositioning: context.compositionCardsOwnPositioning,
          trendCoverageMode: context.trendCoverageMode,
          officialItemEvidenceV1: context.officialItemEvidenceV1,
          patchNumericSeriesGroundingMode: context.patchNumericSeriesGroundingMode,
          patchSummaryRecoveryMode: context.patchSummaryRecoveryMode,
          unitPlayInputLanguageGuard: context.unitPlayInputLanguageGuard,
          currentTurnInput: request.input ?? request.question,
          responseLocale: state.locale,
          now: this.now(), seasonContextId: state.seasonContextId };
        const detailMode = context.patchDetailMode ?? "shadow";
        const detail = detailMode === "off" ? null : buildPatchDetailAnswer({
          request, action, ledger, locale: state.locale
        });
        let appliedDetail = false;
        if (detail) {
          const candidate = { ...action, answer: detail.answer };
          const checked = validateFinishAction(candidate, ledger, {
            ...finishOptions, patchNumericSeriesGroundingMode: "enforce"
          });
          appliedDetail = detailMode === "enforce" && checked.valid;
          emit("patch_detail_observed", {
            mode: detailMode, eligible: checked.valid, applied: appliedDetail,
            changeId: detail.changeId, evidenceIds: action.evidenceIds, candidateErrors: checked.errors
          });
          if (appliedDetail) action = candidate;
        }
        const finishValidation = validateFinishAction(action, ledger, finishOptions);
        if (finishValidation.coverageWarnings.length) {
          emit("answer_coverage_observed", { scope: "available_trend_sections",
            coverageWarnings: finishValidation.coverageWarnings, factualValidationPassed: finishValidation.valid });
        }
        if (finishValidation.groundingWarnings.length) {
          emit("answer_grounding_observed", {
            scope: "patch_numeric_series",
            warnings: finishValidation.groundingWarnings,
            enforced: false
          });
        }
        if (context.compositionCardScope) {
          const legacyValidation = validateFinishAction(action, ledger);
          emit("positioning_validation_comparison", { legacyErrors: legacyValidation.errors,
            candidateErrors: finishValidation.errors });
        }
        if (!finishValidation.valid) {
          modelConclusion.status = "rejected";
          modelConclusion.validationErrors = finishValidation.errors.map(String);
          emit("decision_rejected", {
            iteration: state.decisions.length,
            errors: finishValidation.errors
          });
          const responseLanguageError = finishValidation.errors.find((error) => (
            String(error).includes("en-US response locale")
          ));
          if (responseLanguageError) {
            responseLanguageRepairCount += 1;
            state.recordObservation({
              type: "decision_rejected",
              actionType: "finish",
              reasonCode: action.reasonCode,
              errors: [responseLanguageError],
              repairInstruction: "Rewrite the same grounded answer in English. Preserve evidence IDs, exact numeric values, stable API names, and URLs. Do not add or remove factual claims."
            }, { progress: false });
            if (responseLanguageRepairCount === 1 && state.decisions.length < budget.maxDecisions) {
              state.warn("response_language_repair_requested");
              continue;
            }
            const answer = "I could not produce a valid English response for this request. No unsupported details were added.";
            state.warn("response_language_fallback");
            emit("answer", {
              answer,
              evidenceIds: [],
              reasonCode: "insufficient_evidence",
              narrativeAccepted: false,
              systemFallback: true
            });
            return terminate("response_language_fallback", {
              status: "completed_with_warning",
              answer,
              answerOrigin: "system_language_fallback"
            });
          }
          const patchRecoveryMode = context.patchSummaryRecoveryMode ?? "shadow";
          const patchRecovery = patchRecoveryMode === "off" ? null : buildPatchAnnouncementRecovery({
            request, action, validation: finishValidation, ledger, locale: state.locale
          });
          const patchRecoveryValidation = patchRecovery ? validateFinishAction({
            ...action, ...patchRecovery, reasonCode: "sufficient_evidence"
          }, ledger, {
            patchNumericSeriesGroundingMode: "enforce",
            patchSummaryRecoveryMode: "enforce",
            currentTurnInput: request.input ?? request.question,
            responseLocale: state.locale,
            now: this.now(), seasonContextId: state.seasonContextId
          }) : null;
          if (patchRecovery) emit("patch_summary_recovery_observed", {
            mode: patchRecoveryMode,
            eligible: patchRecoveryValidation.valid,
            applied: patchRecoveryMode === "enforce" && patchRecoveryValidation.valid,
            evidenceIds: patchRecovery.evidenceIds,
            originalErrors: finishValidation.errors,
            candidateErrors: patchRecoveryValidation.errors
          });
          const patchSummaryFallback = (patchRecoveryMode === "enforce" && patchRecoveryValidation?.valid
            ? patchRecovery : null) ?? buildPatchSummaryAnswer({
            request,
            action,
            validation: finishValidation,
            ledger,
            locale: state.locale
          });
          if (patchSummaryFallback) {
            const warnings = finishValidation.errors.map(String);
            state.warn("patch_summary_validation_fallback");
            emit("answer", {
              answer: patchSummaryFallback.answer,
              evidenceIds: patchSummaryFallback.evidenceIds,
              reasonCode: "sufficient_evidence",
              narrativeAccepted: false,
              systemFallback: true,
              validationWarnings: warnings
            });
            return terminate("finish_validation_fallback", {
              status: "completed_with_warning",
              answer: patchSummaryFallback.answer,
              evidenceIds: patchSummaryFallback.evidenceIds,
              narrativeWarnings: warnings,
              groundingAudit: {
                schemaVersion: "grounding-audit.v1",
                mode: "deterministic_patch_summary_fallback",
                narrativeAccepted: false,
                qualitativeOutputPreserved: true,
                violationCount: warnings.length,
                violations: warnings
              },
              answerOrigin: "system_patch_summary_fallback"
            });
          }
          if (canPublishSummaryWithValidationWarnings(request, action, finishValidation, ledger)) {
            const warnings = finishValidation.errors.map(String);
            modelConclusion.status = "accepted_with_validation_warnings";
            state.warn("summary_validation_softened");
            emit("answer", {
              answer: action.answer,
              evidenceIds: action.evidenceIds,
              reasonCode: action.reasonCode,
              narrativeAccepted: false,
              systemFallback: false,
              validationWarnings: warnings
            });
            return terminate("completed", {
              status: "completed_with_warning",
              answer: action.answer,
              evidenceIds: action.evidenceIds,
              narrativeWarnings: warnings,
              groundingAudit: {
                schemaVersion: "grounding-audit.v1",
                mode: "summary_soft_validation",
                narrativeAccepted: false,
                qualitativeOutputPreserved: true,
                violationCount: warnings.length,
                violations: warnings
              },
              answerOrigin: "model_soft_validated_summary"
            });
          }
          if (action.reasonCode === "insufficient_evidence") {
            const trendFallback = buildCompositionTrendFallback(ledger);
            insufficientFinishRepairCount += 1;
            state.recordObservation({
              type: "decision_rejected",
              actionType: "finish",
              reasonCode: action.reasonCode,
              errors: finishValidation.errors,
              repairInstruction: trendFallback
                ? "趋势 Evidence 为部分可用：不得把空的上升榜或旧 officialGate 门槛解释成整个结果不可用。改用 sufficient_evidence，引用趋势 Evidence，先回答用户询问的部分；如相关榜单为空，说明该部分限制，可简短补充其他可用结果。"
                : "明确告诉用户数据或证据不足、查询失败或来源不可用；不得补造统计、装备或结论。继续使用 insufficient_evidence。"
            }, { progress: false });
            const canRepair = (
              insufficientFinishRepairCount === 1
              && state.decisions.length < budget.maxDecisions
            );
            if (canRepair) {
              state.warn("insufficient_evidence_answer_repair_requested");
              continue;
            }

            const fallback = trendFallback ?? buildInsufficientEvidenceFallback(ledger);
            state.warn(trendFallback
              ? "composition_trend_partial_evidence_fallback"
              : "insufficient_evidence_answer_fallback");
            emit("answer", {
              answer: fallback.answer,
              evidenceIds: fallback.evidenceIds,
              reasonCode: trendFallback ? "sufficient_evidence" : "insufficient_evidence",
              narrativeAccepted: false,
              systemFallback: true
            });
            return terminate(trendFallback ? "finish_validation_fallback" : "insufficient_evidence", {
              status: "completed_with_warning",
              answer: fallback.answer,
              evidenceIds: fallback.evidenceIds,
              answerOrigin: "system_evidence_fallback"
            });
          }
          if (action.reasonCode === "sufficient_evidence") {
            if (isSessionCarryoverTemporalValidation(action, finishValidation, ledger)) {
              sufficientFinishRepairCount += 1;
              state.recordObservation({
                type: "decision_rejected",
                actionType: "finish",
                reasonCode: action.reasonCode,
                errors: finishValidation.errors,
                repairInstruction: "本轮只能通俗解释上一条结果。保留相同 Evidence 引用与已支持事实，但删除‘当前、现在、目前、最近、最新、这版本、排名、最好、最高’等实时或排名表述；不要把历史快照说成当前证据。技能中的‘当前目标’请改写为‘正在攻击的目标’。"
              }, { progress: false });
              if (sufficientFinishRepairCount === 1 && state.decisions.length < budget.maxDecisions) {
                state.warn("session_evidence_temporal_repair_requested");
                continue;
              }
            }
            const fallback = buildCompositionTrendFallback(ledger)
              ?? buildCompositionReplacementFallback(ledger)
              ?? buildConstrainedBatchEvidenceFallback(ledger)
              ?? buildItemContentionFallback(ledger)
              ?? buildSingleUnitItemRankingFallback(ledger)
              ?? buildSingleUnitBuildFallback(ledger)
              ?? buildAvailableEvidenceFallback(ledger)
              ?? buildGeneralEvidenceFallback(ledger);
            if (fallback) {
              sufficientFinishRepairCount += 1;
              const currentEntries = ledger.snapshot().entries.filter((entry) => entry.temporalStatus !== "historical");
              const onlyCatalogEvidence = currentEntries.length > 0
                && currentEntries.every((entry) => entry.toolName === "entity_catalog_query");
              const unknownEvidenceError = finishValidation.errors.some((err) => /unknown evidenceIds|statistic is not present/iu.test(String(err)));
              state.recordObservation({
                type: "decision_rejected",
                actionType: "finish",
                reasonCode: action.reasonCode,
                errors: finishValidation.errors,
                repairInstruction: onlyCatalogEvidence && unknownEvidenceError
                  ? "当前仅完成了 entity_catalog_query 实体解析，尚无出装、阵容或详情统计证据。请勿编造 evidenceId 或数据；请先调用对应的统计/详情工具（如 unit_builds、unit_details、comps_rankings 或 game_mechanics_tables）取得证据后再 finish。"
                  : "修正最终回答，只保留被已引用 Evidence 逐项支持的统计数字与机制；不要补造、换算错误或沿用被拒绝的数字。"
              }, { progress: false });
              const canRepair = (
                sufficientFinishRepairCount === 1
                && state.decisions.length < budget.maxDecisions
              );
              if (canRepair) {
                state.warn("sufficient_evidence_answer_repair_requested");
                continue;
              }
              state.warn("sufficient_evidence_answer_fallback");
              emit("answer", {
                answer: fallback.answer,
                evidenceIds: fallback.evidenceIds,
                reasonCode: "sufficient_evidence",
                narrativeAccepted: false,
                systemFallback: true
              });
              return terminate("finish_validation_fallback", {
                status: "completed_with_warning",
                answer: fallback.answer,
                evidenceIds: fallback.evidenceIds,
                answerOrigin: "system_evidence_fallback"
              });
            }
          }
          if (
            action.reasonCode === "direct_answer"
            && finishValidation.errors.every((error) => String(error) === "direct_answer contains an unsupported statistical claim")
          ) {
            const carriedEntries = ledger.snapshot().entries.filter((entry) => (
              entry.temporalStatus === "historical"
              && entry.metadata?.sessionCarryover === true
            ));
            const isProvenance = DATA_PROVENANCE_QUESTION_SIGNAL.test(currentTurnUserText(request));
            if (
              (carriedEntries.length > 0 || isProvenance)
              && directAnswerRepairCount === 0
              && state.decisions.length < budget.maxDecisions
            ) {
              directAnswerRepairCount += 1;
              state.recordObservation({
                type: "decision_rejected",
                actionType: "finish",
                reasonCode: action.reasonCode,
                errors: finishValidation.errors,
                repairInstruction: carriedEntries.length > 0
                  ? `上一轮结果快照已作为 historical evidence（${carriedEntries.map((entry) => entry.evidenceId).join(", ")}）载入。请改用 reasonCode="sufficient_evidence" 并引用该 evidenceId 说明数据来源、时间窗与筛选口径；不要使用“当前、现在、目前、最近、最新、这版本、排名、最好、最高”等实时表述。`
                  : "direct_answer 不能包含统计断言或具体对局数字。若仅说明平台统计口径或概念定义，请移除具体数字、百分比及“样本/场次/前四率/胜率/均名”等统计词；若无法核实具体数字来源且无对应工具证据，请使用 reasonCode=\"insufficient_evidence\" 如实说明限制。"
              }, { progress: false });
              state.warn("direct_answer_evidence_repair_requested");
              continue;
            }
          }
          return terminate(
            action.reasonCode === "sufficient_evidence" || /statistical claim/u.test(finishValidation.errors.join(" "))
              ? "missing_required_evidence"
              : "invalid_finish",
            { status: "failed" }
          );
        }
        const narrativeValidation = validateGroundedBuildNarrative(
          action.narrative,
          ledger,
          action.evidenceIds
        );
        const rejectedNarrativeFallback = narrativeValidation.valid || groundingMode === "observe"
          ? null
          : buildRejectedNarrativeFallback(ledger);
        if (!narrativeValidation.valid) {
          state.warn(
            groundingMode === "observe"
              ? "grounded_build_narrative_observed"
              : "grounded_build_narrative_rejected"
          );
        }
        const groundingAudit = {
          schemaVersion: "grounding-audit.v1",
          mode: groundingMode,
          narrativeAccepted: narrativeValidation.valid,
          qualitativeOutputPreserved: groundingMode === "observe" && !narrativeValidation.valid,
          violationCount: narrativeValidation.errors.length,
          violations: narrativeValidation.errors
        };
        modelConclusion.status = rejectedNarrativeFallback
          ? "rejected"
          : narrativeValidation.valid
            ? "accepted"
            : "accepted_with_grounding_warnings";
        modelConclusion.validationErrors = narrativeValidation.errors.map(String);
        const status = state.warnings.length ? "completed_with_warning" : "completed";
        const publishedAnswer = rejectedNarrativeFallback?.answer
          ?? enrichMetricLeaderInterpretations(action.answer);
        emit("answer", {
          answer: publishedAnswer,
          evidenceIds: rejectedNarrativeFallback?.evidenceIds ?? action.evidenceIds,
          reasonCode: action.reasonCode,
          narrativeAccepted: narrativeValidation.valid,
          systemFallback: Boolean(rejectedNarrativeFallback)
        });
        if ((reviewFinish || appliedDetail) && !rejectedNarrativeFallback) modelConclusion = null;
        return terminate(
          action.reasonCode === "insufficient_evidence" ? "insufficient_evidence" : "completed",
          {
            status,
            answer: publishedAnswer,
            evidenceIds: rejectedNarrativeFallback?.evidenceIds ?? action.evidenceIds,
            narrative: narrativeValidation.value,
            narrativeWarnings: narrativeValidation.errors,
            groundingAudit,
            answerOrigin: rejectedNarrativeFallback
              ? "system_evidence_fallback"
              : appliedDetail ? "system_patch_detail"
                : reviewFinish ? "system_session_equipment_review" : "model"
          }
        );
      }

      try {
        const definition = this.registry.get(action.tool);
        validateToolInput(action.arguments, definition.inputSchema, action.tool);
      } catch (error) {
        const errors = Array.isArray(error?.details?.errors) && error.details.errors.length
          ? error.details.errors.map(String)
          : [String(error?.message ?? "invalid tool input")];
        state.recordObservation({
          type: "decision_rejected",
          tool: action.tool,
          errors,
          repairInstruction: "Repair the arguments to match this tool's inputSchema exactly; do not repeat the invalid shape."
        }, { progress: false });
        emit("decision_rejected", {
          iteration: state.decisions.length,
          code: "invalid_tool_input",
          tool: action.tool,
          errors,
          repairable: true
        });
        if (state.consecutiveNoProgress >= budget.maxConsecutiveNoProgress) {
          return terminateForNoProgress("invalid_tool_input");
        }
        continue;
      }

      const contentionBuildValidation = validateCompositionItemContentionBuildAction(
        action,
        ledger,
        request
      );
      if (!contentionBuildValidation.valid) {
        state.recordObservation({
          type: "decision_rejected",
          tool: action.tool,
          errors: contentionBuildValidation.errors
        }, { progress: false });
        emit("decision_rejected", {
          iteration: state.decisions.length,
          code: "invalid_item_contention_candidate_selection",
          tool: action.tool,
          errors: contentionBuildValidation.errors
        });
        if (state.consecutiveNoProgress >= budget.maxConsecutiveNoProgress) {
          return terminateForNoProgress();
        }
        continue;
      }
      const itemCarrierValidation = validateItemCarrierAction(action, ledger);
      if (!itemCarrierValidation.valid) {
        state.recordObservation({
          type: "decision_rejected",
          tool: action.tool,
          errors: itemCarrierValidation.errors,
          repairInstruction: "Resolve each named item with entity_catalog_query first and use its category as well as its exact apiName. If the user asks how a specific item performs on ONE specific champion (e.g. '佛耶戈的夜之锋刃怎么样'), use unit_builds with that champion's apiName and performanceItem instead of item_carrier_rankings. emblem_carriers and emblem_rankings accept only emblem (转职纹章), never artifact (神器). For non-emblem carriers use item_carrier_rankings if available, preserving supported user filters; obtain item_details for suitability. A tool/category mismatch does not mean source data is unavailable. Never use historical evidence as current resolution."
        }, { progress: false });
        emit("decision_rejected", {
          iteration: state.decisions.length,
          code: "ungrounded_item_carrier_query",
          tool: action.tool,
          errors: itemCarrierValidation.errors,
          repairable: true
        });
        if (state.consecutiveNoProgress >= budget.maxConsecutiveNoProgress) {
          return terminateForNoProgress("ungrounded_item_carrier_query");
        }
        continue;
      }
      const unitBuildValidation = validateUnitBuildsAction(action, ledger, request);
      if (!unitBuildValidation.valid) {
        state.recordObservation({
          type: "decision_rejected",
          tool: action.tool,
          errors: unitBuildValidation.errors,
          repairInstruction: "Use unit_builds for one champion's equipment scope edits and owned-item completion. Preserve carried lockedItems from the active user query context when changing days or category. Historical assistant messages cannot authorize performanceItem: remove an unsupported performanceItem. Resolve every user-named champion and item with current entity_catalog_query, then copy their exact apiNames into unit_builds."
        }, { progress: false });
        emit("decision_rejected", {
          iteration: state.decisions.length,
          code: "ungrounded_unit_build_query",
          tool: action.tool,
          errors: unitBuildValidation.errors,
          repairable: true
        });
        if (state.consecutiveNoProgress >= budget.maxConsecutiveNoProgress) {
          return terminateForNoProgress("ungrounded_unit_build_query");
        }
        continue;
      }
      const itemBatchValidation = validateItemDetailsBatchAction(action, ledger, request);
      if (!itemBatchValidation.valid) {
        state.recordObservation({
          type: "decision_rejected",
          tool: action.tool,
          errors: itemBatchValidation.errors
        }, { progress: false });
        emit("decision_rejected", {
          iteration: state.decisions.length,
          code: "invalid_differentiating_item_selection",
          tool: action.tool,
          errors: itemBatchValidation.errors
        });
        if (state.consecutiveNoProgress >= budget.maxConsecutiveNoProgress) {
          return terminateForNoProgress();
        }
        continue;
      }
      const batchConstraintValidation = validateUnitBuildBatchConstraintAction(
        action,
        ledger,
        request
      );
      if (!batchConstraintValidation.valid) {
        state.recordObservation({
          type: "decision_rejected",
          tool: action.tool,
          errors: batchConstraintValidation.errors
        }, { progress: false });
        emit("decision_rejected", {
          iteration: state.decisions.length,
          code: "invalid_unit_build_batch_constraints",
          tool: action.tool,
          errors: batchConstraintValidation.errors
        });
        if (state.consecutiveNoProgress >= budget.maxConsecutiveNoProgress) {
          return terminateForNoProgress();
        }
        continue;
      }
      const replacementValidation = validateCompositionReplacementAction(action, ledger, request);
      if (!replacementValidation.valid) {
        state.recordObservation({
          type: "decision_rejected",
          tool: action.tool,
          errors: replacementValidation.errors
        }, { progress: false });
        emit("decision_rejected", {
          iteration: state.decisions.length,
          code: action.tool === "composition_change_evaluation"
            ? "invalid_composition_change_evidence"
            : "invalid_composition_replacement_evidence",
          tool: action.tool,
          errors: replacementValidation.errors
        });
        if (state.consecutiveNoProgress >= budget.maxConsecutiveNoProgress) {
          return terminateForNoProgress();
        }
        continue;
      }
      const tacticalDetailsValidation = validateCompositionTacticalDetailsAction(action, ledger, request);
      if (!tacticalDetailsValidation.valid) {
        state.recordObservation({
          type: "decision_rejected",
          tool: action.tool,
          errors: tacticalDetailsValidation.errors
        }, { progress: false });
        emit("decision_rejected", {
          iteration: state.decisions.length,
          code: "invalid_composition_tactical_detail_evidence",
          tool: action.tool,
          errors: tacticalDetailsValidation.errors
        });
        if (state.consecutiveNoProgress >= budget.maxConsecutiveNoProgress) {
          return terminateForNoProgress();
        }
        continue;
      }
      const duplicate = duplicateGuard.check(action.tool, action.arguments);
      if (duplicate.duplicate) {
        state.recordDuplicateBlocked();
        const requestedConstraintRepair = action.tool === "unit_builds_batch"
          && ![
            ...unitBuildBatchConstraintItems(action).lockedItems,
            ...unitBuildBatchConstraintItems(action).excludedItems
          ].length;
        if (requestedConstraintRepair) {
          const errors = [
            "repeated unconstrained baseline; copy the baseline scope and add nested constraints.lockedItems or constraints.excludedItems"
          ];
          state.recordObservation({
            type: "decision_rejected",
            tool: action.tool,
            errors,
            repairInstruction: "Do not repeat the baseline. Retry unit_builds_batch with the same scope and a non-empty nested constraints object grounded in the user request."
          }, { progress: false });
          emit("decision_rejected", {
            iteration: state.decisions.length,
            code: "duplicate_call",
            tool: action.tool,
            errors,
            repairable: true
          });
          if (state.consecutiveNoProgress >= budget.maxConsecutiveNoProgress) {
            return terminateForNoProgress("duplicate_call");
          }
          continue;
        }
        emit("decision_rejected", {
          iteration: state.decisions.length,
          code: "duplicate_call",
          tool: action.tool
        });
        return terminateForNoProgress("duplicate_call");
      }
      const callPolicy = duplicateGuard.checkPolicy(action.tool, action.arguments);
      if (!callPolicy.allowed) {
        emit("decision_rejected", {
          iteration: state.decisions.length,
          code: callPolicy.code,
          tool: action.tool
        });
        return terminateForNoProgress(callPolicy.code);
      }
      if ((failuresByCapability.get(action.tool) ?? 0) >= 2) {
        state.recordObservation({
          type: "decision_rejected",
          tool: action.tool,
          errors: ["same capability failed twice without intervening progress"]
        }, { progress: false });
        emit("decision_rejected", {
          iteration: state.decisions.length,
          code: "capability_failure_circuit_open",
          tool: action.tool
        });
        if (state.consecutiveNoProgress >= budget.maxConsecutiveNoProgress) {
          return terminateForNoProgress("capability_failure_circuit_open");
        }
        continue;
      }

      const definition = this.registry.get(action.tool);
      const handler = this.handlers[action.tool]
        ?? this.resolveHandler?.(action.tool, action, request)
        ?? null;
      emit("tool_started", { tool: action.tool, iteration: state.decisions.length });
      let toolResult;
      try {
        toolResult = await this.toolExecutor.execute(action.tool, action.arguments, {
          source: definition.source,
          handler,
          run: context.run,
          signal: context.signal,
          maxRetriesPerTool: budget.maxRetriesPerTool,
          intent: "react_chat"
        });
        assertRecoveryActive();
      } catch (error) {
        assertRecoveryActive();
        if (error?.code === "llm_quota_exceeded") throw error;
        const normalized = safeError(error);
        consecutiveToolFailures += 1;
        failuresByCapability.set(action.tool, (failuresByCapability.get(action.tool) ?? 0) + 1);
        state.recordToolFailure();
        state.warn(`${action.tool}:${normalized.code}`);
        state.recordObservation({
          type: "tool_failed",
          tool: action.tool,
          error: normalized,
          toolResult: error?.toolResult ?? null
        }, { toolCall: Boolean(error?.toolResult), progress: false });
        emit("tool_failed", { tool: action.tool, error: normalized });
        if (consecutiveToolFailures >= 3) {
          return terminateForNoProgress("tool_failure_circuit_open");
        }
        if (state.consecutiveNoProgress >= budget.maxConsecutiveNoProgress) {
          return terminateForNoProgress();
        }
        continue;
      }

      emit("tool_completed", {
        tool: action.tool,
        toolCallId: toolResult.toolCallId,
        attempts: toolResult.attempts
      });
      // A failed or timed-out call did not produce reusable work. Record the
      // fingerprint only after execution succeeds so the model can retry once
      // under the existing per-capability failure circuit.
      duplicateGuard.record(action.tool, action.arguments);
      const evidenceContract = {
        type: definition.evidenceType,
        source: definition.source,
        requiredFields: ["source", "updatedAt"],
        allowModelGeneratedStatistics: false
      };
      const addition = ledger.add({ definition, toolResult, evidenceContract });
      const nextActionAffordance = unitPlayFixedCardCompletionAffordance(
        action,
        addition,
        ledger,
        context
      ) ?? compositionTacticalNextActionAffordance(
        action,
        toolResult,
        request
      ) ?? compositionTrendNextActionAffordance(
        action,
        toolResult,
        addition
      ) ?? unitBuildBatchNextActionAffordance(
        action,
        toolResult,
        addition,
        ledger
      ) ?? itemCarrierNextActionAffordance(action, toolResult, addition, ledger)
        ?? comparisonItemDetailsNextActionAffordance(
          action,
          toolResult,
          addition,
          ledger,
          request
        );
      state.recordObservation({
        type: "tool_result",
        tool: action.tool,
        status: toolResult.status,
        toolCallId: toolResult.toolCallId,
        evidenceId: addition.entry?.evidenceId ?? null,
        evidenceStatus: addition.added ? "valid" : addition.reason,
        value: toolResult.value,
        evidence: addition.entry ?? null,
        ...(nextActionAffordance ? { nextActionAffordance } : {})
      }, { toolCall: true, progress: addition.added });
      if (addition.added) {
        consecutiveToolFailures = 0;
        failuresByCapability.clear();
        emit("evidence_added", {
          evidenceId: addition.entry.evidenceId,
          tool: addition.entry.toolName,
          type: addition.entry.type,
          source: addition.entry.source,
          updatedAt: addition.entry.updatedAt
        });
        if (action.tool === "entity_catalog_query") {
          const entityConfirmation = pendingEntityConfirmation(ledger, request);
          if (entityConfirmation) {
            emit("ask_user", entityConfirmation);
            return terminate("ask_user", {
              status: "clarification_required",
              question: entityConfirmation.question,
              missingFields: entityConfirmation.missingFields,
              clarificationContext: entityConfirmation.confirmationContext
            });
          }
        }
      }
      if (state.consecutiveNoProgress >= budget.maxConsecutiveNoProgress) {
        return terminateForNoProgress();
      }
    }

    return terminateForNoProgress("runaway_loop_fuse");
  }
}

import {
  DEFAULT_QUERY_OPTIONS,
  createCatalog
} from "../data/static-data.js";
import {
  makeCompCandidateCacheKey,
  makeQueryCacheKey
} from "../data/cache-store.js";
import {
  normalizeUnitBuildRows
} from "../data/metatft-response-adapter.js";
import { createCompsPageSnapshot } from "../data/comp-response-adapter.js";
import {
  buildTraitCatalogFromCompsData,
  buildUnitCatalogFromCompsData
} from "../data/domain-catalog.js";
import { buildQueryContext } from "./context-builder.js";
import { evaluateClarification } from "./clarification-policy.js";
import { filterBuildRows } from "./item-policy-filter.js";
import { parseQuery } from "./query-parser.js";
import {
  planMetaTFTCompCandidates,
  planMetaTFTItemCarrierBuilds,
  planMetaTFTUnitBuilds
} from "./query-planner.js";
import { normalizeUnitScopeFilter } from "./unit-scope-filter.js";
import {
  COMP_FILTER_SEMANTICS_VERSION,
  createAppliedCompConstraint,
  createUnavailableCompConstraint,
  resolveExplicitComp
} from "./comp-filter.js";
import { buildDefaultCompContext } from "./default-context-builder.js";
import { validateQueryContext } from "./query-validator.js";
import { rankBuilds } from "./ranker.js";
import { compareItemOptions, comparisonRankedBuilds } from "./item-comparison.js";
import { aggregateUnitItemRankings } from "./item-ranking.js";
import {
  ITEM_CARRIER_DEFAULT_BUILD_LIMIT,
  ITEM_CARRIER_MAX_LIMIT,
  aggregateItemCarrierRankings
} from "./item-carrier-ranking.js";
import { formatRecommendation } from "./response-formatter.js";
import { normalizeAlias } from "./normalizer.js";
import {
  buildStructuredParserExpansion,
  shouldUseStructuredParser,
  validateStructuredParserOutput
} from "../llm/structured-parser.js";
import { retrieveEntityCandidates } from "../llm/entity-candidate-retriever.js";
import { buildCompRankingQuery, isCompRankingFollowUp } from "./comp-query.js";
import { buildCompRankings } from "./comp-ranking-service.js";
import { applyCompPreferenceSearch } from "./comp-preference-search.js";
import { enrichCompResponseWithTrendHistory } from "./comp-trend-history.js";
import { analyzeCompRankingResult, parseCompAnalysisRequest } from "./comp-analysis.js";
import { decorateCompAssets } from "../data/asset-resolver.js";
import { createIntentEnvelope } from "../retrieval/contracts.js";
import {
  applyDeterministicTftSemantics,
  parseSemanticTask
} from "../understanding/semantic-task-parser.js";
import { runSemanticShadow } from "../understanding/semantic-shadow.js";
import { createTaskFrame } from "../understanding/task-frame.js";
import { RetrievalPlanner } from "../retrieval/retrieval-planner.js";
import { StructuredRetriever } from "../retrieval/structured-retriever.js";
import { SUPPORTED_CONCLUSION_INTENTS } from "../llm/conclusion-spec-registry.js";
import {
  createTakeoverDecision,
  finalizeTakeoverTrace
} from "../agent/takeover-controller.js";
import { statusAfterExecution } from "../agent/status-protocol.js";
import { compareExecutionAndLegacyPlans } from "../agent/shadow-comparison.js";
import { finalizeExecutionPlanArguments } from "../agent/execution-plan.js";
import { compileTftToolArguments } from "../domain/tft/execution-arguments.js";
import {
  compileTftResultPolicy,
  compileTftSemanticResultPolicy
} from "../domain/tft/result-policy.js";
import {
  adaptTftExecutionPlanToParsed
} from "../domain/tft/execution-query-adapter.js";
import { tftConversationPolicy } from "../domain/tft/conversation-policy.js";
import { resolvedTaskFrameToParsed } from "../domain/tft/resolved-task-frame-adapter.js";
import {
  createConversationState,
  migrateLegacySessionToConversationState
} from "../understanding/conversation-state.js";
import { reduceConversationState } from "../understanding/context-reducer.js";
import { interpretTurn, isActionOnlyBuildFollowup } from "../understanding/turn-interpreter.js";
import {
  updateConversationStateFromResult
} from "../understanding/conversation-result-state.js";
import { applyConversationResultPresentation } from "../understanding/conversation-presentation.js";
import { compareConversationStateV2Shadow } from "../understanding/conversation-shadow.js";

export const SESSION_LAST_QUERY_KEY = "last_query";
const RETRIEVAL_PLANNER = new RetrievalPlanner();
const SEMANTIC_INTENTS = new Set(SUPPORTED_CONCLUSION_INTENTS);
const CONVERSATION_STATE_V2_MODES = new Set(["off", "shadow", "on"]);
const SEMANTIC_NATIVE_EXECUTION_TOOLS = new Set([
  "entity_catalog_query",
  "unit_builds_batch",
  "composition_member_statistics"
]);

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function uniqueArray(values) {
  return [...new Set(asArray(values).filter((value) => value !== undefined && value !== null))];
}

function unavailableItemRecords(apiNames, catalog) {
  return uniqueArray(apiNames)
    .map((apiName) => catalog.itemByApiName.get(apiName))
    .filter((item) => item && (!item.current || !item.obtainable));
}

function referencedItemApiNames(query) {
  return uniqueArray([
    ...(query?.lockedItems ?? []),
    ...(query?.ownedItems ?? []),
    ...(query?.comparisonItems ?? []),
    ...(query?.performanceItem ? [query.performanceItem] : []),
    ...(query?.carrierItem ? [query.carrierItem] : []),
    ...(query?.comparison?.itemApiNames ?? []),
    ...(query?.parser?.comparison?.itemApiNames ?? [])
  ]);
}

function unavailableItemDecision(query, catalog) {
  const items = unavailableItemRecords(referencedItemApiNames(query), catalog);
  if (items.length === 0) return null;

  const names = items.map((item) => item.shortName ?? item.zhName ?? item.apiName);
  if (query.intent === "unit_item_comparison") {
    return {
      type: "unavailable_comparison_items",
      items: items.map((item) => item.apiName),
      text: `“${names.join(" / ")}”当前版本不属于可用装备，无法参与比较。请更换候选或确认名称。`
    };
  }
  const ordinaryOnly = query.itemPolicy === "ordinary_only";
  return {
    type: "unavailable_items",
    items: items.map((item) => item.apiName),
    text: `“${names.join(" / ")}”当前版本不属于${ordinaryOnly ? "可用普通装备" : "可用装备"}。本次${ordinaryOnly ? "普通装备" : "装备"}查询已自动排除。`
  };
}

function responseTypeForQuery(query, clarification = null) {
  if (clarification?.needsClarification) return "clarification";
  return query?.intent ?? "unknown";
}

function semanticNativeExecutionPlan(shadowResult, options = {}) {
  const planning = shadowResult?.executionPlanning;
  const steps = planning?.plan?.steps ?? [];
  if (
    planning?.validation?.valid !== true
    || !options.executionPlanExecutor
    || steps.length === 0
    || !steps.every((step) => SEMANTIC_NATIVE_EXECUTION_TOOLS.has(step.tool))
    || !steps.every((step) => typeof options.agentToolHandlers?.[step.tool] === "function")
  ) return null;
  return compileTftSemanticResultPolicy(
    planning.plan,
    shadowResult?.semanticResult?.taskFrame
  );
}

function semanticNativeSource(value, finalTool) {
  if (value?.source && typeof value.source === "object" && !Array.isArray(value.source)) {
    return {
      ...value.source,
      updatedAt: value.source.updatedAt ?? value.updatedAt ?? null
    };
  }
  if (finalTool === "entity_catalog_query") {
    return {
      provider: "Official TFT Catalog",
      endpoint: "official_tft_catalog/entity_catalog_query",
      updatedAt: value?.updatedAt ?? null,
      cache: "live"
    };
  }
  return {
    provider: "MetaTFT",
    endpoint: finalTool === "unit_builds_batch"
      ? "tft-explorer-api/unit_builds (batch)"
      : "tft-comps-api/composition_member_statistics",
    updatedAt: value?.updatedAt ?? null,
    cache: "live"
  };
}

function semanticNativeText(value, taskFrame) {
  if (value?.text) return value.text;
  if (value?.type !== "entity_catalog_results") return "已根据受控工具计划完成查询。";
  const concept = [...(taskFrame?.concepts ?? []), ...(taskFrame?.subjects ?? [])]
    .find((entity) => entity?.expectedType === "trait");
  const traitName = concept?.canonicalName ?? concept?.rawText ?? "目标羁绊";
  const cost = taskFrame?.constraints?.cost;
  const costLabel = Array.isArray(cost) ? cost.join("、") : cost;
  return value.results?.length
    ? `${traitName}${costLabel ? `${costLabel}费` : ""}棋子：${value.results.map((entry) => entry.name).join("、")}。`
    : `${traitName}中没有找到符合条件的当前赛季棋子。`;
}

function isCompIntent(intent) {
  return intent === "comp_rankings" || intent === "comp_trends" || intent === "comp_analysis";
}

function focusCompRankingResult(result, compId) {
  if (!compId) return result;
  const matches = (values) => asArray(values).filter((entry) => (
    String(entry?.compId ?? entry?.source?.clusterId ?? "") === String(compId)
  ));
  return {
    ...result,
    candidates: matches(result?.candidates),
    rankings: Object.fromEntries(
      Object.entries(result?.rankings ?? {}).map(([key, values]) => [key, matches(values)])
    ),
    references: matches(result?.references),
    rising: matches(result?.rising),
    falling: matches(result?.falling),
    improving: matches(result?.improving)
  };
}

function itemCarrierLimit(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0
    ? Math.min(ITEM_CARRIER_MAX_LIMIT, number)
    : ITEM_CARRIER_MAX_LIMIT;
}

function itemCarrierQuery(parsed, options = {}) {
  const preferences = { ...DEFAULT_QUERY_OPTIONS, ...(options.preferences ?? {}) };
  const { includeUnits, excludeUnits } = normalizeUnitScopeFilter(parsed);
  return {
    seasonContextId: String(preferences.seasonContextId ?? "set17-live"),
    providerVersion: preferences.providerVersion ?? null,
    effectivePatch: String(
      preferences.currentPatch
      ?? preferences.effectivePatch
      ?? preferences.unitBuildPatch
      ?? parsed.patch
      ?? preferences.patch
      ?? "current"
    ),
    intent: "item_carrier_rankings",
    item: parsed.carrierItem,
    days: Number(parsed.days ?? preferences.days ?? 3),
    patch: String(parsed.patch ?? preferences.unitBuildPatch ?? preferences.patch ?? "current"),
    queue: String(parsed.queue ?? preferences.queue ?? "1100"),
    rankFilter: [...(parsed.rankFilter ?? preferences.rankFilter ?? [])],
    includeUnits,
    excludeUnits,
    minSamples: Math.max(0, Number(parsed.minSamples ?? options.itemCarrierMinSamples ?? 100)),
    limit: itemCarrierLimit(parsed.limit ?? options.itemCarrierLimit),
    buildLimit: ITEM_CARRIER_DEFAULT_BUILD_LIMIT,
    positiveOnly: true,
    sort: parsed.sort === "uplift_first" ? "uplift_first" : "games_first",
    dataVersion: "item-carrier-unit-delta-v1"
  };
}

function createRetrievalAudit(result, input, catalog, planner = RETRIEVAL_PLANNER) {
  const intentEnvelope = createIntentEnvelope({
    input,
    parsed: result?.parsed,
    query: result?.query,
    validation: result?.validation,
    clarification: result?.clarification,
    catalog
  });
  let retrievalPlan = null;
  try {
    retrievalPlan = planner.plan(intentEnvelope);
  } catch (error) {
    intentEnvelope.warnings = [...new Set([...intentEnvelope.warnings, `retrieval_plan_unavailable:${error.message}`])];
  }
  return { intentEnvelope, retrievalPlan };
}

function attachRetrievalAudit(result, input, catalog, audit = null) {
  const value = audit ?? createRetrievalAudit(result, input, catalog);
  result.intentEnvelope = value.intentEnvelope;
  result.retrievalPlan = value.retrievalPlan;
  return result;
}

function structuredQueryFor(plan, operation) {
  return plan?.structuredQueries?.find((query) => query.operation === operation) ?? null;
}

async function executePlannedStructuredQuery(plan, operation, handler, context = {}) {
  if (context.executionPlan && context.executionPlanExecutor) {
    const execution = await context.executionPlanExecutor.execute(context.executionPlan, {
      handlers: {
        ...(context.handlers ?? {}),
        [operation]: handler
      },
      run: context.agentRun,
      signal: context.signal,
      timeoutMs: context.timeoutMs,
      intent: context.intent,
      deferResultPolicy: context.deferResultPolicy === true
    });
    context.onExecution?.(execution);
    if (execution.status !== "completed") {
      const failed = execution.results.find((result) => result.status === "failed");
      const resultPolicyFailed = execution.resultPolicyExecution?.status === "failed";
      const evidenceFailed = execution.evidenceValidation?.sufficient === false;
      const failureStage = failed?.stepId
        ?? (resultPolicyFailed ? "result_policy" : evidenceFailed ? "evidence_validation" : "execution");
      const failureDetail = failed?.toolResult?.error?.message;
      throw Object.assign(new Error(
        `ExecutionPlan failed at ${failureStage}${failureDetail ? `: ${failureDetail}` : ""}`
      ), {
        code: failed?.error
          ?? (resultPolicyFailed
            ? "execution_result_policy_failed"
            : evidenceFailed ? "execution_evidence_invalid" : "execution_plan_failed"),
        execution
      });
    }
    const result = execution.results.find((entry) => (
      entry.tool === operation && entry.status === "completed"
    ));
    if (!result) {
      throw Object.assign(new Error(`ExecutionPlan did not execute required tool: ${operation}`), {
        code: "execution_plan_tool_missing",
        execution
      });
    }
    return result.toolResult.value;
  }
  const query = structuredQueryFor(plan, operation);
  if (!query) throw new Error(`RetrievalPlan does not allow structured operation: ${operation}`);
  if (context.toolExecutor) {
    const executeLegacy = () => context.toolExecutor.execute(operation, query.params ?? {}, {
        source: query.source,
        handler,
        run: context.agentRun,
        signal: context.signal,
        timeoutMs: context.timeoutMs,
        maxRetriesPerTool: context.maxRetriesPerTool,
        intent: context.intent
      });
    const result = context.agentRun?.stage
      ? await context.agentRun.stage("retrieving", executeLegacy)
      : await executeLegacy();
    return result.value;
  }
  const retriever = new StructuredRetriever({ handlers: { [operation]: handler } });
  return (await retriever.executeQuery(query, context)).value;
}

function withRetrievalTimestamp(response, observedAt) {
  if (
    response?.updatedAt
    || response?.updated_at
    || response?.capture?.capturedAt
    || response?.capture?.captured_at
  ) return response;
  if (Array.isArray(response)) {
    return {
      data: response,
      capture: { capturedAt: observedAt }
    };
  }
  if (response && typeof response === "object") {
    return {
      ...response,
      capture: {
        ...(response.capture && typeof response.capture === "object"
          ? response.capture
          : {}),
        capturedAt: observedAt
      }
    };
  }
  return response;
}

function semanticTakeoverDecision(shadowResult, retrievalPlan, options = {}) {
  if (options.semanticTakeover === false || shadowResult?.status !== "completed") return null;
  const decision = createTakeoverDecision({
    taskFrame: shadowResult.semanticResult?.taskFrame,
    clarificationPolicy: shadowResult.semanticResult?.clarificationPolicy,
    capabilityMatch: shadowResult.capabilityMatch,
    taskPlanning: shadowResult.taskPlanning,
    executionPlanning: shadowResult.executionPlanning,
    shadowDifference: shadowResult.difference,
    legacyTools: (retrievalPlan?.structuredQueries ?? []).map((query) => query.operation),
    requestKey: options.semanticTakeoverKey
      ?? options.sessionKey
      ?? options.conversationId
      ?? "default",
    policy: options.semanticTakeoverPolicy,
    executionPlanSovereignty: options.executionPlanSovereignty === true
  });
  decision.executionPlan = shadowResult.executionPlanning?.plan ?? null;
  decision.shadowComparison = compareExecutionAndLegacyPlans(
    shadowResult.executionPlanning?.plan,
    retrievalPlan,
    {
      selectedPath: decision.route === "legacy_fallback" ? "legacy" : "execution_plan",
      fallbackReason: decision.route === "legacy_fallback" ? decision.reason : null
    }
  );
  try {
    options.agentRun?.emit?.({
      type: "semantic_takeover_decided",
      stage: "planning",
      data: {
        schemaVersion: decision.schemaVersion,
        route: decision.route,
        mode: decision.mode,
        action: decision.action,
        reason: decision.reason,
        executionPath: decision.executionPath,
        semanticDifference: decision.semanticDifference,
        plannedTools: decision.plannedTools,
        legacyTools: decision.legacyTools,
        shadowComparison: decision.shadowComparison
      }
    });
  } catch {
    // Routing observability cannot alter deterministic execution.
  }
  return decision;
}

function activeExecutionPlan(shadowResult, routing, tool, resolvedQuery, registry) {
  if (
    !routing
    || routing.route === "legacy_fallback"
    || shadowResult?.executionPlanning?.validation?.valid !== true
  ) return null;
  const planWithResultPolicy = compileTftResultPolicy(
    shadowResult.executionPlanning.plan,
    resolvedQuery
  );
  const finalized = finalizeExecutionPlanArguments(
    planWithResultPolicy,
    tool,
    compileTftToolArguments(tool, resolvedQuery),
    { registry }
  );
  return finalized.validation?.valid ? finalized.plan : null;
}

function applyControlledSemanticCorrection(parsed, shadowResult, options = {}) {
  if (
    options.semanticTakeover === false
    || shadowResult?.status !== "completed"
    || !shadowResult.executionPlanning?.validation?.valid
  ) return parsed;
  if (parsed?.intent === "unknown" && shadowResult.executionPlanning?.plan?.steps?.length === 1) {
    const semanticTool = shadowResult.executionPlanning.plan.steps[0].tool;
    if (!["item_carrier_rankings", "entity_catalog_query", "composition_member_statistics"].includes(semanticTool)) {
      return parsed;
    }
    return adaptTftExecutionPlanToParsed(
      parsed,
      shadowResult.executionPlanning.plan,
      shadowResult.semanticResult?.taskFrame,
      "semantic_correction"
    );
  }
  if (!shadowResult.executionPlanning?.plan?.conceptMapping) return parsed;
  const executionTools = (shadowResult.executionPlanning.plan.steps ?? []).map((step) => step.tool);
  const decision = createTakeoverDecision({
    taskFrame: shadowResult.semanticResult?.taskFrame,
    clarificationPolicy: shadowResult.semanticResult?.clarificationPolicy,
    capabilityMatch: shadowResult.capabilityMatch,
    taskPlanning: shadowResult.taskPlanning,
    executionPlanning: shadowResult.executionPlanning,
    shadowDifference: shadowResult.difference,
    legacyTools: executionTools,
    legacyUnsupported: true,
    requestKey: options.semanticTakeoverKey
      ?? options.sessionKey
      ?? options.conversationId
      ?? "default",
    policy: options.semanticTakeoverPolicy
  });
  if (decision.route !== "semantic_correction") return parsed;
  return adaptTftExecutionPlanToParsed(
    parsed,
    shadowResult.executionPlanning.plan,
    shadowResult.semanticResult?.taskFrame,
    decision.route
  );
}

function attachSemanticTakeover(result, decision, outcome = {}) {
  if (!decision) return result;
  Object.defineProperties(result, {
    agentRouting: {
      enumerable: false,
      value: {
        schemaVersion: decision.schemaVersion,
        route: decision.route,
        mode: decision.mode,
        action: decision.action,
        reason: decision.reason,
        executionPath: decision.executionPath,
        semanticDifference: decision.semanticDifference,
        plannedTools: decision.plannedTools,
        legacyTools: decision.legacyTools,
        shadowComparison: decision.shadowComparison
      }
    },
    agentTrace: {
      enumerable: false,
      value: finalizeTakeoverTrace(decision, outcome)
    },
    executionPlan: {
      enumerable: false,
      value: outcome.execution?.plan ?? decision.executionPlan ?? null
    },
    executionTrace: {
      enumerable: false,
      value: outcome.execution?.trace ?? null
    },
    agentStatus: {
      enumerable: false,
      value: outcome.agentStatus ?? null
    }
  });
  return result;
}

function itemLabel(apiName, catalog) {
  const item = catalog.itemByApiName.get(apiName);
  return item?.zhName ?? item?.shortName ?? apiName;
}

function formatItemRankingText(aggregation, query, catalog) {
  const best = aggregation.rankings[0];
  if (!best) {
    if ((aggregation.references ?? []).length === 0) {
      const categoryLabels = {
        radiant: "光明装备",
        artifact: "神器",
        emblem: "纹章",
        support: "辅助装备",
        set_special: "赛季特殊装备"
      };
      const scope = (query.itemCategories ?? [])
        .map((category) => categoryLabels[category] ?? category)
        .join("或");
      return scope
        ? `当前查询条件下没有${scope}的单件携带样本。`
        : "当前查询条件下没有可用的单件装备携带样本。";
    }
    return `没有单件装备达到样本阈值 ${query.minSamples}。`;
  }
  const stats = best.stats;
  const rankingMethod = aggregation.methodology === "category_relative_sample_tier_then_performance_v1"
    ? "排序：混榜先比较各装备在自身类别内的动态样本等级，同等级再比较经贝叶斯收缩的表现分；类别获取条件不同，结果只作描述性参考。"
    : "口径：按合法完整三件套是否包含该装备聚合；同一组合中的重复装备只计一次组合样本，并按原始样本量降序展示。表现分与标签用于解释，不改变该顺序。";
  return [
    `结论：${itemLabel(best.apiName, catalog)}在当前口径的单装备聚合中排名第一。`,
    `证据：前四率 ${(stats.top4Rate * 100).toFixed(1)}% / 登顶率 ${(stats.winRate * 100).toFixed(1)}% / 均名 ${stats.avgPlacement.toFixed(2)} / 样本 ${stats.games}。`,
    rankingMethod
  ].join("\n");
}

function buildItemPerformanceSummary(aggregation, query, catalog) {
  const target = [...(aggregation.rankings ?? []), ...(aggregation.references ?? [])]
    .find((entry) => entry.apiName === query.performanceItem) ?? null;
  const topRankings = (aggregation.rankings ?? []).slice(0, 3);
  const targetRank = (aggregation.rankings ?? []).findIndex((entry) => entry.apiName === query.performanceItem) + 1;
  const name = itemLabel(query.performanceItem, catalog);
  let conclusion;
  if (!target) {
    conclusion = `当前条件下没有 ${name} 的完整三件套聚合样本；以下展示同条件表现最好的 3 件装备作为参考。`;
  } else if (!target.qualified) {
    conclusion = target.excludedReason === "special_item_outlier_sample"
      ? `${name} 仅有 ${target.stats.games} 个样本，明显低于同类最高样本的相对阈值，已作为离群数据排除；暂不据此判断强弱。`
      : `${name} 有 ${target.stats.games} 个样本，但未达到当前样本门槛 ${query.minSamples}；已展示数据，暂不作强弱判断。`;
  } else if (targetRank > 0 && targetRank <= 3) {
    conclusion = `${name} 在当前条件下位列同类装备第 ${targetRank}，进入 Top 3；平均名次 ${target.stats.avgPlacement.toFixed(2)}，样本 ${target.stats.games}。`;
  } else {
    const baseline = topRankings.length
      ? topRankings.reduce((sum, entry) => sum + entry.stats.avgPlacement, 0) / topRankings.length
      : null;
    const difference = baseline == null ? null : target.stats.avgPlacement - baseline;
    conclusion = `${name} 当前排名第 ${targetRank || "-"}；平均名次 ${target.stats.avgPlacement.toFixed(2)}${difference == null ? "。" : `，比 Top 3 平均名次${difference > 0 ? "高" : "低"} ${Math.abs(difference).toFixed(2)}。`}`;
  }
  return { target, targetRank: targetRank > 0 ? targetRank : null, topRankings, conclusion };
}

function preferencesFor(options) {
  return {
    ...DEFAULT_QUERY_OPTIONS,
    ...(options.preferences ?? {})
  };
}

function catalogFor(options = {}) {
  if (options.catalog) return options.catalog;
  if (!options.compsData) return createCatalog();
  return createCatalog({
    units: buildUnitCatalogFromCompsData(options.compsData),
    traits: buildTraitCatalogFromCompsData(options.compsData)
  });
}

function sessionStoreFor(options) {
  return options.sessionStore ?? options.cacheStore ?? null;
}

function sessionKeyFor(options = {}) {
  return String(options.sessionKey ?? SESSION_LAST_QUERY_KEY);
}

function seasonContextIdFor(options = {}) {
  return String(options.seasonContextId ?? options.preferences?.seasonContextId ?? "set17-live");
}

function storeOptionsFor(options = {}, extra = {}) {
  return {
    ...extra,
    seasonContextId: seasonContextIdFor(options),
    providerVersion: options.providerVersion ?? options.preferences?.providerVersion ?? "metatft-live.v1",
    effectivePatch: options.effectivePatch ?? options.preferences?.effectivePatch ?? options.preferences?.patch ?? "current"
  };
}

function cacheRefreshDue(entry, refreshAfterMs, now = Date.now()) {
  const ttl = Number(refreshAfterMs);
  if (!entry || !Number.isFinite(ttl) || ttl <= 0) return false;
  const updatedAt = Date.parse(entry.updatedAt ?? "");
  return Number.isFinite(updatedAt) && now - updatedAt >= ttl;
}

function cacheEntryWithinRetention(entry, options = {}) {
  const retentionMs = Number(options.queryHardRetentionMs);
  if (!Number.isFinite(retentionMs) || retentionMs <= 0) return true;
  const updatedAt = Date.parse(entry?.updatedAt ?? "");
  const now = typeof options.now === "function" ? Number(options.now()) : Date.now();
  return Number.isFinite(updatedAt) && now - updatedAt <= retentionMs;
}

function cachedQueryState(key, entry, options = {}) {
  const revalidating = cacheRefreshDue(
    entry,
    options.queryRefreshAfterMs,
    typeof options.now === "function" ? Number(options.now()) : Date.now()
  );
  return {
    key,
    hit: true,
    stale: false,
    revalidating,
    refreshDue: revalidating,
    updatedAt: entry.updatedAt,
    expiresAt: entry.expiresAt
  };
}

export function conversationStateV2ModeFor(options = {}) {
  const value = String(
    options.conversationStateV2Mode
    ?? process.env.TFT_AGENT_CONVERSATION_STATE_V2_MODE
    ?? "off"
  ).trim().toLowerCase();
  return CONVERSATION_STATE_V2_MODES.has(value) ? value : "off";
}

function emitRecommendationProgress(options, type, data = {}) {
  if (typeof options?.onProgress !== "function") return;
  try {
    options.onProgress({
      schemaVersion: "recommendation-progress.v1",
      type,
      data
    });
  } catch {
    // Progress reporting is observational and cannot change recommendation results.
  }
}

function semanticResultForConversationResolution(resolution, interpretation) {
  const frame = resolution.resolvedTaskFrame;
  return {
    taskFrame: frame,
    telemetry: {
      schemaVersion: "semantic-parser-telemetry.v1",
      durationMs: 0,
      usage: { cachedInputTokens: 0, uncachedInputTokens: 0, outputTokens: 0 },
      budget: {
        maxInputTokens: 1200,
        maxOutputTokens: 300,
        maxLatencyMs: 1500,
        maxExamples: 0
      },
      exampleIds: [],
      provider: interpretation?.telemetry?.provider ?? "conversation_state_v2",
      providerFallback: interpretation?.telemetry?.providerFallback ?? null,
      providerCalled: interpretation?.telemetry?.providerCalled === true,
      providerSucceeded: interpretation?.telemetry?.providerSucceeded === true,
      providerUsage: interpretation?.telemetry?.providerUsage ?? null,
      providerError: interpretation?.telemetry?.providerError ?? null
    },
    stateBar: {
      objective: frame.goal,
      unresolvedAmbiguities: frame.ambiguities,
      remainingBudget: {}
    },
    contextResolution: {
      schemaVersion: resolution.schemaVersion,
      taskFrame: frame,
      resolved: true,
      usedConversation: resolution.inheritedFields.length > 0,
      inheritedFields: resolution.inheritedFields,
      changedFields: resolution.changedFields
    },
    clarificationPolicy: {
      taskFrame: frame,
      needsClarification: false,
      blocking: false,
      strategy: "conversation_state_v2"
    }
  };
}

function actionOnlyGroupFollowupFrame(input, conversationState) {
  if (!isActionOnlyBuildFollowup(input)) return null;
  if (conversationState?.pendingClarification) return null;
  const active = conversationState?.activeTask?.taskFrame;
  if (!active) return null;
  const traitEntities = [
    ...(active.concepts ?? []),
    ...(active.subjects ?? [])
  ].filter((entity) => entity?.expectedType === "trait" && entity?.resolvedId);
  const cost = active.constraints?.cost;
  if (cost === undefined && traitEntities.length === 0) return null;
  return createTaskFrame({
    domain: "tft",
    action: "recommend",
    goal: "recommend_builds_for_candidate_group",
    concepts: traitEntities,
    constraints: {
      ...(cost !== undefined ? { cost } : {}),
      targetEntityType: "champion",
      relation: "member_of_trait",
      current: true,
      ...(active.constraints?.patch !== undefined ? { patch: active.constraints.patch } : {}),
      ...(active.constraints?.days !== undefined ? { days: active.constraints.days } : {}),
      ...(active.constraints?.rank !== undefined ? { rank: active.constraints.rank } : {}),
      ...(active.constraints?.minSamples !== undefined ? { minSamples: active.constraints.minSamples } : {}),
      ...(active.constraints?.queue !== undefined ? { queue: active.constraints.queue } : {})
    },
    expectedOutput: ["recommendations", "results", "evidence"],
    capabilityRequirements: ["entity_catalog_filtering", "unit_build_statistics"],
    confidence: 1,
    understandingStatus: "understood_and_supported",
    contextReferences: [{ type: "last_result", fields: ["shownEntities"] }]
  });
}

function semanticResultForRecoveredFrame(frame, provider = "action_only_build_followup") {
  return {
    taskFrame: frame,
    telemetry: {
      schemaVersion: "semantic-parser-telemetry.v1",
      durationMs: 0,
      usage: { cachedInputTokens: 0, uncachedInputTokens: 0, outputTokens: 0 },
      budget: {
        maxInputTokens: 1200,
        maxOutputTokens: 300,
        maxLatencyMs: 1500,
        maxExamples: 0
      },
      exampleIds: [],
      provider,
      providerFallback: null,
      providerCalled: false,
      providerSucceeded: false
    },
    stateBar: {
      objective: frame.goal,
      unresolvedAmbiguities: frame.ambiguities,
      remainingBudget: {}
    },
    contextResolution: {
      schemaVersion: "context-resolution.v1",
      taskFrame: frame,
      resolved: true,
      usedConversation: true,
      inheritedFields: ["cost", "targetEntityType", "relation"],
      changedFields: ["goal", "capabilityRequirements"]
    },
    clarificationPolicy: {
      taskFrame: frame,
      needsClarification: false,
      blocking: false,
      strategy: provider
    }
  };
}

function providerInvocationFor(interpretation) {
  const telemetry = interpretation?.telemetry ?? {};
  const fallback = telemetry.providerFallback ?? null;
  const corrected = fallback?.used === true && [
    "contextual_task_recovery",
    "action_only_build_followup_policy",
    "catalog_backed_input_correction"
  ].includes(fallback?.reason);
  return {
    attempted: telemetry.providerCalled === true,
    succeeded: telemetry.providerSucceeded === true,
    accepted: telemetry.providerSucceeded === true && fallback?.used !== true,
    corrected,
    correctionReason: fallback?.reason ?? null,
    usage: telemetry.providerUsage ?? null,
    validationErrors: telemetry.providerError ? [telemetry.providerError] : []
  };
}

async function interpretConversationV2(input, state, options, catalog) {
  const interpreter = options.turnInterpreter ?? interpretTurn;
  const interpretationState = options.startNewTask === true
    ? createConversationState({ seasonContextId: seasonContextIdFor(options) })
    : state;
  const raw = await interpreter({
    currentMessage: input,
    conversationState: interpretationState,
    semanticProvider: options.turnDeltaProvider ?? options.semanticTaskProvider,
    semanticTaskParser: options.semanticTaskParser ?? parseSemanticTask,
    semanticExampleStore: options.semanticExampleStore,
    catalog,
    version: options.effectivePatch ?? catalog?.version ?? null,
    currentTime: options.currentTime ?? null,
    seasonContextId: seasonContextIdFor(options),
    entitySemanticRetriever: options.semanticRetriever,
    entityCandidateRetriever: options.entityCandidateRetriever,
    entityCandidateReranker: options.semanticEntityReranker,
    domainPolicy: options.conversationDomainPolicy ?? tftConversationPolicy,
    budget: options.turnInterpreterBudget
  });
  const interpretation = raw?.turnDelta
    ? raw
    : {
      schemaVersion: "turn-interpreter.v1",
      turnDelta: raw,
      telemetry: { provider: "injected", providerFallback: null },
      messages: []
    };
  const resolution = reduceConversationState({
    state,
    delta: interpretation.turnDelta,
    defaults: options.conversationDefaults ?? {},
    domainPolicy: options.conversationDomainPolicy ?? tftConversationPolicy
  });
  return { interpretation, resolution };
}

function controlledConversationText(resolution, state) {
  const missingBuildSubject = resolution.resolvedTaskFrame?.goal === "unit_build_rankings"
    && resolution.resolvedTaskFrame?.ambiguities?.some((entry) => (
      entry?.code === "missing_subject"
      || entry?.missingFields?.includes?.("subjects")
      || entry?.missingFields?.includes?.("subject.champion")
  ));
  if (missingBuildSubject) {
    return "要查哪个英雄的出装？请告诉我英雄名称。";
  }
  const queryTypeAmbiguity = resolution.resolvedTaskFrame?.ambiguities?.find((entry) => (
    entry?.code === "ambiguous_query_type"
    || entry?.missingFields?.includes?.("query_type")
  ));
  if (queryTypeAmbiguity) {
    const unit = resolution.resolvedTaskFrame?.subjects?.find((entity) => (
      entity?.expectedType === "champion"
    ));
    const name = unit?.canonicalName ?? unit?.rawText ?? "这个英雄";
    return `你想查询${name}的推荐装备、所在阵容，还是技能与棋子资料？`;
  }
  if (resolution.decision === "exhausted") {
    const shown = state.lastResult?.shownIds?.length ?? state.lastResult?.returnedCount ?? 0;
    const total = state.lastResult?.totalCount;
    const count = total == null ? String(shown) : `${shown}/${total}`;
    return `当前条件下的结果已全部展示（${count}）。你可以明确修改一个条件后继续。`;
  }
  if (resolution.decision === "cancelled") return "已取消当前任务。";
  if (resolution.decision === "unsupported") return "我理解了任务变化，但当前能力不支持执行。";
  if (resolution.decision === "invalid_delta") return "本轮任务变化不符合受控协议，请换一种方式说明要继续、修改还是切换任务。";
  return "我还不能确定本轮是继续当前任务、修改条件还是开始新任务，请补充一个关键信息。";
}

function controlledConversationSuggestions(resolution) {
  const missingBuildSubject = resolution.resolvedTaskFrame?.goal === "unit_build_rankings"
    && resolution.resolvedTaskFrame?.ambiguities?.some((entry) => (
      entry?.code === "missing_subject"
      || entry?.missingFields?.includes?.("subjects")
      || entry?.missingFields?.includes?.("subject.champion")
    ));
  if (missingBuildSubject) return [];
  const queryTypeAmbiguity = resolution.resolvedTaskFrame?.ambiguities?.find((entry) => (
    entry?.code === "ambiguous_query_type"
    || entry?.missingFields?.includes?.("query_type")
  ));
  if (!queryTypeAmbiguity) return [];
  const unit = resolution.resolvedTaskFrame?.subjects?.find((entity) => (
    entity?.expectedType === "champion"
  ));
  const name = unit?.canonicalName ?? unit?.rawText ?? "这个英雄";
  return [`${name}推荐装备`, `${name}所在阵容`, `${name}技能描述（棋子资料）`];
}

async function controlledConversationResponse(input, state, interpretation, resolution, options) {
  if (resolution.decision === "cancelled") {
    await setStoreEntry(
      sessionStoreFor(options),
      "deleteSessionState",
      sessionKeyFor(options),
      storeOptionsFor(options)
    );
  } else if (resolution.decision === "clarify" || resolution.decision === "invalid_delta") {
    await setStoreEntry(
      sessionStoreFor(options),
      "setSessionState",
      sessionKeyFor(options),
      resolution.nextState,
      storeOptionsFor(options, { ttlMs: options.sessionTtlMs })
    );
  }
  return {
    type: resolution.decision === "exhausted"
      ? "conversation_exhausted"
      : resolution.decision === "cancelled"
        ? "conversation_cancelled"
        : "clarification",
    parsed: null,
    query: state.query ?? null,
    validation: {
      valid: resolution.decision === "exhausted" || resolution.decision === "cancelled",
      errors: resolution.warnings,
      warnings: []
    },
    clarification: resolution.decision === "clarify" || resolution.decision === "invalid_delta"
      ? {
        needsClarification: true,
        blocking: true,
        reason: resolution.nextState.pendingClarification?.reason ?? resolution.decision,
        question: controlledConversationText(resolution, state),
        suggestions: controlledConversationSuggestions(resolution)
      }
      : null,
    filteredBuilds: [],
    rankedBuilds: [],
    results: [],
    text: controlledConversationText(resolution, state),
    conversation: {
      mode: "on",
      stateVersion: state.schemaVersion,
      delta: interpretation.turnDelta,
      resolution,
      providerFallback: interpretation.telemetry?.providerFallback ?? null,
      providerInvocation: providerInvocationFor(interpretation)
    },
    rawInput: input
  };
}

async function getStoreEntry(store, method, ...args) {
  if (!store?.[method]) return null;
  return store[method](...args);
}

async function setStoreEntry(store, method, ...args) {
  if (!store?.[method]) return null;
  return store[method](...args);
}

function lastQueryFromSession(value) {
  return value?.query ?? value?.last_query ?? value ?? null;
}

function inheritCompRankingFromSession(parsed, sessionValue, options = {}) {
  const previousQuery = lastQueryFromSession(sessionValue);
  if (!isCompIntent(previousQuery?.intent) || !isCompRankingFollowUp(parsed, previousQuery)) {
    return { parsed, inherited: false, inheritedKeys: [] };
  }

  const next = { ...parsed, intent: isCompIntent(parsed?.intent) ? parsed.intent : previousQuery.intent };
  const continuationWording = /^(?:那|再|继续|换成|改成|如果|然后)|(?:呢|再看|换成|改成)/u
    .test(String(parsed?.rawInput ?? "").trim());
  const explicitFreshCompRequest = isCompIntent(parsed?.intent)
    && !parsed?.preferenceRequested
    && !continuationWording;
  if (explicitFreshCompRequest) {
    return { parsed, inherited: false, inheritedKeys: [] };
  }
  const inheritedKeys = [];
  for (const key of ["rankFilter", "days", "patch", "queue", "minSamples", "sort", "metrics", "limit", "specialMode"]) {
    const current = next[key];
    const missing = current === undefined || (Array.isArray(current) && current.length === 0);
    if (!missing || previousQuery[key] === undefined || Object.hasOwn(options.explicitPreferences ?? {}, key)) continue;
    next[key] = Array.isArray(previousQuery[key]) ? [...previousQuery[key]] : previousQuery[key];
    inheritedKeys.push(key);
  }
  if (previousQuery.preferenceRequested && !explicitFreshCompRequest) {
    const current = next.preferenceConditions ?? {};
    const previous = previousQuery.preferenceConditions ?? {};
    const merged = { ...current };
    for (const key of ["strategy", "reroll", "goal", "contested", "difficulty", "beginnerFriendly", "count", "returnAll"]) {
      const missing = merged[key] === undefined || merged[key] === null;
      if (!missing || previous[key] === undefined || previous[key] === null) continue;
      if (key === "strategy" && current.reroll === false && previous[key] === "reroll") continue;
      if (key === "reroll" && current.strategy === "reroll" && previous[key] === false) continue;
      merged[key] = previous[key];
      inheritedKeys.push(`preferenceConditions.${key}`);
    }
    next.preferenceRequested = true;
    next.preferenceConditions = merged;
  }
  if (parsed.sort === "win_first") next.metrics = ["win_rate"];
  if (parsed.sort === "top4_first") next.metrics = ["top4_rate"];
  if (parsed.sort === "avg_first") next.metrics = ["avg_placement"];
  if (parsed.sort === "games_first" || parsed.sort === "robust_first") next.metrics = ["popularity"];
  next.sessionContext = {
    inherited: inheritedKeys.length > 0,
    sourceKey: SESSION_LAST_QUERY_KEY,
    inheritedKeys,
    fieldOrigins: Object.fromEntries(inheritedKeys.map((key) => [key, ["conversation"]]))
  };
  return { parsed: next, inherited: inheritedKeys.length > 0, inheritedKeys };
}

function compConstraintSource(parsed, options, key) {
  const origins = parsed.sessionContext?.fieldOrigins?.[key];
  if (origins?.includes("conversation")) return "conversation";
  if (parsed[key] !== undefined && !parsed.sessionContext?.inheritedKeys?.includes(key)) return "current_input";
  return Object.hasOwn(options.explicitPreferences ?? {}, key) ? "preference" : "system_default";
}

function structuredParserFor(options) {
  const parser = options.structuredParser;
  if (!parser) return null;
  if (typeof parser === "function") return parser;
  if (typeof parser.parse === "function") return parser.parse.bind(parser);
  if (typeof parser.parseQuery === "function") return parser.parseQuery.bind(parser);
  return null;
}

async function applySemanticIntentHint(input, parsed, options = {}) {
  const parser = parsed?.parser ?? {};
  const needsSemanticIntent = parser.intentExplicit !== true
    || asArray(parser.unresolvedEntityHints).length > 0
    || asArray(parser.entityAmbiguities).length > 0;
  if (!options.semanticRetriever?.search || !needsSemanticIntent) return parsed;
  try {
    const hits = await options.semanticRetriever.search(input, {
      seasonContextId: seasonContextIdFor(options),
      documentTypes: ["intent_sample"],
      patch: options.preferences?.patch ?? "current",
      locale: options.semanticLocale ?? "zh-CN",
      topK: 3,
      minimumScore: Number(options.semanticIntentMinimumScore ?? 0.72)
    });
    const first = hits.find((hit) => SEMANTIC_INTENTS.has(hit.intent));
    const second = hits.find((hit) => hit !== first && SEMANTIC_INTENTS.has(hit.intent));
    const minimumScore = Number(options.semanticIntentMinimumScore ?? 0.72);
    const minimumMargin = Number(options.semanticIntentMinimumMargin ?? 0.06);
    const accepted = first
      && first.score >= minimumScore
      && (!second || first.intent === second.intent || first.score - second.score >= minimumMargin);
    return {
      ...parsed,
      ...(accepted ? { intent: first.intent } : {}),
      parser: {
        ...(parsed.parser ?? {}),
        semanticIntent: {
          attempted: true,
          accepted: Boolean(accepted),
          intent: accepted ? first.intent : null,
          evidenceId: accepted ? first.id : null,
          score: first?.score ?? null,
          candidates: hits.slice(0, 3).map((hit) => ({ id: hit.id, intent: hit.intent, score: hit.score }))
        }
      }
    };
  } catch (error) {
    return {
      ...parsed,
      parser: {
        ...(parsed.parser ?? {}),
        semanticIntent: { attempted: true, accepted: false, error: error?.code ?? error?.name ?? "error" }
      }
    };
  }
}

function semanticEntityCandidate(hit, catalog) {
  const type = hit.documentType === "unit" || hit.documentType === "unit_description"
    ? "unit"
    : ["item", "item_description", "emblem_description"].includes(hit.documentType)
      ? "item"
      : ["trait", "trait_description"].includes(hit.documentType)
        ? "trait"
        : null;
  if (!type || !hit.apiName) return null;
  const record = type === "unit"
    ? catalog.unitByApiName.get(hit.apiName)
    : type === "item"
      ? catalog.itemByApiName.get(hit.apiName)
      : catalog.traitByFilterId.get(hit.apiName) ?? catalog.traitByApiName.get(hit.apiName);
  if (!record || record.current === false) return null;
  return {
    id: hit.id,
    entityType: type,
    apiName: type === "trait" ? record.apiName : hit.apiName,
    filterId: type === "trait" ? record.filterId : null,
    label: hit.metadata?.canonicalName
      ?? record.preferredDisplayName
      ?? record.displayName
      ?? record.shortName
      ?? record.zhName
      ?? hit.apiName,
    matchedAlias: hit.metadata?.matchedAlias ?? null,
    confidence: Number(hit.score),
    source: "persistent_semantic_index",
    evidenceId: hit.id
  };
}

async function applySemanticEntityHints(input, parsed, options = {}, catalog) {
  const parser = parsed?.parser ?? {};
  const needsEntitySearch = !parsed.unit
    || asArray(parser.unresolvedEntityHints).length > 0
    || asArray(parser.entityAmbiguities).length > 0;
  if (!options.semanticRetriever?.search || !needsEntitySearch) return parsed;
  try {
    const hits = await options.semanticRetriever.search(input, {
      seasonContextId: seasonContextIdFor(options),
      documentTypes: ["unit", "item", "trait", "unit_description", "item_description", "trait_description", "emblem_description"],
      patch: options.preferences?.patch ?? "current",
      locale: options.semanticLocale ?? "zh-CN",
      topK: Number(options.semanticEntityLimit ?? 8),
      minimumScore: Number(options.semanticEntityMinimumScore ?? 0.76)
    });
    const candidates = hits.map((hit) => semanticEntityCandidate(hit, catalog)).filter(Boolean);
    const units = candidates.filter((candidate) => candidate.entityType === "unit");
    const first = units[0];
    const second = units[1];
    const minimumScore = Number(options.semanticEntityMinimumScore ?? 0.76);
    const minimumMargin = Number(options.semanticEntityMinimumMargin ?? 0.06);
    const acceptedUnit = !parsed.unit
      && first
      && first.confidence >= minimumScore
      && (!second || first.confidence - second.confidence >= minimumMargin)
      ? first
      : null;
    return {
      ...parsed,
      ...(acceptedUnit ? { unit: acceptedUnit.apiName, unitAlias: acceptedUnit.label } : {}),
      parser: {
        ...parser,
        entityMatches: acceptedUnit ? [
          ...(parser.entityMatches ?? []),
          {
            entityType: "unit",
            apiName: acceptedUnit.apiName,
            alias: acceptedUnit.label,
            matchType: "semantic_index",
            confidence: acceptedUnit.confidence,
            evidenceId: acceptedUnit.evidenceId
          }
        ] : parser.entityMatches ?? [],
        semanticEntities: {
          attempted: true,
          acceptedUnit: acceptedUnit?.apiName ?? null,
          evidenceId: acceptedUnit?.evidenceId ?? null,
          candidates: candidates.slice(0, Number(options.semanticEntityLimit ?? 8))
        }
      }
    };
  } catch (error) {
    return {
      ...parsed,
      parser: {
        ...parser,
        semanticEntities: { attempted: true, acceptedUnit: null, candidates: [], error: error?.code ?? error?.name ?? "error" }
      }
    };
  }
}

async function callStructuredParser(input, parsed, options, catalog) {
  const parser = structuredParserFor(options);
  if (!parser) {
    return {
      ok: false,
      error: "structuredParser must be a function or expose parse()"
    };
  }

  try {
    const raw = await parser({
      input,
      parsed,
      catalogSummary: {
        units: catalog.units.length,
        items: catalog.items.length,
        traits: catalog.traits.length
      }
    });
    const validation = validateStructuredParserOutput(raw);
    return {
      ok: validation.valid,
      raw,
      value: validation.value,
      errors: validation.errors
    };
  } catch (error) {
    return {
      ok: false,
      error: error.message
    };
  }
}

function resolvedItemApiNamesForMentions(mentions, reparsed) {
  const matches = reparsed.parser?.entityMatches ?? [];
  return uniqueArray(asArray(mentions).flatMap((mention) => {
    const normalizedMention = normalizeAlias(mention);
    return matches
      .filter((match) => match.entityType === "item" && normalizeAlias(match.alias) === normalizedMention)
      .map((match) => match.apiName);
  }));
}

function mergeStructuredParserResult(parsed, structured, reparsed) {
  const applied = [];
  const next = {
    ...parsed,
    parser: {
      ...(parsed.parser ?? {}),
      usedLLM: true,
      entityMatches: [
        ...(parsed.parser?.entityMatches ?? []),
        ...(reparsed.parser?.entityMatches ?? [])
      ],
      unresolvedEntityHints: reparsed.parser?.unresolvedEntityHints ?? [],
      comparison: reparsed.parser?.comparison ?? parsed.parser?.comparison,
      structuredParser: {
        attempted: true,
        valid: true,
        entityMentions: structured.entities,
        constraints: structured.constraints,
        needsClarification: structured.needsClarification,
        // Provider-authored clarification prose is not catalog-validated and
        // must never be surfaced to users as product guidance.
        clarificationQuestion: null,
        applied
      }
    }
  };

  const applyScalar = (key, value) => {
    if (next[key] !== undefined || value === undefined) return;
    next[key] = value;
    applied.push(key);
  };
  const applyArray = (key, values) => {
    if (asArray(next[key]).length > 0 || asArray(values).length === 0) return;
    next[key] = values;
    applied.push(key);
  };

  if (isCompIntent(structured.intent)) {
    next.intent = structured.intent;
    applied.push("intent");
  }

  if (!next.unit && reparsed.unit) {
    next.unit = reparsed.unit;
    next.unitAlias = reparsed.unitAlias;
    applied.push("unit");
  }
  applyArray("traitFilters", uniqueArray([...(parsed.traitFilters ?? []), ...(reparsed.traitFilters ?? [])]));
  const structuredLockedItems = resolvedItemApiNamesForMentions(
    structured.constraints.lockedItemMentions,
    reparsed
  );
  const structuredComparisonItems = resolvedItemApiNamesForMentions(
    structured.constraints.comparisonItemMentions,
    reparsed
  );
  if (structured.intent === "item_carrier_rankings") {
    const carrierItems = resolvedItemApiNamesForMentions(
      [
        ...(structured.entities.itemMentions ?? []),
        ...(structured.constraints.lockedItemMentions ?? [])
      ],
      reparsed
    );
    if (carrierItems.length === 1) {
      next.intent = "item_carrier_rankings";
      next.carrierItem = carrierItems[0];
      next.lockedItems = [];
      next.ownedItems = [];
      applied.push("intent", "carrierItem");
    }
  }
  const reclassifyAmbiguousItems = parsed.parser?.multipleItemRelationAmbiguous
    && structured.intent === "unit_item_comparison";
  const lockedItems = uniqueArray([
    ...(reclassifyAmbiguousItems ? [] : (parsed.lockedItems ?? parsed.ownedItems ?? [])),
    ...(reclassifyAmbiguousItems ? [] : (reparsed.lockedItems ?? reparsed.ownedItems ?? [])),
    ...(structured.intent === "item_carrier_rankings" ? [] : structuredLockedItems)
  ]);
  const comparisonItems = uniqueArray([
    ...(parsed.comparisonItems ?? []),
    ...(reparsed.comparisonItems ?? []),
    ...structuredComparisonItems
  ]).filter((item) => !lockedItems.includes(item));
  if (lockedItems.length > 0 || reclassifyAmbiguousItems) {
    next.lockedItems = lockedItems;
    next.ownedItems = lockedItems;
    applied.push("lockedItems");
  }
  if (comparisonItems.length > 0) {
    next.comparisonItems = comparisonItems;
    next.comparisonMode = structured.constraints.comparisonMode ?? "exclusive_presence";
    next.intent = "unit_item_comparison";
    next.parser.comparison = {
      requested: true,
      itemApiNames: comparisonItems,
      ownedItemApiNames: lockedItems
    };
    applied.push("comparisonItems");
  }
  const structuredExcludedItems = resolvedItemApiNamesForMentions(
    structured.constraints.excludedItemMentions,
    reparsed
  );
  const excludedItems = uniqueArray([
    ...(parsed.excludedItems ?? []),
    ...(reparsed.excludedItems ?? []),
    ...structuredExcludedItems
  ]);
  if (excludedItems.length > 0) {
    next.excludedItems = excludedItems;
    next.lockedItems = asArray(next.lockedItems ?? next.ownedItems).filter((item) => !excludedItems.includes(item));
    next.ownedItems = next.lockedItems;
    next.comparisonItems = asArray(next.comparisonItems).filter((item) => !excludedItems.includes(item));
    applied.push("excludedItems");
  }
  applyScalar("intent", structured.intent);
  applyArray("starLevel", structured.constraints.starLevel);
  applyScalar("itemCount", structured.constraints.itemCount);
  applyScalar("itemPolicy", structured.constraints.itemPolicy ?? reparsed.itemPolicy);
  applyArray("rankFilter", structured.constraints.rankFilter);
  applyScalar("days", structured.constraints.days);
  applyScalar("patch", structured.constraints.patch);
  applyScalar("queue", structured.constraints.queue);
  applyScalar("minSamples", structured.constraints.minSamples);
  applyScalar("sort", structured.constraints.sort);
  applyScalar("primaryMetric", structured.constraints.primaryMetric);

  if (
    structured.intent === "unit_best_3_items"
    && lockedItems.length > 0
    && comparisonItems.length === 0
  ) {
    next.parser.multipleItemRelationAmbiguous = false;
  }
  if (structured.intent === "unit_item_comparison" && comparisonItems.length >= 2) {
    next.parser.multipleItemRelationAmbiguous = false;
    next.parser.genericSpecialComparisonRequested = false;
  }
  applyArray("metrics", structured.constraints.metrics);
  applyScalar("limit", structured.constraints.limit);

  const structuredPreferences = {
    strategy: structured.constraints.strategy,
    reroll: structured.constraints.reroll,
    goal: structured.constraints.goal,
    contested: structured.constraints.contested,
    difficulty: structured.constraints.difficulty,
    beginnerFriendly: structured.constraints.beginnerFriendly,
    count: structured.constraints.count,
    returnAll: structured.constraints.returnAll
  };
  const hasStructuredPreferences = Object.values(structuredPreferences)
    .some((value) => value !== undefined);
  if (hasStructuredPreferences && structured.intent === "comp_rankings") {
    const existing = parsed.preferenceRequested ? parsed.preferenceConditions ?? {} : {};
    const rejected = [];
    const merged = {};
    for (const key of ["strategy", "reroll", "goal", "contested", "difficulty", "beginnerFriendly", "count", "returnAll"]) {
      const current = existing[key];
      const proposed = structuredPreferences[key];
      merged[key] = current !== undefined && current !== null ? current : proposed ?? null;
    }
    if (existing.reroll === false && merged.strategy === "reroll") {
      merged.strategy = null;
      rejected.push("strategy");
    }
    if (existing.strategy === "reroll" && merged.reroll === false) {
      merged.reroll = true;
      rejected.push("reroll");
    }
    merged.count = Number.isInteger(merged.count) ? merged.count : 3;
    merged.returnAll = merged.returnAll === true;
    next.preferenceRequested = true;
    next.preferenceConditions = merged;
    next.intent = "comp_rankings";
    next.parser.structuredParser.rejectedCompConstraints = rejected;
    applied.push("preferenceConditions");
  }

  if (next.intent === "comp_analysis") {
    next.analysis = {
      ...parseCompAnalysisRequest(next.rawInput ?? parsed.rawInput ?? "", {
        units: next.unit ? [next.unit] : [],
        traits: next.traitFilters ?? []
      }),
      requested: true
    };
    applied.push("analysis");
  }

  return next;
}

function parseQueryDeterministically(input, options, catalog) {
  return parseQuery(input, {
    catalog,
    highConfidenceFuzzy: options.highConfidenceFuzzy,
    compQuery: options.preferences
  });
}

async function parseQueryWithOptionalStructuredParser(input, options, catalog, parsedSeed = null) {
  const parsed = parsedSeed ?? parseQueryDeterministically(input, options, catalog);
  if (!shouldUseStructuredParser(parsed, options)) return parsed;

  const result = await callStructuredParser(input, parsed, options, catalog);
  if (!result.ok) {
    return {
      ...parsed,
      parser: {
        ...(parsed.parser ?? {}),
        structuredParser: {
          attempted: true,
          valid: false,
          errors: result.errors ?? [result.error ?? "structured parser failed"]
        }
      }
    };
  }

  const expansion = buildStructuredParserExpansion(result.value);
  const reparsed = expansion
    ? parseQuery(`${input}。${expansion}`, {
      catalog,
      highConfidenceFuzzy: options.highConfidenceFuzzy,
      compQuery: options.preferences
    })
    : parseQuery(input, {
      catalog,
      highConfidenceFuzzy: options.highConfidenceFuzzy,
      compQuery: options.preferences
    });

  return mergeStructuredParserResult(parsed, result.value, reparsed);
}

function buildClarificationEntityCandidates(input, parsed, query, catalog, options = {}) {
  const semanticCandidates = (parsed.parser?.semanticEntities?.candidates ?? []).map((candidate) => ({
    ...candidate,
    inputFragment: input,
    queryText: `${input} ${candidate.label}`.trim()
  }));
  if (options.useEntityCandidateRetriever === false) return semanticCandidates;

  const retriever = options.entityCandidateRetriever ?? retrieveEntityCandidates;
  if (typeof retriever !== "function") return semanticCandidates;

  const requests = [];
  if (!query.unit) {
    requests.push({ entityType: "unit", inputFragment: input, preserveCandidateFragment: true });
  }
  for (const hint of parsed.parser?.unresolvedEntityHints ?? []) {
    requests.push(hint);
  }

  const candidates = requests.flatMap((request) => retriever(request.inputFragment, {
    catalog,
    entityTypes: [request.entityType],
    limit: options.entityCandidateLimit ?? 5,
    parsed
  }).map((candidate) => {
    const inputFragment = request.preserveCandidateFragment
      ? candidate.inputFragment ?? request.inputFragment
      : request.inputFragment;
    return {
      ...candidate,
      inputFragment,
      queryText: replaceInputFragment(input, inputFragment, candidate.label ?? candidate.matchedAlias)
    };
  }));
  candidates.push(...semanticCandidates);

  const unique = new Map();
  for (const candidate of candidates) {
    const key = `${candidate.entityType}:${candidate.apiName}`;
    const current = unique.get(key);
    if (!current || candidate.confidence > current.confidence) unique.set(key, candidate);
  }
  return [...unique.values()];
}

function replaceInputFragment(input, fragment, replacement) {
  const text = String(input ?? "");
  const needle = String(fragment ?? "");
  if (!needle || !replacement) return text;
  const index = text.toLowerCase().indexOf(needle.toLowerCase());
  if (index < 0) return `${text} ${replacement}`.trim();
  return `${text.slice(0, index)}${replacement}${text.slice(index + needle.length)}`;
}

function fieldValue(query, camelKey, snakeKey) {
  return query?.[camelKey] ?? query?.[snakeKey];
}

function comparisonContinuationPolicy(parsed, lastQuery) {
  if (/(?:只看|仅看|只用|仅用|只要|仅要)/.test(String(parsed.rawInput ?? ""))) {
    return parsed.itemPolicy ?? lastQuery.itemPolicy;
  }
  const candidates = new Set([parsed.itemPolicy, lastQuery.itemPolicy].filter(Boolean));
  if (candidates.has("include_special")) return "include_special";
  if (candidates.has("include_artifact") && candidates.has("include_radiant")) return "include_special";
  if (candidates.has("include_artifact")) return "include_artifact";
  if (candidates.has("include_radiant")) return "include_radiant";
  return parsed.itemPolicy ?? lastQuery.itemPolicy;
}

function primaryMetricForSort(sort) {
  if (sort === "win_first") return "winRate";
  if (sort === "avg_first") return "avgPlacement";
  if (sort === "games_first" || sort === "robust_first") return "games";
  if (sort === "top4_first") return "top4Rate";
  return undefined;
}

function inheritParsedFromSession(parsed, sessionValue) {
  const lastQuery = lastQueryFromSession(sessionValue);
  const priorComparisonItems = uniqueArray([
    ...asArray(fieldValue(lastQuery, "comparisonItems", "comparison_items")),
    ...asArray(lastQuery?.comparison?.itemApiNames)
  ]);
  const unitOnlyComparisonFollowUp = Boolean(
    parsed.unit
    && !parsed.parser?.intentExplicit
    && lastQuery?.intent === "unit_item_comparison"
    && priorComparisonItems.length >= 2
    && asArray(parsed.lockedItems ?? parsed.ownedItems).length === 0
    && asArray(parsed.excludedItems).length === 0
    && asArray(parsed.traitFilters).length === 0
    && asArray(parsed.itemCategories).length === 0
    && !parsed.compMention
  );

  if (parsed.unit && !unitOnlyComparisonFollowUp) {
    return {
      parsed,
      inherited: false,
      inheritedKeys: []
    };
  }

  if ((parsed.parser?.entityAmbiguities ?? []).length > 0) {
    return {
      parsed,
      inherited: false,
      inheritedKeys: []
    };
  }

  if (!lastQuery?.unit || isCompIntent(lastQuery.intent)) {
    return {
      parsed,
      inherited: false,
      inheritedKeys: []
    };
  }

  const inheritedKeys = [];
  const explicitlyLockedItems = asArray(parsed.lockedItems ?? parsed.ownedItems);
  const explicitlyExcludedItems = asArray(parsed.excludedItems);
  const next = {
    ...parsed,
    parser: {
      ...(parsed.parser ?? {}),
      inheritedFromSession: true
    }
  };

  const inheritScalar = (key, camelKey = key, snakeKey = key) => {
    if (next[key] !== undefined) return;
    const value = fieldValue(lastQuery, camelKey, snakeKey);
    if (value === undefined) return;
    next[key] = value;
    inheritedKeys.push(key);
  };

  const inheritArray = (key, camelKey = key, snakeKey = key) => {
    if (asArray(next[key]).length > 0) return;
    const value = asArray(fieldValue(lastQuery, camelKey, snakeKey));
    if (value.length === 0) return;
    next[key] = value;
    inheritedKeys.push(key);
  };

  const lastComparisonItems = uniqueArray([
    ...asArray(fieldValue(lastQuery, "comparisonItems", "comparison_items")),
    ...asArray(lastQuery.comparison?.itemApiNames)
  ]);
  const lastLockedItems = asArray(fieldValue(lastQuery, "lockedItems", "locked_items"));
  const previousLockedItems = lastLockedItems.length > 0
    ? lastLockedItems
    : asArray(fieldValue(lastQuery, "ownedItems", "owned_items"));
  const inputText = normalizeAlias(parsed.rawInput);
  const currentComparisonItems = asArray(parsed.comparisonItems);
  const currentResolvedItems = uniqueArray([
    ...currentComparisonItems,
    ...explicitlyLockedItems
  ]).filter((item) => !explicitlyExcludedItems.includes(item));
  const continuesComparison = lastQuery.intent === "unit_item_comparison"
    && lastComparisonItems.length >= 1;
  let comparisonContinuation = false;
  let comparisonContinuationKind = null;

  if (continuesComparison) {
    const replacement = /(?:换成|替换成|改成)/.test(inputText);
    const ownership = /(?:已经有|已有|我有|有了|带着|拿了|锁定)/.test(inputText);
    const removal = explicitlyExcludedItems.length > 0;
    const append = /^(?:那|再看|再加|加上|加入|还有)/.test(inputText)
      || lastQuery.pendingComparison === true;
    const explicitComparison = currentComparisonItems.length > 0;
    const constraintFollowUp = [
      parsed.rankFilter,
      parsed.days,
      parsed.patch,
      parsed.minSamples,
      parsed.sort
    ].some((value) => value !== undefined);

    if (replacement && currentResolvedItems.length > 0) {
      const replacementTargets = currentResolvedItems.filter((item) => lastComparisonItems.includes(item));
      const replacementCandidates = currentResolvedItems.filter((item) => !lastComparisonItems.includes(item));
      next.lockedItems = [...previousLockedItems];
      next.ownedItems = next.lockedItems;
      if (replacementTargets.length === 1 && replacementCandidates.length === 1) {
        next.comparisonItems = lastComparisonItems.map((item) => (
          item === replacementTargets[0] ? replacementCandidates[0] : item
        ));
        comparisonContinuationKind = "targeted_replacement";
      } else {
        next.comparisonItems = [...lastComparisonItems];
        next.parser.comparisonReplacementAmbiguous = true;
        next.parser.comparisonReplacementCandidates = replacementCandidates.length
          ? replacementCandidates
          : currentResolvedItems;
        comparisonContinuationKind = "replacement";
      }
      comparisonContinuation = true;
    } else if (removal) {
      next.comparisonItems = lastComparisonItems.filter((item) => !explicitlyExcludedItems.includes(item));
      next.lockedItems = previousLockedItems.filter((item) => !explicitlyExcludedItems.includes(item));
      next.ownedItems = next.lockedItems;
      comparisonContinuation = true;
      comparisonContinuationKind = "removal";
    } else if (ownership && currentResolvedItems.length > 0) {
      next.comparisonItems = [...lastComparisonItems];
      next.lockedItems = uniqueArray([...previousLockedItems, ...currentResolvedItems]);
      next.ownedItems = next.lockedItems;
      comparisonContinuation = true;
      comparisonContinuationKind = "ownership";
    } else if (explicitComparison) {
      next.comparisonItems = [...currentComparisonItems];
      next.lockedItems = explicitlyLockedItems.length > 0 ? explicitlyLockedItems : previousLockedItems;
      next.ownedItems = next.lockedItems;
      comparisonContinuation = true;
      comparisonContinuationKind = "explicit";
    } else if (append && currentResolvedItems.length > 0) {
      next.comparisonItems = uniqueArray([...lastComparisonItems, ...currentResolvedItems]);
      next.lockedItems = [...previousLockedItems];
      next.ownedItems = next.lockedItems;
      comparisonContinuation = true;
      comparisonContinuationKind = "append";
    } else if (constraintFollowUp) {
      next.comparisonItems = [...lastComparisonItems];
      next.lockedItems = [...previousLockedItems];
      next.ownedItems = next.lockedItems;
      comparisonContinuation = true;
      comparisonContinuationKind = "constraint";
    } else if (unitOnlyComparisonFollowUp) {
      next.comparisonItems = [...lastComparisonItems];
      next.lockedItems = [...previousLockedItems];
      next.ownedItems = next.lockedItems;
      comparisonContinuation = true;
      comparisonContinuationKind = "unit";
    }

    if (comparisonContinuation) {
      next.intent = "unit_item_comparison";
      next.pendingComparison = false;
      next.comparisonMode = "exclusive_presence";
      next.primaryMetric = parsed.primaryMetric
        ?? primaryMetricForSort(parsed.sort)
        ?? lastQuery.primaryMetric
        ?? "top4Rate";
      next.sort = parsed.sort ?? lastQuery.sort;
      next.itemPolicy = comparisonContinuationPolicy(parsed, lastQuery);
      next.parser.multipleItemRelationAmbiguous = false;
      next.parser.comparison = {
        requested: true,
        itemApiNames: next.comparisonItems,
        ownedItemApiNames: next.lockedItems
      };
      inheritedKeys.push("comparisonItems", "comparisonMode");
      if (next.lockedItems.length > explicitlyLockedItems.length) inheritedKeys.push("lockedItems");
      inheritedKeys.push("primaryMetric");
    }
  }

  if (!next.unit) {
    next.unit = lastQuery.unit;
    inheritedKeys.push("unit");
  }
  if (!parsed.parser?.intentExplicit && lastQuery.intent) {
    next.intent = lastQuery.intent;
    inheritedKeys.push("intent");
  }
  inheritArray("starLevel", "starLevel", "star_level");
  inheritScalar("itemCount", "itemCount", "item_count");
  if (!lastQuery.defaultContext) {
    inheritArray("traitFilters", "traitFilters", "trait_filters");
  }
  inheritArray("lockedItems", "lockedItems", "locked_items");
  if (asArray(next.lockedItems).length === 0) {
    inheritArray("lockedItems", "ownedItems", "owned_items");
  }
  next.ownedItems = asArray(next.lockedItems);
  if (!next.compMention && lastQuery.comp?.status === "applied" && lastQuery.comp?.value?.selection === "explicit") {
    next.comp = lastQuery.comp;
    inheritedKeys.push("comp");
  }
  inheritArray("excludedItems", "excludedItems", "excluded_items");
  if (explicitlyExcludedItems.length > 0) {
    next.lockedItems = asArray(next.lockedItems)
      .filter((item) => !explicitlyExcludedItems.includes(item));
    next.ownedItems = next.lockedItems;
  }
  if (explicitlyLockedItems.length > 0) {
    next.excludedItems = asArray(next.excludedItems)
      .filter((item) => !explicitlyLockedItems.includes(item));
  }
  inheritScalar("itemPolicy", "itemPolicy", "item_policy");
  inheritScalar("itemPolicyScope", "itemPolicyScope", "item_policy_scope");
  inheritArray("itemCategories", "itemCategories", "item_categories");
  inheritArray("rankFilter", "rankFilter", "rank");
  inheritScalar("days");
  inheritScalar("patch");
  inheritScalar("queue");
  const currentInputHasSpecialScope = parsed.itemPolicy && parsed.itemPolicy !== "ordinary_only";
  const previousMinSamplesSource = fieldValue(lastQuery, "minSamplesSource", "min_samples_source");
  if (!currentInputHasSpecialScope || ["current_input", "conversation"].includes(previousMinSamplesSource)) {
    inheritScalar("minSamples", "minSamples", "min_samples");
  }
  inheritScalar("sort");

  if (!comparisonContinuation && asArray(next.comparisonItems).length > 0) {
    next.comparisonMode = next.comparisonMode ?? "exclusive_presence";
    next.primaryMetric = next.primaryMetric ?? "top4Rate";
    next.parser.comparison = {
      requested: true,
      itemApiNames: next.comparisonItems,
      ownedItemApiNames: next.lockedItems
    };
  }

  next.sessionContext = {
    inherited: true,
    sourceKey: SESSION_LAST_QUERY_KEY,
    inheritedKeys,
    fieldOrigins: {
      unit: parsed.unit ? ["current_input"] : ["conversation"],
      ...(comparisonContinuation
        ? {
          comparisonItems: comparisonContinuationKind === "explicit"
            ? ["current_input"]
            : ["append", "removal", "targeted_replacement"].includes(comparisonContinuationKind)
              ? ["conversation", "current_input"]
              : ["conversation"],
          lockedItems: comparisonContinuationKind === "ownership"
            ? ["conversation", "current_input"]
            : ["conversation"],
          primaryMetric: parsed.primaryMetric || primaryMetricForSort(parsed.sort)
            ? ["current_input"]
            : ["conversation"]
        }
        : {})
    }
  };

  return {
    parsed: next,
    inherited: true,
    inheritedKeys
  };
}

function canPreinheritUnitFollowUp(parsed) {
  if (parsed?.unit || isCompIntent(parsed?.intent)) return false;
  if ((parsed?.parser?.entityAmbiguities ?? []).length > 0) return false;
  return (parsed?.ownedItems ?? []).length > 0
    || Boolean(parsed?.performanceItem)
    || (parsed?.excludedItems ?? []).length > 0
    || (parsed?.itemCategories ?? []).length > 0
    || (parsed?.traitFilters ?? []).length > 0
    || parsed?.minSamples !== undefined
    || parsed?.days !== undefined
    || (parsed?.rankFilter ?? []).length > 0
    || parsed?.sort !== undefined
    || Boolean(parsed?.parser?.comparison?.requested)
    || (parsed?.parser?.unresolvedEntityHints ?? []).some((hint) => (
      hint.entityType === "item" || hint.entityType === "trait"
    ));
}

function serializeQueryForSession(query) {
  return {
    seasonContextId: query.seasonContextId ?? "set17-live",
    providerVersion: query.providerVersion ?? null,
    effectivePatch: query.effectivePatch ?? query.patch ?? null,
    intent: query.intent,
    unit: query.unit,
    starLevel: query.starLevel,
    itemCount: query.itemCount,
    traitFilters: query.traitFilters,
    lockedItems: query.lockedItems ?? query.ownedItems,
    comparisonItems: query.comparisonItems,
    comparisonMode: query.comparisonMode,
    performanceItem: query.performanceItem ?? null,
    carrierItem: query.carrierItem ?? query.item ?? null,
    cost: query.cost,
    targetEntityType: query.targetEntityType,
    relation: query.relation,
    primaryMetric: query.primaryMetric,
    pendingComparison: Boolean(query.pendingComparison),
    comp: query.comp?.status === "applied" && query.comp?.value?.selection === "explicit"
      ? query.comp
      : null,
    ownedItems: query.ownedItems,
    excludedItems: query.excludedItems,
    itemPolicy: query.itemPolicy,
    itemPolicyScope: query.itemPolicyScope,
    itemCategories: query.itemCategories,
    rankFilter: query.rankFilter,
    days: query.days,
    patch: query.patch,
    queue: query.queue,
    minSamples: query.minSamples,
    minSamplesSource: query.constraintSources?.min_samples?.source ?? null,
    sort: query.sort,
    defaultContext: query.defaultContext
      ? {
        clusterId: query.defaultContext.clusterId,
        compName: query.defaultContext.compName,
        units: query.defaultContext.units,
        traitFilters: query.defaultContext.traitFilters,
        sourceEndpoint: query.defaultContext.sourceEndpoint
      }
      : null
  };
}

async function resolveCompConstraint(query, parsed, options, catalog) {
  if (options.comp !== undefined) {
    return { value: options.comp, cache: null, plan: null };
  }

  const explicitValue = parsed.comp?.value ?? parsed.compMention;
  if (!explicitValue) {
    return { value: null, cache: null, plan: null, warnings: [] };
  }
  const explicitSource = parsed.sessionContext?.inheritedKeys?.includes("comp")
    ? "conversation"
    : "current_input";
  const directExplicit = explicitValue
    ? resolveExplicitComp(explicitValue, [], { unit: query.unit, catalog })
    : null;
  if (directExplicit) {
    return {
      value: createAppliedCompConstraint(directExplicit, {
        selection: "explicit",
        source: explicitSource
      }),
      cache: null,
      plan: null
    };
  }

  const plan = planMetaTFTCompCandidates(query);
  const cacheStore = options.cacheStore ?? null;
  const cacheKey = makeCompCandidateCacheKey({
    seasonContextId: query.seasonContextId,
    providerVersion: query.providerVersion,
    effectivePatch: query.effectivePatch,
    unit: query.unit,
    days: query.days,
    rankFilter: query.rankFilter,
    patch: query.patch,
    queue: query.queue,
    minSamples: query.minSamples,
    semanticsVersion: COMP_FILTER_SEMANTICS_VERSION
  });
  let response = options.compCandidatesResponse;
  let cache = { key: cacheKey, hit: false, stale: false };
  const warnings = [];

  if (response === undefined && !options.bypassDefaultContextCache) {
    const cached = await getStoreEntry(cacheStore, "getDefaultContext", cacheKey, storeOptionsFor(options));
    if (cached?.value?.response !== undefined) {
      response = cached.value.response;
      cache = {
        key: cacheKey,
        hit: true,
        stale: false,
        updatedAt: cached.updatedAt,
        expiresAt: cached.expiresAt
      };
    }
  }

  if (response === undefined && options.metaTFTClient) {
    try {
      response = await executePlannedStructuredQuery(
        options.retrievalPlan,
        "unit_comp_candidates",
        async (params) => {
          const plannedQuery = {
            ...query,
            unit: params.unit,
            days: params.days,
            patch: params.patch,
            queue: params.queue,
            rankFilter: params.rank,
            minSamples: params.minSamples
          };
          const explorerPlan = planMetaTFTCompCandidates(plannedQuery);
          return typeof options.metaTFTClient.getCompCandidates === "function"
            ? options.metaTFTClient.getCompCandidates(explorerPlan, {
              timeoutMs: options.metaTFTTimeoutMs
            })
            : options.metaTFTClient.getExactUnitsTraits2(explorerPlan.params);
        },
        {
          intent: query.intent,
          toolExecutor: options.toolExecutor,
          agentRun: options.agentRun,
          signal: options.abortSignal,
          timeoutMs: options.toolTimeoutMs
        }
      );
      const stored = await setStoreEntry(cacheStore, "setDefaultContext", cacheKey, {
        request: plan,
        response,
        source: "metatft",
        semanticsVersion: COMP_FILTER_SEMANTICS_VERSION
      }, storeOptionsFor(options, { ttlMs: options.defaultContextTtlMs }));
      cache.updatedAt = stored?.updatedAt ?? response?.capture?.capturedAt ?? new Date().toISOString();
      cache.expiresAt = stored?.expiresAt ?? null;
    } catch (error) {
      const stale = await getStoreEntry(cacheStore, "getDefaultContext", cacheKey, storeOptionsFor(options, { allowExpired: true }));
      if (stale?.value?.response !== undefined && cacheEntryWithinRetention(stale, options)) {
        response = stale.value.response;
        cache = {
          key: cacheKey,
          hit: true,
          stale: true,
          updatedAt: stale.updatedAt,
          expiresAt: stale.expiresAt
        };
        warnings.push(`Comp 候选实时请求失败，已使用 ${stale.updatedAt} 的同口径过期缓存。`);
      } else {
        warnings.push(`Comp 候选请求失败：${error.message}`);
      }
    }
  }

  if (response === undefined) {
    return {
      value: createUnavailableCompConstraint({
        reason: "candidate_fetch_failed",
        stabilityThreshold: query.minSamples
      }),
      cache,
      plan,
      warnings,
      error: explicitValue ? `未能解析用户指定的 Comp“${explicitValue}”` : null
    };
  }

  const defaultComp = buildDefaultCompContext(response, {
    unit: query.unit,
    minSamples: query.minSamples,
    catalog
  });
  const selection = defaultComp.selection;
  if (explicitValue) {
    const explicit = resolveExplicitComp(explicitValue, selection.candidates, {
      unit: query.unit,
      catalog
    });
    if (!explicit) {
      return {
        value: createUnavailableCompConstraint({
          reason: "explicit_comp_not_found",
          stabilityThreshold: query.minSamples
        }),
        cache,
        plan,
        warnings,
        error: `未找到与“${explicitValue}”匹配且包含当前英雄的 Comp`
      };
    }
    return {
      value: createAppliedCompConstraint(explicit, {
        selection: "explicit",
        source: explicitSource
      }),
      cache,
      plan,
      warnings
    };
  }

  return {
    value: defaultComp.constraint,
    cache,
    plan,
    warnings,
    selection
  };
}

async function recommendItemCarriersForInput(
  input,
  parsed,
  options,
  catalog,
  semanticShadowResult
) {
  const query = itemCarrierQuery(parsed, options);
  const itemRecord = catalog.itemByApiName.get(query.item);
  if (!itemRecord) {
    return attachRetrievalAudit({
      type: "clarification",
      parsed,
      query,
      validation: { valid: false, errors: ["缺少可识别的装备"], warnings: [] },
      clarification: {
        needsClarification: true,
        blocking: true,
        question: "请指定要查询携带者的装备名称。"
      },
      carriers: [],
      rankedBuilds: [],
      text: "请指定要查询携带者的装备名称。"
    }, input, catalog);
  }

  const localDecision = unavailableItemDecision({ ...query, carrierItem: query.item }, catalog);
  if (localDecision) {
    return attachRetrievalAudit({
      type: "item_carrier_rankings",
      parsed,
      query,
      validation: { valid: true, errors: [], warnings: [] },
      localDecision,
      carriers: [],
      rankedBuilds: [],
      text: localDecision.text
    }, input, catalog);
  }

  const validation = { valid: true, errors: [], warnings: [] };
  const retrievalAudit = createRetrievalAudit({
    parsed,
    query,
    validation,
    clarification: null
  }, input, catalog, options.retrievalPlanner ?? RETRIEVAL_PLANNER);
  const semanticRouting = semanticTakeoverDecision(
    semanticShadowResult,
    retrievalAudit.retrievalPlan,
    options
  );
  const executionPlan = activeExecutionPlan(
    semanticShadowResult,
    semanticRouting,
    "item_carrier_rankings",
    query,
    options.toolRegistry ?? options.executionPlanExecutor?.registry
  );
  const queryCacheKey = makeQueryCacheKey(query);
  const cacheStore = options.cacheStore ?? null;
  let packet = options.itemCarrierResponse;
  let queryCache = { key: queryCacheKey, hit: false, stale: false };
  const warnings = [];

  if (packet === undefined && !options.bypassQueryCache) {
    const cached = await getStoreEntry(cacheStore, "getQuery", queryCacheKey, storeOptionsFor(options));
    if (cached?.value?.response !== undefined) {
      packet = cached.value.response;
      queryCache = cachedQueryState(queryCacheKey, cached, options);
    }
  }

  if (packet === undefined) {
    try {
      packet = await executePlannedStructuredQuery(
        retrievalAudit.retrievalPlan,
        "item_carrier_rankings",
        async (params) => {
          const plannedQuery = {
            ...query,
            item: params.item,
            days: params.days,
            patch: params.patch,
            queue: params.queue,
            rankFilter: params.rank,
            minSamples: params.minSamples,
            limit: params.limit,
            buildLimit: params.buildLimit,
            positiveOnly: params.positiveOnly,
            sort: params.sort,
            includeUnits: params.includeUnits ?? query.includeUnits ?? [],
            excludeUnits: params.excludeUnits ?? query.excludeUnits ?? []
          };
          if (typeof options.metaTFTClient?.getItemCarrierBuilds !== "function") {
            throw new Error("item carrier rankings require getItemCarrierBuilds()");
          }
          const plan = planMetaTFTItemCarrierBuilds(plannedQuery);
          const isPbe = String(plannedQuery.queue).toUpperCase() === "PBE";
          const useItemDetailBaseline = plan.endpoint === "item_detail";
          if (!useItemDetailBaseline && !isPbe && typeof options.compsClient?.getUnitItemsProcessed !== "function") {
            throw new Error("item carrier rankings require getUnitItemsProcessed()");
          }
          const baselineParams = {
            queue: plannedQuery.queue,
            patch: plannedQuery.patch,
            days: plannedQuery.days,
            permit_filter_adjustment: "true",
            ...(plannedQuery.queue === "1100" && plannedQuery.rankFilter?.length
              ? { rank: [...plannedQuery.rankFilter].sort().join(",") }
              : {})
          };
          const buildResponse = await options.metaTFTClient.getItemCarrierBuilds(
            plan,
            { timeoutMs: options.metaTFTTimeoutMs }
          );
          let baselineResponse;
          if (useItemDetailBaseline) {
            baselineResponse = buildResponse;
          } else {
            const processed = typeof options.compsClient?.getUnitItemsProcessed === "function"
              ? await options.compsClient.getUnitItemsProcessed(baselineParams).catch((err) => {
                if (!isPbe) throw err;
                return { units: {} };
              })
              : { units: {} };
            const hasUnits = Array.isArray(processed?.units)
              ? processed.units.length > 0
              : Object.keys(processed?.units ?? processed?.data?.units ?? processed?.results?.units ?? {}).length > 0;
            baselineResponse = !hasUnits && isPbe
              ? await options.metaTFTClient.getItemCarrierBuilds(
                planMetaTFTItemCarrierBuilds({ ...plannedQuery, includeUnits: [], excludeUnits: [] }),
                { timeoutMs: options.metaTFTTimeoutMs }
              )
              : processed;
          }
          return {
            source: "metatft",
            updatedAt: baselineResponse?.updated
              ?? baselineResponse?.data?.updated
              ?? buildResponse?.capture?.capturedAt
              ?? new Date().toISOString(),
            buildResponse,
            baselineResponse
          };
        },
        {
          intent: query.intent,
          toolExecutor: options.toolExecutor,
          executionPlanExecutor: options.executionPlanExecutor,
          executionPlan,
          handlers: options.agentToolHandlers,
          agentRun: options.agentRun,
          signal: options.abortSignal,
          timeoutMs: options.toolTimeoutMs
        }
      );
      const stored = await setStoreEntry(cacheStore, "setQuery", queryCacheKey, {
        request: planMetaTFTItemCarrierBuilds(query),
        response: packet,
        source: "metatft",
        patch: query.patch
      }, storeOptionsFor(options, { ttlMs: options.queryTtlMs }));
      queryCache.updatedAt = stored?.updatedAt ?? packet.updatedAt ?? new Date().toISOString();
      queryCache.expiresAt = stored?.expiresAt ?? null;
    } catch (error) {
      const stale = await getStoreEntry(
        cacheStore,
        "getQuery",
        queryCacheKey,
        storeOptionsFor(options, { allowExpired: true })
      );
      if (stale?.value?.response === undefined || !cacheEntryWithinRetention(stale, options)) throw error;
      packet = stale.value.response;
      queryCache = {
        key: queryCacheKey,
        hit: true,
        stale: true,
        updatedAt: stale.updatedAt,
        expiresAt: stale.expiresAt
      };
      warnings.push(`实时统计请求失败，已使用 ${stale.updatedAt} 的过期装备携带者缓存`);
    }
  }

  const buildResponse = packet?.buildResponse ?? packet?.response ?? packet;
  const baselineResponse = packet?.baselineResponse ?? options.itemCarrierBaselineResponse;
  if (!baselineResponse) throw new Error("item carrier rankings require unit baseline data");

  const result = aggregateItemCarrierRankings(buildResponse, baselineResponse, query, { catalog });
  if (query.excludeUnits?.length) {
    const excludedSet = new Set(query.excludeUnits);
    result.carriers = (result.carriers ?? []).filter((carrier) => !excludedSet.has(carrier.unitApiName));
  }
  result.parsed = parsed;
  result.validation = validation;
  result.rankedBuilds = [];
  result.warnings = warnings;
  const carrierPlan = planMetaTFTItemCarrierBuilds(query);
  result.source = {
    provider: "MetaTFT",
    endpoint: carrierPlan.endpoint === "item_detail"
      ? "tft-stat-api/item_detail"
      : "tft-explorer-api/unit_builds + tft-comps-api/unit_items_processed",
    patch: query.patch,
    updatedAt: packet?.updatedAt ?? queryCache.updatedAt ?? null,
    cache: queryCache.stale ? "stale" : queryCache.hit ? "hit" : "miss"
  };
  result.cache = {
    query: queryCache,
    session: {
      inherited: false,
      inheritedKeys: [],
      updatedAt: null,
      writtenAt: null
    }
  };
  const itemName = itemRecord.preferredDisplayName
    ?? itemRecord.shortName
    ?? itemRecord.zhName
    ?? query.item;
  result.text = result.carriers.length
    ? `${itemName}共找到 ${result.carriers.length} 个正向提升携带者。`
    : `${itemName}在当前样本门槛下没有正向提升携带者。`;
  result.taskFrame = semanticShadowResult?.semanticResult?.taskFrame ?? null;
  result.capabilityMatch = semanticShadowResult?.capabilityMatch ?? null;
  result.executionPlan = semanticShadowResult?.executionPlanning?.plan ?? executionPlan ?? null;
  attachSemanticTakeover(result, semanticRouting, {
    toolStatus: queryCache.stale ? "degraded" : queryCache.hit ? "cache_hit" : "completed",
    conclusionStatus: "not_requested",
    failureLayer: queryCache.stale ? "tool" : null,
    latencyMs: semanticShadowResult?.semanticResult?.telemetry?.durationMs ?? 0
  });
  attachRetrievalAudit(result, input, catalog, retrievalAudit);
  const sessionWrite = await writeLastQuerySession(result, options);
  result.cache.session.writtenAt = sessionWrite?.updatedAt ?? null;
  return result;
}

function serializeResultIds(rankedBuilds = []) {
  return rankedBuilds
    .slice(0, 3)
    .map((build) => build.raw?.unit_builds ?? build.raw?.unit_build ?? build.items.join("|"));
}

async function writeLastQuerySession(result, options) {
  // Structured quick tasks deliberately skip reading session state so an old
  // task cannot leak into their deterministic input. They still need to write
  // their successful result, otherwise the next natural-language turn has no
  // active task to modify.
  if (options.useSession === false && options.persistSession !== true) return null;
  const conversation = options.conversationStateV2Context;
  if (conversation?.mode === "on") {
    result.conversation = {
      mode: "on",
      stateVersion: conversation.previousState.schemaVersion,
      delta: conversation.interpretation.turnDelta,
      resolution: conversation.resolution,
      providerFallback: conversation.interpretation.telemetry?.providerFallback ?? null,
      providerInvocation: providerInvocationFor(conversation.interpretation)
    };
    if (
      result.type === "clarification"
      || result.clarification?.blocking
      || result.validation?.valid === false
      || result.localDecision
    ) return null;
    const compatibilityQuery = isCompIntent(result.type)
      ? result.query
      : serializeQueryForSession(result.query);
    const state = updateConversationStateFromResult({
      previousState: conversation.previousState,
      resolution: conversation.resolution,
      result,
      delta: conversation.interpretation.turnDelta,
      updatedAt: new Date().toISOString(),
      compatibilityQuery
    });
    result.conversation.resultState = {
      shownCount: state.lastResult?.shownIds?.length ?? 0,
      returnedCount: state.lastResult?.returnedCount ?? 0,
      totalCount: state.lastResult?.totalCount ?? null
    };
    if (
      state === conversation.previousState
      || (
        state.lastResult == null
        && conversation.previousState.lastResult != null
      )
    ) return null;
    const entry = await setStoreEntry(
      sessionStoreFor(options),
      "setSessionState",
      sessionKeyFor(options),
      state,
      storeOptionsFor(options, { ttlMs: options.sessionTtlMs })
    );
    Object.defineProperty(result, "conversationState", {
      enumerable: false,
      value: state
    });
    return entry;
  }
  const pendingComparison = options.allowPendingComparison === true
    && result.query?.intent === "unit_item_comparison"
    && Boolean(result.query?.unit);
  if (result.validation && !result.validation.valid && !pendingComparison) return null;
  const compatibilityQuery = isCompIntent(result.type)
    ? result.query
    : serializeQueryForSession(result.query);
  const resultIds = isCompIntent(result.type)
    ? Object.values(result.rankings ?? {}).flat().slice(0, 10).map((comp) => comp.compId)
    : result.type === "item_carrier_rankings"
      ? (result.carriers ?? []).map((carrier) => carrier.unitApiName).slice(0, ITEM_CARRIER_MAX_LIMIT)
      : serializeResultIds(result.rankedBuilds);

  return setStoreEntry(sessionStoreFor(options), "setSessionState", sessionKeyFor(options), {
    query: compatibilityQuery,
    lastResultIds: resultIds,
    updatedAt: new Date().toISOString()
  }, {
    ...storeOptionsFor(options, { ttlMs: options.sessionTtlMs })
  });
}

export function createRecommendationFromRows(input, responseOrRows, options = {}) {
  const catalog = catalogFor(options);
  const parsed = options.parsed ?? parseQuery(input, {
    catalog,
    highConfidenceFuzzy: options.highConfidenceFuzzy
  });
  const query = buildQueryContext(parsed, {
    catalog,
    preferences: options.preferences,
    comp: options.comp
  });
  const validation = validateQueryContext(query, { catalog });
  const validatedQuery = {
    ...query,
    validation,
    sessionContext: parsed.sessionContext ?? null,
    warnings: [
      ...query.warnings,
      ...validation.warnings,
      ...(options.additionalWarnings ?? [])
    ]
  };
  const plan = validation.valid ? planMetaTFTUnitBuilds(validatedQuery) : null;
  const entityCandidates = buildClarificationEntityCandidates(input, parsed, validatedQuery, catalog, options);
  const clarification = evaluateClarification(parsed, validatedQuery, validation, {
    catalog,
    entityCandidates
  });

  if (!validation.valid || clarification.blocking) {
    return attachRetrievalAudit({
      type: responseTypeForQuery(validatedQuery, clarification),
      parsed,
      query: validatedQuery,
      validation,
      plan,
      clarification,
      filteredBuilds: [],
      rankedBuilds: [],
      results: [],
      overlap: null,
      decision: null,
      text: clarification.needsClarification
        ? clarification.question
        : `无法查询：${validation.errors.join("；")}`
    }, input, catalog);
  }

  const localDecision = unavailableItemDecision(validatedQuery, catalog);
  if (localDecision) {
    return attachRetrievalAudit({
      type: responseTypeForQuery(validatedQuery),
      parsed,
      query: validatedQuery,
      validation,
      plan: null,
      clarification,
      localDecision,
      rows: [],
      filteredBuilds: [],
      rankedBuilds: [],
      results: [],
      overlap: null,
      decision: localDecision,
      text: localDecision.text
    }, input, catalog);
  }

  const rows = normalizeUnitBuildRows(responseOrRows);
  const filtered = filterBuildRows(rows, validatedQuery, { catalog });
  const comparison = compareItemOptions(filtered.builds, validatedQuery, {
    catalog,
    evidenceReliable: options.evidenceReliable !== false,
    maxOverlapRate: options.comparisonOptions?.maxOverlapRate,
    materialThresholds: options.comparisonOptions?.materialThresholds
  });
  const itemRanking = ["unit_item_rankings", "unit_emblem_rankings"].includes(validatedQuery.intent)
    ? aggregateUnitItemRankings(filtered.builds, validatedQuery, { catalog })
    : null;
  const itemPerformance = itemRanking && validatedQuery.performanceItem
    ? buildItemPerformanceSummary(itemRanking, validatedQuery, catalog)
    : null;
  const rankedBuilds = itemRanking
    ? []
    : comparison
    ? comparisonRankedBuilds(comparison)
    : rankBuilds(filtered.builds, validatedQuery);
  const text = itemPerformance
    ? itemPerformance.conclusion
    : itemRanking
    ? formatItemRankingText(itemRanking, validatedQuery, catalog)
    : formatRecommendation(rankedBuilds, validatedQuery, {
      catalog,
      warnings: filtered.warnings,
      comparison
    });

  return attachRetrievalAudit({
    type: responseTypeForQuery(validatedQuery),
    parsed,
    query: validatedQuery,
    validation,
    clarification,
    plan,
    rows,
    filteredBuilds: filtered.builds,
    rankedBuilds,
    itemRankings: itemRanking?.rankings ?? [],
    itemRankingReferences: itemRanking?.references ?? [],
    itemRankingMethodology: itemRanking ? {
      methodology: itemRanking.methodology,
      totalGames: itemRanking.totalGames,
      completeBuildCount: itemRanking.completeBuildCount,
      coverageReliable: itemRanking.coverageReliable,
      sampleFloor: itemRanking.sampleFloor
    } : null,
    itemPerformance,
    comparison,
    results: comparison?.entries ?? [],
    overlap: comparison?.overlap ?? null,
    decision: comparison?.decision ?? null,
    source: {
      provider: responseOrRows?.provenance?.provider ?? "metatft",
      providerVersion: responseOrRows?.provenance?.providerVersion ?? options.providerVersion ?? "metatft-live.v1",
      seasonContextId: responseOrRows?.provenance?.seasonContextId ?? options.seasonContextId ?? "set17-live",
      endpoint: plan?.path === "/tft-stat-api/unit_detail_items"
        ? "tft-stat-api/unit_detail_items"
        : "tft-explorer-api/unit_builds",
      patch: responseOrRows?.provenance?.effectivePatch ?? validatedQuery.patch ?? null,
      effectivePatch: responseOrRows?.provenance?.effectivePatch ?? validatedQuery.patch ?? null,
      region: responseOrRows?.provenance?.region ?? null,
      queue: responseOrRows?.provenance?.queue ?? validatedQuery.queue ?? null,
      updatedAt: responseOrRows?.provenance?.fetchedAt ?? null,
      fetchedAt: responseOrRows?.provenance?.fetchedAt ?? null,
      cache: "provided"
    },
    text
  }, input, catalog);
}

export async function recommendForInput(input, options = {}) {
  const catalog = catalogFor(options);
  const cacheStore = options.cacheStore ?? null;
  const semanticParser = options.semanticTaskParser ?? parseSemanticTask;
  const directParsed = options.directParsed && typeof options.directParsed === "object"
    ? structuredClone(options.directParsed)
    : null;
  const conversationMode = directParsed ? "off" : conversationStateV2ModeFor(options);
  const initialSessionEntry = options.useSession === false
    ? null
    : await getStoreEntry(sessionStoreFor(options), "getSessionState", sessionKeyFor(options), storeOptionsFor(options));
  const conversationState = migrateLegacySessionToConversationState(
    initialSessionEntry?.value ?? {},
    { seasonContextId: seasonContextIdFor(options) }
  );
  let conversationV2 = null;
  if (conversationMode !== "off") {
    const { interpretation, resolution } = await interpretConversationV2(
      input,
      conversationState,
      options,
      catalog
    );
    if (
      conversationMode === "on"
      && resolution.decision === "execute"
      && resolution.resolvedTaskFrame
    ) {
      resolution.resolvedTaskFrame = await applyDeterministicTftSemantics(
        resolution.resolvedTaskFrame,
        input,
        {
          catalog,
          dynamicContext: {
            version: options.effectivePatch ?? catalog?.version ?? null,
            currentTime: options.currentTime ?? null
          },
          conversation: options.startNewTask === true
            ? []
            : [
                ...(conversationState.taskHistory ?? []),
                ...(conversationState.activeTask?.taskFrame ? [conversationState.activeTask] : [])
              ],
          managedConstraintFields: Array.isArray(interpretation.turnDelta?.constraintOperations)
            ? interpretation.turnDelta.constraintOperations.map((operation) => operation?.field).filter(Boolean)
            : [],
          entitySemanticRetriever: options.semanticRetriever,
          entityCandidateRetriever: options.entityCandidateRetriever,
          entityCandidateReranker: options.semanticEntityReranker
        }
      );
    }
    conversationV2 = {
      mode: conversationMode,
      previousState: conversationState,
      interpretation,
      resolution,
      semanticShadow: null,
      comparison: null
    };
    emitRecommendationProgress(options, "understanding.resolved", {
      conversation: {
        mode: conversationMode,
        stateVersion: conversationState.schemaVersion,
        delta: interpretation.turnDelta,
        resolution,
        providerFallback: interpretation.telemetry?.providerFallback ?? null
      }
    });
    if (conversationMode === "on" && resolution.decision !== "execute") {
      return controlledConversationResponse(
        input,
        conversationState,
        interpretation,
        resolution,
        options
      );
    }
    options = {
      ...options,
      conversationStateV2Context: conversationV2
    };
  }
  const actionOnlyFrame = conversationMode !== "on" && conversationState
    ? actionOnlyGroupFollowupFrame(input, conversationState)
    : null;
  const semanticTaskPromise = directParsed || options.semanticShadow === false
    ? null
    : conversationMode === "on"
      ? Promise.resolve(semanticResultForConversationResolution(
        conversationV2.resolution,
        conversationV2.interpretation
      ))
      : actionOnlyFrame
        ? Promise.resolve(semanticResultForRecoveredFrame(actionOnlyFrame))
      : Promise.resolve().then(() => semanticParser(input, {
        catalog,
        conversation: options.semanticConversation ?? [
          ...(conversationState.taskHistory ?? []),
          ...(conversationState.activeTask?.taskFrame ? [conversationState.activeTask] : [])
        ],
        dynamicContext: {
          version: options.effectivePatch ?? catalog?.version ?? null,
          currentTime: options.currentTime ?? null,
          userState: options.semanticUserState ?? null
        },
        exampleStore: options.semanticExampleStore,
        provider: options.semanticTaskProvider,
        providerFailureFallback: true,
        budget: options.semanticParserBudget,
        entitySemanticRetriever: options.semanticRetriever,
        entityCandidateRetriever: options.entityCandidateRetriever,
        entityCandidateReranker: options.semanticEntityReranker
      }));
  semanticTaskPromise?.catch(() => {});
  const hasResolvedParsedInput = Boolean(
    options.resolvedParsedInput
    && typeof options.resolvedParsedInput === "object"
    && !Array.isArray(options.resolvedParsedInput)
  );
  let deterministicParsed = directParsed ?? (hasResolvedParsedInput
    ? structuredClone(options.resolvedParsedInput)
    : parseQueryDeterministically(input, options, catalog));
  if (!directParsed && conversationMode !== "on" && !hasResolvedParsedInput) {
    deterministicParsed = await applySemanticIntentHint(input, deterministicParsed, options);
    deterministicParsed = await applySemanticEntityHints(input, deterministicParsed, options, catalog);
  }
  let semanticShadowResult = null;
  if (semanticTaskPromise) {
    semanticShadowResult = await runSemanticShadow(input, deterministicParsed, {
      parser: () => semanticTaskPromise,
      agentRun: options.agentRun,
      toolRegistry: options.toolRegistry,
      planner: options.controlledPlanner,
      plannerFallback: options.controlledPlannerFallback,
      compositeTools: options.compositeTools,
      legacyTaskPlanCompatibility: options.executionPlanSovereignty !== true
    });
  }
  if (
    conversationMode === "shadow"
    && conversationV2?.resolution?.decision === "execute"
  ) {
    conversationV2.semanticShadow = await runSemanticShadow(input, deterministicParsed, {
      parser: async () => semanticResultForConversationResolution(
        conversationV2.resolution,
        conversationV2.interpretation
      ),
      toolRegistry: options.toolRegistry,
      planner: options.controlledPlanner,
      plannerFallback: options.controlledPlannerFallback,
      compositeTools: options.compositeTools,
      legacyTaskPlanCompatibility: false
    });
  }
  const structuredParserNeededBeforeSession = shouldUseStructuredParser(deterministicParsed, options);
  const noSessionMerge = { parsed: deterministicParsed, inherited: false, inheritedKeys: [] };
  const initialCompSessionMerge = conversationMode === "on"
    ? noSessionMerge
    : inheritCompRankingFromSession(deterministicParsed, initialSessionEntry?.value, options);
  const initialUnitSessionMerge = conversationMode === "on"
    ? noSessionMerge
    : !isCompIntent(initialCompSessionMerge.parsed.intent)
      && canPreinheritUnitFollowUp(initialCompSessionMerge.parsed)
      ? inheritParsedFromSession(initialCompSessionMerge.parsed, initialSessionEntry?.value)
      : { parsed: initialCompSessionMerge.parsed, inherited: false, inheritedKeys: [] };
  let parsedInput = directParsed
    ?? (conversationMode === "on"
    ? resolvedTaskFrameToParsed(conversationV2.resolution.resolvedTaskFrame, {
      input,
      executionPlan: semanticShadowResult?.executionPlanning?.plan,
      presentation: conversationV2.interpretation.turnDelta.presentation,
      taskRelation: conversationV2.interpretation.turnDelta.taskRelation,
      dialogueAct: conversationV2.interpretation.turnDelta.dialogueAct,
      lastResult: conversationState.lastResult,
      providerUsed: conversationV2.interpretation.telemetry?.provider === "injected"
        && !conversationV2.interpretation.telemetry?.providerFallback?.used
    })
    : await parseQueryWithOptionalStructuredParser(
      input,
      {
        ...options,
        forceStructuredParser: Boolean(options.forceStructuredParser || structuredParserNeededBeforeSession)
      },
      catalog,
      initialUnitSessionMerge.parsed
    ));
  const compSessionMerge = conversationMode === "on"
    ? { parsed: parsedInput, inherited: false, inheritedKeys: [] }
    : initialCompSessionMerge.inherited
      ? {
        parsed: parsedInput,
        inherited: true,
        inheritedKeys: initialCompSessionMerge.inheritedKeys
      }
      : inheritCompRankingFromSession(parsedInput, initialSessionEntry?.value, options);
  parsedInput = compSessionMerge.parsed;
  if (conversationMode !== "on") {
    parsedInput = applyControlledSemanticCorrection(parsedInput, semanticShadowResult, options);
  }
  const progressIntentEnvelope = createIntentEnvelope({
    input,
    parsed: parsedInput,
    query: parsedInput,
    catalog
  });
  emitRecommendationProgress(options, "plan.ready", {
    conversation: conversationV2 ? {
      mode: conversationMode,
      stateVersion: conversationState.schemaVersion,
      delta: conversationV2.interpretation.turnDelta,
      resolution: conversationV2.resolution,
      providerFallback: conversationV2.interpretation.telemetry?.providerFallback ?? null
    } : null,
    agent: {
      executionPlan: semanticShadowResult?.executionPlanning?.plan ?? null
    },
    intentEnvelope: progressIntentEnvelope,
    intent: parsedInput.intent ?? null
  });
  emitRecommendationProgress(options, "retrieval.started", {
    source: isCompIntent(parsedInput.intent) ? "metatft_compositions" : "metatft_structured"
  });

  const semanticNativePlan = semanticNativeExecutionPlan(semanticShadowResult, options);
  if (semanticNativePlan) {
    const finalTool = semanticNativePlan.steps.at(-1).tool;
    const execution = await options.executionPlanExecutor.execute(
      semanticNativePlan,
      {
        handlers: options.agentToolHandlers ?? {},
        run: options.agentRun,
        signal: options.abortSignal,
        intent: finalTool
      }
    );
    if (execution.status === "completed") {
      const value = execution.result;
      const taskFrame = semanticShadowResult.semanticResult?.taskFrame ?? null;
      const text = semanticNativeText(value, taskFrame);
      const semanticTraitFilters = [...new Set([
        ...(parsedInput.traitFilters ?? []),
        ...[...(taskFrame?.concepts ?? []), ...(taskFrame?.subjects ?? []), ...(taskFrame?.candidates ?? [])]
          .filter((entity) => entity?.expectedType === "trait" && entity?.resolvedId)
          .map((entity) => entity.resolvedId)
      ])];
      const result = {
        type: value?.type ?? "tool_using_agent_result",
        parsed: parsedInput,
        query: {
          ...parsedInput,
          intent: finalTool,
          traitFilters: semanticTraitFilters,
          ...(taskFrame?.constraints?.cost !== undefined ? { cost: taskFrame.constraints.cost } : {}),
          warnings: parsedInput.warnings ?? []
        },
        validation: { valid: true, errors: [], warnings: [] },
        clarification: null,
        taskFrame,
        capabilityMatch: semanticShadowResult.capabilityMatch,
        executionPlan: semanticNativePlan,
        plannerInvocation: semanticShadowResult.executionPlanning?.plannerInvocation ?? null,
        executionTrace: execution.trace,
        agentStatus: statusAfterExecution(semanticShadowResult.statusProtocol, execution),
        result: value,
        resultMode: value?.resultMode ?? null,
        results: value?.results ?? [],
        sourceId: typeof value?.source === "string" ? value.source : null,
        source: semanticNativeSource(value, finalTool),
        sourceUpdatedAt: value?.updatedAt ?? null,
        text,
        answer: {
          summary: text,
          methodology: semanticNativePlan.steps.length > 1
            ? "先按官方当前赛季实体目录筛选候选，再用相同统计口径批量比较候选的主流出装。"
            : "由已注册的只读结构化工具按当前赛季条件查询。"
        }
      };
      await writeLastQuerySession(result, options);
      return result;
    }
    const failedExecutionStep = execution.results?.find((entry) => entry.status === "failed");
    const executionFailure = failedExecutionStep?.toolResult?.error?.message
      ?? failedExecutionStep?.error
      ?? execution.evidenceValidation?.errors?.[0]
      ?? execution.resultPolicyExecution?.error
      ?? "unknown_execution_failure";
    throw Object.assign(new Error(`Semantic execution plan failed: ${executionFailure}`), {
      code: "semantic_execution_plan_failed",
      execution
    });
  }

  const unknownEntityCandidates = parsedInput.intent === "unknown"
    ? buildClarificationEntityCandidates(input, parsedInput, { unit: parsedInput.unit }, catalog, options)
    : [];
  const legacyClarificationSignal = Boolean(
    parsedInput.parser?.entityAmbiguities?.length
    || parsedInput.parser?.unresolvedEntityHints?.length
    || parsedInput.parser?.structuredParser?.needsClarification
    || parsedInput.parser?.bareUnitIntentAmbiguous
    || parsedInput.parser?.genericEmblemRequested
    || parsedInput.parser?.unknownStargazerEffectRequested
    || parsedInput.parser?.genericSpecialComparisonRequested
    || parsedInput.parser?.multipleItemRelationAmbiguous
    || parsedInput.parser?.comparisonReplacementAmbiguous
    || parsedInput.parser?.constraintConflicts?.length
    || (
      !parsedInput.unit
      && !parsedInput.parser?.intentExplicit
      && (parsedInput.ownedItems ?? []).length === 0
      && (parsedInput.excludedItems ?? []).length === 0
      && (parsedInput.traitFilters ?? []).length === 0
      && [parsedInput.rankFilter, parsedInput.days, parsedInput.patch, parsedInput.minSamples, parsedInput.sort]
        .some((value) => value !== undefined)
    )
    || unknownEntityCandidates.length
  );
  if (
    parsedInput.intent === "unknown"
    && !legacyClarificationSignal
    && !initialSessionEntry?.value
  ) {
    const semantic = semanticShadowResult?.semanticResult;
    const policy = semantic?.clarificationPolicy;
    const needsClarification = policy?.needsClarification === true;
    const text = needsClarification
      ? policy.question
      : semantic?.taskFrame?.understandingStatus === "understood_but_unsupported"
        ? "我理解了这个 TFT 问题，但当前没有可提供可靠证据的已注册工具。"
        : "我还不能可靠确定这个问题要调用哪类 TFT 工具，请补充你要查询的对象或目标。";
    return {
      type: needsClarification ? "clarification" : "unsupported",
      parsed: parsedInput,
      query: { ...parsedInput, warnings: [] },
      validation: { valid: !needsClarification, errors: [], warnings: [] },
      clarification: needsClarification ? {
        blocking: true,
        needsClarification: true,
        reason: policy.missingInformation?.[0] ?? "semantic_clarification",
        question: policy.question,
        suggestions: policy.candidates?.map?.((candidate) => candidate.label).filter(Boolean) ?? []
      } : null,
      taskFrame: semantic?.taskFrame ?? null,
      capabilityMatch: semanticShadowResult?.capabilityMatch ?? null,
      executionPlan: semanticShadowResult?.executionPlanning?.plan ?? null,
      executionTrace: null,
      text
    };
  }

  if (parsedInput.intent === "item_carrier_rankings") {
    return recommendItemCarriersForInput(
      input,
      parsedInput,
      options,
      catalog,
      semanticShadowResult
    );
  }

  if (isCompIntent(parsedInput.intent)) {
    const query = buildCompRankingQuery(parsedInput, {
      preferences: options.preferences,
      // v3 accepts MetaTFT's reproducible page calculation and distinguishes it
      // from both a raw legacy field and local 72-hour history.
      dataVersion: options.compDataVersion ?? "comp-trend-gate-v4"
    });
    query.sort = parsedInput.sort;
    query.sessionContext = parsedInput.sessionContext ?? null;
    query.constraintSources = Object.fromEntries(
      ["unit", "rankFilter", "days", "patch", "queue", "minSamples", "sort", "metrics", "limit"]
        .map((key) => [key, compConstraintSource(parsedInput, options, key)])
    );
    if (query.preferenceRequested) {
      query.preferenceConditionSources = Object.fromEntries(
        Object.keys(query.preferenceConditions ?? {}).map((key) => [
          key,
          parsedInput.sessionContext?.inheritedKeys?.includes(`preferenceConditions.${key}`)
            ? "conversation"
            : "current_input"
        ])
      );
    }
    const retrievalAudit = createRetrievalAudit({
      parsed: parsedInput,
      query,
      validation: { valid: true, errors: [], warnings: [] },
      clarification: null
    }, input, catalog, options.retrievalPlanner ?? RETRIEVAL_PLANNER);
    const semanticRouting = semanticTakeoverDecision(
      semanticShadowResult,
      retrievalAudit.retrievalPlan,
      options
    );
    let executionPlanRun = null;
    const operation = query.intent === "comp_trends"
      ? "comps_trends"
      : query.intent === "comp_analysis"
        ? "comps_analysis"
        : "comps_rankings";
    const executionPlan = activeExecutionPlan(
      semanticShadowResult,
      semanticRouting,
      operation,
      query,
      options.toolRegistry ?? options.executionPlanExecutor?.registry
    );
    if (executionPlan && semanticRouting) {
      semanticRouting.executionPlan = executionPlan;
      semanticRouting.shadowComparison = compareExecutionAndLegacyPlans(
        executionPlan,
        retrievalAudit.retrievalPlan,
        { selectedPath: "execution_plan" }
      );
    }
    const queryCacheKey = makeQueryCacheKey(query);
    let response = options.compResponse ?? options.response;
    let queryCache = { key: queryCacheKey, hit: false };
    const warnings = [];

    if (response === undefined && !options.bypassQueryCache) {
      const cached = await getStoreEntry(cacheStore, "getQuery", queryCacheKey, storeOptionsFor(options, { clone: false }));
      if (cached?.value?.response !== undefined) {
        response = cached.value.response;
        queryCache = cachedQueryState(queryCacheKey, cached, options);
      }
    }

    if (response === undefined) {
      try {
        const retrieved = await executePlannedStructuredQuery(
          retrievalAudit.retrievalPlan,
          operation,
          async (params) => {
            const dataParams = { queue: params.queue };
            const statsParams = {
              queue: params.queue,
              patch: params.patch,
              days: params.days,
              permit_filter_adjustment: "true"
            };
            if (params.queue === "1100" && params.rank?.length > 0) {
              statsParams.rank = [...params.rank].sort().join(",");
            }
            if (options.statsProvider?.getCompRankings) {
              return {
                response: await options.statsProvider.getCompRankings(options.seasonContext ?? {
                  id: query.seasonContextId,
                  source: { queue: query.queue, providerVersion: query.providerVersion }
                }, { ...query, catalog }),
                dataParams,
                statsParams,
                dataClusterId: null
              };
            }
            const client = options.compsClient;
            if (typeof client?.getCompsData !== "function" || typeof client?.getCompsStats !== "function") {
              throw new Error("comp rankings require a comps client with getCompsData() and getCompsStats()");
            }
            let compsData = await client.getCompsData(dataParams);
            let dataClusterId = compsData?.results?.data?.cluster_id ?? compsData?.cluster_id;
            let compsStats = await client.getCompsStats({
              ...statsParams,
              ...(dataClusterId !== undefined && dataClusterId !== null ? { cluster_id: dataClusterId } : {})
            });
            const statsClusterId = compsStats?.cluster_id ?? compsStats?.data?.cluster_id;
            if (dataClusterId !== undefined && statsClusterId !== undefined
              && String(dataClusterId) !== String(statsClusterId)) {
              compsData = await client.getCompsData(dataParams);
              dataClusterId = compsData?.results?.data?.cluster_id ?? compsData?.cluster_id;
              compsStats = await client.getCompsStats({
                ...statsParams,
                ...(dataClusterId !== undefined && dataClusterId !== null ? { cluster_id: dataClusterId } : {})
              });
            }
            const finalStatsClusterId = compsStats?.cluster_id ?? compsStats?.data?.cluster_id;
            if (dataClusterId !== undefined && finalStatsClusterId !== undefined
              && String(dataClusterId) !== String(finalStatsClusterId)) {
              throw new Error(`MetaTFT comps cluster mismatch after retry: data=${dataClusterId}, stats=${finalStatsClusterId}`);
            }
            return {
              response: createCompsPageSnapshot(compsData, compsStats),
              dataParams,
              statsParams,
              dataClusterId
            };
          },
          {
            intent: query.intent,
            toolExecutor: options.toolExecutor,
            executionPlanExecutor: options.executionPlanExecutor,
            executionPlan,
            handlers: options.agentToolHandlers,
            agentRun: options.agentRun,
            signal: options.abortSignal,
            timeoutMs: options.toolTimeoutMs,
            deferResultPolicy: true,
            onExecution: (execution) => {
              executionPlanRun = execution;
            }
          }
        );
        const { dataParams, statsParams, dataClusterId } = retrieved;
        response = retrieved.response;
        try {
          response = await enrichCompResponseWithTrendHistory(response, {
            query,
            cacheStore,
            now: options.now,
            recordSnapshot: true
          });
        } catch (trendError) {
          response.trend = {
            status: "unavailable",
            source: null,
            windowHours: 72,
            threshold: 0.1,
            officialCount: 0,
            localCount: 0,
            officialGate: response.officialTrendGate ?? null
          };
          warnings.push(`阵容趋势历史暂不可用：${trendError.message}`);
        }
        if (response !== undefined) {
          const stored = await setStoreEntry(cacheStore, "setQuery", queryCacheKey, {
            request: {
              endpoint: "/tft-comps-api/comps_stats",
              definitionEndpoint: "/tft-comps-api/comps_data",
              dataParams,
              statsParams: {
                ...statsParams,
                ...(dataClusterId !== undefined && dataClusterId !== null ? { cluster_id: dataClusterId } : {})
              }
            },
            response,
            source: "metatft",
            patch: query.patch
          }, storeOptionsFor(options, { ttlMs: options.queryTtlMs }));
          queryCache = {
            ...queryCache,
            updatedAt: stored?.updatedAt ?? new Date().toISOString(),
            expiresAt: stored?.expiresAt ?? null
          };
        }
      } catch (error) {
        const stale = await getStoreEntry(cacheStore, "getQuery", queryCacheKey, storeOptionsFor(options, { allowExpired: true }));
        if (stale?.value?.response === undefined || !cacheEntryWithinRetention(stale, options)) throw error;
        response = stale.value.response;
        queryCache = {
          key: queryCacheKey,
          hit: true,
          stale: true,
          updatedAt: stale.updatedAt,
          expiresAt: stale.expiresAt
        };
        warnings.push(`实时统计请求失败，已使用 ${stale.updatedAt} 的过期阵容榜缓存`);
      }
    }

    if (!response) throw new Error("comp rankings require comps_data/comps_stats responses or a MetaTFT comps client");
    const result = response?.provenance && response?.data?.type
      ? {
        ...response.data,
        provenance: response.provenance,
        source: { ...(response.data.source ?? {}), ...response.provenance }
      }
      : buildCompRankings(response, {
        query,
        catalog,
        warnings
      });
    const focusedResult = focusCompRankingResult(result, query.compId);
    const officialItemDetails = options.officialItemDetails
      ?? (typeof options.loadOfficialItemDetails === "function"
        ? await options.loadOfficialItemDetails()
        : null);
    const enriched = options.compEnrichmentService
      ? await options.compEnrichmentService.enrichRankingResult(focusedResult, {
        seasonContextId: query.seasonContextId,
        provider: options.provider ?? "metatft-live"
      })
      : focusedResult;
    const usesExecutionResultPolicy = (
      executionPlanRun?.plan
      ?? executionPlan
    )?.resultPolicy?.type !== "identity";
    const legacySearched = query.preferenceRequested
      ? applyCompPreferenceSearch(enriched, {
        conditions: query.preferenceConditions,
        minSamples: query.minSamples,
        avoidItemComponents: query.avoidItemComponents,
        itemDetails: officialItemDetails
      })
      : enriched;
    if (executionPlanRun && options.executionPlanExecutor) {
      executionPlanRun = options.executionPlanExecutor.finalizeResult(
        executionPlanRun,
        usesExecutionResultPolicy ? enriched : legacySearched,
        { run: options.agentRun }
      );
      if (executionPlanRun.status !== "completed") {
        throw Object.assign(new Error("ExecutionPlan result policy or evidence validation failed"), {
          code: "execution_plan_result_invalid",
          execution: executionPlanRun
        });
      }
    } else if (executionPlan && options.executionPlanExecutor) {
      executionPlanRun = options.executionPlanExecutor.finalizeCachedResult(
        executionPlan,
        usesExecutionResultPolicy ? enriched : legacySearched,
        {
          run: options.agentRun,
          source: executionPlan.steps[0].evidenceContract.source,
          updatedAt: queryCache.updatedAt
            ?? response?.capture?.capturedAt
            ?? response?.capture?.captured_at
            ?? response?.compsStats?.updated
            ?? response?.stats?.updated
            ?? null,
          patch: query.patch
        }
      );
      if (executionPlanRun.status !== "completed") {
        throw Object.assign(new Error("Cached ExecutionPlan result evidence is invalid"), {
          code: "execution_plan_cached_result_invalid",
          execution: executionPlanRun
        });
      }
    }
    const searched = executionPlanRun?.result ?? legacySearched;
    if (semanticRouting && executionPlanRun) {
      semanticRouting.shadowComparison = compareExecutionAndLegacyPlans(
        executionPlanRun.plan ?? executionPlan,
        retrievalAudit.retrievalPlan,
        {
          selectedPath: "execution_plan",
          executionResult: searched,
          legacyResult: legacySearched
        }
      );
    }
    const analyzed = query.analysisRequested
      ? analyzeCompRankingResult(searched, query.analysis ?? {})
      : searched;
    const decorated = decorateCompAssets(analyzed, {
      resolver: options.assetResolver,
      catalog
    });
    decorated.parsed = parsedInput;
    decorated.cache = {
      query: queryCache,
      session: {
        inherited: compSessionMerge.inherited,
        inheritedKeys: compSessionMerge.inheritedKeys,
        updatedAt: initialSessionEntry?.updatedAt ?? null,
        writtenAt: null
      }
    };
    decorated.text = decorated.text ?? "";
    attachSemanticTakeover(decorated, semanticRouting, {
      toolStatus: queryCache.stale ? "degraded" : queryCache.hit ? "cache_hit" : "completed",
      conclusionStatus: "completed",
      failureLayer: queryCache.stale ? "tool" : null,
      latencyMs: semanticShadowResult?.semanticResult?.telemetry?.durationMs ?? 0,
      cachedInputTokens: semanticShadowResult?.semanticResult?.telemetry?.usage?.cachedInputTokens ?? 0,
      inputTokens: semanticShadowResult?.semanticResult?.telemetry?.usage?.uncachedInputTokens ?? 0,
      outputTokens: semanticShadowResult?.semanticResult?.telemetry?.usage?.outputTokens ?? 0,
      execution: executionPlanRun,
      agentStatus: executionPlanRun
        ? statusAfterExecution(semanticShadowResult?.statusProtocol, executionPlanRun)
        : queryCache.hit
          ? statusAfterExecution(semanticShadowResult?.statusProtocol, {
            status: "completed",
            evidenceValidation: { sufficient: true }
          })
          : semanticShadowResult?.statusProtocol ?? null
    });
    attachRetrievalAudit(decorated, input, catalog, retrievalAudit);
    if (conversationMode === "on") {
      applyConversationResultPresentation(decorated, {
        dialogueAct: conversationV2.interpretation.turnDelta.dialogueAct,
        presentation: conversationV2.interpretation.turnDelta.presentation,
        lastResult: conversationState.lastResult
      });
    }
    const sessionWrite = await writeLastQuerySession(decorated, options);
    decorated.cache.session.writtenAt = sessionWrite?.updatedAt ?? null;
    if (conversationMode === "shadow" && conversationV2) {
      conversationV2.comparison = compareConversationStateV2Shadow({
        delta: conversationV2.interpretation.turnDelta,
        resolution: conversationV2.resolution,
        executionPlan: conversationV2.semanticShadow?.executionPlanning?.plan,
        legacyResult: decorated
      });
      Object.defineProperty(decorated, "conversationShadow", {
        enumerable: false,
        value: conversationV2.comparison
      });
      try {
        options.agentRun?.emit?.({
          type: "conversation_state_v2_shadow",
          stage: "responding",
          data: conversationV2.comparison
        });
      } catch {
        // Shadow observability cannot alter the response.
      }
    }
    return decorated;
  }

  const sessionEntry = initialSessionEntry;
  const sessionMerge = conversationMode === "on"
    ? { parsed: parsedInput, inherited: false, inheritedKeys: [] }
    : initialUnitSessionMerge.inherited
      ? {
        parsed: parsedInput,
        inherited: true,
        inheritedKeys: initialUnitSessionMerge.inheritedKeys
      }
      : inheritParsedFromSession(parsedInput, sessionEntry?.value);
  const parsed = sessionMerge.parsed;
  const parsedUnavailableItems = unavailableItemRecords(referencedItemApiNames(parsed), catalog);
  const preflightEntityCandidates = buildClarificationEntityCandidates(input, parsed, {
    unit: parsed.unit
  }, catalog, options);
  const hasUnresolvedEntityHints = (parsed.parser?.unresolvedEntityHints ?? []).length > 0;
  const preflightQuery = buildQueryContext(parsed, {
    catalog,
    preferences: options.preferences
  });
  const preflightValidation = validateQueryContext(preflightQuery, { catalog });
  const preflightValidatedQuery = {
    ...preflightQuery,
    validation: preflightValidation,
    sessionContext: parsed.sessionContext ?? null,
    warnings: [...preflightQuery.warnings, ...preflightValidation.warnings]
  };
  const entityCandidates = preflightEntityCandidates;
  const preflightClarification = evaluateClarification(parsed, preflightValidatedQuery, preflightValidation, {
    catalog,
    entityCandidates
  });

  if (!preflightValidation.valid || preflightClarification.blocking) {
    const pendingComparison = preflightValidatedQuery.intent === "unit_item_comparison"
      && Boolean(preflightValidatedQuery.unit);
    if (pendingComparison) preflightValidatedQuery.pendingComparison = true;
    const result = {
      type: responseTypeForQuery(preflightValidatedQuery, preflightClarification),
      parsed,
      query: preflightValidatedQuery,
      validation: preflightValidation,
      plan: null,
      clarification: preflightClarification,
      filteredBuilds: [],
      rankedBuilds: [],
      cache: {
        session: {
          inherited: sessionMerge.inherited,
          inheritedKeys: sessionMerge.inheritedKeys,
          updatedAt: sessionEntry?.updatedAt
        },
        compCandidates: null,
        query: null
      },
      text: preflightClarification.needsClarification
        ? preflightClarification.question
        : `无法查询：${preflightValidation.errors.join("；")}`
    };
    const sessionWrite = await writeLastQuerySession(result, {
      ...options,
      allowPendingComparison: pendingComparison
    });
    if (sessionWrite) result.cache.session.writtenAt = sessionWrite.updatedAt;
    attachRetrievalAudit(result, input, catalog);
    return result;
  }

  const localDecision = unavailableItemDecision(preflightValidatedQuery, catalog);
  if (localDecision) {
    const result = {
      type: responseTypeForQuery(preflightValidatedQuery),
      parsed,
      query: preflightValidatedQuery,
      validation: preflightValidation,
      plan: null,
      clarification: preflightClarification,
      localDecision,
      rows: [],
      filteredBuilds: [],
      rankedBuilds: [],
      cache: {
        session: {
          inherited: sessionMerge.inherited,
          inheritedKeys: sessionMerge.inheritedKeys,
          updatedAt: sessionEntry?.updatedAt
        },
        compCandidates: null,
        query: null
      },
      text: localDecision.text
    };
    const sessionWrite = await writeLastQuerySession(result, options);
    if (sessionWrite) result.cache.session.writtenAt = sessionWrite.updatedAt;
    attachRetrievalAudit(result, input, catalog);
    return result;
  }

  const preflightRetrievalAudit = createRetrievalAudit({
    parsed,
    query: preflightValidatedQuery,
    validation: preflightValidation,
    clarification: preflightClarification
  }, input, catalog, options.retrievalPlanner ?? RETRIEVAL_PLANNER);
  const compResult = parsedUnavailableItems.length > 0 || hasUnresolvedEntityHints
    ? { value: null, cache: null, warnings: [] }
    : await resolveCompConstraint(preflightValidatedQuery, parsed, {
      ...options,
      retrievalPlan: preflightRetrievalAudit.retrievalPlan
    }, catalog);
  const query = buildQueryContext(parsed, {
    catalog,
    preferences: options.preferences,
    comp: compResult.value
  });
  const validation = validateQueryContext(query, { catalog });
  if (compResult.error) {
    validation.valid = false;
    validation.errors = [...validation.errors, compResult.error];
  }
  const validatedQuery = {
    ...query,
    validation,
    sessionContext: parsed.sessionContext ?? null,
    warnings: [
      ...query.warnings,
      ...validation.warnings,
      ...(compResult.warnings ?? [])
    ]
  };
  const plan = validation.valid ? planMetaTFTUnitBuilds(validatedQuery) : null;
  const clarification = evaluateClarification(parsed, validatedQuery, validation, {
    catalog,
    entityCandidates
  });

  if (!validation.valid || clarification.blocking) {
    const pendingComparison = validatedQuery.intent === "unit_item_comparison"
      && Boolean(validatedQuery.unit);
    if (pendingComparison) validatedQuery.pendingComparison = true;
    const result = {
      type: responseTypeForQuery(validatedQuery, clarification),
      parsed,
      query: validatedQuery,
      validation,
      plan,
      clarification,
      filteredBuilds: [],
      rankedBuilds: [],
      results: [],
      overlap: null,
      decision: null,
      cache: {
        session: {
          inherited: sessionMerge.inherited,
          inheritedKeys: sessionMerge.inheritedKeys,
          updatedAt: sessionEntry?.updatedAt
        },
        compCandidates: compResult.cache,
        query: null
      },
      text: clarification.needsClarification
        ? clarification.question
        : `无法查询：${validation.errors.join("；")}`
    };
    const sessionWrite = await writeLastQuerySession(result, {
      ...options,
      allowPendingComparison: pendingComparison
    });
    if (sessionWrite) result.cache.session.writtenAt = sessionWrite.updatedAt;
    attachRetrievalAudit(result, input, catalog);
    return result;
  }

  const finalRetrievalAudit = createRetrievalAudit({
    parsed,
    query: validatedQuery,
    validation,
    clarification
  }, input, catalog, options.retrievalPlanner ?? RETRIEVAL_PLANNER);
  const semanticRouting = semanticTakeoverDecision(
    semanticShadowResult,
    finalRetrievalAudit.retrievalPlan,
    options
  );
  let executionPlanRun = null;
  const executionPlan = activeExecutionPlan(
    semanticShadowResult,
    semanticRouting,
    "unit_builds",
    validatedQuery,
    options.toolRegistry ?? options.executionPlanExecutor?.registry
  );
  if (executionPlan && semanticRouting) {
    semanticRouting.executionPlan = executionPlan;
    semanticRouting.shadowComparison = compareExecutionAndLegacyPlans(
      executionPlan,
      finalRetrievalAudit.retrievalPlan,
      { selectedPath: "execution_plan" }
    );
  }
  const queryCacheKey = makeQueryCacheKey(validatedQuery);
  let queryCache = {
    key: queryCacheKey,
    hit: false
  };
  let response = options.response ?? options.rows;
  const additionalWarnings = [];

  if (response === undefined && !options.bypassQueryCache) {
    const cached = await getStoreEntry(cacheStore, "getQuery", queryCacheKey, storeOptionsFor(options));
    if (cached?.value?.response !== undefined) {
      response = cached.value.response;
      queryCache = cachedQueryState(queryCacheKey, cached, options);
    }
  }

  if (response === undefined) {
    try {
      response = await executePlannedStructuredQuery(
        finalRetrievalAudit.retrievalPlan,
        "unit_builds",
        async (params) => {
          const plannedQuery = {
            ...validatedQuery,
            unit: params.unit,
            days: params.days,
            patch: params.patch,
            queue: params.queue,
            rankFilter: params.rank,
            starLevel: params.starLevel,
            itemCount: params.itemCount,
            traitFilters: params.traitFilters,
            comp: params.comp,
            includeUnits: params.includeUnits ?? validatedQuery.includeUnits ?? [],
            excludeUnits: params.excludeUnits ?? validatedQuery.excludeUnits ?? [],
            itemPolicy: params.itemPolicy,
            itemCategories: params.itemCategories,
            lockedItems: params.lockedItems,
            ownedItems: params.lockedItems,
            excludedItems: params.excludedItems,
            comparisonItems: params.comparisonItems,
            minSamples: params.minSamples
          };
          if (options.statsProvider?.getUnitBuilds) {
            return options.statsProvider.getUnitBuilds(options.seasonContext ?? {
              id: validatedQuery.seasonContextId,
              source: { queue: validatedQuery.queue, providerVersion: validatedQuery.providerVersion }
            }, plannedQuery);
          }
          const liveResponse = await options.metaTFTClient?.getUnitBuilds(
            planMetaTFTUnitBuilds(plannedQuery),
            { timeoutMs: options.metaTFTTimeoutMs }
          );
          return withRetrievalTimestamp(
            liveResponse,
            new Date(typeof options.now === "function" ? options.now() : Date.now()).toISOString()
          );
        },
        {
          intent: validatedQuery.intent,
          toolExecutor: options.toolExecutor,
          executionPlanExecutor: options.executionPlanExecutor,
          executionPlan,
          handlers: options.agentToolHandlers,
          agentRun: options.agentRun,
          signal: options.abortSignal,
          timeoutMs: options.toolTimeoutMs,
          onExecution: (execution) => {
            executionPlanRun = execution;
          }
        }
      );
      if (response !== undefined) {
        const stored = await setStoreEntry(cacheStore, "setQuery", queryCacheKey, {
          request: plan,
          response,
          source: "metatft",
          patch: validatedQuery.patch
        }, storeOptionsFor(options, {
          ttlMs: options.queryTtlMs
        }));
        queryCache = {
          ...queryCache,
          updatedAt: stored?.updatedAt
            ?? response.capture?.capturedAt
            ?? response.capture?.captured_at
            ?? new Date().toISOString(),
          expiresAt: stored?.expiresAt ?? null
        };
      }
    } catch (error) {
      const stale = await getStoreEntry(cacheStore, "getQuery", queryCacheKey, storeOptionsFor(options, {
        allowExpired: true
      }));
      if (stale?.value?.response === undefined || !cacheEntryWithinRetention(stale, options)) throw error;

      response = stale.value.response;
      queryCache = {
        key: queryCacheKey,
        hit: true,
        stale: true,
        updatedAt: stale.updatedAt,
        expiresAt: stale.expiresAt
      };
      additionalWarnings.push(`实时统计请求失败，已使用 ${stale.updatedAt} 的缓存结果`);
    }
  }

  if (!response) {
    throw new Error("recommendForInput requires rows/response or a metaTFTClient");
  }
  if (!executionPlanRun && executionPlan && options.executionPlanExecutor) {
    executionPlanRun = options.executionPlanExecutor.finalizeCachedResult(
      executionPlan,
      response,
      {
        run: options.agentRun,
        source: executionPlan.steps[0].evidenceContract.source,
        updatedAt: queryCache.updatedAt
          ?? response.capture?.capturedAt
          ?? response.capture?.captured_at
          ?? options.sourceUpdatedAt
          ?? options.agentRun?.startedAt
          ?? new Date(typeof options.now === "function" ? options.now() : Date.now()).toISOString(),
        patch: validatedQuery.patch
      }
    );
    if (executionPlanRun.status !== "completed") {
      throw Object.assign(new Error("Cached ExecutionPlan result evidence is invalid"), {
        code: "execution_plan_cached_result_invalid",
        execution: executionPlanRun
      });
    }
  }

  const result = createRecommendationFromRows(input, response, {
    catalog,
    parsed,
    preferences: options.preferences,
    evidenceReliable: queryCache.stale !== true,
    comparisonOptions: options.comparisonOptions,
    comp: validatedQuery.comp,
    additionalWarnings: [...(compResult.warnings ?? []), ...additionalWarnings]
  });
  result.sourceUpdatedAt = queryCache.stale
    ? queryCache.updatedAt ?? null
    : response.capture?.capturedAt
      ?? response.capture?.captured_at
      ?? queryCache.updatedAt
      ?? options.sourceUpdatedAt
      ?? null;
  result.compCandidatePlan = compResult.plan ?? null;

  result.cache = {
    session: {
      inherited: sessionMerge.inherited,
      inheritedKeys: sessionMerge.inheritedKeys,
      updatedAt: sessionEntry?.updatedAt
    },
    compCandidates: compResult.cache,
    query: queryCache
  };
  result.source = {
    provider: response?.provenance?.provider ?? "metatft",
    providerVersion: response?.provenance?.providerVersion ?? options.providerVersion ?? "metatft-live.v1",
    seasonContextId: response?.provenance?.seasonContextId ?? seasonContextIdFor(options),
    endpoint: result.plan?.path === "/tft-stat-api/unit_detail_items"
      ? "tft-stat-api/unit_detail_items"
      : "tft-explorer-api/unit_builds",
    patch: response?.provenance?.effectivePatch ?? result.query?.patch ?? null,
    effectivePatch: response?.provenance?.effectivePatch ?? result.query?.patch ?? null,
    region: response?.provenance?.region ?? null,
    queue: response?.provenance?.queue ?? result.query?.queue ?? null,
    updatedAt: response?.provenance?.fetchedAt ?? queryCache.updatedAt ?? null,
    fetchedAt: response?.provenance?.fetchedAt ?? null,
    cache: queryCache.stale ? "stale" : queryCache.hit ? "cache" : "live",
    cacheDetail: queryCache
  };

  attachSemanticTakeover(result, semanticRouting, {
    toolStatus: queryCache.stale ? "degraded" : queryCache.hit ? "cache_hit" : "completed",
    conclusionStatus: "completed",
    failureLayer: queryCache.stale ? "tool" : null,
    latencyMs: semanticShadowResult?.semanticResult?.telemetry?.durationMs ?? 0,
    cachedInputTokens: semanticShadowResult?.semanticResult?.telemetry?.usage?.cachedInputTokens ?? 0,
    inputTokens: semanticShadowResult?.semanticResult?.telemetry?.usage?.uncachedInputTokens ?? 0,
    outputTokens: semanticShadowResult?.semanticResult?.telemetry?.usage?.outputTokens ?? 0,
    execution: executionPlanRun,
    agentStatus: executionPlanRun
      ? statusAfterExecution(semanticShadowResult?.statusProtocol, executionPlanRun)
      : semanticShadowResult?.statusProtocol ?? null
  });
  attachRetrievalAudit(result, input, catalog, finalRetrievalAudit);
  if (conversationMode === "on") {
    applyConversationResultPresentation(result, {
      dialogueAct: conversationV2.interpretation.turnDelta.dialogueAct,
      presentation: conversationV2.interpretation.turnDelta.presentation,
      lastResult: conversationState.lastResult
    });
  }
  const sessionWrite = await writeLastQuerySession(result, options);
  if (sessionWrite) result.cache.session.writtenAt = sessionWrite.updatedAt;
  if (conversationMode === "shadow" && conversationV2) {
    conversationV2.comparison = compareConversationStateV2Shadow({
      delta: conversationV2.interpretation.turnDelta,
      resolution: conversationV2.resolution,
      executionPlan: conversationV2.semanticShadow?.executionPlanning?.plan,
      legacyResult: result
    });
    Object.defineProperty(result, "conversationShadow", {
      enumerable: false,
      value: conversationV2.comparison
    });
    try {
      options.agentRun?.emit?.({
        type: "conversation_state_v2_shadow",
        stage: "responding",
        data: conversationV2.comparison
      });
    } catch {
      // Shadow observability cannot alter the response.
    }
  }
  return result;
}

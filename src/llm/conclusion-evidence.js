import { requiredCoreItemAppearances } from "../core/core-item-frequency.js";
import { analyzeItemDifferentiation } from "../core/item-differentiation.js";
import { resolveItemApiNameAlias } from "../data/asset-resolver.js";
import { CONCLUSION_SPEC_REGISTRY, deriveConclusionQuestionType } from "./conclusion-spec-registry.js";
import { isLowSampleStats } from "./conclusion-requirements.js";

export const CONCLUSION_EVIDENCE_SCHEMA_VERSION = "llm_conclusion_evidence.v1";
export const MAX_CONCLUSION_EVIDENCE_BYTES = 32 * 1024;

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function finite(value) {
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

function clipped(value, limit) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/gu, " ")
    .replace(/\b(?:https?|wss?):\/\/\S+/giu, "[redacted-url]")
    .replace(/\b(?:bearer\s+\S+|sk-[A-Za-z0-9_-]{8,}|(?:api[_ -]?key|authorization)\s*[:=]\s*\S+)/giu, "[redacted-secret]")
    .replace(/\b[A-Za-z]:\\(?:[^\\\s]+\\)*[^\\\s]*/gu, "[redacted-path]")
    .trim()
    .slice(0, limit);
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function itemRecord(apiName, catalog) {
  const item = catalog?.itemByApiName?.get?.(apiName);
  return {
    apiName: String(apiName),
    name: item?.preferredDisplayName ?? item?.shortName ?? item?.zhName ?? String(apiName)
  };
}

function unitRecord(apiName, catalog) {
  if (!apiName) return null;
  const unit = catalog?.unitByApiName?.get?.(apiName);
  return {
    apiName: String(apiName),
    name: unit?.zhName ?? unit?.shortName ?? String(apiName)
  };
}

function traitRecord(filterId, catalog) {
  const trait = catalog?.traitByFilterId?.get?.(filterId) ?? catalog?.traitByApiName?.get?.(filterId);
  return {
    apiName: trait?.apiName ?? String(filterId),
    filterId: String(filterId),
    name: trait?.zhName ?? trait?.shortName ?? String(filterId)
  };
}

function statsRecord(stats = {}) {
  return {
    games: finite(stats.games) ?? 0,
    top4Rate: finite(stats.top4Rate),
    winRate: finite(stats.winRate),
    avgPlacement: finite(stats.avgPlacement),
    ...(finite(stats.pickRate) !== null ? { pickRate: finite(stats.pickRate) } : {})
  };
}

function sourceState(result) {
  const queryCache = result?.cache?.query ?? {};
  const cache = queryCache.stale
    ? "stale"
    : queryCache.hit
      ? "cache"
      : result?.source?.cache ?? "live";
  return {
    provider: clipped(result?.source?.provider ?? "MetaTFT", 40),
    cache,
    updatedAt: result?.source?.updatedAt ?? queryCache.updatedAt ?? null,
    patch: result?.source?.patch ?? result?.query?.patch ?? null
  };
}

function buildWarnings(result) {
  return unique([
    ...asArray(result?.warnings),
    ...asArray(result?.query?.warnings),
    ...asArray(result?.comparison?.warnings)
  ].map((warning) => clipped(warning, 240))).slice(0, 8);
}

function assumptionText(value) {
  if (typeof value === "string") return clipped(value, 160);
  if (!value || typeof value !== "object") return "";
  if (value.text) return clipped(value.text, 160);
  const key = value.key ?? value.name;
  const entry = value.value ?? value.values;
  if (!key) return "";
  return clipped(`${key}: ${Array.isArray(entry) ? entry.join("/") : entry ?? value.source ?? "default"}`, 160);
}

function buildQuery(result, catalog) {
  const query = result?.query ?? {};
  const starLevels = asArray(query.starLevel ?? query.starLevels).map(Number).filter(Number.isInteger);
  return {
    unit: unitRecord(query.unit, catalog),
    starLevels,
    itemPolicy: query.itemPolicy ?? null,
    ...(query.itemPolicyScope ? { itemPolicyScope: query.itemPolicyScope } : {}),
    lockedItems: asArray(query.lockedItems ?? query.ownedItems).slice(0, 3).map((apiName) => itemRecord(apiName, catalog)),
    excludedItems: asArray(query.excludedItems).slice(0, 8).map((apiName) => itemRecord(apiName, catalog)),
    comparisonItems: asArray(query.comparisonItems).slice(0, 5).map((apiName) => itemRecord(apiName, catalog)),
    traits: asArray(query.traitFilters).slice(0, 10).map((filterId) => traitRecord(filterId, catalog)),
    days: finite(query.days),
    patch: query.patch ?? null,
    rankFilter: asArray(query.rankFilter).slice(0, 10).map(String),
    minSamples: finite(query.minSamples),
    sort: query.sort ?? null,
    metrics: asArray(query.metrics).map(String).slice(0, 4),
    limit: finite(query.limit),
    assumptions: asArray(query.assumptions).map(assumptionText).filter(Boolean).slice(0, 12)
  };
}

function preferenceValue(key, value, catalog) {
  if (key === "unit") return unitRecord(value, catalog);
  if (["lockedItems", "ownedItems", "excludedItems", "comparisonItems"].includes(key)) {
    return asArray(value).slice(0, 8).map((apiName) => itemRecord(apiName, catalog));
  }
  if (key === "traitFilters") return asArray(value).slice(0, 10).map((filterId) => traitRecord(filterId, catalog));
  if (Array.isArray(value)) return value.slice(0, 12);
  return value ?? null;
}

function buildPreferenceChanges(previousQuery, currentQuery, catalog) {
  if (!previousQuery || typeof previousQuery !== "object") return [];
  const fields = [
    "unit", "starLevel", "itemPolicy", "lockedItems", "ownedItems", "excludedItems", "comparisonItems",
    "traitFilters", "days", "rankFilter", "minSamples", "sort", "primaryMetric", "metrics"
  ];
  const changes = [];
  for (const field of fields) {
    const before = preferenceValue(field, previousQuery[field], catalog);
    const after = preferenceValue(field, currentQuery?.[field], catalog);
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    changes.push({ field, before, after });
    if (changes.length >= 10) break;
  }
  return changes;
}

function buildRecommendations(result, catalog) {
  return asArray(result?.rankedBuilds).slice(0, 3).map((build, index) => {
    const lowSample = Boolean(build.lowSample || build.comparisonStable === false || isLowSampleStats(build.stats, result?.query));
    return {
      evidenceId: `build:${index + 1}`,
      rank: index + 1,
      items: asArray(build.items).slice(0, 3).map((apiName) => itemRecord(apiName, catalog)),
      stats: statsRecord(build.stats),
      ...(build.ranking ? {
        ranking: {
          method: build.ranking.method,
          score: build.ranking.score,
          baseScore: build.ranking.baseScore,
          performanceScore: build.ranking.performanceScore,
          coverageScore: build.ranking.coverageScore,
          generalRecommendation: build.ranking.generalRecommendation === true,
          sampleLeadRatio: build.ranking.sampleLeadRatio,
          applicabilityBasis: build.ranking.applicabilityBasis
        }
      } : {}),
      stable: !lowSample,
      lowSample
    };
  });
}

function buildItemSignals(recommendations, lockedItems = []) {
  const builds = asArray(recommendations).filter((entry) => String(entry?.evidenceId ?? "").startsWith("build:"));
  if (builds.length === 0) return [];
  const requiredAppearances = requiredCoreItemAppearances(builds.length);
  const lockedByApiName = new Map(asArray(lockedItems)
    .filter((item) => item?.apiName)
    .map((item) => [item.apiName, item]));
  const signals = new Map();
  for (const build of builds) {
    const seenInBuild = new Set();
    for (const item of asArray(build.items)) {
      if (!item?.apiName || seenInBuild.has(item.apiName)) continue;
      seenInBuild.add(item.apiName);
      const signal = signals.get(item.apiName) ?? {
        item,
        appearances: 0,
        firstRank: build.rank,
        buildEvidenceIds: [],
        stable: true
      };
      signal.appearances += 1;
      signal.firstRank = Math.min(signal.firstRank, build.rank);
      signal.buildEvidenceIds.push(build.evidenceId);
      signal.stable = signal.stable && build.stable === true;
      signals.set(item.apiName, signal);
    }
  }
  for (const [apiName, item] of lockedByApiName) {
    if (!signals.has(apiName)) {
      signals.set(apiName, {
        item,
        appearances: 0,
        firstRank: Number.MAX_SAFE_INTEGER,
        buildEvidenceIds: [],
        stable: true
      });
    }
  }
  return [...signals.values()]
    .map((signal) => ({
      ...signal,
      recommendationCount: builds.length,
      requiredAppearances,
      appearanceRate: Number((signal.appearances / builds.length).toFixed(3)),
      eligibleForCore: !lockedByApiName.has(signal.item.apiName),
      core: builds.length >= 2
        && !lockedByApiName.has(signal.item.apiName)
        && signal.appearances >= requiredAppearances,
      ...(lockedByApiName.has(signal.item.apiName) ? { exclusionReason: "user_locked" } : {}),
      lowSample: !signal.stable
    }))
    .sort((left, right) => Number(right.core) - Number(left.core)
      || right.appearances - left.appearances
      || left.firstRank - right.firstRank
      || left.item.apiName.localeCompare(right.item.apiName))
    .map(({ firstRank, ...signal }, index) => ({
      evidenceId: `item-signal:${index + 1}`,
      kind: signal.eligibleForCore ? "item_core_signal" : "locked_condition_signal",
      ...signal
    }));
}

function officialItemMechanics(recommendations, itemDetails) {
  const uniqueItems = new Map();
  for (const build of asArray(recommendations)) {
    for (const item of asArray(build?.items)) {
      if (item?.apiName && !uniqueItems.has(item.apiName)) uniqueItems.set(item.apiName, item);
    }
  }
  const records = [];
  const missingItemApiNames = [];
  for (const item of uniqueItems.values()) {
    const detail = itemDetails?.get?.(item.apiName)
      ?? itemDetails?.get?.(resolveItemApiNameAlias(item.apiName));
    const effect = clipped(detail?.effect, 1400)
      ?.replace(/\{\{TFT_[A-Za-z0-9_]+\}\}/gu, "")
      .replace(/\s{2,}/gu, " ")
      .trim() ?? "";
    if (!effect) {
      missingItemApiNames.push(item.apiName);
      continue;
    }
    records.push({
      evidenceId: `item-mechanic:${records.length + 1}`,
      kind: "official_item_mechanics",
      type: "official_item_mechanics",
      item,
      officialEffect: effect,
      text: `${item.name}：${effect}`,
      visible: true,
      authority: "official_static_catalog",
      source: "Tencent TFT official item catalog",
      sourceVersion: itemDetails?.meta?.version ?? null,
      sourceUpdatedAt: itemDetails?.meta?.updatedAt ?? null
    });
  }
  return {
    records,
    status: {
      requestedItemCount: uniqueItems.size,
      availableItemCount: records.length,
      missingItemApiNames
    }
  };
}

function officialUnitMechanics(query, entityDetails) {
  const apiName = query?.unit?.apiName;
  const detail = apiName ? entityDetails?.units?.get?.(apiName) : null;
  const role = clipped(detail?.role, 240);
  if (!apiName || !role) {
    return {
      records: [],
      status: {
        requested: Boolean(apiName),
        available: false,
        missingUnitApiName: apiName ?? null
      }
    };
  }
  const unit = { apiName, name: query.unit.name };
  return {
    records: [{
      evidenceId: "unit-mechanic:1",
      kind: "official_unit_mechanics",
      type: "official_unit_mechanics",
      unit,
      officialRole: role,
      text: `${unit.name}的官方定位：${role}`,
      visible: true,
      authority: "official_static_catalog",
      source: "Tencent TFT official unit catalog",
      sourceVersion: entityDetails?.meta?.version ?? detail?.source?.version ?? null,
      sourceUpdatedAt: entityDetails?.meta?.updatedAt ?? detail?.source?.updatedAt ?? null
    }],
    status: {
      requested: true,
      available: true,
      missingUnitApiName: null
    }
  };
}

const ITEM_RANKING_EVIDENCE_LIMIT = 10;
const MIXED_ITEM_RANKING_EVIDENCE_LIMIT = 30;

function itemRankingIsMixed(result) {
  return asArray(result?.query?.itemCategories).length > 1
    || result?.itemRankingMethodology?.methodology === "category_relative_sample_tier_then_performance_v1"
    || result?.itemRankingMethodology === "category_relative_sample_tier_then_performance_v1";
}

function buildItemRankings(result, catalog) {
  const limit = itemRankingIsMixed(result)
    ? MIXED_ITEM_RANKING_EVIDENCE_LIMIT
    : ITEM_RANKING_EVIDENCE_LIMIT;
  return asArray(result?.itemRankings).slice(0, limit).map((entry, index) => {
    const lowSample = Boolean(entry.lowSample || isLowSampleStats(entry.stats, result?.query));
    return {
      evidenceId: `item:${index + 1}`,
      rank: index + 1,
      item: itemRecord(entry.apiName, catalog),
      stats: statsRecord(entry.stats),
      stable: !lowSample,
      lowSample,
      coverage: finite(entry.coverage),
      commonPairings: asArray(entry.commonPairings).slice(0, 3).map((pairing) => ({
        items: asArray(pairing.items).slice(0, 3).map((apiName) => itemRecord(apiName?.apiName ?? apiName, catalog)),
        games: finite(pairing.games)
      })),
      copyCounts: asArray(entry.copyCounts).slice(0, 3).map((copy) => ({
        copyCount: finite(copy.copyCount),
        buildCount: finite(copy.buildCount),
        games: finite(copy.stats?.games)
      }))
    };
  });
}

function representativeItemRankingEvidenceIds(recommendations) {
  const records = asArray(recommendations);
  if (records.length === 0) return [];
  const output = [records[0].evidenceId];
  const highestSample = [...records].sort((left, right) => (
    Number(right?.stats?.games ?? 0) - Number(left?.stats?.games ?? 0)
      || Number(left?.rank ?? 0) - Number(right?.rank ?? 0)
  ))[0];
  if (highestSample?.evidenceId && !output.includes(highestSample.evidenceId)) {
    output.push(highestSample.evidenceId);
  } else if (records[1]?.evidenceId) {
    output.push(records[1].evidenceId);
  }
  return output.slice(0, 2);
}

function buildComparison(result, catalog) {
  const comparison = result?.comparison;
  if (!comparison) return null;
  const allowed = new Set(asArray(result?.query?.comparisonItems));
  const input = asArray(comparison.rankedEntries ?? comparison.entries)
    .filter((entry) => allowed.size === 0 || allowed.has(entry.apiName))
    .slice(0, 5);
  const options = input.map((entry, index) => ({
    evidenceId: `comparison:${index + 1}`,
    rank: index + 1,
    item: itemRecord(entry.apiName, catalog),
    stats: statsRecord(entry.stats),
    stable: Boolean(entry.stable),
    qualified: Boolean(entry.qualified),
    lowSample: Boolean(entry.lowSample || !entry.stable),
    representativeItems: asArray(entry.representativeBuild?.items).slice(0, 3).map((apiName) => itemRecord(apiName, catalog))
  }));
  const rawPracticalPreference = comparison.decision?.practicalPreference ?? null;
  const practicalPreferenceOption = rawPracticalPreference?.itemApiName
    ? options.find((entry) => entry.item.apiName === rawPracticalPreference.itemApiName) ?? null
    : null;
  return {
    winner: comparison.winner ?? null,
    winnerEvidenceId: options.find((entry) => entry.item.apiName === comparison.winner)?.evidenceId ?? null,
    primaryMetric: comparison.primaryMetric ?? result?.query?.primaryMetric ?? null,
    mode: comparison.mode ?? null,
    decision: comparison.decision ? {
      winner: comparison.decision.winner ?? comparison.winner ?? null,
      reason: comparison.decision.reason ?? null,
      confidence: comparison.decision.confidence ?? null,
      practicalPreference: rawPracticalPreference && practicalPreferenceOption ? {
        itemApiName: rawPracticalPreference.itemApiName,
        itemName: practicalPreferenceOption.item.name,
        evidenceId: practicalPreferenceOption.evidenceId,
        reason: rawPracticalPreference.reason ?? "mainstream_sample_and_aligned_lead",
        sampleRatio: finite(rawPracticalPreference.sampleRatio),
        alignedMetrics: asArray(rawPracticalPreference.alignedMetrics).map(String),
        allMetricsStrictlyAhead: Boolean(rawPracticalPreference.allMetricsStrictlyAhead)
      } : null
    } : null,
    overlap: comparison.overlap ? {
      games: finite(comparison.overlap.games),
      rate: finite(comparison.overlap.rate)
    } : null,
    options
  };
}

function buildCompRankings(result, options = {}) {
  const records = [];
  const byCompId = new Map();
  const add = (comp, metric, rank, section = "ranking") => {
    const key = String(comp?.compId ?? comp?.name ?? `${metric}:${rank}`);
    let record = byCompId.get(key);
    if (!record) {
      record = {
        evidenceId: `comp:${records.length + 1}`,
        rank: records.length + 1,
        rankingMetric: metric,
        compId: clipped(comp?.compId ?? key, 120),
        name: clipped(comp?.name ?? comp?.compId ?? key, 120),
        stats: statsRecord(comp?.stats),
        trend: Number.isFinite(comp?.trend?.avgPlacementChange) ? {
          avgPlacementChange: comp.trend.avgPlacementChange,
          placementImprovement: Number((-comp.trend.avgPlacementChange).toFixed(4)),
          emergenceScore: finite(comp.trend.emergenceScore),
          improving: Boolean(comp.trend.improving),
          source: comp.trend.source ?? null,
          comparedAt: comp.trend.comparedAt ?? null
        } : null,
        stable: !comp?.lowSample,
        lowSample: Boolean(comp?.lowSample),
        displayRanks: [],
        units: asArray(comp?.units).slice(0, 9).map((unit) => ({
          name: clipped(unit?.name ?? unit?.apiName, 80),
          starLevel: finite(unit?.starLevel),
          avgStarLevel: finite(unit?.avgStarLevel),
          core: Boolean(unit?.core)
        })),
        traits: asArray(comp?.traits).slice(0, 8).map((trait) => ({
          name: clipped(trait?.name ?? trait?.apiName ?? trait?.filterId, 80),
          tier: finite(trait?.tier)
        })),
        enrichment: {
          strategy: comp?.strategyDerivation ? {
            value: comp.strategyDerivation.strategy,
            reason: asArray(comp.strategyDerivation.reason).map((reason) => clipped(reason, 120)),
            algorithmVersion: comp.strategyDerivation.algorithmVersion,
            overrideVersion: comp.strategyDerivation.overrideVersion,
            automaticStrategy: comp.strategyDerivation.automaticStrategy,
            confidence: finite(comp.strategyDerivation.confidence),
            source: comp.strategyDerivation.source ?? comp?.enrichmentSources?.strategy ?? "tftclarity_automatic_derivation"
          } : null,
          profile: comp?.profile ? {
            ...comp.profile,
            profileKey: comp.profileKey,
            source: "tftclarity_profile"
          } : null,
          binding: comp?.profileBinding ?? null,
          sources: {
            facts: "metatft",
            strategy: comp?.enrichmentSources?.strategy ?? "tftclarity_automatic_derivation",
            profile: comp?.profile ? "tftclarity_profile" : null
          }
        },
        preferenceMatch: comp?.preferenceMatch ?? null
      };
      byCompId.set(key, record);
      records.push(record);
    }
    record.stable = record.stable && !comp?.lowSample;
    record.lowSample = record.lowSample || Boolean(comp?.lowSample);
    if (Number.isFinite(comp?.trend?.avgPlacementChange)) {
      record.trend = {
        avgPlacementChange: comp.trend.avgPlacementChange,
        baselineAvgPlacement: finite(comp.trend.baselineAvgPlacement),
        placementImprovement: Number((-comp.trend.avgPlacementChange).toFixed(4)),
        emergenceScore: finite(comp.trend.emergenceScore),
        improving: Boolean(comp.trend.improving),
        direction: comp.trend.direction ?? (comp.trend.improving ? "rising" : "falling"),
        source: comp.trend.source ?? null,
        comparedAt: comp.trend.comparedAt ?? null
      };
    }
    record.displayRanks.push({ metric, rank, section });
  };

  if (!options.trendOnly) {
    for (const [metric, comps] of Object.entries(result?.rankings ?? {})) {
      asArray(comps).forEach((comp, index) => add(comp, metric, index + 1));
    }
    asArray(result?.references).forEach((comp, index) => add({ ...comp, lowSample: true }, "reference", index + 1, "reference"));
  }
  asArray(result?.rising ?? result?.improving).forEach((comp, index) => add(comp, "avgPlacementChange", index + 1, "rising"));
  asArray(result?.falling).forEach((comp, index) => add(comp, "avgPlacementChange", index + 1, "falling"));
  return records;
}

function buildCompRankingContext(result, recommendations) {
  if (!["comp_rankings", "comp_trends", "comp_analysis"].includes(result?.type ?? result?.query?.intent)) return null;
  const metricLeaders = [];
  for (const [metric, comps] of Object.entries(result?.rankings ?? {})) {
    const first = asArray(comps)[0];
    const record = recommendations.find((entry) => entry.compId === first?.compId);
    if (record) metricLeaders.push({ metric, evidenceId: record.evidenceId });
  }
  const displayedCardCount = Object.values(result?.rankings ?? {})
    .reduce((count, comps) => count + asArray(comps).length, 0)
    + asArray(result?.references).length
    + asArray(result?.rising ?? result?.improving).length
    + asArray(result?.falling).length;
  return {
    displayedCardCount,
    displayedCandidateCount: recommendations.length,
    requestedMetrics: asArray(result?.query?.metrics).map(String).slice(0, 4),
    trendStatus: result?.trend ?? null,
    metricLeaders,
    stableEvidenceIds: recommendations.filter((entry) => entry.stable).map((entry) => entry.evidenceId),
    lowSampleEvidenceIds: recommendations.filter((entry) => entry.lowSample).map((entry) => entry.evidenceId),
    directAnalysisEvidenceIds: recommendations.length <= 12
      ? recommendations.map((entry) => entry.evidenceId)
      : [...new Set(metricLeaders.map((entry) => entry.evidenceId))],
    enrichment: result?.enrichment ?? null,
    preferenceSearch: result?.preferenceSearch ?? null,
    analysis: result?.analysis ?? null
  };
}

export function buildConclusionEvidence({
  result,
  catalog,
  input = "",
  locale = "zh-CN",
  previousQuery = null,
  spec = null,
  officialItemDetails = null,
  officialEntityDetails = null
} = {}) {
  const resultIntent = result?.type ?? result?.query?.intent;
  if (!CONCLUSION_SPEC_REGISTRY.supportsIntent(resultIntent)) {
    throw new Error(`Unsupported conclusion evidence intent: ${resultIntent ?? "(missing)"}`);
  }
  const resolvedSpec = spec ?? CONCLUSION_SPEC_REGISTRY.resolve({
    intent: resultIntent,
    questionType: deriveConclusionQuestionType(result, result?.intentEnvelope),
    resultType: resultIntent
  });
  const intent = resultIntent === "unit_build_completion" || resultIntent === "unit_best_3_items"
    ? "unit_build_rankings"
    : resultIntent;

  const comparison = intent === "unit_item_comparison" ? buildComparison(result, catalog) : null;
  const recommendations = intent === "unit_item_rankings" || intent === "unit_emblem_rankings"
    ? buildItemRankings(result, catalog)
    : intent === "comp_rankings" || intent === "comp_trends" || intent === "comp_analysis"
      ? buildCompRankings(result, { trendOnly: intent === "comp_trends" })
      : comparison?.options ?? buildRecommendations(result, catalog);
  const query = buildQuery(result, catalog);
  const itemSignals = ["unit_build_rankings", "unit_build_completion", "unit_best_3_items"].includes(intent)
    ? buildItemSignals(recommendations, query.lockedItems)
    : [];
  const itemMechanics = intent === "unit_build_rankings"
    ? officialItemMechanics(recommendations, officialItemDetails)
    : { records: [], status: { requestedItemCount: 0, availableItemCount: 0, missingItemApiNames: [] } };
  const unitMechanics = intent === "unit_build_rankings"
    ? officialUnitMechanics(query, officialEntityDetails)
    : { records: [], status: { requested: false, available: false, missingUnitApiName: null } };
  const itemDifferentiation = resultIntent === "unit_build_completion" && query.lockedItems.length > 0
    ? analyzeItemDifferentiation({
      recommendations,
      lockedItems: query.lockedItems,
      primaryMetric: result?.query?.primaryMetric ?? result?.query?.sort ?? "avgPlacement"
    })
    : null;
  const compRankingContext = ["comp_rankings", "comp_trends", "comp_analysis"].includes(intent)
    ? buildCompRankingContext(result, recommendations)
    : null;
  const dataStatus = sourceState(result);
  const warnings = buildWarnings(result);
  const hasLowSample = recommendations.some((entry) => entry.lowSample);
  const unresolvedComparison = intent === "unit_item_comparison" && !comparison?.winner;
  const hasPracticalPreference = unresolvedComparison
    && Boolean(comparison?.decision?.practicalPreference?.itemApiName);
  const evidence = {
    schemaVersion: CONCLUSION_EVIDENCE_SCHEMA_VERSION,
    locale: locale === "en-US" ? "en-US" : "zh-CN",
    request: {
      intent,
      requestedIntent: resultIntent,
      userGoal: asArray(result?.query?.metrics).length > 0
        ? asArray(result?.query?.metrics).map(String).slice(0, 4)
        : result?.query?.sort ?? result?.query?.primaryMetric ?? null,
      inputSummary: clipped(input, 240),
      preferenceChanges: buildPreferenceChanges(previousQuery, result?.query, catalog)
    },
    query,
    recommendations,
    itemSignals,
    itemMechanics: itemMechanics.records,
    unitMechanics: unitMechanics.records,
    mechanicsStatus: {
      items: itemMechanics.status,
      unit: unitMechanics.status
    },
    itemDifferentiation,
    itemRankingContext: intent === "unit_item_rankings" || intent === "unit_emblem_rankings" ? {
      displayedCount: recommendations.length,
      methodology: clipped(
        result?.itemRankingMethodology?.methodology
          ?? result?.itemRankingMethodology
          ?? "sample_desc_with_shrunk_performance_v1",
        160
      ),
      mixedCategoryRanking: result?.itemRankingMethodology?.methodology === "category_relative_sample_tier_then_performance_v1"
        || result?.itemRankingMethodology === "category_relative_sample_tier_then_performance_v1",
      // Legacy fixtures can still carry the old flag; current rankings use
      // mixedCategoryRanking and dynamic sample/performance tiers.
      specialAveragePlacementOnly: result?.itemRankingMethodology?.methodology === "special_item_outlier_cleaned_avg_placement_only"
        || result?.itemRankingMethodology === "special_item_outlier_cleaned_avg_placement_only",
      outlierSampleFloor: Number(result?.itemRankingMethodology?.sampleFloor?.outlierFloor ?? 0),
      outlierSampleRatio: Number(result?.itemRankingMethodology?.sampleFloor?.relativeRatio ?? 0),
      stableEvidenceIds: recommendations.filter((entry) => entry.stable).map((entry) => entry.evidenceId),
      lowSampleEvidenceIds: recommendations.filter((entry) => entry.lowSample).map((entry) => entry.evidenceId),
      directAnalysisEvidenceIds: representativeItemRankingEvidenceIds(recommendations),
      stableTopHalfEvidenceIds: recommendations
        .filter((entry) => entry.stable && entry.stats.avgPlacement !== null && entry.stats.avgPlacement < 4)
        .map((entry) => entry.evidenceId),
      stableBottomHalfEvidenceIds: recommendations
        .filter((entry) => entry.stable && entry.stats.avgPlacement !== null && entry.stats.avgPlacement >= 4)
        .map((entry) => entry.evidenceId)
    } : null,
    compRankingContext,
    comparison,
    warnings,
    dataStatus,
    generationRules: {
      ...resolvedSpec.generationRules,
      coreClaimsRequireItemSignal: true,
      mustQualifyUnstableCore: itemSignals.some((entry) => entry.core && !entry.stable),
      mustAnalyzeRepresentativeItemRankings: intent === "unit_item_rankings" || intent === "unit_emblem_rankings",
      mustDistinguishMetricRankFromReliability: intent === "unit_item_rankings" || intent === "unit_emblem_rankings",
      mustAnalyzeDisplayedCompRankings: intent === "comp_rankings" || intent === "comp_trends" || intent === "comp_analysis",
      mustAlignCompRecommendationWithRequestedMetrics: intent === "comp_rankings",
      mustUseStandardizedTrendImprovement: intent === "comp_trends",
      mustPreserveCompAnalysisEvidenceStatus: intent === "comp_analysis",
      causalClaimsMustUseOfficialOrHistoricalEvidence: intent === "comp_analysis",
      mustMentionLowSample: hasLowSample,
      mustMentionStaleData: dataStatus.cache === "stale",
      mustAvoidWinnerClaim: unresolvedComparison && !hasPracticalPreference,
      mustAcknowledgeCloseMetrics: hasPracticalPreference
    }
  };
  serializeConclusionEvidence(evidence);
  return evidence;
}

export function serializeConclusionEvidence(evidence) {
  const serialized = JSON.stringify(evidence);
  const bytes = Buffer.byteLength(serialized, "utf8");
  if (bytes > MAX_CONCLUSION_EVIDENCE_BYTES) {
    throw new Error(`Conclusion evidence exceeds ${MAX_CONCLUSION_EVIDENCE_BYTES} bytes`);
  }
  return serialized;
}

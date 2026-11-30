import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  buildConclusionEvidence,
  createCatalog,
  serializeConclusionEvidence
} from "../src/index.js";

const resultFixture = JSON.parse(readFileSync(new URL("./fixtures/conclusion-fixture.json", import.meta.url), "utf8"));
const buildResult = (overrides = {}) => ({ ...structuredClone(resultFixture), ...overrides });

const catalog = createCatalog();

function itemRankingResult() {
  const entries = [
    ["TFT_Item_GuinsoosRageblade", 51, 0.961, 0.804, 1.45, 0.002],
    ["TFT_Item_InfinityEdge", 16, 0.688, 0.063, 3.5, 0.001],
    ["TFT_Item_GiantSlayer", 832, 0.633, 0.196, 3.78, 0.034],
    ["TFT_Item_LastWhisper", 2437, 0.628, 0.102, 3.93, 0.1],
    ["TFT_Item_Deathblade", 1111, 0.545, 0.075, 4.29, 0.045],
    ["TFT_Item_RunaansHurricane", 24, 0.5, 0.208, 4.25, 0.001]
  ];
  return {
    type: "unit_item_rankings",
    query: {
      intent: "unit_item_rankings",
      unit: "TFT17_Xayah",
      minSamples: 0,
      sort: "top4_first",
      itemPolicy: "include_special"
    },
    itemRankings: entries.map(([apiName, games, top4Rate, winRate, avgPlacement, coverage]) => ({
      apiName,
      stats: { games, top4Rate, winRate, avgPlacement },
      coverage,
      commonPairings: [
        { items: [apiName, "TFT_Item_GiantSlayer"], games: 12 },
        { items: [apiName, "TFT_Item_LastWhisper"], games: 9 },
        { items: [apiName, "TFT_Item_Deathblade"], games: 8 }
      ],
      copyCounts: [{ copyCount: 1, buildCount: 4, stats: { games } }]
    })),
    itemRankingMethodology: "presence_once_per_complete_build",
    source: { provider: "MetaTFT", cache: "live" },
    cache: { query: { hit: false } }
  };
}

test("buildConclusionEvidence creates a bounded whitelist pack with raw metrics", () => {
  const evidence = buildConclusionEvidence({
    result: buildResult({ source: { provider: "https://secret.example/api", cache: "live" } }),
    catalog,
    input: `API_KEY=sk-secretsecret C:\\Users\\secret 霞已有羊刀，剩下两件怎么带？${"x".repeat(400)}`
  });

  assert.equal(evidence.schemaVersion, "llm_conclusion_evidence.v1");
  assert.equal(evidence.request.inputSummary.length, 240);
  assert.equal(evidence.recommendations.length, 2);
  assert.equal(evidence.recommendations[0].evidenceId, "build:1");
  assert.equal(evidence.recommendations[0].stats.top4Rate, 0.612);
  assert.equal(evidence.recommendations[0].stats.games, 1248);
  assert.equal(evidence.itemSignals[0].kind, "locked_condition_signal");
  assert.equal(evidence.itemSignals[0].item.apiName, "TFT_Item_GuinsoosRageblade");
  assert.equal(evidence.itemSignals[0].appearances, 2);
  assert.equal(evidence.itemSignals[0].recommendationCount, 2);
  assert.equal(evidence.itemSignals[0].requiredAppearances, 2);
  assert.equal(evidence.itemSignals[0].eligibleForCore, false);
  assert.equal(evidence.itemSignals[0].core, false);
  assert.equal(evidence.itemSignals[0].exclusionReason, "user_locked");
  assert.equal(evidence.itemSignals[0].stable, true);
  assert.deepEqual(evidence.itemSignals[0].buildEvidenceIds, ["build:1", "build:2"]);
  assert.equal(evidence.query.lockedItems[0].apiName, "TFT_Item_GuinsoosRageblade");
  assert.ok(evidence.query.lockedItems[0].name);
  const serialized = serializeConclusionEvidence(evidence);
  assert.ok(Buffer.byteLength(serialized, "utf8") < 32 * 1024);
  assert.doesNotMatch(serialized, /secretsecret|secret\.example|C:\\\\Users|authorization|cachePath|endpoint/u);
  assert.match(serialized, /redacted-secret/u);
  assert.match(serialized, /redacted-path/u);
  assert.match(serialized, /redacted-url/u);
});

test("buildConclusionEvidence keeps a locked-condition signal when only one build is visible", () => {
  const result = buildResult();
  result.rankedBuilds = result.rankedBuilds.slice(0, 1);

  const evidence = buildConclusionEvidence({
    result,
    catalog,
    input: "霞已有羊刀，剩下两件怎么带？"
  });

  const locked = evidence.itemSignals.find((signal) => signal.kind === "locked_condition_signal");
  assert.equal(locked.item.apiName, "TFT_Item_GuinsoosRageblade");
  assert.equal(locked.recommendationCount, 1);
  assert.equal(locked.eligibleForCore, false);
  assert.equal(locked.core, false);
});

test("buildConclusionEvidence marks repeated items as low-sample core trends when linked builds are unstable", () => {
  const result = buildResult();
  result.query.lockedItems = [];
  result.rankedBuilds = result.rankedBuilds.map((build) => ({
    ...build,
    stats: { ...build.stats, games: 120 }
  }));
  const evidence = buildConclusionEvidence({ result, catalog, input: "霞怎么出装？" });
  assert.equal(evidence.itemSignals[0].core, true);
  assert.equal(evidence.itemSignals[0].stable, false);
  assert.equal(evidence.itemSignals[0].lowSample, true);
  assert.equal(evidence.generationRules.mustQualifyUnstableCore, true);
  assert.equal(evidence.generationRules.mustMentionLowSample, true);
});

test("item-ranking evidence mirrors every candidate and detail displayed by the frontend", () => {
  const evidence = buildConclusionEvidence({ result: itemRankingResult(), catalog, input: "霞带什么转职？" });
  assert.equal(evidence.recommendations.length, 6);
  assert.deepEqual(evidence.recommendations.map((entry) => entry.evidenceId), ["item:1", "item:2", "item:3", "item:4", "item:5", "item:6"]);
  assert.equal(evidence.recommendations[0].lowSample, true);
  assert.equal(evidence.recommendations[2].stable, true);
  assert.equal(evidence.recommendations[0].coverage, 0.002);
  assert.equal(evidence.recommendations[0].commonPairings.length, 3);
  assert.equal(evidence.recommendations[0].copyCounts[0].games, 51);
  assert.equal(evidence.itemRankingContext.displayedCount, 6);
  assert.deepEqual(evidence.itemRankingContext.lowSampleEvidenceIds, ["item:1", "item:2", "item:6"]);
  assert.deepEqual(evidence.itemRankingContext.stableEvidenceIds, ["item:3", "item:4", "item:5"]);
  assert.deepEqual(evidence.itemRankingContext.stableTopHalfEvidenceIds, ["item:3", "item:4"]);
  assert.deepEqual(evidence.itemRankingContext.stableBottomHalfEvidenceIds, ["item:5"]);
  assert.deepEqual(evidence.itemRankingContext.directAnalysisEvidenceIds, ["item:1", "item:4"]);
  assert.equal(evidence.generationRules.mustAnalyzeRepresentativeItemRankings, true);
  assert.equal(evidence.generationRules.mustDistinguishMetricRankFromReliability, true);
});

test("item-ranking evidence is capped at the same ten candidates shown by the frontend", () => {
  const result = itemRankingResult();
  result.itemRankings = Array.from({ length: 12 }, (_, index) => ({
    ...structuredClone(result.itemRankings[index % result.itemRankings.length]),
    apiName: `TFT_Test_Item_${index + 1}`
  }));

  const evidence = buildConclusionEvidence({ result, catalog, input: "霞的普通单装备排行" });
  assert.equal(evidence.recommendations.length, 10);
  assert.equal(evidence.recommendations.at(-1).evidenceId, "item:10");
  assert.equal(evidence.itemRankingContext.displayedCount, 10);
});

test("mixed item-ranking evidence includes up to thirty frontend candidates", () => {
  const result = itemRankingResult();
  result.query.itemCategories = ["ordinary_completed", "artifact"];
  result.itemRankingMethodology = {
    methodology: "category_relative_sample_tier_then_performance_v1"
  };
  result.itemRankings = Array.from({ length: 35 }, (_, index) => ({
    ...structuredClone(result.itemRankings[index % result.itemRankings.length]),
    apiName: `TFT_Test_Mixed_Item_${index + 1}`
  }));

  const evidence = buildConclusionEvidence({ result, catalog, input: "霞的混合单装备排行" });
  assert.equal(evidence.recommendations.length, 30);
  assert.equal(evidence.recommendations.at(-1).evidenceId, "item:30");
  assert.equal(evidence.itemRankingContext.displayedCount, 30);
});

test("item-ranking evidence exposes the special-item average-placement-only method", () => {
  const result = itemRankingResult();
  result.itemRankingMethodology = {
    methodology: "special_item_outlier_cleaned_avg_placement_only",
    sampleFloor: { outlierFloor: 20, relativeRatio: 0.02 }
  };
  result.query.itemCategories = ["artifact"];
  const evidence = buildConclusionEvidence({ result, catalog, input: "霞的神器排行" });

  assert.equal(evidence.itemRankingContext.methodology, "special_item_outlier_cleaned_avg_placement_only");
  assert.equal(evidence.itemRankingContext.specialAveragePlacementOnly, true);
  assert.equal(evidence.itemRankingContext.outlierSampleFloor, 20);
  assert.equal(evidence.itemRankingContext.outlierSampleRatio, 0.02);
});

test("buildConclusionEvidence only includes requested comparison options and preserves no-winner state", () => {
  const result = buildResult({
    type: "unit_item_comparison",
    query: {
      ...buildResult().query,
      intent: "unit_item_comparison",
      comparisonItems: ["TFT_Item_GuinsoosRageblade", "TFT_Item_InfinityEdge"],
      primaryMetric: "top4Rate"
    },
    comparison: {
      winner: null,
      primaryMetric: "top4Rate",
      decision: { winner: null, reason: "difference_too_small" },
      entries: [
        { apiName: "TFT_Item_GuinsoosRageblade", stable: true, qualified: true, stats: { games: 500, top4Rate: 0.6, winRate: 0.2, avgPlacement: 3.9 } },
        { apiName: "TFT_Item_InfinityEdge", stable: true, qualified: true, stats: { games: 480, top4Rate: 0.598, winRate: 0.201, avgPlacement: 3.91 } },
        { apiName: "TFT_Item_Deathblade", stable: true, qualified: true, stats: { games: 700, top4Rate: 0.7, winRate: 0.3, avgPlacement: 3.5 } }
      ]
    }
  });
  const evidence = buildConclusionEvidence({ result, catalog, input: "羊刀还是无尽？" });

  assert.equal(evidence.comparison.winner, null);
  assert.equal(evidence.comparison.options.length, 2);
  assert.equal(evidence.generationRules.mustAvoidWinnerClaim, true);
  assert.equal(evidence.generationRules.mustAcknowledgeCloseMetrics, false);
  assert.equal(evidence.comparison.options.some((entry) => entry.item.apiName === "TFT_Item_Deathblade"), false);
});

test("buildConclusionEvidence exposes practicalPreference and shifts close-comparison rules", () => {
  const result = buildResult({
    type: "unit_item_comparison",
    query: {
      ...buildResult().query,
      intent: "unit_item_comparison",
      comparisonItems: ["TFT_Item_GuinsoosRageblade", "TFT_Item_InfinityEdge"],
      primaryMetric: "top4Rate"
    },
    comparison: {
      winner: null,
      primaryMetric: "top4Rate",
      decision: {
        winner: null,
        confidence: "close",
        reason: "difference_too_small",
        practicalPreference: {
          itemApiName: "TFT_Item_GuinsoosRageblade",
          reason: "mainstream_sample_and_aligned_lead",
          sampleRatio: 7.84,
          alignedMetrics: ["top4Rate", "winRate", "avgPlacement"],
          allMetricsNonWorse: true,
          allMetricsStrictlyAhead: true
        }
      },
      entries: [
        { apiName: "TFT_Item_GuinsoosRageblade", stable: true, qualified: true, stats: { games: 61458, top4Rate: 0.618, winRate: 0.249, avgPlacement: 3.73 } },
        { apiName: "TFT_Item_InfinityEdge", stable: true, qualified: true, stats: { games: 7835, top4Rate: 0.61, winRate: 0.234, avgPlacement: 3.78 } }
      ]
    }
  });
  const evidence = buildConclusionEvidence({ result, catalog, input: "羊刀还是无尽？" });

  assert.equal(evidence.comparison.winner, null);
  assert.equal(evidence.comparison.decision.practicalPreference.itemName, "羊刀");
  assert.equal(evidence.comparison.decision.practicalPreference.evidenceId, "comparison:1");
  assert.equal(evidence.comparison.decision.practicalPreference.sampleRatio, 7.84);
  assert.equal(evidence.generationRules.mustAvoidWinnerClaim, false);
  assert.equal(evidence.generationRules.mustAcknowledgeCloseMetrics, true);
});

test("buildConclusionEvidence has a separate comp-ranking evidence shape", () => {
  const evidence = buildConclusionEvidence({
    result: {
      type: "comp_rankings",
      query: { intent: "comp_rankings", days: 3, rankFilter: ["MASTER"], minSamples: 500, metrics: ["top4_rate"] },
      rankings: {
        top4Rate: [{
          compId: "comp-a",
          name: "星神射手",
          stats: { games: 3200, top4Rate: 0.57, winRate: 0.14, avgPlacement: 4.02 },
          units: [{ apiName: "TFT17_Xayah", name: "霞", core: true, items: [] }],
          traits: [{ apiName: "TFT17_StarGuardian", filterId: "TFT17_StarGuardian_4", name: "星神", tier: 4 }]
        }]
      },
      references: [],
      warnings: [],
      source: { provider: "MetaTFT", updatedAt: "2026-07-14T00:00:00.000Z" },
      cache: { query: { hit: false } }
    },
    catalog,
    input: "当前版本什么阵容稳？"
  });
  assert.equal(evidence.recommendations[0].evidenceId, "comp:1");
  assert.equal(evidence.recommendations[0].rankingMetric, "top4Rate");
  assert.equal(evidence.recommendations[0].units[0].name, "霞");
});

test("comp-ranking evidence includes every displayed metric card and both trend directions", () => {
  const comp = (compId, name, avgPlacementChange = null) => ({
    compId,
    name,
    stats: { games: 1200, top4Rate: 0.6, winRate: 0.15, avgPlacement: 3.9 },
    units: [],
    traits: [],
    trend: avgPlacementChange === null ? null : { avgPlacementChange, improving: avgPlacementChange < -0.1 }
  });
  const evidence = buildConclusionEvidence({
    result: {
      type: "comp_rankings",
      query: { intent: "comp_rankings", metrics: ["top4_rate", "win_rate"], limit: 3, minSamples: 500 },
      rankings: { top4Rate: [comp("comp-a", "阵容甲")], winRate: [comp("comp-b", "阵容乙")] },
      references: [],
      improving: [comp("comp-b", "阵容乙", -0.24)],
      falling: [comp("comp-c", "阵容丙", 0.18)],
      source: {},
      warnings: [],
      cache: { query: { hit: false } }
    },
    catalog,
    input: "当前版本阵容趋势"
  });

  assert.equal(evidence.recommendations.length, 3);
  assert.deepEqual(evidence.recommendations[1].displayRanks.map((entry) => entry.section), ["ranking", "rising"]);
  assert.equal(evidence.recommendations[1].trend.avgPlacementChange, -0.24);
  assert.equal(evidence.recommendations[2].trend.direction, "falling");
  assert.deepEqual(evidence.compRankingContext.directAnalysisEvidenceIds, ["comp:1", "comp:2", "comp:3"]);
});

test("buildConclusionEvidence summarizes only verified query-field changes from the previous turn", () => {
  const result = buildResult();
  const evidence = buildConclusionEvidence({
    result,
    catalog,
    input: "那吃鸡优先呢？",
    previousQuery: { ...result.query, sort: "win_first", days: 7 }
  });
  assert.deepEqual(evidence.request.preferenceChanges.map((entry) => entry.field), ["days", "sort"]);
  assert.equal(evidence.request.preferenceChanges.find((entry) => entry.field === "sort").after, "top4_first");
});

test("build completion is normalized to the three-item recommendation evidence contract", () => {
  const result = buildResult({
    type: "unit_build_completion",
    query: { ...buildResult().query, intent: "unit_build_completion" }
  });
  const evidence = buildConclusionEvidence({ result, catalog, input: "已有羊刀怎么补？" });
  assert.equal(evidence.request.intent, "unit_build_rankings");
  assert.equal(evidence.request.requestedIntent, "unit_build_completion");
  assert.equal(evidence.recommendations[0].evidenceId, "build:1");
});

test("build evidence includes only visible official item effects and the target unit role", () => {
  const result = buildResult();
  result.query.lockedItems = [];
  const officialItemDetails = new Map([
    ["TFT_Item_GuinsoosRageblade", { effect: "攻击会提供 5% 攻击速度。" }],
    ["TFT_Item_InfinityEdge", { effect: "提供暴击相关效果。" }],
    ["TFT_Item_MadredsBloodrazor", { effect: "对高生命值目标提供额外伤害。" }],
    ["TFT_Item_LastWhisper", { effect: "提供破甲效果。" }],
    ["TFT_Item_Deathblade", { effect: "提供攻击力。" }],
    ["fourth-build-only", { effect: "不得进入结论证据。" }]
  ]);
  const officialEntityDetails = {
    units: new Map([["TFT17_Xayah", { role: "远程物理输出", traitNames: ["星神"] }]]),
    traits: new Map([["trait", { description: "不得进入装备结论" }]]),
    meta: { version: "17.7" }
  };
  const evidence = buildConclusionEvidence({
    result,
    catalog,
    officialItemDetails,
    officialEntityDetails
  });

  assert.equal(evidence.itemMechanics.length, 5);
  assert.equal(evidence.itemMechanics.some((entry) => entry.item.apiName === "fourth-build-only"), false);
  assert.equal(evidence.itemMechanics.some((entry) => "recipe" in entry), false);
  assert.equal(evidence.unitMechanics.length, 1);
  assert.equal(evidence.unitMechanics[0].officialRole, "远程物理输出");
  assert.equal(JSON.stringify(evidence.unitMechanics).includes("trait"), false);
});

test("official item mechanics remove unresolved TFT template tokens", () => {
  const itemDetails = new Map([[
    "TFT_Item_InfinityEdge",
    {
      effect: "+35%攻击力；获得【技能暴击】。 {{TFT_Keyword_Precision}}"
    }
  ]]);
  const evidence = buildConclusionEvidence({
    result: buildResult({
      query: {
        ...buildResult().query,
        lockedItems: []
      },
      rankedBuilds: [{
        items: ["TFT_Item_InfinityEdge"],
        stats: {
          games: 100,
          top4Rate: 0.5,
          winRate: 0.1,
          avgPlacement: 4
        }
      }]
    }),
    catalog,
    officialItemDetails: itemDetails
  });

  assert.equal(evidence.itemMechanics.length, 1);
  assert.equal(evidence.itemMechanics[0].officialEffect, "+35%攻击力；获得【技能暴击】。");
  assert.doesNotMatch(evidence.itemMechanics[0].text, /\{\{TFT_/u);
});

test("completion evidence keeps the locked item non-core and emits the locked-item/Rageblade differentiator", () => {
  const result = buildResult({
    type: "unit_build_completion",
    query: {
      ...buildResult().query,
      intent: "unit_build_completion",
      lockedItems: ["dawn"],
      minSamples: 10,
      primaryMetric: "avgPlacement"
    },
    rankedBuilds: [
      { items: ["dawn", "rageblade", "infinity-edge"], stats: { games: 500, avgPlacement: 2.97, top4Rate: 0.6, winRate: 0.2 } },
      { items: ["dawn", "deathblade", "rageblade"], stats: { games: 500, avgPlacement: 2.13, top4Rate: 0.7, winRate: 0.3 } },
      { items: ["dawn", "deathblade", "infinity-edge"], stats: { games: 500, avgPlacement: 3.58, top4Rate: 0.5, winRate: 0.1 } }
    ]
  });
  const evidence = buildConclusionEvidence({ result, catalog });

  const locked = evidence.itemSignals.find((entry) => entry.item.apiName === "dawn");
  const rageblade = evidence.itemDifferentiation.itemSignals
    .find((entry) => entry.item.apiName === "rageblade");
  assert.equal(locked.kind, "locked_condition_signal");
  assert.equal(locked.core, false);
  assert.equal(rageblade.score, 1.03);
  assert.equal(rageblade.keyDifferentiator, true);
});

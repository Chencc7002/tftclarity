import assert from "node:assert/strict";
import test from "node:test";
import {
  compactEvidenceEntryForModel,
  compactEvidenceValueForModel
} from "../src/react/compact-evidence-for-model.js";
import { createReactDecisionProvider } from "../src/react/react-decision-provider.js";

function sampleEmblemRankingsPayload() {
  const rows = Array.from({ length: 18 }, (_, index) => ({
    rank: index + 1,
    item: {
      apiName: `DA_EmblemTrait${index + 1}`,
      name: `测试纹章${index + 1}`,
      enName: `Test Emblem ${index + 1}`,
      iconUrl: `https://cdn.metatft.com/file/metatft/items/da_emblem_trait_${index + 1}.png`,
      fallbackIconUrl: `https://raw.communitydragon.org/pbe/game/assets/maps/articles/tft/emblem_${index + 1}.png`
    },
    recipe: [
      {
        apiName: "TFT_Item_Spatula",
        name: "金铲铲",
        iconUrl: "https://cdn.metatft.com/file/metatft/items/tft_item_spatula.png"
      },
      {
        apiName: `TFT_Item_Comp${index + 1}`,
        name: `散件${index + 1}`,
        iconUrl: `https://cdn.metatft.com/file/metatft/items/tft_item_comp_${index + 1}.png`
      }
    ],
    recipeBase: "spatula",
    recipeStatus: "known",
    placementCount: [120, 110, 105, 98, 90, 82, 70, 55],
    stats: { avgPlacement: 3.82 + index * 0.05, top4Rate: 0.61, winRate: 0.19, games: 730 },
    lowSample: false
  }));
  return {
    ok: true,
    type: "emblem_rankings",
    rows,
    analysis: {
      leaders: { avgPlacement: { apiName: "DA_EmblemTrait1", name: "测试纹章1", iconUrl: "https://cdn.metatft.com/x.png" } },
      comparisons: [],
      statementPolicy: "Descriptive observations only."
    },
    emblemUnitFilter: {
      apiName: "DA_Smeech19",
      name: "史密奇",
      enName: "Smeech",
      iconUrl: "https://cdn.metatft.com/file/metatft/champions/da_smeech19.png",
      fallbackIconUrl: "https://raw.communitydragon.org/pbe/game/assets/characters/da_smeech19.png"
    },
    seasonContext: {
      id: "set19-pbe",
      label: "Set 19 · PBE 测试服",
      theme: {
        documentTitle: "TFTClarity｜云顶之弈 AI数据检索",
        colors: { primary: "#7650ae", secondary: "#d477c5" },
        wallpaper: { seasonId: "set-19-pbe" },
        quickQuestions: { "zh-CN": ["当前热门阵容", "安妮的技能是什么？"] }
      }
    },
    scope: { seasonContextId: "set19-pbe", patch: "current", queue: "PBE" },
    query: { days: 3, rank: [], minSamples: 100, includeUnits: ["DA_Galio19"], excludeUnits: ["DA_Smeech19"] },
    source: { provider: "MetaTFT", endpoint: "tft-explorer-api/items", url: "https://www.metatft.com/explorer?tab=items" },
    cache: { hit: true, key: "emblem:emblem_rankings:very-long-fingerprint", updatedAt: "2026-11-30T12:00:00Z" },
    executionPlan: { schemaVersion: "execution-plan.v1", steps: [{ id: "emblems", tool: "emblem_rankings" }] },
    executionTrace: [{ step: "emblems", durationMs: 420 }],
    evidenceValidation: { valid: true },
    meta: { deterministic: true, llmUsed: false, durationMs: 420, preferences: { days: 3, rankFilter: ["MASTER"] } },
    updatedAt: "2026-11-30T12:00:00Z"
  };
}

function sampleUnitBuildsPayload() {
  const makeItems = () => [
    { apiName: "DA_GargoyleStoneplate", name: "石像鬼", iconUrl: "https://cdn.metatft.com/file/metatft/items/gargoyle.png", locked: false },
    { apiName: "DA_WarmogsArmor", name: "狂徒", iconUrl: "https://cdn.metatft.com/file/metatft/items/warmogs.png", locked: false },
    { apiName: "DA_SunfireCape", name: "日炎", iconUrl: "https://cdn.metatft.com/file/metatft/items/sunfire.png", locked: false }
  ];
  return {
    ok: true,
    type: "unit_build_rankings",
    unit: { apiName: "DA_Galio19", name: "加里奥", iconUrl: "https://cdn.metatft.com/file/metatft/champions/da_galio19.png" },
    cards: Array.from({ length: 3 }, (_, index) => ({
      title: index === 0 ? "主流方案" : `备选 ${index}`,
      winner: index === 0,
      items: makeItems(),
      stats: { top4: 58.2 - index, win: 14.5, avg: 4.05 + index * 0.1, games: 500 - index * 80 },
      lowSample: false
    })),
    extraBuilds: Array.from({ length: 15 }, (_, index) => ({
      rank: index + 4,
      items: makeItems(),
      stats: { top4: 52.0, win: 11.0, avg: 4.35, games: 120 },
      lowSample: false
    })),
    query: {
      unit: "DA_Galio19",
      unitName: "加里奥",
      unitIconUrl: "https://cdn.metatft.com/file/metatft/champions/da_galio19.png",
      includeUnits: ["DA_Leona19"],
      excludeUnits: ["DA_Smeech19"],
      constraints: { lockedItems: [], excludedItems: [] },
      assumptions: [{ key: "star_level", value: [2], source: "system_default", origins: ["system_default"] }],
      constraintSources: { star_level: { source: "system_default", confidence: 1 } },
      defaultContext: { found: false },
      defaultContextSummary: null,
      sessionContext: { inherited: false, inheritedKeys: [] },
      catalogVersion: "set19-pbe-v1"
    },
    cache: { query: { key: "query:huge-json-key", hit: true } },
    diagnostics: { inputRows: 600, rejected: Array.from({ length: 20 }, (_, i) => ({ row: i, reason: "below_min_samples" })) },
    meta: { rows: 600, filteredBuilds: 42, durationMs: 320 }
  };
}

function sampleCompTrendsPayload() {
  const comps = Array.from({ length: 6 }, (_, index) => ({
    compId: `comp-${index + 1}`,
    name: `阵容 ${index + 1}`,
    units: Array.from({ length: 8 }, (__, unitIndex) => ({
      apiName: `DA_Unit${unitIndex}`,
      name: `棋子${unitIndex}`,
      iconUrl: `https://cdn.metatft.com/file/metatft/champions/da_unit${unitIndex}.png`,
      fallbackIconUrl: `https://raw.communitydragon.org/pbe/game/assets/da_unit${unitIndex}.png`,
      assetFallback: false,
      items: [
        { apiName: "DA_ItemA", name: "装备A", iconUrl: "https://cdn.metatft.com/file/metatft/items/item_a.png", assetFallback: false }
      ]
    })),
    traits: [{ apiName: "DA_Trait1", name: "羁绊1", tier: 4, iconUrl: "https://cdn.metatft.com/traits/t1.png", assetFallback: false }],
    stats: { games: 4000, top4Rate: 0.56, winRate: 0.14, avgPlacement: 4.12 },
    trend: { avgPlacementChange: -0.35, improving: true, direction: "rising" },
    lineupSignature: "u1&u2&u3|t1",
    profileKey: "pk-1",
    profileSource: "static",
    profileBinding: { matched: true },
    enrichmentSources: ["metatft"]
  }));
  return {
    ok: true,
    type: "comp_trends",
    rising: comps,
    improving: comps,
    falling: comps.slice(0, 2),
    cache: { hit: true },
    enrichment: { matched: 6 },
    meta: { inputRows: 100, acceptedGroups: 20 }
  };
}

test("compactEvidenceValueForModel strips UI/debug bloat without mutating source or dropping facts", () => {
  const emblem = sampleEmblemRankingsPayload();
  const emblemBefore = JSON.stringify(emblem);
  const emblemCompact = compactEvidenceValueForModel(emblem);
  const emblemAfter = JSON.stringify(emblemCompact);

  // Source object is never mutated
  assert.equal(JSON.stringify(emblem), emblemBefore);

  // Bloat stripped
  assert.doesNotMatch(emblemAfter, /"iconUrl"|"fallbackIconUrl"|"placementCount"|"emblemUnitFilter"|"seasonContext"|"executionPlan"|"executionTrace"|"evidenceValidation"/u);
  assert.equal("cache" in emblemCompact, false);
  assert.equal("meta" in emblemCompact, false);

  // Grounding facts and provenance URLs preserved
  assert.equal(emblemCompact.rows.length, 18);
  assert.equal(emblemCompact.rows[0].item.apiName, "DA_EmblemTrait1");
  assert.equal(emblemCompact.rows[0].stats.games, 730);
  assert.equal(emblemCompact.source.url, "https://www.metatft.com/explorer?tab=items");
  assert.deepEqual(emblemCompact.query.includeUnits, ["DA_Galio19"]);
  assert.deepEqual(emblemCompact.query.excludeUnits, ["DA_Smeech19"]);
  assert.equal(emblemCompact.scope.seasonContextId, "set19-pbe");

  // Material size reduction (>= 45% on emblem_rankings)
  const emblemReduction = 1 - (emblemAfter.length / emblemBefore.length);
  assert.ok(emblemReduction >= 0.45, `expected >=45% emblem compaction, got ${(emblemReduction * 100).toFixed(1)}%`);

  // Unit builds: preserves query.constraints and cards while removing extraBuilds, icons, query debug, diagnostics
  const builds = sampleUnitBuildsPayload();
  const buildsBefore = JSON.stringify(builds);
  const buildsCompact = compactEvidenceValueForModel(builds);
  const buildsAfter = JSON.stringify(buildsCompact);
  assert.doesNotMatch(buildsAfter, /extraBuilds|iconUrl|unitIconUrl|assumptions|constraintSources|defaultContext|sessionContext|catalogVersion|diagnostics/u);
  assert.deepEqual(buildsCompact.query.constraints, { lockedItems: [], excludedItems: [] });
  assert.equal(buildsCompact.cards.length, 3);
  const buildsReduction = 1 - (buildsAfter.length / buildsBefore.length);
  assert.ok(buildsReduction >= 0.65, `expected >=65% builds compaction, got ${(buildsReduction * 100).toFixed(1)}%`);

  // Comp trends: strips duplicate improving array and image/enrichment fields
  const trends = sampleCompTrendsPayload();
  const trendsBefore = JSON.stringify(trends);
  const trendsCompact = compactEvidenceValueForModel(trends);
  const trendsAfter = JSON.stringify(trendsCompact);
  assert.equal("improving" in trendsCompact, false);
  assert.equal(trendsCompact.rising.length, 6);
  assert.equal(trendsCompact.falling.length, 2);
  assert.doesNotMatch(trendsAfter, /iconUrl|fallbackIconUrl|assetFallback|lineupSignature|profileBinding|enrichmentSources/u);
  const trendsReduction = 1 - (trendsAfter.length / trendsBefore.length);
  assert.ok(trendsReduction >= 0.65, `expected >=65% comp_trends compaction, got ${(trendsReduction * 100).toFixed(1)}%`);

  // Detail & video tools retain meta, sourceUrl, and url
  const video = {
    type: "strategy_video_search_results",
    videos: [{ title: "S19 攻略", url: "https://www.bilibili.com/video/BV123", sourceUrl: "https://www.bilibili.com/video/BV123", iconUrl: "https://img.example/thumb.jpg" }],
    meta: { provider: "bilibili" }
  };
  const videoCompact = compactEvidenceValueForModel(video);
  assert.equal(videoCompact.videos[0].url, "https://www.bilibili.com/video/BV123");
  assert.equal(videoCompact.videos[0].sourceUrl, "https://www.bilibili.com/video/BV123");
  assert.equal("iconUrl" in videoCompact.videos[0], false);
  assert.deepEqual(videoCompact.meta, { provider: "bilibili" });
});

test("reactDecisionProvider compacts both transcript observations and historicalEvidence while preserving original state", async () => {
  const emblem = sampleEmblemRankingsPayload();
  const builds = sampleUnitBuildsPayload();
  let observedBody = null;
  const provider = createReactDecisionProvider({
    endpoint: "https://example.test/chat/completions",
    model: "deepseek-v4-flash",
    fetchImpl: async (_url, init) => {
      observedBody = JSON.parse(init.body);
      return {
        ok: true,
        async json() {
          return {
            choices: [{
              message: {
                content: JSON.stringify({
                  schemaVersion: "react-action.v1",
                  type: "finish",
                  answer: "已分析完成。",
                  evidenceIds: ["ev-emblem"],
                  reasonCode: "sufficient_evidence",
                  narrative: null
                })
              }
            }]
          };
        }
      };
    }
  });

  await provider({
    state: {
      question: "继续看转职排行",
      seasonContextId: "set19-pbe",
      evidence: [
        { evidenceId: "ev-hist-builds", toolName: "unit_builds", temporalStatus: "historical", value: builds }
      ],
      transcript: [
        {
          type: "observation",
          value: {
            type: "tool_result",
            tool: "emblem_rankings",
            evidence: { evidenceId: "ev-emblem", toolName: "emblem_rankings", value: emblem }
          }
        }
      ]
    },
    toolCatalog: []
  });

  const serializedPrompt = JSON.stringify(observedBody.messages);
  assert.doesNotMatch(serializedPrompt, /iconUrl|fallbackIconUrl|unitIconUrl|placementCount|extraBuilds|emblemUnitFilter|executionTrace/u);
  assert.match(serializedPrompt, /DA_EmblemTrait1/u);
  assert.match(serializedPrompt, /DA_Galio19/u);
  assert.match(serializedPrompt, /ev-hist-builds/u);
  // Original evidence objects remain completely intact for UI rendering
  assert.equal(emblem.rows[0].item.iconUrl.includes("metatft"), true);
  assert.equal(builds.extraBuilds.length, 15);
  assert.equal(compactEvidenceEntryForModel({ evidenceId: "x", value: null }).value, null);
});

test("reactDecisionProvider maps thinkingMode per model family and strips think tags from JSON", async () => {
  const finishJson = JSON.stringify({
    schemaVersion: "react-action.v1",
    type: "finish",
    answer: "已完成。",
    evidenceIds: [],
    reasonCode: "direct_answer",
    narrative: null
  });
  const cases = [
    {
      model: "doubao-seed-2-0-mini-260428",
      thinkingMode: "disabled",
      expectedThinking: { type: "disabled" },
      expectedEnableThinking: undefined,
      rawContent: `<think>internal draft</think>\n${finishJson}`
    },
    {
      model: "deepseek-v4-flash",
      thinkingMode: "disabled",
      expectedThinking: { type: "disabled" },
      expectedEnableThinking: undefined,
      rawContent: finishJson
    },
    {
      model: "qwen3.5-flash",
      thinkingMode: "disabled",
      expectedThinking: undefined,
      expectedEnableThinking: false,
      rawContent: finishJson
    },
    {
      model: "doubao-1.5-lite-32k",
      thinkingMode: "disabled",
      expectedThinking: undefined,
      expectedEnableThinking: undefined,
      rawContent: finishJson
    }
  ];

  for (const spec of cases) {
    let observedBody = null;
    const provider = createReactDecisionProvider({
      endpoint: "https://example.test/chat/completions",
      model: spec.model,
      thinkingMode: spec.thinkingMode,
      fetchImpl: async (_url, init) => {
        observedBody = JSON.parse(init.body);
        return {
          ok: true,
          async json() {
            return {
              choices: [{ message: { content: spec.rawContent } }],
              usage: {
                prompt_tokens: 9000,
                prompt_tokens_details: { cached_tokens: 8500 },
                completion_tokens: 45
              }
            };
          }
        };
      }
    });

    const result = await provider({
      state: { question: "你好", seasonContextId: "set19-pbe", evidence: [], transcript: [] },
      toolCatalog: []
    });
    assert.deepEqual(observedBody.thinking, spec.expectedThinking);
    assert.equal(observedBody.enable_thinking, spec.expectedEnableThinking);
    assert.equal(result.action.type, "finish");
    assert.equal(result.telemetry.usage.cachedInputTokens, 8500);
    assert.equal(result.telemetry.usage.uncachedInputTokens, 500);
    assert.equal(result.telemetry.usage.outputTokens, 45);
  }
});

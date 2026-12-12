import assert from "node:assert/strict";
import test from "node:test";

import {
  MemoryCacheStore,
  createCatalog,
  createSeasonContextService
} from "../src/index.js";
import {
  normalizeAlias,
  normalizeTraditionalChinese
} from "../src/core/normalizer.js";
import { queryEntityCatalog } from "../src/domain/tft/entity-catalog-query.js";
import { validateFinishAction } from "../src/react/termination-policy.js";
import { buildPartialEvidenceAnswer } from "../src/react/partial-evidence-answer.js";
import { EvidenceLedger } from "../src/react/evidence-ledger.js";
import { resolveRewardTableKey } from "../src/data/metatft-tables.js";
import { compactEvidenceValueForModel } from "../src/react/compact-evidence-for-model.js";
import { createReactDecisionProvider } from "../src/react/react-decision-provider.js";
import {
  resolveCompositionMention,
  isBroadCompositionOverviewMention
} from "../src/domain/tft/composition-resolution.js";
import {
  buildTraitCatalogFromExplorerRows,
  buildUnitCatalogFromCompsData
} from "../src/data/domain-catalog.js";
import {
  buildItemCatalogFromItemsResponse,
  classifyItemApiName
} from "../src/data/item-catalog.js";
import { buildAugmentLookupDetails } from "../src/data/communitydragon-entity-details.js";
import { createTftToolHandlers } from "../src/domain/tft/tool-handler-factory.js";
import {
  createSmallWindowRuntime,
  handleItemCatalogAuditRequest,
  handleReactChatRequest,
  handleRecommendRequest
} from "../src/app/small-window-server.js";

test("Set 19 live quickQuestions keeps comp-trends slot aligned and leaves reward table unbound", () => {
  const service = createSeasonContextService();
  const set19 = service.resolveForQuery("set19-live");
  assert.equal(set19.theme.quickQuestions["zh-CN"][0], "当前热门阵容");
  assert.equal(set19.theme.quickQuestions["zh-CN"][1], "当前版本阵容趋势");
  assert.equal(set19.theme.quickQuestions["zh-CN"][2], "真实伤害收菜奖励表");
});

test("Traditional Chinese normalization covers TW/HK TFT equipment and query terms", () => {
  assert.equal(normalizeTraditionalChinese("金幣蒐集者 神器叫甚麼"), "金币收集者 神器叫什么");
  assert.equal(normalizeTraditionalChinese("給我目前 所有武器圖 並且查看有沒有加強或削弱的"), "给我目前 所有武器图 并且查看有没有加强或削弱的");
  assert.equal(normalizeAlias("金幣蒐集者"), normalizeAlias("金币收集者"));
  assert.equal(normalizeAlias("青龍刀"), normalizeAlias("青龙刀"));
  assert.equal(normalizeAlias("真實傷害紋章"), normalizeAlias("真实伤害纹章"));
});

test("entity_catalog_query supports traitCount filter, finish numeric validation, and non-empty fallback", () => {
  const catalog = createCatalog({
    units: [
      { apiName: "DA_UnitA19", zhName: "三羁绊棋子甲", cost: 4, traits: ["T1", "T2", "T3"], current: true },
      { apiName: "DA_UnitB19", zhName: "三羁绊棋子乙", cost: 5, traits: ["T1", "T2", "T4"], current: true },
      { apiName: "DA_UnitC19", zhName: "双羁绊棋子丙", cost: 2, traits: ["T1", "T2"], current: true }
    ],
    traits: [],
    items: []
  });
  const details = {
    units: new Map([
      ["DA_UnitA19", { apiName: "DA_UnitA19", name: "三羁绊棋子甲", cost: 4, traitNames: ["法师", "真实伤害", "爵士"] }],
      ["DA_UnitB19", { apiName: "DA_UnitB19", name: "三羁绊棋子乙", cost: 5, traitNames: ["K/DA", "真实伤害", "高能流行"] }],
      ["DA_UnitC19", { apiName: "DA_UnitC19", name: "双羁绊棋子丙", cost: 2, traitNames: ["法师", "爵士"] }]
    ])
  };

  const filtered = queryEntityCatalog({
    catalog,
    details,
    input: { entityType: "unit", filters: { traitCount: 3 } }
  });
  assert.equal(filtered.total, 2);
  assert.deepEqual(filtered.results.map((u) => u.apiName), ["DA_UnitA19", "DA_UnitB19"]);
  assert.ok(filtered.results.every((u) => u.traitCount === 3));

  // Even when the model queries all units without traitCount filter, subset count "2" and "3" pass finish validation.
  const allUnits = queryEntityCatalog({ catalog, details, input: { entityType: "unit" } });
  const ledger = new EvidenceLedger({
    now: () => Date.parse("2026-12-03T00:00:00Z"),
    validate: () => ({ valid: true, errors: [] })
  });
  const added = ledger.add({
    toolResult: {
      toolCallId: "tc-1",
      toolName: "entity_catalog_query",
      value: allUnits,
      metadata: { source: "official_tft_catalog", updatedAt: allUnits.updatedAt }
    }
  });
  const validation = validateFinishAction({
    type: "finish",
    reasonCode: "sufficient_evidence",
    answer: "当前赛季共有 2 个拥有 3 个羁绊的弈子：三羁绊棋子甲（4费）、三羁绊棋子乙（5费）。",
    evidenceIds: [added.entry.evidenceId]
  }, ledger);
  assert.equal(validation.valid, true, JSON.stringify(validation.errors));

  const fallback = buildPartialEvidenceAnswer(ledger.snapshot().entries);
  assert.match(fallback.answer, /三羁绊棋子甲/);
});

test("item-identity encyclopedia queries with 神器 do not trigger unnecessary_equipment_item_clarification", async () => {
  let calls = 0;
  const runtime = createSmallWindowRuntime({
    cacheStore: new MemoryCacheStore(),
    reactDecisionProvider: async () => {
      calls += 1;
      return {
        schemaVersion: "react-action.v1",
        type: "ask_user",
        question: "你指的是哪件具体神器装备名称？",
        missingFields: ["itemName"],
        reasonCode: "ambiguous_entity"
      };
    }
  });
  const { statusCode, payload } = await handleReactChatRequest({
    input: "金幣蒐集者 神器叫甚麼",
    seasonContextId: "set19-live",
    locale: "zh-CN"
  }, runtime);
  assert.equal(statusCode, 200);
  assert.equal(calls, 1);
  assert.equal(payload.status, "clarification_required");
  assert.notEqual(payload.terminationReason, "unnecessary_equipment_item_clarification");
});

test("comp-rankings quickTask stays structured so deferConclusion works instead of blocking hybrid coach", async () => {
  let coachCalls = 0;
  const runtime = createSmallWindowRuntime({
    cacheStore: new MemoryCacheStore(),
    catalog: createCatalog(),
    fetchItems: false,
    coachProvider: async () => {
      coachCalls += 1;
      throw new Error("quickTask must not block on synchronous hybrid coach");
    },
    conclusionGeneratorConfig: { enabled: true, model: "test-model" },
    conclusionProvider: {
      model: "test-model",
      async generate() {
        return { text: "ok" };
      }
    },
    recommendForInputImpl: async () => ({
      type: "comp_rankings",
      query: { intent: "comp_rankings", days: 3, patch: "current", queue: "1100" },
      rankings: {
        overall: [{
          compId: "1",
          clusterId: "1",
          name: "测试阵容",
          units: [],
          traits: [],
          stats: { games: 500, avgPlacement: 3.9, top4Rate: 0.6, winRate: 0.15 }
        }]
      },
      text: "热门阵容排行",
      source: { provider: "MetaTFT", updatedAt: new Date().toISOString() },
      cache: { query: { hit: true } }
    })
  });

  const { statusCode, payload } = await handleRecommendRequest({
    input: "当前热门阵容",
    seasonContextId: "set19-live",
    deferConclusion: true,
    quickTask: {
      schemaVersion: "quick-task.v1",
      requestId: "comp-rank-fast",
      id: "comp-rankings",
      operation: "comp_rankings",
      arguments: {}
    }
  }, runtime);
  assert.equal(statusCode, 200);
  assert.equal(coachCalls, 0);
  assert.equal(payload.mode, "structured");
  assert.equal(payload.answer?.generatedConclusion?.status, "pending");
});

test("pure greeting in ReAct chat short-circuits deterministically with 0 LLM calls", async () => {
  let providerCalls = 0;
  const runtime = createSmallWindowRuntime({
    cacheStore: new MemoryCacheStore(),
    reactDecisionProvider: async () => {
      providerCalls += 1;
      throw new Error("greeting should not invoke LLM");
    }
  });
  const { statusCode, payload } = await handleReactChatRequest({
    input: "你好",
    seasonContextId: "set19-live",
    locale: "zh-CN"
  }, runtime);
  assert.equal(statusCode, 200);
  assert.equal(providerCalls, 0);
  assert.equal(payload.answerOrigin, "system_greeting");
  assert.match(payload.answer, /你好/);
});

test("recordLlmUsageEvent inherits request-scoped seasonContextId when entry omits it", async () => {
  const logged = [];
  const cacheStore = new MemoryCacheStore();
  cacheStore.addLlmUsageEvent = async (event) => {
    logged.push(event);
  };
  const runtime = createSmallWindowRuntime({
    cacheStore,
    reactDecisionProvider: async () => {
      runtime.recordLlmUsageEvent("react_decision", {
        model: "doubao-seed-2-0-mini-260428",
        status: "error",
        durationMs: 120
      });
      throw new Error("simulated provider error");
    }
  });
  await handleReactChatRequest({
    input: "s19有什么新机制",
    seasonContextId: "set19-live"
  }, runtime);
  assert.equal(logged.length, 1);
  assert.equal(logged[0].seasonContextId, "set19-live");
  assert.equal(logged[0].status, "error");
});

test("finish with reasonCode=direct_answer citing current tool evidence normalizes to sufficient_evidence instead of invalid_finish", async () => {
  let step = 0;
  const runtime = createSmallWindowRuntime({
    cacheStore: new MemoryCacheStore(),
    reactToolHandlers: {
      unit_details: async () => ({
        status: "found",
        entityType: "unit",
        apiName: "DA_Smeech19",
        displayName: "史密奇",
        facts: {
          unlock: {
            levelRequired: 9,
            summary: "达到9级且激活9个非单人羁绊即可解锁史密奇。"
          }
        },
        source: { provider: "official_tft_catalog", updatedAt: new Date().toISOString() },
        updatedAt: new Date().toISOString()
      })
    },
    reactDecisionProvider: async (req) => {
      step += 1;
      if (step === 1) {
        return {
          schemaVersion: "react-action.v1",
          type: "call_tool",
          tool: "unit_details",
          arguments: { apiName: "DA_Smeech19" },
          purposeCode: "retrieve_entity_details"
        };
      }
      const evidenceId = req.state.evidence[0]?.evidenceId;
      return {
        schemaVersion: "react-action.v1",
        type: "finish",
        reasonCode: "direct_answer",
        evidenceIds: [evidenceId],
        answer: "当前赛季解锁史密奇需要达到9级，并且激活9个非单人羁绊。"
      };
    }
  });
  const { statusCode, payload } = await handleReactChatRequest({
    input: "怎么快速解锁史密奇",
    seasonContextId: "set19-live",
    locale: "zh-CN"
  }, runtime);
  assert.equal(statusCode, 200);
  assert.equal(payload.status, "completed_with_warning");
  assert.equal(payload.terminationReason, "completed");
  assert.ok(payload.warnings.includes("direct_answer_with_evidence_normalized"));
  assert.match(payload.answer, /9级/);
});

test("ReAct clarification_required and react_chat_error both persist to query_events with diagnostics", async () => {
  const persisted = [];
  const cacheStore = new MemoryCacheStore();
  const origAdd = cacheStore.addQueryEvent.bind(cacheStore);
  cacheStore.addQueryEvent = async (event) => {
    persisted.push(structuredClone(event));
    return origAdd(event);
  };

  const askRuntime = createSmallWindowRuntime({
    cacheStore,
    reactDecisionProvider: async () => ({
      schemaVersion: "react-action.v1",
      type: "ask_user",
      question: "你想看哪套具体阵容？",
      missingFields: ["composition"],
      reasonCode: "ambiguous_entity"
    })
  });
  const askRes = await handleReactChatRequest({
    input: "那个阵容怎么玩",
    seasonContextId: "set19-live"
  }, askRuntime);
  assert.equal(askRes.statusCode, 200);
  assert.equal(askRes.payload.status, "clarification_required");
  assert.equal(persisted.length, 1);
  assert.equal(persisted[0].response.diagnostics.status, "clarification_required");
  assert.equal(persisted[0].response.diagnostics.terminationReason, "ask_user");

  const quotaRuntime = createSmallWindowRuntime({
    cacheStore,
    reactDecisionProvider: async () => {
      throw Object.assign(new Error("daily quota reached"), { code: "llm_quota_exceeded" });
    }
  });
  const errRes = await handleReactChatRequest({
    input: "高能流行阵容推荐",
    seasonContextId: "set19-live"
  }, quotaRuntime);
  assert.equal(errRes.statusCode, 429);
  assert.equal(errRes.payload.type, "react_chat_error");
  assert.equal(persisted.length, 2);
  assert.equal(persisted[1].resultType, "react_chat_error");
  assert.equal(persisted[1].response.diagnostics.terminationReason, "llm_quota_exceeded");
});

test("createSmallWindowRuntime enables reactDeadlineRecovery by default and allows opt-out", () => {
  const enabledRuntime = createSmallWindowRuntime({ cacheStore: new MemoryCacheStore() });
  assert.equal(enabledRuntime.reactDeadlineRecovery, true);
  const disabledByOption = createSmallWindowRuntime({
    cacheStore: new MemoryCacheStore(),
    reactDeadlineRecovery: false
  });
  assert.equal(disabledByOption.reactDeadlineRecovery, false);
  const disabledByEnv = createSmallWindowRuntime({
    cacheStore: new MemoryCacheStore(),
    env: { TFT_REACT_DEADLINE_RECOVERY: "off" }
  });
  assert.equal(disabledByEnv.reactDeadlineRecovery, false);
});

test("resolveRewardTableKey maps Miss Fortune / 女枪 / DA_MissFortune19 aliases to eight_bit", () => {
  const available = ["true_damage", "eight_bit", "hyperpop"];
  for (const raw of ["女枪", "女枪奖励表", "厄运小姐", "DA_MissFortune19", "missfortune", "8bit"]) {
    assert.equal(resolveRewardTableKey(raw, available), "eight_bit", `failed for ${raw}`);
  }
});

test("compactEvidenceValueForModel strips composition_rankings boilerplate while preserving plans and grounding facts", () => {
  const sample = {
    schemaVersion: "composition-resolution.v1",
    type: "composition_rankings",
    resolution: { mention: "", normalizedMention: "", status: "unfiltered", candidateCount: 15 },
    source: { provider: "MetaTFT", clusterId: "1901", updatedAt: "2026-12-05T00:00:00Z" },
    results: Array.from({ length: 5 }, (_, idx) => ({
      compositionRef: { compId: `comp-${idx + 1}`, name: `阵容${idx + 1}`, patch: "current", clusterId: "1901" },
      teamPlannerCode: "0234567890abcdef0123456789abcdef01234567",
      source: { provider: "MetaTFT", clusterId: "1901", updatedAt: "2026-12-05T00:00:00Z" },
      stats: { games: 12000, avgPlacement: 3.92, top4Rate: 0.603, winRate: 0.165 },
      traits: [{ apiName: "DA_TraitA", filterId: "DA_TraitA_4", name: "古典乐", tier: 4, iconUrl: "https://cdn/t.png" }],
      members: Array.from({ length: 8 }, (__, mIdx) => ({
        apiName: `DA_Unit${mIdx}19`,
        name: `棋子${mIdx}`,
        iconUrl: `https://cdn/u${mIdx}.png`,
        core: mIdx < 3,
        relations: ["member_of_comp", ...(mIdx < 3 ? ["itemized_core_candidate"] : [])],
        roleEvidence: {
          memberOfComp: "supported",
          itemizedCoreCandidate: mIdx < 3 ? "supported" : "not_observed",
          coreMember: "unknown",
          primaryCarry: "unknown",
          primaryTank: "unknown",
          flexSlot: "unknown"
        },
        officialProfile: { cost: 4, role: "ADCarry", traits: ["古典乐"] },
        itemizationEvidence: mIdx < 3 ? {
          games: 5000,
          averagePlacement: 3.8,
          items: ["DA_ItemA", "DA_ItemB"],
          displayItems: [
            { apiName: "DA_ItemA", name: "无尽", iconUrl: "https://cdn/i1.png" },
            { apiName: "DA_ItemB", name: "轻语", iconUrl: "https://cdn/i2.png" }
          ],
          evidencePath: `/members/${mIdx}/itemizationEvidence`
        } : null
      })),
      tacticalDetailQueryPlan: {
        schemaVersion: "composition-tactical-detail-query.v1",
        status: "ready",
        compositionId: `${100 + idx}`,
        clusterId: "1901",
        units: ["DA_Unit019", "DA_Unit119"],
        seasonContextId: "set19-live"
      },
      itemContentionQueryPlan: {
        schemaVersion: "item-contention-query-plan.v1",
        status: "ready",
        compositionId: `comp-${idx + 1}`,
        selectionBasis: "itemized_core_candidate_games_desc",
        entities: [{ apiName: "DA_Unit019", name: "棋子0" }],
        apiNames: ["DA_Unit019"],
        optionsPerUnit: 3,
        totalCandidateCount: 3,
        omittedCandidateCount: 0
      }
    }))
  };
  const before = JSON.stringify(sample);
  const compacted = compactEvidenceValueForModel(sample);
  const after = JSON.stringify(compacted);
  assert.equal(JSON.stringify(sample), before, "source evidence must not be mutated");
  assert.doesNotMatch(after, /teamPlannerCode|roleEvidence|evidencePath|selectionBasis|iconUrl/u);
  assert.equal(compacted.results[0].tacticalDetailQueryPlan.compositionId, "100");
  assert.deepEqual(compacted.results[0].itemContentionQueryPlan.apiNames, ["DA_Unit019"]);
  assert.equal(compacted.results[0].members[0].itemizationEvidence.displayItems[0].apiName, "DA_ItemA");
  assert.equal(compacted.source.clusterId, "1901");
  const reduction = 1 - (after.length / before.length);
  assert.ok(reduction >= 0.35, `expected >=35% compaction on composition_rankings, got ${(reduction * 100).toFixed(1)}%`);
});

test("createReactDecisionProvider normalizes minor action slips without burning a retry and retries transient HTTP 503", async () => {
  let calls = 0;
  const events = [];
  const provider = createReactDecisionProvider({
    endpoint: "https://example.test/chat/completions",
    model: "doubao-seed-2-0-mini-260428",
    transientRetryBackoffMs: 1,
    onRequestLog: (event) => events.push(event),
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) {
        return { ok: false, status: 503, text: async () => "service temporarily unavailable" };
      }
      return {
        ok: true,
        json: async () => ({
          choices: [{
            message: {
              content: JSON.stringify({
                type: "call_tool",
                tool: "comps_rankings",
                purposeCode: "retrieve_rankings",
                answer: null
              })
            }
          }]
        })
      };
    }
  });
  const result = await provider({
    state: { question: "强势阵容", transcript: [] },
    toolCatalog: [{ name: "comps_rankings", inputSchema: { type: "object" } }]
  });
  assert.equal(calls, 2);
  assert.equal(events[0].status, "retry");
  assert.equal(result.action.schemaVersion, "react-action.v1");
  assert.equal(result.action.type, "call_tool");
  assert.equal(result.action.tool, "comps_rankings");
  assert.deepEqual(result.action.arguments, {});
  assert.equal(result.action.purposeCode, "other");
});

test("multi-entity composition matching + Set 19 champion nicknames resolve 阿罗拉牛头 uniquely over single-member higher-games comp", () => {
  const generatedUnits = buildUnitCatalogFromCompsData({
    compOptions: [{
      units_list: ["DA_Aurora19", "DA_Alistar19", "DA_Jinx19", "DA_Ahri19", "DA_Nidalee19", "DA_RenataGlasc19"]
    }]
  }, { includeSeeds: false });
  const catalog = createCatalog({ units: generatedUnits, traits: [], items: [] });

  assert.ok(catalog.unitByApiName.get("DA_Alistar19").aliases.includes("牛头"));
  assert.ok(catalog.unitByApiName.get("DA_Nidalee19").aliases.includes("豹女"));
  assert.ok(catalog.unitByApiName.get("DA_Ahri19").aliases.includes("阿璃"));
  assert.ok(catalog.unitByApiName.get("DA_RenataGlasc19").aliases.includes("列娜塔"));

  const rankings = {
    candidates: [
      {
        compId: "cluster:jinx",
        name: "离子火花 · 金克丝",
        patch: "current",
        units: [
          { apiName: "DA_Jinx19", name: "金克丝" },
          { apiName: "DA_Aurora19", name: "阿罗拉" }
        ],
        traits: [],
        coreBuilds: [{ unitApiName: "DA_Jinx19", items: [], games: 40000 }],
        stats: { games: 55000 },
        source: { clusterId: "1", updatedAt: "2026-12-10T00:00:00Z" }
      },
      {
        compId: "cluster:aurora_alistar",
        name: "高能 · 阿罗拉",
        patch: "current",
        units: [
          { apiName: "DA_Aurora19", name: "阿罗拉" },
          { apiName: "DA_Alistar19", name: "阿利斯塔" }
        ],
        traits: [],
        coreBuilds: [{ unitApiName: "DA_Aurora19", items: [], games: 9000 }],
        stats: { games: 12000 },
        source: { clusterId: "2", updatedAt: "2026-12-10T00:00:00Z" }
      }
    ],
    source: { updatedAt: "2026-12-10T00:00:00Z" },
    warnings: []
  };

  const resolved = resolveCompositionMention(rankings, {
    mention: "阿罗拉牛头这个阵容",
    catalog
  });
  assert.equal(resolved.resolution.status, "resolved");
  assert.equal(resolved.resolution.matchedBy, "multi_entity_intersection");
  assert.equal(resolved.results[0].compositionRef.compId, "cluster:aurora_alistar");
});

test("entity_catalog_query resolves 五杀转, 法穿棒, 三项, and 银織黎明 without ambiguity", () => {
  const catalog = createCatalog({
    units: [],
    traits: [],
    items: [
      { apiName: "DA_EmblemPentakill19", zhName: "五杀乐队纹章", category: "emblem", aliases: ["五杀乐队纹章"] },
      { apiName: "TFT_Item_StatikkShiv", zhName: "虚空之杖", category: "ordinary_completed", aliases: ["电刀", "法穿", "虚空之杖", "法穿棒"] },
      { apiName: "TFT4_Item_OrnnInfinityForce", zhName: "三相之力", category: "artifact", aliases: ["三相", "三相之力", "三项"] },
      { apiName: "TFT_Item_Artifact_SilvermereDawn", zhName: "秘银黎明", category: "artifact", aliases: ["密银黎明", "秘银黎明", "银织黎明"] }
    ]
  });
  const res = queryEntityCatalog({
    catalog,
    details: { items: new Map() },
    input: { entityType: "item", filters: { names: ["五杀转", "法穿棒", "三项", "银織黎明"] } }
  });
  assert.deepEqual(
    res.resolution.requests.map((r) => [r.status, r.candidates[0]?.apiName]),
    [
      ["resolved", "DA_EmblemPentakill19"],
      ["resolved", "TFT_Item_StatikkShiv"],
      ["resolved", "TFT4_Item_OrnnInfinityForce"],
      ["resolved", "TFT_Item_Artifact_SilvermereDawn"]
    ]
  );
});

test("patch_facts accepts hotfix letter suffixes like 19.1c and 18.3b without throwing TypeError", () => {
  const bundle = createTftToolHandlers({ seasonContext: { id: "set19-live", currentPatch: "19.1" } });
  const patchFacts = bundle.handlers?.patch_facts ?? bundle.patch_facts;
  const unindexed = patchFacts({ patch: "19.1c" });
  assert.equal(unindexed.status, "not_found");
  assert.equal(unindexed.patch, "19.1c");
  const indexedHotfix = patchFacts({ patch: "18.3b" });
  assert.equal(indexedHotfix.status, "found");
  assert.equal(indexedHotfix.patch, "18.3");
});

test("validateFinishAction accepts 0-100 scale trailing-zero percentages (13.00%) and contextual season version 19.1 while rejecting fake stats", () => {
  const ledger = new EvidenceLedger({
    now: () => Date.parse("2026-12-10T00:00:00Z"),
    validate: () => ({ valid: true, errors: [] })
  });
  const added = ledger.add({
    toolResult: {
      toolCallId: "tc-num",
      toolName: "emblem_rankings",
      value: {
        type: "emblem_rankings",
        rows: [{ item: { apiName: "DA_Emblem1", name: "主唱纹章" }, stats: { win: 13, games: 1500 } }],
        updatedAt: "2026-12-10T00:00:00Z"
      },
      metadata: { source: "metatft", updatedAt: "2026-12-10T00:00:00Z" }
    }
  });
  const okValidation = validateFinishAction({
    type: "finish",
    reasonCode: "sufficient_evidence",
    answer: "在当前19.1版本中，主唱纹章登顶率为 13.00%（样本 1500）。",
    evidenceIds: [added.entry.evidenceId]
  }, ledger, { seasonContextId: "set19-live" });
  assert.equal(okValidation.valid, true, JSON.stringify(okValidation.errors));

  const badValidation = validateFinishAction({
    type: "finish",
    reasonCode: "sufficient_evidence",
    answer: "主唱纹章前四率为 19.1%，登顶率为 14.00%。",
    evidenceIds: [added.entry.evidenceId]
  }, ledger, { seasonContextId: "set19-live" });
  assert.equal(badValidation.valid, false);
});

test("absent-season champion radiant query asking which champion does not trigger unnecessary_equipment_item_clarification", async () => {
  const runtime = createSmallWindowRuntime({
    cacheStore: new MemoryCacheStore(),
    reactDecisionProvider: async () => ({
      schemaVersion: "react-action.v1",
      type: "ask_user",
      question: "当前赛季未找到贾克斯，请问你想查询哪个英雄的光明装备？",
      missingFields: ["context"],
      reasonCode: "missing_context"
    })
  });
  const { statusCode, payload } = await handleReactChatRequest({
    input: "贾克斯的光明装备",
    seasonContextId: "set19-live",
    locale: "zh-CN"
  }, runtime);
  assert.equal(statusCode, 200);
  assert.equal(payload.status, "clarification_required");
  assert.notEqual(payload.terminationReason, "unnecessary_equipment_item_clarification");
});

test("Set 19 cross-client trait & emblem synonyms resolve 编舞者, 编舞者纹章, 迅疾鼓手, and 天才纹章 (TFT_Emblem_CHANGEME)", () => {
  assert.equal(classifyItemApiName("TFT_Emblem_CHANGEME"), "emblem");
  assert.equal(classifyItemApiName("TFT19_Heartsteel19_Selector1"), "consumable");
  assert.equal(classifyItemApiName("TFT19_Heartsteel19_Selector2"), "consumable");
  assert.equal(classifyItemApiName("TFT19_MundoUnique_Contract"), "consumable");

  const traits = buildTraitCatalogFromExplorerRows({
    data: [
      { traits: "DA_Choreographer19_2" },
      { traits: "DA_Swiftstriker19_2" },
      { traits: "DA_Prodigy19_2" }
    ]
  }, { includeSeeds: false });

  const itemLookupByApiName = new Map([
    ["DA_Choreographer19_Emblem", { apiName: "DA_Choreographer19_Emblem", name: "编舞师纹章" }],
    ["DA_Swiftstriker19_Emblem", { apiName: "DA_Swiftstriker19_Emblem", name: "迅击鼓手纹章" }],
    ["TFT_Emblem_CHANGEME", { apiName: "TFT_Emblem_CHANGEME", name: "天才纹章" }]
  ]);
  const items = buildItemCatalogFromItemsResponse({
    data: [
      { items: "DA_Choreographer19_Emblem" },
      { items: "DA_Swiftstriker19_Emblem" },
      { items: "TFT_Emblem_CHANGEME" }
    ]
  }, { itemLookupByApiName, includeSeeds: false });

  const catalog = createCatalog({ units: [], traits, items });

  const traitRes = queryEntityCatalog({
    catalog,
    details: { traits: new Map() },
    input: { entityType: "trait", filters: { names: ["编舞者", "迅疾鼓手", "鼓手", "天才"] } }
  });
  assert.deepEqual(
    traitRes.resolution.requests.map((r) => [r.status, r.candidates[0]?.apiName]),
    [
      ["resolved", "DA_Choreographer19"],
      ["resolved", "DA_Swiftstriker19"],
      ["resolved", "DA_Swiftstriker19"],
      ["resolved", "DA_Prodigy19"]
    ]
  );

  const itemRes = queryEntityCatalog({
    catalog,
    details: { items: new Map() },
    input: { entityType: "item", filters: { names: ["编舞者纹章", "编舞者转", "迅疾鼓手纹章", "天才纹章", "天才转"] } }
  });
  assert.deepEqual(
    itemRes.resolution.requests.map((r) => [r.status, r.candidates[0]?.apiName]),
    [
      ["resolved", "DA_Choreographer19_Emblem"],
      ["resolved", "DA_Choreographer19_Emblem"],
      ["resolved", "DA_Swiftstriker19_Emblem"],
      ["resolved", "TFT_Emblem_CHANGEME"],
      ["resolved", "TFT_Emblem_CHANGEME"]
    ]
  );

  const prodigyItem = catalog.itemByApiName.get("TFT_Emblem_CHANGEME");
  assert.equal(prodigyItem.category, "emblem");
  assert.equal(prodigyItem.obtainable, true);
});

test("broad composition overview mentions like 金铲铲热门阵容 and 赌狗阵容 normalize to unfiltered while preserving specific mentions", async () => {
  assert.equal(isBroadCompositionOverviewMention("金铲铲热门阵容"), true);
  assert.equal(isBroadCompositionOverviewMention("有什么赌狗阵容推荐"), true);
  assert.equal(isBroadCompositionOverviewMention("84阵容"), true);
  assert.equal(isBroadCompositionOverviewMention("热门制造者"), false);
  assert.equal(isBroadCompositionOverviewMention("编舞者阵容"), false);

  const traits = buildTraitCatalogFromExplorerRows({
    data: [{ traits: "DA_Choreographer19_4" }, { traits: "DA_Hitmaker19_2" }]
  }, { includeSeeds: false });
  const catalog = createCatalog({ units: [], traits, items: [] });

  const rankings = {
    candidates: [
      {
        compId: "cluster:choreo_ahri",
        name: "编舞师 · 阿狸",
        patch: "current",
        units: [{ apiName: "DA_19_Ahri", name: "阿狸" }],
        traits: [{ apiName: "DA_Choreographer19", filterId: "DA_Choreographer19_4", name: "编舞师", tier: 4 }],
        coreBuilds: [],
        stats: { games: 18000, avgPlacement: 3.85, top4Rate: 0.62, winRate: 0.17 },
        source: { clusterId: "1901", updatedAt: "2026-12-12T00:00:00Z" }
      },
      {
        compId: "cluster:hitmaker_jinx",
        name: "离子火花 · 金克丝",
        patch: "current",
        units: [{ apiName: "DA_Jinx19", name: "金克丝" }],
        traits: [{ apiName: "DA_Hitmaker19", filterId: "DA_Hitmaker19_2", name: "音乐制作人", tier: 2 }],
        coreBuilds: [],
        stats: { games: 24000, avgPlacement: 3.91, top4Rate: 0.6, winRate: 0.15 },
        source: { clusterId: "1902", updatedAt: "2026-12-12T00:00:00Z" }
      }
    ],
    source: { updatedAt: "2026-12-12T00:00:00Z" },
    warnings: []
  };

  const unfiltered = resolveCompositionMention(rankings, { mention: "金铲铲热门阵容", catalog });
  assert.equal(unfiltered.resolution.status, "unfiltered");
  assert.equal(unfiltered.results.length, 2);

  const clientPrefixedChoreo = resolveCompositionMention(rankings, { mention: "金铲铲之战编舞者阵容", catalog });
  assert.equal(clientPrefixedChoreo.resolution.status, "resolved");
  assert.equal(clientPrefixedChoreo.results[0].compositionRef.compId, "cluster:choreo_ahri");

  const hitmaker = resolveCompositionMention(rankings, { mention: "热门制造者", catalog });
  assert.equal(hitmaker.resolution.status, "resolved");
  assert.equal(hitmaker.results[0].compositionRef.compId, "cluster:hitmaker_jinx");

  let capturedRankingsInput = null;
  let step = 0;
  const runtime = createSmallWindowRuntime({
    cacheStore: new MemoryCacheStore(),
    reactToolHandlers: {
      comps_rankings: async (input) => {
        capturedRankingsInput = input;
        return unfiltered;
      }
    },
    reactDecisionProvider: async (req) => {
      step += 1;
      if (step === 1) {
        return {
          schemaVersion: "react-action.v1",
          type: "call_tool",
          tool: "comps_rankings",
          arguments: { mention: "金铲铲热门阵容" },
          purposeCode: "retrieve_current_statistics"
        };
      }
      const evId = req.state.evidence[0]?.evidenceId;
      return {
        schemaVersion: "react-action.v1",
        type: "finish",
        reasonCode: "sufficient_evidence",
        evidenceIds: [evId],
        answer: "当前热门阵容包括编舞师 · 阿狸（样本 18000）与离子火花 · 金克丝（样本 24000）。"
      };
    }
  });
  const chatRes = await handleReactChatRequest({
    input: "金铲铲热门阵容",
    seasonContextId: "set19-live",
    locale: "zh-CN"
  }, runtime);
  assert.equal(chatRes.statusCode, 200);
  assert.equal(chatRes.payload.status, "completed");
  assert.deepEqual(capturedRankingsInput, {});
});

test("createReactDecisionProvider normalizes inert sibling keys, finish message alias, non-enum finish reasonCode, and trailing JSON commas without burning a retry", async () => {
  let calls = 0;
  const provider = createReactDecisionProvider({
    endpoint: "https://example.test/chat/completions",
    model: "doubao-seed-2-0-mini-260428",
    fetchImpl: async () => {
      calls += 1;
      return {
        ok: true,
        json: async () => ({
          choices: [{
            message: {
              content: '```json\n{"action":"finish","tool":"","arguments":{},"missingFields":[],"message":"当前编舞师·阿狸胜率最高。","evidenceIds":"ev-1","reasonCode":"completed",}\n```'
            }
          }]
        })
      };
    }
  });
  const result = await provider({
    state: { question: "编舞者胜率最高的阵容是什么", transcript: [] },
    toolCatalog: [{ name: "comps_rankings", inputSchema: { type: "object" } }]
  });
  assert.equal(calls, 1);
  assert.deepEqual(result.action, {
    schemaVersion: "react-action.v1",
    type: "finish",
    answer: "当前编舞师·阿狸胜率最高。",
    evidenceIds: ["ev-1"],
    reasonCode: "sufficient_evidence"
  });
});

test("entity_catalog_query supports entityType=augment for official Set 19 augment lookup and partial evidence rendering", async () => {
  const augments = buildAugmentLookupDetails([
    {
      apiName: "DA_19_Augment_PyramidScheme",
      name: "金字塔骗局",
      en_name: "Pyramid Scheme",
      rarity: 2,
      desc: "立即获得 @Gold@ 金币；每次升级额外获得 @BonusGold@ 金币。",
      effects: { Gold: 12, BonusGold: 4 }
    },
    {
      apiName: "DA_19_Augment_Zhonyas",
      name: "金身",
      en_name: "What Doesn't Kill You",
      rarity: "Gold",
      desc: "获得 1 件中娅悖论。"
    }
  ]);
  const catalog = createCatalog({ units: [], traits: [], items: [] });
  const queried = queryEntityCatalog({
    catalog,
    details: { augments },
    input: { entityType: "augment", filters: { names: ["金字塔骗局", "金身海克斯"] } }
  });
  assert.equal(queried.total, 2);
  assert.deepEqual(
    queried.resolution.requests.map((r) => [r.status, r.candidates[0]?.apiName]),
    [
      ["resolved", "DA_19_Augment_PyramidScheme"],
      ["resolved", "DA_19_Augment_Zhonyas"]
    ]
  );
  const pyramid = queried.results.find((r) => r.apiName === "DA_19_Augment_PyramidScheme");
  assert.equal(pyramid.tierLabel, "黄金");
  assert.equal(pyramid.description, "立即获得 12 金币；每次升级额外获得 4 金币。");

  const ledger = new EvidenceLedger({
    now: () => Date.parse("2026-12-12T00:00:00Z"),
    validate: () => ({ valid: true, errors: [] })
  });
  const added = ledger.add({
    toolResult: {
      toolCallId: "tc-aug",
      toolName: "entity_catalog_query",
      value: queried,
      metadata: { source: "official_tft_catalog", updatedAt: queried.updatedAt }
    }
  });
  const partial = buildPartialEvidenceAnswer(ledger.snapshot().entries);
  assert.match(partial.answer, /金字塔骗局（黄金强化符文）：立即获得 12 金币/);
  assert.doesNotMatch(partial.answer, /缺少回答所需的详细资料/);

  const finishValidation = validateFinishAction({
    type: "finish",
    reasonCode: "sufficient_evidence",
    answer: "金字塔骗局是黄金强化符文：立即获得 12 金币，每次升级额外获得 4 金币。",
    evidenceIds: [added.entry.evidenceId]
  }, ledger, { seasonContextId: "set19-live" });
  assert.equal(finishValidation.valid, true, JSON.stringify(finishValidation.errors));
});

test("handleItemCatalogAuditRequest merges Set 19 lookup item details and marks warning-free remote+set_lookup as fresh", async () => {
  const freshNow = new Date().toISOString();
  const lookupPayload = {
    _metadata: { set: "TFTSet19", patch: "19.1", release: "19.1", generated: freshNow },
    units: [{ apiName: "DA_19_Ahri", name: "阿狸", cost: 4, shopUnit: true, traits: ["编舞师"] }],
    traits: [{ apiName: "DA_Choreographer19", name: "编舞师", desc: "获得法强", effects: [{ minUnits: 2, desc: "+20", style: 1 }] }],
    items: [
      { apiName: "TFT_Emblem_CHANGEME", name: "天才纹章", desc: "携带者获得天才羁绊。", composition: [] },
      { apiName: "DA_Artifact_SnipersFocus", name: "狙击手的专注", desc: "+2攻击距离，每格距离提供9%伤害增幅。", composition: [] }
    ]
  };

  const runtime = createSmallWindowRuntime({
    cacheStore: new MemoryCacheStore(),
    fetchItems: true,
    officialItemDetails: new Map(),
    catalogMetaTFTClient: {
      getItems: async () => ({ data: [{ items: "TFT_Emblem_CHANGEME" }, { items: "DA_Artifact_SnipersFocus" }] }),
      getUnitsUnique: async () => ({ data: [{ units_unique: "DA_19_Ahri-1", count: 100 }] }),
      getTraits: async () => ({ data: [{ traits: "DA_Choreographer19_2" }] })
    },
    compsClient: {
      getLatestClusterInfo: async () => ({}),
      getCompOptions: async () => ([]),
      getCompBuilds: async () => ([]),
      getSetLookup: async () => lookupPayload
    }
  });

  const audit = await handleItemCatalogAuditRequest(runtime, { seasonContextId: "set19-live" });
  assert.equal(audit.ok, true);
  assert.equal(audit.report.catalog.source, "remote+set_lookup");
  assert.equal(audit.report.catalog.status, "fresh");
  assert.equal(audit.summary.withIssues, 0, JSON.stringify(audit.report.records));
});

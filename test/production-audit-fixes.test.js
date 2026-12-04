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
import {
  createSmallWindowRuntime,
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

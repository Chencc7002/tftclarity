import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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
import { buildPatchDetailAnswer } from "../src/react/patch-summary-answer.js";
import { buildPartialEvidenceAnswer } from "../src/react/partial-evidence-answer.js";
import { EvidenceLedger } from "../src/react/evidence-ledger.js";
import {
  queryGameMechanicsTables,
  resolveRewardTableKey
} from "../src/data/metatft-tables.js";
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
import {
  buildAugmentLookupDetails,
  buildPbeLookupDetails
} from "../src/data/communitydragon-entity-details.js";
import { createStructuredToolDefinitions } from "../src/agent/tools/definitions.js";
import { evaluateModel } from "../scripts/benchmark-model-cost-quality.mjs";
import { createTftToolHandlers } from "../src/domain/tft/tool-handler-factory.js";
import { getPatchNoteTimeline } from "../src/app/small-window-ui/patch-notes.js";
import { buildOfficialPatchSemanticDocuments } from "../src/knowledge/official-patch-knowledge.js";
import { associateOfficialPatchChanges } from "../src/data/official-patch-evidence.js";
import { buildJevDimensionContext } from "../src/understanding/jev-intent-dimensions.js";
import {
  createSmallWindowRuntime,
  handleItemCatalogAuditRequest,
  handleReactChatRequest,
  handleRecommendRequest
} from "../src/app/small-window-server.js";
import {
  attachSessionEvidenceSnapshotHashes,
  isSessionEvidenceProvenanceFollowUp,
  loadSessionEvidenceCarryover
} from "../src/app/unit-follow-up.js";
import { createChatSemanticTaskProvider } from "../src/llm/chat-semantic-task-provider.js";

test("single patch stat answers bind both values to one cited change, with shadow and off controls", async () => {
  const examples = [
    ["19.2更新公告中阿萝拉闪烁距离从几格改为几格？请只查官方公告。", "6格调整为4格", "10 → 4"],
    ["19.2更新公告里纳什之牙攻速从多少改到多少？", "30% → 45%", "10% → 15%"],
    ["19.1热补丁阿狸的狐火伤害怎么调整的？", "28/42 AP → 27/40 AP", "28/42 AP → 27/40 AP"]
  ];
  for (const [input, answer, expected] of examples) {
    for (const mode of ["shadow", "enforce", "off"]) {
      const events = [];
      const runtime = createSmallWindowRuntime({
        cacheStore: new MemoryCacheStore(), patchDetailMode: mode,
        reactDecisionProvider: async ({ state }) => {
          const entry = state.evidence.find(e => e.toolName === "patch_facts");
          return entry ? {
            schemaVersion: "react-action.v1", type: "finish", answer,
            reasonCode: "sufficient_evidence", evidenceIds: [entry.evidenceId]
          } : {
            schemaVersion: "react-action.v1", type: "call_tool", tool: "patch_facts",
            arguments: { patch: input.slice(0, 4), locale: "zh-CN" }, purposeCode: "retrieve_supporting_knowledge"
          };
        }
      });
      const { payload } = await handleReactChatRequest({
        input, locale: "zh-CN", seasonContextId: "set19-live", startNewTask: true
      }, runtime, { onProgress: e => events.push(e) });
      const observed = events.find(e => e.type === "patch_detail_observed");
      assert.equal(observed?.data.eligible, mode === "off" ? undefined : true, input);
      assert.equal(payload.safetyMetrics.actualToolCalls, 1);
      if (mode === "enforce") {
        assert.equal(payload.answerOrigin, "system_patch_detail");
        assert.equal(payload.modelConclusion, null);
        assert.ok(payload.answer.includes(expected), payload.answer);
        assert.equal(payload.evidenceIds[0], payload.evidence[0].evidenceId);
      } else assert.equal(payload.answer, answer);
    }
  }
});

test("patch detail excludes ambiguous, historical, mismatched and compound requests", () => {
  const value = createTftToolHandlers().handlers.patch_facts({ patch: "19.2" });
  const entry = { value, toolName: "patch_facts", evidenceId: "id" };
  const match = (input, row = entry) => buildPatchDetailAnswer({
    request: { input }, action: { reasonCode: "sufficient_evidence", evidenceIds: ["id"] },
    ledger: { get: () => row }, locale: "zh-CN"
  });
  const input = "19.2纳什之牙攻速改为多少？";
  assert.ok(match(input));
  for (const question of ["19.2c纳什之牙攻速改为多少？", "19.1纳什之牙攻速改为多少？",
    "19.2纳什之牙攻速改为多少？适合谁？", "19.2纳什之牙护甲改为多少？", "纳什之牙攻速改为多少？"]) {
    assert.equal(match(question), null);
  }
  assert.equal(match(input, { ...entry, temporalStatus: "historical" }), null);
  assert.equal(match(input, { ...entry, value: { ...value, revisions: [...value.revisions, ...value.revisions] } }), null);
});

test("Set 19 announcement, default patch tool and semantic sections agree on effective changes", () => {
  const seasonContext = createSeasonContextService().resolveForQuery("set19-live");
  const { patch_facts: facts } = createTftToolHandlers({ seasonContext }).handlers;
  const timeline = getPatchNoteTimeline(seasonContext.theme.patchNoteVersion);
  assert.equal(facts({}).patch, timeline.version);
  assert.deepEqual(timeline.history.map(row => row.publishedAt),
    ["2026-12-03", "2026-12-04", "2026-12-10", "2026-12-16"]);
  for (const [patch, count] of [["19.1", 75], ["19.2", 92]]) {
    const records = facts({ patch }).revisions.flatMap(row => row.changes);
    const sections = buildOfficialPatchSemanticDocuments({ seasonContextId: seasonContext.id, versions: [patch] })
      .filter(doc => doc.id.includes(":section:"));
    assert.equal(records.length, count);
    assert.ok(sections.every(doc => doc.content.length <= 800 && doc.patch === patch));
    const ids = sections.flatMap(doc => doc.metadata.rawData.changes.map(row => row.id));
    assert.equal(new Set(ids).size, count);
    assert.deepEqual(ids.sort(), records.map(row => row.id).sort());
  }
  const release = facts({}).revisions[0];
  assert.match(release.summary, /未生效/);
  assert.ok(!release.changes.some(row => /心之钢|冲进舞池|扑击|凯尔/.test(row.label)));
  const thresh = associateOfficialPatchChanges({ units: ["DA_Thresh19"] }, timeline.version);
  assert.deepEqual(thresh.map(c => [c.direction, c.before, c.after]), [
    ["buff", "320/440 AP", "340/475 AP"], ["nerf", "2000 AP", "1500 AP"]
  ]);
  assert.equal(associateOfficialPatchChanges({ units: ["DA_Akali_TrueDamage19"] }, timeline.version).length, 0);
  assert.equal(associateOfficialPatchChanges({ units: ["DA_AkaliKDA19"] }, timeline.version).length, 1);
});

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

test("createReactDecisionProvider normalizes omitted action type, unknown finish reasonCode, and extra commentary keys without failing", async () => {
  let calls = 0;
  const provider = createReactDecisionProvider({
    endpoint: "https://example.test/chat/completions",
    model: "doubao-seed-2-0-mini-260428",
    fetchImpl: async () => {
      calls += 1;
      const rawContent = calls === 1
        ? JSON.stringify({
          answer: "本站固定提供《云顶之弈》当前赛季数据与运营分析，可直接提问你的具体连败或阵容问题。",
          reasonCode: "missing_context",
          confidence: 0.92,
          notes: "short bare client reply"
        })
        : JSON.stringify({
          tool_name: "comps_rankings",
          params: {},
          confidence: 0.88
        });
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: rawContent } }]
        })
      };
    }
  });

  const first = await provider({
    state: { question: "金铲铲", transcript: [] },
    toolCatalog: [{ name: "comps_rankings", inputSchema: { type: "object" } }]
  });
  assert.equal(calls, 1);
  assert.deepEqual(first.action, {
    schemaVersion: "react-action.v1",
    type: "finish",
    answer: "本站固定提供《云顶之弈》当前赛季数据与运营分析，可直接提问你的具体连败或阵容问题。",
    evidenceIds: [],
    reasonCode: "direct_answer"
  });

  const second = await provider({
    state: { question: "当前热门阵容", transcript: [] },
    toolCatalog: [{ name: "comps_rankings", inputSchema: { type: "object" } }]
  });
  assert.equal(calls, 2);
  assert.deepEqual(second.action, {
    schemaVersion: "react-action.v1",
    type: "call_tool",
    tool: "comps_rankings",
    arguments: {},
    purposeCode: "other"
  });
});

test("ReactLoop rejects client-distinction ask_user (云顶 vs 金铲铲) and repairs under unified PC TFT season", async () => {
  const freshNow = new Date().toISOString();
  let step = 0;
  const rejectedCodes = [];
  const runtime = createSmallWindowRuntime({
    cacheStore: new MemoryCacheStore(),
    fetchMetaTftTables: async () => ({
      payload: {
        _metadata: { set: "TFTSet19", patch: "19.1", generated: freshNow },
        expPerLevel: { ExpBreakpoints: [[3, 2], [4, 6], [5, 10], [6, 20], [7, 36], [8, 48]] }
      },
      url: "https://data.metatft.com/lookups/latest_TFTSet19_tables.json",
      fetchedAt: freshNow,
      updatedAt: freshNow
    }),
    reactDecisionProvider: async ({ state }) => {
      step += 1;
      if (step === 1) {
        return {
          schemaVersion: "react-action.v1",
          type: "ask_user",
          question: "请问你玩的是《云顶之弈》还是《金铲铲之战》？",
          missingFields: ["client"],
          reasonCode: "missing_context"
        };
      }
      if (step === 2) {
        return {
          schemaVersion: "react-action.v1",
          type: "call_tool",
          tool: "game_mechanics_tables",
          arguments: { category: "level_xp" },
          purposeCode: "retrieve_current_statistics"
        };
      }
      return {
        schemaVersion: "react-action.v1",
        type: "finish",
        answer: "当前赛季 3 级升 4 级需 6 点经验；前期走出连败时通常不主动买经验拉 4，优先存 10/20 金币吃利息与连败经济。",
        evidenceIds: [state.evidence[0].evidenceId],
        reasonCode: "sufficient_evidence",
        narrative: null
      };
    }
  });

  const { payload } = await handleReactChatRequest({
    input: "我前期经常走出连败",
    seasonContextId: "set19-live",
    locale: "zh-CN"
  }, runtime, {
    onProgress: (event) => {
      if (event.type === "decision_rejected") rejectedCodes.push(event.data?.code);
    }
  });
  assert.ok(rejectedCodes.includes("unnecessary_season_clarification"), JSON.stringify(rejectedCodes));
  assert.equal(payload.status, "completed", JSON.stringify(payload));
  assert.match(payload.answer, /6 点经验/);
});

test("ReactLoop blocks premature portal/城邦 narrowing ask_user and repeated ask_user on 结合每个城邦来分析", async () => {
  const freshNow = new Date().toISOString();
  let step = 0;
  const rejectedCodes = [];
  const tablesPayload = {
    _metadata: { set: "TFTSet19", patch: "19.1", generated: freshNow },
    encounterPool: {
      rounds: ["1-1"],
      entries: {
        DA_19_GoldenGala: { apiName: "DA_19_GoldenGala", championHint: "DA_Mel19", pickCount: 1 }
      }
    }
  };
  const runtime = createSmallWindowRuntime({
    cacheStore: new MemoryCacheStore(),
    reactToolHandlers: {
      game_mechanics_tables: async (input) => queryGameMechanicsTables(tablesPayload, input, {
        sourceUrl: "https://data.metatft.com/lookups/latest_TFTSet19_tables.json",
        updatedAt: freshNow
      }),
      comps_rankings: async () => ({
        type: "comp_rankings",
        source: "metatft",
        updatedAt: freshNow,
        resolution: { status: "unfiltered" },
        results: [{
          compId: "cluster:1901",
          compositionRef: { compId: "cluster:1901", name: "编舞师 · 阿狸" },
          stats: { games: 18000, avgPlacement: 3.85, top4Rate: 0.62, winRate: 0.17 }
        }]
      })
    },
    reactDecisionProvider: async ({ state }) => {
      step += 1;
      if (step === 1) {
        return {
          schemaVersion: "react-action.v1",
          type: "ask_user",
          question: "请问你遇到的是哪一个城邦/开局奇遇？",
          missingFields: ["encounter"],
          reasonCode: "missing_context"
        };
      }
      if (step === 2) {
        return {
          schemaVersion: "react-action.v1",
          type: "call_tool",
          tool: "game_mechanics_tables",
          arguments: { category: "encounters" },
          purposeCode: "retrieve_current_statistics"
        };
      }
      if (step === 3) {
        return {
          schemaVersion: "react-action.v1",
          type: "call_tool",
          tool: "comps_rankings",
          arguments: {},
          purposeCode: "retrieve_current_statistics"
        };
      }
      return {
        schemaVersion: "react-action.v1",
        type: "finish",
        answer: "当前赛季开局奇遇（玩家常称城邦）可按经济/高上限等类型匹配阵容，例如编舞师 · 阿狸（样本 18000，平均名次 3.85）。",
        evidenceIds: state.evidence.map((e) => e.evidenceId),
        reasonCode: "sufficient_evidence",
        narrative: null
      };
    }
  });

  const firstTurn = await handleReactChatRequest({
    input: "不同城邦开局 适合什么阵容",
    seasonContextId: "set19-live",
    locale: "zh-CN"
  }, runtime, {
    onProgress: (event) => {
      if (event.type === "decision_rejected") rejectedCodes.push(event.data?.code);
    }
  });
  assert.ok(rejectedCodes.includes("unnecessary_gameplay_narrowing"), JSON.stringify(rejectedCodes));
  assert.equal(firstTurn.payload.status, "completed", JSON.stringify(firstTurn.payload));

  // Verify second-turn "结合每个城邦来分析" after a prior ask_user also triggers clarification_loop_blocked
  const loopCodes = [];
  let loopStep = 0;
  const loopRuntime = createSmallWindowRuntime({
    cacheStore: new MemoryCacheStore(),
    reactToolHandlers: {
      comps_rankings: async () => ({
        type: "comp_rankings",
        source: "metatft",
        updatedAt: freshNow,
        resolution: { status: "unfiltered" },
        results: [{
          compId: "cluster:1901",
          compositionRef: { compId: "cluster:1901", name: "编舞师 · 阿狸" },
          stats: { games: 18000, avgPlacement: 3.85, top4Rate: 0.62, winRate: 0.17 }
        }]
      })
    },
    reactDecisionProvider: async ({ state }) => {
      loopStep += 1;
      if (loopStep === 1) {
        return {
          schemaVersion: "react-action.v1",
          type: "ask_user",
          question: "你想了解哪一种类型的城邦开局？",
          missingFields: ["portal_type"],
          reasonCode: "missing_context"
        };
      }
      if (loopStep === 2) {
        return {
          schemaVersion: "react-action.v1",
          type: "call_tool",
          tool: "comps_rankings",
          arguments: {},
          purposeCode: "retrieve_current_statistics"
        };
      }
      return {
        schemaVersion: "react-action.v1",
        type: "finish",
        answer: "结合当前热门阵容，编舞师 · 阿狸（平均名次 3.85）适合经济与法系装备类开局奇遇。",
        evidenceIds: [state.evidence[0].evidenceId],
        reasonCode: "sufficient_evidence"
      };
    }
  });
  const secondTurn = await handleReactChatRequest({
    input: "云顶之弈的城邦 你要结合每个城邦 来分析",
    seasonContextId: "set19-live",
    locale: "zh-CN",
    messages: [
      { role: "user", content: "不同城邦开局 适合什么阵容" },
      { role: "assistant", content: "请问你具体想了解哪个城邦开局适合的阵容？" }
    ]
  }, loopRuntime, {
    onProgress: (event) => {
      if (event.type === "decision_rejected") loopCodes.push(event.data?.code);
    }
  });
  assert.ok(loopCodes.includes("clarification_loop_blocked"), JSON.stringify(loopCodes));
  assert.equal(secondTurn.payload.status, "completed", JSON.stringify(secondTurn.payload));
});

test("multi-augment opening comp choice, colloquial 那我玩天使, crest/crown augment synonyms, and TFT domain anchors work cleanly", async () => {
  const augments = buildAugmentLookupDetails([
    { apiName: "DA_19_Augment_ChoreographerCrest", name: "编舞师之徽", rarity: 2, desc: "获得 1 个编舞师纹章。" },
    { apiName: "DA_19_Augment_ProdigyCrown", name: "天才之冕", rarity: 3, desc: "获得 1 个天才纹章。" },
    { apiName: "DA_19_Augment_JazzCrest", name: "爵士乐之徽", rarity: 2, desc: "获得 1 个爵士乐纹章。" }
  ]);
  const catalog = createCatalog({ units: [], traits: [], items: [] });
  const crestRes = queryEntityCatalog({
    catalog,
    details: { augments },
    input: { entityType: "augment", filters: { names: ["编舞者之徽", "神童之冕", "爵士徽"] } }
  });
  assert.deepEqual(
    crestRes.resolution.requests.map((r) => [r.status, r.candidates[0]?.apiName]),
    [
      ["resolved", "DA_19_Augment_ChoreographerCrest"],
      ["resolved", "DA_19_Augment_ProdigyCrown"],
      ["resolved", "DA_19_Augment_JazzCrest"]
    ]
  );

  // Domain anchors for Jev dimensions
  assert.equal(buildJevDimensionContext({ input: "我前期经常走出连败" }).domain, "tft");
  assert.equal(buildJevDimensionContext({ input: "比如2-1要不要拉4" }).domain, "tft");
  assert.equal(buildJevDimensionContext({ input: "不同城邦开局 适合什么阵容" }).domain, "tft");
  assert.equal(buildJevDimensionContext({ input: "最新手机的数据怎么样" }).domain, "unknown");

  // Multi-augment opening comp choice & colloquial "那我玩天使" block lazy narrowing ask_user
  const freshNow = new Date().toISOString();
  for (const [userInput, lazyQuestion] of [
    ["开局爵士乐，摇滚恶魔，天才三个符文，选什么阵容", "请问你当前场上有哪几张低费打工牌？"],
    ["那我玩天使", "请问你想了解凯尔（天使）的出装推荐还是阵容搭配？"]
  ]) {
    let step = 0;
    const rejected = [];
    const runtime = createSmallWindowRuntime({
      cacheStore: new MemoryCacheStore(),
      reactToolHandlers: {
        comps_rankings: async () => ({
          type: "comp_rankings",
          source: "metatft",
          updatedAt: freshNow,
          resolution: { status: "unfiltered" },
          results: [{
            compId: "cluster:1905",
            compositionRef: { compId: "cluster:1905", name: "五杀乐队 · 凯尔" },
            stats: { games: 15200, avgPlacement: 3.92, top4Rate: 0.6, winRate: 0.16 }
          }]
        })
      },
      reactDecisionProvider: async ({ state }) => {
        step += 1;
        if (step === 1) {
          return {
            schemaVersion: "react-action.v1",
            type: "ask_user",
            question: lazyQuestion,
            missingFields: ["subtopic"],
            reasonCode: "missing_context"
          };
        }
        if (step === 2) {
          return {
            schemaVersion: "react-action.v1",
            type: "call_tool",
            tool: "comps_rankings",
            arguments: {},
            purposeCode: "retrieve_current_statistics"
          };
        }
        return {
          schemaVersion: "react-action.v1",
          type: "finish",
          answer: "推荐五杀乐队 · 凯尔（样本 15200，平均名次 3.92，前四率 60%）。",
          evidenceIds: [state.evidence[0].evidenceId],
          reasonCode: "sufficient_evidence"
        };
      }
    });
    const res = await handleReactChatRequest({
      input: userInput,
      seasonContextId: "set19-live",
      locale: "zh-CN"
    }, runtime, {
      onProgress: (event) => {
        if (event.type === "decision_rejected") rejected.push(event.data?.code);
      }
    });
    assert.ok(rejected.includes("unnecessary_gameplay_narrowing"), `${userInput}: ${JSON.stringify(rejected)}`);
    assert.equal(res.payload.status, "completed", `${userInput}: ${JSON.stringify(res.payload)}`);
  }
});

test("resolveCompositionMention prefers multi-entity intersection over partial short identity on 阿狸锤石阵容 and 3-entity mentions", () => {
  const catalog = createCatalog({
    units: [
      { apiName: "TFT19_Ahri", zhName: "阿狸", aliases: ["阿狸"] },
      { apiName: "TFT19_Thresh", zhName: "锤石", aliases: ["锤石"] },
      { apiName: "TFT19_Syndra", zhName: "辛德拉", aliases: ["辛德拉"] },
      { apiName: "TFT19_Bard", zhName: "巴德", aliases: ["巴德"] }
    ],
    traits: [
      { apiName: "DA_Maestro19", filterId: "DA_Maestro19_1", zhName: "古典乐", aliases: ["古典乐"] }
    ],
    items: []
  });

  const twoUnitRankings = {
    candidates: [
      {
        compId: "cluster:only_ahri",
        name: "阿狸",
        patch: "current",
        units: [{ apiName: "TFT19_Ahri", name: "阿狸" }],
        traits: [],
        coreBuilds: [{ unitApiName: "TFT19_Ahri", items: [], games: 1200 }],
        stats: { games: 1200 },
        source: { clusterId: "1", updatedAt: "2026-12-15T00:00:00Z" }
      },
      {
        compId: "cluster:ahri_thresh",
        name: "法师 · 辛德拉",
        patch: "current",
        units: [
          { apiName: "TFT19_Ahri", name: "阿狸" },
          { apiName: "TFT19_Thresh", name: "锤石" },
          { apiName: "TFT19_Syndra", name: "辛德拉" }
        ],
        traits: [],
        coreBuilds: [{ unitApiName: "TFT19_Syndra", items: [], games: 2400 }],
        stats: { games: 2400 },
        source: { clusterId: "2", updatedAt: "2026-12-15T00:00:00Z" }
      }
    ],
    source: { updatedAt: "2026-12-15T00:00:00Z" },
    warnings: []
  };

  const twoUnitRes = resolveCompositionMention(twoUnitRankings, {
    mention: "阿狸锤石阵容",
    catalog
  });
  assert.equal(twoUnitRes.resolution.status, "resolved");
  assert.equal(twoUnitRes.resolution.matchedBy, "multi_entity_intersection");
  assert.equal(twoUnitRes.results[0].compositionRef.compId, "cluster:ahri_thresh");

  const threeEntityRankings = {
    candidates: [
      {
        compId: "cluster:maestro_thresh_only",
        name: "古典乐 · 锤石",
        patch: "current",
        units: [{ apiName: "TFT19_Thresh", name: "锤石" }],
        traits: [{ apiName: "DA_Maestro19", filterId: "DA_Maestro19_1", name: "古典乐", tier: 1 }],
        coreBuilds: [{ unitApiName: "TFT19_Thresh", items: [], games: 5000 }],
        stats: { games: 5000 },
        source: { clusterId: "3", updatedAt: "2026-12-15T00:00:00Z" }
      },
      {
        compId: "cluster:maestro_thresh_bard",
        name: "古典乐 · 锤石",
        patch: "current",
        units: [
          { apiName: "TFT19_Thresh", name: "锤石" },
          { apiName: "TFT19_Bard", name: "巴德" }
        ],
        traits: [{ apiName: "DA_Maestro19", filterId: "DA_Maestro19_1", name: "古典乐", tier: 1 }],
        coreBuilds: [{ unitApiName: "TFT19_Thresh", items: [], games: 4000 }],
        stats: { games: 4000 },
        source: { clusterId: "4", updatedAt: "2026-12-15T00:00:00Z" }
      }
    ],
    source: { updatedAt: "2026-12-15T00:00:00Z" },
    warnings: []
  };

  const threeEntityRes = resolveCompositionMention(threeEntityRankings, {
    mention: "古典乐锤石巴德阵容",
    catalog
  });
  assert.equal(threeEntityRes.resolution.status, "resolved");
  assert.equal(threeEntityRes.resolution.matchedBy, "multi_entity_intersection");
  assert.equal(threeEntityRes.results[0].compositionRef.compId, "cluster:maestro_thresh_bard");
});

test("ReactLoop allows legitimate clarification after resolved prior clarifications while still blocking unresolved degraded loops", async () => {
  const runtime = createSmallWindowRuntime({
    cacheStore: new MemoryCacheStore(),
    reactToolHandlers: {
      comps_rankings: async () => ({
        type: "comp_rankings",
        source: "metatft",
        updatedAt: "2026-12-15T00:00:00Z",
        resolution: { status: "unfiltered" },
        results: []
      })
    },
    reactDecisionProvider: async () => ({
      schemaVersion: "react-action.v1",
      type: "ask_user",
      question: "请问你想把哪套阵容里的哪张棋子替换掉？",
      missingFields: ["composition", "target_unit"],
      reasonCode: "missing_context"
    })
  });

  const resolvedHistoryRes = await handleReactChatRequest({
    input: "如果换一张卡会掉羁绊吗？",
    seasonContextId: "set19-live",
    locale: "zh-CN",
    messages: [
      { role: "user", content: "阿卡丽出装" },
      { role: "assistant", content: "请问你指的是哪一个形态？", status: "clarification_required" },
      { role: "user", content: "物理形态" },
      { role: "assistant", content: "物理阿卡丽推荐饮血、泰坦、血手。", status: "completed" },
      { role: "user", content: "天使怎么玩" },
      { role: "assistant", content: "请问你想看哪套天使阵容？", status: "clarification_required" },
      { role: "user", content: "迅击鼓手" },
      { role: "assistant", content: "迅击鼓手凯尔核心装备为羊刀、科技枪。", status: "completed" }
    ]
  }, runtime);
  assert.equal(resolvedHistoryRes.payload.status, "clarification_required");
  assert.equal(resolvedHistoryRes.payload.terminationReason, "ask_user");

  const unresolvedDegradedRes = await handleReactChatRequest({
    input: "还是没懂怎么换",
    seasonContextId: "set19-live",
    locale: "zh-CN",
    messages: [
      { role: "user", content: "怎么换卡" },
      { role: "assistant", content: "请问你想替换哪张棋子？", status: "clarification_required" },
      { role: "user", content: "前排" },
      { role: "assistant", content: "不再继续追问。当前数据工具暂未直接覆盖该细分问题。", status: "completed_with_warning" },
      { role: "user", content: "再说说" },
      { role: "assistant", content: "请问你想看哪套阵容的前排替换？", status: "clarification_required" }
    ]
  }, runtime);
  assert.equal(unresolvedDegradedRes.payload.terminationReason, "clarification_loop_blocked");
});

test("buildPbeLookupDetails keeps live channel available when upstream metadata.patch is pbe while recording diagnostic mismatch", () => {
  const samplePayload = (patch, release) => ({
    _metadata: {
      set: "TFTSet19",
      patch,
      release,
      generated: "2026-12-01T09:41:07.660Z"
    },
    units: [{ apiName: "DA_Jhin19", name: "烬", shopUnit: true, cost: 4 }],
    traits: [{ apiName: "DA_Maestro19", name: "古典乐", effects: [] }],
    items: [{ apiName: "TFT_Item_InfinityEdge", name: "无尽之刃", composition: [] }]
  });

  const liveWithPbeMeta = buildPbeLookupDetails(
    samplePayload("pbe", "rls-19.1.0.6056524.Set19.Shipping.pbe"),
    { tftSet: "TFTSet19", locale: "zh_cn", channel: "latest" }
  );
  assert.equal(liveWithPbeMeta.units.size, 1);
  assert.equal(liveWithPbeMeta.meta.channel, "latest");
  assert.equal(liveWithPbeMeta.meta.upstreamPatch, "pbe");
  assert.equal(liveWithPbeMeta.meta.upstreamPatchMismatch, true);
  assert.deepEqual(liveWithPbeMeta.warnings, ["lookup_upstream_pbe_metadata_on_live_channel"]);

  const liveWithCleanMeta = buildPbeLookupDetails(
    samplePayload("19.1", "rls-19.1.0.Set19.Shipping.live"),
    { tftSet: "TFTSet19", locale: "zh_cn", channel: "latest" }
  );
  assert.equal(liveWithCleanMeta.meta.upstreamPatch, "19.1");
  assert.equal(liveWithCleanMeta.meta.upstreamPatchMismatch, undefined);
  assert.deepEqual(liveWithCleanMeta.warnings, []);
});

test("benchmark-model-cost-quality defaults to set19-live, passes mock grounded finish, and counts retry tokens", async () => {
  const toolCatalog = createStructuredToolDefinitions().map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema
  }));

  const dryRun = await evaluateModel("qwen3.7-flash", {
    live: false,
    endpoint: "https://mock.local/v1",
    apiKey: "",
    toolCatalog
  });
  assert.equal(dryRun.validRatePct, 100);
  assert.equal(dryRun.toolMatchPct, 100, JSON.stringify(dryRun.mismatches));
  assert.equal(dryRun.groundedFinishPct, 100, JSON.stringify(dryRun.mismatches));

  let calls = 0;
  const observedSeasons = new Set();
  const retriedRun = await evaluateModel("qwen3.7-flash", {
    live: false,
    endpoint: "https://mock.local/v1",
    apiKey: "",
    toolCatalog,
    fetchImpl: async (_url, init) => {
      calls += 1;
      const body = JSON.parse(init.body);
      const firstUser = body.messages.find((m) => m.role === "user")?.content ?? "{}";
      const parsedFirst = JSON.parse(firstUser);
      if (parsedFirst?.seasonContextId) observedSeasons.add(parsedFirst.seasonContextId);
      const isRetryTrigger = calls % 2 === 1;
      return {
        ok: true,
        async json() {
          return {
            choices: [{
              message: {
                content: isRetryTrigger
                  ? "{ malformed json"
                  : JSON.stringify({
                      schemaVersion: "react-action.v1",
                      type: "finish",
                      answer: "ok",
                      evidenceIds: [],
                      reasonCode: "direct_answer",
                      narrative: null
                    })
              }
            }],
            usage: {
              prompt_tokens: 1000,
              prompt_cache_hit_tokens: 0,
              prompt_cache_miss_tokens: 1000,
              completion_tokens: 20
            }
          };
        }
      };
    }
  });
  assert.deepEqual([...observedSeasons], ["set19-live"]);
  assert.equal(calls, 24);
  assert.equal(retriedRun.retries, 12);
  assert.equal(retriedRun.tokens.uncached, 24000);
  assert.equal(retriedRun.tokens.output, 480);
});

test("quickTask never invokes llmControlledPlanner or turnDeltaProvider on cold cache misses", async () => {
  let llmPlannerCalls = 0;
  let turnDeltaCalls = 0;
  let observedOptions = null;

  const fakeLlmPlanner = async () => {
    llmPlannerCalls += 1;
    throw new Error("quickTask must not invoke LLM controlledPlanner");
  };
  fakeLlmPlanner.plannerKind = "llm";
  fakeLlmPlanner.model = "test-llm-planner";

  const deterministicFallback = async () => null;
  deterministicFallback.plannerKind = "deterministic";

  const runtime = createSmallWindowRuntime({
    cacheStore: new MemoryCacheStore(),
    catalog: createCatalog(),
    fetchItems: false,
    controlledPlanner: fakeLlmPlanner,
    controlledPlannerFallback: deterministicFallback,
    turnDeltaProvider: async () => {
      turnDeltaCalls += 1;
      throw new Error("quickTask must not invoke turnDeltaProvider");
    },
    recommendForInputImpl: async (_input, options) => {
      observedOptions = options;
      return {
        type: "comp_rankings",
        query: { intent: "comp_rankings", days: 3, patch: "current", queue: "1100" },
        rankings: { overall: [] },
        text: "热门阵容排行",
        source: { provider: "MetaTFT", updatedAt: new Date().toISOString() },
        cache: { query: { hit: false } }
      };
    }
  });

  const { statusCode, payload } = await handleRecommendRequest({
    input: "当前热门阵容",
    seasonContextId: "set19-live",
    deferConclusion: true,
    quickTask: {
      schemaVersion: "quick-task.v1",
      requestId: "qt-det-planner-1",
      id: "comp-rankings",
      operation: "comp_rankings",
      arguments: {}
    }
  }, runtime);

  assert.equal(statusCode, 200);
  assert.equal(llmPlannerCalls, 0);
  assert.equal(turnDeltaCalls, 0);
  assert.equal(observedOptions.controlledPlanner, deterministicFallback);
  assert.equal(observedOptions.controlledPlannerFallback, null);
  assert.equal(observedOptions.turnDeltaProvider, null);
  assert.equal(payload.meta?.llmUsed, false);
});

test("createReactDecisionProvider enforces base timeout on step 1 and synthesisTimeoutMs after tool evidence, and bare client ping short-circuits", async () => {
  const delayedProvider = createReactDecisionProvider({
    endpoint: "https://mock.local/v1/chat/completions",
    model: "doubao-seed-2-0-mini",
    timeoutMs: 35,
    synthesisTimeoutMs: 220,
    fetchImpl: (_url, init) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        resolve({
          ok: true,
          async json() {
            return {
              choices: [{
                message: {
                  content: JSON.stringify({
                    schemaVersion: "react-action.v1",
                    type: "finish",
                    answer: "综合阵容推荐如下。",
                    evidenceIds: ["ev_1"],
                    reasonCode: "sufficient_evidence",
                    narrative: null
                  })
                }
              }],
              usage: { prompt_tokens: 9000, completion_tokens: 120 }
            };
          }
        });
      }, 80);
      init.signal?.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(Object.assign(new Error("Aborted"), { name: "AbortError" }));
      }, { once: true });
    })
  });

  await assert.rejects(
    () => delayedProvider({
      question: "热门阵容",
      seasonContextId: "set19-live",
      toolCatalog: [],
      state: { observations: [], evidence: [] }
    }),
    /timed out after 35ms/u
  );

  const step2Result = await delayedProvider({
    question: "热门阵容",
    seasonContextId: "set19-live",
    toolCatalog: [],
    state: {
      observations: [{ type: "tool_result", tool: "comps_rankings", evidenceId: "ev_1" }],
      evidence: [{ evidenceId: "ev_1", temporalStatus: "current" }]
    }
  });
  assert.equal(step2Result.action.type, "finish");
  assert.equal(step2Result.action.reasonCode, "sufficient_evidence");

  let llmCalls = 0;
  const runtime = createSmallWindowRuntime({
    cacheStore: new MemoryCacheStore(),
    reactDecisionProvider: async () => {
      llmCalls += 1;
      throw new Error("bare client ping must not invoke LLM");
    }
  });
  const bareRes = await handleReactChatRequest({
    input: "金铲铲",
    seasonContextId: "set19-live",
    locale: "zh-CN"
  }, runtime);
  assert.equal(bareRes.statusCode, 200);
  assert.equal(llmCalls, 0);
  assert.equal(bareRes.payload.status, "completed");
  assert.equal(bareRes.payload.answerOrigin, "system_greeting");
});

test("compactEvidenceValueForModel compacts game_mechanics_tables encounters while preserving source object and reward table lists", () => {
  const rawEncounters = {
    schemaVersion: "metatft-tables.v1",
    type: "game_mechanics_tables",
    category: "encounters",
    scope: { seasonContextId: "set19-live", tftSet: "TFTSet19", locale: "zh-CN" },
    source: {
      provider: "MetaTFT",
      sourceType: "metatft_tables",
      sourceId: "https://data.metatft.com/lookups/TFTSet19_latest_tables.json",
      updatedAt: "2026-12-15T00:00:00.000Z"
    },
    updatedAt: "2026-12-15T00:00:00.000Z",
    encounters: {
      rounds: ["1-1"],
      count: 1,
      encounters: [{
        apiName: "DA_Encounter_Prismatic",
        name: "棱彩交响",
        enName: "Prismatic Symphony",
        description: "<br>本局所有强化符文均变为<b>棱彩阶</b>，适合高上限九五与多核羁绊体系。" + "额外背景描述".repeat(25),
        championHint: null
      }]
    }
  };

  const compacted = compactEvidenceValueForModel(rawEncounters);
  assert.equal(compacted.schemaVersion, undefined);
  assert.equal(compacted.source.sourceId, undefined);
  assert.equal(compacted.encounters.encounters[0].enName, undefined);
  assert.equal(compacted.encounters.encounters[0].championHint, undefined);
  assert.equal(compacted.encounters.encounters[0].description.includes("<"), false);
  assert.ok(compacted.encounters.encounters[0].description.length <= 100);
  // Original evidence object remains intact for frontend & validator consumers
  assert.equal(rawEncounters.encounters.encounters[0].enName, "Prismatic Symphony");

  const tableList = compactEvidenceValueForModel({
    schemaVersion: "metatft-tables.v1",
    type: "game_mechanics_tables",
    category: "trait_rewards",
    status: "table_list",
    availableRewardTables: ["heartsteel", "eight_bit"],
    source: { provider: "MetaTFT", updatedAt: "2026-12-15T00:00:00.000Z" },
    updatedAt: "2026-12-15T00:00:00.000Z"
  });
  assert.deepEqual(tableList.availableRewardTables, ["heartsteel", "eight_bit"]);
});

test("ReactLoop blocks post-tool portal narrowing and zero-tool single-trait emblem narrowing", async () => {
  let portalCalls = 0;
  const portalRuntime = createSmallWindowRuntime({
    cacheStore: new MemoryCacheStore(),
    reactToolHandlers: {
      game_mechanics_tables: async () => ({
        type: "game_mechanics_tables",
        category: "encounters",
        source: { provider: "MetaTFT", updatedAt: "2026-12-15T00:00:00.000Z" },
        updatedAt: "2026-12-15T00:00:00.000Z",
        encounters: {
          rounds: ["1-1"],
          count: 1,
          encounters: [{ apiName: "DA_Enc_1", name: "黄金开局", description: "提供额外金币" }]
        }
      })
    },
    reactDecisionProvider: async ({ state }) => {
      portalCalls += 1;
      if (portalCalls === 1) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "call_tool",
            tool: "game_mechanics_tables",
            arguments: { category: "encounters" },
            purposeCode: "retrieve_supporting_knowledge"
          }
        };
      }
      if (portalCalls === 2) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "ask_user",
            question: "请问你想了解具体哪个城邦的分析？",
            missingFields: ["encounter"],
            reasonCode: "missing_context"
          }
        };
      }
      const evId = state.evidence?.[0]?.evidenceId;
      return {
        action: {
          schemaVersion: "react-action.v1",
          type: "finish",
          answer: "经济类城邦（如黄金开局）提供额外金币，适合快速拉人口运营。",
          evidenceIds: [evId],
          reasonCode: "sufficient_evidence",
          narrative: null
        }
      };
    }
  });

  const portalRes = await handleReactChatRequest({
    input: "云顶之弈的城邦 你要结合每个城邦 来分析",
    seasonContextId: "set19-live",
    locale: "zh-CN"
  }, portalRuntime);
  assert.equal(portalCalls, 3);
  assert.equal(portalRes.payload.status, "completed");

  let traitCalls = 0;
  const traitRuntime = createSmallWindowRuntime({
    cacheStore: new MemoryCacheStore(),
    reactToolHandlers: {
      comps_rankings: async () => ({
        type: "composition_rankings",
        source: { provider: "MetaTFT", updatedAt: "2026-12-15T00:00:00.000Z" },
        updatedAt: "2026-12-15T00:00:00.000Z",
        results: [{ compId: "c1", name: "编舞者 卡莎", stats: { games: 320, avgPlacement: 4.05, top4Rate: 0.56, winRate: 0.14 } }]
      })
    },
    reactDecisionProvider: async ({ state }) => {
      traitCalls += 1;
      if (traitCalls === 1) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "ask_user",
            question: "请问你想看编舞者纹章的哪套具体阵容？",
            missingFields: ["composition"],
            reasonCode: "missing_context"
          }
        };
      }
      if (traitCalls === 2) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "call_tool",
            tool: "comps_rankings",
            arguments: { mention: "编舞者" },
            purposeCode: "retrieve_current_statistics"
          }
        };
      }
      const evId = state.evidence?.[0]?.evidenceId;
      return {
        action: {
          schemaVersion: "react-action.v1",
          type: "finish",
          answer: "编舞者纹章推荐搭配编舞者 卡莎阵容。",
          evidenceIds: [evId],
          reasonCode: "sufficient_evidence",
          narrative: null
        }
      };
    }
  });

  const traitRes = await handleReactChatRequest({
    input: "编舞者纹章玩什么阵容",
    seasonContextId: "set19-live",
    locale: "zh-CN"
  }, traitRuntime);
  assert.equal(traitCalls, 3);
  assert.equal(traitRes.payload.status, "completed");
});

test("data provenance follow-up carries historical session evidence and repairs direct_answer statistical rejections", async () => {
  assert.equal(
    isSessionEvidenceProvenanceFollowUp("近7天铂金及以上段位、2星阿狸的52906局有效对局样本是从哪来的？"),
    true
  );
  assert.equal(
    isSessionEvidenceProvenanceFollowUp("请查一下当前最新前四率最高的样本从哪来的"),
    false
  );

  const cacheStore = new MemoryCacheStore();
  const scope = "provenance-owner";
  const conversationId = "provenance-chat";
  const seasonContextId = "set19-live";
  const now = Date.parse("2026-12-18T02:38:00.000Z");
  const buildValue = {
    type: "unit_build_rankings",
    query: { unit: "DA_Ahri19", unitName: "阿狸", starLevel: [2], days: 7, rankFilter: ["PLATINUM", "EMERALD", "DIAMOND", "MASTER", "GRANDMASTER", "CHALLENGER"] },
    cards: [{ title: "稳定核心", stats: { games: 52906, avg: 4.18, top4: 54.2, win: 12.6 } }]
  };
  const entry = {
    evidenceId: "ev-ahri",
    toolCallId: "tc-ahri",
    toolName: "unit_builds",
    type: "unit_build_rankings",
    source: "metatft",
    updatedAt: "2026-12-18T02:36:00.000Z",
    value: buildValue,
    metadata: { source: "metatft", updatedAt: "2026-12-18T02:36:00.000Z" }
  };
  entry.fingerprint = createHash("sha256").update(JSON.stringify({
    toolName: entry.toolName, value: entry.value, metadata: entry.metadata
  })).digest("hex");

  cacheStore.addQueryEvent({
    queryId: "q-turn-1",
    input: "查查狐狸的历史战绩",
    visitorScope: scope,
    conversationId,
    seasonContextId,
    createdAt: "2026-12-18T02:36:13.000Z",
    response: attachSessionEvidenceSnapshotHashes({
      status: "completed",
      answer: "近7天铂金及以上段位、2星阿狸共有52906局有效对局样本。",
      evidenceIds: ["ev-ahri"],
      evidence: [entry]
    })
  });
  cacheStore.addQueryEvent({
    queryId: "q-turn-2",
    input: "前四率是怎么来的",
    visitorScope: scope,
    conversationId,
    seasonContextId,
    createdAt: "2026-12-18T02:37:04.000Z",
    response: {
      status: "completed",
      answer: "前四率指进入前四名的对局比例。",
      evidenceIds: [],
      evidence: []
    }
  });

  const carried = await loadSessionEvidenceCarryover({
    input: "近7天铂金及以上段位、2星阿狸的52906局有效对局样本是从哪来的？",
    historyQueryIds: ["q-turn-1", "q-turn-2"],
    conversationId,
    seasonContextId
  }, { cacheStore }, scope, { now });
  assert.equal(carried.length, 1);
  assert.equal(carried[0].temporalStatus, "historical");
  assert.equal(carried[0].metadata.sessionCarryover, true);
  assert.equal(carried[0].metadata.provenanceFollowUp, true);
  assert.equal(carried[0].metadata.originQueryId, "q-turn-1");

  let calls = 0;
  const runtime = createSmallWindowRuntime({
    cacheStore,
    reactNow: () => now,
    reactDecisionProvider: async ({ state }) => {
      calls += 1;
      if (calls === 1) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "finish",
            answer: "这52906局有效对局样本来自 MetaTFT 统计数据。",
            evidenceIds: [],
            reasonCode: "direct_answer",
            narrative: null
          }
        };
      }
      const carriedId = state.evidence.find((e) => e.metadata?.sessionCarryover)?.evidenceId;
      assert.ok(carriedId, "expected carried historical evidenceId");
      return {
        action: {
          schemaVersion: "react-action.v1",
          type: "finish",
          answer: "上一轮结果中的52906局对局记录来自 MetaTFT 7天铂金及以上段位、2星阿狸的历史快照。",
          evidenceIds: [carriedId],
          reasonCode: "sufficient_evidence",
          narrative: null
        }
      };
    }
  });

  const res = await handleReactChatRequest({
    input: "近7天铂金及以上段位、2星阿狸的52906局有效对局样本是从哪来的？",
    historyQueryIds: ["q-turn-1", "q-turn-2"],
    conversationId,
    seasonContextId,
    locale: "zh-CN"
  }, runtime, { visitor: { scope } });
  assert.equal(calls, 2);
  assert.equal(res.payload.status, "completed_with_warning");
  assert.equal(res.payload.terminationReason, "completed");
  assert.ok(res.payload.warnings.includes("direct_answer_evidence_repair_requested"));
  assert.equal(res.payload.evidence[0].temporalStatus, "historical");

  let standaloneCalls = 0;
  const standaloneRuntime = createSmallWindowRuntime({
    cacheStore: new MemoryCacheStore(),
    reactDecisionProvider: async () => {
      standaloneCalls += 1;
      if (standaloneCalls === 1) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "finish",
            answer: "52906局有效对局样本通常来自第三方对局统计。",
            evidenceIds: [],
            reasonCode: "direct_answer",
            narrative: null
          }
        };
      }
      return {
        action: {
          schemaVersion: "react-action.v1",
          type: "finish",
          answer: "当前会话缺少该对局数字的原始查询记录，证据不足，无法核实该具体数字的来源。",
          evidenceIds: [],
          reasonCode: "insufficient_evidence",
          narrative: null
        }
      };
    }
  });
  const standaloneRes = await handleReactChatRequest({
    input: "52906局有效对局样本是从哪来的？",
    seasonContextId,
    locale: "zh-CN"
  }, standaloneRuntime);
  assert.equal(standaloneCalls, 2);
  assert.equal(standaloneRes.payload.terminationReason, "insufficient_evidence");
  assert.ok(standaloneRes.payload.warnings.includes("direct_answer_evidence_repair_requested"));
});

test("createReactDecisionProvider allocates per-attempt timeout budget within bounded total cap", async () => {
  const logs = [];
  let fetchCalls = 0;
  const provider = createReactDecisionProvider({
    endpoint: "https://example.test/chat/completions",
    model: "test-model",
    timeoutMs: 90,
    totalTimeoutMs: 220,
    fetchImpl: async (_url, init) => {
      fetchCalls += 1;
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, 60);
        init.signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(Object.assign(new Error("Aborted"), { name: "AbortError" }));
        }, { once: true });
      });
      const content = fetchCalls === 1
        ? '{"schemaVersion":"react-action.v1","type":"finish"'
        : JSON.stringify({
          schemaVersion: "react-action.v1",
          type: "finish",
          answer: "已完成回答。",
          evidenceIds: [],
          reasonCode: "direct_answer",
          narrative: null
        });
      return { ok: true, json: async () => ({ choices: [{ message: { content } }] }) };
    },
    onRequestLog: (entry) => logs.push(entry)
  });

  const result = await provider({ state: { question: "重试超时窗口测试" }, toolCatalog: [] });
  assert.equal(fetchCalls, 2);
  assert.equal(result.action.type, "finish");
  assert.equal(logs[0].status, "retry");
  assert.equal(logs[1].status, "ok");

  const externalAbort = new AbortController();
  const cappedProvider = createReactDecisionProvider({
    endpoint: "https://example.test/chat/completions",
    model: "test-model",
    timeoutMs: 80,
    totalTimeoutMs: 110,
    fetchImpl: async (_url, init) => {
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => {
          reject(Object.assign(new Error("Aborted"), { name: "AbortError" }));
        }, { once: true });
      });
    }
  });
  setTimeout(() => externalAbort.abort(new Error("outer_abort")), 25);
  await assert.rejects(
    () => cappedProvider({ state: { question: "外部取消测试" }, toolCatalog: [] }, { signal: externalAbort.signal }),
    /timed out after/u
  );
});

test("createChatSemanticTaskProvider records configured model on ok and error request logs", async () => {
  const logs = [];
  const okProvider = createChatSemanticTaskProvider({
    endpoint: "https://example.test/chat/completions",
    model: "doubao-seed-2-0-mini-260428",
    onRequestLog: (entry) => logs.push(entry),
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: JSON.stringify({
              schemaVersion: "turn-delta.v1",
              dialogueAct: "continue",
              taskRelation: "continue",
              explicitTaskFrame: null,
              entityOperations: [],
              constraintOperations: [],
              presentation: { requestedCount: null, pageDirection: null, avoidSeen: false, resultReference: null },
              confidence: 0.9,
              ambiguities: []
            })
          }
        }],
        usage: { prompt_tokens: 100, completion_tokens: 20 }
      })
    })
  });
  await okProvider({ schemaVersion: "turn-delta.v1", messages: [{ role: "user", content: "继续" }] });
  assert.equal(logs[0].status, "ok");
  assert.equal(logs[0].model, "doubao-seed-2-0-mini-260428");

  const errProvider = createChatSemanticTaskProvider({
    endpoint: "https://example.test/chat/completions",
    model: "doubao-seed-2-0-mini-260428",
    onRequestLog: (entry) => logs.push(entry),
    fetchImpl: async () => ({ ok: false, status: 503, text: async () => "service unavailable" })
  });
  await assert.rejects(
    () => errProvider({ schemaVersion: "turn-delta.v1", messages: [{ role: "user", content: "继续" }] }),
    /HTTP 503/u
  );
  assert.equal(logs[1].status, "error");
  assert.equal(logs[1].model, "doubao-seed-2-0-mini-260428");
});

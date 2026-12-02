import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { akaliSelection, selectedEntityConfirmation } from "../src/react/entity-confirmation.js";
import { createReactDecisionProvider } from "../src/react/react-decision-provider.js";
import { queryEntityCatalog } from "../src/domain/tft/entity-catalog-query.js";
import { ReactLoop } from "../src/react/react-loop.js";
import { createStructuredToolDefinitions } from "../src/agent/tools/definitions.js";
import { ToolRegistry } from "../src/agent/tools/registry.js";
import { ToolExecutor } from "../src/agent/tools/executor.js";

const candidates = [{ apiName: "First", name: "娜美" }, { apiName: "Second", name: "卡尔玛" }];
test("Akali qualifiers, scoped choices and quoted replies retain distinct variant identities", () => {
  const trueDamage = "DA_Akali_TrueDamage19", kda = "DA_AkaliKDA19";
  const pending = { type: "entity_candidate", entityType: "unit", candidates: [trueDamage,kda].map(apiName => ({ apiName, name: "阿卡丽" })) };
  assert.equal(akaliSelection("真实伤害的阿卡丽怎么出装", null).apiName, trueDamage);
  assert.equal(akaliSelection("K/DA 阿卡丽怎么出装", null).apiName, kda);
  assert.equal(akaliSelection("我指的是真伤那个", pending).apiName, trueDamage);
  assert.equal(akaliSelection("第二个", pending).apiName, kda);
  assert.equal(akaliSelection("阿卡丽", pending).origin, "ambiguous");
  assert.equal(akaliSelection("是的", pending).apiName, undefined);
  assert.equal(akaliSelection("执行\n\n引用的历史回复 / Quoted previous replies：\n> KDA阿卡丽", null), null);
  assert.equal(akaliSelection("真实伤害的阿卡丽和 KDA 阿卡丽有什么区别", null), null);
});
const bridge = { pendingClarification: { confirmationContext: { type: "entity_candidate", entityType: "unit",
  inputName: "扇子姐姐", originalInput: "扇子姐姐已有羊刀，剩下两件只要普通装备", candidates } } };

test("only a unique pending name or an affirmative single candidate selects an entity", () => {
  assert.equal(selectedEntityConfirmation("卡尔玛", bridge).candidates[0].apiName, "Second");
  assert.equal(selectedEntityConfirmation("卡尔玛", { view: bridge }).candidates[0].apiName, "Second");
  for (const input of ["是的", "不是", "未知", "Second", "卡尔玛和娜美", "卡尔玛怎么玩"]) {
    assert.equal(selectedEntityConfirmation(input, bridge), null);
  }
  assert.equal(selectedEntityConfirmation("卡尔玛", null), null);
  assert.equal(bridge.pendingClarification.confirmationContext.candidates.length, 2);
  const single = structuredClone(bridge);
  single.pendingClarification.confirmationContext.candidates = [candidates[1]];
  assert.equal(selectedEntityConfirmation("是的", single).candidates[0].apiName, "Second");
  single.pendingClarification.confirmationContext.candidates.push({ apiName: "Third", name: "卡尔玛" });
  assert.equal(selectedEntityConfirmation("卡尔玛", single), null);
});

test("name selection carries the original request and equipment constraints in both prompt layouts", async () => {
  for (const messageLayout of ["append_only", "legacy_full_state"]) {
    let body;
    const provider = createReactDecisionProvider({ endpoint: "https://example.test", model: "test", messageLayout,
      fetchImpl: async (_url, init) => {
        body = JSON.parse(init.body);
        return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({
          schemaVersion: "react-action.v1", type: "finish", answer: "当前资料不足。", evidenceIds: [], reasonCode: "insufficient_evidence"
        }) } }] }) };
      } });
    await provider({ state: { question: "卡尔玛", bridgeContext: bridge }, toolCatalog: [] });
    const guidance = body.messages.find(message => message.content.includes("entity-confirmation-guidance.v1"));
    assert.match(guidance.content, /卡尔玛 \(Second\)/u);
    assert.ok(guidance.content.includes(bridge.pendingClarification.confirmationContext.originalInput));
    assert.ok(body.messages.some(message => message.content.includes('"itemPolicy":"ordinary_only"')));
  }
});

function uiHarness() {
  const app = readFileSync(new URL("../src/app/small-window-ui/app.js", import.meta.url), "utf8");
  const submitted = [], labels = [];
  const state = { responseRecords: [], responsesById: new Map(), conversationId: "chat", seasonContextId: "set18-live", requestSerial: 1 };
  const context = vm.createContext({ state, queryInput: { value: "", focus() {} },
    escapeHtml: text => String(text ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;"),
    conclusionDisplayText: value => value, collectCompositionResultGroups: () => [], t: value => value,
    setMobileView: () => {}, requestRecommendation: async (_refresh, displayInput) => {
      submitted.push(context.queryInput.value); labels.push(displayInput); state.requestInFlight = true;
    }
  });
  for (const [start, end] of [
    ["function assetThumb(", "function handleAssetError("],
    ["function entityTypeLabel(", "function summaryLines("],
    ["function normalizeReactCompositionRankings(", "function reactChatMessages("],
    ["function isCurrentEntityConfirmation(", "async function requestRecommendation("],
    ["async function handleResultClick(", 'resultEl.addEventListener("click", handleResultClick)']
  ]) vm.runInContext(app.slice(app.indexOf(start), app.indexOf(end)), context);
  const payload = { type: "react_chat_result", status: "clarification_required", question: "请选择英雄", evidence: [],
    clarificationContext: bridge.pendingClarification.confirmationContext };
  const data = context.normalizeEndpointPayload(payload);
  const record = { id: "response-1", data, conversationId: state.conversationId, seasonContextId: state.seasonContextId, requestSerial: 1 };
  state.responsesById.set(record.id, record);
  state.responseRecords.push(record);
  return { state, context, data, submitted, labels, record, click: (index = 1) => context.handleResultClick({ target: {
    closest: selector => selector === "button[data-candidate-action]" ? { dataset: { candidateAction: "confirm", candidateIndex: String(index), responseId: record.id } } : null
  } }) };
}

test("candidate names render as escaped buttons and one click submits without a composer action", async () => {
  const h = uiHarness();
  const html = h.context.renderEntityCandidates(h.data.clarification.entityCandidates, h.record.id);
  assert.match(html, /data-candidate-action="confirm"[^>]*>\s*<span>卡尔玛<\/span><\/button>/u);
  assert.doesNotMatch(html, /candidate-action="save"|0%|Second/u);
  const escaped = h.context.renderEntityCandidates([{ confirmation: true, label: '<img src="bad">' }], '"bad');
  assert.ok(!escaped.includes("<img"));
  await h.click();
  await h.click();
  assert.deepEqual(h.submitted, ["卡尔玛已有羊刀，剩下两件只要普通装备"]);
  assert.deepEqual(h.labels, ["卡尔玛"]);
});

test("old, cross-season, cross-conversation and busy candidate clicks cannot submit", async () => {
  for (const change of [
    h => { h.state.requestInFlight = true; },
    h => { h.state.seasonContextId = "other-season"; },
    h => { h.state.conversationId = "other-chat"; },
    h => { h.state.requestSerial = 2; },
    h => { h.state.responseRecords.push({ id: "later" }); }
  ]) {
    const h = uiHarness(); change(h); await h.click(); assert.equal(h.submitted.length, 0);
  }
});

test("coach-style clarification in the result panel keeps clickable candidate names", () => {
  const h = uiHarness();
  let html = "";
  h.context.setResponseHtml = value => { html = value; };
  h.context.resultHeader = () => "";
  h.context.state.currentResponseId = h.record.id;
  const app = readFileSync(new URL("../src/app/small-window-ui/app.js", import.meta.url), "utf8");
  vm.runInContext(app.slice(app.indexOf("function renderCoachAnswerResult("), app.indexOf("function renderSystemInteractionResult(")), h.context);
  h.context.renderCoachAnswerResult(h.data);
  assert.match(html, /data-candidate-action="confirm"[^>]*data-response-id="response-1"[^>]*>\s*<span>卡尔玛<\/span><\/button>/u);
  assert.match(html, /><span>娜美<\/span><\/button>/u);
});


test("confirmation normalization preserves icons and buttons keep their candidate identity", () => {
  const h = uiHarness();
  const data = h.context.normalizeEndpointPayload({ type: "react_chat_result", status: "clarification_required", question: "确认英雄", evidence: [],
    clarificationContext: { type: "entity_candidate", entityType: "unit", candidates: [
      { apiName: "TFT18_Khazix", name: "卡兹克", iconUrl: "https://cdn.metatft.com/file/metatft/champions/tft18_khazix.png", fallbackIconUrl: "https://example.com/fallback.png" }
    ] } });
  const candidate = data.clarification.entityCandidates[0];
  const html = h.context.renderEntityCandidates([candidate], "response-icons");
  assert.match(html, /<img src="https:\/\/cdn.metatft.com/u);
  assert.match(html, /data-fallback-src="https:\/\/example.com\/fallback.png"/u);
  assert.match(html, /data-candidate-index="0"/u);
  assert.match(html, /卡兹克/u);
  assert.doesNotMatch(h.context.renderEntityCandidates([{ confirmation: true, label: "未知装备" }]), /<img/u);
});

test("selectedEntityConfirmation accepts button-substituted original input and queryEntityCatalog resolves emblem 转/转职 shorthand", () => {
  const substituted = "卡尔玛已有羊刀，剩下两件只要普通装备";
  assert.equal(selectedEntityConfirmation(substituted, bridge)?.candidates?.[0]?.apiName, "Second");

  const catalog = {
    units: [],
    traits: [],
    items: [
      { apiName: "DA_Oceansong19_Emblem", zhName: "海之歌纹章", category: "emblem", current: true, obtainable: true },
      { apiName: "DA_Jazz19_Emblem", zhName: "爵士乐纹章", category: "emblem", current: true, obtainable: true }
    ]
  };
  const shorthandRes = queryEntityCatalog({
    catalog,
    input: { entityType: "item", filters: { names: ["海之歌转", "海之歌转职", "爵士乐转"] } }
  });
  assert.deepEqual(
    shorthandRes.resolution.requests.map((entry) => [entry.inputName, entry.status, entry.candidates[0]?.apiName]),
    [
      ["海之歌转", "resolved", "DA_Oceansong19_Emblem"],
      ["海之歌转职", "resolved", "DA_Oceansong19_Emblem"],
      ["爵士乐转", "resolved", "DA_Jazz19_Emblem"]
    ]
  );
});

test("ReactLoop rejects redundant ask_user for an already-confirmed entity and repairs to continue", async () => {
  const registry = new ToolRegistry(createStructuredToolDefinitions());
  const toolExecutor = new ToolExecutor({ registry });
  let decisionCalls = 0;
  const rejectedCodes = [];
  const loop = new ReactLoop({
    registry,
    toolExecutor,
    decisionProvider: async () => {
      decisionCalls += 1;
      if (decisionCalls <= 2) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "ask_user",
            question: "“海之歌转”对应的装备是“海之歌纹章（DA_Oceansong19_Emblem）”吗？请确认。",
            missingFields: ["item"],
            reasonCode: "ambiguous_entity"
          }
        };
      }
      return {
        action: {
          schemaVersion: "react-action.v1",
          type: "finish",
          answer: "已确认海之歌纹章。",
          evidenceIds: ["ev-1"],
          reasonCode: "sufficient_evidence",
          narrative: null
        }
      };
    },
    handlers: {
      entity_catalog_query: async (input) => ({
        type: "entity_catalog_results",
        source: "official_tft_catalog",
        updatedAt: "2026-12-01T00:00:00Z",
        entityType: input.entityType,
        resolution: {
          mode: "exact_alias",
          requests: [{
            inputName: "海之歌纹章",
            normalizedName: "海之歌纹章",
            status: "resolved",
            candidates: [{ apiName: "DA_Oceansong19_Emblem", name: "海之歌纹章" }]
          }]
        },
        results: [{ apiName: "DA_Oceansong19_Emblem", name: "海之歌纹章", category: "emblem", current: true }],
        total: 1
      })
    }
  });

  const result = await loop.run({
    input: "派克带海之歌纹章表现怎么样？其他两件出什么",
    bridgeContext: {
      pendingClarification: {
        confirmationContext: {
          type: "entity_candidate",
          entityType: "item",
          inputName: "海之歌转",
          originalInput: "派克带海之歌转表现怎么样？其他两件出什么",
          candidates: [{ apiName: "DA_Oceansong19_Emblem", name: "海之歌纹章" }]
        }
      }
    }
  }, {
    createEvidenceId: () => "ev-1",
    onEvent: (event) => {
      if (event.type === "decision_rejected") rejectedCodes.push(event.data?.code);
    }
  });

  assert.ok(rejectedCodes.includes("redundant_entity_confirmation"));
  assert.notEqual(result.status, "clarification_required");
  assert.equal(decisionCalls, 3);
});

test("Set 19 Akali shorthand and duplicate-name units resolve directly or surface distinct candidates", () => {
  assert.equal(akaliSelection("真伤卡丽", null)?.apiName, "DA_Akali_TrueDamage19");
  assert.equal(akaliSelection("KDA卡丽", null)?.apiName, "DA_AkaliKDA19");
  assert.equal(akaliSelection("真伤卡莉丝塔", null), null);

  const catalog = {
    units: [
      { apiName: "DA_Akali_TrueDamage19", zhName: "阿卡丽", traitNames: ["真实伤害", "裁决使"], current: true },
      { apiName: "DA_AkaliKDA19", zhName: "阿卡丽", traitNames: ["K/DA", "裁决使"], current: true },
      { apiName: "DA_TestDualA", zhName: "双形态英雄", traitNames: ["星界", "法师"], current: true },
      { apiName: "DA_TestDualB", zhName: "双形态英雄", traitNames: ["幽影", "法师"], current: true }
    ],
    items: [],
    traits: []
  };

  const direct = queryEntityCatalog({
    catalog,
    input: {
      entityType: "unit",
      filters: { names: ["真实伤害阿卡丽", "真伤阿卡丽", "真伤卡丽", "K/DA阿卡丽", "KDA卡丽", "星界双形态英雄"] }
    }
  });
  assert.deepEqual(
    direct.resolution.requests.map((entry) => [entry.inputName, entry.status, entry.candidates[0]?.apiName]),
    [
      ["真实伤害阿卡丽", "resolved", "DA_Akali_TrueDamage19"],
      ["真伤阿卡丽", "resolved", "DA_Akali_TrueDamage19"],
      ["真伤卡丽", "resolved", "DA_Akali_TrueDamage19"],
      ["K/DA阿卡丽", "resolved", "DA_AkaliKDA19"],
      ["KDA卡丽", "resolved", "DA_AkaliKDA19"],
      ["星界双形态英雄", "resolved", "DA_TestDualA"]
    ]
  );

  const ambiguous = queryEntityCatalog({
    catalog,
    input: { entityType: "unit", filters: { names: ["阿卡丽", "双形态英雄"] } }
  });
  assert.equal(ambiguous.resolution.requests[0].status, "ambiguous");
  assert.deepEqual(
    ambiguous.resolution.requests[0].candidates.map((c) => [c.apiName, c.name]),
    [
      ["DA_Akali_TrueDamage19", "真实伤害阿卡丽"],
      ["DA_AkaliKDA19", "K/DA 阿卡丽"]
    ]
  );
  assert.equal(ambiguous.resolution.requests[1].status, "ambiguous");
  assert.deepEqual(
    ambiguous.resolution.requests[1].candidates.map((c) => [c.apiName, c.name]),
    [
      ["DA_TestDualA", "星界双形态英雄"],
      ["DA_TestDualB", "幽影双形态英雄"]
    ]
  );
});

test("ReactLoop disambiguates duplicate Akali names without akaliVariant and re-resolves confirmed Akali by apiName", async () => {
  const catalog = {
    units: [
      { apiName: "DA_Akali_TrueDamage19", zhName: "阿卡丽", traitNames: ["真实伤害", "裁决使"], current: true },
      { apiName: "DA_AkaliKDA19", zhName: "阿卡丽", traitNames: ["K/DA", "裁决使"], current: true }
    ],
    items: [],
    traits: []
  };
  const registry = new ToolRegistry(createStructuredToolDefinitions());
  const toolExecutor = new ToolExecutor({ registry });
  const catalogCalls = [];
  const emittedDecisions = [];
  let decisionCalls = 0;

  // Turn 1: bare "阿卡丽出装" without akaliVariant in bridgeContext must stop right after
  // entity_catalog_query with two distinct labels (never "“阿卡丽”可能指“阿卡丽”" or fake unit_builds).
  const turn1Loop = new ReactLoop({
    registry,
    toolExecutor,
    decisionProvider: async () => {
      decisionCalls += 1;
      if (decisionCalls === 1) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "call_tool",
            tool: "entity_catalog_query",
            arguments: { entityType: "unit", filters: { names: ["阿卡丽"] } },
            purposeCode: "retrieve_entity_details"
          }
        };
      }
      return {
        action: {
          schemaVersion: "react-action.v1",
          type: "call_tool",
          tool: "unit_builds",
          arguments: { unit: "DA_Akali_TrueDamage19" },
          purposeCode: "retrieve_current_statistics"
        }
      };
    },
    handlers: {
      entity_catalog_query: async (input) => {
        catalogCalls.push(input.filters.names);
        return {
          ...queryEntityCatalog({ catalog, input, updatedAt: "2026-12-01T00:00:00Z" }),
          // Simulate upstream candidates still carrying identical raw display names.
          resolution: {
            mode: "exact_alias",
            requests: [{
              inputName: "阿卡丽",
              normalizedName: "阿卡丽",
              status: "ambiguous",
              candidates: [
                { apiName: "DA_Akali_TrueDamage19", name: "阿卡丽", matchedAlias: "阿卡丽" },
                { apiName: "DA_AkaliKDA19", name: "阿卡丽", matchedAlias: "阿卡丽" }
              ]
            }]
          }
        };
      },
      unit_builds: async () => assert.fail("unit_builds must not execute before disambiguation")
    }
  });

  const turn1 = await turn1Loop.run({ input: "阿卡丽出装" }, {
    onEvent: (event) => {
      if (event.type === "decision") emittedDecisions.push(event.data?.tool ?? event.data?.type);
    }
  });
  assert.equal(turn1.status, "clarification_required");
  assert.equal(decisionCalls, 1);
  assert.deepEqual(emittedDecisions, ["entity_catalog_query"]);
  assert.equal(turn1.question, "“阿卡丽”有多个可能：真实伤害阿卡丽 / K/DA 阿卡丽。请确认你指的是哪个英雄。");
  assert.deepEqual(turn1.clarificationContext.candidates, [
    { apiName: "DA_Akali_TrueDamage19", name: "真实伤害阿卡丽" },
    { apiName: "DA_AkaliKDA19", name: "K/DA 阿卡丽" }
  ]);

  // Turn 2: confirming even a legacy single candidate named "阿卡丽" must query by apiName
  // instead of re-querying "阿卡丽" into an infinite loop.
  const turn2CatalogNames = [];
  const turn2BuildUnits = [];
  let evidenceSeq = 0;
  const turn2Loop = new ReactLoop({
    registry,
    toolExecutor,
    decisionProvider: async ({ state }) => {
      if (!state.evidence.some((entry) => entry.toolName === "unit_builds")) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "call_tool",
            tool: "unit_builds",
            arguments: { unit: "DA_Akali_TrueDamage19" },
            purposeCode: "retrieve_current_statistics"
          }
        };
      }
      const buildEvidence = state.evidence.find((entry) => entry.toolName === "unit_builds");
      return {
        action: {
          schemaVersion: "react-action.v1",
          type: "finish",
          answer: "真实伤害阿卡丽出装已返回。",
          evidenceIds: [buildEvidence.evidenceId],
          reasonCode: "sufficient_evidence",
          narrative: null
        }
      };
    },
    handlers: {
      entity_catalog_query: async (input) => {
        turn2CatalogNames.push(input.filters.names);
        return queryEntityCatalog({ catalog, input, updatedAt: "2026-12-01T00:00:00Z" });
      },
      unit_builds: async (input) => {
        turn2BuildUnits.push(input.unit);
        return {
          type: "unit_build_rankings",
          source: "metatft",
          updatedAt: "2026-12-01T00:00:00Z",
          unit: { apiName: input.unit, name: "阿卡丽" },
          cards: [{ title: "主流", items: [{ apiName: "DA_HandOfJustice", name: "正义之手" }], stats: { games: 200 } }]
        };
      }
    }
  });

  const turn2 = await turn2Loop.run({
    input: "阿卡丽出装",
    bridgeContext: {
      pendingClarification: {
        confirmationContext: {
          type: "entity_candidate",
          entityType: "unit",
          inputName: "真实伤害阿卡丽",
          originalInput: "真实伤害阿卡丽出装",
          candidates: [{ apiName: "DA_Akali_TrueDamage19", name: "阿卡丽" }]
        }
      }
    }
  }, {
    createEvidenceId: () => `ev-${++evidenceSeq}`
  });
  assert.equal(turn2.status, "completed");
  assert.deepEqual(turn2CatalogNames, [["DA_Akali_TrueDamage19"]]);
  assert.deepEqual(turn2BuildUnits, ["DA_Akali_TrueDamage19"]);
});

test("ReactLoop rejects ask_user demanding a composition for a single-champion build query", async () => {
  const catalog = {
    units: [
      { apiName: "DA_Akali_TrueDamage19", zhName: "阿卡丽", traitNames: ["真实伤害"], current: true },
      { apiName: "DA_AkaliKDA19", zhName: "阿卡丽", traitNames: ["K/DA"], current: true }
    ],
    items: [],
    traits: []
  };
  const registry = new ToolRegistry(createStructuredToolDefinitions());
  const toolExecutor = new ToolExecutor({ registry });
  const rejectedCodes = [];
  let decisionCalls = 0;
  let evidenceSeq = 0;
  const loop = new ReactLoop({
    registry,
    toolExecutor,
    decisionProvider: async () => {
      decisionCalls += 1;
      if (decisionCalls === 1) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "ask_user",
            question: "请确认你要查询的真实伤害阿卡丽对应的具体阵容，以便我为你提供准确的出装信息。",
            missingFields: ["composition"],
            reasonCode: "missing_context"
          }
        };
      }
      if (decisionCalls === 2) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "call_tool",
            tool: "entity_catalog_query",
            arguments: { entityType: "unit", filters: { names: ["真伤阿卡丽"] } },
            purposeCode: "retrieve_entity_details"
          }
        };
      }
      if (decisionCalls === 3) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "call_tool",
            tool: "unit_builds",
            arguments: { unit: "DA_Akali_TrueDamage19" },
            purposeCode: "retrieve_current_statistics"
          }
        };
      }
      return {
        action: {
          schemaVersion: "react-action.v1",
          type: "finish",
          answer: "真实伤害阿卡丽出装已查询。",
          evidenceIds: ["ev-2"],
          reasonCode: "sufficient_evidence",
          narrative: null
        }
      };
    },
    handlers: {
      entity_catalog_query: async (input) => queryEntityCatalog({ catalog, input, updatedAt: "2026-12-01T00:00:00Z" }),
      unit_builds: async (input) => ({
        type: "unit_build_rankings",
        source: "metatft",
        updatedAt: "2026-12-01T00:00:00Z",
        unit: { apiName: input.unit, name: "阿卡丽" },
        cards: [{ title: "主流", items: [{ apiName: "DA_HandOfJustice", name: "正义之手" }], stats: { games: 200 } }]
      })
    }
  });

  const result = await loop.run({ input: "真伤阿卡丽出装" }, {
    createEvidenceId: () => `ev-${++evidenceSeq}`,
    onEvent: (event) => {
      if (event.type === "decision_rejected") rejectedCodes.push(event.data?.code);
    }
  });
  assert.ok(rejectedCodes.includes("unnecessary_composition_clarification"));
  assert.equal(result.status, "completed");
});

test("ReactLoop blocks repeated ask_user narrowing after affirmative reply and fetches transitionGuide", async () => {
  const registry = new ToolRegistry(createStructuredToolDefinitions());
  const toolExecutor = new ToolExecutor({ registry });
  const rejectedCodes = [];
  let decisionCalls = 0;
  let evidenceSeq = 0;

  const loop = new ReactLoop({
    registry,
    toolExecutor,
    decisionProvider: async () => {
      decisionCalls += 1;
      if (decisionCalls === 1) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "ask_user",
            question: "请问你想了解「非主流·奇亚娜」阵容过渡运营的具体哪方面内容？比如前期过渡思路、经济把控还是英雄选择？",
            missingFields: ["aspect"],
            reasonCode: "missing_context"
          }
        };
      }
      if (decisionCalls === 2) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "call_tool",
            tool: "comps_rankings",
            arguments: { mention: "非主流·奇亚娜" },
            purposeCode: "retrieve_current_statistics"
          }
        };
      }
      if (decisionCalls === 3) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "call_tool",
            tool: "composition_tactical_details",
            arguments: {
              compositionId: "429009",
              clusterId: "429",
              units: ["TFT19_Qiyana"],
              seasonContextId: "set19-pbe"
            },
            purposeCode: "retrieve_current_statistics"
          }
        };
      }
      return {
        action: {
          schemaVersion: "react-action.v1",
          type: "finish",
          answer: "前期4级常用洛+约里克+卡尔玛+芸阿娜过渡（回合胜率55.4%），主要在8级D牌成型。",
          evidenceIds: ["ev-2"],
          reasonCode: "sufficient_evidence",
          narrative: null
        }
      };
    },
    handlers: {
      comps_rankings: async () => ({
        type: "comp_rankings",
        source: "metatft",
        updatedAt: "2026-12-01T00:00:00Z",
        resolution: { status: "resolved", matchedCompId: "429009" },
        results: [{
          compId: "429009",
          compositionRef: { compId: "429009", name: "非主流·奇亚娜" },
          tacticalDetailQueryPlan: {
            status: "ready",
            compositionId: "429009",
            clusterId: "429",
            units: ["TFT19_Qiyana"],
            seasonContextId: "set19-pbe"
          }
        }]
      }),
      composition_tactical_details: async () => ({
        type: "composition_tactical_details",
        source: "metatft",
        updatedAt: "2026-12-01T00:00:00Z",
        compId: "429009",
        clusterId: "429",
        seasonContextId: "set19-pbe",
        formation: { status: "unavailable", units: [] },
        augmentRecommendations: { status: "unavailable", tiers: [] },
        transitionGuide: {
          status: "available",
          earlyBoards: [{
            level: 4,
            units: [{ apiName: "TFT19_Rakan", name: "洛" }],
            games: 500,
            roundWinRate: 0.554,
            avgPlacement: 4.3
          }],
          finalLevels: [{ level: 8, games: 400, share: 0.48, avgPlacement: 3.8 }],
          levelingPace: [{ level: 4, commonStage: "2-2", games: 500 }],
          rerollLevels: [{ level: 8, matches: 400, rerollsPerMatch: 22.5 }],
          peakRerollLevel: 8,
          firstCarousel: []
        }
      })
    }
  });

  const result = await loop.run({
    input: "是的",
    seasonContextId: "set19-pbe",
    messages: [
      { role: "user", content: "怎么过渡运营?" },
      { role: "assistant", content: "你提到的「亚娜」可能是《云顶之弈》Set19中的「奇亚娜」，请问你想了解的是「非主流·奇亚娜」阵容的过渡运营相关内容吗？" }
    ]
  }, {
    createEvidenceId: () => `ev-${++evidenceSeq}`,
    onEvent: (event) => {
      if (event.type === "decision_rejected") rejectedCodes.push(event.data?.code);
    }
  });

  assert.ok(rejectedCodes.includes("clarification_loop_blocked"));
  assert.equal(result.status, "completed");
  assert.match(result.answer, /55\.4%/);
});

test("ReactLoop circuit-breaks stubborn repeated ask_user loops with a clear limitation answer", async () => {
  const registry = new ToolRegistry(createStructuredToolDefinitions());
  const toolExecutor = new ToolExecutor({ registry });
  const loop = new ReactLoop({
    registry,
    toolExecutor,
    decisionProvider: async () => ({
      action: {
        schemaVersion: "react-action.v1",
        type: "ask_user",
        question: "请问你想了解「非主流·奇亚娜」阵容中期经济把控的具体内容吗？",
        missingFields: ["economy_detail"],
        reasonCode: "missing_context"
      }
    }),
    handlers: {}
  });

  const result = await loop.run({
    input: "中期",
    locale: "zh-CN",
    messages: [
      { role: "user", content: "经济把控" },
      { role: "assistant", content: "请问你想了解「非主流·奇亚娜」阵容过渡运营的经济把控具体是前期、中期还是后期的内容呢？" },
      { role: "user", content: "中期" }
    ]
  }, {
    budget: { maxConsecutiveNoProgress: 2 }
  });

  assert.equal(result.status, "completed_with_warning");
  assert.equal(result.terminationReason, "clarification_loop_blocked");
  assert.match(result.answer, /不再继续追问/);
});

test("ReactLoop blocks repeated entity confirmation after period-ended clarification and candidate reply without bridgeContext", async () => {
  const registry = new ToolRegistry(createStructuredToolDefinitions());
  const toolExecutor = new ToolExecutor({ registry });
  const rejectedCodes = [];
  let decisionCalls = 0;

  const loop = new ReactLoop({
    registry,
    toolExecutor,
    decisionProvider: async () => {
      decisionCalls += 1;
      if (decisionCalls === 1) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "ask_user",
            question: "“古典乐 锤石”是否指英雄锤石（DA_Thresh19）？请确认。",
            missingFields: ["unit"],
            reasonCode: "ambiguous_entity"
          }
        };
      }
      if (decisionCalls === 2) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "call_tool",
            tool: "comps_rankings",
            arguments: { mention: "古典乐 锤石" },
            purposeCode: "retrieve_current_statistics"
          }
        };
      }
      return {
        action: {
          schemaVersion: "react-action.v1",
          type: "finish",
          answer: "已为你找到古典乐 · 锤石阵容。",
          evidenceIds: ["ev-comp-1"],
          reasonCode: "sufficient_evidence",
          narrative: null
        }
      };
    },
    handlers: {
      comps_rankings: async () => ({
        type: "comp_rankings",
        source: "metatft",
        updatedAt: "2026-12-01T00:00:00Z",
        resolution: { status: "resolved", matchedCompId: "519001" },
        results: [{
          compId: "519001",
          compositionRef: { compId: "519001", name: "古典乐 · 锤石" }
        }]
      })
    }
  });

  const result = await loop.run({
    input: "锤石",
    seasonContextId: "set19-pbe",
    messages: [
      { role: "user", content: "古典乐 锤石怎么玩" },
      { role: "assistant", content: "“古典乐 锤石”可能指“锤石”，请确认是否是这个英雄。" },
      { role: "user", content: "锤石" }
    ]
  }, {
    createEvidenceId: () => "ev-comp-1",
    onEvent: (event) => {
      if (event.type === "decision_rejected") rejectedCodes.push(event.data?.code);
    }
  });

  assert.ok(rejectedCodes.includes("clarification_loop_blocked"));
  assert.equal(result.status, "completed");
  assert.equal(decisionCalls, 3);
  assert.match(result.answer, /古典乐 · 锤石/);
});

test("ReactLoop blocks unnecessary season/version ask_user when seasonContextId is locked and exposes Set 19 unit unlock facts", async () => {
  const { buildPbeLookupDetails } = await import("../src/data/communitydragon-entity-details.js");
  const { createTftToolHandlers } = await import("../src/domain/tft/tool-handler-factory.js");

  const freshNow = new Date().toISOString();
  const pbeDetails = buildPbeLookupDetails({
    _metadata: { set: "TFTSet19", patch: "pbe", release: "19.1.pbe", generated: freshNow },
    units: [
      {
        apiName: "DA_Sona19",
        name: "娑娜",
        cost: 7,
        shopUnit: true,
        traits: ["音乐总监", "合奏"],
        stats: { mana: 220, initialMana: 0, armor: 50, magicResist: 50, attackSpeed: 0.8, range: 10, critChance: 0.25 },
        ability: { name: "客串：娑娜", desc: "释放音波。" },
        unlock: {
          levelRequired: 10,
          manual_conditions: "【合奏】弈子在玩家对战期间【灵光一闪】20次。",
          conditions: [{
            apiName: "DA_Sona19_Unlock",
            description: "【合奏】弈子在玩家对战期间【灵光一闪】<TFTCurveTable row=\"NumInspirations\"/>次。",
            en_description: "Collab champions are inspired <TFTCurveTable row=\"NumInspirations\"/> times during player combat.",
            text: "【合奏】弈子在玩家对战期间【灵光一闪】20次。",
            curveValues: { NumInspirations: [[0, 20]] }
          }]
        }
      },
      {
        apiName: "DA_Olaf19",
        name: "奥拉夫",
        cost: 1,
        shopUnit: true,
        traits: ["五杀乐队"],
        stats: { hp: 700, mana: 60 },
        ability: { name: "狂暴", desc: "提升攻速。" }
      }
    ],
    traits: [{ apiName: "DA_Collab19", name: "合奏", type: "class", desc: "合奏效果", effects: [{ minUnits: 3, desc: "(3) 灵光一闪" }] }],
    items: [{ apiName: "DA_GuinsoosRageblade", name: "鬼索的狂暴之刃", composition: [] }]
  }, { tftSet: "TFTSet19", locale: "zh_cn" });

  const sonaDetail = pbeDetails.units.get("DA_Sona19");
  assert.equal(sonaDetail.unlock?.required, true);
  assert.equal(sonaDetail.unlock?.levelRequired, 10);
  assert.equal(sonaDetail.unlock?.summary, "【合奏】弈子在玩家对战期间【灵光一闪】20次。");
  assert.equal(sonaDetail.unlock?.enSummary, "Collab champions are inspired 20 times during player combat.");
  assert.equal(pbeDetails.units.get("DA_Olaf19").unlock, undefined);

  const registry = new ToolRegistry(createStructuredToolDefinitions());
  const toolExecutor = new ToolExecutor({ registry });
  const tftHandlers = createTftToolHandlers({
    seasonContext: { id: "set19-pbe", currentPatch: "current" },
    loadOfficialEntityDetails: async () => pbeDetails
  });
  const unitDetailsHandler = tftHandlers.handlers?.unit_details ?? tftHandlers.unit_details;
  const unitDetailsEv = await unitDetailsHandler({ apiName: "DA_Sona19" });
  assert.equal(unitDetailsEv.facts.unlock?.levelRequired, 10);
  assert.equal(unitDetailsEv.facts.unlock?.summary, "【合奏】弈子在玩家对战期间【灵光一闪】20次。");

  const rejectedCodes = [];
  let decisionCalls = 0;
  let evidenceSeq = 0;
  const loop = new ReactLoop({
    registry,
    toolExecutor,
    decisionProvider: async () => {
      decisionCalls += 1;
      if (decisionCalls === 1) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "ask_user",
            question: "请问你所说的娑娜是《云顶之弈》中的哪个版本的娑娜？需要明确具体的版本信息。",
            missingFields: ["version"],
            reasonCode: "missing_context"
          }
        };
      }
      if (decisionCalls === 2) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "call_tool",
            tool: "unit_details",
            arguments: { apiName: "DA_Sona19" },
            purposeCode: "retrieve_entity_details"
          }
        };
      }
      return {
        action: {
          schemaVersion: "react-action.v1",
          type: "finish",
          answer: "在 S19 中，解锁娑娜需要达到 10 级，并让【合奏】弈子在玩家对战期间【灵光一闪】20 次。",
          evidenceIds: ["ev-1"],
          reasonCode: "sufficient_evidence",
          narrative: null
        }
      };
    },
    handlers: {
      unit_details: unitDetailsHandler
    }
  });

  const result = await loop.run({
    input: "如何解锁娑娜?",
    seasonContextId: "set19-pbe"
  }, {
    createEvidenceId: () => `ev-${++evidenceSeq}`,
    onEvent: (event) => {
      if (event.type === "decision_rejected") rejectedCodes.push(event.data?.code);
    }
  });

  assert.ok(rejectedCodes.includes("unnecessary_season_clarification"));
  assert.equal(result.status, "completed");
  assert.match(result.answer, /10 级/);
  assert.match(result.answer, /灵光一闪/);
});

test("Set 19 PBE item_details extracts rendered effect and stats so item_carrier_rankings workflow completes", async () => {
  const { buildPbeLookupDetails } = await import("../src/data/communitydragon-entity-details.js");
  const { createTftToolHandlers } = await import("../src/domain/tft/tool-handler-factory.js");

  const freshNow = new Date().toISOString();
  const pbeDetails = buildPbeLookupDetails({
    _metadata: { set: "TFTSet19", patch: "pbe", release: "19.1.pbe", generated: freshNow },
    units: [{ apiName: "DA_Yasuo19", name: "亚索", cost: 4, shopUnit: true, traits: ["真实伤害"], ability: { name: "斩钢闪", desc: "造成伤害。" } }],
    traits: [{ apiName: "DA_TrueDamage19", name: "真实伤害", type: "origin", desc: "造成真实伤害", effects: [{ minUnits: 2, desc: "(2) 15%" }] }],
    items: [
      { apiName: "DA_Component_BFSword", name: "暴风大剑", desc: "+<TFTCurveTable row=\"AD%\" format=\"percent\"/>物理加成", composition: [], curveValues: { "AD%": [[1, 0.1]] } },
      { apiName: "DA_Component_ChainVest", name: "锁子甲", desc: "+<TFTCurveTable row=\"Armor\"/>护甲", composition: [], curveValues: { Armor: [[1, 20]] } },
      {
        apiName: "DA_EdgeOfNight",
        name: "夜之锋刃",
        en_name: "Edge of Night",
        desc: "在<TFTCurveTable row=\"HPPercentageToProcAt\" format=\"percent\"/>生命值时，短暂变为不可被选取状态、摆脱负面效果并回复<TFTCurveTable row=\"MissingHPHeal\" format=\"percent\"/>已损失生命值。",
        statLine: "<TFTCurveTable row=\"AttackDamage\" icon=\"icon.AD\" format=\"percent\" type=\"stat\"/> <TFTCurveTable row=\"Armor\" icon=\"icon.Armor\" type=\"stat\"/>",
        composition: ["DA_Component_BFSword", "DA_Component_ChainVest"],
        curveValues: {
          HPPercentageToProcAt: [[1, 0.4]],
          MissingHPHeal: [[1, 0.15]],
          AttackDamage: [[1, 0.1]],
          Armor: [[1, 20]]
        }
      }
    ]
  }, { tftSet: "TFTSet19", locale: "zh_cn" });

  const edge = pbeDetails.items.get("DA_EdgeOfNight");
  assert.ok(edge);
  assert.match(edge.effect, /\+10%攻击力/);
  assert.match(edge.effect, /\+20护甲/);
  assert.match(edge.effect, /在40%生命值时.*回复15%已损失生命值/);

  const registry = new ToolRegistry(createStructuredToolDefinitions());
  const toolExecutor = new ToolExecutor({ registry });
  const tftHandlers = createTftToolHandlers({
    seasonContext: { id: "set19-pbe", currentPatch: "current" },
    loadOfficialEntityDetails: async () => pbeDetails,
    loadOfficialItemDetails: async () => pbeDetails.items
  });
  const handlersMap = tftHandlers.handlers ?? tftHandlers;
  const itemDetailEv = await handlersMap.item_details({ apiName: "DA_EdgeOfNight" });
  assert.equal(itemDetailEv.status, "found");
  assert.match(itemDetailEv.facts.effect, /40%生命值/);

  let step = 0;
  let seq = 0;
  const loop = new ReactLoop({
    registry,
    toolExecutor,
    decisionProvider: async () => {
      step += 1;
      if (step === 1) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "call_tool",
            tool: "entity_catalog_query",
            arguments: { entityType: "item", filters: { names: ["夜之锋刃"] } },
            purposeCode: "retrieve_entity_details"
          }
        };
      }
      if (step === 2) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "call_tool",
            tool: "item_carrier_rankings",
            arguments: { item: "DA_EdgeOfNight" },
            purposeCode: "retrieve_current_statistics"
          }
        };
      }
      if (step === 3) {
        return {
          action: {
            schemaVersion: "react-action.v1",
            type: "call_tool",
            tool: "item_details",
            arguments: { apiName: "DA_EdgeOfNight" },
            purposeCode: "retrieve_entity_details"
          }
        };
      }
      return {
        action: {
          schemaVersion: "react-action.v1",
          type: "finish",
          answer: "夜之锋刃在40%生命值时可短暂不可被选取并回复15%已损失生命值；当前亚索携带样本1200场，前四率56.2%，平均名次4.12。",
          evidenceIds: ["ev-2", "ev-3"],
          reasonCode: "sufficient_evidence",
          narrative: null
        }
      };
    },
    handlers: {
      entity_catalog_query: async () => ({
        type: "entity_catalog_results",
        entityType: "item",
        updatedAt: freshNow,
        resolution: {
          status: "resolved",
          requests: [{
            input: "夜之锋刃",
            status: "resolved",
            candidates: [{ apiName: "DA_EdgeOfNight", name: "夜之锋刃", category: "ordinary_completed" }]
          }]
        },
        results: [{ apiName: "DA_EdgeOfNight", name: "夜之锋刃", category: "ordinary_completed" }]
      }),
      item_carrier_rankings: async () => ({
        type: "item_carrier_rankings",
        updatedAt: freshNow,
        item: { apiName: "DA_EdgeOfNight", name: "夜之锋刃" },
        carriers: [{ unit: { apiName: "DA_Yasuo19", name: "亚索" }, stats: { games: 1200, avg: 4.12, top4: 56.2, win: 14.5 } }],
        source: { provider: "metatft", updatedAt: freshNow }
      }),
      item_details: handlersMap.item_details
    }
  });

  const result = await loop.run({
    input: "夜之锋刃",
    seasonContextId: "set19-pbe",
    messages: [
      { role: "user", content: "夜之锋刃适合谁带" },
      { role: "assistant", content: "“夜之锋刃”可能指多件装备，请确认具体装备：夜之锋刃、光明版夜之锋刃。" }
    ]
  }, {
    createEvidenceId: () => `ev-${++seq}`
  });

  assert.equal(result.status, "completed");
  assert.match(result.answer, /夜之锋刃/);
  assert.match(result.answer, /亚索/);
});

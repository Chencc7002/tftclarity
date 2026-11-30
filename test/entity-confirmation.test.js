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

import test from "node:test";
import assert from "node:assert/strict";
import {
  AnonymousAccessService,
  anonymousScopeKey,
  resolveAnonymousAccessConfig
} from "../src/access/anonymous-access.js";
import {
  calculateEquivalentTokens,
  estimateEquivalentTokenCostCny
} from "../src/core/admin-dashboard-metrics.js";
import { createCatalog, MemoryCacheStore } from "../src/index.js";
import {
  createSmallWindowRuntime,
  createSmallWindowRuntimeAsync,
  handleAdminDashboardRequest,
  handlePreferencesRequest,
  handleReactChatRequest,
  handleRecommendRequest,
  loadSmallWindowPreferences,
  startSmallWindowServer
} from "../src/app/small-window-server.js";

const SECRET = "test-secret-that-is-longer-than-thirty-two-characters";

function responseStub() {
  return {
    headers: new Map(),
    setHeader(name, value) {
      this.headers.set(String(name).toLowerCase(), value);
    }
  };
}

function cookieHeader(setCookie) {
  return String(setCookie).split(";", 1)[0];
}

test("anonymous access issues and validates a signed visitor cookie", () => {
  const service = new AnonymousAccessService({
    enabled: true,
    secret: SECRET,
    secureCookies: false
  });
  const firstResponse = responseStub();
  const first = service.identify({ headers: {}, socket: { remoteAddress: "127.0.0.1" } }, firstResponse);
  assert.equal(first.anonymous, true);
  assert.match(firstResponse.headers.get("set-cookie"), /HttpOnly/);
  assert.match(firstResponse.headers.get("set-cookie"), /SameSite=Lax/);

  const secondResponse = responseStub();
  const second = service.identify({
    headers: { cookie: cookieHeader(firstResponse.headers.get("set-cookie")) },
    socket: { remoteAddress: "127.0.0.1" }
  }, secondResponse);
  assert.equal(second.id, first.id);
  assert.equal(second.scope, first.scope);
  assert.equal(secondResponse.headers.has("set-cookie"), false);
});

test("anonymous LLM quota is enforced per visitor without disabling local mode", () => {
  let now = Date.parse("2026-07-15T10:00:00.000Z");
  const service = new AnonymousAccessService({
    enabled: true,
    secret: SECRET,
    visitorDailyLimit: 2,
    ipDailyLimit: 10,
    globalDailyLimit: 20,
    now: () => now
  });
  const response = responseStub();
  const visitor = service.identify({ headers: {}, socket: { remoteAddress: "10.0.0.1" } }, response);

  assert.equal(service.quota(visitor).remaining, 2);
  assert.equal(service.reserveLlmUse(visitor).remaining, 1);
  assert.equal(service.reserveLlmUse(visitor).remaining, 0);
  assert.throws(() => service.reserveLlmUse(visitor), { code: "llm_quota_exceeded" });

  now += 24 * 60 * 60 * 1000;
  assert.equal(service.quota(visitor).remaining, 2);

  const local = new AnonymousAccessService({ enabled: false });
  const localVisitor = local.identify({ headers: {}, socket: {} }, responseStub());
  assert.equal(localVisitor.scope, null);
  assert.doesNotThrow(() => local.reserveLlmUse(localVisitor));
});

test("anonymous preference keys isolate visitors while shared caches remain reusable", async () => {
  const runtime = { cacheStore: new MemoryCacheStore() };
  await handlePreferencesRequest({ preferences: { minSamples: 500 } }, runtime, "visitor-a");
  await handlePreferencesRequest({ preferences: { minSamples: 200 } }, runtime, "visitor-b");

  assert.equal((await loadSmallWindowPreferences(runtime, "visitor-a")).minSamples, 500);
  assert.equal((await loadSmallWindowPreferences(runtime, "visitor-b")).minSamples, 200);
  assert.equal((await loadSmallWindowPreferences(runtime, "visitor-c")).minSamples, 100);
  assert.equal(
    runtime.cacheStore.getUserPreference(anonymousScopeKey("visitor-a", "small_window")).value.minSamples,
    500
  );
});

test("public HTTP mode keeps two browser visitors isolated", async () => {
  const runtime = createSmallWindowRuntime({
    cacheStore: new MemoryCacheStore(),
    catalog: createCatalog(),
    fetchItems: false,
    adminToken: "test-admin-token"
  });
  runtime.accessService = new AnonymousAccessService({
    enabled: true,
    secret: SECRET,
    secureCookies: false,
    requestsPerMinute: 50
  });
  const started = await startSmallWindowServer({
    runtime,
    host: "127.0.0.1",
    port: 0,
    prewarmCatalog: false
  });
  try {
    const firstAccess = await fetch(`${started.url}api/access`);
    const firstCookie = cookieHeader(firstAccess.headers.get("set-cookie"));
    assert.equal((await firstAccess.json()).access.quota.remaining, 10);
    const read = async (route, headers = {}) => (await fetch(started.url + route, { headers })).json();
    const publicStatus = await read("api/runtime");
    assert.deepEqual(publicStatus.runtime, { publicMode: true, routing: { reactChatEnabled: false } });
    assert.ok((await read("api/runtime", { authorization: "Bearer test-admin-token" })).runtime.cache);
    assert.deepEqual(await read("api/ready"), { ok: true });
    assert.equal((await fetch(started.url + "api/dependencies")).status, 404);
    for (const path of ["api/recommend", "api/recommend/stream"]) {
      const response = await fetch(started.url + path, {
        method: "POST", headers: { cookie: firstCookie, "content-type": "application/json" },
        body: JSON.stringify({ input: "你好", locale: "zh-CN" })
      });
      assert.equal(response.status, 200);
      const body = await response.text();
      assert.doesNotMatch(body, /"(?:executionPlan|taskFrame|answerModeRoute|executionTrace|providerFallback|bridgeMode)"\s*:/);
      const lines = body.trim().split("\n").map(line => JSON.parse(line));
      assert.equal((lines.at(-1).payload ?? lines.at(-1)).ok, true);
    }

    const saved = await fetch(`${started.url}api/preferences`, {
      method: "POST",
      headers: { cookie: firstCookie, "content-type": "application/json" },
      body: JSON.stringify({ preferences: { minSamples: 500 } })
    });
    assert.equal(saved.status, 200);

    const firstPreferences = await fetch(`${started.url}api/preferences`, {
      headers: { cookie: firstCookie }
    }).then((response) => response.json());
    const secondPreferences = await fetch(`${started.url}api/preferences`)
      .then((response) => response.json());
    assert.equal(firstPreferences.preferences.minSamples, 500);
    assert.equal(secondPreferences.preferences.minSamples, 100);

    const hiddenMaintenance = await fetch(`${started.url}api/entity-aliases`, {
      headers: { cookie: firstCookie }
    });
    assert.equal(hiddenMaintenance.status, 404);

    const hiddenFeedbackStats = await fetch(`${started.url}api/admin/feedback/stats`, {
      headers: { cookie: firstCookie }
    });
    assert.equal(hiddenFeedbackStats.status, 404);

    const feedbackStats = await fetch(`${started.url}api/admin/feedback/stats`, {
      headers: {
        cookie: firstCookie,
        authorization: "Bearer test-admin-token"
      }
    });
    assert.equal(feedbackStats.status, 200);
    assert.equal((await feedbackStats.json()).stats.total, 0);
  } finally {
    await new Promise((resolve, reject) => started.server.close((error) => error ? reject(error) : resolve()));
  }
});

test("equivalent token calculation weights cached input, uncached input, and output by model cost", () => {
  // doubao-seed-2-0-mini: cached 0.2x, uncached 1x, output 10x.
  const doubaoEq = calculateEquivalentTokens("doubao-seed-2-0-mini", {
    cachedInputTokens: 10_000,
    uncachedInputTokens: 2_000,
    outputTokens: 500
  });
  assert.ok(doubaoEq >= 8_990 && doubaoEq <= 9_010, `expected ~9000 eq tokens, got ${doubaoEq}`);

  // 300K eq tokens ≈ ¥0.06/day; 5M eq tokens ≈ ¥1.00/day (¥30/month).
  assert.equal(estimateEquivalentTokenCostCny(300_000), 0.06);
  assert.equal(estimateEquivalentTokenCostCny(5_000_000), 1.0005);

  // Higher-cost models scale proportionally to preserve the same RMB budget ceiling.
  const deepseekEq = calculateEquivalentTokens("deepseek-v4-flash", {
    cachedInputTokens: 0,
    uncachedInputTokens: 1_000,
    outputTokens: 0
  });
  assert.ok(deepseekEq > 5_000, `expected deepseek uncached input to weigh >5x doubao, got ${deepseekEq}`);
});

test("token quota config defaults to 300K visitor / 600K IP / 5M global daily limits", () => {
  const explicit = resolveAnonymousAccessConfig({}, {
    TFT_AGENT_PUBLIC_MODE: "true",
    TFT_AGENT_VISITOR_SECRET: SECRET,
    TFT_AGENT_LLM_QUOTA_MODE: "tokens"
  });
  assert.equal(explicit.quotaMode, "tokens");
  assert.equal(explicit.visitorDailyTokenLimit, 300_000);
  assert.equal(explicit.ipDailyTokenLimit, 600_000);
  assert.equal(explicit.globalDailyTokenLimit, 5_000_000);
  assert.equal(explicit.maxRequestTokens, 80_000);

  const autoDetected = resolveAnonymousAccessConfig({}, {
    TFT_AGENT_PUBLIC_MODE: "true",
    TFT_AGENT_VISITOR_SECRET: SECRET,
    TFT_AGENT_VISITOR_DAILY_TOKEN_LIMIT: "250000"
  });
  assert.equal(autoDetected.quotaMode, "tokens");
  assert.equal(autoDetected.visitorDailyTokenLimit, 250_000);
  assert.equal(autoDetected.globalDailyTokenLimit, 5_000_000);
});

test("token quota enforces visitor, IP, and global limits and resets daily across memory and Redis store", async () => {
  let now = Date.parse("2026-07-15T10:00:00.000Z");
  const service = new AnonymousAccessService({
    enabled: true,
    secret: SECRET,
    quotaMode: "tokens",
    visitorDailyTokenLimit: 300_000,
    ipDailyTokenLimit: 400_000,
    globalDailyTokenLimit: 500_000,
    now: () => now
  });
  const visitorA = service.identify({ headers: {}, socket: { remoteAddress: "10.0.0.1" } }, responseStub());
  const visitorB = service.identify({ headers: {}, socket: { remoteAddress: "10.0.0.1" } }, responseStub());

  assert.equal(service.quota(visitorA).mode, "tokens");
  assert.equal(service.quota(visitorA).displayLimit, 300);
  assert.equal(service.quota(visitorA).displayRemaining, 300);

  // Pre-flight check does not deduct tokens yet.
  assert.equal(service.reserveLlmUse(visitorA).used, 0);

  // Deduct 150K twice -> reaches 300K visitor cap.
  service.recordLlmTokenUsage(visitorA, 150_000);
  assert.equal(service.quota(visitorA).displayRemaining, 150);
  assert.equal(service.quota(visitorA).percentRemaining, 50);

  service.recordLlmTokenUsage(visitorA, 150_000);
  assert.equal(service.quota(visitorA).remaining, 0);
  assert.equal(service.quota(visitorA).displayRemaining, 0);
  assert.throws(() => service.reserveLlmUse(visitorA), { code: "llm_quota_exceeded" });

  // Second visitor on the same IP shares the 400K IP daily limit (300K already used by visitorA).
  assert.doesNotThrow(() => service.reserveLlmUse(visitorB));
  service.recordLlmTokenUsage(visitorB, 100_000);
  assert.throws(() => service.reserveLlmUse(visitorB), { code: "llm_quota_exceeded" });

  const globalBeforeReset = await service.globalQuotaStatus();
  assert.equal(globalBeforeReset.mode, "tokens");
  assert.equal(globalBeforeReset.used, 400_000);
  assert.equal(globalBeforeReset.limit, 500_000);
  assert.equal(globalBeforeReset.percentUsed, 80);

  // Next UTC day resets all daily buckets.
  now += 24 * 60 * 60 * 1000;
  assert.equal(service.quota(visitorA).remaining, 300_000);
  assert.doesNotThrow(() => service.reserveLlmUse(visitorA));

  // Verify Redis-compatible store contract (checkQuota + consumeQuota + getQuotaCount).
  const redisData = new Map();
  const keyFor = ({ type, hash, date }) => `${type}:${hash}:${date}`;
  const fakeRedisStore = {
    async checkQuota(subjects) {
      return subjects.every((s) => s.limit > 0 && (redisData.get(keyFor(s)) ?? 0) < s.limit);
    },
    async consumeQuota(subjects, amount) {
      let first = 0;
      subjects.forEach((s, idx) => {
        const next = (redisData.get(keyFor(s)) ?? 0) + amount;
        redisData.set(keyFor(s), next);
        if (idx === 0) first = next;
      });
      return first;
    },
    async getQuotaCount(type, hash, date) {
      return redisData.get(keyFor({ type, hash, date })) ?? 0;
    }
  };
  const redisService = new AnonymousAccessService({
    enabled: true,
    secret: SECRET,
    quotaMode: "tokens",
    visitorDailyTokenLimit: 50_000,
    ipDailyTokenLimit: 100_000,
    globalDailyTokenLimit: 200_000,
    rateLimitStore: fakeRedisStore,
    now: () => now
  });
  const redisVisitor = redisService.identify({ headers: {}, socket: { remoteAddress: "10.0.0.2" } }, responseStub());
  const preflight = await redisService.reserveLlmUse(redisVisitor);
  assert.equal(preflight.remaining, 50_000);
  const afterUse = await redisService.recordLlmTokenUsage(redisVisitor, 50_000);
  assert.equal(afterUse.remaining, 0);
  await assert.rejects(() => redisService.reserveLlmUse(redisVisitor), { code: "llm_quota_exceeded" });
});

test("ReAct chat settles real equivalent token usage, blocks when exhausted, and keeps Quick Tasks free", async () => {
  const accessService = new AnonymousAccessService({
    enabled: true,
    secret: SECRET,
    quotaMode: "tokens",
    visitorDailyTokenLimit: 25_000,
    ipDailyTokenLimit: 100_000,
    globalDailyTokenLimit: 5_000_000,
    maxRequestTokens: 80_000
  });
  const visitor = accessService.identify({ headers: {}, socket: { remoteAddress: "10.0.0.9" } }, responseStub());

  let providerCalls = 0;
  let runtime;
  runtime = createSmallWindowRuntime({
    cacheStore: new MemoryCacheStore(),
    fetchItems: false,
    accessService,
    reactDecisionProvider: async (request) => {
      providerCalls += 1;
      if (providerCalls === 1) {
        runtime.recordLlmUsageEvent?.("react_decision", {
          model: "doubao-seed-2-0-mini",
          usage: { cachedInputTokens: 5_000, uncachedInputTokens: 10_000, outputTokens: 500 } // ~16,000 eq tokens
        });
        return {
          schemaVersion: "react-action.v1",
          type: "call_tool",
          tool: "unit_details",
          arguments: { apiName: "TFT18_Xayah" },
          purposeCode: "retrieve_entity_details"
        };
      }
      runtime.recordLlmUsageEvent?.("react_decision", {
        model: "doubao-seed-2-0-mini",
        usage: { cachedInputTokens: 10_000, uncachedInputTokens: 5_000, outputTokens: 500 } // ~12,000 eq tokens
      });
      return {
        schemaVersion: "react-action.v1",
        type: "finish",
        answer: "霞的技能是羽刃。",
        evidenceIds: request.state.evidence.length ? [request.state.evidence[0].evidenceId] : [],
        reasonCode: "sufficient_evidence"
      };
    },
    reactToolHandlers: {
      unit_details: async () => ({ results: [{ apiName: "TFT18_Xayah" }] })
    }
  });

  const first = await handleReactChatRequest({ input: "霞的技能是什么？" }, runtime, {
    visitor,
    accessService
  });
  assert.equal(first.statusCode, 200);
  // Step 1 (~16,000) + Step 2 (~12,000) = ~28,000 >= 25,000 visitor cap.
  assert.equal(first.payload.access.quota.mode, "tokens");
  assert.ok(first.payload.access.quota.used >= 27_900 && first.payload.access.quota.used <= 28_100);
  assert.equal(first.payload.access.quota.remaining, 0);

  // Next AI chat request is blocked with 429 llm_quota_exceeded.
  const blocked = await handleReactChatRequest({ input: "再问一个问题" }, runtime, {
    visitor,
    accessService
  });
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.payload.code, "llm_quota_exceeded");

  // Deterministic non-LLM recommendation/system greeting still works with 0 token cost.
  const quick = await handleRecommendRequest({ input: "你好", locale: "zh-CN" }, runtime, {
    visitor,
    accessService
  });
  assert.equal(quick.statusCode, 200);
  assert.equal(quick.payload.ok, true);

  // Admin dashboard reports global token quota budget and usage.
  const adminRes = await handleAdminDashboardRequest(runtime, { days: 7 });
  assert.equal(adminRes.ok, true);
  assert.equal(adminRes.dashboard.runtime.access.mode, "tokens");
  assert.equal(adminRes.dashboard.runtime.access.globalDailyLimit, 5_000_000);
  assert.equal(adminRes.dashboard.runtime.access.visitorDailyLimit, 25_000);
  assert.ok(adminRes.dashboard.runtime.access.used >= 27_900);
  assert.equal(adminRes.dashboard.runtime.access.estimatedDailyBudgetCny, 1.0005);
});

test("real onRequestLog telemetry settles weighted token quota and per-request fuse halts runaway loops", async () => {
  const accessService = new AnonymousAccessService({
    enabled: true,
    secret: SECRET,
    quotaMode: "tokens",
    visitorDailyTokenLimit: 300_000,
    ipDailyTokenLimit: 600_000,
    globalDailyTokenLimit: 5_000_000,
    maxRequestTokens: 20_000
  });
  const visitor = accessService.identify({ headers: {}, socket: { remoteAddress: "10.0.0.15" } }, responseStub());

  let fetchCalls = 0;
  const runtime = await createSmallWindowRuntimeAsync({
    cacheStore: new MemoryCacheStore(),
    fetchItems: false,
    accessService,
    reactChatMode: "on",
    reactDecisionFetch: async () => {
      fetchCalls += 1;
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            model: "doubao-seed-2-0-mini",
            usage: {
              prompt_tokens: 15_000,
              prompt_tokens_details: { cached_tokens: 5_000 },
              completion_tokens: 1_200
            }, // 5k*0.2 + 10k*1 + 1.2k*10 = ~23,000 eq tokens (> 20,000 fuse!)
            choices: [{
              message: {
                content: JSON.stringify({
                  schemaVersion: "react-action.v1",
                  type: "call_tool",
                  tool: "unit_details",
                  arguments: { apiName: "TFT18_Xayah" },
                  purposeCode: "retrieve_entity_details"
                })
              }
            }]
          };
        }
      };
    },
    reactToolHandlers: {
      unit_details: async () => ({ results: [{ apiName: "TFT18_Xayah" }] })
    }
  }, {
    TFT_AGENT_LLM_MODE: "auto",
    TFT_AGENT_LLM_PROVIDER: "chat",
    TFT_AGENT_LLM_ENDPOINT: "https://example.invalid/v1/chat/completions",
    TFT_AGENT_LLM_MODEL: "doubao-seed-2-0-mini",
    TFT_AGENT_LLM_API_KEY: "test-key"
  });

  const response = await handleReactChatRequest({ input: "霞的技能是什么？" }, runtime, {
    visitor,
    accessService
  });

  // Step 1 burned ~23,000 eq tokens -> exceeded 20,000 maxRequestTokens fuse before Step 2.
  assert.equal(fetchCalls, 1);
  assert.equal(response.statusCode, 429);
  assert.equal(response.payload.code, "llm_quota_exceeded");
  assert.ok(response.payload.access.quota.used >= 22_900 && response.payload.access.quota.used <= 23_100);
  assert.equal(response.payload.access.quota.displayLimit, 300);
  assert.equal(response.payload.access.quota.displayRemaining, 277);
});

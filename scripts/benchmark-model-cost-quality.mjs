import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { config as loadDotenv } from "dotenv";
import { loadLocalEnvironment } from "../src/config/load-env.js";
import { createReactDecisionProvider } from "../src/react/react-decision-provider.js";
import { createStructuredToolDefinitions } from "../src/agent/tools/definitions.js";
import { DEFAULT_SEASON_CONTEXT_ID } from "../src/season/season-context.js";

const envFileArg = process.argv.find((arg) => arg.startsWith("--env-file="));
if (envFileArg) {
  loadDotenv({ path: envFileArg.slice("--env-file=".length), quiet: true });
} else {
  loadLocalEnvironment();
}

// Reference unit pricing in USD per 1M tokens (AIHubMix live rates where applicable).
const DEFAULT_PRICING_PER_1M = {
  "qwen3.7-flash": { input: 0.0282, cachedInput: 0.0056, output: 0.1128 },
  "qwen-turbo-latest": { input: 0.046, cachedInput: 0.0092, output: 0.092 },
  "qwen-flash": { input: 0.0205, cachedInput: 0.0041, output: 0.2055 },
  "qwen3.5-flash": { input: 0.0282, cachedInput: 0.0028, output: 0.282 },
  "Doubao-1.5-lite-32k": { input: 0.0411, cachedInput: 0.0082, output: 0.0822 },
  "doubao-seed-1-6-flash": { input: 0.0205, cachedInput: 0.0041, output: 0.2055 },
  "Doubao-1.5-pro-32k": { input: 0.1096, cachedInput: 0.0219, output: 0.274 },
  "deepseek-v4-flash": { input: 0.142, cachedInput: 0.0284, output: 0.284 },
  "deepseek-v4.1-flash-1017": { input: 0.0704, cachedInput: 0.0141, output: 0.2816 },
  "deepseek-flash": { input: 0.15, cachedInput: 0.003, output: 0.60 },
  "deepseek-chat": { input: 0.27, cachedInput: 0.07, output: 1.10 },
  "tngtech/DeepSeek-R1T-Chimera": { input: 0.02, cachedInput: 0.02, output: 0.02 },
  "cc-minimax-m2.7-highspeed": { input: 0.10, cachedInput: 0.10, output: 0.10 },
  "gemini-2.5-flash-lite": { input: 0.10, cachedInput: 0.025, output: 0.40 },
  "gpt-4.1-nano": { input: 0.10, cachedInput: 0.025, output: 0.40 },
  "gpt-5-nano": { input: 0.05, cachedInput: 0.005, output: 0.40 },
  "gpt-4.1-mini": { input: 0.40, cachedInput: 0.10, output: 1.60 },
  "glm-4-flash": { input: 0.10, cachedInput: 0.10, output: 0.10 }
};

const SAMPLE_BUILD_EVIDENCE = {
  evidenceId: "ev-build-1",
  toolName: "unit_builds",
  value: {
    type: "unit_build_rankings",
    unit: { apiName: "DA_Jhin19", name: "烬" },
    cards: [
      {
        title: "主流方案",
        winner: true,
        items: [
          { apiName: "TFT_Item_Deathblade", name: "杀人剑" },
          { apiName: "TFT_Item_InfinityEdge", name: "无尽" },
          { apiName: "TFT_Item_LastWhisper", name: "轻语" }
        ],
        stats: { top4: 72.4, win: 25.1, avg: 3.24, games: 27411 }
      },
      {
        title: "表现最佳备选",
        winner: false,
        items: [
          { apiName: "TFT_Item_InfinityEdge", name: "无尽" },
          { apiName: "TFT_Item_LastWhisper", name: "轻语" },
          { apiName: "TFT_Item_PowerGauntlet", name: "强袭者的链枷" }
        ],
        stats: { top4: 74.2, win: 26.8, avg: 3.15, games: 5713 }
      }
    ]
  }
};

const SAMPLE_EMBLEM_EVIDENCE = {
  evidenceId: "ev-emblem-1",
  toolName: "emblem_rankings",
  value: {
    type: "emblem_rankings",
    rankings: [
      { rank: 1, name: "音乐制作人纹章", avgPlacement: 3.68, top4Rate: 63.5, games: 8420 },
      { rank: 2, name: "爵士乐纹章", avgPlacement: 3.81, top4Rate: 60.2, games: 6190 },
      { rank: 3, name: "心之钢纹章", avgPlacement: 3.92, top4Rate: 58.1, games: 5210 }
    ]
  }
};

const BENCHMARK_CASES = [
  { id: "c01", category: "unit_build", question: "蒙多医生两星出什么装备最好？", expectedTools: ["entity_catalog_query", "unit_builds", "unit_builds_batch"] },
  { id: "c02", category: "unit_artifact", question: "蒙多医生带什么神器最合适？", expectedTools: ["entity_catalog_query", "unit_builds"] },
  { id: "c03", category: "emblem_ranking", question: "S19 金铲铲可合成转职排行前三是哪些？", expectedTools: ["emblem_rankings"] },
  { id: "c04", category: "emblem_exclude", question: "排除史密奇后 S19 转职强度怎么排？", expectedTools: ["entity_catalog_query", "emblem_rankings"] },
  { id: "c05", category: "comp_trends", question: "今天有哪些上升最快的阵容？", expectedTools: ["comps_trends"] },
  { id: "c06", category: "comp_analysis", question: "爵士乐希瓦娜现在还能玩吗？", expectedTools: ["comps_analysis", "comps_rankings"] },
  { id: "c07", category: "item_carriers", question: "羊刀这赛季最适合哪些棋子？", expectedTools: ["entity_catalog_query", "item_carrier_rankings"] },
  { id: "c08", category: "item_comparison", question: "霞带无尽还是巨杀更好？", expectedTools: ["entity_catalog_query", "unit_builds"] },
  { id: "c09", category: "tactical_pos", question: "古典乐锤石怎么站位，拿什么海克斯？", expectedTools: ["comps_rankings"] },
  { id: "c10", category: "direct_chat", question: "你好，你能帮我查什么？", expectedType: "finish" },
  {
    id: "c11",
    category: "grounded_build_finish",
    question: "烬两星怎么出装？",
    expectedType: "finish",
    expectedEvidenceId: "ev-build-1",
    expectedAnswerSubstrings: ["杀人剑", "72.4"],
    evidence: [SAMPLE_BUILD_EVIDENCE],
    transcript: [{ type: "observation", value: { type: "tool_result", evidence: SAMPLE_BUILD_EVIDENCE } }]
  },
  {
    id: "c12",
    category: "grounded_emblem_finish",
    question: "S19 转职排行前三有哪些？",
    expectedType: "finish",
    expectedEvidenceId: "ev-emblem-1",
    expectedAnswerSubstrings: ["音乐制作人纹章", "3.68"],
    evidence: [SAMPLE_EMBLEM_EVIDENCE],
    transcript: [{ type: "observation", value: { type: "tool_result", evidence: SAMPLE_EMBLEM_EVIDENCE } }]
  }
];

function parseArgs(argv) {
  const args = {
    live: false,
    models: "",
    season: DEFAULT_SEASON_CONTEXT_ID,
    endpoint: process.env.OPENAI_BASE_URL ?? "https://api.deepseek.com/v1",
    apiKey: process.env.OPENAI_API_KEY ?? "",
    apiKeyFile: "",
    outputDir: ".cache/model-benchmark"
  };
  for (const arg of argv) {
    if (arg === "--live") args.live = true;
    else if (arg.startsWith("--models=")) args.models = arg.slice("--models=".length);
    else if (arg.startsWith("--season=")) args.season = arg.slice("--season=".length);
    else if (arg.startsWith("--endpoint=")) args.endpoint = arg.slice("--endpoint=".length);
    else if (arg.startsWith("--api-key=")) args.apiKey = arg.slice("--api-key=".length);
    else if (arg.startsWith("--api-key-file=")) args.apiKeyFile = arg.slice("--api-key-file=".length);
    else if (arg.startsWith("--output-dir=")) args.outputDir = arg.slice("--output-dir=".length);
  }
  return args;
}

function normalizeEndpoint(raw) {
  const value = String(raw ?? "").trim();
  if (/\/chat\/completions\/?$/iu.test(value)) return value.replace(/\/+$/u, "");
  return `${value.replace(/\/+$/u, "")}/chat/completions`;
}

export function estimateCostUsd(model, usage = {}, pricingTable = DEFAULT_PRICING_PER_1M) {
  const rate = pricingTable[model] ?? pricingTable["deepseek-v4-flash"];
  const cached = Number(usage.cachedInputTokens ?? 0);
  const uncached = Number(usage.uncachedInputTokens ?? 0);
  const output = Number(usage.outputTokens ?? 0);
  return (
    (cached * rate.cachedInput)
    + (uncached * rate.input)
    + (output * rate.output)
  ) / 1_000_000;
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(1));
}

function createMockFetchForModel(model) {
  let step = 0;
  return async (_url, init) => {
    step += 1;
    const body = JSON.parse(init.body);
    const userMessages = body.messages
      .filter((m) => m.role === "user")
      .map((m) => String(m.content ?? ""));
    const fullUserText = userMessages.join("\n");
    const firstUserText = userMessages[0] ?? "";
    const action = fullUserText.includes('"ev-build-1"')
      ? {
          schemaVersion: "react-action.v1",
          type: "finish",
          answer: "烬两星主流出装为杀人剑、无尽、轻语，前四率 72.4%，平均名次 3.24。",
          evidenceIds: ["ev-build-1"],
          reasonCode: "sufficient_evidence",
          narrative: null
        }
      : fullUserText.includes('"ev-emblem-1"')
        ? {
            schemaVersion: "react-action.v1",
            type: "finish",
            answer: "S19 转职排行前三为音乐制作人纹章（平均名次 3.68）、爵士乐纹章（3.81）与心之钢纹章（3.92）。",
            evidenceIds: ["ev-emblem-1"],
            reasonCode: "sufficient_evidence",
            narrative: null
          }
        : firstUserText.includes("你能帮我查什么")
          ? { schemaVersion: "react-action.v1", type: "finish", answer: "我可以查询阵容排行、棋子出装、转职强度和装备对比。", evidenceIds: [], reasonCode: "direct_answer", narrative: null }
          : firstUserText.includes("上升最快")
            ? { schemaVersion: "react-action.v1", type: "call_tool", tool: "comps_trends", arguments: { direction: "rising" }, purposeCode: "retrieve_current_statistics" }
            : firstUserText.includes("转职")
              ? { schemaVersion: "react-action.v1", type: "call_tool", tool: "emblem_rankings", arguments: {}, purposeCode: "retrieve_current_statistics" }
              : firstUserText.includes("还能玩吗")
                ? { schemaVersion: "react-action.v1", type: "call_tool", tool: "comps_analysis", arguments: { mention: "爵士乐希瓦娜" }, purposeCode: "retrieve_current_statistics" }
                : firstUserText.includes("站位")
                  ? { schemaVersion: "react-action.v1", type: "call_tool", tool: "comps_rankings", arguments: { mention: "古典乐锤石" }, purposeCode: "retrieve_current_statistics" }
                  : { schemaVersion: "react-action.v1", type: "call_tool", tool: "entity_catalog_query", arguments: { entityType: "unit", filters: { names: ["蒙多医生"] } }, purposeCode: "retrieve_entity_details" };
    const cached = step === 1 ? 0 : 2850;
    const uncached = step === 1 ? 3100 : 260;
    return {
      ok: true,
      async json() {
        return {
          choices: [{ message: { content: JSON.stringify(action) } }],
          usage: {
            prompt_tokens: cached + uncached,
            prompt_cache_hit_tokens: cached,
            prompt_cache_miss_tokens: uncached,
            completion_tokens: 48
          }
        };
      }
    };
  };
}

export async function evaluateModel(
  model,
  {
    live,
    endpoint,
    apiKey,
    toolCatalog,
    seasonContextId = DEFAULT_SEASON_CONTEXT_ID,
    fetchImpl
  }
) {
  const logs = [];
  const provider = createReactDecisionProvider({
    endpoint: normalizeEndpoint(endpoint),
    model,
    apiKey: live ? apiKey : "mock-key",
    thinkingMode: "disabled",
    timeoutMs: 25_000,
    fetchImpl: fetchImpl ?? (live ? globalThis.fetch : createMockFetchForModel(model)),
    onRequestLog: (entry) => logs.push(entry)
  });

  const durations = [];
  let validCount = 0;
  let firstAttemptValid = 0;
  let toolMatchCount = 0;
  let totalCached = 0;
  let totalUncached = 0;
  let totalOutput = 0;
  const errors = [];

  let groundedMatchCount = 0;
  const groundedTotal = BENCHMARK_CASES.filter((c) => Boolean(c.expectedEvidenceId)).length;
  const mismatches = [];

  for (const item of BENCHMARK_CASES) {
    const started = performance.now();
    try {
      const res = await provider({
        state: {
          question: item.question,
          seasonContextId,
          locale: "zh-CN",
          evidence: item.evidence ?? [],
          transcript: item.transcript ?? []
        },
        toolCatalog
      });
      durations.push(performance.now() - started);
      validCount += 1;
      if (res.telemetry?.attempts === 1) firstAttemptValid += 1;

      let matched = item.expectedType
        ? res.action.type === item.expectedType
        : res.action.type === "call_tool" && item.expectedTools.includes(res.action.tool);
      if (matched && item.expectedEvidenceId) {
        const citedIds = Array.isArray(res.action.evidenceIds) ? res.action.evidenceIds : [];
        const answerText = String(res.action.answer ?? "");
        const citedOk = citedIds.includes(item.expectedEvidenceId);
        const contentOk = (item.expectedAnswerSubstrings ?? []).every((sub) => answerText.includes(sub));
        matched = citedOk && contentOk;
        if (matched) groundedMatchCount += 1;
        else mismatches.push(`${item.id}: finish(cited=${citedOk},content=${contentOk})`);
      } else if (!matched) {
        mismatches.push(`${item.id}: got ${res.action.type}${res.action.tool ? `(${res.action.tool})` : ""}`);
      }
      if (matched) toolMatchCount += 1;
    } catch (error) {
      durations.push(performance.now() - started);
      errors.push(`${item.id}: ${String(error?.message ?? error).slice(0, 180)}`);
    }
  }

  for (const entry of logs) {
    const usage = entry?.usage;
    if (!usage) continue;
    totalCached += Number(usage.cachedInputTokens ?? 0);
    totalUncached += Number(usage.uncachedInputTokens ?? 0);
    totalOutput += Number(usage.outputTokens ?? 0);
  }

  const totalInput = totalCached + totalUncached;
  const cacheHitRatePct = totalInput > 0 ? Number(((totalCached / totalInput) * 100).toFixed(1)) : 0;
  const totalCostUsd = estimateCostUsd(model, {
    cachedInputTokens: totalCached,
    uncachedInputTokens: totalUncached,
    outputTokens: totalOutput
  });
  const costPer1kCallsUsd = Number(((totalCostUsd / BENCHMARK_CASES.length) * 1000).toFixed(4));

  return {
    model,
    cases: BENCHMARK_CASES.length,
    validRatePct: Number(((validCount / BENCHMARK_CASES.length) * 100).toFixed(1)),
    firstAttemptValidPct: Number(((firstAttemptValid / BENCHMARK_CASES.length) * 100).toFixed(1)),
    toolMatchPct: Number(((toolMatchCount / BENCHMARK_CASES.length) * 100).toFixed(1)),
    groundedFinishPct: groundedTotal > 0 ? Number(((groundedMatchCount / groundedTotal) * 100).toFixed(1)) : 100,
    retries: logs.filter((entry) => entry.status === "retry").length,
    cacheHitRatePct,
    p50Ms: percentile(durations, 50),
    p95Ms: percentile(durations, 95),
    costPer1kCallsUsd,
    tokens: { cached: totalCached, uncached: totalUncached, output: totalOutput },
    mismatches,
    errors
  };
}

function renderMarkdown(results, live) {
  const lines = [
    `# Model Cost & Quality Benchmark (${live ? "LIVE" : "MOCK DRY-RUN"})`,
    "",
    "| Model | First-Pass JSON% | Final Valid% | Task Match% | Grounded Finish% | Retries | KV Cache Hit% | P50 (ms) | P95 (ms) | Est. USD / 1k Calls |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|"
  ];
  for (const r of results) {
    lines.push(`| ${r.model} | ${r.firstAttemptValidPct}% | ${r.validRatePct}% | ${r.toolMatchPct}% | ${r.groundedFinishPct}% | ${r.retries} | ${r.cacheHitRatePct}% | ${r.p50Ms} | ${r.p95Ms} | $${r.costPer1kCallsUsd} |`);
  }
  lines.push("");
  return lines.join("\n");
}

async function resolveApiKey(args) {
  if (args.apiKeyFile) {
    const raw = (await readFile(resolve(args.apiKeyFile), "utf8")).trim();
    const firstLine = raw.split(/\r?\n/u).map((line) => line.trim()).find(Boolean) ?? "";
    const eqIndex = firstLine.indexOf("=");
    return eqIndex > 0 && /^[A-Z0-9_]+$/u.test(firstLine.slice(0, eqIndex).trim())
      ? firstLine.slice(eqIndex + 1).trim().replace(/^["']|["']$/gu, "")
      : firstLine;
  }
  return args.apiKey;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const apiKey = await resolveApiKey(args);
  const models = (args.models || "qwen3.7-flash,doubao-seed-1-6-flash,qwen-turbo-latest,Doubao-1.5-lite-32k,deepseek-v4-flash")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  if (args.live && !apiKey) {
    throw new Error("--live requires OPENAI_API_KEY, --api-key=..., or --api-key-file=...");
  }
  const toolCatalog = createStructuredToolDefinitions().map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema
  }));
  const results = [];
  for (const model of models) {
    results.push(await evaluateModel(model, {
      live: args.live,
      endpoint: args.endpoint,
      apiKey,
      seasonContextId: args.season,
      toolCatalog
    }));
  }

  const outDir = resolve(args.outputDir);
  await mkdir(outDir, { recursive: true });
  const md = renderMarkdown(results, args.live);
  const stamp = args.live ? "live" : "mock";
  await writeFile(resolve(outDir, `benchmark-${stamp}.json`), JSON.stringify({ live: args.live, seasonContextId: args.season, results }, null, 2), "utf8");
  await writeFile(resolve(outDir, `benchmark-${stamp}.md`), md, "utf8");
  console.log(md);
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

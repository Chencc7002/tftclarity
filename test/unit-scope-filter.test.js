import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  MemoryCacheStore,
  createCatalog,
  makeQueryCacheKey,
  planMetaTFTItemCarrierBuilds,
  planMetaTFTUnitBuilds
} from "../src/index.js";
import {
  normalizeUnitScopeFilter,
  unitScopeFilterParams
} from "../src/core/unit-scope-filter.js";
import { createStructuredToolDefinitions } from "../src/agent/tools/definitions.js";
import {
  createSmallWindowRuntime,
  handleRecommendRequest
} from "../src/app/small-window-server.js";
import { createLegacySeasonFixture } from "./fixtures/season-context.js";

const GALIO = "DA_Galio19";
const LEONA = "DA_Leona19";
const SMEECH = "DA_Smeech19";
const EMBLEM_A = "DA_EmblemBruiser19";
const EMBLEM_B = "DA_EmblemArcanist19";
const ITEM_STONEPLATE = "DA_GargoyleStoneplate";
const ITEM_WARMOG = "DA_WarmogsArmor";
const ITEM_SUNFIRE = "DA_SunfireCape";

function s19Catalog() {
  return createCatalog({
    units: [
      { apiName: GALIO, zhName: "加里奥", enName: "Galio19", cost: 4, current: true },
      { apiName: LEONA, zhName: "蕾欧娜", enName: "Leona19", cost: 3, current: true },
      { apiName: SMEECH, zhName: "史密奇", enName: "Smeech19", cost: 3, current: true }
    ],
    traits: [],
    items: [
      { apiName: EMBLEM_A, zhName: "斗士纹章", enName: "Bruiser Emblem", category: "emblem", current: true, obtainable: true },
      { apiName: EMBLEM_B, zhName: "法师纹章", enName: "Arcanist Emblem", category: "emblem", current: true, obtainable: true },
      { apiName: ITEM_STONEPLATE, zhName: "石像鬼石板甲", enName: "Gargoyle Stoneplate", category: "ordinary_completed", current: true, obtainable: true },
      { apiName: ITEM_WARMOG, zhName: "狂徒铠甲", enName: "Warmog's Armor", category: "ordinary_completed", current: true, obtainable: true },
      { apiName: ITEM_SUNFIRE, zhName: "日炎斗篷", enName: "Sunfire Cape", category: "ordinary_completed", current: true, obtainable: true }
    ]
  });
}

test("normalizeUnitScopeFilter validates dedup, limits, catalog, overlap, and forbidden units", () => {
  const catalog = s19Catalog();
  const normalized = normalizeUnitScopeFilter(
    { includeUnits: [LEONA, GALIO, LEONA], excludeUnits: [SMEECH] },
    { catalog }
  );
  assert.deepEqual(normalized, {
    includeUnits: [GALIO, LEONA],
    excludeUnits: [SMEECH]
  });
  assert.deepEqual(unitScopeFilterParams(normalized), {
    "sf[0][and][0][unit_unique]": `${GALIO}-1`,
    "sf[0][and][1][unit_unique]": `${LEONA}-1`,
    "sf[0][and][2][unit_unique]": `!${SMEECH}-1`
  });

  assert.throws(
    () => normalizeUnitScopeFilter({ includeUnits: [GALIO], excludeUnits: [GALIO] }, { catalog }),
    /both included and excluded/u
  );
  assert.throws(
    () => normalizeUnitScopeFilter({ includeUnits: [GALIO] }, { catalog, forbiddenUnits: [GALIO] }),
    /target unit/u
  );
  assert.throws(
    () => normalizeUnitScopeFilter({ includeUnits: ["DA_Unknown19"] }, { catalog }),
    /current season catalog/u
  );
  assert.throws(
    () => normalizeUnitScopeFilter({ includeUnits: ["A", "B", "C", "D"] }),
    /at most 3/u
  );
});

test("query planners inject sequential include/exclude sf params across PBE and Live", () => {
  // PBE unit_builds without unit scope keeps stat endpoint
  const pbeUnfiltered = planMetaTFTUnitBuilds({
    queue: "PBE", patch: "current", days: 3, unit: GALIO, starLevel: [2], itemCount: 3
  });
  assert.equal(pbeUnfiltered.path, "/tft-stat-api/unit_detail_items");

  // PBE unit_builds with includeUnits + excludeUnits switches to explorer endpoint
  const pbeFiltered = planMetaTFTUnitBuilds({
    queue: "PBE", patch: "current", days: 3, unit: GALIO, starLevel: [2], itemCount: 3,
    includeUnits: [LEONA], excludeUnits: [SMEECH]
  });
  assert.equal(pbeFiltered.path, `/tft-explorer-api/unit_builds/${GALIO}`);
  assert.equal(pbeFiltered.params.permit_filter_adjustment, "false");
  assert.equal(pbeFiltered.params["sf[0][and][0][unit_unique]"], `${LEONA}-1`);
  assert.equal(pbeFiltered.params["sf[0][and][1][unit_unique]"], `!${SMEECH}-1`);

  // Live unit_builds with both comp and unitScope appends sf indices cleanly without collision
  const liveMerged = planMetaTFTUnitBuilds({
    queue: "1100", patch: "current", days: 3, rankFilter: ["MASTER"], unit: "TFT18_Ahri",
    starLevel: [2], itemCount: 3,
    comp: { status: "applied", value: { id: "TFT18_Ahri&TFT18_Lux|TFT18_Mage_4" } },
    includeUnits: ["TFT18_Sett"],
    excludeUnits: ["TFT18_Zoe"]
  });
  assert.equal(liveMerged.params["sf[0][and][0][unit_unique]"], "TFT18_Ahri-1");
  assert.equal(liveMerged.params["sf[0][and][1][unit_unique]"], "TFT18_Lux-1");
  assert.equal(liveMerged.params["sf[0][and][2][trait]"], "TFT18_Mage_4");
  assert.equal(liveMerged.params["sf[0][and][3][unit_unique]"], "TFT18_Sett-1");
  assert.equal(liveMerged.params["sf[0][and][4][unit_unique]"], "!TFT18_Zoe-1");
  assert.equal(liveMerged.params.permit_filter_adjustment, "false");

  // PBE item carrier builds with includeUnits routes to explorer unit_builds
  const carrierPlan = planMetaTFTItemCarrierBuilds({
    queue: "PBE", patch: "current", days: 3, item: ITEM_STONEPLATE,
    includeUnits: [GALIO], excludeUnits: [SMEECH]
  });
  assert.equal(carrierPlan.endpoint, "unit_builds");
  assert.equal(carrierPlan.params.permit_filter_adjustment, "false");
  assert.equal(carrierPlan.params["sf[0][and][0][unit_unique]"], `${GALIO}-1`);
  assert.equal(carrierPlan.params["sf[0][and][1][unit_unique]"], `!${SMEECH}-1`);
});

test("makeQueryCacheKey isolates unit scope filters without mutating unfiltered keys", () => {
  const base = { seasonContextId: "set19-pbe", intent: "unit_build_rankings", unit: GALIO, days: 3, patch: "current", queue: "PBE" };
  const keyBase = makeQueryCacheKey(base);
  const keyEmpty = makeQueryCacheKey({ ...base, includeUnits: [], excludeUnits: [] });
  const keyIncl = makeQueryCacheKey({ ...base, includeUnits: [LEONA] });
  const keyExcl = makeQueryCacheKey({ ...base, excludeUnits: [SMEECH] });

  assert.equal(keyBase, keyEmpty);
  assert.doesNotMatch(keyBase, /include_units|exclude_units/u);
  assert.notEqual(keyBase, keyIncl);
  assert.notEqual(keyIncl, keyExcl);
});

test("Quick Tasks for emblem rankings, emblem/item carriers, and unit builds support unified includeUnits and excludeUnits", async () => {
  const catalog = s19Catalog();
  const itemDetails = {
    items: new Map([
      [EMBLEM_A, { apiName: EMBLEM_A, name: "斗士纹章", recipe: [{ apiName: "TFT_Item_Spatula" }, { apiName: "TFT_Item_GiantsBelt" }] }],
      [EMBLEM_B, { apiName: EMBLEM_B, name: "法师纹章", recipe: [{ apiName: "TFT_Item_Spatula" }, { apiName: "TFT_Item_NeedlesslyLargeRod" }] }]
    ])
  };
  let lastItemsParams = null;
  const carrierPlans = [];
  let lastUnitBuildPlan = null;

  const runtime = createSmallWindowRuntime({
    seasonContextService: createLegacySeasonFixture(),
    cacheStore: new MemoryCacheStore(),
    catalog,
    fetchOfficialItemDetails: async () => itemDetails,
    metaTFTClient: {
      getItems: async (params) => {
        lastItemsParams = params;
        return {
          data: [
            { items: EMBLEM_A, placement_count: [60, 50, 40, 30, 20, 15, 10, 5] },
            { items: EMBLEM_B, placement_count: [40, 40, 40, 40, 25, 20, 15, 10] }
          ]
        };
      },
      getItemCarrierBuilds: async (plan) => {
        carrierPlans.push(plan);
        if (plan.endpoint === "item_detail") {
          return {
            units_overall: [
              { unit: GALIO, places: [20, 25, 30, 35, 40, 40, 35, 25] },
              { unit: LEONA, places: [20, 25, 30, 35, 40, 40, 35, 25] },
              { unit: SMEECH, places: [20, 25, 30, 35, 40, 40, 35, 25] }
            ]
          };
        }
        return {
          data: [
            { unit_builds: `${GALIO}&${plan.params.item_unique.replace(/-1$/u, "")}|${ITEM_WARMOG}|${ITEM_SUNFIRE}`, placement_count: [60, 50, 40, 30, 20, 10, 5, 5] },
            { unit_builds: `${SMEECH}&${plan.params.item_unique.replace(/-1$/u, "")}|${ITEM_WARMOG}|${ITEM_SUNFIRE}`, placement_count: [50, 40, 30, 25, 15, 10, 5, 5] }
          ]
        };
      },
      getUnitBuilds: async (plan) => {
        lastUnitBuildPlan = plan;
        return {
          data: [
            {
              unit_builds: `${GALIO}&${ITEM_STONEPLATE}|${ITEM_WARMOG}|${ITEM_SUNFIRE}`,
              placement_count: [50, 45, 40, 35, 20, 15, 10, 5]
            }
          ]
        };
      }
    },
    // Empty processed baseline forces PBE item_detail baseline fallback
    compsClient: { getUnitItemsProcessed: async () => ({ units: {} }) }
  });

  // 1. emblem-rankings with includeUnits + excludeUnits + apiNames subset
  const emblemRes = await handleRecommendRequest({
    input: "查询可合成转职强度排行",
    seasonContextId: "set19-pbe",
    preferences: { conclusionMode: "off" },
    quickTask: {
      schemaVersion: "quick-task.v1",
      requestId: "emblem-both",
      id: "emblem-rankings",
      operation: "emblem_rankings",
      arguments: { includeUnits: [GALIO], excludeUnits: [SMEECH], apiNames: [EMBLEM_A] }
    }
  }, runtime);
  assert.equal(emblemRes.statusCode, 200);
  assert.equal(emblemRes.payload.rows.length, 1);
  assert.equal(emblemRes.payload.rows[0].item.apiName, EMBLEM_A);
  assert.equal(lastItemsParams["sf[0][and][0][unit_unique]"], `${GALIO}-1`);
  assert.equal(lastItemsParams["sf[0][and][1][unit_unique]"], `!${SMEECH}-1`);
  assert.match(emblemRes.payload.text, /必含加里奥/);
  assert.match(emblemRes.payload.text, /已排除史密奇/);

  // 2. emblem-carriers on S19 exposes emblemUnitFilter and uses PBE baseline fallback
  const emblemCarriersRes = await handleRecommendRequest({
    input: "常见携带英雄",
    seasonContextId: "set19-pbe",
    preferences: { conclusionMode: "off" },
    quickTask: {
      schemaVersion: "quick-task.v1",
      requestId: "emblem-carrier-both",
      id: "emblem-carriers",
      operation: "emblem_carriers",
      arguments: { item: EMBLEM_A, includeUnits: [LEONA], excludeUnits: [SMEECH] }
    }
  }, runtime);
  assert.equal(emblemCarriersRes.statusCode, 200);
  assert.equal(emblemCarriersRes.payload.emblemUnitFilter?.apiName, SMEECH);
  assert.deepEqual(emblemCarriersRes.payload.query.includeUnits, [LEONA]);
  assert.deepEqual(emblemCarriersRes.payload.query.excludeUnits, [SMEECH]);
  assert.equal(emblemCarriersRes.payload.carriers.length, 1);
  assert.equal(emblemCarriersRes.payload.carriers[0].unit.apiName, GALIO);

  // 3. item-carriers on S19 with emblem item exposes emblemUnitFilter and applies include/exclude
  const itemCarriersRes = await handleRecommendRequest({
    input: `${EMBLEM_A}最适合哪些英雄携带`,
    seasonContextId: "set19-pbe",
    preferences: { conclusionMode: "off" },
    quickTask: {
      schemaVersion: "quick-task.v1",
      requestId: "item-carrier-emblem",
      id: "item-carriers",
      operation: "item_carrier_rankings",
      arguments: { item: EMBLEM_A, includeUnits: [LEONA], excludeUnits: [SMEECH] }
    }
  }, runtime);
  assert.equal(itemCarriersRes.statusCode, 200);
  assert.equal(itemCarriersRes.payload.emblemUnitFilter?.apiName, SMEECH);
  assert.deepEqual(itemCarriersRes.payload.query.includeUnits, [LEONA]);
  assert.deepEqual(itemCarriersRes.payload.query.excludeUnits, [SMEECH]);
  assert.equal(itemCarriersRes.payload.carriers.length, 1);
  assert.equal(itemCarriersRes.payload.carriers[0].unit.apiName, GALIO);

  // 4. unit-build on PBE with includeUnits + excludeUnits routes to Explorer with sf params
  const buildRes = await handleRecommendRequest({
    input: `查询${GALIO}的当前版本最稳三件装备`,
    seasonContextId: "set19-pbe",
    preferences: { conclusionMode: "off", minSamples: 0 },
    quickTask: {
      schemaVersion: "quick-task.v1",
      requestId: "unit-build-scope",
      id: "unit-build",
      operation: "unit_build_rankings",
      arguments: { champion: GALIO, includeUnits: [LEONA], excludeUnits: [SMEECH] }
    }
  }, runtime);
  assert.equal(buildRes.statusCode, 200);
  assert.equal(lastUnitBuildPlan.path, `/tft-explorer-api/unit_builds/${GALIO}`);
  assert.equal(lastUnitBuildPlan.params["sf[0][and][0][unit_unique]"], `${LEONA}-1`);
  assert.equal(lastUnitBuildPlan.params["sf[0][and][1][unit_unique]"], `!${SMEECH}-1`);
  assert.deepEqual(buildRes.payload.query.includeUnits, [LEONA]);
  assert.deepEqual(buildRes.payload.query.excludeUnits, [SMEECH]);
  assert.deepEqual(buildRes.payload.query.includeUnitNames, ["蕾欧娜"]);
  assert.deepEqual(buildRes.payload.query.excludeUnitNames, ["史密奇"]);
});

test("ReAct tool schemas and frontend UI expose shared unit scope filter across all equipment views", () => {
  const defs = new Map(createStructuredToolDefinitions().map((tool) => [tool.name, tool]));
  for (const name of ["emblem_rankings", "emblem_carriers", "item_carrier_rankings", "unit_builds"]) {
    const props = defs.get(name)?.inputSchema?.properties ?? {};
    assert.ok(props.includeUnits, `${name} should define includeUnits schema`);
    assert.ok(props.excludeUnits, `${name} should define excludeUnits schema`);
  }

  const stylesCss = readFileSync(new URL("../src/app/small-window-ui/styles.css", import.meta.url), "utf8");
  const filterJs = readFileSync(new URL("../src/app/small-window-ui/unit-scope-filter.js", import.meta.url), "utf8");
  const filterCss = readFileSync(new URL("../src/app/small-window-ui/unit-scope-filter.css", import.meta.url), "utf8");
  const inlineIconsJs = readFileSync(new URL("../src/app/small-window-ui/inline-entity-icons.js", import.meta.url), "utf8");
  const emblemJs = readFileSync(new URL("../src/app/small-window-ui/emblem-rankings.js", import.meta.url), "utf8");
  const appJs = readFileSync(new URL("../src/app/small-window-ui/app.js", import.meta.url), "utf8");

  assert.match(stylesCss, /@import url\("\.\/unit-scope-filter\.css"\);/);
  assert.match(filterJs, /export function mountUnitScopeFilter/);
  assert.match(filterCss, /\.unit-scope-filter/);
  assert.match(inlineIconsJs, /\.unit-scope-filter/);
  assert.match(emblemJs, /mountUnitScopeFilter/);
  assert.match(appJs, /mountUnitScopeFilter/);
  assert.match(appJs, /loadUnitScopeCatalog/);
  assert.match(appJs, /key === "excludeUnits" \|\| value\.length > 0/);
  // Typing only refreshes the result list so mobile IME composition is never interrupted.
  assert.match(filterJs, /searchAliases/);
  assert.match(filterJs, /refreshPickerResults/);
  assert.match(filterJs, /compositionstart/);
  assert.match(filterJs, /compositionend/);
  assert.match(filterCss, /font-size: 16px/);
  assert.match(appJs, /mountResultUnitScopeFilter/);
});

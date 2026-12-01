import assert from "node:assert/strict";
import test from "node:test";

import {
  COMP_AUGMENT_TIERS_ENDPOINT,
  COMP_DETAIL_ENDPOINT,
  buildTeamPlannerCode,
  normalizeCompAugmentTiers,
  normalizeCompDetailsPositioning,
  normalizeCompDetailsSpecialItems,
} from "../src/data/comp-detail-adapter.js";

test("normalizes observed positioning only for the supplied final roster", () => {
  const result = normalizeCompDetailsPositioning(
    {
      results: {
        positioning: {
          units: {
            TFT17_A: {
              positions: [
                { cell: "cell_4", count: 20 },
                { cell: 7, count: 11 },
                { cell: 29, count: 999 },
              ],
            },
            TFT17_B: {
              positions: [
                { cell: 4, count: 25 },
                { cell: 1, count: 8 },
              ],
            },
            TFT17_NOT_IN_FINAL_ROSTER: {
              positions: [{ cell: 2, count: 500 }],
            },
          },
        },
      },
    },
    [{ apiName: "TFT17_A" }, "TFT17_B"],
    { compId: "comp-123", clusterId: "na" },
  );

  assert.equal(result.status, "available");
  assert.deepEqual(result.units, [
    { apiName: "TFT17_A", cell: 7, cellKey: "cell_7", count: 11 },
    { apiName: "TFT17_B", cell: 4, cellKey: "cell_4", count: 25 },
  ]);
  assert.deepEqual(result.missingUnitApiNames, []);
  assert.deepEqual(result.reasons, []);
  assert.deepEqual(result.source, {
    provider: "MetaTFT",
    endpoint: COMP_DETAIL_ENDPOINT,
    compId: "comp-123",
    clusterId: "na",
  });
});

test("maximizes observed roster coverage before choosing the strongest non-conflicting cells", () => {
  const result = normalizeCompDetailsPositioning(
    {
      results: {
        positioning: {
          units: {
            TFT17_A: { positions: [{ cell: 1, count: 100 }, { cell: 2, count: 99 }] },
            TFT17_B: { positions: [{ cell: 1, count: 98 }] }
          }
        }
      }
    },
    ["TFT17_A", "TFT17_B"]
  );

  assert.equal(result.status, "available");
  assert.deepEqual(result.units, [
    { apiName: "TFT17_A", cell: 2, cellKey: "cell_2", count: 99 },
    { apiName: "TFT17_B", cell: 1, cellKey: "cell_1", count: 98 }
  ]);
});

test("reports partial positioning rather than inventing fallback cells", () => {
  const result = normalizeCompDetailsPositioning(
    {
      results: {
        positioning: {
          units: {
            TFT17_A: { positions: [{ cell: 3, count: 12 }] },
            TFT17_B: { positions: [{ cell: 3, count: 9 }] },
            TFT17_C: { positions: [{ cell: "cell_0", count: 100 }] },
          },
        },
      },
    },
    ["TFT17_A", "TFT17_B", "TFT17_C"],
  );

  assert.equal(result.status, "partial");
  assert.deepEqual(result.units, [
    { apiName: "TFT17_A", cell: 3, cellKey: "cell_3", count: 12 },
  ]);
  assert.deepEqual(result.missingUnitApiNames, ["TFT17_B", "TFT17_C"]);
  assert.deepEqual(result.reasons, [
    { code: "all_valid_cells_conflict", apiName: "TFT17_B" },
    { code: "no_valid_position", apiName: "TFT17_C" },
  ]);
});

test("returns unavailable positioning with a clear source reason when data is absent", () => {
  const result = normalizeCompDetailsPositioning(
    { results: {} },
    ["TFT17_A"],
    { compId: "comp-123", clusterId: "na" },
  );

  assert.equal(result.status, "unavailable");
  assert.deepEqual(result.units, []);
  assert.deepEqual(result.reasons, [{ code: "missing_positioning_units" }]);
  assert.deepEqual(result.source, {
    provider: "MetaTFT",
    endpoint: COMP_DETAIL_ENDPOINT,
    compId: "comp-123",
    clusterId: "na",
  });
});

test("sorts MetaTFT augment tiers from S through D and supports a cap", () => {
  const result = normalizeCompAugmentTiers(
    {
      results: {
        "comp-123": {
          augments: [
            { id: "augment-c", tier: "C" },
            { id: "augment-a", tier: "a" },
            { id: "augment-s", tier: "S" },
            { id: "augment-d", tier: "D" },
            { id: "augment-b", tier: "B" },
            { id: "augment-s", tier: "D" },
            { id: "invalid", tier: "Z" },
          ],
        },
      },
    },
    "comp-123",
    { clusterId: "na", cap: 3 },
  );

  assert.equal(result.status, "available");
  assert.deepEqual(result.augments, [
    { apiName: "augment-s", tier: "S" },
    { apiName: "augment-a", tier: "A" },
    { apiName: "augment-b", tier: "B" },
  ]);
  assert.equal(result.totalAugments, 5);
  assert.equal(result.truncated, true);
  assert.deepEqual(result.reasons, []);
  assert.deepEqual(result.source, {
    provider: "MetaTFT",
    endpoint: COMP_AUGMENT_TIERS_ENDPOINT,
    compId: "comp-123",
    clusterId: "na",
  });
});

test("makes missing comp augment tiers explicit", () => {
  const result = normalizeCompAugmentTiers({ results: {} }, "comp-123");

  assert.equal(result.status, "unavailable");
  assert.deepEqual(result.augments, []);
  assert.deepEqual(result.reasons, [{ code: "missing_comp_augment_tiers" }]);
});

test("buildTeamPlannerCode builds padded 10-slot Riot TFT v2 planner strings", () => {
  const catalog = {
    unitByApiName: new Map([
      ["DA_Galio19", { teamPlannerCode: "400" }],
      ["DA_Jhin19", { teamPlannerCode: "408" }],
      ["DA_Thresh19", { teamPlannerCode: "432" }],
    ]),
  };
  const code = buildTeamPlannerCode(
    [{ apiName: "DA_Galio19" }, { apiName: "DA_Jhin19" }, { apiName: "DA_Thresh19" }, { apiName: "DA_Unknown" }],
    { catalog, tftSet: "TFTSet19" },
  );

  assert.equal(code, "02400408432000000000000000000000TFTSet19");
  assert.equal(code.length, 40);
  assert.equal(buildTeamPlannerCode(["DA_Unknown"], { catalog, tftSet: "TFTSet19" }), null);
  assert.equal(buildTeamPlannerCode(["DA_Galio19"], { catalog, tftSet: "" }), null);
});

test("normalizeCompDetailsSpecialItems extracts comp emblems, artifacts, and top carriers", () => {
  const catalog = {
    itemByApiName: new Map([
      ["DA_Virtuosos19_Emblem", { category: "emblem" }],
      ["DA_Hitmaker19_Emblem", { category: "emblem" }],
      ["DA_Artifact_GoldCollector", { category: "artifact" }],
      ["DA_GargoyleStoneplate", { category: "normal" }],
    ]),
  };
  const result = normalizeCompDetailsSpecialItems(
    {
      results: {
        overall: { count: 138946, avg: 3.81 },
        itemNames: [
          {
            itemNames: "DA_GargoyleStoneplate",
            count: 133299,
            avg: 3.65,
            pcnt: 0.959,
            units: [{ units: "DA_Thresh19", count: 110689, avg: 3.56, item_pick: 0.83 }],
          },
          {
            itemNames: "DA_Virtuosos19_Emblem",
            count: 26440,
            avg: 3.73,
            pcnt: 0.1903,
            units: [
              { units: "DA_Mel19", count: 7062, avg: 3.69, place_change: 0.21, item_pick: 0.2671 },
              { units: "DA_Smeech19", count: 4284, avg: 2.14, place_change: -0.19, item_pick: 0.162 },
              { units: "DA_Galio19", count: 2252, avg: 4.4, place_change: 0.77, item_pick: 0.0852 },
              { units: "DA_Lucian19", count: 1935, avg: 4.6, place_change: 0.99, item_pick: 0.0732 },
            ],
          },
          {
            itemNames: "DA_Artifact_GoldCollector",
            count: 5958,
            avg: 3.16,
            pcnt: 0.0429,
            units: [
              { units: "DA_Jhin19", count: 5348, avg: 3.07, place_change: -0.61, item_pick: 0.8976 },
              { units: "DA_TinyNoise", count: 4, avg: 2.0, place_change: -1.0, item_pick: 0.001 },
            ],
          },
          {
            itemNames: "DA_Hitmaker19_Emblem",
            count: 12,
            avg: 2.1,
            pcnt: 0.0001,
            units: [],
          },
        ],
      },
    },
    {
      compId: "429003",
      clusterId: "429",
      catalog,
      finalUnits: ["DA_Jhin19", "DA_Mel19", "DA_Smeech19", "DA_Galio19"],
    },
  );

  assert.equal(result.status, "available");
  assert.equal(result.emblems.length, 1);
  assert.equal(result.emblems[0].apiName, "DA_Virtuosos19_Emblem");
  assert.equal(result.emblems[0].carriers.length, 3);
  assert.deepEqual(
    result.emblems[0].carriers.map((carrier) => carrier.apiName),
    ["DA_Mel19", "DA_Smeech19", "DA_Galio19"],
  );
  assert.equal(result.artifacts.length, 1);
  assert.equal(result.artifacts[0].apiName, "DA_Artifact_GoldCollector");
  assert.equal(result.artifacts[0].carriers.length, 1);
  assert.equal(result.artifacts[0].carriers[0].apiName, "DA_Jhin19");
  assert.equal(result.artifacts[0].carriers[0].inFinalRoster, true);
});

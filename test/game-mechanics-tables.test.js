import assert from "node:assert/strict";
import test from "node:test";
import { queryGameMechanicsTables, resolveRewardTableKey } from "../src/data/metatft-tables.js";
import { buildPbeLookupDetails } from "../src/data/communitydragon-entity-details.js";
import { ToolRegistry } from "../src/agent/tools/registry.js";
import { ToolExecutor } from "../src/agent/tools/executor.js";
import { createStructuredToolDefinitions } from "../src/agent/tools/definitions.js";
import { createTftToolHandlers } from "../src/domain/tft/tool-handler-factory.js";
import { ReactLoop } from "../src/react/react-loop.js";
import { buildPartialEvidenceAnswer } from "../src/react/partial-evidence-answer.js";
import { createSmallWindowRuntime, handleReactChatRequest } from "../src/app/small-window-server.js";
import { MemoryCacheStore } from "../src/data/cache-store.js";

function sampleSet19TablesPayload() {
  const freshNow = new Date().toISOString();
  return {
    _metadata: { set: "TFTSet19", patch: "pbe", generated: freshNow },
    shopOdds: {
      OneCostOdds: [[1, 1], [7, 0.16], [8, 0.15]],
      TwoCostOdds: [[1, 0], [7, 0.3], [8, 0.2]],
      ThreeCostOdds: [[1, 0], [7, 0.43], [8, 0.32]],
      FourCostOdds: [[1, 0], [7, 0.1], [8, 0.3]],
      FiveCostOdds: [[1, 0], [7, 0.01], [8, 0.03]]
    },
    shopPool: {
      copiesByCost: { "1": 30, "2": 25, "3": 18, "4": 10, "5": 9 },
      unitsByCost: { "1": 15, "2": 18, "3": 16, "4": 22, "5": 23 },
      poolByCost: { "1": 450, "2": 450, "3": 288, "4": 220, "5": 207 },
      totalUnits: 94,
      totalCopies: 1615
    },
    expPerLevel: {
      ExpBreakpoints: [[1, 2], [7, 60], [8, 68], [10, 0]]
    },
    augmentRounds: ["2-1", "3-2", "4-2"],
    augmentTierDistribution: {
      totalWeight: 109,
      rows: [
        { tiers: ["Gold", "Gold", "Gold"], weight: 10, chance: 0.0917 },
        { tiers: ["Prismatic", "Prismatic", "Prismatic"], weight: 3, chance: 0.0275 }
      ]
    },
    encounterPool: {
      rounds: ["1-1"],
      entries: {
        DA_19_GoldenGala: { apiName: "DA_19_GoldenGala", championHint: "DA_Mel19", pickCount: 1 }
      }
    },
    mechanics: {
      cashoutLadders: {
        trueDamage: {
          trait: "DA_TrueDamage19",
          counter: "Bling",
          tiers: [
            { tier: 6, from: 300, to: 400, goldValue: 26, lootCategory: "trueDamageCashouts", lootTable: "DT_TrueDamage19_Cashout6_LootTable" },
            { tier: 8, from: 500, to: 600, goldValue: 65, lootCategory: "trueDamageCashouts", lootTable: "DT_TrueDamage19_Cashout8_LootTable" }
          ]
        },
        eightBit: {
          trait: "DA_MissFortune19_UniqueTrait",
          counter: "Score",
          tiers: [
            { tier: 5, from: 275000, goldValue: 16, lootCategory: "missFortuneCashouts", lootTable: "DT_MissFortune19_UniqueTrait_Cashout5_LootTable" }
          ]
        }
      },
      goldenEgg: {
        apiName: "DA_GoldenEgg",
        hatchRounds: 11,
        outcomes: {
          DT_GoldenEggLootA: {
            apiName: "DT_GoldenEggLootA",
            type: "table",
            strategy: "All",
            chance: 0.15,
            contents: [
              { apiName: "DA_GoldTable", type: "table", strategy: "Repeat", count: 88, ref: true },
              { apiName: "DA_TacticiansCrown", type: "item", count: 1 }
            ]
          },
          DT_GoldenEggLootG: {
            apiName: "DT_GoldenEggLootG",
            type: "table",
            strategy: "All",
            chance: 0.15,
            contents: [
              { apiName: "DA_Radiants", type: "table", count: 2 },
              { apiName: "DA_TacticiansCrown", type: "item", count: 1 }
            ]
          }
        }
      }
    },
    lootTables: {
      trueDamageCashouts: {
        DT_TrueDamage19_Cashout6_LootTable: {
          apiName: "DT_TrueDamage19_Cashout6_LootTable",
          type: "table",
          contents: [
            { apiName: "DT_TrueDamage19_Cashout6A", type: "table", strategy: "All", count: 1, weight: null, ref: true },
            { apiName: "DT_TrueDamage19_Cashout6C", type: "table", strategy: "All", count: 1, weight: null, ref: true }
          ]
        },
        DT_TrueDamage19_Cashout8_LootTable: {
          apiName: "DT_TrueDamage19_Cashout8_LootTable",
          type: "table",
          contents: [
            { apiName: "DT_TrueDamage19_Cashout8A", type: "table", strategy: "All", count: 1, weight: null, ref: true }
          ]
        }
      },
      missFortuneCashouts: {
        DT_MissFortune19_UniqueTrait_Cashout5_LootTable: {
          apiName: "DT_MissFortune19_UniqueTrait_Cashout5_LootTable",
          type: "table",
          contents: [
            {
              apiName: "DT_Shared_ItemsTable",
              type: "table",
              dynamic: true,
              count: 1,
              filters: [{ type: "TFTItemTagDataTableFilter", requiredTags: ["Item.Equippable.Item.Craftable"], excludedTags: ["Item.Equippable.Item.Emblem"] }]
            },
            { apiName: "DA_Reforger", type: "item", count: 1, pickCount: 2 }
          ]
        }
      },
      orbs: {
        DA_GoldOrb_Stage23: {
          apiName: "DA_GoldOrb_Stage23",
          type: "loot",
          goldValue: 15,
          contents: [
            { apiName: "DA_GoldTable", type: "table", count: 15, chance: 0.2, weight: 20, ref: true }
          ]
        }
      },
      shared: {
        DA_GoldTable: [{ apiName: "DA_GoldCoin", type: "loot", count: 1 }],
        DT_TrueDamage19_Cashout6A: [
          { apiName: "DT_Shared_ItemsTable", type: "table", dynamic: true, count: 2, filters: [{ type: "TFTItemTagDataTableFilter", requiredTags: ["Item.Equippable.Item.Component"] }] },
          { apiName: "DA_GoldCoin", type: "loot", strategy: "Repeat", count: 11, pickCount: 10, ref: true }
        ],
        DT_TrueDamage19_Cashout6C: [
          { apiName: "DT_Shared_ItemsTable", type: "table", dynamic: true, count: 1, filters: [{ type: "TFTItemTagDataTableFilter", requiredTags: ["Item.Equippable.Item.Craftable"], excludedTags: ["Item.Equippable.Item.Emblem"] }] },
          { apiName: "DA_GoldCoin", type: "loot", strategy: "Repeat", count: 12, pickCount: 10, ref: true },
          { apiName: "DA_Reforger", type: "item", count: 1 }
        ],
        DT_TrueDamage19_Cashout8A: [
          { apiName: "DA_GoldCoin", type: "loot", strategy: "Normal", count: 1, pickCount: 55, ref: true },
          { apiName: "DA_LuckyItemChest", type: "item", count: 1 }
        ]
      }
    }
  };
}

test("queryGameMechanicsTables expands Set 19 trait cashouts, odds, pool sizes, and encounters accurately", () => {
  const payload = sampleSet19TablesPayload();
  const pbeDetails = buildPbeLookupDetails({
    _metadata: { set: "TFTSet19", patch: "pbe", release: "19.1.pbe", generated: payload._metadata.generated },
    units: [{ apiName: "DA_Sona19", name: "娑娜", cost: 7, shopUnit: true, traits: ["合奏"], ability: { name: "音波", desc: "造成伤害" } }],
    traits: [{ apiName: "DA_TrueDamage19", name: "真实伤害", type: "origin", desc: "造成真伤", effects: [{ minUnits: 2, desc: "(2) 15%" }] }],
    items: [{ apiName: "DA_LuckyItemChest", name: "幸运装备宝箱", desc: "开启获得推荐成装", composition: [] }],
    encounters: [{ apiName: "DA_19_GoldenGala", name: "金金金之旅", en_name: "Golden Gala", desc: "本局所有强化符文变为黄金阶。" }]
  }, { tftSet: "TFTSet19", locale: "zh_cn" });

  assert.equal(resolveRewardTableKey("真伤收菜", ["true_damage", "eight_bit"]), "true_damage");
  assert.equal(resolveRewardTableKey("8比特音乐", ["true_damage", "eight_bit"]), "eight_bit");

  const td = queryGameMechanicsTables(payload, { category: "trait_rewards", tableKey: "真实伤害" }, {
    seasonContextId: "set19-pbe",
    entityDetails: pbeDetails,
    locale: "zh-CN"
  });
  assert.equal(td.status, "found");
  assert.equal(td.table.tiers[0].options[0].chancePct, 50);
  assert.equal(td.table.tiers[0].options[0].summary, "2× 随机基础散件 + 11 金币");
  assert.equal(td.table.tiers[0].options[1].summary, "随机普通成装 + 12 金币 + 装备重铸器");

  const td500 = queryGameMechanicsTables(payload, { category: "trait_rewards", tableKey: "真实伤害", tier: 500 }, {
    seasonContextId: "set19-pbe",
    entityDetails: pbeDetails,
    locale: "zh-CN"
  });
  assert.equal(td500.table.matchedTier.tier, 8);
  assert.match(td500.table.matchedTier.options[0].summary, /55 金币 \+ 幸运装备宝箱/);

  const eightBit = queryGameMechanicsTables(payload, { category: "trait_rewards", tableKey: "8比特" }, {
    seasonContextId: "set19-pbe",
    entityDetails: pbeDetails,
    locale: "zh-CN"
  });
  assert.equal(eightBit.table.tiers[0].options.length, 1);
  assert.equal(eightBit.table.tiers[0].options[0].chancePct, 100);
  assert.equal(eightBit.table.tiers[0].options[0].summary, "随机普通成装 + 2× 装备重铸器");

  const egg = queryGameMechanicsTables(payload, { category: "trait_rewards", tableKey: "金蛋" }, {
    seasonContextId: "set19-pbe",
    entityDetails: pbeDetails,
    locale: "zh-CN"
  });
  assert.match(egg.table.tiers[0].options[0].summary, /88 金币 \+ 金铲铲冠冕/);
  assert.match(egg.table.tiers[0].options[1].summary, /2× 随机光明装备 \+ 金铲铲冠冕/);

  const shop = queryGameMechanicsTables(payload, { category: "shop_odds", level: 8 }, {
    seasonContextId: "set19-pbe",
    entityDetails: pbeDetails
  });
  assert.equal(shop.shopOdds.length, 1);
  assert.equal(shop.shopOdds[0].oddsPct["4cost"], 30);
  assert.equal(shop.poolSizes.copiesByCost["7"], 9);

  const enc = queryGameMechanicsTables(payload, { category: "encounters" }, {
    seasonContextId: "set19-pbe",
    entityDetails: pbeDetails
  });
  assert.equal(enc.encounters.encounters[0].name, "金金金之旅");
  assert.match(enc.encounters.encounters[0].description, /黄金阶/);

  const aug = queryGameMechanicsTables(payload, { category: "augment_odds" }, {
    seasonContextId: "set19-pbe"
  });
  assert.equal(aug.augmentOdds.highlights.allPrismaticPct, 2.75);
});

test("ReactLoop and handleReactChatRequest execute game_mechanics_tables and pass finish validation with percentages", async () => {
  const payload = sampleSet19TablesPayload();
  const runtime = createSmallWindowRuntime({
    cacheStore: new MemoryCacheStore(),
    fetchMetaTftTables: async () => ({
      payload,
      url: "https://data.metatft.com/lookups/latest_TFTSet19_tables.json",
      fetchedAt: payload._metadata.generated,
      updatedAt: payload._metadata.generated
    }),
    reactDecisionProvider: async ({ state }) => {
      if (!state.evidence.length) {
        return {
          schemaVersion: "react-action.v1",
          type: "call_tool",
          tool: "game_mechanics_tables",
          arguments: { category: "trait_rewards", tableKey: "真实伤害", tier: 350 },
          purposeCode: "retrieve_current_statistics"
        };
      }
      return {
        schemaVersion: "react-action.v1",
        type: "finish",
        answer: "Set 19 真实伤害 300–400 闪耀值（约 26 金币价值）各有 50% 概率掉落：2× 随机基础散件 + 11 金币，或随机普通成装 + 12 金币 + 装备重铸器。",
        evidenceIds: [state.evidence[0].evidenceId],
        reasonCode: "sufficient_evidence",
        narrative: null
      };
    }
  });

  const { payload: chatPayload } = await handleReactChatRequest({
    input: "S19 真实伤害350层收菜给什么",
    seasonContextId: "set19-live"
  }, runtime);

  assert.equal(chatPayload.status, "completed", JSON.stringify(chatPayload));
  assert.match(chatPayload.answer, /300–400 闪耀值/);
  assert.match(chatPayload.answer, /11 金币/);
  assert.equal(chatPayload.evidence[0].toolName, "game_mechanics_tables");

  const partial = buildPartialEvidenceAnswer(chatPayload.evidence);
  assert.match(partial.answer, /真实伤害收菜奖励表/);
});

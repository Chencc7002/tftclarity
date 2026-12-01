import test from "node:test";
import assert from "node:assert/strict";
import {
  S18_TRAIT_DISPLAY_OVERRIDES,
  S18_UNIT_DISPLAY_OVERRIDES,
  traitDisplayOverrideByApiName,
  unitDisplayOverrideByApiName
} from "../src/data/entity-display-overrides.js";
import {
  buildTraitCatalogFromExplorerRows,
  buildUnitCatalogFromExplorerRows,
  mergeCatalogTraits,
  mergeCatalogUnits
} from "../src/data/domain-catalog.js";
import { queryEntityCatalog } from "../src/domain/tft/entity-catalog-query.js";

test("S18 live bilingual display overrides cover the complete current roster", () => {
  assert.equal(S18_UNIT_DISPLAY_OVERRIDES.length, 65);
  assert.equal(S18_TRAIT_DISPLAY_OVERRIDES.length, 36);
  assert.equal(unitDisplayOverrideByApiName.size, 65);
  assert.equal(traitDisplayOverrideByApiName.size, 36);

  for (const entry of [...S18_UNIT_DISPLAY_OVERRIDES, ...S18_TRAIT_DISPLAY_OVERRIDES]) {
    assert.match(entry.zhName, /\p{Script=Han}/u, entry.apiName);
    assert.doesNotMatch(entry.enName, /\p{Script=Han}/u, entry.apiName);
    assert.doesNotMatch(entry.zhName, /…/u, entry.apiName);
  }
});

test("S18 live display overrides remove internal form and unique-trait tokens", () => {
  assert.deepEqual(unitDisplayOverrideByApiName.get("DA_18_Elise"), {
    apiName: "DA_18_Elise",
    zhName: "伊莉丝",
    enName: "Elise",
    aliases: ["伊莉丝", "Elise", "蜘蛛", "蜘蛛女皇"],
    source: "metatft_live_2026_08_27_bilingual"
  });
  assert.equal(unitDisplayOverrideByApiName.get("DA_Nidalee18_AP").enName, "Nidalee");
  assert.equal(unitDisplayOverrideByApiName.get("DA_18_GnarSmall").enName, "Gnar");
  assert.equal(unitDisplayOverrideByApiName.get("DA_Brambleback18").cost, 4);
  assert.equal(unitDisplayOverrideByApiName.get("DA_18_Maokai").cost, 5);
  assert.equal(traitDisplayOverrideByApiName.get("DA_18_LuxUniqueTrait").enName, "Avatar");
  assert.equal(traitDisplayOverrideByApiName.get("DA_FloraFatalis18").enName, "Flora Fatalis");
  assert.equal(traitDisplayOverrideByApiName.get("DA_18_Sprykin").zhName, "约德尔人");
});

test("S18 live generated and persisted catalogs retain curated bilingual names", () => {
  const generatedUnits = buildUnitCatalogFromExplorerRows({
    data: [
      { units_unique: "DA_18_Elise-1", placement_count: [1, 1, 1, 1, 1, 1, 1, 1] },
      { units_unique: "DA_Nidalee18_AP-1", placement_count: [1, 1, 1, 1, 1, 1, 1, 1] }
    ]
  }, { includeSeeds: false });
  const generatedTraits = buildTraitCatalogFromExplorerRows({
    data: [
      { traits: "DA_18_LuxUniqueTrait_1", placement_count: [1, 1, 1, 1, 1, 1, 1, 1] },
      { traits: "DA_18_Sprykin_1", placement_count: [1, 1, 1, 1, 1, 1, 1, 1] }
    ]
  }, { includeSeeds: false });

  assert.equal(generatedUnits.find((entry) => entry.apiName === "DA_18_Elise").enName, "Elise");
  assert.equal(generatedUnits.find((entry) => entry.apiName === "DA_Nidalee18_AP").enName, "Nidalee");
  assert.equal(generatedTraits.find((entry) => entry.apiName === "DA_18_LuxUniqueTrait").enName, "Avatar");
  assert.equal(generatedTraits.find((entry) => entry.apiName === "DA_18_Sprykin").zhName, "约德尔人");

  const mergedUnits = mergeCatalogUnits([
    { apiName: "DA_18_Elise", zhName: "旧名称", aliases: ["old"] }
  ], generatedUnits);
  const mergedTraits = mergeCatalogTraits([
    { apiName: "DA_18_Sprykin", filterId: "DA_18_Sprykin_1", zhName: "约德尔人…", displayName: "约德尔人…" }
  ], generatedTraits);
  assert.equal(mergedUnits.find((entry) => entry.apiName === "DA_18_Elise").zhName, "伊莉丝");
  assert.equal(mergedTraits.find((entry) => entry.apiName === "DA_18_Sprykin").zhName, "约德尔人");
});

test("Aphelios spelling alias resolves through generated and cached catalogs without changing display names", () => {
  const generated = buildUnitCatalogFromExplorerRows({ data: [
    { units_unique: "DA_18_Aphelios-2", placement_count: [1, 1, 1, 1, 1, 1, 1, 1] }
  ] }, { includeSeeds: false });
  for (const units of [generated, mergeCatalogUnits([
    { apiName: "DA_18_Aphelios", zhName: "厄斐琉斯", aliases: ["Aphelios"], current: true }
  ], generated)]) {
    const result = queryEntityCatalog({ catalog: { units, items: [], traits: [] },
      input: { entityType: "unit", filters: { names: ["厄飞流斯"] } }
    });
    assert.equal(result.resolution.requests[0].status, "resolved");
    assert.equal(result.results[0].apiName, "DA_18_Aphelios");
    assert.equal(result.results[0].name, "厄斐琉斯");
  }
});

test("Brambleback's zh-TW patch name stays distinct from the Maokai nickname", () => {
  const units = buildUnitCatalogFromExplorerRows({ data: [
    { units_unique: "DA_Brambleback18-1", placement_count: [1, 1, 1, 1, 1, 1, 1, 1] },
    { units_unique: "DA_18_Maokai-1", placement_count: [1, 1, 1, 1, 1, 1, 1, 1] }
  ] }, { includeSeeds: false });
  const result = queryEntityCatalog({
    catalog: { units, items: [], traits: [] },
    input: { entityType: "unit", filters: { names: ["树精长老", "大树"] } }
  });

  assert.equal(result.resolution.mode, "exact_alias");
  assert.deepEqual(result.resolution.requests.map((request) => ({
    inputName: request.inputName,
    status: request.status,
    apiName: request.candidates[0]?.apiName
  })), [
    { inputName: "树精长老", status: "resolved", apiName: "DA_Brambleback18" },
    { inputName: "大树", status: "resolved", apiName: "DA_18_Maokai" }
  ]);
  assert.deepEqual(result.results.map((unit) => ({ apiName: unit.apiName, name: unit.name })), [
    { apiName: "DA_Brambleback18", name: "绯红印记树怪" },
    { apiName: "DA_18_Maokai", name: "茂凯" }
  ]);
  assert.deepEqual(result.results.map((unit) => unit.cost), [4, 5]);
});

test("Aphelios nicknames remain fuzzy confirmations with one stable canonical candidate", () => {
  const units = buildUnitCatalogFromExplorerRows({ data: [
    { units_unique: "DA_18_Aphelios-2", placement_count: [1, 1, 1, 1, 1, 1, 1, 1] },
    { units_unique: "DA_18_Ornn-2", placement_count: [1, 1, 1, 1, 1, 1, 1, 1] }
  ] }, { includeSeeds: false });
  for (const nickname of ["月男", "efls", "EFLS", " ｅｆｌｓ "]) {
    const result = queryEntityCatalog({ catalog: { units, items: [], traits: [] },
      input: { entityType: "unit", filters: { names: [nickname] } }
    });
    assert.equal(result.resolution.requests[0].status, "ambiguous", nickname);
    assert.deepEqual(result.resolution.requests[0].candidates.map((candidate) => ({
      apiName: candidate.apiName,
      name: candidate.name,
      matchType: candidate.matchType
    })), [{
      apiName: "DA_18_Aphelios",
      name: "厄斐琉斯",
      matchType: "curated_fuzzy_alias"
    }]);
    assert.equal(result.results[0].name, "厄斐琉斯");
  }
  const ornnItems = queryEntityCatalog({ catalog: { units, items: [], traits: [] },
    input: { entityType: "unit", filters: { names: ["奥恩"] } }
  });
  assert.equal(ornnItems.resolution.requests[0].status, "resolved");
  assert.equal(ornnItems.results[0].apiName, "DA_18_Ornn");
});

test("Set 19 units inherit cross-set champion aliases without leaking older API names or absent units", async () => {
  const { createCatalog } = await import("../src/data/static-data.js");
  const lookupEntries = [
    ["DA_Yorick19", { apiName: "DA_Yorick19", name: "约里克", cost: 4 }],
    ["DA_Alistar19", { apiName: "DA_Alistar19", name: "阿利斯塔", cost: 4 }],
    ["DA_Graves19", { apiName: "DA_Graves19", name: "格雷福斯", cost: 4 }],
    ["DA_Vladimir19", { apiName: "DA_Vladimir19", name: "弗拉基米尔", cost: 5 }],
    ["DA_LeeSin19", { apiName: "DA_LeeSin19", name: "李青", cost: 5, en_name: "Lee Sin" }],
    ["DA_RenataGlasc19", { apiName: "DA_RenataGlasc19", name: "烈娜塔·戈拉斯克", cost: 2, en_name: "Renata Glasc" }],
    ["DA_DrMundo19", { apiName: "DA_DrMundo19", name: "蒙多医生", cost: 5, en_name: "Dr. Mundo" }],
    ["DA_19_Ahri", { apiName: "DA_19_Ahri", name: "阿狸", cost: 4, en_name: "Ahri" }],
    ["DA_Seraphine19_Indie", { apiName: "DA_Seraphine19_Indie", name: "萨勒芬妮", cost: 2, en_name: "Seraphine" }],
    ["DA_Aurora19", { apiName: "DA_Aurora19", name: "阿萝拉", cost: 4 }],
    ["DA_Aphelios19", { apiName: "DA_Aphelios19", name: "厄斐琉斯", cost: 5 }]
  ];
  const unitLookupByApiName = new Map(lookupEntries);
  const builtUnits = buildUnitCatalogFromExplorerRows({
    data: lookupEntries.map(([apiName]) => ({ units_unique: `${apiName}-1`, placement_count: [1, 1, 1, 1, 1, 1, 1, 1] }))
  }, { includeSeeds: false, unitLookupByApiName });
  const catalog = createCatalog({ units: builtUnits, traits: [], items: [] });

  assert.equal(catalog.units.length, lookupEntries.length);
  for (const unit of catalog.units) {
    for (const alias of [...(unit.aliases ?? []), ...(unit.fuzzyAliases ?? [])]) {
      assert.doesNotMatch(alias, /^(?:TFT17_|TFT18_|DA_18_|DA_.*18)/i, `${unit.apiName} leaked ${alias}`);
    }
  }

  for (const [query, expectedApiName, expectedName] of [
    ["掘墓", "DA_Yorick19", "约里克"],
    ["牛头", "DA_Alistar19", "阿利斯塔"],
    ["男枪", "DA_Graves19", "格雷福斯"],
    ["nanqiang", "DA_Graves19", "格雷福斯"],
    ["吸血鬼", "DA_Vladimir19", "弗拉基米尔"],
    ["盲僧", "DA_LeeSin19", "李青"],
    ["瞎子", "DA_LeeSin19", "李青"],
    ["烈娜塔", "DA_RenataGlasc19", "烈娜塔·戈拉斯克"],
    ["蒙多", "DA_DrMundo19", "蒙多医生"],
    ["狐狸", "DA_19_Ahri", "阿狸"],
    ["芬妮", "DA_Seraphine19_Indie", "萨勒芬妮"],
    ["阿罗拉", "DA_Aurora19", "阿萝拉"],
    ["兔子", "DA_Aurora19", "阿萝拉"]
  ]) {
    const result = queryEntityCatalog({
      catalog,
      input: { entityType: "unit", filters: { names: [query] } }
    });
    assert.equal(result.resolution.requests[0].status, "resolved", query);
    assert.equal(result.results[0].apiName, expectedApiName, query);
    assert.equal(result.results[0].name, expectedName, query);
  }

  const fuzzy = queryEntityCatalog({
    catalog,
    input: { entityType: "unit", filters: { names: ["月男", "efls"] } }
  });
  for (const req of fuzzy.resolution.requests) {
    assert.equal(req.status, "ambiguous", req.inputName);
    assert.equal(req.candidates[0]?.apiName, "DA_Aphelios19");
    assert.equal(req.candidates[0]?.matchType, "curated_fuzzy_alias");
  }
});

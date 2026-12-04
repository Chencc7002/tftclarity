import { get as httpsGet } from "node:https";
import { normalizeAlias } from "../core/normalizer.js";

export const METATFT_TABLES_SCHEMA_VERSION = "tft-game-mechanics-tables.v1";
export const METATFT_TABLES_BASE_URL = "https://data.metatft.com/lookups";
const DEFAULT_TABLES_TIMEOUT_MS = 10_000;

export const GAME_MECHANICS_TABLE_CATEGORIES = Object.freeze([
  "overview",
  "shop_odds",
  "pool_sizes",
  "level_xp",
  "augment_odds",
  "encounters",
  "loot_orbs",
  "trait_rewards"
]);

const AUGMENT_TIER_ZH = Object.freeze({
  Silver: "白银",
  Gold: "黄金",
  Prismatic: "棱彩"
});

const ATOMIC_LOOT_LABELS = Object.freeze({
  DA_GoldCoin: { zh: "金币", en: "Gold", unit: "gold" },
  DA_GoldCoinPayload: { zh: "金币", en: "Gold", unit: "gold" },
  DA_GoldCoin_SpawnNearSource: { zh: "金币", en: "Gold", unit: "gold" },
  DA_GoldTable: { zh: "金币", en: "Gold", unit: "gold" },
  DT_GoldTable_SpawnNearSource: { zh: "金币", en: "Gold", unit: "gold" },
  DT_18_Coven_GoldCoinTable: { zh: "金币", en: "Gold", unit: "gold" },
  DA_OneMaxHealthPayload: { zh: "小小英雄生命值", en: "Tactician HP" },
  DA_OneShopRerollPayload: { zh: "次免费刷新", en: "Free Reroll" },
  DA_OneShopRerollTable: { zh: "次免费刷新", en: "Free Reroll" },
  DA_TwoXPPayload: { zh: "点经验值", en: "XP", multiplier: 2 },
  DA_Reforger: { zh: "装备重铸器", en: "Reforger" },
  DA_Consumable_ItemRemover: { zh: "装备拆卸器", en: "Magnetic Remover" },
  DA_Consumable_GoldenItemRemover: { zh: "金色装备拆卸器", en: "Golden Item Remover" },
  DA_Consumable_ChampionDuplicator: { zh: "英雄复制器", en: "Champion Duplicator" },
  DT_ChampionDuplicator: { zh: "英雄复制器", en: "Champion Duplicator" },
  DA_Consumable_LesserChampionDuplicator: { zh: "次级英雄复制器", en: "Lesser Champion Duplicator" },
  DT_LesserChampionDuplicator: { zh: "次级英雄复制器", en: "Lesser Champion Duplicator" },
  DA_Consumable_TinyChampionDuplicator: { zh: "微型英雄复制器", en: "Tiny Champion Duplicator" },
  DA_AnvilComponent: { zh: "散件锻造器", en: "Component Anvil" },
  DA_ItemAnvilComponentOrb: { zh: "散件锻造器", en: "Component Anvil" },
  DA_AnvilCompletedItems: { zh: "成装锻造器", en: "Completed Item Anvil" },
  DT_AnvilCompletedItems: { zh: "成装锻造器", en: "Completed Item Anvil" },
  DA_ItemAnvilCompletedItemsOrb: { zh: "成装锻造器", en: "Completed Item Anvil" },
  DA_AnvilArtifact: { zh: "神器锻造器", en: "Artifact Anvil" },
  DT_AnvilArtifact: { zh: "神器锻造器", en: "Artifact Anvil" },
  DA_Gift_ArtifactAnvil: { zh: "神器锻造器", en: "Artifact Anvil" },
  DA_AnvilSupport: { zh: "辅助装备锻造器", en: "Support Item Anvil" },
  DA_AnvilRadiant: { zh: "光明装备锻造器", en: "Radiant Item Anvil" },
  DA_TacticiansCrown: { zh: "金铲铲冠冕", en: "Tactician's Crown" },
  DA_TacticiansCape: { zh: "金锅锅披风", en: "Tactician's Cape" },
  DA_TacticiansShield: { zh: "金锅铲护盾", en: "Tactician's Shield" },
  DA_LuckyItemChest: { zh: "幸运装备宝箱", en: "Lucky Item Chest" },
  DA_MasterworkUpgrade: { zh: "杰作升级", en: "Masterwork Upgrade" },
  DA_Components: { zh: "随机基础散件", en: "Random Component" },
  DA_ItemComponentOrb: { zh: "随机基础散件", en: "Random Component" },
  DA_CompletedItems: { zh: "随机成装", en: "Random Completed Item" },
  DA_Radiants: { zh: "随机光明装备", en: "Random Radiant Item" },
  DT_SharedArtifactsTable: { zh: "随机奥恩神器", en: "Random Artifact" },
  DA_ThiefsGlovesRadiant: { zh: "光明版窃贼手套", en: "Rascal's Gloves" },
  DA_TrainingDummy: { zh: "训练假人", en: "Training Dummy" },
  DA_TheTower_TrainingDummy: { zh: "高塔假人", en: "Tower Dummy" },
  DA_BlueGolem: { zh: "魔像", en: "Golem" },
  DA_HealthBooster: { zh: "生命值强化剂", en: "Health Booster" },
  DA_ManaRegenBooster: { zh: "法力回复强化剂", en: "Mana Regen Booster" },
  DA_ArmorMRBooster: { zh: "双抗强化剂", en: "Armor/MR Booster" },
  DA_AbilityBooster: { zh: "法强强化剂", en: "AP Booster" },
  DA_AttackBooster: { zh: "攻击力强化剂", en: "AD Booster" },
  DA_SpeedBooster: { zh: "攻速强化剂", en: "Attack Speed Booster" },
  DA_Glitterbomb19_UpgradeAllToRadiant: { zh: "将场上所有装备升级为光明装备", en: "Upgrade All Items to Radiant" },
  DA_IonicSpark19_SmallADConsumable: { zh: "小型攻击力消耗品", en: "Small AD Consumable" },
  DA_IonicSpark19_LargeADConsumable: { zh: "大型攻击力消耗品", en: "Large AD Consumable" },
  DA_IonicSpark19_SmallAPConsumable: { zh: "小型法强消耗品", en: "Small AP Consumable" },
  DA_IonicSpark19_LargeAPConsumable: { zh: "大型法强消耗品", en: "Large AP Consumable" },
  DA_IonicSpark19_SmallASConsumable: { zh: "小型攻速消耗品", en: "Small AS Consumable" },
  DA_IonicSpark19_LargeASConsumable: { zh: "大型攻速消耗品", en: "Large AS Consumable" },
  DA_IonicSpark19_SmallHPConsumable: { zh: "小型生命值消耗品", en: "Small HP Consumable" },
  DA_IonicSpark19_LargeHPConsumable: { zh: "大型生命值消耗品", en: "Large HP Consumable" },
  DA_IonicSpark19_SmallCritConsumable: { zh: "小型暴击消耗品", en: "Small Crit Consumable" },
  DA_IonicSpark19_LargeCritConsumable: { zh: "大型暴击消耗品", en: "Large Crit Consumable" },
  DA_IonicSpark19_LesserEncore: { zh: "次级安可", en: "Lesser Encore" },
  DA_IonicSpark19_GreaterEncore: { zh: "高级安可", en: "Greater Encore" },
  DA_Prodigy19_Emblem: { zh: "天才纹章", en: "Prodigy Emblem" },
  DA_Coven18_1StarLux: { zh: "1星拉克丝", en: "1-Star Lux" },
  DA_Coven18_2StarLux: { zh: "2星拉克丝", en: "2-Star Lux" },
  DA_Coven18_AbilityPayloadGrant1StarLux: { zh: "1星拉克丝", en: "1-Star Lux" },
  DA_Coven18_AbilityPayloadGrant2StarLux: { zh: "2星拉克丝", en: "2-Star Lux" },
  DA_SilverOrb_Stage12: { zh: "白银法球（1-2阶段）", en: "Silver Orb (Stage 1-2)" },
  DA_SilverOrb_Stage3Plus: { zh: "白银法球（3+阶段）", en: "Silver Orb (Stage 3+)" },
  "DA_SilverOrb_Stage3+": { zh: "白银法球（3+阶段）", en: "Silver Orb (Stage 3+)" },
  DA_BlueOrb_Stage123: { zh: "蓝色法球（1-3阶段）", en: "Blue Orb (Stage 1-3)" },
  "DA_BlueOrb_Stage4+": { zh: "蓝色法球（4+阶段）", en: "Blue Orb (Stage 4+)" },
  DA_GoldOrb_Stage23: { zh: "黄金法球（2-3阶段）", en: "Gold Orb (Stage 2-3)" },
  "DA_GoldOrb_Stage4+": { zh: "黄金法球（4+阶段）", en: "Gold Orb (Stage 4+)" },
  "DT_18_Stage3+_PrismOrbs": { zh: "棱彩法球（3+阶段）", en: "Prismatic Orb (Stage 3+)" },
  DA_Seraphine19_FirstSpecialGiftOrb: { zh: "萨勒芬妮一阶段特别礼物", en: "Seraphine First Gift" },
  DA_Seraphine19_SecondSpecialGiftOrb: { zh: "萨勒芬妮二阶段特别礼物", en: "Seraphine Second Gift" }
});

const EMPTY_ORB_NAMES = new Set([
  "DA_GlitterbombOrb_Empty",
  "DA_IonicSpark19_Orb",
  "DA_TrueDamageOrb_Empty",
  "DA_SilverOrb_Virtuoso19Overflow",
  "DA_BlueOrb_Empty",
  "DA_GiftOrb_Empty",
  "DA_GoldOrb_Empty",
  "DA_PrismaticOrb_Empty",
  "DA_SilverOrb_Empty"
]);

const TABLE_METADATA = Object.freeze({
  true_damage: {
    zhName: "真实伤害收菜奖励表",
    enName: "True Damage Cashouts",
    counterZh: "闪耀值",
    counterEn: "Bling",
    kind: "trait_cashout",
    aliases: ["真实伤害", "真伤", "真伤收菜", "真实伤害奖励", "真实伤害收菜", "闪耀值", "truedamage", "bling", "true_damage"]
  },
  eight_bit: {
    zhName: "8比特音乐高分奖励表",
    enName: "8-Bit High Scores",
    counterZh: "高分",
    counterEn: "Score",
    kind: "trait_cashout",
    aliases: [
      "8比特", "8比特音乐", "8bit", "eightbit", "eight_bit",
      "厄运小姐", "女枪", "厄运小姐奖励", "女枪奖励",
      "missfortune", "miss_fortune", "mf", "da_missfortune19",
      "高分奖励", "8比特奖励"
    ]
  },
  hyperpop: {
    zhName: "高能流行奖励表",
    enName: "Hyperpop Rewards",
    counterZh: "热度",
    counterEn: "Hype",
    kind: "trait_cashout",
    aliases: ["高能流行", "高能", "hyperpop", "glitterbomb", "热度", "高能流行奖励"]
  },
  collab: {
    zhName: "合奏羁绊奖励表",
    enName: "Collab Cashouts",
    kind: "trait_cashout",
    aliases: ["合奏", "collab", "合奏奖励", "合奏收菜"]
  },
  ionic_spark: {
    zhName: "离子火花羁绊礼物表",
    enName: "Ionic Spark Gifts",
    kind: "trait_reward",
    aliases: ["离子火花", "离子火花礼物", "离子火花奖励", "ionicspark", "ionic_spark"]
  },
  indie: {
    zhName: "独立音乐人（萨勒芬妮）礼物表",
    enName: "Indie (Seraphine) Gifts",
    kind: "trait_reward",
    aliases: ["独立音乐人", "萨勒芬妮", "芬妮", "seraphine", "indie"]
  },
  twisted_fate: {
    zhName: "崔斯特牌型奖励表",
    enName: "Twisted Fate Cards",
    kind: "unit_reward",
    aliases: ["崔斯特", "卡牌", "卡牌大师", "牌型", "twistedfate", "twisted_fate"]
  },
  prismatic_tours: {
    zhName: "棱彩巡演奖励表",
    enName: "Prismatic Tours",
    kind: "mechanic_reward",
    aliases: ["棱彩巡演", "巡演", "prismatictours", "prismatic_tours"]
  },
  unearthed_treasure: {
    zhName: "出土宝藏（海之歌）掉落表",
    enName: "Unearthed Treasure",
    kind: "mechanic_reward",
    aliases: ["出土宝藏", "海之歌", "unearthed", "unearthed_treasure", "oceansong"]
  },
  beat_drop: {
    zhName: "节拍掉落奖励表",
    enName: "Beat Drop",
    kind: "mechanic_reward",
    aliases: ["节拍掉落", "beatdrop", "beat_drop", "stimmy"]
  },
  cheat_code: {
    zhName: "作弊码奖励表",
    enName: "Cheat Code",
    kind: "mechanic_reward",
    aliases: ["作弊码", "cheatcode", "cheat_code"]
  },
  scuttle_party: {
    zhName: "河蟹派对奖励表",
    enName: "Scuttle Party",
    kind: "mechanic_reward",
    aliases: ["河蟹派对", "河蟹", "scuttle", "scuttle_party"]
  },
  golden_egg: {
    zhName: "金蛋孵化奖励表",
    enName: "Golden Egg",
    kind: "augment_reward",
    aliases: ["金蛋", "goldenegg", "golden_egg", "孵化"]
  },
  trait_ladder: {
    zhName: "羁绊阶梯奖励表",
    enName: "Trait Ladder",
    kind: "mechanic_reward",
    aliases: ["羁绊阶梯", "traitladder", "trait_ladder"]
  },
  booster_packs: {
    zhName: "补充包掉落表",
    enName: "Booster Packs",
    kind: "mechanic_reward",
    aliases: ["补充包", "booster", "booster_packs"]
  },
  thiefs_gloves: {
    zhName: "窃贼手套装备池表",
    enName: "Thief's Gloves",
    kind: "item_table",
    aliases: ["窃贼手套", "偷窃手套", "窃手", "thiefsgloves", "thiefs_gloves"]
  },
  coven: {
    zhName: "魔女收菜奖励表",
    enName: "Coven Cashouts",
    counterZh: "精华",
    counterEn: "Essence",
    kind: "trait_cashout",
    aliases: ["魔女", "魔女收菜", "魔女奖励", "coven", "精华"]
  },
  draven_bounties: {
    zhName: "德莱文悬赏任务表",
    enName: "Draven Bounties",
    kind: "unit_reward",
    aliases: ["德莱文", "德莱文悬赏", "悬赏", "draven", "draven_bounties"]
  },
  call_to_chaos: {
    zhName: "混沌召唤奖励表",
    enName: "Call to Chaos",
    kind: "augment_reward",
    aliases: ["混沌召唤", "calltochaos", "call_to_chaos"]
  }
});

export function metaTftTablesUrl(tftSet = "TFTSet19") {
  const normalized = String(tftSet ?? "").trim() || "TFTSet19";
  return `${METATFT_TABLES_BASE_URL}/latest_${encodeURIComponent(normalized)}_tables.json`;
}

function fetchJsonNativeHttps(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const req = httpsGet(url, {
      headers: {
        accept: "application/json",
        "user-agent": "TFTClarity/1.0"
      }
    }, (res) => {
      const status = Number(res.statusCode ?? 0);
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        if (status < 200 || status >= 300) {
          reject(new Error(`MetaTFT tables request failed: HTTP ${status}`));
          return;
        }
        try {
          resolve(JSON.parse(text));
        } catch (error) {
          reject(new Error(`Invalid MetaTFT tables JSON: ${error.message}`));
        }
      });
    });
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`MetaTFT tables request timed out after ${timeoutMs}ms`));
    });
    req.on("error", reject);
  });
}

export async function fetchMetaTftTables({
  tftSet = "TFTSet19",
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TABLES_TIMEOUT_MS,
  signal = null
} = {}) {
  const url = metaTftTablesUrl(tftSet);
  let payload;
  if (typeof fetchImpl === "function") {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onAbort = () => controller.abort();
    signal?.addEventListener?.("abort", onAbort, { once: true });
    try {
      let response;
      try {
        response = await fetchImpl(url, { signal: controller.signal });
      } catch (error) {
        if (fetchImpl === globalThis.fetch && error?.name === "TypeError") {
          payload = await fetchJsonNativeHttps(url, timeoutMs);
        } else {
          throw error;
        }
      }
      if (!payload) {
        if (!response.ok) throw new Error(`MetaTFT tables request failed: HTTP ${response.status}`);
        payload = await response.json();
      }
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener?.("abort", onAbort);
    }
  } else {
    payload = await fetchJsonNativeHttps(url, timeoutMs);
  }
  const fetchedAt = new Date().toISOString();
  const updatedAt = payload?._metadata?.generated ?? fetchedAt;
  return { payload, url, fetchedAt, updatedAt };
}

function buildLookupIndex(tablesPayload) {
  const all = new Map();
  for (const group of Object.values(tablesPayload?.lootTables ?? {})) {
    if (!group || typeof group !== "object") continue;
    for (const [key, value] of Object.entries(group)) {
      if (!all.has(key)) all.set(key, value);
    }
  }
  return all;
}

function buildEntityNameMaps(catalog = null, entityDetails = null) {
  const zhNames = new Map();
  const enNames = new Map();
  for (const unit of catalog?.units ?? []) {
    if (!unit?.apiName) continue;
    if (unit.zhName || unit.displayName) zhNames.set(unit.apiName, unit.zhName ?? unit.displayName);
    if (unit.enName) enNames.set(unit.apiName, unit.enName);
  }
  for (const item of catalog?.items ?? []) {
    if (!item?.apiName) continue;
    if (item.shortName || item.zhName || item.displayName) {
      zhNames.set(item.apiName, item.shortName ?? item.zhName ?? item.displayName);
    }
    if (item.enName) enNames.set(item.apiName, item.enName);
  }
  for (const trait of catalog?.traits ?? []) {
    if (!trait?.apiName) continue;
    if (trait.zhName || trait.displayName) zhNames.set(trait.apiName, trait.zhName ?? trait.displayName);
    if (trait.enName) enNames.set(trait.apiName, trait.enName);
  }
  for (const [apiName, unit] of entityDetails?.units?.entries?.() ?? []) {
    if (unit?.name && !zhNames.has(apiName)) zhNames.set(apiName, unit.name);
  }
  for (const [apiName, item] of entityDetails?.items?.entries?.() ?? []) {
    if (item?.name && !zhNames.has(apiName)) zhNames.set(apiName, item.name);
    if (item?.enName && !enNames.has(apiName)) enNames.set(apiName, item.enName);
  }
  return { zhNames, enNames };
}

function describeDynamicFilter(node, english) {
  const apiName = String(node?.apiName ?? "");
  const filters = Array.isArray(node?.filters) ? node.filters : [];
  const costs = [
    ...(Array.isArray(node?.costs) ? node.costs : []),
    ...filters.flatMap((f) => Array.isArray(f?.costs) ? f.costs : [])
  ].filter((c) => Number.isFinite(Number(c))).map(Number);

  if (costs.length) {
    const costLabel = [...new Set(costs)].sort((a, b) => a - b).join("/");
    const hasTraitFilter = filters.some((f) => /HasTrait/i.test(String(f?.type ?? "")));
    if (hasTraitFilter) {
      return english ? `${costLabel}-cost trait champion` : `对应羁绊的${costLabel}费英雄`;
    }
    return english ? `${costLabel}-cost champion` : `${costLabel}费英雄`;
  }
  if (/OneCost/i.test(apiName)) return english ? "1-cost champion" : "1费英雄";
  if (/TwoCost/i.test(apiName)) return english ? "2-cost champion" : "2费英雄";
  if (/ThreeCost/i.test(apiName)) return english ? "3-cost champion" : "3费英雄";
  if (/FourCost/i.test(apiName)) return english ? "4-cost champion" : "4费英雄";
  if (/FiveCost/i.test(apiName)) return english ? "5-cost champion" : "5费英雄";

  const requiredTags = filters.flatMap((f) => Array.isArray(f?.requiredTags) ? f.requiredTags : []).map(String);
  const excludedTags = filters.flatMap((f) => Array.isArray(f?.excludedTags) ? f.excludedTags : []).map(String);
  if (requiredTags.some((t) => /Emblem/i.test(t))) return english ? "Random Emblem" : "随机转职纹章";
  if (requiredTags.some((t) => /Artifact/i.test(t))) return english ? "Random Artifact" : "随机奥恩神器";
  if (requiredTags.some((t) => /Radiant/i.test(t))) return english ? "Random Radiant Item" : "随机光明装备";
  if (requiredTags.some((t) => /Support/i.test(t))) return english ? "Random Support Item" : "随机辅助装备";
  if (requiredTags.some((t) => /SpatOrPan/i.test(t))) return english ? "Spatula or Frying Pan" : "金铲铲或金锅锅";
  if (requiredTags.some((t) => /Tacticians/i.test(t))) return english ? "Tactician's Item" : "冠冕/披风/护盾";
  if (requiredTags.some((t) => /Component/i.test(t))) return english ? "Random Component" : "随机基础散件";
  if (requiredTags.some((t) => /Craftable/i.test(t))) {
    if (excludedTags.some((t) => /Emblem/i.test(t))) return english ? "Random Completed Item" : "随机普通成装";
    return english ? "Random Completed Item" : "随机成装";
  }
  if (filters.some((f) => /ChampionDataOfCost/i.test(String(f?.type ?? ""))) || /ChampionsTable/i.test(apiName)) {
    return english ? "Random Champion" : "随机英雄";
  }
  if (/ItemsTable/i.test(apiName)) return english ? "Random Item" : "随机装备";
  return null;
}

function parseShorthandRewardName(apiName, english) {
  const raw = String(apiName ?? "");
  // Shorthand patterns like DA_4g1FourCost, DA_8gReforger, DA_GreaterDupe3g, DA_Gift_2x1Star4Cost, DA_ReunionShow_3cost_2star
  const giftMatch = /^DA_Gift_(\d+)x(\d)Star(\d)Cost$/i.exec(raw);
  if (giftMatch) {
    return english
      ? `${giftMatch[1]}x ${giftMatch[2]}-star ${giftMatch[3]}-cost`
      : `${giftMatch[1]}个${giftMatch[2]}星${giftMatch[3]}费英雄`;
  }
  const reunionMatch = /^DA_ReunionShow_(\d)cost(?:_(\d)star)?$/i.exec(raw);
  if (reunionMatch) {
    const star = reunionMatch[2] ? (english ? `${reunionMatch[2]}-star ` : `${reunionMatch[2]}星`) : "";
    return english ? `${star}${reunionMatch[1]}-cost champion` : `${star}${reunionMatch[1]}费英雄`;
  }
  const cheatMatch = /^DA_Cheatcode_(\d+)([A-Z])$/i.exec(raw);
  if (cheatMatch) {
    return english ? `Stage ${cheatMatch[1]} Cheat Code Reward ${cheatMatch[2]}` : `${cheatMatch[1]}阶段作弊码奖励 ${cheatMatch[2]}`;
  }
  if (/^DA_(?:\d+g|GreaterDupe|LesserDupe|Spatorpan)/i.test(raw)) {
    const parts = [];
    const body = raw.replace(/^DA_/i, "");
    const goldMatch = body.match(/(\d+)g/i);
    if (goldMatch) parts.push(english ? `${goldMatch[1]} Gold` : `${goldMatch[1]} 金币`);
    if (/GreaterDupe/i.test(body)) parts.push(english ? "Champion Duplicator" : "英雄复制器");
    if (/LesserDupe/i.test(body)) parts.push(english ? "Lesser Duplicator" : "次级复制器");
    if (/Spatorpan/i.test(body)) parts.push(english ? "Spatula/Pan" : "金铲铲/金锅锅");
    if (/Reforger/i.test(body)) parts.push(english ? "Reforger" : "重铸器");
    if (/Remover/i.test(body)) parts.push(english ? "Remover" : "拆卸器");
    if (/ThiefsGloves/i.test(body)) parts.push(english ? "Thief's Gloves" : "窃贼手套");
    const compAnvil = body.match(/(\d+)?ComponentAnvil/i);
    if (compAnvil) parts.push(english ? `${compAnvil[1] ?? 1}x Component Anvil` : `${compAnvil[1] ?? 1}个散件锻造器`);
    if (/CompletedAnvil/i.test(body)) parts.push(english ? "Completed Item Anvil" : "成装锻造器");
    const unitMatch = body.match(/(\d+)?(?:(2Star))?(One|Two|Three|Four|Five)Cost/i);
    if (unitMatch) {
      const count = unitMatch[1] ? Number(unitMatch[1]) : 1;
      const star = unitMatch[2] ? (english ? "2-star " : "2星") : "";
      const costNum = { one: 1, two: 2, three: 3, four: 4, five: 5 }[unitMatch[3].toLowerCase()];
      parts.push(english ? `${count}x ${star}${costNum}-cost` : `${count}个${star}${costNum}费英雄`);
    }
    if (parts.length) return parts.join(" + ");
  }
  return null;
}

function resolveAtomicReward(node, nameMaps, english) {
  const apiName = String(node?.apiName ?? "").trim();
  if (!apiName || EMPTY_ORB_NAMES.has(apiName)) return null;

  const dynamicLabel = describeDynamicFilter(node, english);
  if (dynamicLabel) {
    return { label: dynamicLabel, kind: "generic", multiplier: 1 };
  }

  const atomic = ATOMIC_LOOT_LABELS[apiName];
  if (atomic) {
    return {
      label: english ? atomic.en : atomic.zh,
      kind: atomic.unit ?? "item",
      multiplier: atomic.multiplier ?? 1
    };
  }

  const mapped = english
    ? (nameMaps.enNames.get(apiName) ?? nameMaps.zhNames.get(apiName))
    : (nameMaps.zhNames.get(apiName) ?? nameMaps.enNames.get(apiName));
  if (mapped) return { label: mapped, kind: "entity", multiplier: 1 };

  const shorthand = parseShorthandRewardName(apiName, english);
  if (shorthand) return { label: shorthand, kind: "shorthand", multiplier: 1 };

  // Strip common DA_/DT_/18_/19_ prefixes as a clean fallback
  const cleaned = apiName
    .replace(/^(?:DA|DT)_(?:(?:18|19)_)?/u, "")
    .replace(/(?:Payload|Table|Loot|Orb)$/u, "")
    .replace(/_/g, " ")
    .trim();
  return cleaned ? { label: cleaned, kind: "fallback", multiplier: 1 } : null;
}

function collectBundleItems(node, allTables, nameMaps, english, multiplier = 1, depth = 0, stack = new Set()) {
  if (!node || depth > 10) return [];
  if (Array.isArray(node)) {
    return node.flatMap((child) => collectBundleItems(child, allTables, nameMaps, english, multiplier, depth + 1, stack));
  }
  const rawCount = Number(node.count ?? 1);
  const rawPick = Number(node.pickCount ?? 1);
  const nodeCount = rawCount > 1 ? rawCount : Math.max(1, Number.isFinite(rawPick) ? rawPick : 1);
  const nextMultiplier = multiplier * nodeCount;
  const apiName = String(node.apiName ?? "");

  // Dynamic filtered tables represent a single conceptual reward (e.g. "1x Random Emblem" or "2x 5-cost")
  if (node.dynamic || (Array.isArray(node.filters) && node.filters.length > 0 && (!node.contents || node.contents.length === 0))) {
    const resolved = resolveAtomicReward(node, nameMaps, english);
    return resolved ? [{ label: resolved.label, kind: resolved.kind, count: nextMultiplier * resolved.multiplier }] : [];
  }

  if (ATOMIC_LOOT_LABELS[apiName]) {
    const atomic = ATOMIC_LOOT_LABELS[apiName];
    return [{
      label: english ? atomic.en : atomic.zh,
      kind: atomic.unit ?? "item",
      count: nextMultiplier * (atomic.multiplier ?? 1)
    }];
  }

  if (Array.isArray(node.contents) && node.contents.length > 0) {
    if (node.strategy === "All" || node.contents.length === 1 || node.type === "loot") {
      return node.contents.flatMap((child) => collectBundleItems(child, allTables, nameMaps, english, nextMultiplier, depth + 1, stack));
    }
    // Nested choice inside a bundle: describe as "A / B"
    const choices = node.contents
      .map((child) => formatItemsList(collectBundleItems(child, allTables, nameMaps, english, 1, depth + 1, stack), english))
      .filter(Boolean);
    const uniqueChoices = [...new Set(choices)];
    if (uniqueChoices.length) {
      const choiceText = uniqueChoices.length <= 4
        ? (english ? `Random (${uniqueChoices.join(" / ")})` : `随机其一（${uniqueChoices.join(" / ")}）`)
        : (english ? `Random from ${uniqueChoices.length} options` : `从 ${uniqueChoices.length} 项中随机`);
      return [{ label: choiceText, kind: "choice", count: nextMultiplier }];
    }
    return [];
  }

  if (apiName && allTables.has(apiName) && !stack.has(apiName)) {
    const target = allTables.get(apiName);
    const nextStack = new Set(stack);
    nextStack.add(apiName);
    if (Array.isArray(target) && target.length > 0) {
      return target.flatMap((child) => collectBundleItems(child, allTables, nameMaps, english, nextMultiplier, depth + 1, nextStack));
    }
    if (target && typeof target === "object" && Array.isArray(target.contents) && target.contents.length > 0) {
      return collectBundleItems(target, allTables, nameMaps, english, nextMultiplier, depth + 1, nextStack);
    }
  }

  const resolved = resolveAtomicReward(node, nameMaps, english);
  return resolved ? [{ label: resolved.label, kind: resolved.kind, count: nextMultiplier * resolved.multiplier }] : [];
}

function formatItemsList(items = [], english = false) {
  const merged = new Map();
  for (const item of items) {
    if (!item?.label) continue;
    const prev = merged.get(item.label);
    if (prev) prev.count += item.count;
    else merged.set(item.label, { ...item });
  }
  const parts = [];
  for (const entry of merged.values()) {
    const count = Math.round(entry.count * 100) / 100;
    if (entry.kind === "gold") {
      parts.push(english ? `${count} Gold` : `${count} 金币`);
    } else if (/^(?:次免费刷新|点经验值)/.test(entry.label)) {
      parts.push(`${count}${entry.label}`);
    } else if (count === 1) {
      parts.push(entry.label);
    } else {
      parts.push(english ? `${count}x ${entry.label}` : `${count}× ${entry.label}`);
    }
  }
  return parts.join(" + ");
}

function finiteNumber(value) {
  return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value))
    ? Number(value)
    : null;
}

function expandOutcomeTable(tableNode, allTables, nameMaps, english, options = {}) {
  if (!tableNode) return [];
  const rawContents = Array.isArray(tableNode) ? tableNode : (Array.isArray(tableNode.contents) ? tableNode.contents : []);
  if (!rawContents.length) return [];

  const hasExplicitWeights = rawContents.some((c) => finiteNumber(c?.weight) !== null || finiteNumber(c?.chance) !== null);
  const isAllStrategy = options.grantAll === true || (!Array.isArray(tableNode) && tableNode.strategy === "All");

  if (isAllStrategy) {
    const items = rawContents.flatMap((child) => collectBundleItems(child, allTables, nameMaps, english, 1, 0));
    const summary = formatItemsList(items, english);
    return summary ? [{ chancePct: 100, summary }] : [];
  }

  // Unwrap single wrapper container when it has no own weight/chance
  if (rawContents.length === 1 && !hasExplicitWeights && rawContents[0]?.type === "table") {
    const child = rawContents[0];
    const target = child.contents?.length ? child : allTables.get(child.apiName);
    if (target) {
      const nestedContents = Array.isArray(target) ? target : target.contents;
      if (Array.isArray(nestedContents) && nestedContents.length > 1 && child.strategy !== "All") {
        return expandOutcomeTable(target, allTables, nameMaps, english, options);
      }
    }
  }

  const totalWeight = rawContents.reduce((sum, entry) => sum + (finiteNumber(entry?.weight) ?? 0), 0);
  const outcomes = [];
  for (const child of rawContents) {
    const summary = formatItemsList(collectBundleItems(child, allTables, nameMaps, english, 1, 0), english);
    if (!summary) continue;
    let chancePct = null;
    const explicitChance = finiteNumber(child?.chance);
    const explicitWeight = finiteNumber(child?.weight);
    if (explicitChance !== null) {
      chancePct = Number((explicitChance * 100).toFixed(1));
    } else if (totalWeight > 0 && explicitWeight !== null) {
      chancePct = Number(((explicitWeight / totalWeight) * 100).toFixed(1));
    } else if (!hasExplicitWeights && rawContents.length > 0) {
      chancePct = Number((100 / rawContents.length).toFixed(1));
    }
    outcomes.push({
      ...(chancePct !== null ? { chancePct } : {}),
      summary
    });
  }
  return outcomes;
}

function formatShopOdds(payload) {
  const odds = payload?.shopOdds ?? {};
  const costKeys = [
    ["1", odds.OneCostOdds],
    ["2", odds.TwoCostOdds],
    ["3", odds.ThreeCostOdds],
    ["4", odds.FourCostOdds],
    ["5", odds.FiveCostOdds]
  ];
  const levels = new Set();
  const maps = new Map();
  for (const [cost, rows] of costKeys) {
    const m = new Map();
    for (const pair of Array.isArray(rows) ? rows : []) {
      const lvl = Number(pair[0]);
      const val = Number(pair[1]);
      if (Number.isFinite(lvl) && Number.isFinite(val)) {
        levels.add(lvl);
        m.set(lvl, Number((val * 100).toFixed(1)));
      }
    }
    maps.set(cost, m);
  }
  const sortedLevels = [...levels].sort((a, b) => a - b);
  return sortedLevels.map((level) => {
    const byCost = {};
    for (const [cost] of costKeys) {
      const m = maps.get(cost);
      let current = 0;
      for (const l of sortedLevels) {
        if (l > level) break;
        if (m.has(l)) current = m.get(l);
      }
      byCost[`${cost}cost`] = current;
    }
    return { level, oddsPct: byCost };
  });
}

function formatLevelXp(payload) {
  const breakpoints = payload?.expPerLevel?.ExpBreakpoints ?? [];
  let cumulative = 0;
  return breakpoints.map(([level, xpToNext]) => {
    const row = {
      level: Number(level),
      xpToNext: Number(xpToNext),
      cumulativeXp: cumulative
    };
    cumulative += Number(xpToNext);
    return row;
  });
}

function formatPoolSizes(payload, entityDetails = null) {
  const pool = payload?.shopPool ?? {};
  const copiesByCost = { ...(pool.copiesByCost ?? {}) };
  const unitsByCost = { ...(pool.unitsByCost ?? {}) };
  const poolByCost = { ...(pool.poolByCost ?? {}) };

  // Include Set 19 special 7-cost units if present in entityDetails
  const sevenCostUnits = [...(entityDetails?.units?.values?.() ?? [])].filter((u) => Number(u?.cost) === 7);
  if (sevenCostUnits.length && !copiesByCost["7"]) {
    copiesByCost["7"] = 9;
    unitsByCost["7"] = sevenCostUnits.length;
    poolByCost["7"] = sevenCostUnits.length * 9;
  }
  return {
    copiesByCost,
    unitsByCost,
    poolByCost,
    totalUnits: pool.totalUnits ?? null,
    totalCopies: pool.totalCopies ?? null,
    ...(sevenCostUnits.length ? { sevenCostUnits: sevenCostUnits.map((u) => u.name ?? u.apiName) } : {})
  };
}

function formatAugmentOdds(payload, english) {
  const rounds = payload?.augmentRounds ?? ["2-1", "3-2", "4-2"];
  const dist = payload?.augmentTierDistribution ?? {};
  const rows = (dist.rows ?? []).map((row) => ({
    tiers: (row.tiers ?? []).map((tier) => english ? tier : (AUGMENT_TIER_ZH[tier] ?? tier)),
    weight: row.weight,
    chancePct: Number((Number(row.chance ?? 0) * 100).toFixed(2))
  })).sort((a, b) => b.chancePct - a.chancePct);
  const allPrismatic = rows.find((r) => r.tiers.every((t) => t === (english ? "Prismatic" : "棱彩")));
  const allGold = rows.find((r) => r.tiers.every((t) => t === (english ? "Gold" : "黄金")));
  const hasPrismaticPct = Number(
    rows.filter((r) => r.tiers.includes(english ? "Prismatic" : "棱彩"))
      .reduce((sum, r) => sum + r.chancePct, 0)
      .toFixed(2)
  );
  return {
    rounds,
    totalWeight: dist.totalWeight ?? null,
    highlights: {
      allPrismaticPct: allPrismatic?.chancePct ?? 0,
      allGoldPct: allGold?.chancePct ?? 0,
      atLeastOnePrismaticPct: hasPrismaticPct
    },
    combinations: rows
  };
}

function formatEncounters(payload, entityDetails = null, english = false) {
  const poolEntries = payload?.encounterPool?.entries ?? {};
  const localizedMap = entityDetails?.encounters ?? new Map();
  const keys = new Set([...Object.keys(poolEntries), ...localizedMap.keys()]);
  const encounters = [];
  for (const apiName of keys) {
    const poolRow = poolEntries[apiName] ?? null;
    const loc = localizedMap.get(apiName) ?? null;
    const name = english
      ? (loc?.enName ?? loc?.name ?? apiName)
      : (loc?.name ?? loc?.enName ?? apiName);
    encounters.push({
      apiName,
      name,
      ...(loc?.enName && !english ? { enName: loc.enName } : {}),
      description: loc?.description || loc?.postSpawnDescription || null,
      championHint: poolRow?.championHint ?? null
    });
  }
  return {
    rounds: payload?.encounterPool?.rounds ?? ["1-1"],
    count: encounters.length,
    encounters
  };
}

function formatLootOrbs(payload, allTables, nameMaps, english) {
  const orbs = payload?.lootTables?.orbs ?? {};
  const orbSummaries = [];
  const featuredOrbKeys = [
    "DA_SilverOrb_Stage12",
    "DA_SilverOrb_Stage3+",
    "DA_BlueOrb_Stage123",
    "DA_BlueOrb_Stage4+",
    "DA_GoldOrb_Stage23",
    "DA_GoldOrb_Stage4+",
    "DA_PrismaticOrb_Stage3+",
    "DA_PrismaticOrb_Stage4+"
  ];
  const orderedKeys = [
    ...featuredOrbKeys.filter((k) => orbs[k]),
    ...Object.keys(orbs).filter((k) => !featuredOrbKeys.includes(k) && !EMPTY_ORB_NAMES.has(k))
  ];
  for (const key of orderedKeys.slice(0, 16)) {
    const orb = orbs[key];
    const outcomes = expandOutcomeTable(orb, allTables, nameMaps, english);
    if (!outcomes.length) continue;
    const label = ATOMIC_LOOT_LABELS[key]?.[english ? "en" : "zh"] ?? key.replace(/^DA_/, "");
    orbSummaries.push({
      apiName: key,
      name: label,
      goldValue: orb.goldValue ?? null,
      outcomes
    });
  }
  return {
    count: orbSummaries.length,
    orbs: orbSummaries
  };
}

function buildTraitRewardTables(payload, allTables, nameMaps, english) {
  const tables = new Map();
  const mechanics = payload?.mechanics ?? {};
  const lootTables = payload?.lootTables ?? {};

  // 1. Set 19 cashout ladders (trueDamage, eightBit, hyperpop)
  const ladders = mechanics.cashoutLadders ?? {};
  for (const [ladderKey, mappedKey] of [["trueDamage", "true_damage"], ["eightBit", "eight_bit"], ["hyperpop", "hyperpop"]]) {
    const ladder = ladders[ladderKey];
    if (!ladder?.tiers?.length) continue;
    const meta = TABLE_METADATA[mappedKey];
    const tiers = ladder.tiers.map((t) => {
      const tableObj = lootTables[t.lootCategory]?.[t.lootTable] ?? allTables.get(t.lootTable);
      const options = expandOutcomeTable(tableObj, allTables, nameMaps, english, {
        grantAll: ladderKey === "eightBit"
      });
      const counterUnit = english ? meta.counterEn : meta.counterZh;
      const rangeLabel = t.to != null
        ? `${t.from}–${t.to} ${counterUnit}`
        : `${t.from}+ ${counterUnit}`;
      return {
        tier: t.tier,
        from: t.from ?? null,
        to: t.to ?? null,
        rangeLabel,
        goldValue: t.goldValue ?? null,
        options
      };
    });
    const extraMeta = ladderKey === "trueDamage" ? mechanics.otherCashouts?.DA_TrueDamage19?.values ?? null : null;
    tables.set(mappedKey, {
      tableKey: mappedKey,
      name: english ? meta.enName : meta.zhName,
      enName: meta.enName,
      kind: meta.kind,
      traitApiName: ladder.trait,
      counter: english ? meta.counterEn : meta.counterZh,
      ...(extraMeta ? { rules: extraMeta } : {}),
      tiers
    });
  }

  // 2. Set 18 Coven cashout ladder
  if (mechanics.coven?.levels?.length) {
    const meta = TABLE_METADATA.coven;
    const tiers = mechanics.coven.levels.map((lvl) => ({
      tier: lvl.level,
      from: lvl.essence ?? null,
      to: null,
      rangeLabel: english ? `${lvl.essence} Essence (Level ${lvl.level})` : `${lvl.essence} 精华（第${lvl.level}阶）`,
      goldValue: lvl.estimatedGold ?? null,
      options: expandOutcomeTable(lvl, allTables, nameMaps, english)
    }));
    tables.set("coven", {
      tableKey: "coven",
      name: english ? meta.enName : meta.zhName,
      enName: meta.enName,
      kind: meta.kind,
      counter: english ? meta.counterEn : meta.counterZh,
      tiers
    });
  }

  // 3. Set 19 Collab cashouts (stage 2-6)
  if (lootTables.collabCashouts && Object.keys(lootTables.collabCashouts).length) {
    const meta = TABLE_METADATA.collab;
    const stageKeys = Object.keys(lootTables.collabCashouts)
      .filter((k) => /^DT_Collab19_CashoutStage\d+$/i.test(k))
      .sort();
    const tiers = stageKeys.map((key) => {
      const stageNum = Number(key.match(/Stage(\d+)/i)?.[1] ?? 0);
      return {
        tier: stageNum,
        rangeLabel: english ? `Stage ${stageNum}` : `第 ${stageNum} 阶段`,
        options: expandOutcomeTable(lootTables.collabCashouts[key], allTables, nameMaps, english)
      };
    });
    if (tiers.length) {
      tables.set("collab", {
        tableKey: "collab",
        name: english ? meta.enName : meta.zhName,
        enName: meta.enName,
        kind: meta.kind,
        tiers
      });
    }
  }

  // 4. Set 19 Ionic Spark gifts
  if (lootTables.ionicSparkGifts && Object.keys(lootTables.ionicSparkGifts).length) {
    const meta = TABLE_METADATA.ionic_spark;
    const rewardKeys = Object.keys(lootTables.ionicSparkGifts)
      .filter((k) => /^DT_IonicSpark19_RewardTable\d+$/i.test(k))
      .sort();
    const tiers = rewardKeys.map((key) => {
      const tierNum = Number(key.match(/RewardTable(\d+)/i)?.[1] ?? 0);
      return {
        tier: tierNum,
        rangeLabel: english ? `Tier ${tierNum}` : `第 ${tierNum} 档`,
        options: expandOutcomeTable(lootTables.ionicSparkGifts[key], allTables, nameMaps, english)
      };
    });
    if (tiers.length) {
      tables.set("ionic_spark", {
        tableKey: "ionic_spark",
        name: english ? meta.enName : meta.zhName,
        enName: meta.enName,
        kind: meta.kind,
        tiers
      });
    }
  }

  // 5. Set 19 Indie (Seraphine) gifts
  if (lootTables.seraphineGifts && Object.keys(lootTables.seraphineGifts).length) {
    const meta = TABLE_METADATA.indie;
    const tiers = [
      { key: "DT_Seraphine19_SpecialLootTable_FirstReward", tier: 1, zh: "首次礼物", en: "First Gift" },
      { key: "DT_Seraphine19_SpecialLootTable_SecondReward_ForReal", tier: 2, zh: "二次礼物", en: "Second Gift" }
    ]
      .filter((row) => lootTables.seraphineGifts[row.key])
      .map((row) => ({
        tier: row.tier,
        rangeLabel: english ? row.en : row.zh,
        options: expandOutcomeTable(lootTables.seraphineGifts[row.key], allTables, nameMaps, english)
      }));
    if (tiers.length) {
      tables.set("indie", {
        tableKey: "indie",
        name: english ? meta.enName : meta.zhName,
        enName: meta.enName,
        kind: meta.kind,
        tiers
      });
    }
  }

  // 6. Set 19 Twisted Fate cards
  if (lootTables.twistedFate && Object.keys(lootTables.twistedFate).length) {
    const meta = TABLE_METADATA.twisted_fate;
    const handLabels = {
      DT_TwistedFate19_3OfAKindLoot: { zh: "三条（3张相同）", en: "Three of a Kind" },
      DT_TwistedFate19_5OfAKindLoot: { zh: "五条（5张相同）", en: "Five of a Kind" },
      DT_TwistedFate19_5OfAKindRepeatLoot: { zh: "五条（重复触发）", en: "Five of a Kind (Repeat)" },
      DA_TwistedFate19_Tier5MysterBox: { zh: "5阶神秘宝箱", en: "Tier 5 Mystery Box" },
      DA_TwistedFate19_HandLoot_Four: { zh: "四条", en: "Four of a Kind" },
      DA_TwistedFate19_HandLoot_RoyalFlush: { zh: "皇家同花顺", en: "Royal Flush" },
      DA_TwistedFate19_HandLoot_Lucky7s: { zh: "幸运777", en: "Lucky 7s" },
      DA_TwistedFate19_HandLoot_Heart: { zh: "红桃牌型", en: "Heart Hand" },
      DA_TwistedFate19_HandLoot_FireStarted: { zh: "连胜开火", en: "Fire Started" }
    };
    const tiers = Object.entries(lootTables.twistedFate)
      .map(([key, obj], index) => {
        const options = expandOutcomeTable(obj, allTables, nameMaps, english);
        if (!options.length) return null;
        const label = handLabels[key]?.[english ? "en" : "zh"] ?? key.replace(/^(?:DA|DT)_TwistedFate19_/i, "");
        return { tier: index + 1, rangeLabel: label, options };
      })
      .filter(Boolean);
    if (tiers.length) {
      tables.set("twisted_fate", {
        tableKey: "twisted_fate",
        name: english ? meta.enName : meta.zhName,
        enName: meta.enName,
        kind: meta.kind,
        tiers
      });
    }
  }

  // 7. Golden Egg (both Set 18 and Set 19)
  if (mechanics.goldenEgg?.outcomes && Object.keys(mechanics.goldenEgg.outcomes).length) {
    const meta = TABLE_METADATA.golden_egg;
    const options = Object.values(mechanics.goldenEgg.outcomes).map((outcome) => {
      const summary = formatItemsList(collectBundleItems(outcome, allTables, nameMaps, english, 1, 0), english);
      const chancePct = Number.isFinite(Number(outcome?.chance))
        ? Number((Number(outcome.chance) * 100).toFixed(1))
        : null;
      return summary ? { ...(chancePct !== null ? { chancePct } : {}), summary } : null;
    }).filter(Boolean);
    if (options.length) {
      tables.set("golden_egg", {
        tableKey: "golden_egg",
        name: english ? meta.enName : meta.zhName,
        enName: meta.enName,
        kind: meta.kind,
        hatchRounds: mechanics.goldenEgg.hatchRounds ?? 11,
        tiers: [{
          tier: 1,
          rangeLabel: english ? `${mechanics.goldenEgg.hatchRounds ?? 11} Turns` : `孵化 ${mechanics.goldenEgg.hatchRounds ?? 11} 回合`,
          options
        }]
      });
    }
  }

  // 8. Prismatic Tours, Unearthed Treasure, Trait Ladder, Beat Drop, Cheat Code, Call to Chaos
  const categoryBuilders = [
    { key: "prismatic_tours", source: lootTables.prismaticTours },
    { key: "unearthed_treasure", source: lootTables.unearthedTreasure },
    { key: "trait_ladder", source: lootTables.traitLadder },
    { key: "beat_drop", source: lootTables.beatDrop },
    { key: "cheat_code", source: lootTables.cheatCode },
    { key: "call_to_chaos", source: lootTables.callToChaos },
    { key: "booster_packs", source: lootTables.boosterPacks }
  ];
  for (const { key, source } of categoryBuilders) {
    if (!source || !Object.keys(source).length) continue;
    const meta = TABLE_METADATA[key];
    const tiers = Object.entries(source)
      .map(([entryKey, obj], idx) => {
        const options = expandOutcomeTable(obj, allTables, nameMaps, english);
        if (!options.length) return null;
        const label = entryKey
          .replace(/^(?:DT|DA)_(?:19_|18_)?/i, "")
          .replace(/_/g, " ");
        return { tier: idx + 1, rangeLabel: label, options };
      })
      .filter(Boolean);
    if (tiers.length) {
      tables.set(key, {
        tableKey: key,
        name: english ? meta.enName : meta.zhName,
        enName: meta.enName,
        kind: meta.kind,
        tiers
      });
    }
  }

  // 9. Set 18 Draven Bounties
  if (mechanics.dravenBounties && Object.keys(mechanics.dravenBounties).length) {
    const meta = TABLE_METADATA.draven_bounties;
    const tiers = Object.entries(mechanics.dravenBounties).map(([key, row], idx) => ({
      tier: idx + 1,
      rangeLabel: key.replace(/^DA_DravenUniqueTrait18_Bounty/i, ""),
      options: [{ summary: JSON.stringify(row.values ?? row) }]
    }));
    tables.set("draven_bounties", {
      tableKey: "draven_bounties",
      name: english ? meta.enName : meta.zhName,
      enName: meta.enName,
      kind: meta.kind,
      tiers
    });
  }

  return tables;
}

export function resolveRewardTableKey(rawKey, availableKeys = []) {
  const target = normalizeAlias(rawKey);
  if (!target) return null;
  const available = new Set(availableKeys);
  if (available.has(rawKey)) return rawKey;

  for (const [key, meta] of Object.entries(TABLE_METADATA)) {
    if (!available.has(key)) continue;
    const names = [key, meta.zhName, meta.enName, ...(meta.aliases ?? [])].map(normalizeAlias).filter(Boolean);
    if (names.some((alias) => alias === target || target.includes(alias) || alias.includes(target))) {
      return key;
    }
  }
  return null;
}

function filterTiersByInput(tiers = [], tierInput = null) {
  if (tierInput === null || tierInput === undefined) return { matchedTiers: tiers, exactMatch: null };
  const num = Number(tierInput);
  if (!Number.isFinite(num)) return { matchedTiers: tiers, exactMatch: null };
  // First check range match (e.g. Bling 500 or Score 100000 or Hype 250)
  const byRange = tiers.find((t) => (
    Number.isFinite(t.from)
    && num >= t.from
    && (t.to == null || num < t.to)
  ));
  if (byRange) {
    const idx = tiers.indexOf(byRange);
    return {
      matchedTiers: tiers.slice(Math.max(0, idx - 1), Math.min(tiers.length, idx + 2)),
      exactMatch: byRange
    };
  }
  const byTierIndex = tiers.find((t) => Number(t.tier) === num);
  if (byTierIndex) {
    const idx = tiers.indexOf(byTierIndex);
    return {
      matchedTiers: tiers.slice(Math.max(0, idx - 1), Math.min(tiers.length, idx + 2)),
      exactMatch: byTierIndex
    };
  }
  return { matchedTiers: tiers, exactMatch: null };
}

export function queryGameMechanicsTables(tablesBundle, input = {}, options = {}) {
  const payload = tablesBundle?.payload ?? tablesBundle ?? {};
  const english = String(options.locale ?? "zh-CN").toLowerCase().startsWith("en");
  const seasonContextId = String(options.seasonContextId ?? "unknown");
  const tftSet = String(payload?._metadata?.set ?? options.tftSet ?? "TFTSet19");
  const updatedAt = tablesBundle?.updatedAt ?? payload?._metadata?.generated ?? new Date().toISOString();
  const sourceUrl = tablesBundle?.url ?? metaTftTablesUrl(tftSet);

  const allTables = buildLookupIndex(payload);
  const nameMaps = buildEntityNameMaps(options.catalog, options.entityDetails);
  const rewardTables = buildTraitRewardTables(payload, allTables, nameMaps, english);
  const availableRewardTables = [...rewardTables.values()].map((t) => ({
    tableKey: t.tableKey,
    name: t.name,
    enName: t.enName,
    kind: t.kind,
    tierCount: t.tiers?.length ?? 0
  }));

  const requestedCategory = String(input.category ?? "overview").trim().toLowerCase();
  const category = GAME_MECHANICS_TABLE_CATEGORIES.includes(requestedCategory) ? requestedCategory : "overview";
  const levelFilter = Number.isInteger(Number(input.level)) ? Number(input.level) : null;

  const base = {
    schemaVersion: METATFT_TABLES_SCHEMA_VERSION,
    type: "game_mechanics_tables",
    category,
    scope: {
      seasonContextId,
      tftSet,
      locale: english ? "en-US" : "zh-CN"
    },
    source: {
      provider: "MetaTFT",
      sourceType: "metatft_tables",
      sourceId: sourceUrl,
      updatedAt
    },
    updatedAt
  };

  if (category === "overview") {
    return {
      ...base,
      availableCategories: GAME_MECHANICS_TABLE_CATEGORIES.filter((c) => c !== "overview"),
      availableRewardTables,
      poolSizes: formatPoolSizes(payload, options.entityDetails),
      augmentRounds: payload?.augmentRounds ?? ["2-1", "3-2", "4-2"],
      encounterCount: Object.keys(payload?.encounterPool?.entries ?? {}).length || (options.entityDetails?.encounters?.size ?? 0)
    };
  }

  if (category === "shop_odds") {
    const allOdds = formatShopOdds(payload);
    const rows = levelFilter ? allOdds.filter((r) => r.level === levelFilter) : allOdds;
    return {
      ...base,
      levelFilter,
      shopOdds: rows.length ? rows : allOdds,
      poolSizes: formatPoolSizes(payload, options.entityDetails)
    };
  }

  if (category === "pool_sizes") {
    return {
      ...base,
      poolSizes: formatPoolSizes(payload, options.entityDetails)
    };
  }

  if (category === "level_xp") {
    const rows = formatLevelXp(payload);
    return {
      ...base,
      levelFilter,
      expPerLevel: levelFilter ? rows.filter((r) => r.level === levelFilter) : rows,
      income: {
        passiveIncome: payload?.passiveIncome ?? null,
        winStreakIncome: payload?.winStreakIncome ?? null,
        lossStreakIncome: payload?.lossStreakIncome ?? null
      }
    };
  }

  if (category === "augment_odds") {
    return {
      ...base,
      augmentOdds: formatAugmentOdds(payload, english)
    };
  }

  if (category === "encounters") {
    return {
      ...base,
      encounters: formatEncounters(payload, options.entityDetails, english)
    };
  }

  if (category === "loot_orbs") {
    return {
      ...base,
      lootOrbs: formatLootOrbs(payload, allTables, nameMaps, english)
    };
  }

  // category === "trait_rewards"
  const rawTableKey = String(input.tableKey ?? "").trim();
  if (!rawTableKey) {
    return {
      ...base,
      status: "table_list",
      availableRewardTables,
      featuredTables: [...rewardTables.values()]
        .filter((t) => t.kind === "trait_cashout")
        .map((t) => ({
          tableKey: t.tableKey,
          name: t.name,
          counter: t.counter ?? null,
          tierCount: t.tiers.length,
          minThreshold: t.tiers[0]?.from ?? null,
          maxThreshold: t.tiers.at(-1)?.from ?? null
        }))
    };
  }

  const resolvedKey = resolveRewardTableKey(rawTableKey, [...rewardTables.keys()]);
  if (!resolvedKey) {
    return {
      ...base,
      status: "not_found",
      requestedTableKey: rawTableKey,
      availableRewardTables
    };
  }

  const table = rewardTables.get(resolvedKey);
  const { matchedTiers, exactMatch } = filterTiersByInput(table.tiers, input.tier ?? null);
  return {
    ...base,
    status: "found",
    table: {
      ...table,
      totalTiers: table.tiers.length,
      ...(exactMatch ? { matchedTier: exactMatch } : {}),
      tiers: matchedTiers
    },
    availableRewardTables
  };
}

export const ITEM_DISPLAY_VERSION = "s18-pbe-items-zh-2026-08-21";

export const ITEM_ALIAS_OVERRIDES = [
  {
    apiName: "DA_18_EmblemBrawler",
    aliases: ["斗转", "斗士转", "斗士转职", "斗士纹章"],
    confidence: 1,
    source: "manual_current_set_player_aliases",
    season: "TFT18"
  },
  {
    apiName: "DA_RedBuff",
    zhName: "红霸符",
    shortName: "红霸符",
    preferredDisplayName: "红霸符",
    aliases: ["红buff", "红霸符", "redbuff", "red buff"],
    excludedAliases: ["日炎", "日炎斗篷", "sunfire", "sunfire cape"],
    suppressDerivedAliases: true,
    preferZhName: true,
    confidence: 1,
    source: "manual_s18_item_identity",
    season: "TFT18"
  },
  {
    apiName: "DA_RedBuffRadiant",
    zhName: "光明版红霸符",
    shortName: "光明红霸符",
    preferredDisplayName: "光明版红霸符",
    aliases: ["光明红buff", "光红buff", "光明红霸符", "光红霸符", "radiant red buff"],
    excludedAliases: ["光明日炎", "光日炎", "光明日炎斗篷", "光日炎斗篷"],
    suppressDerivedAliases: true,
    preferZhName: true,
    confidence: 1,
    source: "manual_s18_item_identity",
    season: "TFT18"
  },
  {
    apiName: "DA_18_EmblemBlossom",
    zhName: "灵魂莲华纹章",
    shortName: "灵魂莲华纹章",
    preferredDisplayName: "灵魂莲华纹章",
    aliases: ["Blossom Emblem"],
    preferZhName: true,
    confidence: 1,
    source: "manual_from_verified_s18_trait_name",
    season: "TFT18"
  },
  {
    apiName: "DA_18_EmblemFloraFatalis",
    zhName: "绝命花妖纹章",
    shortName: "绝命花妖纹章",
    preferredDisplayName: "绝命花妖纹章",
    aliases: ["Flora Fatalis Emblem", "花妖纹章", "绝命花妖转", "花妖转"],
    preferZhName: true,
    confidence: 1,
    source: "manual_from_verified_s18_trait_name",
    season: "TFT18"
  },
  {
    apiName: "DA_18_EmblemFloraFatalisAugment",
    zhName: "强化版绝命花妖纹章",
    shortName: "强化版绝命花妖纹章",
    preferredDisplayName: "强化版绝命花妖纹章",
    aliases: ["Flora Fatalis Emblem Augment", "绝命花妖强化纹章"],
    excludedAliases: ["绝命花妖纹章", "Flora Fatalis Emblem"],
    preferZhName: true,
    confidence: 1,
    source: "manual_from_verified_s18_trait_name",
    season: "TFT18"
  },
  {
    apiName: "DA_18_EmblemJuggernaut",
    zhName: "主宰纹章",
    shortName: "主宰纹章",
    preferredDisplayName: "主宰纹章",
    aliases: ["Juggernaut Emblem"],
    preferZhName: true,
    confidence: 1,
    source: "manual_from_verified_s18_trait_name",
    season: "TFT18"
  },
  {
    apiName: "DA_18_EmblemPrimal",
    zhName: "野兽之灵纹章",
    shortName: "野兽之灵纹章",
    preferredDisplayName: "野兽之灵纹章",
    aliases: ["Primal Emblem"],
    preferZhName: true,
    confidence: 1,
    source: "manual_from_verified_s18_trait_name",
    season: "TFT18"
  },
  {
    apiName: "DA_Artifact_ForbiddenIdol",
    zhName: "禁忌雕像",
    shortName: "禁忌雕像",
    preferredDisplayName: "禁忌雕像",
    aliases: ["Forbidden Idol"],
    preferZhName: true,
    confidence: 1,
    source: "communitydragon_pbe_2026_08_05_zh_cn",
    season: "TFT18"
  },
  {
    apiName: "DA_MasterworkUpgrade",
    zhName: "杰作升级",
    shortName: "杰作升级",
    preferredDisplayName: "杰作升级",
    aliases: ["Masterwork Upgrade"],
    preferZhName: true,
    confidence: 1,
    source: "communitydragon_pbe_2026_08_05_zh_cn",
    season: "TFT18"
  },
  {
    apiName: "DA_18_EmblemHunter",
    zhName: "猎人纹章",
    shortName: "猎人纹章",
    preferredDisplayName: "猎人纹章",
    aliases: ["猎手纹章"],
    preferZhName: true,
    confidence: 1,
    source: "communitydragon_pbe_2026_08_05_zh_cn",
    season: "TFT18"
  },
  {
    apiName: "DA_18_EmblemSprykin",
    zhName: "约德尔人纹章",
    shortName: "约德尔人纹章",
    preferredDisplayName: "约德尔人纹章",
    aliases: ["约德尔人…纹章", "小精灵纹章", "迅灵纹章"],
    preferZhName: true,
    confidence: 1,
    source: "communitydragon_pbe_2026_08_05_zh_cn",
    season: "TFT18"
  },
  {
    apiName: "DA_18_EmblemVanguard",
    zhName: "重装战士纹章",
    shortName: "重装战士纹章",
    preferredDisplayName: "重装战士纹章",
    aliases: ["前卫纹章"],
    preferZhName: true,
    confidence: 1,
    source: "communitydragon_pbe_2026_08_05_zh_cn",
    season: "TFT18"
  },
  {
    apiName: "TFT17_Item_HPTankEmblemItem",
    shortName: "斗士转",
    aliases: ["斗转", "斗士转", "斗士转职", "斗士纹章"],
    confidence: 1,
    source: "manual_current_set_player_aliases",
    season: "TFT17"
  },
  {
    apiName: "TFT_Item_GuinsoosRageblade",
    zhName: "鬼索的狂暴之刃",
    shortName: "羊刀",
    aliases: ["羊刀", "鬼索", "鬼索的狂暴之刃", "guinsoo"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_InfinityEdge",
    zhName: "无尽之刃",
    shortName: "无尽",
    aliases: ["无尽", "无尽之刃", "ie"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_LastWhisper",
    zhName: "最后的轻语",
    shortName: "轻语",
    aliases: ["轻语", "最后的轻语"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_RunaansHurricane",
    zhName: "海妖之怒",
    shortName: "海妖之怒",
    aliases: ["海妖", "海妖之怒", "Kraken's Fury"],
    confidence: 1,
    source: "manual_historical_aliases"
  },
  {
    apiName: "TFT_Item_MadredsBloodrazor",
    zhName: "巨人杀手",
    shortName: "巨人杀手",
    aliases: ["巨杀", "巨人杀手", "Giant Slayer"],
    confidence: 1,
    source: "manual_historical_aliases"
  },
  {
    apiName: "TFT_Item_Artifact_RapidFirecannon",
    zhName: "疾射火炮",
    shortName: "疾射火炮",
    aliases: ["神器火炮", "火炮神器", "神器疾射火炮", "rapid firecannon artifact", "artifact rapid firecannon"],
    confidence: 1,
    source: "manual_official_name_with_historical_aliases"
  },
  {
    apiName: "TFT_Item_Bloodthirster",
    zhName: "饮血剑",
    shortName: "饮血",
    aliases: ["饮血", "饮血剑", "bt", "bloodthirster"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_BlueBuff",
    zhName: "蓝霸符",
    shortName: "蓝buff",
    aliases: ["蓝buff", "蓝霸符", "蓝", "bluebuff", "blue buff"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_BrambleVest",
    zhName: "棘刺背心",
    shortName: "反甲",
    aliases: ["反甲", "棘刺背心", "bramble", "bramble vest"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_DragonsClaw",
    zhName: "巨龙之爪",
    shortName: "龙牙",
    aliases: ["龙牙", "巨龙之爪", "dclaw", "dragonclaw", "dragon's claw"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_GargoyleStoneplate",
    zhName: "石像鬼石板甲",
    shortName: "石像鬼",
    aliases: ["石像鬼", "石像鬼石板甲", "板甲", "gargoyle", "gargoyle stoneplate"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_IonicSpark",
    zhName: "离子火花",
    shortName: "离子",
    aliases: ["离子", "离子火花", "ionicspark", "ionic spark"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_JeweledGauntlet",
    zhName: "珠光护手",
    shortName: "法爆",
    aliases: ["法爆", "珠光", "珠光护手", "jg", "jeweled gauntlet"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_Morellonomicon",
    zhName: "莫雷洛秘典",
    shortName: "鬼书",
    aliases: ["鬼书", "莫雷洛", "莫雷洛秘典", "morello", "morellonomicon"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_RabadonsDeathcap",
    zhName: "灭世者的死亡之帽",
    shortName: "帽子",
    aliases: ["帽子", "大帽", "大帽子", "灭世者的死亡之帽", "rabadon", "deathcap"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_RedBuff",
    // The legacy API id is Sunfire Cape in the current official catalog.
    // Red Buff aliases belong to TFT_Item_RapidFireCannon below.
    shortName: "日炎",
    aliases: ["日炎", "日炎斗篷", "sunfire", "sunfire cape"],
    confidence: 1,
    source: "manual_current_official_aliases",
    season: "TFT17"
  },
  {
    // The legacy API token says RapidFireCannon, but the current official
    // catalog identifies it as Red Buff.
    apiName: "TFT_Item_RapidFireCannon",
    shortName: "红霸符",
    aliases: ["红buff", "红霸符", "redbuff", "red buff"],
    confidence: 1,
    source: "manual_current_official_aliases",
    season: "TFT17"
  },
  {
    apiName: "TFT_Item_Redemption",
    zhName: "振奋盔甲",
    shortName: "振奋",
    aliases: ["救赎", "救赎","Spirit Visage"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_StatikkShiv",
    zhName: "虚空之杖",
    shortName: "电刀",
    aliases: ["电刀", "法穿", "虚空之杖", "法穿棒", "法穿杖", "statikk", "shiv", "Void Staff", "voidstaff"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_SteraksGage",
    zhName: "斯特拉克的挑战护手",
    shortName: "血手",
    aliases: ["血手", "斯特拉克", "斯特拉克的挑战护手", "sterak", "steraks"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_TitansResolve",
    zhName: "泰坦的坚决",
    shortName: "泰坦",
    aliases: ["泰坦", "泰坦的坚决", "titans", "titan's resolve"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_WarmogsArmor",
    zhName: "狂徒铠甲",
    shortName: "狂徒",
    aliases: ["狂徒", "狂徒铠甲", "warmog", "warmogs"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_ThiefsGloves",
    zhName: "窃贼手套",
    shortName: "偷偷",
    aliases: ["偷偷", "偷手套", "窃贼手套", "thief", "thiefs gloves"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_AdaptiveHelm",
    zhName: "适应性头盔",
    shortName: "头盔",
    aliases: ["头盔", "适应性头盔", "adaptive helm"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_ArchangelsStaff",
    zhName: "大天使之杖",
    shortName: "大天使",
    aliases: ["大天使", "大天使之杖", "archangel", "archangels"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_Crownguard",
    zhName: "冕卫",
    shortName: "冕卫",
    aliases: ["冕卫", "皇冠", "crownguard"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_BFSword",
    shortName: "大剑",
    aliases: ["大剑", "暴风之剑", "暴风大剑", "bf", "bfsword"],
    confidence: 1,
    source: "manual_current_official_aliases",
    season: "TFT17"
  },
  {
    apiName: "TFT_Item_RecurveBow",
    zhName: "反曲之弓",
    shortName: "弓",
    aliases: ["弓", "反曲弓", "反曲之弓", "recurve bow"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_NeedlesslyLargeRod",
    zhName: "无用大棒",
    shortName: "大棒",
    aliases: ["大棒", "无用大棒", "法棒", "rod"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_TearOfTheGoddess",
    zhName: "女神之泪",
    shortName: "眼泪",
    aliases: ["眼泪", "女神泪", "女神之泪", "tear"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_ChainVest",
    zhName: "锁子甲",
    shortName: "锁子甲",
    aliases: ["锁子甲", "护甲", "甲", "chain vest"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_NegatronCloak",
    zhName: "负极斗篷",
    shortName: "斗篷",
    aliases: ["斗篷", "负极斗篷", "魔抗", "cloak"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_GiantsBelt",
    zhName: "巨人腰带",
    shortName: "腰带",
    aliases: ["腰带", "巨人腰带", "belt"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_SparringGloves",
    zhName: "拳套",
    shortName: "拳套",
    aliases: ["拳套", "gloves", "sparring gloves"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_Spatula",
    zhName: "金铲铲",
    shortName: "铲子",
    aliases: ["铲子", "金铲铲", "spatula"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_FryingPan",
    zhName: "金锅锅",
    shortName: "锅",
    aliases: ["锅", "平底锅", "金锅锅", "frying pan"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_ForceOfNature",
    shortName: "金铲铲冠冕",
    aliases: ["金铲铲冠冕", "自然", "自然之力", "人口装", "tactician's crown", "force of nature", "fon"],
    confidence: 1,
    source: "manual_current_official_aliases",
    season: "TFT17"
  },
  {
    apiName: "TFT_Item_FrozenHeart",
    zhName: "圣盾使的誓约",
    shortName: "冰甲",
    aliases: ["冰心", "圣盾使的誓约", "冰甲","frozen heart"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_GuardianAngel",
    zhName: "夜之锋刃",
    shortName: "夜刃",
    aliases: ["复活甲", "夜刃", "ga", "Edge of Night"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_HandOfJustice",
    zhName: "正义之手",
    shortName: "正义",
    aliases: ["正义", "正义之手", "hoj", "hand of justice"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_NightHarvester",
    zhName: "坚定之心",
    shortName: "心之钢",
    aliases: ["心钢", "心之钢", "坚定之心","night harvester"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_SunfireCape",
    zhName: "日炎斗篷",
    shortName: "日炎",
    aliases: ["日炎", "日炎斗篷", "sunfire", "sunfire cape"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_TrapClaw",
    zhName: "伏击之爪",
    shortName: "伏击",
    aliases: ["伏击", "伏击之爪", "trap claw"],
    confidence: 1,
    source: "manual_historical_aliases"
  },
  {
    apiName: "TFT_Item_PowerGauntlet",
    zhName: "强袭者的链枷",
    shortName: "破防",
    aliases: ["破防", "强袭者的链枷", "striker's flail", "power gauntlet"],
    confidence: 1,
    source: "manual_player_alias",
    season: "TFT17",
    expiresWhen: "The official item identity or common player shorthand changes."
  },
  {
    apiName: "TFT5_Item_TrapClawRadiant",
    zhName: "光明版强袭者的链枷",
    shortName: "光破防",
    aliases: ["光破防", "光明破防", "光明版强袭者的链枷", "radiant striker's flail"],
    suppressDerivedAliases: true,
    confidence: 1,
    source: "manual_player_alias",
    season: "TFT17",
    expiresWhen: "The official item identity or common player shorthand changes."
  },
  {
    apiName: "TFT_Item_TacticiansRing",
    shortName: "金锅铲冠冕",
    aliases: ["金锅铲冠冕", "tactician's cape"],
    confidence: 0.9,
    source: "manual_current_official_aliases",
    season: "TFT17"
  },
  {
    apiName: "TFT_Item_TacticiansScepter",
    shortName: "金锅锅冠冕",
    aliases: ["金锅锅冠冕", "tactician's shield"],
    confidence: 0.9,
    source: "manual_current_official_aliases",
    season: "TFT17"
  },
  {
    apiName: "TFT_Item_Artifact_Fishbones",
    zhName: "鱼骨头",
    shortName: "鱼骨头",
    aliases: ["鱼骨头", "fishbones"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_Artifact_LichBane",
    zhName: "巫妖之祸",
    shortName: "巫妖",
    aliases: ["巫妖", "巫妖之祸", "lich bane"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_Artifact_LudensTempest",
    zhName: "卢登的激荡",
    shortName: "卢登",
    aliases: ["卢登", "卢登的激荡", "luden", "ludens tempest"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_Artifact_NavoriFlickerblades",
    zhName: "烁刃",
    shortName: "烁刃",
    aliases: ["烁刃", "纳沃利", "纳沃利闪刃", "navori", "navori flickerblades"],
    confidence: 1,
    source: "manual_official_name_with_historical_aliases"
  },
  {
    apiName: "TFT_Item_Artifact_ProwlersClaw",
    zhName: "暗行者之爪",
    shortName: "暗爪",
    aliases: ["暗爪", "暗行者之爪", "prowler", "prowlers claw"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_Artifact_SeekersArmguard",
    shortName: "护臂",
    aliases: ["护臂", "探索者的护臂", "探索者护臂", "seekers armguard"],
    confidence: 1,
    source: "manual_current_official_aliases",
    season: "TFT17"
  },
  {
    apiName: "TFT_Item_Artifact_SilvermereDawn",
    shortName: "密银",
    aliases: ["密银", "密银黎明", "秘银黎明", "银织黎明", "秘银", "silvermere dawn"],
    confidence: 1,
    source: "manual_current_official_aliases",
    season: "TFT17"
  },
  {
    apiName: "TFT_Item_Artifact_TalismanOfAscension",
    zhName: "飞升护符",
    shortName: "飞升",
    aliases: ["飞升", "飞升护符", "talisman of ascension"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Item_Artifact_TitanicHydra",
    zhName: "巨型九头蛇",
    shortName: "巨型九头蛇",
    aliases: ["巨九", "九头蛇", "巨型九头蛇", "hydra", "titanic hydra"],
    confidence: 1,
    source: "manual_official_name_with_historical_aliases"
  },
  {
    apiName: "TFT_Item_Artifact_VoidGauntlet",
    shortName: "虚空护手",
    aliases: ["虚空护手", "虚空手套", "void gauntlet"],
    confidence: 0.9,
    source: "manual_current_official_aliases",
    season: "TFT17"
  },
  {
    apiName: "TFT_Item_Artifact_WitsEnd",
    zhName: "智慧末刃",
    shortName: "智慧末刃",
    aliases: ["智慧末刃", "智慧末", "wits end", "wit's end"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT4_Item_OrnnDeathsDefiance",
    shortName: "死亡之蔑",
    aliases: ["死亡之蔑", "死亡之舞", "死舞", "death's defiance", "deaths defiance"],
    confidence: 1,
    source: "manual_current_official_aliases",
    season: "TFT17"
  },
  {
    apiName: "TFT4_Item_OrnnInfinityForce",
    zhName: "三相之力",
    shortName: "三相",
    aliases: ["三相", "三相之力", "三项", "三项之力", "infinity force", "trinity force"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT4_Item_OrnnTheCollector",
    shortName: "金币收集者",
    aliases: ["金币收集者", "收集者", "coin collector"],
    confidence: 1,
    source: "manual_current_official_aliases",
    season: "TFT17"
  },
  {
    apiName: "TFT4_Item_OrnnZhonyasParadox",
    zhName: "中娅悖论",
    shortName: "金身",
    aliases: ["金身", "中娅", "中娅悖论", "zhonya", "zhonyas paradox"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT9_Item_CrownOfDemacia",
    zhName: "德玛西亚王冠",
    shortName: "德玛王冠",
    aliases: ["德玛王冠", "德玛西亚王冠", "crown of demacia"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT9_Item_OrnnHorizonFocus",
    shortName: "狙击",
    aliases: ["狙击", "狙击手的专注", "sniper's focus"],
    confidence: 1,
    source: "manual_current_official_aliases",
    season: "TFT17"
  },
  {
    apiName: "TFT9_Item_OrnnHullbreaker",
    shortName: "碎舰",
    aliases: ["碎舰", "碎舰者", "破舰者", "hullbreaker"],
    confidence: 1,
    source: "manual_current_official_aliases",
    season: "TFT17"
  },
  {
    apiName: "TFT_Item_Leviathan",
    shortName: "纳什",
    // Leviathan remains a valid historical lookup term for this current item
    // and lets its radiant form derive the established "光明利维坦" alias.
    aliases: ["纳什", "纳什之牙", "利维坦", "nashor's tooth", "leviathan"],
    confidence: 0.8,
    source: "manual_current_official_aliases",
    season: "TFT17"
  },
  {
    apiName: "TFT_Item_SpectralGauntlet",
    shortName: "薄暮",
    aliases: ["薄暮", "薄暮法袍", "evenshroud"],
    confidence: 0.8,
    source: "manual_current_official_aliases",
    season: "TFT17"
  },
  {
    apiName: "TFT_Item_UnstableConcoction",
    zhName: "正义之手",
    shortName: "正义",
    preferredDisplayName: "正义",
    aliases: ["正义", "正义之手", "合剂", "不稳定合剂", "不稳定药剂", "unstable concoction"],
    confidence: 1,
    source: "manual_historical_aliases",
    season: "TFT17",
    expiresWhen: "The official current display name or supported historical inputs change."
  },
  {
    apiName: "TFT_Item_Artifact_AegisOfDawn",
    zhName: "黎明圣盾",
    shortName: "黎明盾",
    aliases: ["黎明盾", "黎明圣盾", "aegis of dawn"],
    confidence: 0.8,
    source: "manual"
  },
  {
    apiName: "TFT_Item_Artifact_AegisOfDusk",
    shortName: "黄昏盾",
    aliases: ["黄昏盾", "黄昏圣盾", "暮光盾", "暮光圣盾", "aegis of dusk"],
    confidence: 0.8,
    source: "manual_current_official_aliases",
    season: "TFT17"
  },
  {
    apiName: "TFT_Item_Artifact_BlightingJewel",
    zhName: "枯萎珠宝",
    shortName: "枯萎珠宝",
    aliases: ["枯萎珠宝", "blighting jewel"],
    confidence: 0.75,
    source: "manual"
  },
  {
    apiName: "TFT_Item_Artifact_CappaJuice",
    shortName: "Cappa Juice",
    aliases: ["帽子饮品", "帽子果汁", "Cappa Juice", "cappa juice", "cappajuice"],
    confidence: 1,
    source: "riot_tft_patch_notes_en"
  },
  {
    apiName: "TFT_Item_Artifact_Dawncore",
    zhName: "黎明核心",
    shortName: "黎明核心",
    aliases: ["黎明核心", "dawncore"],
    confidence: 0.8,
    source: "manual"
  },
  {
    apiName: "TFT_Item_Artifact_EternalPact",
    zhName: "永恒契约",
    shortName: "永恒契约",
    aliases: ["永恒契约", "eternal pact"],
    confidence: 0.8,
    source: "manual"
  },
  {
    apiName: "TFT_Item_Artifact_HellfireHatchet",
    shortName: "恶火小斧",
    aliases: ["恶火小斧", "地狱火斧", "地狱火战斧", "hellfire hatchet"],
    confidence: 0.85,
    source: "manual_current_official_aliases",
    season: "TFT17"
  },
  {
    apiName: "TFT_Item_Artifact_LightshieldCrest",
    shortName: "光盾",
    aliases: ["光盾", "光盾徽章", "光盾纹章", "lightshield crest"],
    confidence: 0.75,
    source: "manual_current_official_aliases",
    season: "TFT17"
  },
  {
    apiName: "TFT_Item_Artifact_Mittens",
    zhName: "连指手套",
    shortName: "手套",
    aliases: ["连指手套", "手套", "mittens"],
    confidence: 0.8,
    source: "manual"
  },
  {
    apiName: "TFT_Item_Artifact_TheIndomitable",
    shortName: "顽强不屈",
    aliases: ["顽强不屈", "不屈", "不屈意志", "the indomitable"],
    confidence: 0.75,
    source: "manual_current_official_aliases",
    season: "TFT17"
  },
  {
    apiName: "TFT7_Item_ShimmerscaleGamblersBlade",
    zhName: "投机者之刃",
    shortName: "投机刀",
    aliases: ["投机刀", "投机者之刃", "赌徒之刃", "gamblers blade", "gambler's blade"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT7_Item_ShimmerscaleMogulsMail",
    zhName: "大亨之铠",
    shortName: "大亨甲",
    aliases: ["大亨甲", "大亨之铠", "moguls mail", "mogul's mail"],
    confidence: 1,
    source: "manual"
  },
  {
    apiName: "TFT_Emblem_CHANGEME",
    zhName: "天才纹章",
    shortName: "天才纹章",
    aliases: ["天才纹章", "天才转", "天才转职", "天才徽章", "神童纹章", "神童转", "神童转职", "DA_Prodigy19_Emblem", "Prodigy Emblem", "prodigy emblem"],
    confidence: 1,
    source: "set19_live_official_lookup"
  },
  {
    apiName: "DA_Artifact_SnipersFocus",
    zhName: "狙击手的专注",
    shortName: "狙击手的专注",
    aliases: ["狙击手的专注", "狙击", "狙击手", "sniper's focus", "snipers focus"],
    confidence: 1,
    source: "set19_live_official_lookup"
  },
  {
    apiName: "DA_Artifact_HorizonFocus",
    zhName: "视界专注",
    shortName: "视界专注",
    aliases: ["视界专注", "视界", "horizon focus"],
    confidence: 1,
    source: "set19_live_official_lookup"
  }
];

export const itemAliasOverrideByApiName = new Map(
  ITEM_ALIAS_OVERRIDES.map((override) => [override.apiName, override])
);

const localized = (zh, en) => Object.freeze({ "zh-CN": zh, "en-US": en });
const change = (id, direction, before, after, zh, en, entityType, apiName) => Object.freeze({
  id, stat: id, direction, before, after, text: localized(zh, en), entityType,
  entityApiNames: Object.freeze(apiName ? [apiName] : [])
});
const group = (zh, en, changes) => Object.freeze({
  title: localized(zh, en), changes: Object.freeze(changes)
});

export const PATCH_19_1_REVISIONS = Object.freeze([
  Object.freeze({
    id: "19.1-release-2026-12-03",
    publishedAt: "2026-12-03",
    kind: "release",
    title: localized("19.1 赛季首发 · 棱彩音乐盛典", "19.1 Prismatic Tour launch"),
    sourceUrl: "https://lol.qq.com/gicp/news/662/37103937.html",
    summary: localized(
      "弈子解锁机制回归。升8级多需4点经验，训练假人生命值提高。蓝霸符改为开战回蓝，泰坦的坚决满层改为增加生命值。羁绊天梯奖励以国服实测备注为准，未列入数值对比。",
      "Unlocks return. Level 8 costs more XP and dummies gain health. Blue Buff grants starting mana and a fully stacked Titan’s Resolve grants health. Trait Ladder rewards differ from the printed values in China."
    ),
    groups: Object.freeze([
      group("系统", "Systems", [
        change("level-7-to-8-xp-required", "nerf", "56", "60", "7升8 · 经验需求", "Level 7 to 8 · XP required", "system"),
        change("training-dummy-health", "buff", "550", "650", "训练假人 · 生命值", "Training Dummy · Health", "system")
      ]),
      group("强化符文", "Augments", [
        change("advanced-loan-gold", "buff", "22", "24", "高级贷款 · 金币", "Advanced Loan · Gold", "augment", "DA_AdvancedLoan"),
        change("bonus-gifts-orb-chance", "buff", "25%", "35%", "意外之礼 · 法球掉落率", "Bonus Gifts · Orb chance", "augment", "DA_BonusGift"),
        change("double-trouble-all-stats", "buff", "25", "30", "好事成双 · 全属性", "Double Trouble · All stats", "augment", "DA_DoubleTrouble"),
        change("flexible-health-per-emblem", "nerf", "30", "18", "灵活摇摆 · 每枚纹章生命值", "Flexible · Health per emblem", "augment", "DA_Flexible"),
        change("good-for-something-drop-chance", "buff", "40%", "45%", "有用之材 · 掉落率", "Good For Something · Drop chance", "augment", "DA_GoodForSomethingI"),
        change("soul-awakening-true-damage-at-max-stacks", "nerf", "12%", "10%", "灵魂唤醒 · 满层真实伤害", "Soul Awakening · True damage at max stacks", "augment", "DA_SoulAwakening"),
        change("spirit-of-redemption-healing", "nerf", "9%", "8%", "救赎盔甲 · 治疗", "Spirit of Redemption · Healing", "augment", "DA_SpiritOfRedemption"),
        change("verticality-ad-ap", "nerf", "1.5/2.5/4", "1/2/3.5", "纵深 · 物理与法术加成", "Verticality · AD/AP", "augment", "DA_VerticalityI"),
        change("verticality-resists", "nerf", "1.5/2/3.5", "1.5/2/3", "纵深 · 双抗", "Verticality · Resists", "augment", "DA_VerticalityI")
      ]),
      group("装备", "Items", [
        change("bloodthirster-ad-ap", "nerf", "18%", "15%", "饮血剑 · 物理与法术加成", "Bloodthirster · AD/AP", "item", "DA_Bloodthirster"),
        change("bloodthirster-shield-hp-ratio", "nerf", "30%", "25%", "饮血剑 · 护盾生命值倍率", "Bloodthirster · Shield HP ratio", "item", "DA_Bloodthirster"),
        change("blue-buff-mana-regen", "buff", "5", "6", "蓝霸符 · 法力回复", "Blue Buff · Mana regen", "item", "DA_BlueBuff"),
        change("crownguard-health", "buff", "100", "150", "冕卫 · 生命值", "Crownguard · Health", "item", "DA_Crownguard"),
        change("crownguard-ap", "nerf", "20", "10", "冕卫 · 法术加成", "Crownguard · AP", "item", "DA_Crownguard"),
        change("crownguard-shield-hp-ratio", "nerf", "25%", "20%", "冕卫 · 护盾生命值倍率", "Crownguard · Shield HP ratio", "item", "DA_Crownguard"),
        change("deathblade-ad", "buff", "55%", "60%", "死亡之刃 · 物理加成", "Deathblade · AD", "item", "DA_Deathblade"),
        change("ionic-spark-health", "buff", "250", "350", "离子火花 · 生命值", "Ionic Spark · Health", "item", "DA_IonicSpark"),
        change("rabadon-s-deathcap-ap", "buff", "55%", "60%", "灭世者的死亡之帽 · 法术加成", "Rabadon's Deathcap · AP", "item", "DA_RabadonsDeathcap"),
        change("spear-of-shojin-ad-ap", "buff", "15%", "18%", "朔极之矛 · 物理与法术加成", "Spear of Shojin · AD/AP", "item", "DA_SpearOfShojin")
      ]),
      group("光明装备", "Radiant items", [
        change("radiant-bloodthirster-ad-ap", "nerf", "40%", "30%", "光明版饮血剑 · 物理与法术加成", "Radiant Bloodthirster · AD/AP", "item", "DA_BloodthirsterRadiant"),
        change("radiant-bloodthirster-shield-hp-ratio", "nerf", "60%", "50%", "光明版饮血剑 · 护盾生命值倍率", "Radiant Bloodthirster · Shield HP ratio", "item", "DA_BloodthirsterRadiant"),
        change("radiant-blue-buff-ad-ap", "buff", "25%", "40%", "光明版蓝霸符 · 物理与法术加成", "Radiant Blue Buff · AD/AP", "item", "DA_BlueBuffRadiant"),
        change("radiant-blue-buff-mana-regen", "buff", "10", "12", "光明版蓝霸符 · 法力回复", "Radiant Blue Buff · Mana regen", "item", "DA_BlueBuffRadiant"),
        change("radiant-crownguard-ap", "nerf", "40", "10", "光明版冕卫 · 法术加成", "Radiant Crownguard · AP", "item", "DA_CrownguardRadiant"),
        change("radiant-crownguard-armor", "nerf", "40", "20", "光明版冕卫 · 护甲", "Radiant Crownguard · Armor", "item", "DA_CrownguardRadiant"),
        change("radiant-crownguard-shield-hp-ratio", "nerf", "50%", "30%", "光明版冕卫 · 护盾生命值倍率", "Radiant Crownguard · Shield HP ratio", "item", "DA_CrownguardRadiant"),
        change("radiant-ionic-spark-health", "buff", "500", "700", "光明版离子火花 · 生命值", "Radiant Ionic Spark · Health", "item", "DA_IonicSparkRadiant"),
        change("radiant-deathcap-ap", "buff", "100", "115", "光明版灭世者的死亡之帽 · 法术加成", "Radiant Deathcap · AP", "item", "DA_RabadonsDeathcap_Radiant"),
        change("radiant-spear-of-shojin-ad-ap", "buff", "30%", "35%", "光明版朔极之矛 · 物理与法术加成", "Radiant Spear of Shojin · AD/AP", "item", "DA_SpearOfShojinRadiant")
      ])
    ])
  }),
  Object.freeze({
    id: "19.1-hotfix-2026-12-04",
    publishedAt: "2026-12-04",
    kind: "hotfix",
    title: localized("19.1 首轮平衡热更", "19.1 First balance update"),
    sourceUrl: "https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-19-1/",
    sourceName: localized("Riot 官方版本内更新", "Riot mid-patch updates"),
    summary: localized(
      "合奏中期奖励下调，阿狸和三星萨勒芬妮伤害降低，凯尔和永恩增强。娑娜回蓝减少，施法上限提高。国服12月4日调整对应 Riot 12月2日修订。",
      "Collab rewards, Ahri, Seraphine and Sona are toned down. Kayle and Yone gain damage. The December 2 Riot changes reached China on December 4."
    ),
    groups: Object.freeze([
      group("弈子", "Champions", [
        change("seraphine-3-star-ability-damage-ap", "nerf", "1240 AP", "1160 AP", "萨勒芬妮 · 三星技能伤害", "Seraphine · 3-star ability damage (AP)", "unit", "DA_Seraphine19_Indie"),
        change("ahri-foxfire-damage-ap", "nerf", "28/42 AP", "27/40 AP", "阿狸 · 狐火伤害", "Ahri · Foxfire damage (AP)", "unit", "DA_19_Ahri"),
        change("kayle-bonus-damage-per-sword-ap", "buff", "42/63 AP", "45/68 AP", "凯尔 · 每把圣剑额外伤害", "Kayle · Bonus damage per sword (AP)", "unit", "DA_Kayle19"),
        change("yone-primary-strike-share", "buff", "50%", "60%", "永恩 · 主目标打击占比", "Yone · Primary strike share", "unit", "DA_Yone19"),
        change("yone-small-strike-ad-ap", "buff", "40/60 AD/AP", "42/63 AD/AP", "永恩 · 小型打击伤害", "Yone · Small strike (AD/AP)", "unit", "DA_Yone19"),
        change("yone-primary-damage-ad-ap", "buff", "185/280 AD/AP", "200/300 AD/AP", "永恩 · 主目标伤害", "Yone · Primary damage (AD/AP)", "unit", "DA_Yone19"),
        change("sona-k-da-mana-per-3s", "nerf", "30", "22", "娑娜 · K/DA每3秒回蓝", "Sona · K/DA mana per 3s", "unit", "DA_Sona19"),
        change("sona-max-mana", "nerf", "220", "240", "娑娜 · 总法力值", "Sona · Max mana", "unit", "DA_Sona19")
      ])
    ])
  }),
  Object.freeze({
    id: "19.1-hotfix-2026-12-10",
    publishedAt: "2026-12-10",
    kind: "hotfix",
    title: localized("19.1 公开赛前平衡热更", "19.1 Pre-Open balance update"),
    sourceUrl: "https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-19-1/",
    sourceName: localized("Riot 官方版本内更新", "Riot mid-patch updates"),
    summary: localized(
      "五杀乐队和真实伤害阿卡丽增强，盖伦护盾、薇恩减伤和史密奇伤害下调。心之钢棱彩任务门槛调整，双人作战条件单列。国服12月10日调整对应 Riot 12月8日修订。",
      "Pentakill and True Damage Akali gain power. Garen, Vayne and Smeech lose power. Heartsteel quest targets differ in Double Up. The December 8 Riot changes reached China on December 10."
    ),
    groups: Object.freeze([
      group("羁绊", "Traits", [
        change("illbeats-decibels", "buff", "10/15/18", "10/16/18", "大触打击乐 · 分贝数", "Illbeats · Decibels", "trait", "DA_Illbeats19"),
        change("illbeats-4-enhanced-bonus", "nerf", "65%", "50%", "大触打击乐 · （4）强化加成", "Illbeats (4) · Enhanced bonus", "trait", "DA_Illbeats19"),
        change("ionic-spark-5-ad-ap", "buff", "22%", "25%", "离子火花 · （5）物理与法术加成", "Ionic Spark (5) · AD/AP", "trait", "DA_IonicSpark19"),
        change("k-da-3-star-mana-reduction", "nerf", "10%", "8%", "K/DA · 三星法力消耗减免", "K/DA · 3-star mana reduction", "trait", "DA_KDA19"),
        change("pentakill-ad-ap", "buff", "15/30/35%", "15/35/40%", "五杀乐队 · 物理与法术加成", "Pentakill · AD/AP", "trait", "DA_Pentakill19")
      ]),
      group("弈子", "Champions", [
        change("illaoi-fame-per-cast", "buff", "2", "3", "俄洛伊 · 每次施法名望", "Illaoi · Fame per cast", "unit", "DA_Illaoi19"),
        change("illaoi-platinum-threshold", "buff", "185", "175", "俄洛伊 · 白金名望需求", "Illaoi · Platinum threshold", "unit", "DA_Illaoi19"),
        change("kai-sa-ability-damage-ad", "buff", "33/50/80 AD", "35/53/85 AD", "卡莎 · 技能伤害", "Kai’Sa · Ability damage (AD)", "unit", "DA_Kaisa19"),
        change("garen-synthwave-shield-ratio", "nerf", "50%", "40%", "盖伦 · 合成器浪潮护盾转化", "Garen · Synthwave shield ratio", "unit", "DA_Garen19"),
        change("garen-synthwave-shield-duration", "nerf", "6s", "4s", "盖伦 · 合成器浪潮护盾时长", "Garen · Synthwave shield duration", "unit", "DA_Garen19"),
        change("vayne-damage-reduction", "nerf", "50%", "40%", "薇恩 · 伤害减免", "Vayne · Damage reduction", "unit", "DA_Vayne19"),
        change("wukong-healing-ap", "buff", "375/450 AP", "400/500 AP", "孙悟空 · 治疗", "Wukong · Healing (AP)", "unit", "DA_Wukong19"),
        change("yone-final-strike-ad-ap", "buff", "200/300 AD/AP", "235/350 AD/AP", "永恩 · 最终打击伤害", "Yone · Final strike (AD/AP)", "unit", "DA_Yone19"),
        change("yone-heartsteel-armor-penetration", "buff", "25%", "30%", "永恩 · 心之钢本命穿甲", "Yone · Heartsteel armor penetration", "unit", "DA_Yone19"),
        change("akali-true-damage-single-target-ap", "buff", "520/780 AP", "550/835 AP", "阿卡丽（真实伤害） · 单体伤害", "Akali (True Damage) · Single target (AP)", "unit", "DA_Akali_TrueDamage19"),
        change("akali-true-damage-cast-durability", "buff", "25%", "30%", "阿卡丽（真实伤害） · 施法减伤", "Akali (True Damage) · Cast durability", "unit", "DA_Akali_TrueDamage19"),
        change("aphelios-mana", "buff", "40/180", "50/180", "厄斐琉斯 · 法力值", "Aphelios · Mana", "unit", "DA_Aphelios19"),
        change("aphelios-chakram-ad", "buff", "8/12 AD", "9/14 AD", "厄斐琉斯 · 飞轮刃伤害", "Aphelios · Chakram (AD)", "unit", "DA_Aphelios19"),
        change("gwen-split-damage-ap", "buff", "830/1300 AP", "870/1375 AP", "格温 · 分摊伤害", "Gwen · Split damage (AP)", "unit", "DA_Gwen19"),
        change("lee-sin-health", "buff", "1200", "1300", "李青 · 生命值", "Lee Sin · Health", "unit", "DA_LeeSin19"),
        change("lee-sin-base-damage-ad", "buff", "175/280 AD", "200/320 AD", "李青 · 基础伤害", "Lee Sin · Base damage (AD)", "unit", "DA_LeeSin19"),
        change("lee-sin-third-strike-ratio", "nerf", "250%", "225%", "李青 · 第三击倍率", "Lee Sin · Third strike ratio", "unit", "DA_LeeSin19"),
        change("mordekaiser-health", "buff", "1200", "1250", "莫德凯撒 · 生命值", "Mordekaiser · Health", "unit", "DA_Mordekaiser19"),
        change("mordekaiser-slam-ap", "buff", "300/480 AP", "315/500 AP", "莫德凯撒 · 猛击伤害", "Mordekaiser · Slam (AP)", "unit", "DA_Mordekaiser19"),
        change("smeech-area-damage-ad", "nerf", "315/475 AD", "225/350 AD", "史密奇 · 范围伤害", "Smeech · Area damage (AD)", "unit", "DA_Smeech19"),
        change("smeech-single-target-ad", "nerf", "215/325 AD", "200/300 AD", "史密奇 · 单体伤害", "Smeech · Single target (AD)", "unit", "DA_Smeech19"),
        change("twisted-fate-four-of-a-kind-gold", "nerf", "8", "6", "崔斯特 · 四条金币", "Twisted Fate · Four of a kind gold", "unit", "DA_TwistedFate19"),
        change("zeri-armor-penetration", "nerf", "40%", "35%", "泽丽 · 技能穿甲", "Zeri · Armor penetration", "unit", "DA_Zeri19")
      ]),
      group("强化符文", "Augments", [
        change("lifeguard-on-duty-ad-per-second", "nerf", "12%", "9%", "救生员值班中 · 每秒物理加成", "Lifeguard on Duty · AD per second", "augment", "DA_Renekton19_HeroAugment"),
        change("heartsteel-tour-mitigation", "buff", "150000", "130000", "棱彩巡演：心之钢 · 减伤需求", "Heartsteel Tour · Mitigation", "augment", "DA_19_HeartsteelPrismaticTour"),
        change("heartsteel-tour-physical-damage", "buff", "175000", "125000", "棱彩巡演：心之钢 · 物理伤害需求", "Heartsteel Tour · Physical damage", "augment", "DA_19_HeartsteelPrismaticTour"),
        change("heartsteel-tour-magic-damage", "buff", "100000", "75000", "棱彩巡演：心之钢 · 魔法伤害需求", "Heartsteel Tour · Magic damage", "augment", "DA_19_HeartsteelPrismaticTour"),
        change("heartsteel-tour-double-up-mitigation", "buff", "300000", "185000", "棱彩巡演：心之钢 · 双人减伤需求", "Heartsteel Tour · Double Up mitigation", "augment", "DA_19_HeartsteelPrismaticTour"),
        change("heartsteel-tour-double-up-magic-damage", "nerf", "50000", "100000", "棱彩巡演：心之钢 · 双人魔法伤害需求", "Heartsteel Tour · Double Up magic damage", "augment", "DA_19_HeartsteelPrismaticTour")
      ]),
      group("装备", "Items", [
        change("the-collector-gold-chance", "nerf", "33%", "25%", "金币收集者 · 金币概率", "The Collector · Gold chance", "item", "DA_Artifact_GoldCollector"),
        change("prodigy-emblem-mana-per-1-hp", "nerf", "10", "15", "天才纹章 · 每1%生命值所需法力", "Prodigy Emblem · Mana per 1% HP", "item", "TFT_Emblem_CHANGEME")
      ])
    ])
  })
]);

export const PATCH_19_2_REVISIONS = Object.freeze([
  Object.freeze({
    id: "19.2-release-2026-12-16",
    publishedAt: "2026-12-16",
    kind: "release",
    title: localized("19.2 年末平衡调整", "19.2 Year-end balance update"),
    sourceUrl: "https://lol.qq.com/gicp/news/662/37104917.html",
    summary: localized(
      "6法师和6古典乐增强，真实伤害B面断败损失减半。阿萝拉闪烁缩短，主目标伤害提高。三星四费前排削弱，多名三星五费输出提高。国服注明心之钢（7）、冲进舞池和三星奈德丽扑击仅更新文本，效果未生效。凯尔技能时长仍有异常，以上均未计入生效数值。",
      "Six Arcanists and six Classical gain power. True Damage’s B-side streak penalty is halved. Aurora trades range for damage. In China, Heartsteel (7), Submit to the Pit and three-star Nidalee’s pounce have tooltip-only changes. Kayle’s duration is bugged. These are excluded below."
    ),
    groups: Object.freeze([
      group("羁绊", "Traits", [
        change("arcanist-6-team-ap", "buff", "30%", "35%", "法师 · （6）全队法术加成", "Arcanist (6) · Team AP", "trait", "DA_Arcanist19"),
        change("arcanist-6-arcanist-ap", "buff", "75%", "80%", "法师 · （6）法师法术加成", "Arcanist (6) · Arcanist AP", "trait", "DA_Arcanist19"),
        change("classical-4-healing", "nerf", "10%", "8%", "古典乐 · （4）治疗", "Classical (4) · Healing", "trait", "DA_Virtuosos19"),
        change("classical-6-damage-amp", "buff", "35%", "38%", "古典乐 · （6）伤害增幅", "Classical (6) · Damage amp", "trait", "DA_Virtuosos19"),
        change("hitmaker-4-headliner-ad", "buff", "40%", "45%", "音乐制作人 · （4）金曲制作人物理加成", "Hitmaker (4) · Headliner AD", "trait", "DA_Hitmaker19"),
        change("illbeats-gold-chance", "buff", "0–18%", "0–24%", "大触打击乐 · 掉金概率", "Illbeats · Gold chance", "trait", "DA_Illbeats19"),
        change("illbeats-stage-4-gold-per-kill", "nerf", "2", "1", "大触打击乐 · 第4阶段击杀金币", "Illbeats · Stage 4 gold per kill", "trait", "DA_Illbeats19"),
        change("illbeats-stage-6-plus-gold-per-kill", "nerf", "3/4/6", "2", "大触打击乐 · 第6阶段起击杀金币", "Illbeats · Stage 6+ gold per kill", "trait", "DA_Illbeats19"),
        change("true-damage-b-side-streak-penalty", "buff", "20%", "10%", "真实伤害 · B面断败惩罚", "True Damage · B-side streak penalty", "trait", "DA_TrueDamage19"),
        change("true-damage-b-side-bling-per-loss", "buff", "20", "22", "真实伤害 · B面每败珠光贵气", "True Damage · B-side Bling per loss", "trait", "DA_TrueDamage19")
      ]),
      group("1费弈子", "1-cost champions", [
        change("lillia-healing-ap", "buff", "305/375/575/775 AP", "330/400/600/800 AP", "莉莉娅 · 治疗", "Lillia · Healing (AP)", "unit", "DA_Lillia19"),
        change("neeko-ability-damage-ap", "buff", "70/105/155/275 AP", "74/110/165/285 AP", "妮蔻 · 技能伤害", "Neeko · Ability damage (AP)", "unit", "DA_Neeko19"),
        change("varus-mana", "buff", "30/70", "30/65", "韦鲁斯 · 法力值", "Varus · Mana", "unit", "DA_Varus19"),
        change("ziggs-on-hit-damage-ap", "nerf", "37/56/84 AP", "33/50/75 AP", "吉格斯 · 攻击附伤", "Ziggs · On-hit damage (AP)", "unit", "DA_Ziggs19")
      ]),
      group("2费弈子", "2-cost champions", [
        change("ashe-on-hit-effectiveness", "nerf", "60%", "45%", "艾希 · 附伤效能", "Ashe · On-hit effectiveness", "unit", "DA_Ashe19"),
        change("camille-ability-damage-ap", "buff", "180/270/450/800 AP", "195/290/475/825 AP", "卡蜜尔 · 技能伤害", "Camille · Ability damage (AP)", "unit", "DA_Camille19"),
        change("gragas-healing-ap", "nerf", "60/66/74/85 AP", "55/60/65/75 AP", "古拉加斯 · 治疗", "Gragas · Healing (AP)", "unit", "DA_Gragas19"),
        change("jax-edm-laser-ap", "nerf", "50/75/115 AP", "42/63/100 AP", "贾克斯 · 电子舞曲激光伤害", "Jax · EDM laser (AP)", "unit", "DA_Jax19"),
        change("renata-glasc-ability-damage-ap", "buff", "160/240/580/985 AP", "175/260/600/1000 AP", "烈娜塔·戈拉斯克 · 技能伤害", "Renata Glasc · Ability damage (AP)", "unit", "DA_RenataGlasc19"),
        change("seraphine-ability-damage-ap", "nerf", "550/825/1160 AP", "520/780/1150 AP", "萨勒芬妮 · 技能伤害", "Seraphine · Ability damage (AP)", "unit", "DA_Seraphine19_Indie"),
        change("tristana-ability-damage-ad", "buff", "135/205/310/530 AD", "140/210/315/535 AD", "崔丝塔娜 · 技能伤害", "Tristana · Ability damage (AD)", "unit", "DA_Tristana19")
      ]),
      group("3费弈子", "3-cost champions", [
        change("briar-empowered-hit-ad", "buff", "80/120/190 AD", "83/125/210 AD", "贝蕾亚 · 强化普攻", "Briar · Empowered hit (AD)", "unit", "DA_Briar19"),
        change("ekko-rewind-passive", "buff", "30%", "35%", "艾克 · 时光倒流被动", "Ekko · Rewind passive", "unit", "DA_Ekko19"),
        change("evelynn-resistance-bypass", "nerf", "40%", "35%", "伊芙琳 · 无视抗性", "Evelynn · Resistance bypass", "unit", "DA_Evelynn19"),
        change("k-sante-shield-ap", "buff", "550/650/800/950 AP", "600/700/850/1000 AP", "奎桑提 · 护盾", "K’Sante · Shield (AP)", "unit", "DA_KSante19")
      ]),
      group("4费弈子", "4-cost champions", [
        change("alistar-resists", "buff", "60", "65", "阿利斯塔 · 双抗", "Alistar · Resists", "unit", "DA_Alistar19"),
        change("aurora-blink-range-in-hexes", "nerf", "10", "4", "阿萝拉 · 闪烁最大格数", "Aurora · Blink range in hexes", "unit", "DA_Aurora19"),
        change("aurora-primary-damage-ap", "buff", "320/480 AP", "340/510 AP", "阿萝拉 · 主目标伤害", "Aurora · Primary damage (AP)", "unit", "DA_Aurora19"),
        change("graves-on-hit-effectiveness", "nerf", "60%", "40%", "格雷福斯 · 附伤效能", "Graves · On-hit effectiveness", "unit", "DA_Graves19"),
        change("jinx-missile-damage-ad", "buff", "43/65 AD", "45/68 AD", "金克丝 · 单枚飞弹伤害", "Jinx · Missile damage (AD)", "unit", "DA_Jinx19"),
        change("thresh-initial-heal-ap", "buff", "320/440 AP", "340/475 AP", "锤石 · 初始治疗", "Thresh · Initial heal (AP)", "unit", "DA_Thresh19"),
        change("yuumi-disc-damage-ap", "buff", "195/295 AP", "200/300 AP", "悠米 · 光碟伤害", "Yuumi · Disc damage (AP)", "unit", "DA_Yuumi19"),
        change("yuumi-collapse-primary-ratio", "buff", "40%", "45%", "悠米 · 光碟倒塌主目标倍率", "Yuumi · Collapse primary ratio", "unit", "DA_Yuumi19"),
        change("yuumi-collapse-splash-ratio", "buff", "40%", "45%", "悠米 · 光碟倒塌范围倍率", "Yuumi · Collapse splash ratio", "unit", "DA_Yuumi19")
      ]),
      group("5费及以上弈子", "5-cost and higher", [
        change("akali-k-da-vulnerability", "nerf", "10%", "8%", "阿卡丽（K/DA） · 易损", "Akali (K/DA) · Vulnerability", "unit", "DA_AkaliKDA19"),
        change("aphelios-attack-damage", "buff", "60", "65", "厄斐琉斯 · 攻击力", "Aphelios · Attack damage", "unit", "DA_Aphelios19"),
        change("dr-mundo-resists", "buff", "60", "65", "蒙多医生 · 双抗", "Dr. Mundo · Resists", "unit", "DA_DrMundo19"),
        change("dr-mundo-initial-heal-share", "buff", "30%", "40%", "蒙多医生 · 首段治疗占比", "Dr. Mundo · Initial heal share", "unit", "DA_DrMundo19"),
        change("dr-mundo-heal-hp-ratio", "buff", "10%", "12%", "蒙多医生 · 治疗生命值倍率", "Dr. Mundo · Heal HP ratio", "unit", "DA_DrMundo19"),
        change("dr-mundo-heal-ap-ratio", "buff", "425/475", "450/550", "蒙多医生 · 治疗法术加成", "Dr. Mundo · Heal AP ratio", "unit", "DA_DrMundo19"),
        change("nunu-casts-to-enter-disco-fever", "buff", "6", "5", "努努和威朗普 · 迪斯科狂热所需施法", "Nunu · Casts to enter Disco Fever", "unit", "DA_Nunu19"),
        change("smeech-base-strike-ad", "buff", "200/300 AD", "215/330 AD", "史密奇 · 基础打击伤害", "Smeech · Base strike (AD)", "unit", "DA_Smeech19"),
        change("smeech-shield-ap", "buff", "200/300 AP", "250/325 AP", "史密奇 · 护盾", "Smeech · Shield (AP)", "unit", "DA_Smeech19"),
        change("twisted-fate-primary-damage-ap", "buff", "110/165 AP", "125/190 AP", "崔斯特 · 主目标伤害", "Twisted Fate · Primary damage (AP)", "unit", "DA_TwistedFate19")
      ]),
      group("强化符文", "Augments", [
        change("true-damage-tour-min-hp", "buff", "50", "40", "棱彩巡演：真实伤害 · 最低生命值门槛", "True Damage Tour · Min HP", "augment", "DA_19_TrueDamagePrismaticTour"),
        change("ionic-spark-tour-wave-damage", "buff", "595", "700", "棱彩巡演：离子火花 · 粉丝浪潮伤害", "Ionic Spark Tour · Wave damage", "augment", "DA_19_IonicSparkPrismaticTour"),
        change("k-da-tour-plus-rerolls", "buff", "6", "8", "棱彩巡演：K/DA+ · 免费刷新", "K/DA Tour+ · Rerolls", "augment", "DA_19_KDAPrismaticTourPlus"),
        change("pentakill-tour-ghoul-hp-ratio", "buff", "10%", "12%", "棱彩巡演：五杀乐队 · 恶鬼伤害生命值倍率", "Pentakill Tour · Ghoul HP ratio", "augment", "DA_19_PentakillPrismaticTour"),
        change("bite-marks-bonus-vs-tanks", "buff", "30%", "40%", "齿痕 · 对坦克增伤", "Bite Marks · Bonus vs tanks", "augment", "DA_Elise19_HeroAugment"),
        change("axe-crescendo-ability-damage", "buff", "155/235/375/640", "165/250/400/680", "狂斧渐强音 · 技能伤害", "Axe Crescendo · Ability damage", "augment", "DA_Olaf19_HeroAugment"),
        change("1000-cuts-gold", "nerf", "12", "7", "千刀万剐 · 金币", "1000 Cuts · Gold", "augment", "DA_Swiftstriker19_DeathByAThousandCuts"),
        change("cognitive-overload-gold", "buff", "7", "11", "认知过载 · 金币", "Cognitive Overload · Gold", "augment", "DA_CognitiveOverload"),
        change("dig-on-this-stats", "buff", "150%", "220%", "洗耳恭听 · 属性加成", "Dig on This · Stats", "augment", "DA_Jazz19_DigOnThis"),
        change("dummify-ally-hp-ratio", "buff", "60%", "75%", "假人化 · 友军生命值转化", "Dummify · Ally HP ratio", "augment", "DA_Dummify"),
        change("epoch-rerolls", "buff", "2", "3", "新纪元 · 刷新次数", "Epoch · Rerolls", "augment", "DA_Epoch"),
        change("epoch-plus-rerolls", "buff", "2", "3", "新纪元+ · 刷新次数", "Epoch+ · Rerolls", "augment", "DA_EpochPlus"),
        change("fourcing-health", "buff", "100", "120", "四之力 · 生命值", "FOURcing · Health", "augment", "DA_18_FOURcing"),
        change("level-up-initial-xp", "nerf", "10", "8", "升级咯！ · 初始经验", "Level Up! · Initial XP", "augment", "DA_LevelUp"),
        change("mad-science-large-ally-ad-ap", "nerf", "20%", "16%", "科学狂人 · 变大友军物理与法术加成", "Mad Science · Large ally AD/AP", "augment", "DA_MadScience"),
        change("mad-science-small-ally-as", "nerf", "20%", "16%", "科学狂人 · 变小友军攻速", "Mad Science · Small ally AS", "augment", "DA_MadScience"),
        change("makeshift-armor-ii-resists", "buff", "50", "55", "应急护甲II · 双抗", "Makeshift Armor II · Resists", "augment", "DA_MakeshiftArmorII"),
        change("management-track-plus-gold-threshold", "buff", "25", "20", "生涯规划+ · 奖励金币门槛", "Management Track+ · Gold threshold", "augment", "DA_Augment19_Manager_ManagementTrackPlus"),
        change("promised-protection-bonus-mana", "nerf", "20%", "15%", "承诺之护 · 额外法力", "Promised Protection · Bonus mana", "augment", "DA_PromisedProtection"),
        change("pyramid-scheme-gold-stolen", "nerf", "3", "1", "金字塔骗局 · 战斗偷取金币", "Pyramid Scheme · Gold stolen", "augment", "DA_19_PyramidScheme"),
        change("randuin-s-omen-resists", "buff", "33", "40", "兰顿之兆 · 双抗", "Randuin’s Omen · Resists", "augment", "DA_RanduinsOmenAugment"),
        change("small-squad-stats", "buff", "125%", "140%", "小分队 · 属性加成", "Small Squad · Stats", "augment", "DA_Augment19_Heartsteel_SmallSquad")
      ]),
      group("装备与神器", "Items and artifacts", [
        change("adaptive-helm-resists", "buff", "30", "35", "适应性头盔 · 双抗", "Adaptive Helm · Resists", "item", "DA_AdaptiveHelm"),
        change("radiant-adaptive-helm-resists", "buff", "80", "85", "光明版适应性头盔 · 双抗", "Radiant Adaptive Helm · Resists", "item", "DA_AdaptiveHelm_Radiant"),
        change("dragon-s-claw-max-hp-ratio", "buff", "6%", "9%", "巨龙之爪 · 最大生命值倍率", "Dragon’s Claw · Max HP ratio", "item", "DA_DragonsClaw"),
        change("nashor-s-tooth-attack-speed", "buff", "10%", "15%", "纳什之牙 · 攻速", "Nashor’s Tooth · Attack speed", "item", "DA_NashorsTooth"),
        change("steadfast-heart-health", "buff", "250", "300", "坚定之心 · 生命值", "Steadfast Heart · Health", "item", "DA_SteadfastHeart"),
        change("blighting-jewel-mr-reduction", "nerf", "3", "2", "枯萎珠宝 · 魔抗削减", "Blighting Jewel · MR reduction", "item", "DA_Artifact_BlightingJewel"),
        change("forbidden-idol-shield-conversion", "buff", "40%", "50%", "禁忌雕像 · 护盾转化", "Forbidden Idol · Shield conversion", "item", "DA_Artifact_ForbiddenIdol"),
        change("lich-bane-damage", "nerf", "200/200/300/400/500/600/600/600", "175/175/275/375/475/575/575/575", "巫妖之祸 · 伤害", "Lich Bane · Damage", "item", "DA_Artifact_LichBane"),
        change("rapid-firecannon-damage-amp", "buff", "5%", "8%", "疾射火炮 · 伤害增幅", "Rapid Firecannon · Damage amp", "item", "DA_Artifact_RapidFireCannon"),
        change("seeker-s-armguard-resists", "buff", "10", "15", "探索者的护臂 · 双抗", "Seeker’s Armguard · Resists", "item", "DA_Artifact_SeekersArmguard"),
        change("seeker-s-armguard-omnivamp", "buff", "20", "25", "探索者的护臂 · 全能吸血", "Seeker’s Armguard · Omnivamp", "item", "DA_Artifact_SeekersArmguard")
      ]),
      group("三星4费弈子", "3-star 4-costs", [
        change("garen-3-star-heal-ap", "nerf", "2400 AP", "1500 AP", "盖伦 · 三星治疗", "Garen · 3-star heal (AP)", "unit", "DA_Garen19"),
        change("garen-3-star-damage-ap", "nerf", "2800 AP", "1500 AP", "盖伦 · 三星伤害", "Garen · 3-star damage (AP)", "unit", "DA_Garen19"),
        change("leona-3-star-shield-ap", "nerf", "2000 AP", "1500 AP", "蕾欧娜 · 三星护盾", "Leona · 3-star shield (AP)", "unit", "DA_Leona19"),
        change("shyvana-3-star-dragon-health", "nerf", "3000", "2000", "希瓦娜 · 三星魔龙生命值", "Shyvana · 3-star dragon health", "unit", "DA_Shyvana19"),
        change("thresh-3-star-heal-ap", "nerf", "2000 AP", "1500 AP", "锤石 · 三星治疗", "Thresh · 3-star heal (AP)", "unit", "DA_Thresh19"),
        change("yorick-3-star-heal-ap", "nerf", "2000 AP", "1500 AP", "约里克 · 三星治疗", "Yorick · 3-star heal (AP)", "unit", "DA_Yorick19"),
        change("zac-3-star-heal-ap", "nerf", "2000 AP", "1500 AP", "扎克 · 三星治疗", "Zac · 3-star heal (AP)", "unit", "DA_Zac19")
      ]),
      group("三星5费弈子", "3-star 5-costs", [
        change("aphelios-3-star-ability-ad", "buff", "3000 AD", "8000 AD", "厄斐琉斯 · 三星技能伤害", "Aphelios · 3-star ability (AD)", "unit", "DA_Aphelios19"),
        change("nidalee-3-star-spear-ap", "buff", "3000 AP", "8000 AP", "奈德丽 · 三星长矛伤害", "Nidalee · 3-star spear (AP)", "unit", "DA_Nidalee19"),
        change("pyke-3-star-x-ad", "buff", "4000 AD", "8000 AD", "派克 · 三星X型伤害", "Pyke · 3-star X (AD)", "unit", "DA_Pyke19"),
        change("pyke-3-star-dash-ad", "buff", "800 AD", "1000 AD", "派克 · 三星突进伤害", "Pyke · 3-star dash (AD)", "unit", "DA_Pyke19"),
        change("pyke-3-star-splash-ad", "buff", "1600 AD", "2000 AD", "派克 · 三星溅射伤害", "Pyke · 3-star splash (AD)", "unit", "DA_Pyke19"),
        change("vi-3-star-ability-ad", "buff", "1500 AD", "8000 AD", "蔚 · 三星技能伤害", "Vi · 3-star ability (AD)", "unit", "DA_Vi19"),
        change("vladimir-3-star-small-cast-ap", "buff", "999 AP", "1500 AP", "弗拉基米尔 · 三星小型技能伤害", "Vladimir · 3-star small cast (AP)", "unit", "DA_Vladimir19")
      ]),
      group("双人作战", "Double Up", [
        change("teamwork-cannon-1-cost-cooldown-in-rounds", "buff", "3", "2", "团队大炮 · 传送1费弈子冷却回合", "Teamwork Cannon · 1-cost cooldown in rounds", "system")
      ])
    ])
  })
]);

function announcement(version, publishedAt, revisions) {
  const sourceUrl = revisions[0].sourceUrl;
  const locales = Object.fromEntries(["zh-CN", "en-US"].map(locale => [locale, {
    title: locale === "zh-CN" ? `${version} 国服更新公告` : `Patch ${version} (China release)`,
    sourceName: locale === "zh-CN" ? "腾讯《英雄联盟》国服官方公告" : "Official Tencent China patch notes",
    sourceUrl,
    summary: revisions.map(revision => revision.summary[locale]).join(" "),
    highlights: []
  }]));
  return { version, publishedAt, locales };
}

export const SET_19_NOTES = {
  "19.2": announcement("19.2", "2026-12-15T13:09:09.000Z", PATCH_19_2_REVISIONS),
  "19.1": announcement("19.1", "2026-12-02T11:20:38.000Z", PATCH_19_1_REVISIONS)
};

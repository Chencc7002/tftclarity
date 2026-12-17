import { PATCH_18_2_REVISIONS } from "../app/small-window-ui/patch-18-2.js";

import { PATCH_18_3_REVISIONS } from "../app/small-window-ui/patch-18-3.js";
import { PATCH_18_4_REVISIONS } from "../app/small-window-ui/patch-18-4.js";
import { PATCH_18_5_REVISIONS } from "../app/small-window-ui/patch-18-5.js";
import { PATCH_18_6_REVISIONS } from "../app/small-window-ui/patch-18-6.js";
import { PATCH_18_7_REVISIONS } from "../app/small-window-ui/patch-18-7.js";
import { SET_19_NOTES } from "../app/small-window-ui/patch-19.js";
import { buildPatchHistory } from "../app/small-window-ui/patch-history.js";

export const OFFICIAL_PATCH_EVIDENCE_VERSION = "riot-patch-evidence.v1";

function announcementEvidence(patch) {
  const localized = patch.locales["zh-CN"];
  const revisions = buildPatchHistory(patch, localized);
  return Object.freeze({
    version: patch.version, publishedAt: patch.publishedAt, updatedAt: revisions.at(-1).publishedAt,
    title: `云顶之弈 ${localized.title}`, summary: localized.summary,
    sourceName: localized.sourceName, sourceUrl: localized.sourceUrl,
    changes: Object.freeze(revisions.flatMap(revision => revision.groups.flatMap(group =>
      group.changes.map(({ body, ...change }) => ({
        ...change, revisionId: revision.id, publishedAt: revision.publishedAt,
        sourceName: revision.sourceName, sourceUrl: revision.sourceUrl,
        summary: `${body}：${change.before} → ${change.after}。`
      }))
    )))
  });
}

const PATCHES = Object.freeze({
  ...Object.fromEntries(Object.entries(SET_19_NOTES).map(([key, patch]) => [key, announcementEvidence(patch)])),
  "18.7": Object.freeze({
    version: "18.7", title: "云顶之弈 18.7 国服版本更新公告",
    summary: PATCH_18_7_REVISIONS.map((r) => r.summary["zh-CN"]).join(" "),
    publishedAt: "2026-11-18T10:50:40.000Z", updatedAt: "2026-11-19",
    sourceName: "腾讯《英雄联盟》国服官方公告", sourceUrl: "https://lol.qq.com/gicp/news/662/37102796.html",
    changes: Object.freeze(PATCH_18_7_REVISIONS.flatMap((r) => r.groups.flatMap((g) => g.changes.map((c) => ({
      id: `${r.id}-${c.id}`, revisionId: r.id, publishedAt: r.publishedAt, sourceUrl: r.sourceUrl,
      direction: c.direction, entityType: c.entityType, entityApiNames: [...c.entityApiNames], stat: c.stat,
      before: c.before, after: c.after, summary: `${c.text["zh-CN"]}：${c.before} → ${c.after}。`
    })))))
  }),
  "18.6": Object.freeze({
    version: "18.6",
    title: "云顶之弈 18.6 国服版本更新公告",
    summary: PATCH_18_6_REVISIONS.map((revision) => revision.summary["zh-CN"]).join(" "),
    updatedAt: "2026-11-05",
    publishedAt: "2026-11-04T11:45:27.000Z",
    sourceName: "腾讯《英雄联盟》国服官方公告",
    sourceUrl: "https://lol.qq.com/gicp/news/662/37101298.html",
    changes: Object.freeze(PATCH_18_6_REVISIONS.flatMap((revision) => revision.groups.flatMap((group) => group.changes.map((change) => ({
      id: `${revision.id}-${change.id}`, revisionId: revision.id, publishedAt: revision.publishedAt,
      sourceUrl: revision.sourceUrl, direction: change.direction, entityType: change.entityType,
      entityApiNames: [...change.entityApiNames], stat: change.stat, before: change.before, after: change.after,
      summary: `${change.text["zh-CN"]}：${change.before} → ${change.after}。`
    }))))),
  }),
  "18.5": Object.freeze({
    version: "18.5",
    title: "云顶之弈 18.5 版本更新公告",
    summary: "已核实至 2026 年 10 月 29 日：首发 71 项、10 月 22 日 B 补丁 7 项、10 月 27 日热补丁 6 项，共 84 项数值记录。国服 10 月 29 日公告确认了相同调整，不重复计入。强化符文出现倾向、灵火筛选、状态变化和错误修复均保留在各修订摘要中。 " + PATCH_18_5_REVISIONS.map((revision) => revision.summary["zh-CN"]).join(" "),
    updatedAt: "2026-10-27",
    publishedAt: "2026-10-20T18:00:00.000Z",
    sourceName: "Riot Games 官方更新公告",
    sourceUrl: "https://teamfighttactics.leagueoflegends.com/zh-tw/news/game-updates/teamfight-tactics-patch-18-5/",
    changes: Object.freeze(PATCH_18_5_REVISIONS.flatMap((revision) => revision.groups.flatMap((group) => group.changes.map((change) => ({
      id: `${revision.id}-${change.id}`,
      revisionId: revision.id,
      publishedAt: revision.publishedAt,
      sourceUrl: revision.sourceUrl,
      direction: change.direction,
      entityType: change.entityType,
      entityApiNames: [...change.entityApiNames],
      stat: change.stat,
      before: change.before,
      after: change.after,
      summary: `${change.text["zh-CN"]}：${change.before} → ${change.after}。`
    })))))
  }),
  "18.4": Object.freeze({
    version: "18.4",
    title: "云顶之弈 18.4 版本更新公告",
    summary: "已核实至 2026 年 10 月 8 日：首发 91 项、10 月 7 日 B 补丁 28 项，共 119 项数值记录。钢铁之心和三个竞技场暂时禁用；B 补丁先推送 PC，移动端随后跟进。重复公布的数值按最终落点读取，不应叠加计算。 " + PATCH_18_4_REVISIONS.map((revision) => revision.summary["zh-CN"]).join(" "),
    updatedAt: "2026-10-07",
    publishedAt: "2026-10-06T18:00:00.000Z",
    sourceName: "Riot Games 官方更新公告",
    sourceUrl: "https://teamfighttactics.leagueoflegends.com/zh-tw/news/game-updates/teamfight-tactics-patch-18-4/",
    changes: Object.freeze(PATCH_18_4_REVISIONS.flatMap((revision) => revision.groups.flatMap((group) => group.changes.map((change) => ({
      id: `${revision.id}-${change.id}`,
      revisionId: revision.id,
      publishedAt: revision.publishedAt,
      sourceUrl: revision.sourceUrl,
      direction: change.direction,
      entityType: change.entityType,
      entityApiNames: [...change.entityApiNames],
      stat: change.stat,
      before: change.before,
      after: change.after,
      summary: `${change.text["zh-CN"]}：${change.before} → ${change.after}。`
    })))))
  }),
  "18.3": Object.freeze({
    version: "18.3",
    title: "云顶之弈 18.3 版本更新公告",
    summary: "已核实至 2026 年 10 月 4 日：保留首发 74 项，追加 9 月 24 日 B 补丁 13 项数值记录及四个强化符文临时禁用；9 月 28 日大型变形术灵火临时禁用。共 87 项数值记录，恢复的旧调整不应叠加计算。18.4 尚未发布。 9 月 24 日追加 13 项数值记录：削弱黑荆棘法系献祭与卡兹克，并恢复 18.3 意外回退的 10 项 18.2 B 调整。绯红印记树怪（Brambleback）施法略微加快，未公布具体数值。临时禁用 Challenger’s Grace、Dark Ritual、Infinity Protection、Nesting Dolls 四个强化符文。官方同时确认 18.3 已主动回退 18.2 的目标选择改动。日期采用英文公告章节日期。 9 月 28 日：大型变形术灵火（Major Polymorph，官方说明段落称 Greater Polymorph）因漏洞可过早稳定获得二星五费弈子，已临时禁用。官方计划在 18.4 修复，截止 10 月 4 日未见恢复公告；计划不代表已经恢复。本次没有公布前后数值，故仅记录状态，不计入数值变更。日期采用英文公告章节日期。",
    updatedAt: "2026-09-28",
    publishedAt: "2026-09-22T18:00:00.000Z",
    sourceName: "Riot Games 官方更新公告",
    sourceUrl: "https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-18-3/",
    // Use the same reviewed numeric records as patch_facts and the announcement UI.
    changes: Object.freeze(PATCH_18_3_REVISIONS.flatMap((revision) => revision.groups.flatMap((group) => group.changes.map((change) => ({
      id: `${revision.id}-${change.id}`,
      revisionId: revision.id,
      publishedAt: revision.publishedAt,
      sourceUrl: revision.sourceUrl ?? "https://teamfighttactics.leagueoflegends.com/zh-tw/news/game-updates/teamfight-tactics-patch-18-3/",
      direction: change.direction,
      entityType: change.entityType,
      entityApiNames: [...change.entityApiNames],
      stat: change.stat,
      before: change.before,
      after: change.after,
      summary: `${change.text["zh-CN"]}：${change.before} → ${change.after}。`
    })))))
  }),

  "18.2": Object.freeze({
    version: "18.2",
    title: "云顶之弈 18.2 版本更新公告",
    summary: "18.2 已同步 9 月 14 日热补丁：保留首发 157 项并追加 14 项数值变更。升级经验和弈子应按最新修订读取；以下不含完整功能与问题修复清单。",
    publishedAt: "2026-09-09T18:00:00.000Z",
    sourceName: "Riot Games 官方更新公告",
    sourceUrl: "https://teamfighttactics.leagueoflegends.com/zh-tw/news/game-updates/teamfight-tactics-patch-18-2/",
    // Use the same reviewed numeric records as patch_facts and the announcement UI.
    changes: Object.freeze(PATCH_18_2_REVISIONS.flatMap((revision) => revision.groups.flatMap((group) => group.changes.map((change) => ({
      id: `${revision.id}-${change.id}`,
      revisionId: revision.id,
      publishedAt: revision.publishedAt,
      sourceUrl: revision.sourceUrl ?? "https://teamfighttactics.leagueoflegends.com/zh-tw/news/game-updates/teamfight-tactics-patch-18-2/",
      direction: change.direction,
      entityType: change.entityType,
      entityApiNames: [...change.entityApiNames],
      stat: change.stat,
      before: change.before,
      after: change.after,
      summary: `${change.text["zh-CN"]}：${change.before} → ${change.after}。`
    })))))
  }),
  "18.1": Object.freeze({
    version: "18.1",
    title: "云顶之弈 18.1 版本更新公告",
    summary: "Set 18“魔法森林”正式上线，带来灵火机制、选秀回归、目标选择与 PvE 战利品规则更新，并完成大规模强化符文和神器轮换；S17 将继续并行开放数个版本。",
    publishedAt: "2026-08-25T18:00:00.000Z",
    sourceName: "Riot Games 官方更新公告",
    sourceUrl: "https://teamfighttactics.leagueoflegends.com/zh-tw/news/game-updates/teamfight-tactics-patch-18-1/",
    changes: Object.freeze([
      {
        id: "18.1-enchanted-wilds-release",
        direction: "new",
        entityType: "mode",
        entityApiNames: ["TFTSet18"],
        summary: "Set 18“魔法森林”随 18.1 版本正式上线，并从 Hextech 引擎迁移至 Unreal 引擎。"
      },
      {
        id: "18.1-wisps",
        direction: "new",
        entityType: "system",
        entityApiNames: ["TFTSet18_Wisps"],
        summary: "新增灵火机制：灵火分为英雄、战斗、其他、商店、金币/经验、风险和装备七类，只能在备战阶段购买，每隔一个商店出现一次；第 5 阶段后每隔一个灵火必为战斗类。"
      },
      {
        id: "18.1-carousel-targeting-loot",
        direction: "mixed",
        entityType: "system",
        entityApiNames: ["TFT_Carousel", "TFT_Targeting", "TFT_PveLoot"],
        summary: "选秀回归且可能出现更多或更高费用的英雄；单位从控制效果恢复后不再强制切换目标，4-7 及之后 PvE 回合漏捡的战利品可延续到下一次 PvE。"
      },
      {
        id: "18.1-opening-encounters",
        direction: "mixed",
        entityType: "system",
        entityApiNames: ["TFT_OpeningEncounter"],
        summary: "新增成装铁砧开局、刷新订阅和装备锻造场三种开局奇遇，并移除战利品订阅、神器铁砧和刷新开局。"
      },
      {
        id: "18.1-augment-rotation",
        direction: "mixed",
        entityType: "augment",
        entityApiNames: [],
        summary: "强化符文完成大规模轮换，并调整潘朵拉的备战席、生日团聚、顶级配置、治疗法球等多项效果与数值。"
      },
      {
        id: "18.1-artifact-rotation",
        direction: "mixed",
        entityType: "item",
        entityApiNames: ["DA_Artifact_ForbiddenIdol", "DA_Artifact_Manazane"],
        summary: "禁忌雕像与魔蕴回归；死亡之蔑、破舰者和狙击手的专注被移除，多件神器获得数值或机制调整。"
      },
      {
        id: "18.1-twisted-fate-pve",
        direction: "buff",
        entityType: "unit",
        entityApiNames: ["TFT17_TwistedFate"],
        summary: "S17 崔斯特在 1-2 回合的最低骰点改为 5，降低输给 PvE 的极端情况。"
      },
      {
        id: "18.1-milio-mana",
        direction: "nerf",
        entityType: "unit",
        entityApiNames: ["TFT17_Milio"],
        summary: "S17 米利欧最大法力值由 30 提高至 40。"
      }
    ])
  }),
  "17.9": Object.freeze({
    version: "17.9",
    title: "云顶之弈 17.9 版本更新公告",
    summary: "“星穹神话”的最后一个专属版本，集中调整牧羊人、崔斯特、格温、米利欧及多名中高费英雄；Set 18“魔法森林”将在 8 月 26 日上线。",
    publishedAt: "2026-08-11T18:00:00.000Z",
    sourceName: "Riot Games 官方更新公告",
    sourceUrl: "https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-17-9/",
    changes: Object.freeze([
      {
        id: "17.9-shepherd-cadence-damage",
        direction: "mixed",
        entityType: "trait",
        entityApiNames: ["TFT17_SummonTrait"],
        summary: "牧羊人法力值由 0/50 调整为 0/40，每次施法获得的法强由 15 降至 10，召唤物护盾持续时间由 4 秒降至 3 秒；横扫和 7 牧羊人波次伤害提高。"
      },
      {
        id: "17.9-twisted-fate-dice",
        direction: "mixed",
        entityType: "unit",
        entityApiNames: ["TFT17_TwistedFate"],
        summary: "崔斯特掷出 9 时必定获得金币，掷出 1 时会受到 15% 最大生命值真实伤害；技能最低伤害下调、最高伤害提高。"
      },
      {
        id: "17.9-gwen-primary-damage",
        direction: "mixed",
        entityType: "unit",
        entityApiNames: ["TFT17_Gwen"],
        summary: "格温触发律动所需阈值由 40% 提高至 50%，主目标伤害由 145/220/410 提高至 155/235/440 法强。"
      },
      {
        id: "17.9-milio-extra-cast",
        direction: "mixed",
        entityType: "unit",
        entityApiNames: ["TFT17_Milio"],
        summary: "米利欧获得 40% 概率对额外目标再次施法，同时主技能与弹射伤害下调。"
      },
      {
        id: "17.9-lulu-medallion-gold",
        direction: "buff",
        entityType: "unit",
        entityApiNames: ["TFT17_Lulu"],
        summary: "璐璐的徽章金币由 1/3/5 提高至 1/4/7。"
      },
      {
        id: "17.9-maokai-attack-speed-nova",
        direction: "buff",
        entityType: "unit",
        entityApiNames: ["TFT17_Maokai"],
        summary: "茂凯攻击速度由 0.6 提高至 0.7，NOVA 选择器的最大生命值伤害由 8% 提高至 12%。"
      },
      {
        id: "17.9-rhaast-cast-damage",
        direction: "buff",
        entityType: "unit",
        entityApiNames: ["TFT17_Rhaast"],
        summary: "拉亚斯特持续时间由 2 秒降至 1 秒，技能伤害由 120/180/300 攻击力提高至 400/600/1000 攻击力。"
      },
      {
        id: "17.9-tahm-kench-oracle-gold",
        direction: "buff",
        entityType: "unit",
        entityApiNames: ["TFT17_TahmKench"],
        summary: "塔姆奇幻旅程的每回合金币提高。"
      },
      {
        id: "17.9-zed-base-roster",
        direction: "mixed",
        entityType: "unit",
        entityApiNames: ["TFT17_Zed"],
        summary: "“入侵者劫”强化符文被移除，劫加入基础英雄池；基础生命值由 1300 下调至 1100。"
      },
      {
        id: "17.9-set-18-release",
        direction: "new",
        entityType: "mode",
        entityApiNames: ["TFTSet18"],
        summary: "Set 18“魔法森林”将在 8 月 26 日、17.9 版本结束时上线。"
      }
    ])
  }),
  "17.8": Object.freeze({
    version: "17.8",
    title: "云顶之弈 17.8 版本更新公告",
    summary: "胖胖龙的传说与神话更新为胖胖龙经典宝藏；太空众神获得一轮轻量平衡调整。",
    publishedAt: "2026-07-28T18:00:00.000Z",
    sourceName: "Riot Games 官方更新公告",
    sourceUrl: "https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-17-8/",
    changes: Object.freeze([
      {
        id: "17.8-choncc-classic-treasure",
        direction: "new",
        entityType: "mode",
        entityApiNames: ["ChonccsClassicTreasure"],
        summary: "胖胖龙的传说与神话更新为胖胖龙经典宝藏，并在版本上线后不久开放；模式加入英雄联盟经典 PvE 怪物、凯尔的审判和贤者之石等经典内容。"
      },
      {
        id: "17.8-anima-items-loot",
        direction: "nerf",
        entityType: "trait",
        entityApiNames: ["TFT17_AnimaSquad"],
        summary: "幻灵战队的歼灭者、冰爆护甲和雌狮之怨被削弱，5层奖励池同步调整。"
      },
      {
        id: "17.8-conduit-mana-regen",
        direction: "nerf",
        entityType: "trait",
        entityApiNames: ["TFT17_ManaTrait"],
        summary: "5神谕者提供的全队法力回复由 3 降至 2。"
      },
      {
        id: "17.8-psionic-items",
        direction: "buff",
        entityType: "trait",
        entityApiNames: ["TFT17_PsyOps"],
        summary: "4灵能特工的生物质保存器、无人机上行链路、恶意软件矩阵和锁定光学镜获得增强。"
      },
      {
        id: "17.8-briar-ad",
        direction: "buff",
        entityType: "unit",
        entityApiNames: ["TFT17_Briar"],
        summary: "贝蕾亚攻击力由 35 提升至 40。"
      },
      {
        id: "17.8-twisted-fate-spell",
        direction: "buff",
        entityType: "unit",
        entityApiNames: ["TFT17_TwistedFate"],
        summary: "崔斯特的最大技能伤害提高。"
      },
      {
        id: "17.8-akali-damage",
        direction: "nerf",
        entityType: "unit",
        entityApiNames: ["TFT17_Akali"],
        summary: "阿卡丽的新星打击每秒伤害下调。"
      },
      {
        id: "17.8-gnar-brawler",
        direction: "buff",
        entityType: "unit",
        entityApiNames: ["TFT17_Gnar"],
        relatedTraitApiNames: ["TFT17_HPTank"],
        summary: "纳尔新增斗士羁绊。"
      },
      {
        id: "17.8-miss-fortune-damage",
        direction: "buff",
        entityType: "unit",
        entityApiNames: ["TFT17_MissFortune"],
        summary: "厄运小姐的复制器与神谕者技能伤害提高。"
      },
      {
        id: "17.8-samira-damage-control",
        direction: "nerf",
        entityType: "unit",
        entityApiNames: ["TFT17_Samira"],
        summary: "莎弥拉被动伤害下调，击飞时长由 1 秒降至 0.75 秒。"
      },
      {
        id: "17.8-diana-mana-shield",
        direction: "mixed",
        entityType: "unit",
        entityApiNames: ["TFT17_Diana"],
        summary: "黛安娜最大法力值由 50 降至 40，同时护盾数值下调。"
      },
      {
        id: "17.8-morgana-conduit",
        direction: "mixed",
        entityType: "unit",
        entityApiNames: ["TFT17_Morgana"],
        relatedTraitApiNames: ["TFT17_ManaTrait"],
        summary: "莫甘娜新增神谕者羁绊，同时提高法力需求并下调基础治疗。"
      },
      {
        id: "17.8-riven-damage",
        direction: "buff",
        entityType: "unit",
        entityApiNames: ["TFT17_Riven"],
        summary: "锐雯的小技能与第三次施法伤害提高。"
      },
      {
        id: "17.8-zed-clone-health",
        direction: "buff",
        entityType: "unit",
        entityApiNames: ["TFT17_Zed"],
        summary: "劫的分身生命值惩罚由 33/40% 降至 25/35%。"
      },
      {
        id: "17.8-cosmic-restart",
        direction: "buff",
        entityType: "augment",
        entityApiNames: ["TFT17_Augment_CosmicRestart"],
        summary: "强化符文“宇宙重启”的刷新次数由 8 次提高至 15 次。"
      }
    ])
  }),
  "17.7": Object.freeze({
    version: "17.7",
    publishedAt: "2026-07-14T18:00:00.000Z",
    sourceName: "Riot Games 官方更新公告",
    sourceUrl: "https://teamfighttactics.leagueoflegends.com/zh-tw/news/game-updates/teamfight-tactics-patch-17-7/",
    changes: Object.freeze([
      {
        id: "17.7-graves-upgrade-cost",
        direction: "buff",
        entityType: "unit",
        entityApiNames: ["TFT17_Graves"],
        summary: "格雷福斯所有升级费用降至 1 金币。"
      },
      {
        id: "17.7-shen-timebreaker",
        direction: "buff",
        entityType: "unit",
        entityApiNames: ["TFT17_Shen"],
        relatedTraitApiNames: ["TFT17_Timebreaker"],
        summary: "慎新增未来战士羁绊。"
      },
      {
        id: "17.7-vex-stargazer",
        direction: "mixed",
        entityType: "unit",
        entityApiNames: ["TFT17_Vex"],
        relatedTraitApiNames: ["TFT17_Stargazer"],
        summary: "薇古丝新增观星者羁绊，同时下调技能伤害作为补偿。"
      },
      {
        id: "17.7-zed-clone-health",
        direction: "buff",
        entityType: "unit",
        entityApiNames: ["TFT17_Zed"],
        summary: "劫的分身生命值惩罚降低。"
      },
      {
        id: "17.7-anima-breakpoint",
        direction: "mixed",
        entityType: "trait",
        entityApiNames: ["TFT17_AnimaSquad", "TFT17_ASTrait"],
        summary: "幻灵战队最高档位由 6 调整为 5，并同步平衡奖励。"
      },
      {
        id: "17.7-replicator-rogue",
        direction: "buff",
        entityType: "trait",
        entityApiNames: ["TFT17_Replicator", "TFT17_Rogue"],
        summary: "复制器与潜行者的高档位获得增强。"
      },
      {
        id: "17.7-targeted-unit-buffs",
        direction: "buff",
        entityType: "unit",
        entityApiNames: [
          "TFT17_Ezreal", "TFT17_Talon", "TFT17_Zoe", "TFT17_Diana",
          "TFT17_Urgot", "TFT17_MasterYi", "TFT17_Yi"
        ],
        summary: "伊泽瑞尔、塔隆、柔依、黛安娜、厄加特和易大师获得针对性增强。"
      }
    ])
  })
});

function baseTrait(value) {
  return String(value ?? "").replace(/_\d+$/, "");
}

function normalizedSet(values = []) {
  return new Set(values.map(baseTrait).filter(Boolean));
}

export function getOfficialPatchEvidence(version) {
  return PATCHES[String(version ?? "")] ?? null;
}

export function listOfficialPatchEvidence() {
  return Object.values(PATCHES);
}

export function associateOfficialPatchChanges(comp = {}, version) {
  const patch = getOfficialPatchEvidence(version);
  if (!patch) return [];
  const units = normalizedSet((comp.units ?? []).map((unit) => unit.apiName ?? unit));
  const traits = normalizedSet((comp.traits ?? []).flatMap((trait) => [trait.apiName, trait.filterId]));
  const items = normalizedSet((comp.units ?? []).flatMap((unit) => (
    (unit.items ?? []).map((item) => item.apiName ?? item)
  )));

  return patch.changes.filter((change) => {
    const direct = change.entityType === "unit" ? units
      : change.entityType === "trait" ? traits
        : change.entityType === "item" ? items
          : new Set();
    return (change.entityApiNames ?? []).some((apiName) => direct.has(baseTrait(apiName)))
      || (change.relatedTraitApiNames ?? []).some((apiName) => traits.has(baseTrait(apiName)));
  }).map((change) => ({
    ...change,
    patch: patch.version,
    publishedAt: change.publishedAt ?? patch.publishedAt,
    sourceName: change.sourceName ?? patch.sourceName,
    sourceUrl: change.sourceUrl ?? patch.sourceUrl,
    evidenceVersion: OFFICIAL_PATCH_EVIDENCE_VERSION
  }));
}

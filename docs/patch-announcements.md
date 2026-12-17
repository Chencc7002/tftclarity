# 版本公告

## 当前内容

Set 19 正式服公告为 19.2，国服公告发布于北京时间 2026-12-15 21:09:09，维护日期为 12 月 16 日。
网页和小程序默认展示本赛季的修订链，独立版本查询只返回指定版本。18.1 至 18.7 仍可按版本读取。

19.2 收录 92 项数值调整。心之钢（7）、冲进舞池和三星奈德丽扑击的文本已改，国服公告标明效果未生效。
凯尔技能时长有已知异常。这四项只在摘要说明。三星扎克治疗按国服的 2000 → 1500 记录。

19.1 收录 12 月 3 日首发和 12 月 4 日、10 日的两次平衡热更，分别为 31、8、36 项。
热更链接指向 Riot 12 月 2 日和 8 日的同批调整，修订日期按国服维护日展示。
12 月 8 日的国服问题修复不含平衡数值。没有明确对应关系的 S19 字母后缀不作为独立公告返回。

## Set 18 数据说明

18.7 数值清单包含 38 项调整：13 项羁绊、15 项弈子、10 项强化符文。
地狱火灼烧在国服原文中重复出现，清单只计一次。可酷伯技能法术加成末档采用国服的 300，
英文页为 30；电火花 II 采用国服的 50–140 → 35–120。
腐蚀抗性削减 4 → 3 已生效，描述文本有错误。Esc 取消武器库选择在国服标为暂未生效。
新增羁绊身份、重铸器防重复、无完整前后值的机制变化及客户端修复保留在摘要和官方原文中。
墨菲特、奈德丽的数值增强属于 18.6，18.7 未列出这两名弈子的新数值调整。

18.6 数值清单包含 21 项调整：2 项羁绊、10 项弈子、6 项强化符文、3 项自然仙灵。
国服公告注明约德尔人和朋友的远程加成 15/28/33% → 15/30/38% 暂未生效，
因此该项只保留在修订摘要的待生效说明，不作为当前已生效数值返回。
暗影狼使用国服与英文一致的 65/100/160 → 65/100/180 物理加成。

英文公告的 11 月 6 日/10 日客户端修复说明包含已推送和计划推送内容，
不得将整个章节描述为已上线；其中没有新增战斗平衡数值。国服还注明 /Deafen 暂未生效。
客户端、装饰内容与无完整前后值的错误修复通过摘要和官方原文说明，不混入战斗数值清单。

国服 10 月 29 日热更中的树怪、卡兹克、正义之手和六项自然仙灵费用调整，
对应 18.5 已收录的国际服修订。它们是同一批最终数值，不应因国服公布日期不同而再次叠加。

## 来源

- [腾讯国服 19.2 公告](https://lol.qq.com/gicp/news/662/37104917.html)
- [腾讯国服 19.1 公告](https://lol.qq.com/gicp/news/662/37103937.html)
- [Riot 19.1 版本内更新](https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-19-1/)
- [国服 12 月 4 日热更转载](https://www.d1sq.com/announcements/ann-lol-pc-8d46976a4937)
- [国服 12 月 10 日热更转载](https://www.d1sq.com/announcements/ann-lol-pc-d6b585334b4f)

- [腾讯国服 18.7 公告](https://lol.qq.com/gicp/news/662/37102796.html)
- [Riot 英文 18.7 公告](https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-18-7/)
- [腾讯国服 18.6 公告](https://lol.qq.com/gicp/news/662/37101298.html)
- [腾讯国服 10 月 29 日热更](https://lol.qq.com/news/detail.shtml?docid=10092991669911780595)
- [Riot 英文 18.6 公告](https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-18-6/)
- [Riot 繁中 18.6 公告](https://teamfighttactics.leagueoflegends.com/zh-tw/news/game-updates/teamfight-tactics-patch-18-6/)

繁中暗影狼端点与国服/英文不同，不能用繁中名称或数值覆盖国服记录。

## 数据与发布

Set 19 中文单项数值查询由 `TFT_AGENT_PATCH_DETAIL_MODE` 控制。默认 `shadow` 记录
`patch_detail_observed`，`off` 停用，`enforce` 在结束校验通过后按原始记录展示前后值。
仅在明确指定版本、实体和属性，且本轮引用的唯一 `patch_facts` 证据中恰好命中一项时适用。
跨版本比较、复合问题、历史会话证据和未收录的补丁后缀沿用原回答路径。

公告摘要的数值或引用校验失败时，`TFT_AGENT_PATCH_SUMMARY_RECOVERY_MODE` 控制恢复路径。
默认 `shadow` 只观测，`enforce` 用本轮已验证的官方公告证据构建摘要，`off` 保留原路径。
候选摘要再次通过结束与数值序列校验；显式版本必须全部有对应证据，历史 Evidence、
未找到的公告和具体战斗数值问题不进入该恢复路径。恢复不增加工具调用或网络权限。
开启恢复时，链接路径不作为战斗数值数组；完整照录的官方摘要按原段落核验，保留其中的
待生效限定。脱离摘要的数值数组及前后配对仍须对应同一条已收录调整。
自由聊天失败结果也写入查询事件，保留 runId、输入、工具观察和回答校验错误。

`src/app/small-window-ui/patch-19.js` 和 `patch-18-*.js` 保存来源明确的双语数值修订。
`patch-history.js` 构建修订链，`patch-notes.js` 提供公告与默认版本；
`src/data/official-patch-evidence.js` 和 `official-patch-facts.js` 向注册工具提供官方证据。
棋子身份使用当前目录 API ID，不能用别的地区译名推断身份。

小程序展示数据通过 `node scripts/sync-miniprogram-patch-notes.mjs` 同步，
`--check` 检查生成数据一致性。维护源文件不等于已在微信平台发布。

应用使用 published 静态知识模式时，源公告和向量库必须一同通过构建、审计门禁。
部署前核对当前运行镜像和源文件，保留一致性索引备份；先在候选索引核验，
再发布向量并切换应用。运行模式、模型和向量健康以实际 runtime 状态为准。
参见 [静态知识发布](static-knowledge-publication.md)。

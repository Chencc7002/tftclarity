# 独立 ReAct 对话与 Conversation Bridge 架构

## 路径边界

系统将快捷结构化任务与自由多步对话严格隔离为两条独立执行路径：

```text
QuickTask -> /api/recommend/stream -> 确定性结构化查询路径
Free chat -> /api/react-chat/stream -> 受控 ReAct Agent 路径
```

`/api/react-chat/stream` 不回退到 `recommendForInput`、`TakeoverController`、`RetrievalPlan` 或 `ExecutionPlanExecutor`；它复用 `AgentRuntime`、`ToolRegistry`、`ToolExecutor` 与统一的单工具 Evidence 校验器。

全站默认面向《云顶之弈》（PC Teamfight Tactics）当前激活赛季（由服务端 `seasonContextId` 锁定，当前正式服为 `set19-live`）。对话层不向用户反问赛季、版本号或游戏客户端（不区分端游与手游），所有阵容、装备、羁绊、强化符文、概率奖励表与运营问题均直接在当前锁定的云顶之弈赛季上下文中检索作答。

## 会话数值追问与英雄形态继承

对上一轮指定装备表现数值的简短评价（例如“3.91其实很差了吧”），服务端核对同一会话、访客和赛季的上一条查询记录。数值须同时出现在已展示的回答和已引用、通过完整性校验的目标装备统计中，等值小数按同一数值匹配。单独修改星级时沿用经本赛季目录确认的英雄和目标装备，由工具重新查询新星级统计。

继续追问“为什么说羊刀偏弱”时可引用同一目标装备的原始证据；对比数据完整时，ReAct 直接基于同一分类、同一指标的装备行生成回答并校验引用。单英雄装备排名之后追问核心出装时，已确认的英雄须仍在本赛季目录内，完整出装由本轮工具查询。`TFT_AGENT_SESSION_METRIC_REVIEW_MODE` 支持 `off`、`shadow`（默认）和 `enforce`。

Set 19 的阿卡丽存在真实伤害与 K/DA 两个独立英雄 ID。自由聊天优先使用用户本轮指定的形态；继续上一轮单英雄出装操作时，可从同访客、会话、赛季且通过完整性校验的结果继承形态并由本轮目录工具核实。未指明形态时展示两个可点击候选供用户一次确认。`TFT_AGENT_AKALI_VARIANT_MODE` 支持 `off`、`shadow`（默认）和 `enforce`。

## 动作协议与安全边界

决策模型每步只能输出一个 `react-action.v1` JSON 动作：

- `call_tool`
- `ask_user`
- `finish`

决策提供方（`src/react/react-decision-provider.js`）在进入严格 Schema 校验前仅做零权限确定性结构归一（补齐默认 `schemaVersion`、裁剪模型附带的非契约说明字段、归一合法文本别名与无特权 `reasonCode`），从不编造工具名、工具参数或 `evidenceIds`。

运行期采用进展式安全控制：

- 单次运行 30 秒墙钟超时（启用 `reactDeadlineRecovery` 时，超时前若已取得经校验的当前赛季证据，自动回退为部分证据可验证摘要而非空白报错）、单工具独立超时、规范化重复调用拦截、工具连续失败熔断；
- 连续 3 次决策未产生新证据、有效状态推进或可交付结果时触发无进展终止，24 次决策 `runaway_loop_fuse` 作为最终紧急熔断；
- 反问防循环保护：拦截无故询问赛季/客户端、单英雄出装无故索要阵容、城邦/奇遇与连败升人口节奏零工具窄化反问，以及上一轮已反问后继续枚举窄化的重复 `ask_user`。

## 注册工具与证据规则

请求级工具处理器统一托管已注册只读工具：

- `entity_catalog_query`：支持 `unit`、`item`、`trait`、`augment` 四类实体的精确与归一化别名解析（含跨端同音词根派生纹章/之徽/之冕别名）；`entityType="augment"` 直接返回当前赛季官方强化符文等级与数值化效果描述。详情工具（`unit_details`、`item_details`、`item_details_batch`、`trait_details`）仅接受已解析的官方 `apiName`。
- `unit_builds`、`unit_builds_batch`、`unit_comp_candidates`、`item_carrier_rankings`、`emblem_rankings`、`emblem_carriers`：单英雄/批量出装、锁定或排除约束重查、神器/普通装备适格携带者与全局转职纹章统计。
- `comps_rankings`、`comps_trends`、`comps_analysis`、`composition_tactical_details`、`composition_member_statistics`、`composition_replacement_evaluation`、`composition_change_evaluation`（`add` / `remove` / `replace`）：阵容榜单与趋势（纯泛化热词与客户端前缀自动归一为无过滤全局榜单）、站位与过渡节奏、非本系外援统计及确定性羁绊人数/档位差值重算。
- `game_mechanics_tables`：当前赛季官方刷牌概率（`shop_odds`）、卡池张数（`pool_sizes`）、升级经验与连胜连败经济（`level_xp`）、海克斯银金彩概率（`augment_odds`）、开局奇遇/城邦（`encounters`）、战利品法球（`loot_orbs`）与羁绊收菜奖励表（`trait_rewards`）。
- `patch_facts`、`semantic_search`、`strategy_video_search`：官方补丁纯数值变更事实、受控本地知识混合检索，以及默认锁定 `tft_pc` 生态的 Bilibili/YouTube 攻略视频元数据检索。

每个完成的 `ToolResult` 必须通过工具名、数据源、证据类型、更新时间、必填字段与“禁止模型自造统计”校验后方可写入 `EvidenceLedger`：

- `direct_answer` 不得包含当前统计或胜率/登场率断言；
- `sufficient_evidence` 必须引用有效当前账本 ID，且回答中的统计数字必须存在于所引用的当前证据中；
- `insufficient_evidence` 必须明确披露数据边界，禁止猜测补齐。

## 流式事件协议

`POST /api/react-chat/stream` 使用 NDJSON 流传输 `react-stream-event.v1` 事件：`run_started`、`decision`、`decision_rejected`、`tool_started`、`tool_completed`、`tool_failed`、`evidence_added`、`ask_user`、`answer`、`termination`、`error`。`decision` 事件仅披露动作类型、工具名、目的码、迭代序号与剩余预算，不暴露模型自由思维链。

## QuickTask / Chat Conversation Bridge

QuickTask 执行仍归属 `/api/recommend/stream`。完成后服务端原子提交两条有界记录：

- `quick-tool-turn.v1`：已完成快捷任务的模型上下文元数据；
- `quick-tool-evidence-snapshot.v1`：带完整性哈希保护的历史证据快照。

状态按访客作用域 + `conversationId` + `seasonContextId` 隔离，最多保留 20 条记录、有效期 7 天；显式开启新任务或切换赛季时推进 `contextEpoch`。

`/api/react-chat/stream` 通过确定性关系解析器判定下一轮关系（`none`、`continue`、`modify`、`same_operation_new_subject`、`return_to_previous`、`reply_to_clarification`、`new_task`、`ambiguous`）。历史证据仅在引用、哈希、作用域、会话、完成态、赛季与有效期全部校验通过后才以 `temporalStatus="historical"` 注入，最多提供 3 条已完成摘要和 1 条待确认澄清（900 Token 上限）；任何涉及当前统计或排名的追问必须重新调用当前统计工具，严禁将历史快照当作实时证据。

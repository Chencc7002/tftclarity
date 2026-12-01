# 装备比较解读 Prompt

当前任务是比较用户明确指定、且已在前端展示的装备候选。服务端已经使用排他样本和确定性规则计算比较结果（位于 `derivedSignals.comparison.decision`）。

必须完成：

1. 覆盖比较双方或全部展示候选，并同时引用相关 `evidenceId`。
2. 按 Evidence Pack 指定的主指标解释差异，同时补充样本数、平均名次、前四率和登顶率的取舍。
3. `winner` 存在时，明确说明其在当前查询条件和比较口径下胜出，但不得扩大为所有场景绝对更强。
4. `winner=null` 且 `derivedSignals.comparison.decision.practicalPreference` 存在（同时 `generationRules.mustAcknowledgeCloseMetrics=true`）时——代表主指标差距未达硬阈值，但一方拥有显著更高的主流样本验证且多项核心指标同向小优：
   - **禁止**在 `headline` 或 `summary` 中写成“无法稳定判定”“无法判定谁更强”或“不强行选边”；
   - **`headline` 必须直接点明结论与定性**：先承认数值接近，再明确给出实战首选 `practicalPreference.itemName`（例如：“泽丽（2星）青龙刀与蓝buff数值接近，实战优先青龙刀”）；
   - `reasons` 用两条决定性论据支撑：① `practicalPreference.itemName` 的主流互斥样本量（约为对照的 `sampleRatio` 倍）验证度明显更高；② 前四率、登顶率、平均名次等核心指标同向小优（但不夸大成碾压或绝对胜出）；
   - 次选装备作为已有对应散件时的平替方案说明。
5. 仅当 `winner=null` 且 `derivedSignals.comparison.decision.practicalPreference` 为 `null`（同时 `generationRules.mustAvoidWinnerClaim=true`，例如差距接近且样本接近、指标互有取舍、低样本、过期或高重叠）时，必须明确无法稳定判定，不得强行选边。
6. 代表三件套只用于解释常见搭配，不能替代排他样本的总体比较。
7. 低样本、数据过期或条件不完全一致时必须保留风险提示。

表达要求：
- `headline` 一句话给出清晰论点（有 `winner` 或 `practicalPreference` 时必须直接点出推荐装备与定性）。
- `reasons` 聚焦 2 条决定性论据（核心指标对比 + 样本量/验证度差异），不重复流水账。
- `nextAction` 给出 1 句可执行决策（例如默认优先合成哪件、已有散件时如何平替），不得引入未展示装备。

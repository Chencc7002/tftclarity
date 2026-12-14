# 管理端、数据存储与赛季运维说明

## 管理端入口与鉴权

- 启动管理能力前须设置强随机环境变量 `TFT_AGENT_ADMIN_TOKEN`；未配置该令牌时，所有管理页面与管理 API 均拒绝访问。
- 可选配置 `TFT_AGENT_ADMIN_USERNAME`：配置后 HTTP Basic 鉴权同时以常量时间校验用户名与密码；未配置时仅校验密码字段等于 `TFT_AGENT_ADMIN_TOKEN`。
- 浏览器管理页面入口：
  - `/admin`（`/admin.html`）：赛季空间、实体别名、阵容 Profile 与目录维护后台。
  - `/admin/dashboard`（`/admin-dashboard.html`）：线上运行态势、UV/DAU、LLM Token 与 KV Cache 成本、近期查询诊断及用户反馈分诊看板。
- 管理 API 支持 `Authorization: Bearer <TFT_AGENT_ADMIN_TOKEN>` 或 HTTP Basic 凭据；未授权的读请求返回 `404`，写请求返回 `403`，权限完全由服务端强制执行。
- 严禁将管理员令牌写入 URL、前端静态配置、客户端长期存储、日志或版本库。

### 管理 API 职责

- `GET /api/admin/dashboard`：按 `days`、`seasonContextId`、`compareAt` 聚合查询量、独立访客、模型/阶段/赛季 Token 与成本分布、近期查询明细、隐式异常信号（如澄清循环、决策模型回退、超时）及高频需求榜单。
- `GET /api/admin/feedback`、`PATCH /api/admin/feedback/:feedbackId`、`GET /api/admin/feedback/stats`：查询与更新用户反馈及点踩记录的分诊状态、分类标签与处理备注，获取聚合统计（不暴露访客个体标识）。
- `GET /api/admin/seasons`：只读查看注册表中的赛季空间与启用状态。
- `GET/POST /api/admin/aliases*`：按 `seasonContextId` 创建、修改、启停、删除、匹配测试（`/match`）、批量审核（`/review-batch`）、导入（`/import`）、导出（`/export`）与备份（`/backup`）实体别名。
- `GET/POST /api/admin/comp-profiles*`：按赛季维护七字段难度画像、查看当前阵容（`/current-comps`）、绑定/重绑（`/bind`）、设置绑定级策略覆盖、导入、导出与备份。
- `GET /api/admin/item-catalog-audit`：按 `seasonContextId`、`query`、`category`、`status` 审查装备目录分类、可获取性与效果完整性；传 `refresh=1` 可强制刷新远程与 `set_lookup` 目录并更新持久化目录缓存。
- `POST /api/admin/cache/clear`：仅清理指定 `seasonContextId` 的查询历史、运行时目录缓存与热查询缓存。
- `GET /api/admin/audit`：按赛季查看管理员写操作审计记录。

别名或阵容 Profile 写入成功后立即进入对应 `SeasonContext` 的有效覆盖层，无需修改仓库静态种子或重启服务，且不会影响其他赛季命名空间。

### 阵容策略覆盖约束

- `difficulty` 等七个 Profile 字段只描述阵容难度画像；`strategyOverride` 单独保存在已验证的阵容绑定记录上。
- 仅当 `clusterId` 与 `lineupSignature` 同时匹配且绑定状态有效时，`fast8`、`fast9` 或 `reroll` 覆盖才会生效。
- 阵容签名漂移、低置信度、多候选冲突或多个 Profile 冲突时，服务端自动撤销覆盖并退回确定性自动推导。
- 管理端选择“使用自动推导”会写入显式 `automatic`，用于覆盖静态种子中的默认策略标记。

## 存储与运行时要求

- 运行环境要求 Node.js 20+，生产与维护环境推荐固定 Node.js 24（内置 `node:sqlite`）。
- 本地小窗或单机开发可使用 JSON store 或 SQLite（`TFT_AGENT_CACHE_STORE=sqlite`、`TFT_AGENT_CACHE_PATH=<absolute-path>`，或 Windows 启动器 `-CacheStore sqlite -CachePath <path>`）。SQLite 初始化时自动执行复合键增量迁移，旧版无 `season_context_id` 字段的存量记录统一归入 `set17-live`，避免默认赛季切换污染历史或当前赛季缓存；备份可执行 `npm run backup:sqlite`。
- V2 生产环境固定使用 PostgreSQL（`TFT_AGENT_PERSISTENT_STORE=postgres`）存储持久业务事实（别名、反馈、查询与 Token 计量事件、审计日志等），使用 Redis（`TFT_AGENT_EPHEMERAL_STORE=redis`）存储会话、查询缓存、限流/配额与异步队列，并禁止生产内存回退（`TFT_AGENT_STORAGE_ALLOW_MEMORY_FALLBACK=false`）。正向 schema 迁移通过 `npm run db:migrate` 执行，状态通过 `npm run db:status` 核对。
- 语义检索索引（`/app/.cache/semantic-index.sqlite`）仅作为可重建的本地向量与词法检索库管理，不承担业务主数据职责。

## SeasonContext 运维边界

- 客户端只允许提交稳定的 `seasonContextId`；实际 `patch`、`queue`、数据源渠道与请求超时完全由服务端注册表（`src/season/season-context.js`）决定。
- 当前默认正式服空间为 `set19-live`（`DEFAULT_SEASON_CONTEXT_ID`）：
  - 绑定正式服 `queue=1100`、`TFTSet19`、`currentPatch=19.1` 与 `latest/zh_cn` lookup。
  - 支持英雄/装备/羁绊/强化符文（`entityType="augment"`）官方资料与跨端别名解析、特殊英雄解锁条件（`facts.unlock`）、概率与羁绊收菜奖励表（`game_mechanics_tables`）以及段位筛选统计。
  - 装备目录审计自动合并 `metatft_set_lookup` 官方条目详情与动态 Explorer 目录，禁用旧赛季静态种子回退。
- 历史与测试服空间状态：
  - `set18-live` 与 `set17-live` 处于停用只读保留状态（`status="unavailable"`、`selectable=false`），保留历史隔离数据，不接受新查询，也不作为正式服兜底来源。
  - `set19-pbe` 已随 S19 转正停用并隐藏（`visible=false`、`selectable=false`）；后续新赛季 PBE 开放时使用独立 `seasonContextId` 与 `queue=PBE` 命名空间隔离。
- 跨赛季切换必须开启全新会话；缓存、目录、别名、语义文档、趋势快照、Profile 与绑定记录均携带 `season_context_id`，严禁跨赛季复用统计缓存或拷贝外部事实。
- `buildSeasonContentPromotionPlan` 仅生成只读 `design_only` 审核计划，不自动执行跨赛季数据写入。

## 赛季切换与日常巡检清单

1. **目录与装备审计**：切换赛季或补丁后检查 `/api/admin/item-catalog-audit?seasonContextId=set19-live&refresh=1`，确认 `unknown_category=0`、关键转职纹章与神器分类及可获取性无误。
2. **静态知识健康度**：在 `TFT_AGENT_STATIC_KNOWLEDGE_MODE=published` 下，检查 `/api/runtime` 的 `semanticIndex.staticKnowledgeHealth`，确认 `seasonContextId` 为当前默认赛季、`healthy=true`、`missingEmbeddings=0`、`incompatibleEmbeddings=0`、`sourceMismatches=0`。
3. **隐式异常与反馈巡检**：通过 `/api/admin/dashboard` 与 `/api/admin/feedback` 检查近期查询的澄清循环（`clarification_loop`）、决策回退（`decision_provider_fallback`）、目录超时与未分诊用户反馈，及时补齐跨端同音别名或分诊归档。
4. **回归门禁**：上线前在 Node 24 下通过 `npm run test:ci:main`、`npm run test:ci:integration` 与 `npm run eval:agent` 三项基准门禁。

# 静态知识向量发布

补丁公告（`riot_games` / `patch_note`）与人工维护静态知识（`user_maintained_knowledge` / `static_game_knowledge`）复用 `SemanticDocumentStore` 与混合检索链路，通过独立发布 CLI 构建并审计向量后原子写入语义索引库。该流程不改变注册工具、Evidence 校验、Quick Task、ReAct 或其他动态知识（视频、实时统计）的权限边界。

## CLI 入口与事务保证

运行环境须使用 Node 24 并连接内部 `embedding` 服务（`bge-m3`，1024 维），禁止把索引正文临时发送至公网 embedding 接口。

CLI 必须显式传入 `--season` 与 `--mode`（`--season=default` 会自动解析为代码当前的 `DEFAULT_SEASON_CONTEXT_ID`，即 `set19-live`；未知或重复参数直接拒绝）：

```sh
node scripts/publish-static-knowledge.mjs --season=set19-live --mode=audit
node scripts/publish-static-knowledge.mjs --season=set19-live --mode=shadow
node scripts/publish-static-knowledge.mjs --season=set19-live --mode=publish
```

各模式职责与原子性约束：

- `audit`：只读检查当前语义索引库内指定赛季/语言文档与当前代码源文档的一致性及向量完整性，不调用写入。
- `shadow`：在内存中准备并审计候选文档与向量，验证 embedding 服务与维度一致性，不改写目标数据库。
- `publish`：先准备全部候选向量并审计模型名、维度、缺失值、非有限值与零向量；全部通过后开启 `BEGIN IMMEDIATE` 事务，核对构建期间原表记录未被并发改写，在同一事务内写入完整正文与向量、清理该赛季已撤销的自有静态文档并记录发布元数据。任一步骤失败即完整回滚，保留原有可用记录。
- 幂等复用：重复发布内容未变化的文档时 `embedded=0`；仅新增文档、正文哈希变化、模型变化或原向量不合格时重新计算；仅 `metadata` 变化时直接更新元数据并复用已有向量。
- 作用域隔离：只管理指定 `season` 与 `locale` 下的 `patch_note` 和 `static_game_knowledge`，不删除其他赛季、攻略视频、机制数据集或实时统计文档。
- 候选向量缓存复用：已在隔离候选库生成向量时，可附加 `--vector-cache-db=/path/to/candidate.sqlite`，仅当源正文、内容哈希、文档身份、模型与维度完全一致时复用缓存向量，最终候选仍须通过全量审计。

## 生产 Compose 发布接入

生产环境通过 `TFT_STATIC_RELEASE_SEASON` 指定发布赛季（当前正式服为 `set19-live`），配合 `deploy/compose.static-knowledge.yaml` 或宿主机 `compose.override.yaml` 中的 `knowledge-release` 一次性门禁服务运行：

```sh
export TFT_STATIC_RELEASE_SEASON=set19-live
docker compose -f compose.yaml -f deploy/compose.static-knowledge.yaml build app knowledge-release
docker compose -f compose.yaml -f deploy/compose.static-knowledge.yaml run --rm knowledge-release \
  node scripts/publish-static-knowledge.mjs --season=set19-live --mode=shadow
docker compose -f compose.yaml -f deploy/compose.static-knowledge.yaml up -d app
```

若宿主机使用 `compose.override.yaml` 固定不可变镜像标签（如 `tftclarity-app:set19-live-<sha>`），更新版本时必须将 `knowledge-release.image` 与 `app.image`、`worker.image`、`migrate.image` 同步更新为同一目标镜像，并确认 `knowledge-release.command` 的 `--season` 与当前默认正式服赛季（`set19-live`）一致；发布完成后重建或重启 `app` 以刷新进程启动时的健康检查快照。

### `TFT_AGENT_STATIC_KNOWLEDGE_MODE` 运行模式

- `legacy`：兼容启动时自动同步静态文本的本地开发默认模式。
- `shadow`：保留启动同步，同时输出静态知识向量健康检查快照。
- `published`：生产正式发布模式；禁止 `app` 启动时改写静态知识正文或清空向量，仅只读加载已由 `knowledge-release` 发布的版本并执行启动健康审计。当审计发现缺失或不匹配时标记 `healthy: false` 并降级为已有内容/词法检索，不阻塞主服务启动。

## 发布前检查与回滚

- 发布前先在与生产一致的隔离候选上运行测试和 `--mode=shadow`，并对生产语义索引 SQLite 做含 WAL 的一致性备份，保留旧镜像。
- 热补丁同样必须从包含新公告的候选镜像发布。只需重建知识时可单独 `run --rm knowledge-release`，完成后重建 `app` 以刷新启动健康快照。
- 回滚：去掉静态知识 override（或改回 `TFT_AGENT_STATIC_KNOWLEDGE_MODE=legacy`）会恢复启动同步写入行为；若需精确恢复原公告与向量，停止 `app` 后恢复一致性索引备份，再用旧镜像启动。动态导入期间恢复整个库前，需额外核对备份后的动态记录。
- 内部网络可运行 `node scripts/smoke-static-knowledge.mjs --live` 检查纯向量候选与混合召回；该脚本不调用生成模型，结果只证明检索链路，不证明回答准确率。

## 运行观测与健康验收

管理员访问 `GET /api/runtime` 可查看 `runtime.semanticIndex`：

- `staticKnowledgeMode`：当前运行模式（生产发布应为 `"published"`）。
- `staticKnowledgeHealth`（启动快照；如需随时在线下/容器内复核，直接运行 `--mode=audit`）：
  - `seasonContextId`：应等于当前默认赛季（`set19-live`）。
  - `healthy`：全部文档正文哈希与向量通过校验时为 `true`。
  - `documents`：已发布静态文档总数。
  - `missingEmbeddings`、`incompatibleEmbeddings`、`sourceMismatches`：正式发布验收均须为 `0`。
- `retrieval` 累计指标：区分 `vectorCandidateSearches`、`noVectorCandidates`、`embeddingErrors` 以及最终 `vectorResultSearches`、`lexicalOnlySearches`、`emptySearches`（进程级累计计数，容器重建后归零；精确版本/实体关键词命中的混合重排同样计入正常检索，不把向量完整直接等同于回答准确）。

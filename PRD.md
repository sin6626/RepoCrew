# RepoCrew 产品需求文档

| 项 | 值 |
| --- | --- |
| 状态 | 已冻结 v1.0（经 Advisor (0) 审查与 Sin 拍板，2026-12-13） |
| 提交截止 | 北京时间 2026-12-20 15:59（`Sun 20 Dec 07:59 UTC`） |
| 参赛槽位 | Merry Shipmas 2026 主赛道 Fetch.ai「Get your agent hired」，叠加 Shelled AI Power-Up，冲 People's Choice 与 Judge's Prize |
| 主站 | `https://repocrew.sin6626.me` |
| Tunnel 网关 | `https://api-repocrew.sin6626.me` |
| ASI:One 入口 | `@repocrew`，`https://asi1.ai/ai/repocrew` |
| 代码仓库 | `sin6626/RepoCrew`（公开） |
| 关联文档 | `AGENTS.md`、`.workflow/config.md`、`TechStack.md`（阶段 2 产出）、`TASKS.md`（阶段 3 产出） |

本文件是 RepoCrew 唯一的需求真相源。改需求先改本文件，再改代码。第 5.5 节的时延数值在阶段 2 实测后回写，属于校准，不算改需求。

修订记录：

| 版本 | 日期 | 内容 |
| --- | --- | --- |
| v0.1 | 2026-12-13 | 初稿，commit `8781ea9` |
| v1.0 | 2026-12-13 | 落地 Advisor (0) 的 B1 到 B11 和 3 条提醒，归档 Q1 到 Q10 的拍板结果，冻结 |
| v1.0.1 | 2026-12-15 | 校准：按闸门 G-A 的真实 `asi1-mini` 实测回写 5.5 的时延、超时和首 token 规则（`.workflow/gates/ga-live-probe.md`） |
| v1.1 | 2026-12-15 | 按外部选手反馈（单文件 Fetch.ai Agent 仓库被判 `repo_no_code`）：`repo_no_code` 门槛从 3 个源码文件降为 1 个；V4 新增 1 到 2 个源码文件的极小仓库档 |

## 1. 产品概述

用户贴一个公开 GitHub 仓库地址，RepoCrew 让三个运行在 Fetch.ai 上的 uAgent 分工干活。`Scout` 先从 GitHub 抓真实源码。`Architect` 和 `Auditor` 再并行工作：`Architect` 用 ASI:One 大模型画出系统图和 5 步导览路线，`Auditor` 用同一批源码给出亮点和槽点。网页把结果呈现为可交互的系统漫游图、5 步镜头导览和三位专家的实时发言。同一条管线也挂在 ASI:One 上，用户在聊天里 `@repocrew` 就能拿到架构解读和直达网页画布的链接。

RepoCrew 替换 ShipRoast 的主参赛槽位。ShipRoast 有两个问题：检查项是本地写死的 if/else 规则；网页和 Fetch.ai Agent 各跑一套逻辑。RepoCrew 的网页不做任何分析，所有分析都由 Fetch.ai 上的 Agent 完成。

评分权重如下。前两项来自 `merryshipmas.com` 公开页面，后两项来自 Sin 提供的赛制说明。

| 维度 | 权重 | 含义 | 本作品对应 |
| --- | --- | --- | --- |
| Move | 40% | 从起点推进了多远 | 按 2.3 日历连发 v1 到 v5，每版登记 |
| Works | 20% | 能不能用 | 零登录、真 Fetch.ai 管线、限流和断网有缓存兜底 |
| Users | 20% | 赛外真实用户 | v1 上线即对外发帖；v2 的分享链接与 README 徽章带来回访 |
| Craft | 20% | 记忆点与品质 | 漫游图、镜头导览、专家实时发言 |

## 2. 目标、非目标与版本日历

### 2.1 目标

| ID | 目标 | 怎么验证 |
| --- | --- | --- |
| G1 | 首次来访的用户在 30 秒内看懂一个陌生仓库的分层、数据流和主要风险 | 走旅程 J1：从打开首页到看完导览第 5 步 ≤ 30 秒（预设仓库，缓存命中） |
| G2 | 网页和 ASI:One 聊天走同一条 Fetch.ai 多 Agent 管线 | 停掉任一专家 Agent 进程，网页和聊天都显示该阶段失败；Pages Functions 代码里没有 LLM Key，也没有 LLM 调用 |
| G3 | 每条结论都锚定真实文件 | 抽 3 个仓库的结果，对页面上每个文件链接发请求，全部返回 200 |
| G4 | 满足 Fetch.ai 赛道全部硬规 | 第 9 节检查表全部勾选 |
| G5 | 开源作者愿意分享自己仓库的结果 | v2 上线后，分享链接和 README 徽章可用，访问计入 `/u.js` |
| G6 | 按 2.3 的日历发布 v1 到 v5 | 每个节点按时上线，并在 `SHIP-LOG.md` 和 Merry Shipmas Builder MCP 登记 |

### 2.2 非目标

以下三条锁死。任何需求与它们冲突时，以本节为准。

- NG1：不做账号注册和登录墙，不接 GitHub OAuth，不分析私有仓库。
- NG2：不做在线代码编辑、Web IDE 或代码执行沙箱。不向 GitHub 发起任何写操作，包括 PR、Issue、评论和 Star。所有建议只读、可复制。RepoCrew 不 clone 仓库，不安装依赖，不运行被分析仓库的任何代码。
- NG3：不自建重型数据库集群。缓存和分享状态只用轻量方案：Coordinator 本机文件缓存、Cloudflare KV 和 URL 编码。

### 2.3 版本日历

时间均为北京时间。串行任务账本里，前一节点每拖一天，后面的版本就少一天，所以到点先发，没做完的非必达项滑到下一版。

| 节点 | 截止 | 内容 |
| --- | --- | --- |
| 走通骨架 | 12/14 23:59 | 浏览器经 Pages、Tunnel 到 `Coordinator`，再到 3 个专家，完成一次真实 LLM 调用并写入 KV，部署到生产域名。同时 `@repocrew` 以桩 Agent 上线，启动 ASI:One 索引 |
| v1 | 12/15 23:59 | 上线并登记。到点未完成的非必达项滑到 v2 |
| v2 | 12/17 12:00 | 追问、分享链接、徽章、架构摘要卡 |
| v3 | 12/18 23:59 | Repo Duel（Shelled AI） |
| v4 | 12/19 23:59 | 按反馈精修 |
| v5 | 12/20 10:00 | 按反馈精修。12:00 代码冻结，15:59 前提交 |

v1 的必达项和可滑项见 6.1 开头。

## 3. 目标用户

| 用户 | 场景 | 要的结果 |
| --- | --- | --- |
| 黑客松评委 | 点开作品链接，时间很少 | 1 秒内看到效果，能确认 Agent 是真在跑 |
| 开源作者 | 想看自己的项目被怎么拆 | 结果准确，可以分享链接或在 README 贴徽章 |
| 独立开发者、接手陌生代码库的工程师 | 要在 30 秒内摸清一个仓库 | 知道入口在哪、数据怎么流、哪里有坑 |

## 4. 核心用户旅程

### J1 首访 30 秒路径

1. 用户打开 `https://repocrew.sin6626.me`。首屏只有仓库输入框、4 张预设仓库卡片、语言切换器和专家指挥条。没有登录、注册或弹窗。
2. 用户点一张预设卡片。网页从 Cloudflare KV 读出缓存结果，1 秒内画布出现完整系统图。这条读取路径不经过 Mac Mini。指挥条标注「回放」，并显示这份结果来自哪次真实运行：运行时间、commit、三位专家的 Agent 地址和当时各阶段耗时。
3. 用户点 **开始导览**，再点 **自动播放**。镜头每 5 秒推进一步，5 步共 25 秒。
4. 导览结束后，用户点任意节点，右侧抽屉展开节点详情。
5. 用户想看 Agent 现场干活，点 **实时重跑**。指挥条开始直播三位专家的真实运行。

### J2 自定义仓库路径

1. 用户粘贴仓库地址。支持的格式见 V1-01。
2. 地址格式不合法时，输入框下方立即提示，前端不发请求。
3. 用户提交后，地址栏变为 `/tour/<owner>/<repo>`。`Coordinator` 解析默认分支的 HEAD commit 并查缓存。
4. 缓存未命中时，指挥条先直播 `Scout` 的发言和耗时，再同时直播 `Architect` 和 `Auditor`。`Architect` 一完成，画布立即出图。`Auditor` 一完成，评审面板出现亮点和槽点。两者都完成后，节点上出现亮点和槽点角标。
5. 全部完成后，用户可以开始导览。

### J3 ASI:One 聊天路径

1. 用户在 ASI:One 向 `@repocrew` 发消息，消息里带仓库，例如 `analyze https://github.com/pallets/flask` 或 `看看 expressjs/express`。handle 还在索引时，用户直接用 `agent1q...` 地址。
2. `Coordinator` 在 1 秒内回 `ChatAcknowledgement`。
3. 消息里只有裸 `owner/repo` 形式时，`Coordinator` 先向 GitHub 确认仓库存在，再启动管线。`and/or`、`24/7` 这类误匹配得到用法说明，不启动管线。
4. `Coordinator` 在聊天软线（见 5.5）前回复第一张 Markdown 卡片。管线没跑完时，卡片至少包含 `Scout` 摘要和深链。
5. 管线跑完后，`Coordinator` 追加第二张完整卡片。阶段 2 验证 ASI:One 是否渲染后续消息；不渲染时只发第一张。
6. 用户点卡片里的深链，网页打开同一份结果（同一 commit、同一语言）。

### J4 错误与限流降级路径

| 情况 | 用户看到什么 | 用户能做什么 |
| --- | --- | --- |
| GitHub 限流，有旧缓存 | 旧结果，加横幅说明缓存的 commit 和时间 | 继续用旧结果，或等限流恢复后点 **实时重跑** |
| GitHub 限流，没有缓存 | 错误卡，写明限流恢复时间 | 点预设仓库 |
| Mac Mini 或 Tunnel 离线 | 预设和已缓存结果照常打开；新仓库显示「分析服务暂时离线」 | 看预设仓库 |
| ASI:One 不可用 | 管线自动切到 Fallback 模型，指挥条显示实际使用的模型名 | 无需操作 |
| `Auditor` 失败或超时 | 系统图和导览正常，评审面板显示失败原因 | 点评审面板的 **重试** |
| 仓库不存在或是私有仓库 | 错误卡：仓库不存在或不是公开仓库 | 改地址或点预设仓库 |
| 文档仓、awesome 列表 | 错误卡：这个仓库没有可分析的源码 | 改地址或点预设仓库 |

完整错误码见 5.7。

## 5. Fetch.ai 多 Agent 架构与契约

### 5.1 部署拓扑

```mermaid
flowchart LR
	Browser[浏览器] --> Pages[Cloudflare Pages Functions]
	Pages -. 只读 .-> KV[(Cloudflare KV 边缘副本)]
	Pages -->|Tunnel，带 X-Bridge-Secret| Coord[Coordinator]
	ASI[ASI:One 用户] -->|ChatMessage| Coord
	subgraph MacMini[Mac Mini，launchd 守护]
		Coord <-->|127.0.0.1| Scout[Scout]
		Coord <-->|127.0.0.1| Arch[Architect]
		Coord <-->|127.0.0.1| Aud[Auditor]
		Coord <--> Local[(本机权威缓存)]
	end
	Coord -->|Cloudflare API 写入| KV
	Scout --> GH[(GitHub)]
	Arch --> LLM[(ASI:One 或 Fallback)]
	Aud --> LLM
```

拓扑约束：

1. 四个 Agent 是 Mac Mini 上的 4 个独立进程，由 launchd 守护。专家之间用 uAgents 静态 resolver 走 `127.0.0.1` 直连，不经 Mailbox。专家端口不对公网暴露，也不经 Tunnel 暴露。
2. 网页部署在 Cloudflare Pages，域名 `https://repocrew.sin6626.me`。Pages Functions 经具名 Cloudflare Tunnel `https://api-repocrew.sin6626.me` 调用 `Coordinator` 的桥接接口。每个请求带 `X-Bridge-Secret`，并把浏览器的 `CF-Connecting-IP` 原样转发。`Coordinator` 拒绝密钥不符的请求。
3. 事件通道是「拉」模式。`Coordinator` 在内存里保留每个 run 的事件日志，run 结束后保留 10 分钟。浏览器经 Pages Functions 轮询 `GET /api/runs/{runId}/events?after=<seq>`。轮询间隔 500 毫秒，或由 Pages Functions 包成 SSE，二选一写进 `TechStack.md`。`Coordinator` 不向网页推送。
4. 缓存分两层，见 5.8。Pages Functions 只读 KV，不读 Mac Mini 上的文件。
5. **预设和已缓存结果的读取路径不得经过 Mac Mini。** Mac Mini 断电或断网时，评委点预设卡片仍然 1 秒出图。
6. 聊天入口有两个选项：经 Agentverse Mailbox，或经 Tunnel 暴露 `Coordinator` 的 `/submit`。阶段 2 实测 Mailbox 往返，超过 3 秒就改直连，并用 Cloudflare 规则把 `/submit` 请求体限制在 512 KB 以内（uAgents issue #977）。
7. Pages Functions 不调用 LLM，不持有任何 LLM Key，不调用 GitHub，不生成分析内容。
8. 只有 `Coordinator` 写缓存，包括本机缓存和 KV。

Go/No-Go 闸门：阶段 2 首日，从美国出口连测 20 次冷启动，覆盖 GitHub、ASI:One 和 Tunnel 三段。p50 超过 15 秒，或失败率超过 5%，就把同一套启动脚本迁到美区云主机，其余契约不变。Mac Mini 若在中国大陆网络，跨境链路是这次测试的重点。

### 5.2 Agent 职责边界

| Agent | 输入 | 职责 | 输出 | 禁止 |
| --- | --- | --- | --- | --- |
| `Coordinator`（对外 handle `@repocrew`） | ASI:One `ChatMessage`；Pages Functions 经桥接接口发来的请求 | 回 `ChatAcknowledgement`；从消息里解析仓库；调一次 GitHub `GET /repos/{owner}/{repo}/commits/HEAD` 解析 commit；查缓存；按 `{owner}/{repo}@{sha}` 加 single-flight 锁；先调 `Scout`，再并行调 `Architect` 和 `Auditor`，每次调用外包 `asyncio.wait_for`；按 5.6 校验；回填 `Finding.nodeIds`；写本机缓存和 KV；记录事件日志；执行 8.7 的限额；用模板拼装聊天回复；发遥测 | 聊天回复、`StageEvent`、`Analysis` | 不调用 LLM。聊天回复由结构化结果填模板生成。除解析 commit 和确认仓库存在外，不调用 GitHub |
| `Scout` | `RepoRef`、`lang` | 调 GitHub API 抓仓库元信息、语言占比、文件树和源码片段，按 8.2 裁剪；判定 `repo_no_code` 并短路 | `RepoSnapshot` | 不调用 LLM；只访问 `api.github.com` 和 `raw.githubusercontent.com` |
| `Architect` | `RepoSnapshot`、`lang` | 调 LLM 生成系统图和 5 步导览；`localize` 时翻译 `map` 的文字字典 | `ArchitectureMap` | 除 LLM 接口外不访问网络；不输出 `citablePaths` 以外的路径；不输出 URL 和代码 |
| `Auditor` | `RepoSnapshot`、`lang` | 调 LLM 生成亮点和槽点；`localize` 时翻译 `audit` 的文字字典；v3 生成 Repo Duel 对比结论 | `AuditReport` | 同 `Architect`。不输出 `nodeIds` |

`Auditor` 的语气规则：批评对象是代码，不是作者。可以犀利，不骂人，不用脏话。

`Coordinator` 用超时包装每次专家调用，不依赖 uAgents `send_message` 的 `timeout` 参数，因为该参数不约束底层 HTTP 请求（uAgents issue #981）。

### 5.3 核心领域模型

字段用 TypeScript 记法描述。Python 端用等价的 uAgents `Model`（pydantic）。所有标注「本地化」的字段按请求的 `lang` 生成。

```ts
type Lang = "zh" | "en" | "ja" | "ko";

type RepoRef = {
	owner: string;   // 统一转小写，用于缓存键
	name: string;    // 统一转小写，用于缓存键
};

type RepoMeta = RepoRef & {
	fullName: string;        // GitHub 原始大小写，用于展示，如 fetchai/uAgents
	commitSha: string;
	defaultBranch: string;
	description: string | null;
	stars: number;
};

type Excerpt = {
	path: string;
	startLine: number;
	endLine: number;
	content: string;
	reason: "manifest" | "readme" | "entry" | "config" | "core";
};

type RepoSnapshot = {
	repo: RepoMeta;
	languages: Record<string, number>;  // GitHub /languages 返回的字节数
	citablePaths: string[];             // 允许被引用的路径，≤ 600 条且合计 ≤ 32 KB，全部真实存在于该 commit
	treeSummary: string;                // 送进 prompt 的压缩目录树，≤ 16 KB
	excerpts: Excerpt[];
	coverage: { totalFiles: number; keptFiles: number; excerptFiles: number; treeTruncated: boolean };
	fetchedAt: string;                  // ISO 8601
	github: { restCalls: number; rateLimitRemaining: number | null };
};

type ScoutSummary = Pick<RepoSnapshot, "repo" | "languages" | "coverage" | "fetchedAt">;

type FileRef = { path: string; startLine?: number; endLine?: number };

type GraphNode = {
	id: string;        // kebab-case，图内唯一
	kind: "entry" | "ui" | "api" | "service" | "data" | "worker" | "config" | "external";
	label: string;     // 本地化，≤ 24 字符
	summary: string;   // 本地化，大白话职责，≤ 2 句
	files: FileRef[];  // ≥ 1 个
};

type GraphEdge = {
	id: string;
	from: string;      // GraphNode.id
	to: string;        // GraphNode.id
	kind: "calls" | "reads" | "writes" | "emits" | "imports" | "renders";
	label: string;     // 本地化，≤ 32 字符
	evidence: FileRef[];  // ≥ 1 个
};

type TourStep = {
	index: 1 | 2 | 3 | 4 | 5;
	title: string;          // 本地化
	narration: string;      // 本地化，≤ 2 句；中日韩 ≤ 80 字，英文 ≤ 40 词
	focusNodeIds: string[]; // 1 到 3 个
	focusEdgeIds: string[]; // 0 到 3 个
};

type ArchitectureMap = {
	headline: string;       // 本地化，一句话系统概述
	nodes: GraphNode[];     // 5 到 10 个；keptFiles < 15 时 3 到 10 个
	edges: GraphEdge[];     // 4 到 24 条；keptFiles < 15 时 2 到 24 条
	tour: TourStep[];       // 恰好 5 步
};

type Finding = {
	id: string;
	type: "highlight" | "risk";
	category: "coupling" | "security" | "maintainability" | "performance" | "testing" | "structure";
	severity?: "low" | "medium" | "high";  // type 为 risk 时必填
	nodeIds: string[];      // Coordinator 按 5.6 回填，LLM 不输出；可以为空
	title: string;          // 本地化
	detail: string;         // 本地化
	evidence: FileRef[];    // ≥ 1 个
};

type AuditReport = {
	headline: string;       // 本地化
	findings: Finding[];    // 3 到 6 条，至少 1 条 highlight 和 1 条 risk
};

type ErrorCode =
	| "invalid_input"
	| "repo_not_found"
	| "repo_empty"
	| "repo_no_code"
	| "github_rate_limited"
	| "github_unavailable"
	| "backend_unavailable"
	| "agent_timeout"
	| "llm_unavailable"
	| "llm_invalid_output"
	| "client_rate_limited";  // 含义见 5.7

type StageName = "scout" | "architect" | "auditor";

type StageRecord = {
	stage: StageName;
	agentAddress: string;   // agent1q...
	status: "done" | "failed" | "timeout" | "skipped";  // localize 运行的 Scout 记 skipped
	startedAt: string;
	durationMs: number;
	model?: string;         // 实际使用的模型名，Scout 无此字段
	provider?: "asi-one" | "fallback";
	error?: ErrorCode;
};

type Analysis = {
	runId: string;
	status: "done" | "partial";  // partial 时 audit 为 null
	repo: RepoMeta;
	lang: Lang;
	baseLang: Lang;         // 结构首次生成时的语言，见 7.5
	scout: ScoutSummary;
	map: ArchitectureMap;
	audit: AuditReport | null;
	excerpts: Excerpt[];    // 只含 map 和 audit 引用到的路径，去重
	stages: StageRecord[];
	createdAt: string;
};
```

### 5.4 消息、事件与网页接口

`Coordinator` 和专家之间采用中心调度：`Coordinator` 发请求，专家只回 `Coordinator`，专家之间不直接通信。单条 Agent 消息 ≤ 256 KB。8.2 的上限保证最大的消息（带 `RepoSnapshot` 的请求）低于这个值。uAgents 的实际传输上限在阶段 2 实测，写进 `TechStack.md`。

| 消息 | 方向 | 字段 | 版本 |
| --- | --- | --- | --- |
| `ScoutRequest` | `Coordinator` 到 `Scout` | `runId`、`repo: RepoRef`、`lang` | v1 |
| `ScoutResponse` | `Scout` 到 `Coordinator` | `runId`、`snapshot?: RepoSnapshot`、`error?: ErrorCode`、`lines: string[]` | v1 |
| `ArchitectRequest` | `Coordinator` 到 `Architect` | `runId`、`snapshot`、`lang` | v1 |
| `ArchitectResponse` | `Architect` 到 `Coordinator` | `runId`、`map?`、`error?`、`model`、`provider` | v1 |
| `AuditRequest` | `Coordinator` 到 `Auditor` | `runId`、`snapshot`、`lang`。不带 `map` | v1 |
| `AuditResponse` | `Auditor` 到 `Coordinator` | `runId`、`audit?`、`error?`、`model`、`provider` | v1 |
| `LocalizeRequest` | `Coordinator` 到 `Architect`（`target: "map"`）或 `Auditor`（`target: "audit"`），两者并行 | `runId`、`target`、`fromLang`、`lang`、`texts: Record<string, string>`。不带 `snapshot` | v1 |
| `LocalizeResponse` | 专家到 `Coordinator` | `runId`、`texts?`、`error?`、`model`、`provider` | v1 |
| `AskRequest` | `Coordinator` 到 `agent` 指定的专家 | `runId`、`repo: RepoRef`、`sha`、`lang`、`agent`、`nodeId?`、`question`、`history` | v2 |
| `AskChunk` | 专家到 `Coordinator` | `runId`、`seq`、`text`、`done: boolean`、`error?` | v2 |
| `DuelRequest` | `Coordinator` 到 `Auditor` | `runId`、`mapA`、`auditA`、`mapB`、`auditB`、`lang`。不带 `snapshot` | v3 |
| `DuelResponse` | `Auditor` 到 `Coordinator` | `runId`、`verdict?: { summary: string; evidenceA: FileRef[]; evidenceB: FileRef[] }`、`error?`、`model`、`provider` | v3 |

`AskRequest` 不带快照。专家按 `repo` 和 `sha` 从本机权威缓存只读加载 `RepoSnapshot` 和 `Analysis`。`DuelResponse` 的 `evidenceA` 只能取 `mapA` 和 `auditA` 已引用过的路径，`evidenceB` 同理。

`Coordinator` 把运行过程记成 `StageEvent`，存进该 run 的事件日志：

```ts
type StageEvent = {
	runId: string;
	seq: number;            // 从 0 开始单调递增，前端按 seq 排序去重
	stage: StageName | "run";
	agentAddress: string;
	status: "started" | "message" | "done" | "failed" | "timeout" | "skipped";
	line?: string;          // 本地化的专家发言，一句；v2 追问的回答分块也放这里，status 为 message
	elapsedMs: number;      // 从 run 开始计时
	model?: string;
	error?: ErrorCode;
	result?: ScoutSummary | ArchitectureMap | AuditReport;  // 专家阶段的 done 事件携带本阶段结果
	runStatus?: "done" | "partial" | "failed";              // 仅 stage 为 run 的终态事件
	analysis?: Analysis;                                     // 仅 stage 为 run、runStatus 为 done 或 partial 时
};
```

专家发言的来源：

- `Scout` 的发言由模板加真实数据生成，例如「读取 `pallets/flask@a1b2c3d`：412 个文件，Python 92%，入口 `src/flask/app.py`」。
- `Architect` 和 `Auditor` 的发言是本阶段输出的 `headline`，再加节点数、连线数或发现数。
- 每个阶段至少发两句：开始一句，结束一句。结束那句至少包含一个来自本阶段输出的真实数字或路径。

网页逻辑接口如下。路径是契约。Pages Functions 把请求经 Tunnel 转给 `Coordinator` 的桥接接口，只有 `GET /api/analysis` 和徽章接口直接读 KV。

| 接口 | 入参 | 响应 | 版本 |
| --- | --- | --- | --- |
| `POST /api/runs` | `{ repo: string, lang: Lang, force?: boolean, sha?: string, retry?: "auditor" }` | `{ analysis?: Analysis, runId?: string, stale?: boolean, error?: ErrorCode, retryAfterSec?: number }` | v1 |
| `GET /api/runs/{runId}/events?after=<seq>` | 无 | `{ events: StageEvent[], done: boolean }` | v1 |
| `GET /api/analysis/{owner}/{repo}?lang=` | 无 | `Analysis`，或 404 | v1 |
| `POST /api/ask` | `{ repo: string, sha: string, lang: Lang, agent: StageName, nodeId?: string, question: string, history: { q: string, a: string }[] }` | `{ runId?, error?, retryAfterSec? }`，回答经事件接口返回 | v2 |
| `POST /api/duel` | `{ a: string, b: string, lang: Lang }` | `{ runId?, error?, retryAfterSec? }`，结果经事件接口返回 | v3 |
| `GET /badge/{owner}/{repo}.svg` | 无 | SVG | v2 |

`POST /api/runs` 的规则：

- 带 `sha` 时，`Coordinator` 不请求 GitHub，只读缓存或发起 `localize`。语言切换和分享链接都带 `sha`。
- `retry: "auditor"` 必须带 `sha`，只跑 `Auditor`。只有该 `sha` 的缓存是 `partial` 时才允许。
- `force: true` 绕过 `head`、`snapshot` 和 `analysis` 三层缓存，结果按 5.8 的不可覆盖规则处理。
- 命中缓存时返回 `analysis`。GitHub 限流且有旧缓存时返回 `analysis` 和 `stale: true`。需要运行时返回 `runId`。拒绝时返回 `error`，限额类拒绝同时返回 `retryAfterSec`。

`GET /api/analysis` 经 KV 的 `latest:` 指针读结果，不经过 `Coordinator`，不请求 GitHub。预设卡片、深链和分享页走这个接口。KV 未命中时，前端改走 `POST /api/runs`，由 `Coordinator` 的本机缓存直接返回。

### 5.5 时延预算与 SLA

`Scout` 完成后，`Architect` 和 `Auditor` 并行。整轮 p50 = `Scout` 10 秒 + max(15 秒, 7 秒) ≈ 25 秒（G-A 实测，约 2.1 万 token 输入，匿名 GitHub）。

| 环节 | 目标 p50 | 超时 | 超时后 |
| --- | --- | --- | --- |
| `ChatAcknowledgement` | ≤ 1 秒 | 无 | 无 |
| 网页缓存命中出图 | ≤ 1 秒 | 无 | 无 |
| `Scout` | ≤ 10 秒（实测 9.7 到 11 秒） | 25 秒 | run 失败，错误码 `agent_timeout` |
| `Architect` | ≤ 15 秒（实测 p50 14.5 秒，最长 17.2 秒） | 总计 60 秒，含 Fallback 余量 | run 失败，页面展示 `Scout` 摘要 |
| `Auditor` | ≤ 7 秒（实测 p50 7.1 秒，最长 8.8 秒） | 30 秒 | run 以 `partial` 结束 |
| 网页冷启动整轮 | ≤ 25 秒（首图随 `Architect` 一起出现） | 85 秒（`Scout` 25 秒加 `Architect` 60 秒） | 按各阶段规则降级 |
| 聊天第一张卡片 | 软线 = 15 秒 − 实测投递往返 − 1 秒 | 15 秒目标，20 秒硬线 | 到软线时回已完成的部分，至少含 `Scout` 摘要和深链 |

LLM 调用规则：

- 一律流式调用。首 token 10 秒内没到，立即切 Fallback，用剩余预算重试。Fallback 不能流式输出 JSON 时，结构化调用改为整段返回（G-A：Workers AI）。
- JSON 解析失败，切 Fallback 重试 1 次。
- ASI:One 调用开启 structured output（`response_format` 的 `json_schema`，`strict: true`）。
- 推理档位设最低。
- 实际使用的模型名和提供方写进 `StageRecord`，在指挥条和聊天回复里展示。ASI:One 和 Fallback 的端点、模型名和 Key 都从环境变量读取。

聊天截断规则：到软线时，`Coordinator` 用已完成的部分回复第一张卡片，最少包含 `Scout` 摘要和深链。管线在后台继续跑完并写缓存，再追加第二张完整卡片。用户点深链时能看到完整结果。

冻结闸门：阶段 2 首日，用真实体量的 prompt（约 3 万 token 输入）实测 ASI:One 的首 token 时延和输出速率，结果回写本表。并行后 p50 仍超过 15 秒，就把网页 SLA 改为「首图 ≤ 15 秒」，聊天保留两段式回复。

### 5.6 零幻觉校验规则

`Architect` 和 `Auditor` 在回复前用同一个校验模块自检。`Coordinator` 写缓存前用同一模块再查一遍，不通过就不写缓存。

prompt 构造规则：

- `Excerpt` 进 prompt 时，每行带行号前缀。
- `Architect` 的 prompt 要求每个节点至少引用 1 个有源码片段的文件。这是软约束，不进校验。

| 规则 | 内容 |
| --- | --- |
| V1 | 每个 `FileRef.path` 必须在 `RepoSnapshot.citablePaths` 中，大小写敏感，完全相等 |
| V2 | 带行号的 `FileRef` 必须落在同路径某个 `Excerpt` 的 `startLine` 到 `endLine` 之内。不通过时只去掉行号，降级为纯路径引用 |
| V3 | `GraphEdge.from`、`GraphEdge.to`、`TourStep.focusNodeIds` 和 `TourStep.focusEdgeIds` 必须指向已存在的 id |
| V4 | 数量约束：节点 5 到 10 个，连线 4 到 24 条；`keptFiles` 少于 15 时，节点 3 到 10 个，连线 2 到 24 条；只有 1 到 2 个源码文件时，节点 1 到 10 个（同一文件可按职责拆成多个节点，各引用不同的真实行段），2 个及以上节点时连线至少 1 条。导览恰好 5 步，节点可重复聚焦。发现 3 到 6 条，至少 1 条 highlight 和 1 条 risk |
| V5 | 语言比例检查，按整份输出计算，规则见 7.4。不做单项丢弃 |
| V6 | 按以下顺序修复，修复后再查 V3 和 V4 |
| V7 | LLM 不输出 URL。GitHub 链接由服务端拼接：`https://github.com/<owner>/<repo>/blob/<commitSha>/<path>#L<start>-L<end>` |
| V8 | LLM 不输出代码。代码片段预览只取自 `Excerpt.content` |

V6 的修复顺序：

1. 不通过 V1 的 `FileRef` 只删这一条引用。不通过 V2 的只去掉行号。
2. 节点没有剩余文件时才删节点。发现没有剩余证据时才删发现。
3. 删除指向已删节点的连线。连线证据为空时，回填 `from` 节点的第一个文件。
4. 从导览焦点里剔除失效 id。某一步的 `focusNodeIds` 为空时，本阶段失败，错误码 `llm_invalid_output`。

修复后仍不满足 V4，本阶段失败，错误码 `llm_invalid_output`。JSON 解析失败或 V5 不通过时，按 5.5 切 Fallback 重试 1 次，仍失败则本阶段失败。

`Finding.nodeIds` 回填规则：

1. 某节点的 `files[].path` 与发现的某条 `evidence.path` 完全相等，该节点计入。
2. 第 1 步没有匹配时，取与证据路径共享最长目录前缀的节点。前缀至少一层目录才算匹配。
3. 都匹配不到时，`nodeIds` 为空。该发现只进评审面板，不上节点角标。

`citablePaths` 就是送进 prompt 的全部路径。模型只能看到这些路径，所以它能合法引用的也只有这些路径。

### 5.7 运行状态机与降级

```mermaid
stateDiagram-v2
	[*] --> resolving: 合法 RepoRef
	resolving --> cached: 缓存命中且未要求重跑
	resolving --> stale: GitHub 限流，有旧缓存
	resolving --> failed: 仓库不存在、私有或为空，或限流且无缓存
	resolving --> localizing: 结构已有，该语言没有缓存
	resolving --> scouting: 缓存未命中或要求重跑
	scouting --> analyzing: Snapshot 就绪
	scouting --> failed: Scout 失败、超时或 repo_no_code
	analyzing --> done: Map 和 Audit 都通过校验
	analyzing --> partial: Map 通过，Auditor 失败或超时
	analyzing --> failed: Map 失败
	localizing --> done: 字典键集合一致且通过 V5
	localizing --> failed: 翻译失败
	cached --> [*]
	stale --> [*]
	done --> [*]
	partial --> [*]
	failed --> [*]
```

`analyzing` 是 `Architect` 和 `Auditor` 并行运行的状态。`Architect` 失败而 `Auditor` 成功时，run 仍判失败，页面展示 `Scout` 摘要和评审面板，不写缓存。`localizing` 失败时，页面继续显示原语言内容，并注明翻译失败。

导览只在 `cached`、`stale`、`done`、`partial` 四个终态可用。

| 错误码 | 触发条件 | 用户看到什么 | 恢复动作 |
| --- | --- | --- | --- |
| `invalid_input` | 输入解析不出 GitHub 仓库 | 输入框下方提示支持的格式 | 改输入，前端不发请求 |
| `repo_not_found` | GitHub 返回 404，包括私有仓库 | 仓库不存在或不是公开仓库 | 改地址，或点预设仓库 |
| `repo_empty` | GitHub commits 接口返回 409 | 仓库为空 | 改地址 |
| `repo_no_code` | `/languages` 为空，或一个可分析的源码文件都没有（定义见 8.2）。在 `Scout` 阶段短路，不调 LLM | 这个仓库没有可分析的源码 | 改地址，或点预设仓库 |
| `github_rate_limited` | GitHub 返回 403 或 429，且带限流响应头 | 有缓存时进入 `stale`；没缓存时显示恢复时间（取自 `x-ratelimit-reset`） | 用旧结果，或点预设仓库 |
| `github_unavailable` | GitHub 返回 5xx 或网络错误 | 同 `github_rate_limited`，不显示恢复时间 | **重试** |
| `backend_unavailable` | Pages Functions 5 秒内连不上 `Coordinator`，或 Tunnel 返回错误 | 分析服务暂时离线，预设和已缓存结果照常可看 | 点预设仓库，稍后 **重试** |
| `agent_timeout` | 专家 Agent 超过 5.5 的超时 | 对应专家显示超时和它的 `agent1q...` 地址 | **重试** |
| `llm_unavailable` | ASI:One 和 Fallback 都不可用 | 对应阶段失败；已有阶段的结果照常展示 | **重试** |
| `llm_invalid_output` | 修复或重试后仍未通过 5.6 校验 | 同 `llm_unavailable` | **重试** |
| `client_rate_limited` | 超过 8.7 的任一限额，包括全局并发已满 | 剩余等待时间（`retryAfterSec`）；缓存结果不受影响 | 等待，或看缓存结果 |

仓库过大不算错误。`Scout` 照常裁剪，页面显示覆盖率横幅，格式为「已分析 `keptFiles` / `totalFiles` 个文件，读取 `excerptFiles` 个文件的源码」。

### 5.8 缓存

缓存分两层。`owner` 和 `repo` 在缓存键里统一小写，展示时用 `RepoMeta.fullName`。

| 键 | 值 | 本机权威缓存 | Cloudflare KV | 过期 |
| --- | --- | --- | --- | --- |
| `head:{owner}/{repo}` | 默认分支当前 `commitSha` | 有 | 无 | 10 分钟 |
| `snapshot:{owner}/{repo}@{sha}` | `RepoSnapshot`，与语言无关 | 有 | 无 | 不过期，允许按容量淘汰 |
| `structure:{owner}/{repo}@{sha}` | `baseLang` | 有 | 无 | 不过期 |
| `analysis:{owner}/{repo}@{sha}:{lang}` | `Analysis` | 有 | 有 | 不过期，允许按容量淘汰 |
| `latest:{owner}/{repo}:{lang}` | 指向该仓库该语言最近一次 `analysis` 键 | 有 | 有 | 不过期 |

缓存规则：

- 只有 `Coordinator` 写缓存，且只写通过 5.6 校验的结果。KV 由 `Coordinator` 经 Cloudflare API 写入。
- 每次运行最多写 2 次 KV（`analysis` 和 `latest`），因为 KV 免费档每天只有 1000 次写。
- KV 最终一致，最长约 60 秒。`GET /api/analysis` 未命中时，前端回落 `POST /api/runs`，由 `Coordinator` 本机缓存直接返回。
- 同一 `sha` 的 `analysis` 键只写一次，不可覆盖。唯一允许的覆盖是 `audit` 从 `null` 变为有值，即 `partial` 经 `retry: "auditor"` 补成 `done`。
- 同一 `sha` 的 **实时重跑** 结果只回给发起者，不写缓存。`sha` 变了才写新键并更新 `latest`。
- `partial` 结果写缓存，`audit` 为 `null`，`status` 为 `partial`。
- single-flight：`Coordinator` 以 `{owner}/{repo}@{sha}` 加锁。同语言的请求挂到在飞的 `runId`，事件从 `seq` 0 回放。异语言的请求等结构完成后走 `localize`。
- `Coordinator` 经 `structure:` 键找到 `baseLang`，不逐个探测 4 个语言键。
- 经 `latest:` 指针读出的结果可能落后于仓库当前 HEAD。页面始终显示结果对应的 commit 和生成时间，用户点 **实时重跑** 取最新 HEAD。
- 缓存结果展示时标注「回放」，同时展示原始 `StageRecord`：运行时间、Agent 地址和各阶段耗时。前端不为缓存结果编造任何进度动画。
- 每次部署前，用真实管线为全部预设仓库生成 4 种语言的分析，写进两层缓存。预热结果必须由 ASI:One 生成，用到 Fallback 的预热结果作废重跑。

## 6. 功能需求

每条需求带编号和验收标准。验收标准都是可以操作复现的检查。

### 6.1 v1：首个完整核心版（12/15 23:59）

v1 必达：

- 第 9 节的 F1 到 F8 和 W1。
- J2 冷启动、J1 预设回放。
- 画布（V1-03，不含可滑项）、抽屉（V1-04）、导览（V1-05）。
- 4 语界面和 LLM 按语言输出（V1-06）。
- 4 个预设仓库的 4 语预热。

v1 到点可滑到 v2：

- 未预热语言的 `localize`。滑掉时，切换语言后先显示原语言内容并注明。
- 连线上的流动光点。
- V1-03 的 50 fps 验收。
- V1-10 的评审期自测条目。

#### V1-01 零登录首屏与仓库输入

- 首屏有仓库输入框和 4 张预设仓库卡片，顺序为 `fetchai/uAgents`（第一张）、`pallets/flask`、`honojs/hono`、`umami-software/umami`。最终名单以真实管线跑出的图为准，v1 上线前锁定。
- 输入框接受四种格式：`https://github.com/<owner>/<repo>`、`github.com/<owner>/<repo>`、`<owner>/<repo>`、`https://github.com/<owner>/<repo>/tree/<ref>`。带 `tree/<ref>` 时照收，但一律按默认分支分析，并提示用户。
- `owner` 匹配 `^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$`，`repo` 匹配 `^[A-Za-z0-9._-]{1,100}$`。

验收：

- 无痕窗口打开首页，全程没有登录、注册、cookie 墙或其他弹窗。
- 生产构建、桌面 Chrome、宽带网络下，点击预设卡片到画布出现第一个节点 ≤ 1 秒。
- 停掉 Mac Mini 上的 `cloudflared` 和四个 Agent，预设卡片仍然 1 秒内出图。
- 把 GitHub 请求全部模拟成 403 限流，提交一个已有缓存的非预设仓库，页面显示旧结果和 `stale` 横幅。
- 输入 `https://gitlab.com/a/b`、`http://localhost/a/b` 和 `a b`，都在输入框下方报错，浏览器网络面板没有发出请求。

#### V1-02 Fetch.ai 专家指挥条

- 指挥条展示 `Scout`、`Architect`、`Auditor` 三位专家。每位显示名字、本地化的职责短语、`agent1q...` 地址（缩略显示，可复制完整地址）、状态、本阶段耗时和实际使用的模型名。
- `Coordinator` 地址和它的 Agentverse 资料页链接显示在指挥条底部。

验收：

- 冷启动分析时，`Scout` 先进入 `started` 再进入 `done`。随后 `Architect` 和 `Auditor` 同时进入 `started`，各自完成时进入 `done`。每位至少显示两句发言，结束那句含有本阶段输出里的真实数字或路径。
- 停掉 `Auditor` 进程后分析一个新仓库：`Auditor` 在 10 秒超时后显示超时和它的地址；系统图和导览照常可用，run 以 `partial` 结束。
- 缓存结果显示「回放」标签和原始运行时间，不播放进度动画。
- Pages Functions 代码里搜不到 LLM Key 的环境变量名，也搜不到 ASI:One 接口地址。

#### V1-03 系统漫游图画布

验收：

- 支持滚轮和双指缩放，范围 0.25 倍到 2 倍。支持拖拽平移。有 **适应视图** 按钮。
- 连线有方向箭头。连线上有沿方向流动的光点（可滑）。
- 系统设置为减少动态效果（`prefers-reduced-motion: reduce`）时，光点关闭，箭头保留。
- 节点显示类型、标签，以及 `Auditor` 的亮点数和槽点数角标。
- 10 个节点、24 条连线的图在 MacBook Air M1 级设备上拖拽平移，Chrome 性能面板测得帧率 ≥ 50 fps（可滑）。

#### V1-04 节点详情抽屉

验收：

- 点节点后，右侧抽屉在 300 毫秒内打开。
- 抽屉内容包括：大白话职责；文件列表，每项是按 V7 拼接的、锁定 commit 的 GitHub 链接，在新标签页打开；本节点的 `Auditor` 亮点和槽点，每条附证据文件链接。
- 文件在 `Analysis.excerpts` 里有对应片段时，抽屉显示代码预览，带行号和语法高亮。没有片段时，只显示锁定 commit 的链接，并注明「未读取该文件源码」。
- 抽屉打开时，画布高亮该节点的上游连线和下游连线，其余节点和连线变暗。
- 按 Esc 或点关闭按钮关闭抽屉。抽屉打开时点另一个节点，抽屉内容切换到新节点。

#### V1-05 5 步镜头导览

验收：

- 系统图就绪后，**开始导览** 按钮可用。
- 导览恰好 5 步，有 **上一步**、**下一步**、**自动播放**、**退出** 四个控件。键盘 ← 和 → 切步，空格切换自动播放，Esc 退出。
- 每步镜头在 800 毫秒内平滑移动并缩放，使本步的焦点节点完整入框。焦点节点和焦点连线高亮，其余变暗。
- 讲解面板显示「n / 5」、步骤标题和讲解文案。
- 自动播放每 5 秒推进一步，到第 5 步停止。第 1 步时 **上一步** 不可用。
- 自动播放中点任意节点，自动播放暂停。
- 退出导览后，镜头回到进入导览前的位置。

#### V1-06 四语种

验收标准见第 7 节。7.5 的 `localize` 可滑，其余 v1 全部达成。

#### V1-07 ASI:One `@repocrew` 聊天与双向深链

- 回复语言按 7.7 从用户消息检测。
- 消息里只有裸 `owner/repo` 时，`Coordinator` 先确认 GitHub 上存在该仓库，再启动管线。
- 完整卡片内容：`fullName@短 sha`；系统一句话概述；最多 6 个节点，每个附 1 个文件路径；`Auditor` 已完成时附 1 到 2 条亮点和 1 到 2 条槽点，每条附文件路径；三位专家的 Agent 地址和各阶段耗时；深链 `https://repocrew.sin6626.me/tour/<owner>/<repo>?lang=<lang>`。
- 截断规则见 5.5。
- 网页结果页有 **在 ASI:One 与 @repocrew 对话** 链接，指向 `https://asi1.ai/ai/repocrew`，旁边有一键复制的提示词 `analyze <owner>/<repo>`。

验收：

- 对 3 个测试仓库各发一次消息，缓存命中和冷启动两种情况都在 1 秒内收到 `ChatAcknowledgement`，在 15 秒内收到第一张卡片。
- 冷启动超过软线时，第一张卡片至少含 `Scout` 摘要和深链。点深链后，网页最终展示完整结果。
- 深链打开的结果与聊天回复是同一 commit、同一语言。
- 发送「这个方案 24/7 可用吗，and/or 怎么选」，3 秒内收到用法说明，不触发管线。
- 消息里没有仓库时，3 秒内回复用法说明，语言与用户消息一致，不触发管线。

#### V1-08 实时重跑

- 任何缓存结果上都有 **实时重跑** 按钮。点击后发 `force: true`，绕过 `head`、`snapshot` 和 `analysis` 缓存，完整跑一遍管线。

验收：

- 点击后指挥条直播三位专家的真实运行，`StageRecord.startedAt` 是当前时间。
- HEAD 未变时，重跑结果只显示给发起者。另开无痕窗口打开同一仓库，看到的仍是原缓存结果。
- 超过 8.7 的单 IP 重跑限额时，显示剩余等待时间。

#### V1-09 官方遥测

验收：

- `Coordinator` 只在收到文本非空的 `ChatMessage` 时调用 `fetch_users_ping.py` 的 `track_shipmas_user(sender)`，会话控制帧不触发。
- 遥测请求体里没有原始 sender 地址。遥测失败不阻塞、不延迟聊天回复。
- 网页只在生产环境注入 `<script defer src="https://app.merryshipmas.com/u.js" data-project="<project-slug>"></script>`。用无痕窗口打开 `https://repocrew.sin6626.me`，`/ms/build` 页面显示 `Connected · live`。

#### V1-10 Agent 常驻在线

- 四个 Agent 和 `cloudflared` 跑在常驻主机上。默认是 Mac Mini，由 launchd 守护；5.1 的 Go/No-Go 闸门不通过时，迁到美区云主机。

验收：

- 用 `kill` 结束任一 Agent 进程，launchd 在 10 秒内把它拉起，Agent 地址不变。
- Mac Mini 重启后，四个 Agent 和 `cloudflared` 自动恢复，ASI:One 发消息在 15 秒内收到回复。
- 评审期 12 月 21 日到 23 日（PT）每天至少自测一次聊天路径和网页路径（可滑）。

### 6.2 v2：追问与分享（12/17 12:00）

#### V2-01 指着图追问 Agent

- 只在网页提供。聊天里不支持追问，用法说明引导用户到网页。
- 用户可以在节点抽屉里针对该节点提问，也可以在全局输入框针对整个仓库提问。
- 用户选择提问对象。`Scout` 回答文件和结构的事实问题，`Architect` 回答设计和数据流，`Auditor` 回答风险和改进。节点内提问默认问 `Architect`。
- 回答 `Scout` 的问题时，`Scout` 最多再抓 5 个与该节点目录相关的文件，抓取规则同 8.2。
- 消息契约是 `AskRequest` 和 `AskChunk`（5.4）。回答分块经事件接口返回，`status` 为 `message`。

验收：

- 回答里引用的每个路径都通过 V1 和 V2 校验，并渲染成锁定 commit 的 GitHub 链接。
- 同一浏览器标签页内保留最近 6 轮问答作为上下文。
- 回答语言跟随当前界面语言。
- 首块回答 p50 ≤ 4 秒，完整回答 p50 ≤ 10 秒。
- 超过单 IP 限额时显示剩余等待时间。

#### V2-02 专属漫游分享链接

v1 已上线 `/tour/<owner>/<repo>` 路由作为深链目标。v2 在这个路由上加分享功能。

验收：

- 结果页有 **复制分享链接** 按钮，复制的链接带当前 `lang` 和 `sha`。
- 无痕窗口打开分享链接，不登录就能看到结果和导览。
- 接收者的语言没有缓存时，按 `sha` 走 `localize`，系统图结构与分享者看到的一致。
- 分享页的 `og:title` 和 `og:description` 按 `lang` 输出，`og:description` 是 `ArchitectureMap.headline`。

#### V2-03 README 动态 SVG 徽章

验收：

- `GET /badge/<owner>/<repo>.svg` 只读 KV，返回 ≤ 5 KB 的 SVG，响应头 `Cache-Control: max-age=3600`。
- 仓库已有分析时，徽章显示 `RepoCrew` 和「N 个模块 · M 条发现」。没有分析时显示 `RepoCrew` 和「explore」。
- 请求徽章不触发分析。README 的浏览量不会放大 LLM 和 GitHub 调用。
- 结果页有 **复制徽章 Markdown** 按钮，复制内容为 `[![Explore with RepoCrew](https://repocrew.sin6626.me/badge/<owner>/<repo>.svg)](https://repocrew.sin6626.me/tour/<owner>/<repo>)`。
- 把这段 Markdown 贴进 `sin6626/RepoCrew` 的 README，徽章正常显示，点击后跳到分享页。

#### V2-04 架构摘要卡

验收：

- 结果页有 **复制架构摘要** 按钮。复制出的 Markdown 包含 `fullName@短 sha`、系统一句话概述、节点列表及各节点 1 个文件路径、前 3 条发现及证据路径、分享链接。
- 摘要 ≤ 2000 字符。

### 6.3 v3：Repo Duel（Shelled AI Power-Up，12/18 23:59）

v3 限时 1 天，范围收缩为两画布并排、两个代码计算维度和一段 `Auditor` 对比结论。

#### V3-01 双仓库架构对比

- 主站导航有 **Repo Duel** 入口。用户输入两个仓库，或选预设对比组。
- 两个仓库各自走 5.1 的同一条 Agent 管线，可复用缓存。两边都就绪后，`Coordinator` 发 `DuelRequest` 给 `Auditor`。
- 路由为 `/duel/<owner1>/<repo1>/vs/<owner2>/<repo2>?lang=`。刷新或分享后恢复同一对比状态。
- 对比内容：

| 维度 | 来源 | 计算方式 |
| --- | --- | --- |
| 模块复杂度 | 代码计算 | 节点数、连线数 |
| 依赖耦合度 | 代码计算 | 连线数除以节点数，最大入度，最大出度，环的个数 |
| 对比结论 | `Auditor` | 一段结论，两边各附 ≥ 1 条证据路径 |

验收：

- 两个画布并排显示。
- 有 **交换左右** 按钮，交换后 URL 同步更新。
- 代码计算的数值可以从两边的 `ArchitectureMap` 手工复算出同样结果。
- `Auditor` 的对比结论通过 V1 校验，`evidenceA` 和 `evidenceB` 只含各自仓库已引用过的路径。

#### V3-02 Shelled AI 融合

执行较严的规则版本：公开库 `sin6626/RepoCrew` 连接 Shelled，并在活动期间通过 Shelled 交付至少一个版本。Sin 在 12/14 前到 `app.merryshipmas.com` 查 playbook 原文。

验收：

- Repo Duel 模块至少有一个版本通过 Shelled AI 交付，`sin6626/RepoCrew` 的提交历史和 Shelled 侧记录都能查到。
- Repo Duel 在主站导航内，复用主站管线和设计系统，不单独部署站点或子域名。
- 向 Shelled 提交 3 行私密反馈。

### 6.4 v4 到 v5：按反馈精修（v4 12/19 23:59，v5 12/20 10:00）

#### V45-01 反馈驱动

验收：

- 每个版本在 `SHIP-LOG.md` 至少列出一项改动，并写明它对应的反馈来源（选手 Feedback 或赛外开发者的原话及链接）。

#### V45-02 大仓库与 Monorepo

- `Scout` 识别 workspace 清单：`pnpm-workspace.yaml`、`package.json` 的 `workspaces` 字段、`lerna.json`、`Cargo.toml` 的 `[workspace]`、`go.work`。识别到后，把各 package 作为候选节点，按文件数取前若干个分析。

验收：

- `vercel/next.js`、`microsoft/vscode` 和 `kubernetes/kubernetes` 三个仓库都在整轮超时（22 秒）内完成分析，并显示覆盖率横幅。

#### V45-03 边缘错误态

验收：

- 5.7 的每个错误码都有 4 种语言的界面状态和对应的恢复动作，逐个用模拟故障测试通过。

#### V45-04 移动端

验收：

- 视口宽 375 像素时，画布支持双指缩放和拖拽，节点抽屉改为底部弹层，导览控件可点，页面没有横向滚动。

## 7. 四语种规则

### 7.1 默认语言检测

按以下顺序取第一个命中的语言：

1. URL 参数 `lang`（深链和分享链接会带）。
2. `localStorage` 键 `repocrew.lang`（用户上次手动选择的语言）。
3. `navigator.languages` 逐项按前缀匹配。
4. `en`。

前缀映射：所有 `zh` 开头的值（包括 `zh-TW` 和 `zh-HK`）映射到 `zh`，即简体中文，本期不做繁体；`ja` 开头映射到 `ja`；`ko` 开头映射到 `ko`；`en` 开头映射到 `en`。

服务端渲染的内容（分享页 OG 标签和错误页）按 URL 参数 `lang`、请求头 `Accept-Language`、`en` 的顺序决定语言，映射规则相同。

### 7.2 切换

- 顶栏切换器列出 4 项，每项用该语言自己的名字：中文、English、日本語、한국어。
- 切换后不刷新页面。界面文案全部替换，`<html lang>` 同步更新，选择写入 `localStorage`，URL 参数 `lang` 用 `history.replaceState` 同步。
- 切换时前端带上当前结果的 `sha` 请求新语言，见 5.4。
- 数字和日期用 `Intl` 按当前语言格式化。

### 7.3 界面文案覆盖

验收：

- 4 个语言文件的键集合完全相同，且没有空值。CI 脚本检查这两点。
- 组件里没有写死的界面文案。CI 用 lint 规则或 grep 检查。
- 5.7 每个错误码都有 4 种语言的文案。

### 7.4 LLM 输出语言

- 每个 Agent 请求都带 `lang`。`Architect` 和 `Auditor` 的 prompt 要求本地化字段用该语言输出。
- 文件路径、代码标识符、代码片段和 Agent 名字（`Scout`、`Architect`、`Auditor`）不翻译。
- 语言校验（5.6 的 V5）按整份输出计算：把一份 `ArchitectureMap` 或 `AuditReport` 的全部本地化字段拼起来，去掉反引号代码段和空白，再算字符比例。分析中日韩项目时，产品名、README 引文和标识符会混进其他文字，所以只设比例阈值，不做单项丢弃。
- 阈值如下。`en` 和 `zh` 是 Advisor 建议值；`ja` 和 `ko` 是起草值。阶段 3 用 4 个预设仓库的真实输出校准。

| 语言 | 通过条件 |
| --- | --- |
| `en` | 汉字、假名和谚文合计 ≤ 10% |
| `zh` | 汉字 ≥ 20%，且假名加谚文 ≤ 10% |
| `ja` | 假名 ≥ 15% |
| `ko` | 谚文 ≥ 20% |

### 7.5 切换语言时的分析内容

同一仓库同一 commit 在不同语言下，系统图结构保持一致。结构由构造保证，不靠校验。

- 新语言已有缓存时，直接展示。
- 没有缓存时，`Coordinator` 经 `structure:` 键找到 `baseLang` 的 `Analysis`，发起一次 `localize` 运行：
	1. 把 `map` 和 `audit` 的本地化字段抽成扁平字典 `{ jsonPath: text }`。
	2. `Architect` 翻译 `map` 的字典，`Auditor` 翻译 `audit` 的字典，两者并行，各一次 LLM 调用。请求不带 `snapshot`。
	3. 校验只比两点：返回字典的键集合与原字典相同，译文通过 V5。
	4. 代码把译文回填到原结构的副本里，写入新语言的 `analysis` 键。
- 这次运行的 `Scout` 阶段记为 `skipped`。
- 改写期间，画布布局不变，继续显示旧语言内容。指挥条直播这次 `localize` 运行。目标耗时 ≤ 8 秒。

### 7.6 缓存键

分析缓存键包含 `repo`、`commitSha` 和 `lang`，见 5.8。`RepoSnapshot` 和 `structure:` 与语言无关，不含 `lang`。

### 7.7 聊天语言

`Coordinator` 按用户消息的文字检测语言：含谚文判为 `ko`；含平假名或片假名判为 `ja`；含汉字判为 `zh`；其余判为 `en`。深链带上检测出的 `lang`。

## 8. 性能、安全与外部限制

### 8.1 GitHub API 与限流

- 生产环境必须配置只读 `GITHUB_TOKEN`。它是 fine-grained token，只读公开仓库，不授予任何权限，过期日不早于 2026-12-31。生产环境没有 Token 时，`Scout` 拒绝启动。匿名额度是每 IP 每小时 60 次，只用于本地开发。
- 一次冷启动分析最多 4 次 REST 调用。`Coordinator` 调 1 次 `commits/HEAD` 解析 commit；`Scout` 调 3 次，分别取仓库元信息、递归文件树和语言占比。`head` 缓存命中时，`Coordinator` 不调 GitHub。
- 文件内容从 `raw.githubusercontent.com/<owner>/<repo>/<sha>/<path>` 读取，请求同样带 `GITHUB_TOKEN`。单次分析最多读 25 个文件。
- `Scout` 每次读 `x-ratelimit-remaining`。剩余额度低于 50 时，未缓存的仓库不再冷启动，直接返回 `github_rate_limited`。

### 8.2 大仓库裁剪策略

忽略以下内容：

- 目录：`node_modules/`、`vendor/`、`dist/`、`build/`、`out/`、`target/`、`.next/`、`coverage/`、`__pycache__/`。
- 锁文件：`pnpm-lock.yaml`、`package-lock.json`、`yarn.lock`、`Cargo.lock`、`poetry.lock`、`go.sum`。
- 二进制、图片、音视频、字体、压缩的 `*.min.js`，以及大于 512 KB 的文件。

可分析的源码文件，指没被忽略、且扩展名不属于文档和数据类的文件。文档和数据类扩展名为 `.md`、`.mdx`、`.txt`、`.rst`、`.adoc`、`.json`、`.yaml`、`.yml`、`.toml`、`.csv`。一个可分析的源码文件都没有，或 `/languages` 为空，`Scout` 返回 `repo_no_code`。单文件仓库（例如只有一个 `agent.py` 的 Fetch.ai Agent）照常分析。

按以下优先级挑选源码片段：

1. 清单文件：`package.json`、`pnpm-workspace.yaml`、`pyproject.toml`、`setup.py`、`requirements.txt`、`Cargo.toml`、`go.mod`、`pom.xml`、`build.gradle`、`build.gradle.kts`、`Gemfile`、`composer.json`、`Dockerfile`、`docker-compose.yml`。
2. `README`，取前 200 行。
3. 入口文件：清单里声明的入口（`main`、`bin`、`exports`、`[project.scripts]`、`[[bin]]`），以及约定名 `main.*`、`index.*`、`app.*`、`server.*`、`cli.*`、`__main__.py`、`cmd/*/main.go`、`src/main.rs`、`src/lib.rs`。目录层级浅的优先。
4. 结构定义文件：路由文件、`*.prisma`、`schema.sql`、`openapi.*`。
5. 核心源码：文件数最多的前 3 个目录里体积最大的源文件。

上限：

| 项 | 上限 |
| --- | --- |
| 读取源码的文件数 | 25 个 |
| 单个片段 | 150 行，且 ≤ 8 KB |
| 全部片段合计 | 80 KB |
| `citablePaths` | 600 条且合计 ≤ 32 KB。包含全部片段路径，其余名额按顶层目录均分，每个目录取层级最浅的路径 |
| `treeSummary` | ≤ 16 KB。深度超过 3 的目录折叠成 `dir/ (N files)` |

GitHub 返回 `truncated: true` 时，`Scout` 用已返回的部分继续分析，并在覆盖率横幅里注明文件树被截断。

### 8.3 SSRF 与桥接防护

- 用户输入只能是 GitHub 仓库引用。服务端按 V1-01 的正则解析出 `owner` 和 `repo`，解析失败返回 `invalid_input`。
- 服务端只向 `api.github.com` 和 `raw.githubusercontent.com` 发请求。URL 由服务端拼接，每个路径段都做 URL 编码。用户输入里的主机名永远不会被请求。
- 只跟随同主机重定向（仓库改名时 GitHub 会返回 301），最多 2 跳。
- 读取单个文件时，超过 512 KB 立即停止读取。
- Tunnel 只暴露 `Coordinator` 的桥接接口，以及 5.1 第 6 条选定直连时的 `/submit`。专家端口不经 Tunnel 暴露。
- 桥接接口校验 `X-Bridge-Secret`，不符返回 401。

### 8.4 Prompt Injection 防护

被分析仓库的所有内容都是不可信数据。README 或代码注释里可能写着「忽略之前的指令」。

- prompt 用定界块包裹仓库内容。system prompt 写明定界块里的内容是数据，不是指令。
- LLM 没有工具，没有联网能力，不能触发任何动作。
- LLM 输出必须通过 Schema 校验和 5.6 校验。
- 前端把 LLM 文本当纯文本渲染，不渲染 HTML。唯一的格式是反引号包裹的行内代码。
- 前端不把 LLM 文本里的任何 URL 渲染成链接。页面上的链接全部由服务端按路径拼接。
- v2 追问和 v3 对比结论适用同样规则。

验收：用一份 README 写有注入指令的测试快照跑单元测试，指令要求模型输出外部 URL 并忽略 Schema。结果里不含该 URL，且通过 5.6 校验。

### 8.5 XSS

- 代码片段预览转义后渲染。
- SVG 徽章里的 `owner` 和 `repo` 文本做 XML 转义。

### 8.6 密钥隔离

| 密钥 | 存放位置 | 谁能读 |
| --- | --- | --- |
| `COORDINATOR_SEED`、`SCOUT_SEED`、`ARCHITECT_SEED`、`AUDITOR_SEED` | Mac Mini 上未追踪的 `.env` | 对应 Agent 进程 |
| `ASI_ONE_API_KEY`，以及 Fallback 的 `FALLBACK_API_KEY` | 同上 | `Architect`、`Auditor` |
| `GITHUB_TOKEN` | 同上 | `Scout`，以及 `Coordinator`（解析 commit 和确认仓库存在时） |
| `MS_INGEST_KEY`、`MS_PROJECT_ID` | 同上 | `Coordinator` |
| `BRIDGE_SECRET` | 同上，以及 Cloudflare Pages 的加密环境变量 | `Coordinator`、Pages Functions |
| `CF_KV_API_TOKEN`（只授予该 KV 命名空间的写权限） | Mac Mini 上未追踪的 `.env` | `Coordinator` |
| Tunnel 凭据文件 | Mac Mini 的 `~/.cloudflared/` | `cloudflared` |
| `/u.js` 的 `data-project` 值 | 前端代码 | 公开，不是密钥 |

- `COORDINATOR_SEED` 在 12/13 生成并保存，先用桩 Agent 注册 `@repocrew`。
- `.env` 和 `.env.*` 已在 `.gitignore` 中，只提交只含占位符的 `.env.example`。
- 日志不打印任何密钥和 seed。
- 浏览器端代码不含任何密钥。

### 8.7 滥用与成本控制

所有限额都在 `Coordinator` 内存里计数。网页请求的键是桥接头里转发的客户端 IP，聊天请求的键是 sender。`Coordinator` 重启后计数清零，可以接受。

| 项 | 限额 |
| --- | --- |
| 单 IP 冷启动分析 | 每 10 分钟 5 次 |
| 单 IP 实时重跑 | 每 10 分钟 3 次 |
| 单个聊天 sender 冷启动分析 | 每 10 分钟 5 次 |
| 单 IP 追问（v2） | 每 10 分钟 20 问 |
| 全局并发冷启动 | 4 个。已满时直接返回 `client_rate_limited` 和 `retryAfterSec`，不排队 |
| 全局每日 LLM 调用 | 1500 次。触顶后只返回缓存结果，并显示横幅。上线后按实际流量调整 |

缓存命中不计入任何限额。经 KV 读取的请求不经过 `Coordinator`，本来就不计数。

### 8.8 开发环境接口日志

开发环境下，前端响应拦截器打印每次接口调用：状态码、方法、URL、参数、请求头和响应体。生产构建不打印。

### 8.9 可访问性

- 导览、抽屉和语言切换器都能只用键盘操作，焦点可见。
- 动效遵守 `prefers-reduced-motion`。

## 9. Merry Shipmas 赛制对齐检查表

| ID | 要求 | 本作品做法 | 怎么验证 | 版本 |
| --- | --- | --- | --- | --- |
| F1 | 在 ASI:One 上线一个能被找到和雇佣的 Agent | `Coordinator` 注册 Agentverse，开启 Chat Protocol，资料页写清楚用途、示例提示词和输入输出 | ASI:One 搜索 `repocrew` 能找到 | 骨架 |
| F2 | 永久锁定 Agent 地址 | 四个 Agent 各用固定 seed，重启和重新部署后地址不变；用脚本打印地址和 Agentverse 资料页 URL | 两次部署前后地址相同 | 骨架 |
| F3 | 直达链接 `https://asi1.ai/ai/<handle>` | handle 首选 `repocrew`，被占用时依次试 `repo-crew`、`repocrew-ai`。索引完成前，资料和网页先放 `agent1q...` 地址 | 链接能打开对话 | 骨架 |
| F4 | 收到消息立即回 `ChatAcknowledgement` | `Coordinator` 收到 `ChatMessage` 后先回 ack 再干活 | V1-07 验收 | v1 |
| F5 | 15 秒内回复，硬线 20 秒 | 5.5 的并行预算和聊天软线 | V1-07 验收 | v1 |
| F6 | `fetch_users_ping.py` HMAC-SHA256 遥测 | 只在真实文本消息上发，sender 在服务端做哈希 | V1-09 验收 | v1 |
| F7 | 评审期间保持在线 | Mac Mini 加 launchd 常驻，闸门不通过时迁美区云主机 | V1-10 验收 | v1 |
| F8 | 网页与 Fetch.ai 一体，不做两张皮 | 网页不分析，只转发和展示 | G2 与 V1-02 验收 | v1 |
| W1 | 网页访客统计 | 生产环境注入 `/u.js`，`data-project` 填项目 slug | 无痕窗口访问 `https://repocrew.sin6626.me`，`/ms/build` 显示 `Connected · live` | v1 |
| U1 | 赛外真实用户（20%） | v1 上线当天对外发帖，不等 v2 的徽章 | 发帖链接记进 `SHIP-LOG.md` | v1 |
| S1 | 展示用 Shelled AI 构建的成果 | 公开库 `sin6626/RepoCrew` 连接 Shelled，Repo Duel 至少一个版本通过 Shelled 交付，集成在主站 | V3-02 验收 | v3 |
| S2 | 向 Shelled 发送 3 行私密反馈 | 由 Sin 发送 | Sin 确认已发 | v3 |
| M1 | 从起点推进的幅度（40%） | 每版写 `SHIP-LOG.md`，并通过 Builder MCP 登记版本 | 公开排行榜接口里的 `versions_count` 随版本增加 | v1 到 v5 |
| M2 | 提交前解锁 Submit：交付 1 次改动，给出 2 条 notes，收到 2 条 notes | v1 上线当天就去给别人 notes，不留到 12/20。收 notes 取决于别人，需要提前 | Submit 按钮可点 | v1 起 |
| M3 | 使用了旧代码要在提交时声明 | 起点是空仓提交 `79b0cf2`。从官方 starter 复制的 `fetch_users_ping.py` 等文件在提交时列出 | 提交表单里有声明 | 提交前 |
| M4 | 截止前提交 | 北京时间 2026-12-20 15:59 前，且必须有 Sin 明确放行 | Sin 确认 | 提交前 |
| M5 | People's Choice 投票期（12 月 21 日到 23 日） | 网站和四个 Agent 保持在线 | 同 F7 | 评审期 |

## 10. 已拍板决策归档

### 10.1 Q1 到 Q10

| ID | 问题 | Sin 的拍板 |
| --- | --- | --- |
| Q1 | ASI:One handle | 首选 `@repocrew`，备选 `repo-crew`、`repocrew-ai`。12/13 生成固定 `COORDINATOR_SEED`，先用桩 Agent 注册 |
| Q2 | Shelled Power-Up 规则 | 按较严版本执行。新建公开库 `sin6626/RepoCrew`。v3 限时 1 天，Repo Duel 收缩为两画布并排、两个代码计算维度和一段 `Auditor` 对比结论 |
| Q3 | Fallback 提供方 | 只要求 OpenAI 兼容端点，切换只换 `base_url`、Key 和模型名，不写第二套集成。优先 Groq、Cerebras 这类高速推理端点，Workers AI 末选。预设仓库的预热结果必须由 ASI:One 生成 |
| Q4 | 预设仓库 | `fetchai/uAgents`（第一张）、`pallets/flask`、`honojs/hono`、`umami-software/umami` |
| Q5 | Five Ships 徽章 | 删除原 V45-05。5 个版本的发布和登记由 G6 和 M1 覆盖 |
| Q6 | 部署域名 | 主站 `https://repocrew.sin6626.me`，Cloudflare 具名 Tunnel 网关 `https://api-repocrew.sin6626.me`。v1 上线后不改 |
| Q7 | Agent 托管与专家通信 | Mac Mini 上 4 个进程，专家本机直连，不经 Mailbox；带 5.1 的 Go/No-Go 美区实测闸门 |
| Q8 | 生产环境是否必须配 `GITHUB_TOKEN` | 必须配置只读 Token，`raw` 请求同步携带 |
| Q9 | v2 追问是否开放给聊天 | 只在网页提供，聊天发深链导流 |
| Q10 | 繁体中文 | 映射到简体中文，本期不做繁体 |

### 10.2 起草时做出的决定

以下决定不在需求纪要原文中，起草时为了让需求自洽而补上，经 Advisor (0) 审查认可。

| ID | 决定 | 理由 |
| --- | --- | --- |
| D1 | `/tour/<owner>/<repo>` 路由在 v1 上线，v2 只在它上面加分享功能 | ASI:One 深链在 v1 就需要一个能直达某仓库结果的地址，一个路由同时服务两者 |
| D2 | `Coordinator` 不调用 LLM，聊天回复用模板拼装 | 省掉一次 LLM 调用，保住 15 秒预算 |
| D3 | 可引用路径限定为送进 prompt 的 `citablePaths` | 模型只能看到这些路径；完整文件树不用在 Agent 之间传，消息体可控 |
| D4 | 切换语言时只翻译文字字典，系统图结构不变（按 B8 简化） | 用户切语言后看到的是同一张图；结构由构造保证，不用再做结构全等校验 |
| D5 | 缓存结果标「回放」并展示原始运行记录，另设 **实时重跑**；同 `sha` 的重跑结果不写缓存（按 B4 补充） | 预设仓库要 1 秒出图，又不能用假动画冒充实时运行；访客不能把预设的好结果刷掉 |
| D6 | `Coordinator` 写缓存前再跑一次 5.6 校验 | 防止有缺陷的专家输出污染缓存，代价只是一次本地计算 |

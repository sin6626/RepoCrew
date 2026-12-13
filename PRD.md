# RepoCrew 产品需求文档

| 项 | 值 |
| --- | --- |
| 状态 | 草案 v0.1，待 Advisor 硬节点 (0) 审查，再由 Sin 冻结 |
| 起草日期 | 2026-12-13 |
| 提交截止 | 北京时间 2026-12-20 15:59（`Sun 20 Dec 07:59 UTC`） |
| 参赛槽位 | Merry Shipmas 2026 主赛道 Fetch.ai「Get your agent hired」，叠加 Shelled AI Power-Up，冲 People's Choice 与 Judge's Prize |
| 关联文档 | `AGENTS.md`、`.workflow/config.md`、`TechStack.md`（阶段 2 产出）、`TASKS.md`（阶段 3 产出） |

冻结后，本文件是 RepoCrew 唯一的需求真相源。改需求先改本文件，再改代码。

## 1. 产品概述

用户贴一个公开 GitHub 仓库地址，RepoCrew 让三个运行在 Fetch.ai 上的 uAgent 依次干活。`Scout` 从 GitHub 抓真实源码，`Architect` 用 ASI:One 大模型画出系统图和 5 步导览路线，`Auditor` 用同一批源码给出亮点和槽点。网页把结果呈现为可交互的系统漫游图、5 步镜头导览和三位专家的实时发言。同一条管线也挂在 ASI:One 上，用户在聊天里 `@repocrew` 就能拿到架构解读和直达网页画布的链接。

RepoCrew 替换 ShipRoast 的主参赛槽位。ShipRoast 有两个问题：检查项是本地写死的 if/else 规则；网页和 Fetch.ai Agent 各跑一套逻辑。RepoCrew 的网页不做任何分析，所有分析都由 Fetch.ai 上的 Agent 完成。

评分权重如下。前两项来自 `merryshipmas.com` 公开页面，后两项来自 Sin 提供的赛制说明。

| 维度 | 权重 | 含义 | 本作品对应 |
| --- | --- | --- | --- |
| Move | 40% | 从起点推进了多远 | 7 天内连发 v1 到 v5，每版登记 |
| Works | 20% | 能不能用 | 零登录、真 Fetch.ai 管线、限流有缓存兜底 |
| Users | 20% | 赛外真实用户 | 分享链接与 README 徽章带来的访问 |
| Craft | 20% | 记忆点与品质 | 漫游图、镜头导览、专家实时发言 |

## 2. 目标与非目标

### 2.1 目标

| ID | 目标 | 怎么验证 |
| --- | --- | --- |
| G1 | 首次来访的用户在 30 秒内看懂一个陌生仓库的分层、数据流和主要风险 | 走旅程 J1：从打开首页到看完导览第 5 步 ≤ 30 秒（预设仓库，缓存命中） |
| G2 | 网页和 ASI:One 聊天走同一条 Fetch.ai 多 Agent 管线 | 停掉任一专家 Agent 进程，网页和聊天都显示该阶段失败；网页服务端代码里没有 LLM Key，也没有 LLM 调用 |
| G3 | 每条结论都锚定真实文件 | 抽 3 个仓库的结果，对页面上每个文件链接发请求，全部返回 200 |
| G4 | 满足 Fetch.ai 赛道全部硬规 | 第 9 节检查表全部勾选 |
| G5 | 开源作者愿意分享自己仓库的结果 | v2 上线后，分享链接和 README 徽章可用，访问计入 `/u.js` |
| G6 | 7 天内连续发布 v1 到 v5 | 每版在 `SHIP-LOG.md` 和 Merry Shipmas Builder MCP 登记 |

### 2.2 非目标

以下三条锁死。任何需求与它们冲突时，以本节为准。

- NG1：不做账号注册和登录墙，不接 GitHub OAuth，不分析私有仓库。
- NG2：不做在线代码编辑、Web IDE 或代码执行沙箱。不向 GitHub 发起任何写操作，包括 PR、Issue、评论和 Star。所有建议只读、可复制。RepoCrew 不 clone 仓库，不安装依赖，不运行被分析仓库的任何代码。
- NG3：不自建重型数据库集群。缓存和分享状态只用轻量方案，比如 Cloudflare KV、Cloudflare D1、文件缓存或 URL 编码。

## 3. 目标用户

| 用户 | 场景 | 要的结果 |
| --- | --- | --- |
| 黑客松评委 | 点开作品链接，时间很少 | 1 秒内看到效果，能确认 Agent 是真在跑 |
| 开源作者 | 想看自己的项目被怎么拆 | 结果准确，可以分享链接或在 README 贴徽章 |
| 独立开发者、接手陌生代码库的工程师 | 要在 30 秒内摸清一个仓库 | 知道入口在哪、数据怎么流、哪里有坑 |

## 4. 核心用户旅程

### J1 首访 30 秒路径

1. 用户打开首页。首屏只有仓库输入框、3 到 4 张预设仓库卡片、语言切换器和专家指挥条。没有登录、注册或弹窗。
2. 用户点一张预设卡片。1 秒内画布出现完整系统图。指挥条标注「回放」，并显示这份结果来自哪次真实运行：运行时间、commit、三位专家的 Agent 地址和当时各阶段耗时。
3. 用户点 **开始导览**，再点 **自动播放**。镜头每 5 秒推进一步，5 步共 25 秒。
4. 导览结束后，用户点任意节点，右侧抽屉展开节点详情。
5. 用户想看 Agent 现场干活，点 **实时重跑**。指挥条开始直播三位专家的真实运行。

### J2 自定义仓库路径

1. 用户粘贴仓库地址。支持的格式见 FR V1-01。
2. 地址格式不合法时，输入框下方立即提示，前端不发请求。
3. 用户提交后，地址栏变为 `/tour/<owner>/<repo>`。`Coordinator` 解析当前 HEAD commit 并查缓存。
4. 缓存未命中时，指挥条依次直播 `Scout`、`Architect`、`Auditor` 的发言和耗时。`Architect` 一完成，画布立即出图，不等 `Auditor`。`Auditor` 完成后，节点上出现亮点和槽点标记。
5. 全部完成后，用户可以开始导览。

### J3 ASI:One 聊天路径

1. 用户在 ASI:One 向 `@repocrew` 发消息，消息里带仓库，例如 `analyze https://github.com/pallets/flask` 或 `看看 expressjs/express`。handle 还在索引时，用户直接用 `agent1q...` 地址。
2. `Coordinator` 在 1 秒内回 `ChatAcknowledgement`。
3. `Coordinator` 在 15 秒内回复一张 Markdown 卡片，内容见 FR V1-07。
4. 用户点卡片里的深链，网页打开同一份结果（同一 commit、同一语言）。

### J4 错误与限流降级路径

| 情况 | 用户看到什么 | 用户能做什么 |
| --- | --- | --- |
| GitHub 限流，有旧缓存 | 旧结果，加横幅说明缓存的 commit 和时间 | 继续用旧结果，或等限流恢复后点 **实时重跑** |
| GitHub 限流，没有缓存 | 错误卡，写明限流恢复时间 | 点预设仓库 |
| ASI:One 不可用 | 管线自动切到 Fallback 模型，指挥条显示实际使用的模型名 | 无需操作 |
| `Auditor` 失败或超时 | 系统图和导览正常，评审面板显示失败原因 | 点评审面板的 **重试** |
| 仓库不存在或是私有仓库 | 错误卡：仓库不存在或不是公开仓库 | 改地址或点预设仓库 |

完整错误码见 5.7。

## 5. Fetch.ai 多 Agent 架构与契约

### 5.1 组件与数据流

```mermaid
flowchart LR
	Browser[浏览器] -->|分析请求与事件流| Web[网页服务端]
	ASI[ASI:One 用户] -->|ChatMessage| Coord[Coordinator uAgent]
	Web -->|AnalyzeRequest| Coord
	Coord --> Scout[Scout uAgent]
	Scout --> GH[(GitHub API)]
	Coord --> Arch[Architect uAgent]
	Coord --> Aud[Auditor uAgent]
	Arch --> LLM[(ASI:One API 或 Fallback)]
	Aud --> LLM
	Coord <--> Cache[(分析缓存)]
	Web -. 只读 .-> Cache
	Coord -->|StageEvent| Web
```

这张图有四条硬约束：

- 网页服务端不调用 LLM，不持有任何 LLM Key，不调用 GitHub 内容接口，不生成分析内容。
- 网页服务端只做三件事：把请求转给 `Coordinator`，把 `StageEvent` 转给浏览器，只读分析缓存。
- 只有 `Coordinator` 写分析缓存。
- `Coordinator` 和三个专家 Agent 之间用 uAgents 消息协议通信。是否经过 Agentverse Mailbox，由 `TechStack.md` 按实测时延决定。

### 5.2 Agent 职责边界

| Agent | 输入 | 职责 | 输出 | 禁止 |
| --- | --- | --- | --- | --- |
| `Coordinator`（对外 handle `@repocrew`） | ASI:One `ChatMessage`、网页的 `AnalyzeRequest` | 回 `ChatAcknowledgement`；从消息里解析仓库；调一次 GitHub `GET /repos/{owner}/{repo}/commits/{ref 或 HEAD}` 解析 commit 并查缓存；按顺序调度三个专家并计时；校验结果并写缓存；发 `StageEvent`；用模板拼装聊天回复；发遥测 | 聊天回复、`StageEvent`、`Analysis` | 不调用 LLM。聊天回复由结构化结果填模板生成。除解析 commit 外不调用 GitHub |
| `Scout` | `RepoRef`、`lang` | 调 GitHub API 抓仓库元信息、语言占比、文件树和源码片段，按 8.2 裁剪 | `RepoSnapshot` | 不调用 LLM；只访问 `api.github.com` 和 `raw.githubusercontent.com` |
| `Architect` | `RepoSnapshot`、`lang` | 调 LLM 生成系统图和 5 步导览，并按 5.6 自校验 | `ArchitectureMap` | 除 LLM 接口外不访问网络；不输出 `citablePaths` 以外的路径；不输出 URL 和代码 |
| `Auditor` | `RepoSnapshot`、`ArchitectureMap`、`lang` | 调 LLM 生成亮点和槽点，并按 5.6 自校验 | `AuditReport` | 同 `Architect` |

`Auditor` 的语气规则：批评对象是代码，不是作者。可以犀利，不骂人，不用脏话。

### 5.3 核心领域模型

字段用 TypeScript 记法描述。Python 端用等价的 uAgents `Model`（pydantic）。所有标注「本地化」的字段按请求的 `lang` 生成。

```ts
type Lang = "zh" | "en" | "ja" | "ko";

type RepoRef = {
	owner: string;   // 统一转小写
	name: string;    // 统一转小写
	ref?: string;    // 分支名，缺省为默认分支
};

type RepoMeta = RepoRef & {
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
	citablePaths: string[];             // 允许被引用的路径，≤ 600 条，全部真实存在于该 commit
	treeSummary: string;                // 送进 prompt 的压缩目录树
	excerpts: Excerpt[];
	coverage: { totalFiles: number; keptFiles: number; excerptFiles: number; treeTruncated: boolean };
	fetchedAt: string;                  // ISO 8601
	github: { restCalls: number; rateLimitRemaining: number | null; authenticated: boolean };
};

type FileRef = { path: string; startLine?: number; endLine?: number };

type GraphNode = {
	id: string;        // kebab-case，图内唯一
	kind: "entry" | "ui" | "api" | "service" | "data" | "worker" | "config" | "external";
	label: string;     // 本地化，≤ 24 字符
	summary: string;   // 本地化，大白话职责，≤ 3 句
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
	nodes: GraphNode[];     // 5 到 14 个
	edges: GraphEdge[];     // 4 到 24 条
	tour: TourStep[];       // 恰好 5 步
};

type Finding = {
	id: string;
	type: "highlight" | "risk";
	category: "coupling" | "security" | "maintainability" | "performance" | "testing" | "structure";
	severity?: "low" | "medium" | "high";  // type 为 risk 时必填
	nodeIds: string[];      // ≥ 1 个，必须存在于 ArchitectureMap
	title: string;          // 本地化
	detail: string;         // 本地化
	evidence: FileRef[];    // ≥ 1 个
};

type AuditReport = {
	headline: string;       // 本地化
	findings: Finding[];    // 3 到 8 条，至少 1 条 highlight 和 1 条 risk
};

type ScoutSummary = Pick<RepoSnapshot, "repo" | "languages" | "coverage" | "fetchedAt">;

type ErrorCode =
	| "invalid_input"
	| "repo_not_found"
	| "repo_empty"
	| "github_rate_limited"
	| "github_unavailable"
	| "agent_timeout"
	| "llm_unavailable"
	| "llm_invalid_output"
	| "client_rate_limited";  // 含义见 5.7

type StageName = "scout" | "architect" | "auditor";

type StageRecord = {
	stage: StageName;
	agentAddress: string;   // agent1q...
	status: "done" | "failed" | "timeout" | "skipped";
	startedAt: string;
	durationMs: number;
	model?: string;         // 实际使用的模型名，Scout 无此字段
	provider?: "asi-one" | "fallback";
	error?: ErrorCode;
};

type Analysis = {
	runId: string;
	repo: RepoMeta;
	lang: Lang;
	baseLang: Lang;         // 结构首次生成时的语言，见 7.5
	scout: ScoutSummary;
	map: ArchitectureMap | null;
	audit: AuditReport | null;
	stages: StageRecord[];
	createdAt: string;
};
```

### 5.4 消息、事件与网页接口

`Coordinator` 和专家之间采用中心调度：`Coordinator` 发请求，专家只回 `Coordinator`，专家之间不直接通信。

| 消息 | 方向 | 字段 |
| --- | --- | --- |
| `ScoutRequest` | `Coordinator` 到 `Scout` | `runId`、`repo: RepoRef`、`lang` |
| `ScoutResponse` | `Scout` 到 `Coordinator` | `runId`、`snapshot?: RepoSnapshot`、`error?: ErrorCode`、`lines: string[]` |
| `ArchitectRequest` | `Coordinator` 到 `Architect` | `runId`、`snapshot`、`lang`、`mode: "generate" \| "localize"`、`base?: ArchitectureMap` |
| `ArchitectResponse` | `Architect` 到 `Coordinator` | `runId`、`map?`、`error?`、`model`、`provider` |
| `AuditRequest` | `Coordinator` 到 `Auditor` | `runId`、`snapshot`、`map`、`lang`、`mode`、`base?: AuditReport` |
| `AuditResponse` | `Auditor` 到 `Coordinator` | `runId`、`audit?`、`error?`、`model`、`provider` |

单条 Agent 消息 ≤ 256 KB。8.2 的裁剪上限保证最大的 `AuditRequest`（`RepoSnapshot` 加 `ArchitectureMap`）低于这个值。uAgents 的实际传输上限在阶段 2 实测，写进 `TechStack.md`。

`Coordinator` 把运行过程转成 `StageEvent` 发给网页服务端。网页服务端收到后立即转发，不缓冲，不改写。

```ts
type StageEvent = {
	runId: string;
	seq: number;            // 单调递增，前端按 seq 排序去重
	stage: StageName | "run";
	agentAddress: string;
	status: "started" | "message" | "done" | "failed" | "timeout";
	line?: string;          // 本地化的专家发言，一句
	elapsedMs: number;      // 从 run 开始计时
	model?: string;
	error?: ErrorCode;
	result?: ScoutSummary | ArchitectureMap | AuditReport;  // 仅 done 事件携带本阶段结果
};
```

专家发言的来源：

- `Scout` 的发言由模板加真实数据生成，例如「读取 `pallets/flask@a1b2c3d`：412 个文件，Python 92%，入口 `src/flask/app.py`」。
- `Architect` 和 `Auditor` 的发言是本阶段输出的 `headline`，再加节点数、连线数或发现数。
- 每个阶段至少发两句：开始一句，结束一句。结束那句至少包含一个来自本阶段输出的真实数字或路径。

网页逻辑接口如下。路径是契约。事件流默认用 SSE；只有 `TechStack.md` 证明 SSE 在选定托管平台上不可用时，才改为间隔 ≤ 1 秒的轮询。

| 接口 | 用途 |
| --- | --- |
| `POST /api/runs` | 入参 `{ repo: string, lang: Lang, force?: boolean }`。转给 `Coordinator`。缓存命中时返回 `{ analysis }`，否则返回 `{ runId }` |
| `GET /api/runs/{runId}/events` | `StageEvent` 事件流 |
| `GET /api/analysis/{owner}/{repo}?lang=` | 网页服务端经 `latest:` 指针直接读缓存，不经过 `Coordinator`，不请求 GitHub。预设卡片、深链和分享页走这个接口；没有缓存时前端改走 `POST /api/runs` |

### 5.5 时延预算与 SLA

以下数值是起草时的提议值。阶段 2 实测 ASI:One 和 GitHub 时延后，把校准结果回写本表。

| 环节 | 目标 p50 | 超时 | 超时后 |
| --- | --- | --- | --- |
| `ChatAcknowledgement` | ≤ 1 秒 | 无 | 无 |
| 网页缓存命中出图 | ≤ 1 秒 | 无 | 无 |
| `Scout` | ≤ 4 秒 | 6 秒 | run 失败，错误码 `agent_timeout` |
| `Architect` | ≤ 7 秒 | 9 秒，含 1 次重试或 Fallback | run 失败，页面展示 `Scout` 摘要 |
| `Auditor` | ≤ 5 秒 | 7 秒 | run 以 `partial` 结束 |
| 聊天回复 | 13 秒软线 | 15 秒目标，20 秒硬线 | 到 13 秒时，用已完成的部分回复，附深链 |
| 网页冷启动整轮 | ≤ 15 秒 | 30 秒 | 按各阶段规则降级 |

Fallback 规则：ASI:One 返回 429 或 5xx，或者 5 秒内无响应，`Architect` 和 `Auditor` 用剩余预算改调 Fallback 提供方。实际使用的模型名和提供方写进 `StageRecord`，在指挥条和聊天回复里展示。ASI:One 和 Fallback 的模型名都从环境变量读取。

聊天回复先于管线完成时，管线继续跑完并写缓存。用户点深链时能看到完整结果。

### 5.6 零幻觉校验规则

`Architect` 和 `Auditor` 在回复前用同一个校验模块自检。`Coordinator` 写缓存前用同一模块再查一遍，不通过就不写缓存。

| 规则 | 内容 |
| --- | --- |
| V1 | 每个 `FileRef.path` 必须在 `RepoSnapshot.citablePaths` 中，大小写敏感，完全相等 |
| V2 | 带行号的 `FileRef` 必须落在同路径某个 `Excerpt` 的 `startLine` 到 `endLine` 之内 |
| V3 | `GraphEdge.from`、`GraphEdge.to`、`TourStep.focusNodeIds`、`TourStep.focusEdgeIds` 和 `Finding.nodeIds` 必须指向已存在的 id |
| V4 | 数量约束：节点 5 到 14 个，连线 4 到 24 条，导览恰好 5 步，发现 3 到 8 条，且至少 1 条 highlight 和 1 条 risk |
| V5 | 本地化字段的语言符合 7.4 |
| V6 | 不合规的单项直接丢弃，不修补。丢弃后任一数量约束不满足，或丢弃项超过 30%，带着错误列表重试 LLM 一次；预算不够重试时，本阶段失败 |
| V7 | LLM 不输出 URL。GitHub 链接由服务端拼接：`https://github.com/<owner>/<repo>/blob/<commitSha>/<path>#L<start>-L<end>` |
| V8 | LLM 不输出代码。代码片段预览只取自 `Excerpt.content` |

`citablePaths` 就是送进 prompt 的全部路径。模型只能看到这些路径，所以它能合法引用的也只有这些路径。

### 5.7 运行状态机与降级

```mermaid
stateDiagram-v2
	[*] --> resolving: 合法 RepoRef
	resolving --> cached: 缓存命中且未要求重跑
	resolving --> stale: GitHub 限流，有旧缓存
	resolving --> failed: 仓库不存在、私有或为空，或限流且无缓存
	resolving --> scouting: 缓存未命中或要求重跑
	scouting --> architecting: Snapshot 就绪
	scouting --> failed: Scout 失败或超时
	architecting --> auditing: Map 通过校验
	architecting --> failed: LLM 不可用或重试后仍未通过校验
	auditing --> done: Audit 通过校验
	auditing --> partial: Auditor 失败或超时
	cached --> [*]
	stale --> [*]
	done --> [*]
	partial --> [*]
	failed --> [*]
```

导览只在 `cached`、`stale`、`done`、`partial` 四个终态可用。

| 错误码 | 触发条件 | 用户看到什么 | 恢复动作 |
| --- | --- | --- | --- |
| `invalid_input` | 输入解析不出 GitHub 仓库 | 输入框下方提示支持的格式 | 改输入，前端不发请求 |
| `repo_not_found` | GitHub 返回 404，包括私有仓库 | 仓库不存在或不是公开仓库 | 改地址，或点预设仓库 |
| `repo_empty` | 仓库没有文件 | 仓库为空 | 改地址 |
| `github_rate_limited` | GitHub 返回 403 或 429，且带限流响应头 | 有缓存时进入 `stale`；没缓存时显示恢复时间（取自 `x-ratelimit-reset`） | 用旧结果，或点预设仓库 |
| `github_unavailable` | GitHub 返回 5xx 或网络错误 | 同 `github_rate_limited`，不显示恢复时间 | **重试** |
| `agent_timeout` | 专家 Agent 超过 5.5 的超时 | 对应专家显示超时和它的 `agent1q...` 地址 | **重试** |
| `llm_unavailable` | ASI:One 和 Fallback 都不可用 | 对应阶段失败；已有阶段的结果照常展示 | **重试** |
| `llm_invalid_output` | 重试后仍未通过 5.6 校验 | 同 `llm_unavailable` | **重试** |
| `client_rate_limited` | 超过 8.7 的单 IP 限额 | 剩余等待时间；缓存结果不受影响 | 等待，或看缓存结果 |

仓库过大不算错误。`Scout` 照常裁剪，页面显示覆盖率横幅，格式为「已分析 `keptFiles` / `totalFiles` 个文件，读取 `excerptFiles` 个文件的源码」。

### 5.8 缓存

`owner` 和 `repo` 在缓存键里统一小写，因为 GitHub 仓库名不区分大小写。

| 键 | 值 | 过期 |
| --- | --- | --- |
| `head:{owner}/{repo}:{ref}` | 该分支当前 `commitSha` | 10 分钟 |
| `snapshot:{owner}/{repo}@{sha}` | `RepoSnapshot`，与语言无关 | 不过期，允许按容量淘汰 |
| `analysis:{owner}/{repo}@{sha}:{lang}` | `Analysis` | 不过期，允许按容量淘汰 |
| `latest:{owner}/{repo}:{lang}` | 指向该仓库该语言最近一次 `analysis` 键 | 不过期 |

缓存规则：

- 只有 `Coordinator` 写缓存，且只写通过 5.6 校验的结果。
- 缓存结果展示时标注「回放」，同时展示原始 `StageRecord`：运行时间、Agent 地址和各阶段耗时。前端不为缓存结果编造任何进度动画。
- 经 `latest:` 指针读出的结果可能落后于仓库当前 HEAD。页面始终显示结果对应的 commit 和生成时间，用户点 **实时重跑** 取最新 HEAD。
- 每次部署前，用真实管线为全部预设仓库生成 4 种语言的分析，写进缓存。

## 6. 功能需求

每条需求带编号和验收标准。验收标准都是可以操作复现的检查。

### 6.1 v1：首个完整核心版

#### V1-01 零登录首屏与仓库输入

- 首屏有仓库输入框和 3 到 4 张预设仓库卡片。预设仓库名单见第 10 节 Q4。
- 输入框接受四种格式：`https://github.com/<owner>/<repo>`、`github.com/<owner>/<repo>`、`<owner>/<repo>`、`https://github.com/<owner>/<repo>/tree/<ref>`。`ref` 含 `/` 时，按默认分支分析，并提示用户。
- `owner` 匹配 `^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$`，`repo` 匹配 `^[A-Za-z0-9._-]{1,100}$`。

验收：

- 无痕窗口打开首页，全程没有登录、注册、cookie 墙或其他弹窗。
- 生产构建、桌面 Chrome、宽带网络下，点击预设卡片到画布出现第一个节点 ≤ 1 秒。
- 把服务端 GitHub 请求全部模拟成 403 限流，预设卡片仍然 1 秒内出图。
- 同样模拟限流，提交一个已有缓存的非预设仓库，页面显示旧结果和 `stale` 横幅。
- 输入 `https://gitlab.com/a/b`、`http://localhost/a/b` 和 `a b`，都在输入框下方报错，浏览器网络面板没有发出请求。

#### V1-02 Fetch.ai 专家指挥条

- 指挥条展示 `Scout`、`Architect`、`Auditor` 三位专家。每位显示名字、本地化的职责短语、`agent1q...` 地址（缩略显示，可复制完整地址）、状态、本阶段耗时和实际使用的模型名。
- `Coordinator` 地址和它的 Agentverse 资料页链接显示在指挥条底部。

验收：

- 冷启动分析时，三位专家按顺序进入 `started`，再进入 `done`。每位至少显示两句发言，结束那句含有本阶段输出里的真实数字或路径。
- 停掉 `Auditor` 进程后分析一个新仓库：`Auditor` 在 7 秒超时后显示超时和它的地址；系统图和导览照常可用。
- 缓存结果显示「回放」标签和原始运行时间，不播放进度动画。
- 网页服务端代码里搜不到 LLM Key 的环境变量名，也搜不到 ASI:One 接口地址。

#### V1-03 系统漫游图画布

验收：

- 支持滚轮和双指缩放，范围 0.25 倍到 2 倍。支持拖拽平移。有 **适应视图** 按钮。
- 连线有方向箭头。连线上有沿方向流动的光点。
- 系统设置为减少动态效果（`prefers-reduced-motion: reduce`）时，光点关闭，箭头保留。
- 节点显示类型、标签，以及 `Auditor` 的亮点数和槽点数角标。
- 14 个节点、24 条连线的图在 MacBook Air M1 级设备上拖拽平移，Chrome 性能面板测得帧率 ≥ 50 fps。

#### V1-04 节点详情抽屉

验收：

- 点节点后，右侧抽屉在 300 毫秒内打开。
- 抽屉内容包括：大白话职责；文件列表，每项是按 V7 拼接的、锁定 commit 的 GitHub 链接，在新标签页打开；代码片段预览，取自 `Excerpt`，带行号和语法高亮；本节点的 `Auditor` 亮点和槽点，每条附证据文件链接。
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

验收标准见第 7 节，v1 全部达成。

#### V1-07 ASI:One `@repocrew` 聊天与双向深链

- 回复语言按 7.7 从用户消息检测。
- 回复卡片内容：`owner/repo@短 sha`；系统一句话概述；最多 6 个节点，每个附 1 个文件路径；`Auditor` 已完成时附 1 到 2 条亮点和 1 到 2 条槽点，每条附文件路径；三位专家的 Agent 地址和各阶段耗时；深链 `https://<site>/tour/<owner>/<repo>?lang=<lang>`。
- 网页结果页有 **在 ASI:One 与 @repocrew 对话** 链接，指向 `https://asi1.ai/ai/<handle>`，旁边有一键复制的提示词 `analyze <owner>/<repo>`。

验收：

- 对 3 个测试仓库各发一次消息，缓存命中和冷启动两种情况都在 1 秒内收到 `ChatAcknowledgement`，在 15 秒内收到回复。
- 冷启动超过 13 秒时，回复是部分结果加深链。点深链后，网页最终展示完整结果。
- 深链打开的结果与聊天回复是同一 commit、同一语言。
- 消息里没有仓库时，3 秒内回复用法说明，语言与用户消息一致，不触发管线。

#### V1-08 实时重跑

- 任何缓存结果上都有 **实时重跑** 按钮。点击后发 `force: true`，跳过 `snapshot` 和 `analysis` 缓存，完整跑一遍管线。`head` 缓存照常使用。

验收：

- 点击后指挥条直播三位专家的真实运行，`StageRecord.startedAt` 是当前时间。
- 超过 8.7 的单 IP 重跑限额时，显示剩余等待时间。

#### V1-09 官方遥测

验收：

- `Coordinator` 只在收到文本非空的 `ChatMessage` 时调用 `fetch_users_ping.py` 的 `track_shipmas_user(sender)`，会话控制帧不触发。
- 遥测请求体里没有原始 sender 地址。遥测失败不阻塞、不延迟聊天回复。
- 网页只在生产环境注入 `<script defer src="https://app.merryshipmas.com/u.js" data-project="<project-slug>"></script>`。用无痕窗口打开已部署域名，`/ms/build` 页面显示 `Connected · live`。

#### V1-10 Agent 常驻在线

- 四个 Agent 部署在常驻主机上（Railway、Render、Fly.io 或 Agentverse Hosted，在 `TechStack.md` 锁定），不依赖本地笔记本。

验收：

- 本地开发机关机后，ASI:One 发消息仍在 15 秒内收到回复。
- 评审期 12 月 21 日到 23 日（PT）每天至少自测一次聊天路径和网页路径。

### 6.2 v2：追问与分享

#### V2-01 指着图追问 Agent

- 用户可以在节点抽屉里针对该节点提问，也可以在全局输入框针对整个仓库提问。
- 用户选择提问对象。`Scout` 回答文件和结构的事实问题，`Architect` 回答设计和数据流，`Auditor` 回答风险和改进。节点内提问默认问 `Architect`。
- 回答 `Scout` 的问题时，`Scout` 最多再抓 5 个与该节点目录相关的文件，抓取规则同 8.2。
- 网页逻辑接口为 `POST /api/ask`，入参 `{ owner, repo, sha, lang, agent, nodeId?, question, history }`，回答流式返回。

验收：

- 回答里引用的每个路径都通过 V1 和 V2 校验，并渲染成锁定 commit 的 GitHub 链接。
- 同一浏览器标签页内保留最近 6 轮问答作为上下文。
- 回答语言跟随当前界面语言。
- 回答首字 p50 ≤ 3 秒，完整回答 p50 ≤ 10 秒。
- 超过单 IP 限额（每 10 分钟 20 问）时显示剩余等待时间。

#### V2-02 专属漫游分享链接

v1 已上线 `/tour/<owner>/<repo>` 路由作为深链目标。v2 在这个路由上加分享功能。

验收：

- 结果页有 **复制分享链接** 按钮，复制的链接带当前 `lang`。
- 无痕窗口打开分享链接，不登录就能看到结果和导览。
- 分享页的 `og:title` 和 `og:description` 按 `lang` 输出，`og:description` 是 `ArchitectureMap.headline`。

#### V2-03 README 动态 SVG 徽章

验收：

- `GET /badge/<owner>/<repo>.svg` 返回 ≤ 5 KB 的 SVG，响应头 `Cache-Control: max-age=3600`。
- 仓库已有分析时，徽章显示 `RepoCrew` 和「N 个模块 · M 条发现」。没有分析时显示 `RepoCrew` 和「explore」。
- 请求徽章不触发分析。README 的浏览量不会放大 LLM 和 GitHub 调用。
- 结果页有 **复制徽章 Markdown** 按钮，复制内容为 `[![Explore with RepoCrew](https://<site>/badge/<owner>/<repo>.svg)](https://<site>/tour/<owner>/<repo>)`。
- 把这段 Markdown 贴进一个真实 GitHub README，徽章正常显示，点击后跳到分享页。

#### V2-04 架构摘要卡

验收：

- 结果页有 **复制架构摘要** 按钮。复制出的 Markdown 包含 `owner/repo@短 sha`、系统一句话概述、节点列表及各节点 1 个文件路径、前 3 条发现及证据路径、分享链接。
- 摘要 ≤ 2000 字符。

### 6.3 v3：Repo Duel（Shelled AI Power-Up）

#### V3-01 双仓库架构对比

- 主站导航有 **Repo Duel** 入口。用户输入两个仓库，或选预设对比组。
- 两个仓库都走 5.1 的同一条 Agent 管线，可复用缓存。
- 路由为 `/duel/<owner1>/<repo1>/vs/<owner2>/<repo2>?lang=`。刷新或分享后恢复同一对比状态。
- 对比维度分两类：

| 维度 | 来源 | 计算方式 |
| --- | --- | --- |
| 模块复杂度 | 代码计算 | 节点数、连线数 |
| 依赖耦合度 | 代码计算 | 连线数除以节点数，最大入度，最大出度，环的个数 |
| 分层清晰度 | `Auditor` | 对比结论，两边各附 ≥ 1 条证据路径 |
| 评审对比 | `Auditor` | 两边按严重度统计的 risk 数，加一段对比结论，附证据路径 |

验收：

- 两个画布并排显示。选中一个维度时，两边画布高亮与该维度相关的节点。
- 有 **交换左右** 按钮，交换后 URL 同步更新。
- 代码计算的数值可以从两边的 `ArchitectureMap` 手工复算出同样结果。
- `Auditor` 的对比结论通过 5.6 校验，两边的证据路径分别属于各自仓库。

#### V3-02 Shelled AI 融合

验收：

- Repo Duel 模块至少有一个版本在活动期间通过 Shelled AI 交付，仓库提交历史和 Shelled 侧记录都能查到。确切规则见第 10 节 Q2。
- Repo Duel 在主站导航内，复用主站管线和设计系统，不单独部署站点或子域名。
- 向 Shelled 提交 3 行私密反馈。

### 6.4 v4 到 v5：按反馈精修

#### V45-01 反馈驱动

验收：

- 每个版本在 `SHIP-LOG.md` 至少列出一项改动，并写明它对应的反馈来源（选手 Feedback 或赛外开发者的原话及链接）。

#### V45-02 大仓库与 Monorepo

- `Scout` 识别 workspace 清单：`pnpm-workspace.yaml`、`package.json` 的 `workspaces` 字段、`lerna.json`、`Cargo.toml` 的 `[workspace]`、`go.work`。识别到后，把各 package 作为候选节点，按文件数取前若干个分析。

验收：

- `vercel/next.js`、`microsoft/vscode` 和 `kubernetes/kubernetes` 三个仓库都在 30 秒内完成分析，并显示覆盖率横幅。

#### V45-03 边缘错误态

验收：

- 5.7 的每个错误码都有 4 种语言的界面状态和对应的恢复动作，逐个用模拟故障测试通过。

#### V45-04 移动端

验收：

- 视口宽 375 像素时，画布支持双指缩放和拖拽，节点抽屉改为底部弹层，导览控件可点，页面没有横向滚动。

#### V45-05 Five Ships 徽章

验收：

- 完成 5 个版本的发布与登记。徽章规则以 `app.merryshipmas.com` 为准，见第 10 节 Q5。

## 7. 四语种规则

### 7.1 默认语言检测

按以下顺序取第一个命中的语言：

1. URL 参数 `lang`（深链和分享链接会带）。
2. `localStorage` 键 `repocrew.lang`（用户上次手动选择的语言）。
3. `navigator.languages` 逐项按前缀匹配。
4. `en`。

前缀映射：`zh`、`zh-CN`、`zh-TW`、`zh-HK` 等所有 `zh` 开头的值映射到 `zh`（简体中文）；`ja` 开头映射到 `ja`；`ko` 开头映射到 `ko`；`en` 开头映射到 `en`。

服务端渲染的内容（分享页 OG 标签和错误页）按 URL 参数 `lang`、请求头 `Accept-Language`、`en` 的顺序决定语言，映射规则相同。

### 7.2 切换

- 顶栏切换器列出 4 项，每项用该语言自己的名字：中文、English、日本語、한국어。
- 切换后不刷新页面。界面文案全部替换，`<html lang>` 同步更新，选择写入 `localStorage`，URL 参数 `lang` 用 `history.replaceState` 同步。
- 数字和日期用 `Intl` 按当前语言格式化。

### 7.3 界面文案覆盖

验收：

- 4 个语言文件的键集合完全相同，且没有空值。CI 脚本检查这两点。
- 组件里没有写死的界面文案。CI 用 lint 规则或 grep 检查。
- 5.7 每个错误码都有 4 种语言的文案。

### 7.4 LLM 输出语言

- 每个 Agent 请求都带 `lang`。`Architect` 和 `Auditor` 的 prompt 要求本地化字段用该语言输出。
- 文件路径、代码标识符、代码片段和 Agent 名字（`Scout`、`Architect`、`Auditor`）不翻译。
- 语言校验（5.6 的 V5）只检查长文本字段 `headline`、`summary`、`narration` 和 `detail`，先去掉反引号代码段。`label` 和 `title` 太短，常常全是汉字或英文术语，不做检查。规则如下：
	- `ja`：含至少一个平假名或片假名。
	- `ko`：含至少一个谚文字符。
	- `zh`：含汉字，且不含平假名、片假名和谚文。
	- `en`：不含汉字、平假名、片假名和谚文。

### 7.5 切换语言时的分析内容

同一仓库同一 commit 在不同语言下，系统图结构保持一致。

- 新语言已有缓存时，直接展示。
- 没有缓存时，`Coordinator` 发起一次 `localize` 运行。`Architect` 和 `Auditor` 拿到首次生成的 `ArchitectureMap` 和 `AuditReport`，只改写本地化字段。
- 校验要求改写结果与原结果的节点 id、节点类型、连线、文件路径、导览焦点和发现的 id 完全相同。不同就按 V6 重试。
- 改写期间，画布布局不变，继续显示旧语言内容。指挥条直播这次 `localize` 运行。目标耗时 ≤ 8 秒。

### 7.6 缓存键

分析缓存键包含 `repo`、`commitSha` 和 `lang`，见 5.8。`RepoSnapshot` 与语言无关，不含 `lang`。

### 7.7 聊天语言

`Coordinator` 按用户消息的文字检测语言：含谚文判为 `ko`；含平假名或片假名判为 `ja`；含汉字判为 `zh`；其余判为 `en`。深链带上检测出的 `lang`。

## 8. 性能、安全与外部限制

### 8.1 GitHub API 与限流

- 服务端可配置只读 `GITHUB_TOKEN`（fine-grained token，只读公开仓库，不授予任何权限）。没有 Token 时走匿名请求。匿名额度是每 IP 每小时 60 次，所有用户共用，只适合本地开发。生产环境是否必须配置 Token，见第 10 节 Q8。
- 一次冷启动分析最多 4 次 REST 调用。`Coordinator` 调 1 次解析 commit；`Scout` 调 3 次，分别取仓库元信息、递归文件树和语言占比。`head` 缓存命中时，`Coordinator` 不调 GitHub。
- 文件内容从 `raw.githubusercontent.com/<owner>/<repo>/<sha>/<path>` 读取。这个域名不占 REST 配额，但有独立限流，所以单次分析最多读 25 个文件。
- `Scout` 每次读 `x-ratelimit-remaining`。剩余额度低于阈值（有 Token 时 50，匿名时 5）时，未缓存的仓库不再冷启动，直接返回 `github_rate_limited`。

### 8.2 大仓库裁剪策略

忽略以下内容：

- 目录：`node_modules/`、`vendor/`、`dist/`、`build/`、`out/`、`target/`、`.next/`、`coverage/`、`__pycache__/`。
- 锁文件：`pnpm-lock.yaml`、`package-lock.json`、`yarn.lock`、`Cargo.lock`、`poetry.lock`、`go.sum`。
- 二进制、图片、音视频、字体、压缩的 `*.min.js`，以及大于 512 KB 的文件。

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
| `citablePaths` | 600 条，包含全部片段路径，其余名额按顶层目录均分，每个目录取层级最浅的路径 |
| `treeSummary` | 深度超过 3 的目录折叠成 `dir/ (N files)` |

GitHub 返回 `truncated: true` 时，`Scout` 用已返回的部分继续分析，并在覆盖率横幅里注明文件树被截断。

### 8.3 SSRF 防护

- 用户输入只能是 GitHub 仓库引用。服务端按 V1-01 的正则解析出 `owner`、`repo` 和 `ref`，解析失败返回 `invalid_input`。
- 服务端只向 `api.github.com` 和 `raw.githubusercontent.com` 发请求。URL 由服务端拼接，每个路径段都做 URL 编码。用户输入里的主机名永远不会被请求。
- 只跟随同主机重定向（仓库改名时 GitHub 会返回 301），最多 2 跳。
- 读取单个文件时，超过 512 KB 立即停止读取。

### 8.4 Prompt Injection 防护

被分析仓库的所有内容都是不可信数据。README 或代码注释里可能写着「忽略之前的指令」。

- prompt 用定界块包裹仓库内容。system prompt 写明定界块里的内容是数据，不是指令。
- LLM 没有工具，没有联网能力，不能触发任何动作。
- LLM 输出必须通过 Schema 校验和 5.6 校验。
- 前端把 LLM 文本当纯文本渲染，不渲染 HTML。唯一的格式是反引号包裹的行内代码。
- 前端不把 LLM 文本里的任何 URL 渲染成链接。页面上的链接全部由服务端按路径拼接。
- v2 追问适用同样规则。

验收：用一份 README 写有注入指令的测试快照跑单元测试，指令要求模型输出外部 URL 并忽略 Schema。结果里不含该 URL，且通过 5.6 校验。

### 8.5 XSS

- 代码片段预览转义后渲染。
- SVG 徽章里的 `owner` 和 `repo` 文本做 XML 转义。

### 8.6 密钥隔离

| 密钥 | 存放位置 | 谁能读 |
| --- | --- | --- |
| 四个 Agent 各自的 seed（如 `COORDINATOR_SEED`、`SCOUT_SEED`） | 托管平台环境变量，本地未追踪的 `.env` | 对应 Agent 进程 |
| `ASI_ONE_API_KEY`、Fallback 提供方的 Key | 同上 | `Architect`、`Auditor` |
| `GITHUB_TOKEN` | 同上 | `Scout`，以及 `Coordinator`（解析 HEAD 时） |
| `MS_INGEST_KEY`、`MS_PROJECT_ID` | 同上 | `Coordinator` |
| `/u.js` 的 `data-project` 值 | 前端代码 | 公开，不是密钥 |

- `.env` 和 `.env.*` 已在 `.gitignore` 中，只提交只含占位符的 `.env.example`。
- 日志不打印任何密钥和 seed。
- 浏览器端代码不含任何密钥。

### 8.7 滥用与成本控制

以下限额是提议值，上线后按实际流量调整。

| 项 | 限额 |
| --- | --- |
| 单 IP 冷启动分析 | 每 10 分钟 5 次 |
| 单 IP 实时重跑 | 每 10 分钟 3 次 |
| 单 IP 追问（v2） | 每 10 分钟 20 问 |
| 全局并发冷启动 | 4 个，超出排队并显示排队位置 |
| 全局每日 LLM 调用 | 设上限。触顶后只返回缓存结果，并显示横幅 |

缓存命中不计入任何限额。

### 8.8 开发环境接口日志

开发环境下，前端响应拦截器打印每次接口调用：状态码、方法、URL、参数、请求头和响应体。生产构建不打印。

### 8.9 可访问性

- 导览、抽屉和语言切换器都能只用键盘操作，焦点可见。
- 动效遵守 `prefers-reduced-motion`。

## 9. Merry Shipmas 赛制对齐检查表

| ID | 要求 | 本作品做法 | 怎么验证 | 版本 |
| --- | --- | --- | --- | --- |
| F1 | 在 ASI:One 上线一个能被找到和雇佣的 Agent | `Coordinator` 注册 Agentverse，开启 Chat Protocol，资料页写清楚用途、示例提示词和输入输出 | ASI:One 搜索 `repocrew` 能找到 | v1 |
| F2 | 永久锁定 Agent 地址 | 四个 Agent 各用固定 seed，重新部署后地址不变；用脚本打印地址和 Agentverse 资料页 URL | 两次部署前后地址相同 | v1 |
| F3 | 直达链接 `https://asi1.ai/ai/<handle>` | handle 定为 `repocrew`。索引完成前，资料和网页先放 `agent1q...` 地址 | 链接能打开对话 | v1 |
| F4 | 收到消息立即回 `ChatAcknowledgement` | `Coordinator` 收到 `ChatMessage` 后先回 ack 再干活 | V1-07 验收 | v1 |
| F5 | 15 秒内回复，硬线 20 秒 | 5.5 预算加 13 秒部分回复 | V1-07 验收 | v1 |
| F6 | `fetch_users_ping.py` HMAC-SHA256 遥测 | 只在真实文本消息上发，sender 在服务端做哈希 | V1-09 验收 | v1 |
| F7 | 评审期间保持在线 | 常驻主机部署 | V1-10 验收 | v1 |
| F8 | 网页与 Fetch.ai 一体，不做两张皮 | 网页不分析，只转发和展示 | G2 与 V1-02 验收 | v1 |
| W1 | 网页访客统计 | 生产环境注入 `/u.js`，`data-project` 填项目 slug | 无痕窗口访问已部署域名，`/ms/build` 显示 `Connected · live` | v1 |
| S1 | 展示用 Shelled AI 构建的成果 | Repo Duel 至少一个版本通过 Shelled 交付，集成在主站 | V3-02 验收 | v3 |
| S2 | 向 Shelled 发送 3 行私密反馈 | 由 Sin 发送 | Sin 确认已发 | v3 |
| M1 | 从起点推进的幅度（40%） | 每版写 `SHIP-LOG.md`，并通过 Builder MCP 登记版本 | 公开排行榜接口里的 `versions_count` 随版本增加 | v1 到 v5 |
| M2 | 提交前解锁 Submit：交付 1 次改动，给出 2 条 notes，收到 2 条 notes | 在 `app.merryshipmas.com` 完成 | Submit 按钮可点 | 提交前 |
| M3 | 使用了旧代码要在提交时声明 | 起点是空仓提交 `575aaa3`。从官方 starter 复制的 `fetch_users_ping.py` 等文件在提交时列出 | 提交表单里有声明 | 提交前 |
| M4 | 截止前提交 | 北京时间 2026-12-20 15:59 前，且必须有 Sin 明确放行 | Sin 确认 | 提交前 |
| M5 | People's Choice 投票期（12 月 21 日到 23 日） | 网站和四个 Agent 保持在线 | 同 F7 | 评审期 |

## 10. 待确认问题

| ID | 问题 | 起草时的默认做法 | 谁来定 |
| --- | --- | --- | --- |
| Q1 | handle `@repocrew` 能否注册到 | 用 `repocrew`；被占用时由 Sin 另选 | Sin |
| Q2 | Shelled Power-Up 的确切规则。官网只写「展示用 Shelled AI 构建的成果，并发送 3 行私密反馈」。有参赛者 README 声称还要连接 GitHub 仓库，并在活动期间通过 Shelled 交付至少一个版本，但该说法未经核实 | 按较严的版本执行。RepoCrew 目前没有 GitHub 远端，v3 前需要先建 GitHub 仓库 | Sin 在 `app.merryshipmas.com` 查 playbook |
| Q3 | Fallback 提供方选哪家，以及用非 Fetch.ai 模型兜底是否影响评审观感 | 候选 Cloudflare Workers AI；实际使用的提供方始终明示 | 阶段 2 写入 `TechStack.md`，Sin 拍板 |
| Q4 | 预设仓库名单 | 候选 `fetchai/uAgents`、`pallets/flask`、`expressjs/express`、`honojs/hono` | Sin |
| Q5 | Five Ships 徽章的规则来源。公开官网没有提到这个徽章 | 按 5 个版本完成发布与登记执行 | Sin |
| Q6 | 部署域名。深链、分享链接、徽章和 `/u.js` 的 Origin 校验都依赖它 | 未定，文中用 `<site>` 占位 | Sin |
| Q7 | 四个 Agent 的托管平台，以及专家之间是否经 Agentverse Mailbox | 阶段 2 按时延实测决定 | 阶段 2 写入 `TechStack.md` |
| Q8 | 生产环境是否必须配置 `GITHUB_TOKEN` | 建议必须配置。匿名额度每小时 60 次，所有用户共用，撑不住评审期流量 | Sin |
| Q9 | v2 追问是否也开放给 ASI:One 聊天 | 不开放，只在网页提供 | Sin |
| Q10 | 繁体中文用户映射到简体中文是否可接受 | 可接受，本期不做繁体 | Sin |

### 10.1 起草时做出的决定

以下决定不在需求纪要原文中，起草时为了让需求自洽而补上。请 Advisor 重点审查。

| ID | 决定 | 理由 |
| --- | --- | --- |
| D1 | `/tour/<owner>/<repo>` 路由在 v1 上线，v2 只在它上面加分享功能 | ASI:One 深链在 v1 就需要一个能直达某仓库结果的地址，一个路由同时服务两者 |
| D2 | `Coordinator` 不调用 LLM，聊天回复用模板拼装 | 省掉一次 LLM 调用，保住 15 秒预算 |
| D3 | 可引用路径限定为送进 prompt 的 `citablePaths` | 模型只能看到这些路径；完整文件树不用在 Agent 之间传，消息体可控 |
| D4 | 切换语言时只改写文字，系统图结构不变 | 用户切语言后看到的是同一张图 |
| D5 | 缓存结果标「回放」并展示原始运行记录，另设 **实时重跑** | 预设仓库要 1 秒出图，又不能用假动画冒充实时运行 |
| D6 | `Coordinator` 写缓存前再跑一次 5.6 校验 | 防止有缺陷的专家输出污染缓存，代价只是一次本地计算 |

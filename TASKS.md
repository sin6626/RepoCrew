# TASKS

> 串行执行：从上到下逐条推进，同一时刻只有一个写手（`[Main]` 或 `[UI]`）修改工作区。
> 状态标记：`[ ]` 待办；`[x]` Reviewer 通过并已提交；`[!]` Reviewer 5 轮未过，附未解问题记录。
> 依据：`PRD.md` 已冻结 v1.0；`TechStack.md` 已锁定。本文件已按 Advisor 硬节点 (a) 的 MF1 到 MF10 修订。

## 执行规则

- 队列：M1、S1、M2 到 M9、U1 到 U4。G-A 和 G-B 是触发式闸门，资源到位后在当前任务收尾时插到队首。G-C 收尾。S1 是 Sin 的 5 分钟人工节点，不占队列。
- 每条写码任务的验收分两栏：
	- **离线验收**：Reviewer 放行的唯一依据。只用本机、假 LLM、夹具和公开匿名接口，不需要 Sin 提供任何资源。
	- **延后实测**：依赖 Sin 的密钥、账号或放行的检查，登记到 G-A、G-B 或 G-C，在那里收口。延后实测不阻塞队列。
- 每条任务离线验收的第一行都是 `bash ops/check.sh` 退出码为 0。
- 每条任务完成后，执行方把三样东西交给 Reviewer：本条任务原文、精确的 `git diff` 范围、实测证据（命令输出、测试结果或截图路径）。Reviewer 单条上限 5 轮，第 2 次打回触发 Advisor 硬节点 (b)。Reviewer 给出 `VERDICT: PASS` 后才勾选 `[x]`。
- 每条任务通过后单独提交，中文 Conventional Commits，不加 `Co-Authored-By`。
- `[Main]` 任务：改接口、改 schema、改路由前先跑 `pstack:architect`；改共享逻辑前先跑 `pstack:blast-radius`；单文件 ≤ 1000 行；不吞错；提交前跑 `pstack:deslop` 和 `pstack:no-comments`。
- `[UI]` 任务：高速迭代免 Ryugi 画板，按 `TechStack.md` 方向 A 制图台双主题规范直接实现，并在真实浏览器里自查。严格执行 `sin-workflow` 的 `ui-rules.md`。只能改本条「范围」里列出的文件；需要改逻辑层或脚本时，停下来交回 `[Main]`。
- 开发联调一律用 dev profile（`REPOCREW_PROFILE=dev`，端口 8100 到 8103 和 8797，不开 Mailbox，读 `agents/.env.dev`，缓存在 `agents/.cache/`）。dev 结果永远不进生产缓存。
- 本机 `gh auth token` 带写权限。需要临时提高 GitHub 匿名额度时，只能作单条命令的环境变量 `GITHUB_TOKEN="$(gh auth token)" ...`，不得写进任何 `.env`，不得进日志。生产只用 Sin 给的只读 fine-grained token。
- 上线红线：部署到生产域名、改 DNS、对外发布的步骤，先等 Sin 明确放行。

## UI 通用禁碰清单

每条 `[UI]` 任务都必须遵守以下全部条目。

| ID | 禁碰内容 | 对应文件或行为 |
| --- | --- | --- |
| P1 | Fetch.ai uAgents 多 Agent 编排与 ASI:One 推理管线契约 | `agents/**` 全部文件 |
| P2 | GitHub 只读抓取与真实文件路径锚定 | 文件链接和 Agent 资料页链接只用 `web/src/lib/links.ts` 生成；不把 LLM 文本里的任何 URL 渲染成链接（PRD 8.4） |
| P3 | 四语种自动检测与一键切换状态契约 | `web/src/lib/i18n.ts`（检测顺序、`repocrew.lang`、`<html lang>`、URL `lang` 同步）。UI 可以在 `web/src/i18n/*.ts` 里加键和改文案 |
| P4 | 漫游图节点与连线数据模型、5 步导览状态机 | `web/src/lib/graph.ts`、`web/src/lib/tour.ts`、`web/src/lib/contract.gen.ts` |
| P5 | Merry Shipmas 官方遥测 | `agents/repocrew/fetch_users_ping.py`；`/u.js` 只由 `web/vite.config.ts` 在生产构建时注入 |
| P6 | 接口、运行编排与深链路由契约 | `web/functions/**`、`shared/**`、`web/src/lib/` 下的 `api.ts`、`useRunEvents.ts`、`run.ts`、`route.ts`、`repoInput.ts`、`errors.ts`、`links.ts`、`agents.ts`；`/tour/<owner>/<repo>?lang=&sha=` 的行为 |
| P7 | 回放不伪造进度（PRD 5.8） | 动效只在 `useRepoRun().isLive` 为真时触发；缓存结果只做 ≤ 200ms 淡入 |
| P8 | 工程与检查脚本 | `web/scripts/**`、`ops/**`、`web/vite.config.ts`、`web/wrangler.toml`。`web/package.json` 只能加 `TechStack.md` 5.1 列出的包 |

`web/index.html` 除了 `/u.js` 注入点，归 UI。M9 通过后，`web/src/App.tsx` 和 `web/src/main.tsx` 归 UI。

## Sin 需要准备的外部资源

| 资源 | 用于 | 最晚 |
| --- | --- | --- |
| Agentverse 登录、Inspector 里点 **Connect**、注册 handle `repocrew`（备选 `repo-crew`、`repocrew-ai`）、把 `agents/.env` 里的 4 个 seed 存进密码管理器 | S1 | 12/14 上午 |
| `GITHUB_TOKEN`：fine-grained，只读公开仓库，不授予任何权限，过期日 ≥ 2026-12-31 | G-A | 12/14 上午 |
| `ASI_ONE_API_KEY`；Fallback 账号（Cerebras 或 Groq）与 `FALLBACK_API_KEY` | G-A | 12/14 上午 |
| 看 `.workflow/gates/g0-egress.md`，决定要不要预开美区云主机 | G-B 的后备 | 12/14 上午 |
| Cloudflare：`sin6626.me` 托管、KV 命名空间、`CF_ACCOUNT_ID`、`CF_KV_NAMESPACE_ID`、`CF_KV_API_TOKEN`（只授予该命名空间写权限） | G-B | 12/14 下午 |
| Cloudflare：`CLOUDFLARE_API_TOKEN`（Pages 编辑权限）或在本机 `wrangler login` 一次；`cloudflared tunnel login` 浏览器授权；安装 LaunchDaemon 的 `sudo` | G-B | 12/14 晚上 |
| 生产部署放行 | G-B、G-C | 12/14 晚上 |
| `/ms/build` 保存 `https://repocrew.sin6626.me` 后点 **Connect your app**，拿到 `MS_PROJECT_ID`、`MS_INGEST_KEY` 和项目 slug | G-C | 12/15 下午 |
| Builder MCP 登记、对外发帖、去给 2 条 notes（PRD 第 9 节 M1、U1、M2）；最后手动重启 Mac Mini 做恢复测试 | G-C | 12/15 晚上 |

## 写码队列

- [x] **M1** `[Main]` 脚手架、依赖锁定、桩 Coordinator、地址脚本与出网探针（原 T01 和 T02 的代码部分）
	- 范围：`agents/requirements.txt`、`agents/.env.example`、`agents/repocrew/__init__.py`、`config.py`、`lang.py`、`coordinator.py`（桩）、`agents/scripts/print_addresses.py`、`agents/tests/`、`agents/AGENTVERSE_README.md`；`web/package.json`、`web/pnpm-lock.yaml`、`web/tsconfig.json`、`web/vite.config.ts`、`web/wrangler.toml`、`web/index.html`、`web/src/main.tsx`、`web/src/App.tsx`（占位）、`web/src/lib/agents.ts`（生成）、`web/scripts/check-hex.sh`；`ops/check.sh`、`ops/run-agent.sh`、`ops/probe-egress.sh`；`.gitignore`、`AGENTS.md`；`.workflow/gates/g0-egress.md`。
	- 内容：
		- `agents/.venv` 用本机 Python 3.14.8 创建，按 `TechStack.md` 3.1 精确锁版本，`pip install --no-cache-dir`。`web/` 用 `pnpm` 装基础运行与检查栈（React、Vite、TypeScript、Tailwind、Vitest、Wrangler），视觉组件留给 U1。
		- 生成不入库的 `agents/.env`（4 个高熵随机永久 seed）和 `agents/.env.dev`（4 个固定测试 seed）。任何日志、报告和终端输出都不出现 seed 明文。
		- `config.py`：`REPOCREW_PROFILE`、`REPOCREW_ENV_FILE`、`REPOCREW_CACHE_DIR`，按 `TechStack.md` 3.2.1 区分端口、Mailbox、环境文件和缓存目录；`SSL_CERT_FILE` 未设置时指向 `certifi.where()`。
		- `lang.py`：PRD 7.7 聊天语言检测，以及 4 语用法说明。
		- `coordinator.py` 桩：收到 `ChatMessage` 立即回 `ChatAcknowledgement`，文本非空时回对应语言的用法说明；回复内容由一个函数产出，M8 在这里接真实管线。
		- `print_addresses.py`：打印 4 个 `agent1q...` 地址和 Agentverse 资料页 URL；`--ts` 用 prod 地址生成 `web/src/lib/agents.ts`。
		- `ops/run-agent.sh <name>`：与主机无关的启动脚本，支持 `REPOCREW_PYTHON` 和 `REPOCREW_ENV_FILE`。
		- `ops/check.sh`：聚合 pytest、`tsc --noEmit`、vitest、`web/scripts/check-hex.sh`；`ops/check-contract.sh` 和 `web/scripts/check-i18n.ts` 存在时一并执行。
		- `ops/probe-egress.sh`：在交互 shell 里测 `api.github.com`、`raw.githubusercontent.com`、`api.asi1.ai` 的新建连接和复用连接时延，写 `.workflow/gates/g0-egress.md`。不修改、不关闭 Sin 的代理设置。
	- 离线验收：
		- `bash ops/check.sh` 退出码为 0。
		- pytest 直接调用 handler：回 `ChatAcknowledgement`，4 种语言的消息各收到对应语言的用法说明，空文本不回复。
		- 连续运行两次 `print_addresses.py`，4 个地址完全相同，输出里没有 seed。
		- `bash ops/probe-egress.sh` 生成 `.workflow/gates/g0-egress.md`。
		- `git status --porcelain` 和 `git ls-files` 里没有 `.env`、`.env.dev`、`.venv`、`node_modules`。
	- 延后实测：S1 里在 ASI:One 发消息收到 ack 和用法说明。

- [ ] **S1** `[Sin]` Agentverse 注册与桩常驻（5 分钟，不占队列）
	- Sin：Agentverse 登录；在 Agent Inspector 里点 **Connect**；注册 handle；把 4 个 seed 存进密码管理器。
	- Main 随后插队完成：建生产 worktree（例如 `~/RepoCrew-prod`，检出 M1 的 commit）；用用户级 `~/Library/LaunchAgents` 让 prod profile 的 `Coordinator` 桩常驻，plist 只封装 `ops/run-agent.sh coordinator`。
	- 验收：在 ASI:One 用 `agent1q...` 地址发中文和英文各一条，1 秒内收到 ack，3 秒内收到对应语言的用法说明；`launchctl kickstart -k` 之后地址不变。

- [x] **M2** `[Main]` 契约、零幻觉校验、语言比例与共享夹具（原 T03 和 T04）
	- 范围：`agents/repocrew/models.py`、`validate.py`、`lang.py`、`agents/scripts/export_schema.py`、`shared/contract.schema.json`、`shared/fixtures/`、`web/src/lib/contract.gen.ts`、`ops/check-contract.sh`、`agents/tests/`。
	- 内容：
		- PRD 5.3 全部类型、5.4 全部 Agent 消息（含 v2 的 `AskRequest`、`AskChunk` 和 v3 的 `DuelRequest`、`DuelResponse`）、`StageEvent`、网页接口入参与响应、`ErrorCode`。GitHub 限流的恢复时间用 `retryAfterSec` 承载。
		- PRD 5.6 的 V1 到 V8、V6 四步级联修复、`keptFiles` 少于 15 时放宽下限、`nodeIds` 三步回填、剔除 LLM 文本里的 URL；7.4 的四语比例阈值；`localize` 的键集合比较。
		- `shared/fixtures/`：4 语同结构的 10 节点 24 连线 `Analysis`；一份 `partial`；一份 3 节点小仓库；`StageEvent[]` 序列，覆盖冷启动、`partial`、每个错误码和 `localize`。
	- 离线验收：
		- `bash ops/check.sh` 退出码为 0，其中包含 `ops/check-contract.sh`。
		- 每个模型 JSON 往返一致。
		- 每条校验规则至少一个通过用例和一个失败用例；V6 用「删一个节点牵连连线、导览焦点和发现」的夹具验证修复顺序；四语比例各有一个混入外文产品名的边界用例。
		- `shared/fixtures/` 全部通过 `models.py` 和 `validate.py`。
		- 信封体积：对照本机 `uagents_core` 源码确认 payload 的编码方式（预期 base64，体积约 ×1.33），用制表符和引号密集的最坏内容按 PRD 8.2 上限构造 `AuditRequest`，量完整信封体积 ≤ 256 KB。
	- 延后实测：无。

- [x] **M3** `[Main]` Scout：GitHub 抓取与裁剪（原 T05）
	- 范围：`agents/repocrew/github.py`、`agents/repocrew/scout.py`（处理逻辑和命令行入口）、`agents/tests/`。
	- 内容：PRD 8.1 调用预算，`Coordinator` 用的 `commits/HEAD` 函数也放这里；进程级长连接 `httpx` 客户端；`raw` 请求带 Token；剩余额度低于 50 停止冷启动；404、409、403、429、5xx 映射；8.2 忽略规则、`repo_no_code`、片段优先级与全部上限；`treeSummary` ≤ 16 KB；`citablePaths` ≤ 600 条且 ≤ 32 KB；`truncated`；同主机重定向最多 2 跳；单文件超过 512 KB 停止读取；prod profile 没有 Token 时拒绝启动；只访问两个 GitHub 主机，路径段全部 URL 编码。
	- 离线验收：
		- `bash ops/check.sh` 退出码为 0。
		- respx 用例覆盖每个错误码和每条上限。
		- 用匿名额度真跑 4 个预设仓库和 `sindresorhus/awesome`：前 4 个输出覆盖率，全部上限满足；`sindresorhus/awesome` 返回 `repo_no_code`；每个预设随机抽 10 条 `citablePaths` 请求 GitHub 全部返回 200；`Scout` 每次分析的 REST 调用 ≤ 3 次。匿名额度不够时按执行规则临时用 `gh auth token`。
	- 延后实测（G-A）：用 Sin 的只读 Token 重跑同一组仓库。

- [x] **M4** `[Main]` LLM 客户端、Architect 与 Auditor 处理逻辑、假 LLM（原 T06）
	- 范围：`agents/repocrew/llm.py`、`agents/repocrew/prompts/`、`agents/repocrew/architect.py`、`agents/repocrew/auditor.py`（处理逻辑，进程接线在 M5）、`agents/tests/fake_llm.py`、`agents/tests/`。
	- 内容：
		- `AsyncOpenAI` 进程级长连接，`max_retries=0`，流式；首 token 3 秒没到切 Fallback；JSON 解析失败切 Fallback 重试 1 次；pydantic schema 转 `json_schema` strict 的函数；`extra_body={"enable_thinking": False}`；端点、模型和 Key 全部读 `ASI_ONE_*` 与 `FALLBACK_*`。
		- prompt：定界块包裹仓库内容；`Excerpt` 每行带行号前缀；每个节点至少引用 1 个有片段的文件；`Auditor` 语气规则；禁止输出 URL 和代码。`generate` 与 `localize`（扁平字典）两种模式，输出全部过 M2 的校验。
		- `agents/tests/fake_llm.py`：约 50 行的 `aiohttp` 服务，OpenAI 兼容，流式回放夹具；有延迟、坏 JSON、首 token 超时三个开关。本地把 `ASI_ONE_BASE_URL` 指向它，生产代码不加任何分支。
	- 离线验收：
		- `bash ops/check.sh` 退出码为 0。
		- respx 流式夹具：首 token 超时切 Fallback；坏 JSON 切 Fallback；Fallback 也失败返回 `llm_unavailable`；`StageRecord.provider` 正确。
		- PRD 8.4 注入夹具：README 要求模型输出外部 URL 并忽略 Schema，结果不含该 URL 且通过校验。
		- 经 `fake_llm.py` 端到端产出一份通过校验的 `map` 和 `audit`，以及一次 `localize`。
	- 延后实测（G-A）：用 `pallets/flask` 的真实快照各跑一次真实 `Architect` 和 `Auditor`。

- [x] **M5** `[Main]` 四进程编排与事件日志（原 T08）
	- 范围：`agents/repocrew/coordinator.py`、`scout.py`、`architect.py`、`auditor.py` 的进程入口，`agents/tests/`。
	- 内容：4 个进程按 profile 监听端口，`RulesBasedResolver` 指向 `127.0.0.1`。`Coordinator` 先调 `Scout`，再并行调 `Architect` 和 `Auditor`，每次调用外包 `asyncio.wait_for`（10、12、10 秒）。事件日志 `seq` 从 0 开始，run 结束后保留 10 分钟。专家发言模板做 4 语。`stage: "run"` 的终态事件带 `runStatus` 和 `analysis`。实现 `partial` 与 `failed`。收集 `Analysis.excerpts` 并去重。`localize` 运行的 `Scout` 记为 `skipped`。
	- 离线验收：
		- `bash ops/check.sh` 退出码为 0。
		- dev profile 加 `fake_llm.py` 真起 4 个进程，冷启动跑 `pallets/flask`：`Scout` 先 `started` 再 `done`，随后 `Architect` 和 `Auditor` 同时 `started`。
		- 停掉 `Auditor` 进程再跑：10 秒后为 `timeout`，run 以 `partial` 结束。停掉 `Scout` 进程再跑：run 为 `failed`，错误码 `agent_timeout`。
		- pytest 用假专家证明超时由 `asyncio.wait_for` 控制，不依赖 uAgents 的 `timeout` 参数。
	- 延后实测（G-A）：dev profile 接真实 ASI:One，对非预设仓库 `expressjs/express` 冷启动一次。

- [x] **M6** `[Main]` 缓存、single-flight、限额与 localize 流程（原 T09）
	- 范围：`agents/repocrew/cache.py`、`agents/repocrew/limits.py`、`agents/repocrew/coordinator.py`、`agents/tests/`。
	- 内容：`REPOCREW_CACHE_DIR` 下的 5 类键（`head`、`snapshot`、`structure`、`analysis`、`latest`）及过期规则。single-flight：同语言请求挂靠在飞的 `runId` 并从 `seq` 0 回放；异语言请求等结构完成后走 `localize`。同一 `sha` 不可覆盖，唯一允许 `audit` 从 `null` 变为有值。`force` 绕过三层缓存，同 `sha` 结果不写缓存。带 `sha` 的请求不调 GitHub，新语言没有缓存时走 `localize`（预热靠这个入口，不可滑）。`retry: "auditor"`。`stale`。PRD 8.7 全部限额与 `retryAfterSec`。每日 LLM 1500 次触顶后只回缓存。不为「localize 滑掉」加任何字段，前端比较 `analysis.lang` 与请求的 `lang`。
	- 离线验收：
		- `bash ops/check.sh` 退出码为 0。
		- 并发 2 个同语言请求只跑 1 次管线。
		- 同 `sha` 的 `force` 运行后，缓存文件修改时间不变。
		- `partial` 经 `retry: "auditor"` 补成 `done`，且 `excerpts` 补进了 `audit` 引用的路径。
		- 第 6 次冷启动返回 `client_rate_limited` 和正数 `retryAfterSec`；全局第 5 个并发冷启动直接拒绝。
		- 带 `sha` 的请求，respx 断言 GitHub 调用次数为 0。
		- respx：403 加限流头且有旧缓存时返回 `analysis` 和 `stale: true`；没有缓存时返回 `github_rate_limited` 和 `retryAfterSec`。
		- `localize` 结果与原结果的节点 id、连线、文件路径完全相同。
	- 延后实测：无。

- [x] **M7** `[Main]` 桥接、KV 写入、Pages Functions 与本地联调脚本（原 T10 和 T11）
	- 范围：`agents/repocrew/bridge.py`、`agents/repocrew/cache.py`（KV 写入）、`agents/repocrew/coordinator.py`（startup 挂载桥接）、`web/functions/`、`web/wrangler.toml`、`web/vite.config.ts`（开发代理）、`ops/seed-local-kv.sh`、`ops/dev-up.sh`、`ops/dev-down.sh`、`agents/tests/`。
	- 内容：`TechStack.md` 3.3 的桥接路由；`X-Bridge-Secret` 不符返回 401；限额键取 `CF-Connecting-IP`；`client_max_size=256 KiB`；`POST /bridge/runs` 按 PRD 5.4 统一响应；事件接口返回 `{ events, done }`。KV 每次运行最多写 2 次；dev 缺 `CF_KV_API_TOKEN` 时跳过并打日志，prod 缺失拒绝启动。Pages Functions 转发到 `BRIDGE_URL`，5 秒连不上返回 `backend_unavailable`，`/api/analysis` 只读 KV。`seed-local-kv.sh` 用 `wrangler kv bulk put --local` 灌 `shared/fixtures/`。`dev-up.sh` 和 `dev-down.sh` 一条命令起停假 LLM、4 个 dev Agent 和 `wrangler pages dev`。
	- 离线验收：
		- `bash ops/check.sh` 退出码为 0。
		- aiohttp 测试客户端：没有密钥返回 401；超大请求体返回 413；`after` 分页正确。
		- respx 断言每次运行的 KV 写入正好 2 次，只写 `analysis` 和 `latest`。
		- `bash ops/dev-up.sh` 后：`curl -X POST localhost:8788/api/runs` 拿到 `runId` 并轮询到 `done`；`bash ops/seed-local-kv.sh` 后 `curl localhost:8788/api/analysis/pallets/flask?lang=en` 返回夹具；停掉 dev `Coordinator` 后同一请求 5 秒内返回 `backend_unavailable`；`bash ops/dev-down.sh` 后端口全部释放。
		- `grep -rEn "asi1|ASI_ONE|api.github.com|OPENAI|FALLBACK" web/functions` 没有命中。
	- 延后实测（G-B）：用 `CF_KV_API_TOKEN` curl Cloudflare REST API，读回生产 KV 里的两个键。

- [x] **M8** `[Main]` 聊天完整路径与遥测接线（原 T14 和 T24 的代码部分）
	- 范围：`agents/repocrew/chat.py`、`agents/repocrew/coordinator.py`、`agents/repocrew/fetch_users_ping.py`（从 `nerdconf/shipmas-starter/fetch-agent` 原样复制）、`web/vite.config.ts`（`/u.js` 注入）、`agents/tests/`。
	- 内容：解析仓库（V1-01 的 4 种格式加裸 `owner/repo`，裸格式先确认 GitHub 存在）；7.7 语言检测；软线回第一张卡片（至少 `Scout` 摘要和深链），完成后追加第二张；完整卡片字段按 V1-07；4 语模板；sender 冷启动限额。遥测只在文本非空的 `ChatMessage` 上调用，没有 `MS_*` 时跳过并打日志。生产构建按 `VITE_MS_PROJECT_SLUG` 注入 `/u.js`。聊天入口的 Mailbox 或直连二选一在 G-B 的 G3 定。
	- 离线验收：
		- `bash ops/check.sh` 退出码为 0。
		- 4 语卡片模板各一份快照测试。
		- 「这个方案 24/7 可用吗，and/or 怎么选」不触发管线，回用法说明。
		- 遥测：空文本和会话控制帧不触发；请求体里没有原始 sender；遥测失败不阻塞回复；缺 `MS_*` 时跳过。
		- `VITE_MS_PROJECT_SLUG=test pnpm -C web build` 产出的 `dist/index.html` 含 `/u.js` 和 `data-project="test"`；`pnpm -C web dev` 的页面不含。
	- 延后实测：G-B 在 ASI:One 实发消息验 V1-07；G-C 验 `/ms/build` 显示 `Connected · live`。

- [x] **M9** `[Main]` 前端逻辑层（受保护核心，原 T15 加 MF8）
	- 范围：`web/src/lib/` 下的 `api.ts`、`useRunEvents.ts`、`run.ts`、`route.ts`、`repoInput.ts`、`errors.ts`、`graph.ts`、`tour.ts`、`links.ts`、`agents.ts`（重新生成）、`i18n.ts` 及其测试；`web/src/i18n/en.ts`；`web/scripts/check-i18n.ts`；`web/src/App.tsx`（不带样式的占位，用于消费者冒烟）。
	- 内容：
		- `api.ts`：封装 PRD 5.4 的网页接口；开发环境打印每次调用的状态码、方法、URL、参数、请求头和响应体，生产构建不打印。
		- `useRunEvents.ts`：每 500 毫秒按 `after` 轮询，按 `seq` 排序去重，`done` 后停止。
		- `run.ts`：`useRepoRun(repo, lang, sha?)` 返回 `{ phase, isLive, stages, notes, map, audit, analysis, stale, error, retryAfterSec }`，以及 `rerun()` 和 `retryAuditor()`。它负责：先 `GET /api/analysis`，未命中回落 `POST /api/runs`；拿 `runId` 轮询；`Architect` 完成先给 `map`，`Auditor` 完成再给 `audit`；回放、实时和 `stale` 的判定；切语言带 `sha`。
		- `route.ts`：匹配 `/` 和 `/tour/:owner/:repo`，解析 `lang` 和 `sha`，用 `history.pushState` 导航。
		- `repoInput.ts`：V1-01 的格式与正则。`errors.ts`：每个错误码到恢复动作的映射。
		- `graph.ts`：`Analysis` 转 React Flow 节点和连线，dagre 分层布局，卡片固定 240×88；`map` 和 `audit` 都在时才聚合节点角标；派生函数 `neighborhood(nodeId)`、`excerptFor(path)`、`citedLines(path)`。
		- `tour.ts`：导览纯状态机，进入时由 UI 传入当前视口，退出时返还；5 步、上一步和下一步、自动播放每 5 秒、点节点暂停。
		- `links.ts`：`fileUrl(repo, ref)` 按 V7 拼锁定 commit 的 GitHub 链接，`agentProfileUrl(address)`，路径段做 URL 编码。
		- `agents.ts`：`print_addresses.py --ts` 生成的 4 个 prod 地址常量。
		- `i18n.ts`：PRD 7.1 检测顺序、`repocrew.lang`、`<html lang>`、`history.replaceState` 同步 `lang`、`Dict` 类型、`t()`、`Intl` 格式化。`en.ts` 只种逻辑层用的键：错误码和语言名。
		- `check-i18n.ts`：空值检查；`web/src/components/` 下出现中日韩字符即失败。
	- 离线验收：
		- `bash ops/check.sh` 退出码为 0，其中包含 `check-i18n.ts`。
		- vitest：`repoInput` 覆盖 V1-01 的 3 个非法输入和 4 种合法格式；`useRunEvents` 乱序和重复事件去重；`graph` 对同一结构的 4 种语言输出完全相同的坐标；`tour` 覆盖第 1 步上一步不可用、第 5 步停止自动播放、点节点暂停、退出返还视口；`i18n` 检测顺序 4 种情况；`links` 的编码。
		- 消费者冒烟：不带样式的占位 `App.tsx` 在 `ops/dev-up.sh` 加 `ops/seed-local-kv.sh` 环境下，跑通预设回放、冷启动直播和导览步进各一次，截图或日志作证据。
	- 延后实测：无。

- [x] **U1** `[UI]` 双主题 token、字体、顶栏与首页（原 T16 和 T17）
	- 范围：`web/src/theme/`（`tokens.css`、主题 store、`repocrew-paper` 和 `repocrew-blueprint` 两个 Shiki 主题）、`web/index.html`（防 FOUC 脚本）、`web/src/components/ui/`（`pnpm dlx shadcn@4.24.1` 初始化 Base 版及所需组件）、`web/src/components/TopBar.tsx`、`web/src/components/home/`、`web/src/App.tsx`、`web/src/main.tsx`、`web/src/i18n/*.ts`、`web/package.json`（只加 `TechStack.md` 5.1 列出的包）、字体引入。
	- 设计依据：高速迭代免 Ryugi 画板，按 `TechStack.md` 方向 A 制图台双主题规范直接实现，并在真实浏览器里自查。本条对应 6.2、6.5、6.6 的首屏、6.8、6.9。
	- 内容：两套主题与切换器；语言切换器只调用 `i18n.ts`；首屏图纸、仓库输入框（校验用 `repoInput.ts`）、4 张文字预设卡片 A-01 到 A-04（`fetchai/uAgents` 第一张），点击后交给 `useRepoRun`。
	- 禁碰：P1 到 P8 全部。
	- 离线验收：
		- `bash ops/check.sh` 退出码为 0。
		- V1-01 的界面验收项。「停掉 Mac Mini 服务时预设 1 秒出图」在本地用「`dev-down` 后只留 `wrangler pages dev` 与本地 KV」模拟。
		- 两套主题各刷新 10 次，首帧不先闪成另一套颜色；切换主题没有残留旧色。
		- 键盘能操作两个切换器，焦点环可见；切换语言后 `<html lang>` 和 URL 的 `lang` 同步。
		- 4 张正交截图：1440 浅色 zh、1440 暗色 en、375 浅色 ja、375 暗色 ko，放 `.workflow/sweep/selfcheck/U1/`。
	- 延后实测（G-C）：生产环境停掉 Mac Mini 服务后预设 1 秒出图。

- [x] **U2** `[UI]` 制图台画布与 J2 直播页（原 T18 和 T19）
	- 范围：`web/src/components/canvas/`、`titleblock/`、`notes/`、`banners/`、`errors/`、`web/src/components/AgentText.tsx`、`web/src/i18n/*.ts`。
	- 设计依据：高速迭代免 Ryugi 画板，按 `TechStack.md` 方向 A 制图台双主题规范直接实现，并在真实浏览器里自查。本条对应 6.4 和 6.6 的节点卡、连线、标题栏、说明栏。
	- 内容：`<ReactFlow forceColorMode={resolvedTheme}>`；节点卡 240×88；窄角实心箭头；连线标签打断连线；两层网格；缩放 0.25 到 2；**适应视图**；非焦点节点变 `construction` 虚线框。标题栏（形状和笔色、地址缩略加复制、耗时、模型名、图号 `fullName@短 sha`、回放标签、`Coordinator ↗`）；说明栏用 `<AgentText>`；**实时重跑**；**在 ASI:One 与 @repocrew 对话** 与复制提示词；覆盖率横幅、`stale` 横幅、语言回退提示（`analysis.lang` 与请求语言不同时）；每个错误码的错误卡。数据全部来自 `useRepoRun`、`graph.ts`、`links.ts`、`agents.ts`。
	- 禁碰：P1 到 P8 全部。
	- 离线验收：
		- `bash ops/check.sh` 退出码为 0。
		- V1-02、V1-03 和 V1-08 的界面验收项。
		- 用 `shared/fixtures/` 的事件序列回放直播：`Architect` 和 `Auditor` 在标题栏同时进入 `started`；回放状态没有进度动画。
		- 每个错误码用夹具渲染一次并截图。
		- `<AgentText>` 渲染含 URL 的发言时，DOM 里没有 `<a>`。
		- 切换主题后视口不动。
		- 4 张正交截图放 `.workflow/sweep/selfcheck/U2/`。

- [x] **U3** `[UI]` 修订表、节点详图抽屉与 5 步导览（原 T20 和 T21）
	- 范围：`web/src/components/revisions/`、`drawer/`、`tour/`、`web/src/theme/shiki.ts`、`web/src/i18n/*.ts`。
	- 设计依据：高速迭代免 Ryugi 画板，按 `TechStack.md` 方向 A 制图台双主题规范直接实现，并在真实浏览器里自查。本条对应 6.3、6.6 的修订表、抽屉、导览和 6.7。
	- 内容：修订表（**重试** 调用 `retryAuditor()`）；静态修订云；Base UI Drawer 440px，Shiki 用 `shiki/core` 加 JS 正则引擎、语言包按扩展名懒加载、双主题靠 CSS 变量，引用行用 `citedLines()`；没有片段时只显示 `fileUrl()` 链接和「未读取该文件源码」；上下游高亮用 `neighborhood()`。导览状态全部来自 `tour.ts`：详图索引圈、左下讲解面板固定 6 行高、按钮固定在面板左缘、键盘 ← → 空格 Esc、`fitView` smooth 720ms、减少动态效果时直接跳转、点节点立即打断。
	- 禁碰：P1 到 P8 全部。
	- 离线验收：
		- `bash ops/check.sh` 退出码为 0。
		- V1-04 和 V1-05 的全部验收项，抽屉 300ms 内打开。
		- 切换主题时代码块不重新高亮：切换前后是同一个 DOM 节点。
		- `ls web/dist/assets | grep -i wasm` 没有命中；首屏没有请求 Shiki 语言包，打开抽屉后才请求。
		- 4 种语言下讲解面板高度相同，控件位置不动。
		- 4 张正交截图放 `.workflow/sweep/selfcheck/U3/`。

- [x] **U4** `[UI]` 375px、双主题与四语全量自查（原 T22）
	- 范围：U1 到 U3 涉及的 UI 组件和样式文件，只做修正。
	- 设计依据：高速迭代免 Ryugi 画板，按 `TechStack.md` 方向 A 制图台双主题规范直接实现，并在真实浏览器里自查。本条对应第 8 节的自查矩阵。
	- 内容：在 1440px 和 375px、`light` 和 `dark`、4 种语言下走完 J1 和 J2。375px 下抽屉是底部弹层，标题栏收成底部一行，可点区域 ≥ 44×44。
	- 禁碰：P1 到 P8 全部。
	- 离线验收：
		- `bash ops/check.sh` 退出码为 0。
		- 16 种组合的截图放 `.workflow/sweep/selfcheck/U4/`，每种都没有横向滚动、文字裁切、元素重叠和异常换行，间距落在 4px 网格上。
		- 只用键盘能走完 J1。开启减少动态效果时镜头没有插值动画。
		- 验色前已对 localhost 关闭 `Profile 6` 的暗色扩展，或使用干净的 profile。

## 触发式闸门

- [ ] **G-A** `[Main]` ASI:One 与 GitHub 实测（原 T07，及 M3、M4、M5 的延后实测）
	- 触发：`GITHUB_TOKEN`、`ASI_ONE_API_KEY`、`FALLBACK_API_KEY` 到位。到位即插到队首。
	- 范围：`agents/scripts/gate_asi_one.py`、`.workflow/gates/g1-asi-one.md`、`PRD.md` 5.5（只做数值校准）、`TechStack.md` 3.6 和 3.8；G1 结果要求时修改 `agents/repocrew/llm.py`。
	- 内容：按 `TechStack.md` 第 9 节 G1 执行；M3、M4、M5 的延后实测。全部在 dev profile 下跑，结果只进 dev 缓存。
	- 验收：
		- 报告写明：structured output 能否与 `stream=True` 共存；`asi1-mini` 和 `asi1` 各在 4 个预设上跑 2 次的严格 JSON 合格率；首 token 时延和输出速率的 p50 与 p95。
		- 选定的模型写进 `TechStack.md` 3.6；`PRD.md` 5.5 数值回写，修订记录登记一行。
		- 4 个预设的 `Scout` 用只读 Token 跑通；`pallets/flask` 的真实 `Architect` 和 `Auditor` 输出通过校验；`expressjs/express` 的 dev 冷启动跑通。
		- V3-M1 的延后实测（Advisor (d) R1）：真实 `Auditor` 对 3 组 `DUEL_PRESETS` 各出 4 语结论，记录每次是否通过 `validate_verdict`，重点看中日韩结论因保留英文项目名和路径而被 `language_ok` 误判为 `llm_invalid_output` 的比例；结论人工读一遍再进 dev 缓存。
	- 进展（12/15）：真实 `asi1-mini` 与 Workers AI Fallback 已实测，数据与修复见 `.workflow/gates/ga-live-probe.md`。已完成：structured output 与流式可共存、TTFT 与输出长度、`max_tokens` 与阶段超时校准、PRD 5.5 回写、`pallets/flask` 和 `honojs/hono` 的真实 `Architect` 与 `Auditor`、Repo Duel 4 语结论（`language_ok` 8/8）。未完成：只读 `GITHUB_TOKEN` 下 4 个预设的 `Scout`，`asi1` 在 4 个预设上的合格率，`expressjs/express` 的 4 进程 dev 冷启动。

- [ ] **G-B** `[Main]` 生产骨架、G2 与 G3（原 T12 和 T13）
	- 触发：Sin 放行生产部署，Cloudflare 资源与 `sudo` 到位。
	- 范围：`ops/launchd/`、`ops/cloudflared/config.example.yml`、`ops/gate-cold-start.sh`、`.github/workflows/gate-us-egress.yml`、`.workflow/gates/g2-us-egress.md`、`.workflow/gates/g3-chat-entry.md`、`PRD.md` 5.5（聊天软线）、`TechStack.md` 第 9 节（结论）。
	- 内容：生产 worktree 切到放行的 commit；5 个 LaunchDaemon（替换 S1 的用户级 LaunchAgent）；具名 Tunnel；`wrangler pages deploy` 直传；Pages 绑定 `REPOCREW_KV`、`BRIDGE_URL`、加密的 `BRIDGE_SECRET`；macOS 防火墙隐身模式。生产冒烟和 G2 一律用非预设仓库 `expressjs/express`。G2 按 `TechStack.md` 第 9 节：本机基线 3 次，Actions 7 个作业 `max-parallel: 1` 各串行 3 次。G3 测 Mailbox 往返、第二张卡片渲染和 256 KB 消息，并定聊天入口。
	- 验收：
		- 用 `kill` 结束任一 Agent，10 秒内被拉起，地址不变。
		- `curl -i https://api-repocrew.sin6626.me/bridge/runs` 不带密钥返回 401；从外网访问 8001 到 8003 不通。
		- 生产 `POST https://repocrew.sin6626.me/api/runs` 冷启动 `expressjs/express` 跑完，随后 `GET /api/analysis/expressjs/express?lang=en` 返回同一个 `runId`；用 `CF_KV_API_TOKEN` curl 读回 KV 的两个键。
		- G2 报告给出 p50、p95、失败率和 Go/No-Go 结论；不通过时在本条下追加迁移任务并通知总控。
		- G3 报告给出往返时延、第二张卡片是否渲染、256 KB 消息是否送达和聊天入口的选择；聊天软线回写 `PRD.md` 5.5。
		- ASI:One 实发消息通过 V1-07 的验收。
		- 在本条下记录骨架完成时间。

- [ ] **G-C** `[Main]` 预设预热、遥测实连与 v1 发布（原 T23、T24 的实连部分和 T25）
	- 触发：U4、G-A、G-B 都通过。
	- 范围：`agents/scripts/warm_presets.py`、`SHIP-LOG.md`（新建）、`.workflow/gates/v1-acceptance.md`、`agents/AGENTVERSE_README.md`（定稿）。
	- 内容：
		- `warm_presets.py --replace`：运维专用，不经桥接暴露。删除本机对应键并覆盖 KV 键后重跑；`baseLang` 定为 `en`，其余 3 种语言用 `localize` 生成；`provider` 不是 `asi-one` 的结果不落盘。
		- Sin 看 4 语截图锁定预设名单（PRD V1-01）。
		- `/u.js` 实连，`/ms/build` 显示 `Connected · live`。
		- 逐条跑 PRD 6.1 的必达清单和 V1-01 到 V1-10 的验收；停掉 Mac Mini 上的 `cloudflared` 和 4 个 Agent，验证预设 1 秒出图。
		- 写 `SHIP-LOG.md` 的 v1 条目，列出从官方 starter 复制的文件（PRD M3）。
	- 验收：
		- 16 个 `GET /api/analysis/<owner>/<repo>?lang=<lang>` 全部 200，`stages[].provider` 全为 `asi-one`；同一预设 4 种语言的节点 id 集合相同；预热的 KV 写入总数 ≤ 32 次。
		- `.workflow/gates/v1-acceptance.md` 里每条验收项都有结论和证据路径；没达成的项写进下方 v2 区块。
		- `SHIP-LOG.md` 有 v1 条目，Builder MCP 已登记。
		- 全部提交并推送之后，最后一步由 Sin 手动重启 Mac Mini：不登录，对非预设仓库冷启动成功（V1-10，PRD 第 9 节 F7）。只验进程被拉起不算通过。

## 后续里程碑（v1 交付后再细拆）

### v2：追问与分享（截止 12/17 12:00）

串行推进，顺序为 V2-M1、V2-M2、V2-U1、V2-U2，每条都要经 Reviewer 通过后再勾选并推送。

- [x] **V2-M1** `[Main]` 后端指着图追问管线（PRD V2-01）
	- 范围：`agents/repocrew/ask.py`（新建）、`models.py`（`AskRequest`、`AskChunk`、`AskAnswer`、`StageEvent.answer`）、`prompts/`、`llm.py`（纯文本流式）、`scout.py`、`architect.py`、`auditor.py`、`coordinator.py`、`bridge.py`、`limits.py`、`lang.py`、`web/functions/api/ask/index.ts`、`agents/tests/fake_llm.py`、`agents/tests/`，以及重新生成的 `shared/contract.schema.json` 与 `web/src/lib/contract.gen.ts`。
	- 内容：
		- 入口：`POST /api/ask` 经 `forward()` 转到 `POST /bridge/ask`，返回 `{ runId }` 或 `{ error, retryAfterSec }`；回答经已有的事件接口分块返回，`status` 为 `message`。
		- 守卫：沿用 B1，只回答本机已缓存 `analysis` 与 `snapshot` 的 `repo`、`sha`；问题 1 到 500 字符；`history` 只保留最近 6 轮并截断；`nodeId` 必须在 `map.nodes` 里；专家只能是 `scout`、`architect`、`auditor`。
		- 三专家：`Scout` 回答文件和结构的事实问题，并最多再读 5 个与该节点目录相关、尚未有片段的文件，规则同 8.2（只读 `citablePaths`、512 KB、SSRF 白名单）。`Architect` 回答设计和数据流，`Auditor` 回答风险和改进。
		- 回答语言跟随 `lang`；仓库数据和提问各用随机 nonce 定界。
		- 校验：流式分块先剔除 URL；终态 `run` `done` 事件带 `answer`（全文、`citations`、`Scout` 新读的片段、模型名），引用逐条过 V1 和 V2，`Coordinator` 再用同一模块复核一遍。
		- 限额：单 IP 每 10 分钟 20 问、每日 LLM 1500 次、并发保护，`finally` 归还；超限返回 `client_rate_limited` 和 `retryAfterSec`。
		- 专家与 `Coordinator` 之间沿用 sync 消息，用 `after` 游标增量拉取，不新增端口。
	- 离线验收：
		- `bash ops/check.sh` 退出码为 0（含 `check-contract.sh` 和 Functions 违禁词检查）。
		- 覆盖：三专家路由与 4 语回答；`Scout` 补读 ≤ 5 个文件且守 SSRF 和 512 KB；V1、V2 剔除幻觉路径、越界行号和 URL；6 轮裁剪与非法输入拒绝；追问限额与每日 LLM 触顶；桥接 401、413、`X-Client-IP` 分桶。
		- 变异验证至少覆盖：未知 `sha`、幻觉路径、限额、5 文件上限。
	- 延后实测（G-A）：接真实 ASI:One 测首块 p50 ≤ 4 秒、完整回答 p50 ≤ 10 秒。
	- 与 PRD 8.6 的偏差：`Scout` 进程为回答追问也读取 LLM Key。

- [x] **V2-M2** `[Main]` 边缘分享能力与前端逻辑层（PRD V2-02、V2-03、V2-04）
	- 范围：`web/functions/badge/[owner]/[repo].ts`、`web/functions/tour/` 的 OG 改写、`web/src/lib/ask.ts`、`web/src/lib/share.ts` 及其测试。
	- 内容：`GET /badge/:owner/:repo.svg` 只读 KV，≤ 5 KB，`Cache-Control: max-age=3600`，不触发分析；Pages Functions 用 `HTMLRewriter` 按 `lang` 输出 `og:title` 和 `og:description`（取 `headline`）；`ask.ts` 封装追问请求、6 轮上下文与分块拼接；`share.ts` 生成分享链接（带 `lang` 和 `sha`）、徽章 Markdown 与 ≤ 2000 字符的架构摘要。

- [x] **V2-U1** `[UI]` 指着图追问界面，以及分享、徽章和架构摘要的一键复制
	- 内容：抽屉内针对节点追问（默认 `Architect`）、全局针对仓库追问、三专家切换、标签页内 6 轮上下文；引用路径一律经 `links.ts` 渲染成锁定 commit 的链接；超限显示剩余等待时间；复制分享链接、徽章 Markdown 和架构摘要。

- [x] **V2-U2** `[UI]` 只在 `isLive` 时触发的签名动效，以及双端四语自查
	- 内容：连线流动墨点、连线逐笔画出、修订云绘制动画，只在 `isLive` 时触发，`prefers-reduced-motion` 时关闭；回放不伪造进度（P7）；1440 和 375、双主题、4 语自查。

v1 可滑项仍记在这里：异语言请求撞上在飞 run 时的排队逻辑、指挥条直播 `localize` 的界面、任意仓库的翻译质量调优、V1-10 的评审期自测，以及 G-C 验收报告里未达成的项。

### v3：Repo Duel，Shelled AI Power-Up（截止 12/18 23:59）

- PRD V3-01 双仓库架构对比：`DuelRequest`、`DuelResponse`、`POST /api/duel`、`/duel/...` 路由、两画布并排、两个代码计算维度、一段 `Auditor` 对比结论。
- PRD V3-02 Shelled AI 融合：`sin6626/RepoCrew` 连接 Shelled，至少一个版本通过 Shelled 交付；Sin 发 3 行私密反馈。
- 前置：Sin 在 12/14 前到 `app.merryshipmas.com` 查 Shelled playbook 原文。

串行推进，顺序为 V3-M1、V3-U1，每条都要经 Reviewer 通过后再勾选并推送。V3-02 由 Sin 在晚间自行完成。

- [x] **V3-M1** `[Main]` 后端双仓对比管线与前端受保护逻辑层（PRD V3-01）
	- 范围：`agents/repocrew/duel.py`（新建）、`models.py`（`DuelMetrics`、`DuelResult`、`StageEvent.duel`，`DuelRequest.auditA`/`auditB` 可空）、`prompts/`、`auditor.py`、`coordinator.py`（`DuelService`）、`cache.py`、`limits.py`、`lang.py`、`bridge.py`、`validate.py`、`web/functions/api/duel/index.ts`、`agents/tests/fake_llm.py`、`agents/tests/`、`shared/fixtures/duel-metrics.json`、重新生成的 `shared/contract.schema.json` 与 `web/src/lib/contract.gen.ts`，以及 `web/src/lib/route.ts`、`api.ts`、`duel.ts`（新建）及其测试。
	- 内容：
		- 入口：`POST /api/duel` 经 `forward()` 转到 `POST /bridge/duel`，入参 `{ a, b, lang }`，返回 `{ runId }` 或 `{ error, retryAfterSec }`；两边进度、`Auditor` 对比发言和终态 `run` 事件的 `duel: DuelResult` 都经已有的事件接口返回。
		- 两仓：同仓（规范化后相同）或非法输入返回 `invalid_input`；两仓各走一次 `request_run`，沿用同一套缓存、single-flight、`localize` 与冷启动限额；任一边失败，duel 以该边的错误码失败。
		- 代码计算：`compute_metrics` 与 `computeMapMetrics` 逐步同构，`shared/fixtures/duel-metrics.json` 用手算值钉住两端：节点数、去重有效连线数、连线数除以节点数（整数运算四舍五入到 2 位）、最大入度、最大出度、简单环个数（Johnson 算法，自环算 1 个，上限 1000）。
		- 结论：`DuelRequest` 不带 `snapshot`，两仓数据各用独立随机 nonce 定界；`Auditor` 与 `Coordinator` 各用 `validate_verdict` 校验一次：证据只留本仓 `map` 与 `audit` 已引用的路径，跨仓与编造路径剔除，行号过 V2，两边各至少 1 条；摘要剔除 URL、链接与代码块并过语种检查。
		- 降级：`Auditor` 超时（10 秒）、报错或输出无效时，duel 以 `partial` 结束，`verdict` 为空，两仓 `Analysis` 和指标照常返回。
		- 缓存与限额：结论按有序对 `A vs B` 与两边 `sha`、`lang` 存本机原子文件，不进 KV；只有需要 LLM 的结论才计入单 IP 10 分钟 10 次、全局并发 4 个和每日 LLM 预算，`finally` 归还。
		- 前端逻辑层：`/duel` 与 `/duel/<o1>/<r1>/vs/<o2>/<r2>?lang=` 路由与 `duelHref`；`postDuel`；`DUEL_PRESETS`；`useRepoDuel` 先读 KV 立即出两画布与指标，后端离线时保留两画布并给出 `verdictError`；`swap()` 本地交换左右、不重新请求；切换语言保留现有两画布。
	- 离线验收：
		- `bash ops/check.sh` 退出码为 0；`pnpm -C web build` 产物里 0 个 wasm、0 处 `[api]`。
		- Python 与 TypeScript 对同一组地图（共享 fixture 加含环图）的 6 个指标逐字段相等。
		- 变异验证至少覆盖：同仓拒绝、跨仓证据剔除、编造路径剔除、URL 剔除、`Auditor` 超时降级 `partial`、桥接鉴权与限额。

- [x] **V3-U1** `[UI]` Repo Duel 双画布架构对比界面（PRD V3-01）
	- 范围：`web/src/components/` 下的 Repo Duel 界面、`App.tsx` 的 `/duel` 路由与主站导航入口，只消费 `web/src/lib/duel.ts`、`route.ts`、`api.ts`，不改受保护逻辑层。
	- 内容：主站导航 **Repo Duel** 入口；输入两个仓库或选 `DUEL_PRESETS`；两画布并排（复用 `buildGraph`）；两个代码计算维度（模块复杂度：节点数、连线数；依赖耦合度：连线数除以节点数、最大入度、最大出度、环的个数）；`Auditor` 对比结论，两边证据经 `links.ts` 渲染成锁定 commit 的链接；**交换左右** 按钮调用 `swap()` 后用 `duelHref` 同步 URL；`verdictError` 时显示降级提示和重试；四语文案、双主题、1440 与 375 自查。

- [ ] **V3-02** `[Sin]` Shelled AI 融合（PRD V3-02）：Sin 晚间在 Shelled 侧连接 `sin6626/RepoCrew`，至少一个 Repo Duel 版本通过 Shelled 交付，并提交 3 行私密反馈。

### v4：按反馈精修（截止 12/19 23:59）

- PRD V45-01 反馈驱动，`SHIP-LOG.md` 每项改动注明反馈来源。
- PRD V45-02 大仓库与 Monorepo。
- PRD V45-03 边缘错误态，4 语逐个模拟故障。

### v5：按反馈精修与提交（12/20 10:00 发布，12:00 代码冻结，15:59 前提交）

- PRD V45-04 移动端全量验收。
- PRD 第 9 节检查表全部勾选。提交前等 Sin 明确放行。

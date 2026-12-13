# TASKS

> 串行执行：从上到下逐条推进，同一时刻只有一个写手（`[Main]` 或 `[UI]`）修改工作区。
> 状态标记：`[ ]` 待办；`[x]` Reviewer 通过并已提交；`[!]` Reviewer 5 轮未过，附未解问题记录。
> 依据：`PRD.md` 已冻结 v1.0；`TechStack.md` 已锁定。第一行代码要等 Advisor 硬节点 (a) 审过本文件。

## 执行规则

- 每条任务完成后，执行方把三样东西交给 Reviewer：本条任务原文、精确的 `git diff` 范围、实测证据（命令输出、测试结果或截图路径）。Reviewer 单条上限 5 轮，第 2 次打回触发 Advisor 硬节点 (b)。
- 每条任务通过后单独提交，中文 Conventional Commits，不加 `Co-Authored-By`。
- `[Main]` 任务：改接口、改 schema、改路由前先跑 `pstack:architect`；改共享逻辑前先跑 `pstack:blast-radius`；单文件 ≤ 1000 行；不吞错；提交前跑 `pstack:deslop` 和 `pstack:no-comments`。
- `[UI]` 任务：高速迭代免 Ryugi 画板，按 `TechStack.md` 方向 A 制图台双主题规范直接实现，并在真实浏览器里自查。严格执行 `sin-workflow` 的 `ui-rules.md`。只能改本条「范围」里列出的文件；需要改逻辑层时，停下来交回 `[Main]`。
- 上线红线：凡是部署到生产域名、改 DNS 或对外发布的步骤，先等 Sin 明确放行。
- 本文件中的「可滑」指 PRD 6.1 允许到点滑到 v2 的项。

## UI 通用禁碰清单

每条 `[UI]` 任务都必须遵守以下全部条目。

| ID | 禁碰内容 | 对应文件或行为 |
| --- | --- | --- |
| P1 | Fetch.ai uAgents 多 Agent 编排与 ASI:One 推理管线契约 | `agents/**` 全部文件 |
| P2 | GitHub 只读抓取与真实文件路径锚定 | 前端只渲染服务端给的路径和服务端拼好的 GitHub 链接；不把 LLM 文本里的任何 URL 渲染成链接（PRD 8.4） |
| P3 | 四语种自动检测与一键切换状态契约 | `web/src/lib/i18n.ts`（检测顺序、`repocrew.lang`、`<html lang>`、URL `lang` 同步）。UI 只改 `web/src/i18n/` 下的字典内容 |
| P4 | 漫游图节点与连线数据模型、5 步导览状态机 | `web/src/lib/graph.ts`、`web/src/lib/tour.ts`、`web/src/lib/contract.gen.ts` |
| P5 | Merry Shipmas 官方遥测 | `agents/repocrew/fetch_users_ping.py`；`web/index.html` 里的 `/u.js` 片段 |
| P6 | 接口、事件轮询与深链路由契约 | `web/functions/**`、`shared/**`、`web/src/lib/` 下的 `api.ts`、`useRunEvents.ts`、`route.ts`、`repoInput.ts`、`errors.ts`；`/tour/<owner>/<repo>?lang=&sha=` 的行为 |
| P7 | 回放不伪造进度（PRD 5.8） | 缓存结果只做 ≤ 200ms 淡入；逐笔绘制、计时增长、修订云绘制只在实时运行时随 `StageEvent` 触发 |

## Sin 需要准备的外部资源

| 资源 | 用于 | 最晚 |
| --- | --- | --- |
| Agentverse 账号登录、Coordinator 的 Mailbox 连接、handle `repocrew` 注册（备选 `repo-crew`、`repocrew-ai`） | T02 | 12/14 上午 |
| `GITHUB_TOKEN`：fine-grained，只读公开仓库，不授予任何权限，过期日 ≥ 2026-12-31 | T05 | 12/14 上午 |
| `ASI_ONE_API_KEY`；Fallback 账号（Cerebras 或 Groq）与 Key | T06 | 12/14 上午 |
| Cloudflare：`sin6626.me` 托管、KV 命名空间、`account_id`、`CF_KV_API_TOKEN`（只授予该命名空间写权限） | T10 | 12/14 下午 |
| Cloudflare：`cloudflared tunnel login` 浏览器授权、Pages 项目与自定义域名、安装 LaunchDaemon 的 `sudo` | T12 | 12/14 晚上 |
| `/ms/build` 保存 `https://repocrew.sin6626.me` 后点 **Connect your app**，拿到 `MS_PROJECT_ID`、`MS_INGEST_KEY` 和项目 slug | T24 | 12/15 下午 |
| Builder MCP 登记、对外发帖、去给 2 条 notes（PRD 第 9 节 M1、U1、M2） | T25 | 12/15 晚上 |

## 阶段 A：骨架（截止 12/14 23:59）

- [ ] **T01** `[Main]` 仓库脚手架与依赖锁定
	- 范围：`agents/requirements.txt`、`agents/.env.example`、`agents/repocrew/__init__.py`、`agents/repocrew/config.py`、`agents/tests/test_smoke.py`；`web/package.json`、`web/pnpm-lock.yaml`、`web/vite.config.ts`、`web/tsconfig.json`、`web/wrangler.toml`、`web/index.html`、`web/src/main.tsx`、`web/src/App.tsx`（占位）；`shared/`、`ops/` 空目录占位；`.gitignore`；`AGENTS.md`（补常用命令）。
	- 内容：按 `TechStack.md` 第 2 节建目录。`agents/.venv` 用本机 Python 3.14.8 创建，按 3.1 节锁定版本安装，加 `--no-cache-dir`。`web/` 用 `pnpm` 按 5.1 节锁定版本安装 v1 需要的包。`.gitignore` 追加 `agents/.venv/`、`agents/.cache/`、`web/node_modules/`、`web/dist/`、`web/.wrangler/`。shadcn 初始化留给 T16。
	- 验收：
		- `agents/.venv/bin/python -c "import uagents, httpx, aiohttp, openai, pydantic; print(httpx.__version__, openai.__version__)"` 输出 `0.28.1 2.54.0`。
		- `agents/.venv/bin/pytest -q agents/tests` 全绿。
		- `pnpm -C web install --frozen-lockfile`、`pnpm -C web build`、`pnpm -C web exec tsc --noEmit` 全部成功。
		- `git status --porcelain` 里没有 `.env`、`.venv`、`node_modules`、`.cache`、`dist`。
		- 提交说明里写明 `du -sh agents/.venv web/node_modules` 的结果。

- [ ] **T02** `[Main]` Coordinator 桩 Agent 上线 Agentverse，启动 ASI:One 索引
	- 范围：`agents/repocrew/coordinator.py`（桩模式）、`agents/repocrew/chat.py`、`agents/repocrew/lang.py`（只含 PRD 7.7 聊天语言检测）、`agents/scripts/print_addresses.py`、`agents/AGENTVERSE_README.md`、`agents/tests/test_lang.py`。
	- 内容：生成 4 个 seed 写进 `agents/.env`（不入库）。`Coordinator` 用 Mailbox 注册并开启 Chat Protocol。收到 `ChatMessage` 先回 `ChatAcknowledgement`，再按 7.7 检测语言，回 4 语用法说明。资料页写清楚用途、示例提示词和输入输出。注册 handle `repocrew`，被占用时依次试 `repo-crew`、`repocrew-ai`。
	- 依赖 Sin：Agentverse 登录、Agent Inspector 里点 **Connect**、handle 注册。
	- 验收：
		- `agents/.venv/bin/python agents/scripts/print_addresses.py` 打印 4 个 `agent1q...` 地址和 `Coordinator` 的 Agentverse 资料页 URL。
		- 在 ASI:One 用 `agent1q...` 地址发中文和英文各一条：1 秒内收到 ack，3 秒内收到对应语言的用法说明。
		- 重启进程后，4 个地址不变。
		- `git grep -nE "SEED=.+"` 只命中 `agents/.env.example` 里的占位行。
		- `pytest agents/tests/test_lang.py` 覆盖 zh、ja、ko、en 四种判定。

- [ ] **T03** `[Main]` 领域模型与跨语言契约
	- 范围：`agents/repocrew/models.py`、`agents/scripts/export_schema.py`、`shared/contract.schema.json`、`web/src/lib/contract.gen.ts`、`ops/check-contract.sh`、`agents/tests/test_models.py`。
	- 内容：PRD 5.3 的全部类型、5.4 的全部 Agent 消息（v2 的 `AskRequest`、`AskChunk` 和 v3 的 `DuelRequest`、`DuelResponse` 一并定义）、`StageEvent`、网页接口的入参与响应、`ErrorCode`。导出 JSON Schema，再用 `pnpm dlx json-schema-to-typescript@16.0.0` 生成 TS 类型。
	- 验收：
		- pytest：每个模型 JSON 往返一致。
		- pytest：按 PRD 8.2 的全部上限构造最大的 `RepoSnapshot`，`AuditRequest` 序列化后 ≤ 256 KB。
		- `bash ops/check-contract.sh` 退出码为 0。
		- `pnpm -C web exec tsc --noEmit` 通过。

- [ ] **T04** `[Main]` 零幻觉校验与语言比例检查
	- 范围：`agents/repocrew/validate.py`、`agents/repocrew/lang.py`、`agents/tests/test_validate.py`、`agents/tests/test_lang.py`、`agents/tests/fixtures/`。
	- 内容：PRD 5.6 的 V1 到 V8；V6 的四步级联修复；`keptFiles` 少于 15 时放宽下限；`nodeIds` 三步回填；剔除 LLM 文本里的 URL（PRD 8.4）；7.4 的四语比例阈值；`localize` 的键集合比较。
	- 验收：
		- 每条规则至少一个通过用例和一个失败用例。
		- 用一个「删掉一个节点会牵连连线、导览焦点和发现」的夹具，验证 V6 的修复顺序与最终结果。
		- 四语比例各有一个边界用例：日文仓库的产品名混进英文输出，不误杀。
		- `agents/.venv/bin/pytest -q agents/tests/test_validate.py agents/tests/test_lang.py` 全绿。

- [ ] **T05** `[Main]` Scout：GitHub 抓取与裁剪
	- 范围：`agents/repocrew/github.py`、`agents/repocrew/scout.py`（处理逻辑和命令行入口）、`agents/tests/test_github.py`。
	- 内容：PRD 8.1 的调用预算，`Coordinator` 用的 `commits/HEAD` 函数也放这里；`raw` 请求带 Token；剩余额度低于 50 停止冷启动；404、409、403、429、5xx 的错误码映射；8.2 的忽略规则、`repo_no_code`、片段优先级与全部上限；`treeSummary` ≤ 16 KB；`citablePaths` ≤ 600 条且 ≤ 32 KB；`truncated` 处理；同主机重定向最多 2 跳；单文件超过 512 KB 停止读取；生产环境没有 Token 时拒绝启动；只访问两个 GitHub 主机，路径段全部 URL 编码。
	- 依赖 Sin：`GITHUB_TOKEN`。
	- 验收：
		- respx 离线用例覆盖每个错误码和每条上限。
		- `agents/.venv/bin/python -m repocrew.scout --repo <r>` 真实跑 4 个预设仓库和 `sindresorhus/awesome`：前 4 个输出覆盖率，全部上限满足；`sindresorhus/awesome` 返回 `repo_no_code`。
		- 每个预设随机抽 10 条 `citablePaths` 请求 GitHub，全部返回 200。
		- `Scout` 每次分析的 REST 调用 ≤ 3 次。

- [ ] **T06** `[Main]` LLM 客户端与 Architect、Auditor 处理逻辑
	- 范围：`agents/repocrew/llm.py`、`agents/repocrew/prompts/`、`agents/repocrew/architect.py`、`agents/repocrew/auditor.py`（处理逻辑，进程接线在 T08）、`agents/tests/test_llm.py`。
	- 内容：`AsyncOpenAI` 设 `max_retries=0`、流式；首 token 3 秒没到切 Fallback；JSON 解析失败切 Fallback 重试 1 次；pydantic schema 转 `json_schema` strict 的函数；`extra_body={"enable_thinking": False}`。prompt 用定界块包裹仓库内容，`Excerpt` 每行带行号前缀，要求每个节点至少引用 1 个有片段的文件，写入 `Auditor` 语气规则，禁止输出 URL 和代码。实现 `generate` 和 `localize`（扁平字典）两种模式。输出全部过 T04 的校验。
	- 依赖 Sin：`ASI_ONE_API_KEY`；Fallback 的 Key。
	- 验收：
		- respx 流式夹具：首 token 超时切 Fallback；坏 JSON 切 Fallback；Fallback 也失败时返回 `llm_unavailable`；`StageRecord.provider` 记录正确。
		- PRD 8.4 注入夹具：README 要求模型输出外部 URL 并忽略 Schema，结果不含该 URL，且通过校验。
		- 真实调用：用 `pallets/flask` 的快照各跑一次 `Architect` 和 `Auditor`，输出通过校验，并打印耗时和模型名。

- [ ] **T07** `[Main]` 闸门 G1：ASI:One 实测并回写
	- 范围：`agents/scripts/gate_asi_one.py`、`.workflow/gates/g1-asi-one.md`、`PRD.md` 5.5（只做数值校准）、`TechStack.md` 3.6 和 3.8。
	- 内容：按 `TechStack.md` 第 9 节 G1 执行。
	- 验收：
		- 报告写明：structured output 能否与 `stream=True` 共存；`asi1-mini` 和 `asi1` 各在 4 个预设上跑 2 次的严格 JSON 合格率；首 token 时延和输出速率的 p50 与 p95。
		- 选定的模型写进 `TechStack.md` 3.6。
		- `PRD.md` 5.5 的数值已回写，修订记录登记一行。

- [ ] **T08** `[Main]` 四进程编排与事件日志
	- 范围：`agents/repocrew/coordinator.py`、`scout.py`、`architect.py`、`auditor.py` 的进程入口，`agents/tests/test_orchestration.py`。
	- 内容：4 个进程监听 8000 到 8003，`RulesBasedResolver` 指向 `127.0.0.1`。`Coordinator` 先调 `Scout`，再并行调 `Architect` 和 `Auditor`，每次调用外包 `asyncio.wait_for`（10、12、10 秒）。事件日志的 `seq` 从 0 开始，run 结束后保留 10 分钟。专家发言模板做 4 语。`stage: "run"` 的终态事件带 `runStatus` 和 `analysis`。实现 `partial` 与 `failed` 的语义。收集 `Analysis.excerpts` 并去重。`localize` 运行的 `Scout` 记为 `skipped`。
	- 验收：
		- 本机起 4 个进程，冷启动跑 `pallets/flask`：`Scout` 先 `started` 再 `done`，随后 `Architect` 和 `Auditor` 同时 `started`。
		- 停掉 `Auditor` 进程再跑：10 秒后 `Auditor` 为 `timeout`，run 以 `partial` 结束。
		- 停掉 `Scout` 进程再跑：run 为 `failed`，错误码 `agent_timeout`。
		- pytest 用假专家证明超时由 `asyncio.wait_for` 控制，不依赖 uAgents 的 `timeout` 参数。

- [ ] **T09** `[Main]` 缓存、并发、限额与 localize
	- 范围：`agents/repocrew/cache.py`、`agents/repocrew/limits.py`、`agents/repocrew/coordinator.py`、`agents/tests/test_cache.py`、`agents/tests/test_limits.py`。
	- 内容：本机权威缓存的 5 类键（`head`、`snapshot`、`structure`、`analysis`、`latest`）及过期规则。single-flight：同语言请求挂靠在飞的 `runId` 并从 `seq` 0 回放；异语言请求等结构完成后走 `localize`。同一 `sha` 不可覆盖，唯一允许 `audit` 从 `null` 变为有值。`force` 绕过三层缓存，同 `sha` 的结果不写缓存。带 `sha` 的请求不调 GitHub。`retry: "auditor"`。`stale`。PRD 8.7 的全部限额与 `retryAfterSec`。每日 LLM 1500 次触顶后只回缓存。`localize` 运行本身必须实现，因为 T23 预热 4 语要用它保证结构一致；对任意仓库在运行时触发 `localize` 的入口可滑，滑掉时返回原语言内容并带提示标记。
	- 验收：
		- 并发 2 个同语言请求，只跑 1 次管线。
		- 同 `sha` 的 `force` 运行后，缓存文件的修改时间不变。
		- `partial` 经 `retry: "auditor"` 补成 `done`。
		- 第 6 次冷启动返回 `client_rate_limited` 和正数 `retryAfterSec`；全局第 5 个并发冷启动直接拒绝。
		- 带 `sha` 的请求，respx 断言 GitHub 调用次数为 0。
		- `localize` 结果与原结果的节点 id、连线、文件路径完全相同。

- [ ] **T10** `[Main]` aiohttp 桥接与 KV 写入
	- 范围：`agents/repocrew/bridge.py`、`agents/repocrew/cache.py`（KV 写入部分）、`agents/repocrew/coordinator.py`（在 startup 里挂载桥接）、`agents/tests/test_bridge.py`。
	- 内容：`TechStack.md` 3.3 的路由；`X-Bridge-Secret` 不符返回 401；限额键取 `CF-Connecting-IP`；`client_max_size=256 KiB`；`POST /bridge/runs` 按 PRD 5.4 统一响应形状；事件接口返回 `{ events, done }`；KV 每次运行最多写 2 次，只写 `analysis` 和 `latest`。
	- 依赖 Sin：Cloudflare `account_id`、KV 命名空间 id、`CF_KV_API_TOKEN`。
	- 验收：
		- aiohttp 测试客户端：没有密钥返回 401；超大请求体返回 413；`after` 分页正确。
		- 本机真跑一次冷启动后，`pnpm -C web exec wrangler kv key get` 能读到 `analysis` 和 `latest` 两个键，日志显示这次运行的 KV 写入次数为 2。

- [ ] **T11** `[Main]` Pages Functions 代理
	- 范围：`web/functions/api/runs.ts`、`web/functions/api/runs/[runId]/events.ts`、`web/functions/api/analysis/[owner]/[repo].ts`、`web/wrangler.toml`、`web/vite.config.ts`（开发代理）。
	- 内容：转发到 `BRIDGE_URL`，带 `X-Bridge-Secret` 并原样转发 `CF-Connecting-IP`。5 秒连不上或 Tunnel 返回错误时，返回 `backend_unavailable`。`/api/analysis` 只经 KV 的 `latest:` 指针读取。不调用 LLM，不调用 GitHub。
	- 验收：
		- 本机 `wrangler pages dev` 加 4 个 Agent：`curl -X POST localhost:8788/api/runs` 拿到 `runId`，轮询事件接口直到 `done` 为 `true`。
		- 关掉 `Coordinator` 后，同一请求在 5 秒内返回 `backend_unavailable`。
		- `curl localhost:8788/api/analysis/pallets/flask?lang=en` 从本地 KV 返回结果。
		- `grep -rEn "asi1|ASI_ONE|api.github.com|OPENAI|FALLBACK" web/functions` 没有命中。

- [ ] **T12** `[Main]` 生产部署骨架
	- 范围：`ops/launchd/` 下 5 个 plist、`ops/cloudflared/config.example.yml`、`web/wrangler.toml`，以及 Cloudflare 上的 Pages 项目、KV 绑定和 DNS。
	- 内容：按 `TechStack.md` 3.4 安装 5 个 LaunchDaemon。具名 Tunnel 的 ingress 只有 `api-repocrew.sin6626.me` 指向 `http://127.0.0.1:8787`，加兜底 404。Pages 项目绑定 `repocrew.sin6626.me`、KV `REPOCREW_KV`、`BRIDGE_URL` 和加密的 `BRIDGE_SECRET`。打开 macOS 防火墙隐身模式。
	- 依赖 Sin：**上线红线，部署前等 Sin 明确放行**；`cloudflared tunnel login` 浏览器授权；Pages 项目和自定义域名；`sudo`。
	- 验收：
		- 用 `kill` 结束任一 Agent，10 秒内被 launchd 拉起，地址不变。
		- `curl -i https://api-repocrew.sin6626.me/bridge/runs` 不带密钥返回 401。
		- 从外网访问 Mac Mini 的 8001 到 8003 端口不通。
		- `https://repocrew.sin6626.me` 返回 200。

- [ ] **T13** `[Main]` 骨架端到端冒烟与闸门 G2、G3
	- 范围：`.github/workflows/gate-us-egress.yml`、`.workflow/gates/g2-us-egress.md`、`.workflow/gates/g3-chat-entry.md`、`PRD.md` 5.5（聊天软线数值）、`TechStack.md` 第 9 节（结论）。
	- 内容：生产冒烟走通浏览器、Pages、Tunnel、`Coordinator`、3 个专家、真实 LLM 和 KV。按 `TechStack.md` 第 9 节跑 G2 和 G3。
	- 验收：
		- 生产环境 `POST https://repocrew.sin6626.me/api/runs` 冷启动 `pallets/flask` 跑完，随后在浏览器打开 `https://repocrew.sin6626.me/api/analysis/pallets/flask?lang=en`，返回同一个 `runId`。
		- G2 报告给出 p50、p95、失败率和 Go/No-Go 结论。不通过时，在本文件 T13 下追加迁移任务，并通知总控。
		- G3 报告给出 Mailbox 往返时延、第二张卡片是否渲染、256 KB 消息是否送达，以及聊天入口的选择。
		- 聊天软线已回写 `PRD.md` 5.5。
		- 在本条下记录骨架完成时间。

## 阶段 B：v1（截止 12/15 23:59）

v1 必达项和可滑项以 PRD 6.1 为准。可滑项：未预热语言在运行时触发 `localize`、连线流动墨点、50 fps 验收、V1-10 的评审期自测。

- [ ] **T14** `[Main]` ASI:One 聊天完整路径
	- 范围：`agents/repocrew/chat.py`、`agents/repocrew/coordinator.py`、`agents/tests/test_chat.py`。
	- 内容：从消息里解析仓库，支持 V1-01 的 4 种格式和裸 `owner/repo`，裸格式先向 GitHub 确认存在。按 7.7 检测语言。到软线时回第一张卡片，最少含 `Scout` 摘要和深链；管线完成后按 G3 结论追加第二张卡片。完整卡片字段按 V1-07。卡片模板做 4 语。按 sender 计冷启动限额。聊天入口按 G3 结论接 Mailbox 或直连 `/submit`。
	- 验收：
		- V1-07 的全部验收项。
		- pytest：「这个方案 24/7 可用吗，and/or 怎么选」不触发管线，回用法说明。
		- 4 语卡片模板各有一份快照测试。

- [ ] **T15** `[Main]` 前端逻辑层（受保护核心）
	- 范围：`web/src/lib/` 下的 `api.ts`、`useRunEvents.ts`、`route.ts`、`repoInput.ts`、`errors.ts`、`graph.ts`、`tour.ts`、`i18n.ts`；`web/src/i18n/en.ts`（英文基准字典，定义全部键）；`web/scripts/check-i18n.ts`；`web/src/lib/*.test.ts`。
	- 内容：
		- `api.ts`：封装 PRD 5.4 的网页接口；开发环境打印每次调用的状态码、方法、URL、参数、请求头和响应体，生产构建不打印。
		- `useRunEvents.ts`：每 500 毫秒按 `after` 轮询，按 `seq` 排序去重，`done` 后停止。
		- `route.ts`：匹配 `/` 和 `/tour/:owner/:repo`，解析 `lang` 和 `sha` 参数，用 `history.pushState` 导航。
		- `repoInput.ts`：V1-01 的格式与正则。
		- `errors.ts`：PRD 5.7 每个错误码到恢复动作的映射。
		- `graph.ts`：`Analysis` 转成 React Flow 的节点和连线，dagre 分层布局，卡片固定 240×88；`Finding.nodeIds` 聚合成节点角标，等 `map` 和 `audit` 都在时才给。
		- `tour.ts`：导览状态机，包括 5 步、上一步和下一步、自动播放每 5 秒、点节点暂停、退出时恢复进入前的视口。
		- `i18n.ts`：PRD 7.1 的检测顺序、`repocrew.lang`、`<html lang>`、`history.replaceState` 同步 `lang`、`Dict` 类型、`t()`、`Intl` 格式化。
	- 验收：
		- vitest：`repoInput` 覆盖 V1-01 的 3 个非法输入和 4 种合法格式。
		- vitest：`useRunEvents` 收到乱序和重复的事件后，输出有序且不重复。
		- vitest：`graph` 对同一结构的 4 种语言输出完全相同的坐标。
		- vitest：`tour` 覆盖第 1 步时上一步不可用、第 5 步停止自动播放、点节点暂停、退出恢复视口。
		- vitest：`i18n` 覆盖检测顺序的 4 种情况。
		- `node web/scripts/check-i18n.ts` 和 `pnpm -C web exec tsc --noEmit` 通过。

- [ ] **T16** `[UI]` 双主题 token、字体与顶栏外壳
	- 范围：`web/src/theme/`（`tokens.css`、主题 store、`repocrew-paper` 和 `repocrew-blueprint` 两个 Shiki 主题）、`web/index.html`（防 FOUC 脚本）、`web/src/components/ui/`（`pnpm dlx shadcn@4.24.1` 初始化 Base 版及所需组件）、`web/src/components/TopBar.tsx`、`web/src/i18n/zh.ts`、`web/src/i18n/ja.ts`、`web/src/i18n/ko.ts`、`web/scripts/check-hex.sh`、字体引入。
	- 设计依据：高速迭代免 Ryugi 画板，按 `TechStack.md` 方向 A 制图台双主题规范直接实现，并在真实浏览器里自查。本条对应 6.2、6.5、6.8、6.9。
	- 禁碰：P1 到 P7 全部。语言切换器只调用 `web/src/lib/i18n.ts`，不改它。`web/index.html` 只加防 FOUC 脚本，不动 `/u.js` 位置。
	- 验收：
		- 自查矩阵截图：1440px 和 375px，乘以 `light` 和 `dark`，乘以 4 种语言。截图放 `.workflow/sweep/selfcheck/T16/`。
		- 两套主题各刷新 10 次，首帧都不先闪成另一套颜色。
		- 切换主题时没有残留旧色。
		- `bash web/scripts/check-hex.sh` 和 `node web/scripts/check-i18n.ts` 通过。
		- 键盘能操作语言切换器和主题切换器，焦点环可见。切换语言后 `<html lang>` 和 URL 的 `lang` 同步。

- [ ] **T17** `[UI]` 首页与 4 张预设卡片
	- 范围：`web/src/components/home/`、`web/src/App.tsx`（路由出口）。
	- 设计依据：高速迭代免 Ryugi 画板，按 `TechStack.md` 方向 A 制图台双主题规范直接实现，并在真实浏览器里自查。本条对应 6.6 的首屏。
	- 内容：整页是一张图纸。仓库输入框做成图纸的标题字段。4 张文字预设卡片编号 A-01 到 A-04，顺序为 `fetchai/uAgents`、`pallets/flask`、`honojs/hono`、`umami-software/umami`。非法输入的提示用 `repoInput.ts` 的结果。点击预设走 `GET /api/analysis`，未命中时回落 `POST /api/runs`，这两步都由 `api.ts` 提供。
	- 禁碰：P1 到 P7 全部。不在组件里自己解析仓库地址，不自己拼接口 URL。
	- 验收：
		- V1-01 的全部验收项。「停掉 Mac Mini 服务」一项在本地用「停掉 4 个 Agent、本地 KV 有数据」模拟，生产环境在 T25 复验。
		- 自查矩阵截图放 `.workflow/sweep/selfcheck/T17/`。

- [ ] **T18** `[UI]` 制图台画布
	- 范围：`web/src/components/canvas/`（节点卡、连线、两层网格、画布控件）。
	- 设计依据：高速迭代免 Ryugi 画板，按 `TechStack.md` 方向 A 制图台双主题规范直接实现，并在真实浏览器里自查。本条对应 6.4 和 6.6 的节点卡与连线。
	- 内容：`<ReactFlow forceColorMode={resolvedTheme}>`；`.react-flow` 覆盖块；节点卡 240×88；窄角实心箭头；连线标签打断连线；缩放范围 0.25 到 2；**适应视图** 按钮；角标等 `map` 和 `audit` 都在才显示；非焦点节点变 `construction` 虚线框；流动墨点（可滑）。
	- 禁碰：P1 到 P7 全部。节点坐标和角标数据只来自 `graph.ts`，不在组件里重新布局或重新聚合。
	- 验收：
		- V1-03 的全部验收项，50 fps 一项可滑。
		- 用 10 个节点、24 条连线的夹具图截图。
		- 切换主题后视口位置不变，节点组件不重渲染（React DevTools Profiler 截图）。
		- 自查矩阵截图放 `.workflow/sweep/selfcheck/T18/`。

- [ ] **T19** `[UI]` 标题栏指挥条、说明栏、横幅与错误卡
	- 范围：`web/src/components/titleblock/`、`web/src/components/notes/`、`web/src/components/banners/`、`web/src/components/errors/`、`web/src/components/AgentText.tsx`。
	- 设计依据：高速迭代免 Ryugi 画板，按 `TechStack.md` 方向 A 制图台双主题规范直接实现，并在真实浏览器里自查。本条对应 6.6 的标题栏和说明栏。
	- 内容：
		- 标题栏：三位专家的形状和笔色、缩略地址加复制、耗时、模型名、图号 `fullName@短 sha`、回放标签和时间、`Coordinator ↗`。
		- 说明栏：实况发言，用 `<AgentText>` 渲染，只按反引号切出 `<code>`。
		- **实时重跑** 按钮；**在 ASI:One 与 @repocrew 对话** 链接和复制提示词 `analyze <owner>/<repo>`。
		- 覆盖率横幅、`stale` 横幅、`localize` 失败提示。
		- PRD 5.7 每个错误码的错误卡和恢复动作，映射来自 `errors.ts`。
		- 375px 下标题栏收成底部一行。
	- 禁碰：P1 到 P7 全部。事件顺序和去重只来自 `useRunEvents.ts`；回放状态不加任何进度动画（P7）。
	- 验收：
		- V1-02 和 V1-08 中属于界面的验收项。
		- 冷启动时，`Architect` 和 `Auditor` 在标题栏里同时进入 `started`。
		- 每个错误码用模拟事件渲染一次并截图。
		- `<AgentText>` 渲染含 URL 的发言时，DOM 里没有 `<a>`。
		- 自查矩阵截图放 `.workflow/sweep/selfcheck/T19/`。

- [ ] **T20** `[UI]` 修订表评审面板与节点详图抽屉
	- 范围：`web/src/components/revisions/`、`web/src/components/drawer/`、`web/src/theme/shiki.ts`（高亮封装）。
	- 设计依据：高速迭代免 Ryugi 画板，按 `TechStack.md` 方向 A 制图台双主题规范直接实现，并在真实浏览器里自查。本条对应 6.3 和 6.6 的修订表与抽屉。
	- 内容：
		- 修订表：每条发现一行；`nodeIds` 为空的发现只在这里出现；`Auditor` 失败时显示原因和 **重试**，**重试** 调用 `api.ts` 的 `retry: "auditor"`。
		- 抽屉：Base UI Drawer，宽 440px。Shiki 用 `shiki/core` 加 JS 正则引擎，语言包按扩展名懒加载，双主题靠 CSS 变量切换，被引用的行加 `data-cited`。文件没有对应 `Excerpt` 时，只显示锁定 commit 的链接和「未读取该文件源码」。打开时高亮上下游连线，其余变暗。Esc 关闭，点另一个节点切换内容。
	- 禁碰：P1 到 P7 全部。GitHub 链接只用服务端给的路径和 `commitSha` 拼接规则（V7），不渲染 LLM 文本里的链接。
	- 验收：
		- V1-04 的全部验收项，抽屉 300ms 内打开。
		- 切换主题时代码块不重新高亮：切换前后代码块的 DOM 节点是同一个。
		- `ls web/dist/assets | grep -i wasm` 没有命中。
		- 首屏网络请求里没有 Shiki 语言包，打开抽屉后才请求。
		- 自查矩阵截图放 `.workflow/sweep/selfcheck/T20/`。

- [ ] **T21** `[UI]` 5 步详图索引圈导览
	- 范围：`web/src/components/tour/`。
	- 设计依据：高速迭代免 Ryugi 画板，按 `TechStack.md` 方向 A 制图台双主题规范直接实现，并在真实浏览器里自查。本条对应 6.6 的导览和 6.7 的镜头参数。
	- 内容：状态全部来自 `tour.ts`。详图索引圈直径 28px。左下讲解面板固定 6 行高。上一步、播放、下一步三个图标按钮固定在面板左缘。键盘 ← 和 → 切步，空格切换自动播放，Esc 退出。镜头用 `fitView` 的 smooth 插值，720ms。焦点节点和连线高亮，其余变 `construction`。系统开启减少动态效果时，镜头直接跳到目标位置。
	- 禁碰：P1 到 P7 全部。不在组件里另写一套步骤或计时逻辑。
	- 验收：
		- V1-05 的全部验收项。
		- 4 种语言下讲解面板高度相同，控件位置不动。
		- 自动播放中点任意节点，镜头立即停下。
		- 自查矩阵截图放 `.workflow/sweep/selfcheck/T21/`。

- [ ] **T22** `[UI]` 375px、双主题与四语全量自查
	- 范围：T16 到 T21 涉及的 UI 组件和样式文件，只做修正。
	- 设计依据：高速迭代免 Ryugi 画板，按 `TechStack.md` 方向 A 制图台双主题规范直接实现，并在真实浏览器里自查。本条对应第 8 节的自查矩阵。
	- 内容：在 1440px 和 375px、`light` 和 `dark`、4 种语言下走完 J1 和 J2。375px 下抽屉是底部弹层，标题栏收成底部一行，可点区域 ≥ 44×44。
	- 禁碰：P1 到 P7 全部。
	- 验收：
		- 16 种组合的截图放 `.workflow/sweep/selfcheck/T22/`。
		- 每种组合都没有横向滚动、文字裁切、元素重叠和异常换行，间距落在 4px 网格上。
		- 只用键盘能走完 J1。
		- 开启减少动态效果时，没有流动墨点，镜头没有插值动画。
		- 验色前已对 localhost 关闭 `Profile 6` 的暗色扩展，或使用干净的 profile。

- [ ] **T23** `[Main]` 预设预热与名单锁定
	- 范围：`agents/scripts/warm_presets.py`。
	- 内容：4 个预设各跑一次真实管线生成 `baseLang`，再用 `localize` 生成其余 3 种语言，写入两层缓存。`stages[].provider` 不是 `asi-one` 的结果作废重跑。输出每个预设的节点数、发现数，以及 4 语截图路径，交 Sin 看图锁定名单（PRD V1-01）。
	- 验收：
		- 16 个 `GET /api/analysis/<owner>/<repo>?lang=<lang>` 全部返回 200，`stages[].provider` 全为 `asi-one`。
		- 同一预设 4 种语言的节点 id 集合相同。
		- 预热过程的 KV 写入总数 ≤ 32 次。
		- Sin 确认名单，或给出替换的仓库。

- [ ] **T24** `[Main]` 遥测接线
	- 范围：`agents/repocrew/fetch_users_ping.py`（从 `nerdconf/shipmas-starter/fetch-agent` 原样复制）、`agents/repocrew/chat.py`、`web/index.html`、`web/vite.config.ts`、`agents/tests/test_telemetry.py`。
	- 内容：`Coordinator` 只在文本非空的 `ChatMessage` 上调 `track_shipmas_user(sender)`。生产构建按 `VITE_MS_PROJECT_SLUG` 往 `index.html` 注入 `<script defer src="https://app.merryshipmas.com/u.js" data-project="<slug>"></script>`，开发环境不注入。
	- 依赖 Sin：`MS_PROJECT_ID`、`MS_INGEST_KEY` 和项目 slug。
	- 验收：
		- V1-09 的全部验收项。
		- pytest：空文本和会话控制帧不触发遥测；请求体里没有原始 sender；遥测失败不阻塞回复。
		- `pnpm -C web build` 产出的 `dist/index.html` 含 `/u.js` 和 `data-project`；`pnpm -C web dev` 打开的页面不含。

- [ ] **T25** `[Main]` 全链路集成冒烟与 v1 发布登记
	- 范围：`SHIP-LOG.md`（新建）、`.workflow/gates/v1-acceptance.md`、`agents/AGENTVERSE_README.md`（定稿）。
	- 内容：逐条跑 PRD 6.1 的必达清单和 V1-01 到 V1-10 的验收。停掉 Mac Mini 上的 `cloudflared` 和 4 个 Agent，验证预设 1 秒出图。重启 Mac Mini，验证自动恢复。在 ASI:One 对 3 个仓库发消息。写 `SHIP-LOG.md` 的 v1 条目，列出从官方 starter 复制的文件（PRD M3）。
	- 依赖 Sin：**生产发布前等 Sin 明确放行**；Builder MCP 登记；对外发帖；去给 2 条 notes。
	- 验收：
		- `.workflow/gates/v1-acceptance.md` 里每条验收项都有结论和证据路径。
		- 没达成的项列为滑到 v2，并写进下方 v2 区块。
		- `SHIP-LOG.md` 有 v1 条目，Builder MCP 已登记。

## 阶段 C：后续里程碑（v1 交付后再细拆）

### v2：追问与分享（截止 12/17 12:00）

- PRD V2-01 指着图追问 Agent：`AskRequest`、`AskChunk`、`POST /api/ask`、首块 ≤ 4 秒。
- PRD V2-02 分享链接：复制按钮带 `lang` 和 `sha`；Pages Functions 用 `HTMLRewriter` 按语言改写 OG 标签。
- PRD V2-03 README 动态 SVG 徽章：`GET /badge/{owner}/{repo}.svg` 只读 KV。
- PRD V2-04 架构摘要卡。
- v1 滑入项：在 T25 的验收报告里确定后补进这里。

### v3：Repo Duel，Shelled AI Power-Up（截止 12/18 23:59）

- PRD V3-01 双仓库架构对比：`DuelRequest`、`DuelResponse`、`POST /api/duel`、`/duel/...` 路由、两画布并排、两个代码计算维度、一段 `Auditor` 对比结论。
- PRD V3-02 Shelled AI 融合：`sin6626/RepoCrew` 连接 Shelled，至少一个版本通过 Shelled 交付；Sin 发 3 行私密反馈。
- 前置：Sin 在 12/14 前到 `app.merryshipmas.com` 查 Shelled playbook 原文。

### v4：按反馈精修（截止 12/19 23:59）

- PRD V45-01 反馈驱动，`SHIP-LOG.md` 每项改动注明反馈来源。
- PRD V45-02 大仓库与 Monorepo。
- PRD V45-03 边缘错误态，4 语逐个模拟故障。

### v5：按反馈精修与提交（12/20 10:00 发布，12:00 代码冻结，15:59 前提交）

- PRD V45-04 移动端全量验收。
- PRD 第 9 节检查表全部勾选。提交前等 Sin 明确放行。

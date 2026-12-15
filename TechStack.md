# RepoCrew 技术栈与视觉规范

| 项 | 值 |
| --- | --- |
| 状态 | 已锁定（Sin 于 2026-12-13 按推荐拍板） |
| 需求依据 | `PRD.md` 已冻结 v1.0（commit `0f2a1e6`） |
| 来源 | Main 后端选型报告、UI Agent 阶段 2 调研报告与方向 A 双主题补充，三份均写于 2026-12-13 |
| 版本核对 | 2026-12-13 查 PyPI、npm registry 与 GitHub releases |

本文件是 RepoCrew 技术选型和视觉规范的唯一真相源。换依赖、换版本、改 token 都先改本文件。第 9 节的实测闸门跑完后，把结果回写第 3 节和第 4 节。

## 1. 架构一览

- 4 个 uAgent（`Coordinator`、`Scout`、`Architect`、`Auditor`）是 Mac Mini 上的 4 个 Python 进程，由 launchd 守护。专家之间走 `127.0.0.1` 直连，不经 Mailbox。
- `Coordinator` 进程内另开一个 `aiohttp` 桥接服务，监听 `127.0.0.1:8787`。具名 Cloudflare Tunnel 把 `https://api-repocrew.sin6626.me` 指向它。
- 网页是 Vite 构建的 React SPA，部署在 Cloudflare Pages，域名 `https://repocrew.sin6626.me`。Pages Functions 负责三件事：经 Tunnel 转发请求、转发事件轮询、只读 KV。
- 缓存两层：`Coordinator` 本机 JSON 文件是权威，Cloudflare KV 是边缘副本。
- 浏览器每 500 毫秒轮询一次事件接口。

## 2. 目录结构

```text
RepoCrew/
├── PRD.md  TechStack.md  TASKS.md  AGENTS.md  CLAUDE.md
├── SHIP-LOG.md                     v1 上线时创建，每版登记
├── agents/                         [Main] Python uAgents，跑在 Mac Mini
│   ├── repocrew/
│   │   ├── models.py               PRD 5.3 与 5.4 的全部契约（uAgents Model / pydantic），类型唯一真相源
│   │   ├── validate.py             PRD 5.6 校验、V6 级联修复、nodeIds 回填、URL 剔除
│   │   ├── lang.py                 PRD 7.4 语言比例检查、7.7 聊天语言检测
│   │   ├── github.py               GitHub REST 与 raw 读取、PRD 8.2 裁剪
│   │   ├── llm.py                  ASI:One 与 Fallback 的流式客户端
│   │   ├── prompts/                Architect、Auditor、localize 的 prompt 模板
│   │   ├── cache.py                本机权威缓存、KV 写入、single-flight 锁
│   │   ├── limits.py               PRD 8.7 内存限额
│   │   ├── bridge.py               aiohttp 桥接，127.0.0.1:8787
│   │   ├── chat.py                 Chat Protocol、聊天卡片模板
│   │   ├── fetch_users_ping.py     官方遥测，从 shipmas-starter 原样复制
│   │   ├── config.py               环境变量读取，dev 与 prod 两套 profile
│   │   └── coordinator.py  scout.py  architect.py  auditor.py   四个进程入口
│   ├── scripts/                    export_schema.py、print_addresses.py、warm_presets.py、gate_asi_one.py
│   ├── tests/                      pytest；tests/fixtures/ 放离线快照和 LLM 响应；fake_llm.py 是假 LLM 服务
│   ├── requirements.txt
│   ├── .env.example                只含占位符，入库
│   ├── .env                        prod profile 的密钥和 4 个永久 seed，不入库
│   └── .env.dev                    dev profile 的固定测试 seed，不入库
├── web/                            Cloudflare Pages 项目根目录
│   ├── index.html                  防 FOUC 脚本；生产构建注入 /u.js
│   ├── functions/                  [Main] Pages Functions：api/、badge/（v2）
│   ├── public/                     _headers、字体切片
│   ├── src/
│   │   ├── lib/                    [Main] 受保护逻辑层：contract.gen.ts、api.ts、useRunEvents.ts、run.ts、route.ts、
│   │   │                           repoInput.ts、errors.ts、graph.ts、tour.ts、links.ts、agents.ts、i18n.ts
│   │   ├── i18n/                   四语字典 en.ts、zh.ts、ja.ts、ko.ts；Main 种逻辑层用的键，UI 可以加键
│   │   ├── theme/                  [UI] 主题 store、tokens.css、Shiki 双主题
│   │   ├── components/             [UI] 页面组件；components/ui/ 放 shadcn 复制来的组件
│   │   └── main.tsx  App.tsx
│   ├── scripts/                    [Main] check-i18n.ts、check-hex.sh
│   └── package.json  vite.config.ts  tsconfig.json  wrangler.toml
├── shared/
│   ├── contract.schema.json        由 agents/scripts/export_schema.py 从 models.py 生成，不手改
│   └── fixtures/                   Python 测试产出的样例 Analysis，前端开发和测试共用
├── ops/                            [Main] 全部运维与检查脚本
│   ├── check.sh                    聚合检查，每条任务验收的第一行
│   ├── run-agent.sh                与主机无关的 Agent 启动脚本，plist 只是它的薄封装
│   ├── probe-egress.sh             出网时延探针，报告写 .workflow/gates/g0-egress.md
│   ├── check-contract.sh           重新生成 schema 和 TS 类型，git diff 必须为空
│   ├── seed-local-kv.sh            把 shared/fixtures 灌进 wrangler 本地 KV
│   ├── dev-up.sh  dev-down.sh      一条命令起停假 LLM、4 个 dev Agent 和 wrangler pages dev
│   ├── gate-cold-start.sh          闸门 G2 的测量脚本，本机基线和 GitHub Actions 共用
│   ├── launchd/                    plist：4 个 Agent 加 cloudflared
│   └── cloudflared/config.example.yml
├── .github/workflows/gate-us-egress.yml   闸门 G2，只能 workflow_dispatch 手动触发
└── .workflow/                      config.md；gates/ 放实测报告
```

契约只有一个源头：`agents/repocrew/models.py`。`export_schema.py` 把它导出成 `shared/contract.schema.json`，再用 `pnpm dlx json-schema-to-typescript@16.0.0` 生成 `web/src/lib/contract.gen.ts`。两个生成物都提交。`ops/check-contract.sh` 重新生成一遍并检查 `git diff --exit-code`，防止 Python 和 TypeScript 两边漂移。

## 3. 后端：Python Agent

### 3.1 运行时与依赖

用本机 Python 3.14.8（python.org framework 版）加标准库 `venv`，虚拟环境放 `agents/.venv/`。不装 `uv`。`requirements.txt` 全部精确锁版本，安装时加 `--no-cache-dir` 省磁盘。

`ShipRoast/agent/.venv` 已在 3.14.8 上实际跑通 `uagents 0.26.1`、`uagents-core 0.4.12`、`httpx 0.28.1` 和 `pydantic 2.14.4`。

| 包 | 版本 | 用途与理由 |
| --- | --- | --- |
| `uagents` | `==0.26.1` | 当前最新。带 `RulesBasedResolver`、`Agent(resolve=...)`、`run_async()`、Chat Protocol |
| `uagents-core` | `==0.4.12` | `uagents` 的依赖 |
| `httpx` | `==0.28.1` | GitHub 抓取、KV 写入、LLM 流式。**不能升到 0.29.0**：`uagents-core 0.4.12` 锁了 `httpx>=0.28.1,<0.29.0` |
| `aiohttp` | `==3.14.5` | 桥接服务。它本来就是 `uagents` 的依赖，这里显式锁版本 |
| `pydantic` | `==2.14.4` | 契约模型。`uagents` 要求 `>=2.8,<3` |
| `openai` | `==2.54.0` | ASI:One 和 Fallback 共用的客户端。**不用 3.x**：3.0.0 起依赖换成 `httpx2`，3.68.0 的说明文档里找不到 `chat.completions`，而且是 12/12 刚发的。2.54.0 是 2.x 最后一版，走 `httpx<1`，与上面的 `httpx 0.28.1` 共用 |
| `python-dotenv` | `==1.2.4` | 读 `agents/.env` |
| `pytest` | `==9.2.0` | 测试 |
| `pytest-asyncio` | `==1.5.0` | 测异步处理函数 |
| `respx` | `==0.23.1` | 拦截 `httpx`，离线模拟 GitHub 和 LLM，包括限流、409、超时、坏 JSON 和注入快照 |
| `certifi` | `==2026.11.20` | python.org 版 Python 自带 OpenSSL，不读 macOS 钥匙串。`aiohttp` 的默认 SSL 上下文（uAgents 的注册、Mailbox 和消息发送都走它）和遥测用的标准库 `urllib` 都会因此缺 CA 证书。进程入口调用 `config.use_certifi_ca_bundle()`，在 `SSL_CERT_FILE` 未设置时把它指向 `certifi.where()`。`httpx` 自己读 certifi，不受影响 |

不引入：`uagents[llm]` 附带的 `litellm`、任何 Web 框架（`aiohttp` 已经够用）、任何数据库。

### 3.2 进程与端口

| 进程 | 端口 | 对外暴露 |
| --- | --- | --- |
| `Coordinator` uAgent | 8000 | 只有闸门 G3 选定直连聊天时，才经 Tunnel 暴露 `/submit` |
| `Coordinator` 桥接服务 | `127.0.0.1:8787` | 经 Tunnel 暴露为 `https://api-repocrew.sin6626.me` |
| `Scout` | 8001 | 不暴露 |
| `Architect` | 8002 | 不暴露 |
| `Auditor` | 8003 | 不暴露 |

- 专家之间用 `RulesBasedResolver`，把每个专家的 `agent1q...` 地址映射到 `http://127.0.0.1:<port>/submit`。
- uAgents 的 ASGI 服务把监听地址写死成 `0.0.0.0`（`uagents/asgi.py` 的 `HOST`），专家端口在局域网可见。家用 NAT 后面不会暴露到公网。打开 macOS 防火墙的隐身模式，并确认路由器没有端口转发。
- 四个 seed 分别为 `COORDINATOR_SEED`、`SCOUT_SEED`、`ARCHITECT_SEED`、`AUDITOR_SEED`，只存在 `agents/.env`。Sin 把它们另存一份进密码管理器；seed 丢了地址就永久变了。
- `llm.py` 和 `github.py` 各持有一个进程级的长连接客户端。新建连接要多花约 0.6 秒，复用后「首 token 3 秒」才有余量。

### 3.2.1 dev 与 prod 两套 profile

`REPOCREW_PROFILE` 决定 Agent 用哪套配置。开发联调一律用 `dev`，常驻生产进程用 `prod`。两套 profile 可以在同一台 Mac Mini 上同时运行，互不抢端口、不抢 Mailbox 消息、不共用缓存。

| 项 | `prod` | `dev` |
| --- | --- | --- |
| 端口 | 8000 到 8003，桥接 8787 | 8100 到 8103，桥接 8797 |
| Mailbox | 只有 `Coordinator` 开 | 全部不开 |
| 环境文件 | `agents/.env`；`REPOCREW_ENV_FILE` 可覆盖 | `agents/.env.dev`；`REPOCREW_ENV_FILE` 可覆盖 |
| seed | 4 个高熵随机永久 seed | 4 个固定测试 seed |
| 缓存目录 | `REPOCREW_CACHE_DIR`，默认 `~/Library/Application Support/RepoCrew/cache` | `REPOCREW_CACHE_DIR`，默认 `agents/.cache/` |
| 缺 `CF_KV_API_TOKEN` | 拒绝启动 | 跳过 KV 写入并打日志 |
| 缺 `GITHUB_TOKEN` | `Scout` 拒绝启动 | 走匿名额度 |
| LLM 端点 | `ASI_ONE_BASE_URL` 默认 `https://api.asi1.ai/v1` | 可以指向本机 `agents/tests/fake_llm.py`，生产代码不加任何分支 |

开发期跑出的结果只落在 dev 缓存目录，永远不会进入生产缓存，也就不会被当作预设回放给评委（PRD 5.8 不可覆盖）。

端口可以单独覆写，默认值不变：`REPOCREW_COORDINATOR_PORT`、`REPOCREW_SCOUT_PORT`、`REPOCREW_ARCHITECT_PORT`、`REPOCREW_AUDITOR_PORT`、`REPOCREW_BRIDGE_PORT`。写进环境文件，4 个进程读同一份，`Coordinator` 的 resolver 和专家监听的端口才一致。用途是避让被别的服务占住的端口，例如 Mac Mini 上 ShipRoast 占着 8001。值不是合法端口时 Agent 拒绝启动。

### 3.3 桥接服务用 aiohttp，不用 uAgents REST

uAgents 的 `on_rest_get` 和 `on_rest_post` 满足不了 PRD 5.1 的桥接要求：

- GET 处理函数只收 `ctx`，不能带参数，实现不了 `?after=<seq>`。
- 处理函数读不到请求头，校验不了 `X-Bridge-Secret`，也拿不到 `CF-Connecting-IP`。
- 不支持流式。
- uAgents 的 `/submit` 没有请求体上限（uAgents issue #977）。

做法：`Coordinator` 构建时先绑定 `127.0.0.1:8787`（dev 为 8797），端口被占或缺 `BRIDGE_SECRET` 时直接拒绝启动。随后在 Agent 自身的事件循环上 `create_task(bridge.start())`，用 `aiohttp` 的 `AppRunner` 加 `SockSite` 开始服务，设 `client_max_size=256 KiB`；关闭仍走 `on_event("shutdown")`。不放在 `on_event("startup")` 里，因为 uAgents 执行 startup 处理函数前，会先 await 一次 Almanac 状态上报（1 秒超时，最多重试 10 次，带指数退避）。M7 实测桥接因此晚开几十秒，Pages Functions 的请求全部 5 秒超时。桥接服务和 uAgent 在同一个进程、同一个事件循环里，共享内存中的事件日志、single-flight 锁和限额计数。

桥接路由（Pages Functions 一对一映射到 PRD 5.4 的网页接口）：

| 桥接路由 | 对应网页接口 |
| --- | --- |
| `POST /bridge/runs` | `POST /api/runs` |
| `GET /bridge/runs/{runId}/events?after=<seq>` | `GET /api/runs/{runId}/events` |
| `POST /bridge/ask`（v2） | `POST /api/ask` |
| `POST /bridge/duel`（v3） | `POST /api/duel` |

每个请求必须带正确的 `X-Bridge-Secret`，否则返回 401。限额的键先取 `X-Client-IP`（Pages Functions 从 `CF-Connecting-IP` 抄写，因为跨 zone 子请求可能把 `CF-Connecting-IP` 改写成固定地址），再取 `CF-Connecting-IP`，最后取对端地址。IPv6 按 /64 归桶。Pages Functions 只转发 `Content-Type` 为 `application/json` 的 POST，其余返回 415，跨站页面借访客 IP 发简单请求的路就断了。

限额与 PRD 8.7 的差异（实现以 `agents/repocrew/limits.py` 为准）：

- 追问另有全局并发 8 个。
- Repo Duel（v3）：每个 client 每 10 分钟 45 次 duel 请求，不论是否命中缓存，挂到在飞 duel 的请求不计；其中需要 LLM 的结论每 10 分钟 10 次，全局并发 4 个，同时受每日 LLM 预算约束。
- `localize` 和 `retry: "auditor"` 只扣每日预算，不按 client 计数。
- `RunRegistry` 全局最多保留 2000 个 run（每个保留 10 分钟）。达到上限时拒绝新建任何 run，返回 `client_rate_limited` 和 15 秒等待；缓存结果照常返回。

### 3.4 launchd

- 生产进程跑在独立的只读生产 worktree 里，例如 `~/RepoCrew-prod`，检出 Sin 已放行的 commit。开发工作树里写到一半的代码，永远不会被 `KeepAlive` 重启加载。
- 生产 worktree 不重复安装依赖：`ops/run-agent.sh` 通过 `REPOCREW_PYTHON` 使用主仓库 `agents/.venv/bin/python` 的绝对路径，通过 `REPOCREW_ENV_FILE` 读主仓库的 `agents/.env`。
- 部署就是两步：生产 worktree 切到放行的 commit，再 `launchctl kickstart -k` 对应服务。
- 桩阶段（S1 之后到 G-B 之前）：`Coordinator` 桩用用户级 `~/Library/LaunchAgents`，不需要 `sudo`。
- G-B 起换成 `/Library/LaunchDaemons`，因为 V1-10 要求重启后不登录也能自动恢复。每个 plist 设 `UserName=sin`、`RunAtLoad=true`、`KeepAlive=true`，日志写到 `~/Library/Logs/repocrew/`。共 5 个：4 个 Agent 加 `cloudflared`。
- 每个 plist 只是 `ops/run-agent.sh <name>` 的薄封装，换主机时只改 plist 里的路径。

### 3.5 本机缓存

- 权威缓存放 `REPOCREW_CACHE_DIR`。生产默认 `~/Library/Application Support/RepoCrew/cache`，在所有工作树之外；开发默认 `agents/.cache/`，已在 `.gitignore`。一个键一个 JSON 文件，键名里的 `/`、`@`、`:` 转义后做文件名。
- `head:` 的 10 分钟过期用文件修改时间判断。
- `latest:` 只向前移动：写入的分析是本机最近一次解析到的 HEAD（不论 `head:` 是否过期），或者还不知道 HEAD 且该语种还没有指针时才移动，KV 里的指针同步。旧分享链接换新语言生成的分析照常按 `sha` 可读，但不会把指针拉回旧 commit。
- Repo Duel 结论存本机 `duel:{a}@{shaA}:vs:{b}@{shaB}:{lang}`，按有序对存，第一份结论保留，不进 KV。
- 编码后的文件名超过 180 字节时改用 `sha256-<键的哈希>`，两个长仓库名组成的 duel 键不再触发 `OSError(63)`。
- 不引入 SQLite 或 Redis。键量在几百到几千个，文件够用。
- KV 由 `Coordinator` 用 `httpx` 调 Cloudflare REST API 写入：`PUT /accounts/{account_id}/storage/kv/namespaces/{namespace_id}/values/{key}`。

### 3.6 ASI:One 参数

| 项 | 取值 | 依据 |
| --- | --- | --- |
| 端点 | `https://api.asi1.ai/v1`，用 `AsyncOpenAI(base_url=...)` | 官方文档：OpenAI 兼容 |
| 默认模型 | `asi1-mini`，传 `extra_body={"enable_thinking": False}` | `asi1-mini` 时延最低，推理可关。`asi1` 和 `asi1-ultra` 推理常开，只能调深度。G-A 在 flask 上实测：两者输出都合法，`asi1` 首 token 5.2 到 5.6 秒，`asi1-mini` 4.0 到 5.9 秒，保留 `asi1-mini` |
| 上下文 | 约 3 万 token 输入没有压力 | `asi1-mini` 窗口 262,144 token，建议输入预算 160,000 token。超长请求会被直接拒绝 |
| structured output | `response_format={"type": "json_schema", "json_schema": {"name": ..., "strict": True, "schema": ...}}` | `strict` 模式要求每个对象设 `additionalProperties: false`，所有键都列进 `required`，可选字段用 `"null"` 类型。pydantic 导出的 schema 要经一个小函数转换。G-A 实测：能与 `stream=True` 同时用；会强制执行 `minItems`、`maxItems`，所以 LLM schema 用 `item_bounds` 给节点、连线、导览、发现和 duel 证据设上下限 |
| 流式 | `stream=True`；`asyncio.wait_for` 等第一个 chunk，10 秒没到就切 Fallback | PRD 5.5；G-A 实测约 2.1 万 token 的真实 prompt 首 token 1.8 到 7.4 秒，原来的 3 秒会让每个中大型仓库都切走 |
| 重试 | SDK 设 `max_retries=0` | SDK 默认重试 2 次，会吃光预算。重试和 Fallback 由我们自己控制 |
| `max_tokens` | `Architect` 8000，`localize` 6000，`Auditor` 3000，duel 结论 700，追问 900 | G-A 实测：`strict` 模式把 JSON 排成带缩进的多行文本（约 42% 空白），完整系统图 10k 到 13.5k 字符，原来的 2500 会在 7k 字符左右截断 |
| `temperature` | 不传 | 文档建议没有理由就不改；每次请求也只能改 `temperature` 和 `top_p` |

### 3.7 Fallback

- 只认 OpenAI 兼容端点，三个环境变量：`FALLBACK_BASE_URL`、`FALLBACK_API_KEY`、`FALLBACK_MODEL`。与 ASI:One 共用 `llm.py` 的同一段调用代码。
- 候选：Cerebras `https://api.cerebras.ai/v1`、Groq `https://api.groq.com/openai/v1`。Workers AI 末选。
- 当前配置（零成本）：Cloudflare Workers AI `@cf/meta/llama-3.3-70b-instruct-fp8-fast`。G-A 实测：
	- 流式的 `json_schema` 输出会损坏，所以从环境变量读取的 Fallback 设 `stream_structured=False`：结构化调用整段返回，单次最长 60 秒，不发 `enable_thinking`。纯文本追问照常流式。
	- 上下文只有 2.4 万 token：flask 的快照约 2.08 万 token，加上 `max_tokens` 就被 413 拒绝。Fallback 只兜得住中小仓库。
	- 比 ASI:One 慢 2 到 3 倍：小仓库评审约 20 秒，系统图约 33 秒，duel 结论 8 到 10 秒。阶段超时已按此留出余量。
- 模型 ID 不写死，从账户的实时模型目录里选。选型标准按顺序：支持 `json_schema` 的 `strict` 模式；约 3 万 token 的 prompt 下总耗时 p50 最低。
- 风险：免费档的每分钟 token 上限可能低于单次 3 万 token。开账户后先看实际额度，不够就上付费档。
- 预设仓库的预热结果必须由 ASI:One 生成（PRD 5.8）。

### 3.8 后端排雷清单

| 雷 | 处理 |
| --- | --- |
| `httpx` 最新版 0.29.0 与 `uagents-core` 冲突 | 锁 0.28.1 |
| `openai` 3.x 换了 HTTP 依赖，文档不再提 `chat.completions` | 锁 2.54.0 |
| uAgents REST 读不到请求头和查询参数 | 桥接用 `aiohttp` |
| uAgents `send_message` 的 `timeout` 不约束底层 HTTP（issue #981） | 每次专家调用外包 `asyncio.wait_for` |
| uAgents `/submit` 无请求体上限（issue #977） | 桥接设 `client_max_size`；直连聊天时按闸门 G3 处理 `/submit` |
| uAgents 监听地址写死 `0.0.0.0` | macOS 防火墙隐身模式，路由器不做端口转发 |
| `asi1-mini` 默认 `presence_penalty` 1.5 且不能按请求修改，可能伤害重复键很多的 JSON | 闸门 G1 实测合格率，不行就换 `asi1` 并把推理深度调到最低 |
| ASI:One 文档没写 structured output 能否与 `stream=True` 同时用 | G-A 实测可以同时用 |
| ASI:One `strict` 模式把 JSON 排成多行缩进，token 消耗比内容多约四成 | `max_tokens` 按实测完整输出设（见 3.6），不再按内容估 |
| Workers AI 的流式 `json_schema` 输出损坏 | Fallback 结构化调用不流式（见 3.7） |
| `openai` 客户端 30 秒读超时也约束整段请求，Workers AI 的系统图要 33 秒 | 整段请求单独传 60 秒 `timeout` |
| 生产环境没有 `GITHUB_TOKEN` | `Scout` 拒绝启动（PRD 8.1） |

### 3.9 环境变量

变量名以 PRD 8.6 为准。`agents/.env.example` 列出全部变量，只放占位符。

| 变量 | 谁读 | 说明 |
| --- | --- | --- |
| `REPOCREW_PROFILE` | 全部 Agent | `dev` 或 `prod`，默认 `dev` |
| `REPOCREW_ENV_FILE` | 全部 Agent | 覆盖环境文件路径，生产 worktree 用它指向主仓库的 `agents/.env` |
| `REPOCREW_CACHE_DIR` | `Coordinator` | 覆盖权威缓存目录 |
| `REPOCREW_PYTHON` | `ops/run-agent.sh` | 覆盖 Python 解释器路径 |
| `COORDINATOR_SEED`、`SCOUT_SEED`、`ARCHITECT_SEED`、`AUDITOR_SEED` | 对应 Agent | seed，不入库，不打印 |
| `GITHUB_TOKEN` | `Scout`、`Coordinator` | 只读公开仓库的 fine-grained token |
| `ASI_ONE_API_KEY`、`ASI_ONE_BASE_URL`、`ASI_ONE_MODEL` | `Architect`、`Auditor`、`Scout` | ASI:One 的 Key、端点和模型名。`Scout` 自 v2 起为回答追问（V2-01）也读 |
| `FALLBACK_API_KEY`、`FALLBACK_BASE_URL`、`FALLBACK_MODEL` | `Architect`、`Auditor`、`Scout` | Fallback 的 Key、端点和模型名，读取方同上 |
| `REPOCREW_COORDINATOR_PORT`、`REPOCREW_SCOUT_PORT`、`REPOCREW_ARCHITECT_PORT`、`REPOCREW_AUDITOR_PORT`、`REPOCREW_BRIDGE_PORT` | 全部 Agent | 可选，单独覆写端口，见 3.2.1 |
| `BRIDGE_SECRET` | `Coordinator`、Pages Functions | 桥接共享密钥 |
| `CF_ACCOUNT_ID`、`CF_KV_NAMESPACE_ID`、`CF_KV_API_TOKEN` | `Coordinator` | KV 写入 |
| `MS_PROJECT_ID`、`MS_INGEST_KEY` | `Coordinator` | Merry Shipmas 遥测 |
| `CLOUDFLARE_API_TOKEN` | 本机 `wrangler pages deploy` | Pages 编辑权限；只在部署命令的环境里出现 |
| `VITE_MS_PROJECT_SLUG` | `web/vite.config.ts` | 生产构建注入 `/u.js` 的 `data-project` |

### 3.10 Agent 消息体积口径

PRD 8.2 的裁剪上限一律按 JSON 序列化后的字节数计算，不按原始 UTF-8 字节计算。常量和计量函数都在 `agents/repocrew/models.py`：`json_bytes()`，以及 `MAX_EXCERPT_JSON_BYTES`（单个片段 8 KB）、`MAX_EXCERPTS_TOTAL_JSON_BYTES`（全部片段 80 KB）、`MAX_CITABLE_PATHS_JSON_BYTES`（`citablePaths` 32 KB）、`MAX_TREE_SUMMARY_JSON_BYTES`（`treeSummary` 16 KB）。`Scout` 裁剪时只能用 `json_bytes()` 量，不能用 `len(s.encode())`。

原因：uAgents 把消息写成 `base64(model.json())`。`json()` 默认 `ensure_ascii`，制表符和引号转义后占 2 字节，中日韩字符转成 `\uXXXX` 后占 6 字节，base64 再乘约 1.33。M2 用制表符和引号密集的最坏内容实测：

| 上限口径 | 最坏 `AuditRequest` 的完整签名信封 | 是否满足 PRD 5.4 的 256 KB |
| --- | --- | --- |
| JSON 序列化字节 | 178,783 字节 | 满足 |
| 原始 UTF-8 字节 | 273,823 字节 | 超出 |

## 4. Cloudflare

### 4.1 组件

| 组件 | 版本或配置 |
| --- | --- |
| Pages 项目 | 项目名 `repocrew`。**不连接 Git**，只用 `wrangler pages deploy` 直传：`pnpm -C web build`，再 `pnpm -C web exec wrangler pages deploy dist --project-name repocrew --branch main`。推送 `main` 不会触发任何部署，每次生产部署都要 Sin 放行。凭据用 `CLOUDFLARE_API_TOKEN`（Pages 编辑权限），或 Sin 在本机 `wrangler login` 一次。没有 `404.html`，Pages 对未知路径自动回落 `index.html`，SPA 路由直接可用 |
| Pages Functions | `web/functions/`，TypeScript。只做转发、事件轮询转发和 KV 只读 |
| KV | 一个命名空间，在 Pages 上绑定为 `REPOCREW_KV` |
| Pages 环境变量 | `BRIDGE_URL=https://api-repocrew.sin6626.me`；`BRIDGE_SECRET` 用加密变量 |
| `wrangler` | `4.173.1`，`pnpm add -D`，不全局安装 |
| `@cloudflare/workers-types` | `5.20261210.1` |
| `cloudflared` | `2026.12.0`，`brew install cloudflared`。具名 Tunnel 的 ingress 只有一条有效规则：`api-repocrew.sin6626.me` 指向 `http://127.0.0.1:8787`，最后一条兜底 `http_status:404`。闸门 G3 选定直连聊天时，再加一条指向 8000 的 `/submit` |

### 4.2 额度

- Workers 免费档：每天 10 万次请求；每次调用最多 50 个子请求；CPU 每请求 10 ms，等待网络的时间不算；流式响应时长不限。
- KV 免费档：每天 10 万次读、1000 次写；同一个键每秒最多写 1 次；单值最大 25 MiB。PRD 5.8 规定每次运行最多写 2 次 KV。

### 4.3 事件通道：浏览器 500 毫秒轮询

| 方案 | 结论 |
| --- | --- |
| 浏览器每 500 毫秒轮询一次 `GET /api/runs/{runId}/events?after=<seq>` | **采用**。每次轮询是一次 Pages Functions 调用、一个子请求。一次 15 秒的冷启动约 30 次调用；每天 10 万次够 3000 次冷启动，远高于 LLM 每日上限对应的约 750 次 |
| Pages Functions 包成 SSE | 不采用。`Coordinator` 不能推，函数内部仍要每 500 毫秒拉一次。每次调用最多 50 个子请求，只够撑 25 秒，而整轮超时是 22 秒，加上 `localize` 就会撞线 |

升级路线：调用量成问题时，让桥接支持长轮询 `?after=<seq>&wait=8`，有新事件才返回。前端协议不变。

### 4.4 本地开发

- `ops/dev-up.sh` 一条命令起假 LLM、4 个 dev profile 的 Agent 和 `wrangler pages dev`；`ops/dev-down.sh` 全部关掉。UI 联调只用这两个脚本，不碰 `agents/`。
- `wrangler pages dev` 在 8788 端口跑 Functions，本地 KV 由 wrangler 模拟。`ops/seed-local-kv.sh` 用 `wrangler kv bulk put --local` 把 `shared/fixtures/` 灌进去。
- Vite 开发服务器用 `server.proxy` 把 `/api` 和 `/badge` 转到 8788。
- 本地 Functions 的 `BRIDGE_URL` 指向 dev 桥接 `http://127.0.0.1:8797`。
- 远端 KV 的读回验证用 `CF_KV_API_TOKEN` 直接 curl Cloudflare REST API，不依赖 `wrangler login`。

## 5. 前端

### 5.1 依赖清单

全部用 `pnpm` 安装并精确锁版本。Node 用本机的 `v24.21.0`，`pnpm` 用本机的 `12.6.0`。

| 包 | 版本 | 用途 |
| --- | --- | --- |
| `vite` | `8.4.2` | 构建 |
| `@vitejs/plugin-react` | `6.3.1` | React 支持 |
| `react`、`react-dom` | `19.3.1` | UI |
| `typescript` | `7.0.2` | 只用于 `tsc --noEmit` 类型检查。7.x 是原生编译器，JS API 与 6.x 不同；以后若有工具依赖 TS 的 JS API，退回 `6.0.3` |
| `@types/react`、`@types/react-dom` | `19.3.3`、`19.3.0` | 类型 |
| `tailwindcss`、`@tailwindcss/vite` | `4.3.5` | 样式 |
| `@base-ui/react` | `1.9.0` | Primitives，经 shadcn Base 版引入 |
| `shadcn` | `4.24.1` | CLI，只用 `pnpm dlx shadcn@4.24.1` 运行，不装进依赖 |
| `@xyflow/react` | `13.1.0` | 画布 |
| `@dagrejs/dagre` | `3.1.5` | 分层布局 |
| `motion` | `15.0.2` | 动效 |
| `shiki`、`@shikijs/langs` | `4.6.1` | 代码高亮，只用 `shiki/core` 加 `shiki/engine/javascript`，语言按需动态 import |
| `lucide-react` | `1.91.0` | 图标 |
| `@primer/octicons-react` | `19.43.1` | 只用 `MarkGithubIcon` |
| `@fontsource-variable/ibm-plex-sans` | `5.3.1` | Latin 正文 |
| `@fontsource/ibm-plex-mono` | `5.3.2` | 路径、地址、sha、标题栏 |
| `vitest` | `5.1.2` | 前端逻辑层单测 |
| `json-schema-to-typescript` | `16.0.0` | 只用 `pnpm dlx` 运行，生成 `contract.gen.ts` |

不引入：路由库、状态管理库、i18n 库、聊天 SDK、Vaul、Sonner、cmdk、任何 CJK 字体 npm 包。

### 5.2 关键实现约定

- **框架**：Vite SPA，不用 SSR 框架。v2 分享页按语言输出的 OG 标签，由 Pages Functions 拦截 `/tour/*` 请求，用 `HTMLRewriter` 改写 `index.html` 的 meta。
- **路由**：不引入路由库。`web/src/lib/route.ts` 用正则匹配 `/`、`/tour/:owner/:repo` 和 v3 的 `/duel/...`，导航用 `history.pushState`。
- **状态**：React state 加 `useSyncExternalStore`。语言和主题各一个小 store。
- **事件轮询**：`web/src/lib/useRunEvents.ts` 每 500 毫秒请求 `after=<最后的 seq>`，按 `seq` 排序去重，`done` 为 `true` 时停止。
- **i18n**：自写 typed dictionary，零依赖。`type Dict = typeof en`，其余三种语言写成 `const zh = {...} satisfies Dict`。少键编译报错，多键被多余属性检查拦下，对应 PRD 7.3 的键集合一致。`web/scripts/check-i18n.ts`（Main 维护）用 Node 24 直接运行，检查空值，并检查 `web/src/components/` 下没有中日韩字符（组件里不写死界面文案，PRD 7.3）。英文硬编码 v1 靠 Reviewer 看。字典分工：Main 只种逻辑层自己用的键（错误码、语言名）；UI 任务可以在四个字典里加键。插值用 `{n}`，英文复数用 `Intl.PluralRules`，数字和日期用 `Intl`。
- **代码高亮**：`codeToHast` 转成 React 元素渲染，不走 `dangerouslySetInnerHTML`（PRD 8.5）。不能整包引入 `shiki/bundle/web`（gzip 后 695 KB）。
- **LLM 文本渲染**：专家发言和 v2 回答只用自写的 `<AgentText>`：按反引号切出 `<code>`，其余按纯文本输出，任何 URL 都不变成链接（PRD 8.4）。不用 shadcn AI Elements 的 `MessageResponse` 或 Streamdown。
- **开发日志**：`web/src/lib/api.ts` 在开发环境打印每次接口调用的状态码、方法、URL、参数、请求头和响应体，生产构建不打印（PRD 8.8）。

### 5.3 前端排雷清单

| 雷 | 处理 |
| --- | --- |
| React Flow 13 删除了 `colorMode` prop | 用 `forceColorMode`（见 6.4） |
| React Flow 13 的 `fitViewOptions.padding` 数字改为像素 | 按像素写，抽屉打开时用 `padding.right` |
| React Flow 13 只支持 ESM，样式在 `@layer xyflow` 里 | 我们不进 layer 的样式天然优先，不写 `!important` |
| Vaul 已停更（最后一版 2024-12） | 抽屉用 Base UI Drawer |
| shadcn Base 版里 Sonner 已换成 Base UI Toast | 用 Base UI Toast |
| shadcn Command 仍基于 cmdk，会间接引入 Radix | v1 不做命令面板 |
| AI Elements 的 Message 用 Streamdown 渲染 Markdown，违反 PRD 8.4 | v2 只借布局，正文用 `<AgentText>` |
| Lucide 1.0 删除了全部品牌图标 | GitHub 图标用 `@primer/octicons-react` 的 `MarkGithubIcon` |
| 中国大陆访问不了 Google Fonts | 字体全部自托管；CJK 用系统字体栈（见 6.9） |
| `@ibm/plex-sans-sc` 解压后 124 MB，`@fontsource/ibm-plex-sans-jp` 37 MB | CJK 字体包不进 `node_modules`；真要用时只把切好的 woff2 放进 `public/` |
| Sin 的 `Profile 6` 装了暗色扩展，会改写页面颜色 | UI 自查和 Sweep 验色前，对 localhost 和生产域名关闭该扩展，或换干净的 profile |
| PRD 5.8 禁止为缓存结果伪造进度 | 回放只做 ≤ 200 毫秒的淡入；逐笔绘制、计时增长、修订云绘制只在实时运行时随 `StageEvent` 触发 |
| 四语切换时布局不能变（PRD 7.5） | 节点卡固定 240×88；dagre 只依赖结构和尺寸，四语坐标完全一致 |

## 6. 视觉规范：方向 A 制图台 Drafting Table

### 6.1 性格

一张会自己画出来的工程图纸。图上能看出三个人的笔迹：`Scout` 用蓝色铅笔打测绘辅助线，`Architect` 用墨线画结构，`Auditor` 用红色铅笔圈出问题。

v1 同时上线两套主题：暖白图纸（`light`）和蓝晒夜图（`dark`）。两套都不用发光、外光晕、渐变和模糊阴影，层级只靠线宽、颜色和留白。蓝晒底色的色相在 209° 到 212° 之间，是偏青的普鲁士蓝，不进 230° 以上的蓝紫区。

### 6.2 语义 Token

两套主题 20 个 token 同名、一一对应。`<html data-theme>` 只取 `light` 或 `dark`。对比度都用 WCAG 2.x 相对亮度公式算出。文字要求 ≥ 4.5:1；控件边界、焦点环和有含义的图形要求 ≥ 3:1；纯装饰不设要求。

| Token | 用途 | 阈值 | 暖白图纸 | 对比度（对 paper / sheet） | 蓝晒夜图 | 对比度（对 paper / sheet） |
| --- | --- | --- | --- | --- | --- | --- |
| `paper` | 画布底 | 无 | `#F4F2EC` | 无 | `#0E2136` | 无 |
| `sheet` | 节点卡、抽屉、标题栏、修订表、代码块底 | 无 | `#FBFAF6` | 1.07 | `#132B44` | 1.13 |
| `grid-minor` | 24px 细网格 | 装饰 | `#E9E5DB` | 无 | `#18324D` | 1.24 / 1.10 |
| `grid-major` | 120px 粗网格 | 装饰 | `#DDD8CC` | 无 | `#1F3D5C` | 1.46 / 1.29 |
| `hairline` | 装饰分隔线 | 装饰 | `#CFCABE` | 1.46 / 1.57 | `#2A4B6B` | 1.80 / 1.59 |
| `control-border` | 输入框、按钮、切换器边框 | ≥ 3 | `#8C877C` | 3.19 / 3.42 | `#6A8BAB` | 4.57 / 4.05 |
| `ink-1` | 主文字 | ≥ 4.5 | `#1C1B18` | 15.38 / 16.49 | `#E9EEF3` | 13.95 / 12.35 |
| `ink-2` | 次文字、连线标签 | ≥ 4.5 | `#55524A` | 6.97 / 7.47 | `#B3C3D3` | 9.05 / 8.01 |
| `ink-3` | 弱文字、行号、非焦点节点文字 | ≥ 4.5 | `#6B675F` | 5.03 / 5.39 | `#8DA3B8` | 6.25 / 5.54 |
| `pen-scout` | `Scout` 笔迹、代码字符串 | ≥ 4.5 | `#2D6A9F` | 5.11 / 5.47 | `#7CC6E0` | 8.54 / 7.56 |
| `pen-architect` | `Architect` 墨线 | ≥ 4.5 | `#1C1B18` | 15.38 / 16.49 | `#E9EEF3` | 13.95 / 12.35 |
| `pen-auditor` | `Auditor` 红铅、修订云、△ | ≥ 4.5 | `#B8361F` | 5.23 / 5.61 | `#F28B72` | 6.76 / 5.98 |
| `construction` | 非焦点节点的施工辅助虚线框 | 装饰 | `#A9C4DC` | 1.61 | `#3D6284` | 2.54 / 2.25 |
| `approve-green` | 亮点 ✓ | ≥ 4.5 | `#2F6F45` | 5.39 / 5.78 | `#8ACB9F` | 8.63 / 7.64 |
| `code-number` | 代码里的数字和常量 | ≥ 4.5 | `#7A5C1E` | 5.55 / 5.95 | `#E0B872` | 8.74 / 7.74 |
| `node-border` | 节点卡 1.25px 边框 | ≥ 3 | `#1C1B18` | 15.38 | `#B3C3D3` | 9.05 / 8.01 |
| `edge` | 连线和箭头 | ≥ 3 | `#55524A` | 6.97 | `#8DA3B8` | 6.25 / 5.54 |
| `focus-ring` | 2px 焦点环，外偏移 2px | ≥ 3 | `#2D6A9F` | 5.11 / 5.47 | `#7CC6E0` | 8.54 / 7.56 |
| `code-cite-bg` | 被 `Auditor` 引用的代码行底色，左侧另加 2px `pen-auditor` 竖线 | 无 | `#F7E9E3` | 无 | `#1B3552` | 无 |
| `scrim` | 移动端底部弹层遮罩 | 无 | `#1C1B1852` | 无 | `#050C1499` | 无 |

补充规则：

- 在 `code-cite-bg` 上，代码可能用到的所有文字色都 ≥ 4.5:1。最低的是 `ink-3`：浅色 4.75，暗色 4.81。
- `construction` 按装饰处理。它只在导览或抽屉打开时给非焦点节点画虚线框，节点仍靠 `ink-3` 的标签文字（≥ 5.0）被认出和点击，所以刻意画得很淡。备选严格版（所有线条都 ≥ 3:1）：浅色 `#7495B5`（对 sheet 3.00），暗色 `#557C9E`（3.69 / 3.27），代价是辅助线的淡化感变弱。v1 用装饰版。
- 暗色主题的节点默认边框用 `node-border`（即 `ink-2` 的值），焦点节点提到 `ink-1`。10 张卡都用纯白边框太刺眼。
- 暗色主题给正文加 `-webkit-font-smoothing: antialiased`。
- 两套主题都不用阴影。抽屉和标题栏只靠 1px 的 `node-border` 竖线和底色差与画布分开。
- 组件里只写 `var(--token)` 或 Tailwind 映射出来的类名，不写任何 Hex。`web/scripts/check-hex.sh`（Main 在 M1 创建，被检查方不写自己的检查）在 `web/src/components/` 里搜 Hex，命中即失败，并挂进 `ops/check.sh`。

```css
:root, [data-theme="light"] {
	color-scheme: light;
	--paper:#F4F2EC; --sheet:#FBFAF6; --grid-minor:#E9E5DB; --grid-major:#DDD8CC; --hairline:#CFCABE;
	--control-border:#8C877C; --ink-1:#1C1B18; --ink-2:#55524A; --ink-3:#6B675F;
	--pen-scout:#2D6A9F; --pen-architect:#1C1B18; --pen-auditor:#B8361F; --construction:#A9C4DC;
	--approve-green:#2F6F45; --code-number:#7A5C1E; --node-border:#1C1B18; --edge:#55524A;
	--focus-ring:#2D6A9F; --code-cite-bg:#F7E9E3; --scrim:#1C1B1852;
}
[data-theme="dark"] {
	color-scheme: dark;
	--paper:#0E2136; --sheet:#132B44; --grid-minor:#18324D; --grid-major:#1F3D5C; --hairline:#2A4B6B;
	--control-border:#6A8BAB; --ink-1:#E9EEF3; --ink-2:#B3C3D3; --ink-3:#8DA3B8;
	--pen-scout:#7CC6E0; --pen-architect:#E9EEF3; --pen-auditor:#F28B72; --construction:#3D6284;
	--approve-green:#8ACB9F; --code-number:#E0B872; --node-border:#B3C3D3; --edge:#8DA3B8;
	--focus-ring:#7CC6E0; --code-cite-bg:#1B3552; --scrim:#050C1499;
}
/* Tailwind 4: @custom-variant dark (&:where([data-theme=dark], [data-theme=dark] *));
	@theme inline { --color-paper: var(--paper); 其余 token 同样映射 } */
```

### 6.3 Shiki 双主题

写两个最小的 TextMate 主题 `repocrew-paper` 和 `repocrew-blueprint`，scope 列表完全相同，只有颜色不同。调用方式：

```ts
codeToHast(code, { lang, themes: { light: paperTheme, dark: blueprintTheme }, defaultColor: false })
```

每个 token 的 span 上都带 `--shiki-light` 和 `--shiki-dark` 两个变量，切换主题完全由 CSS 完成，不重新高亮。不用 Shiki 自带的 `createCssVariablesTheme`，它粒度太粗，区分不了数字和常量。

| 角色 | TextMate scopes | 暖白图纸 | 蓝晒夜图 | 字形 |
| --- | --- | --- | --- | --- |
| 默认、变量、参数 | `source`、`variable`、`variable.parameter` | `#1C1B18` | `#E9EEF3` | 常规 |
| 关键字、存储类型、标签名 | `keyword`、`storage`、`storage.type`、`storage.modifier`、`keyword.control`、`entity.name.tag`、`markup.heading` | `#1C1B18` | `#E9EEF3` | bold |
| 函数 | `entity.name.function`、`support.function`、`meta.function-call` | `#1C1B18` | `#E9EEF3` | 常规 |
| 类型、类、属性名 | `entity.name.type`、`entity.name.class`、`support.type`、`support.class`、`entity.other.attribute-name` | `#55524A` | `#B3C3D3` | 常规 |
| 字符串 | `string`、`string.template`、`markup.underline.link` | `#2D6A9F` | `#7CC6E0` | 常规 |
| 数字、常量、转义、正则 | `constant.numeric`、`constant.language`、`constant.character.escape`、`string.regexp`、`markup.inline.raw` | `#7A5C1E` | `#E0B872` | 常规 |
| 注释 | `comment`、`punctuation.definition.comment` | `#6B675F` | `#8DA3B8` | italic |
| 标点、运算符 | `punctuation`、`keyword.operator`、`meta.brace` | `#6B675F` | `#8DA3B8` | 常规 |
| diff 新增 | `markup.inserted` | `#2F6F45` | `#8ACB9F` | 常规 |
| diff 删除、非法 | `markup.deleted`、`invalid` | `#B8361F` | `#F28B72` | 常规 |
| 代码块底 | `editor.background` | `#FBFAF6` | `#132B44` | 无 |
| 行号 | 自己渲染 | `ink-3` | `ink-3` | tabular-nums |

红色只留给 `Auditor`：语法高亮里只有 diff 删除和非法代码用红色。

```css
[data-theme="light"] .shiki, [data-theme="light"] .shiki span {
	color: var(--shiki-light); font-style: var(--shiki-light-font-style); font-weight: var(--shiki-light-font-weight);
}
[data-theme="dark"] .shiki, [data-theme="dark"] .shiki span {
	color: var(--shiki-dark); font-style: var(--shiki-dark-font-style); font-weight: var(--shiki-dark-font-weight);
}
.shiki { background: var(--sheet); }
.line[data-cited] { background: var(--code-cite-bg); box-shadow: inset 2px 0 0 var(--pen-auditor); }
```

### 6.4 React Flow 13 主题规则

1. 主题只有一个来源。全局 store 算出 `resolvedTheme`（`light` 或 `dark`），同时写 `<html data-theme>`、`style.colorScheme`，并传给 `<ReactFlow forceColorMode={resolvedTheme}>`。显式传 `forceColorMode` 是为了让画布永远不自己去读系统设置。
2. 在 `.react-flow` 上只写一次覆盖块，值全部引用 token：

```css
.react-flow {
	--xy-background-color: var(--paper);
	--xy-node-background-color: var(--sheet);
	--xy-node-color: var(--ink-1);
	--xy-node-border: 1.25px solid var(--node-border);
	--xy-node-border-radius: 2px;
	--xy-node-boxshadow-hover: none;
	--xy-node-boxshadow-selected: 0 0 0 2px var(--focus-ring);
	--xy-edge-stroke: var(--edge);
	--xy-edge-stroke-width: 1.25;
	--xy-edge-stroke-selected: var(--ink-1);
	--xy-edge-label-color: var(--ink-2);
	--xy-edge-label-background-color: var(--paper);
	--xy-handle-background-color: var(--ink-2);
	--xy-handle-border-color: var(--sheet);
	--xy-controls-button-background-color: var(--sheet);
	--xy-controls-button-background-color-hover: var(--paper);
	--xy-controls-button-color: var(--ink-1);
	--xy-controls-button-color-hover: var(--ink-1);
	--xy-controls-button-border-color: var(--control-border);
	--xy-controls-box-shadow: none;
	--xy-selection-background-color: color-mix(in srgb, var(--pen-scout) 10%, transparent);
	--xy-selection-border: 1px dashed var(--pen-scout);
	--xy-attribution-background-color: transparent;
}
.rc-grid-minor { --xy-background-pattern-lines-color: var(--grid-minor); }
.rc-grid-major { --xy-background-pattern-lines-color: var(--grid-major); }
```

3. 两层网格：两个 `<Background variant="lines">`，`gap` 分别为 24 和 120，各带不同的 `id` 和 `className`。颜色只用 CSS 变量提供，不通过 `color` prop 传 `var()`，SVG 表现属性对 CSS 变量的支持不可靠。
4. 切换主题时画布不动：只改 CSS 变量，不重新布局，不调 `fitView`，视口保持不变。节点组件不在 JS 里读主题。流动墨点和修订云用 `currentColor` 或 token 着色。

### 6.5 顶栏主题切换器与防闪烁

- 位置：顶栏最右，顺序为 `[语言切换器，固定 112px][主题切换，32×32]`。375px 下位置不变，用 padding 把可点区域扩到 44×44。
- 形态：纯图标按钮，Lucide `Sun` 和 `Moon` 放在同一个 16px 图标盒里。切换时用 `AnimatePresence mode="popLayout"` 做透明度加 `scale .8 → 1` 的交叉淡入，弹簧 `visualDuration .16, bounce 0`。按钮宽度恒定。Base UI Tooltip 显示说明，焦点环用 `focus-ring`。
- `aria-label` 写成动作句，i18n 键 `theme.toDark` 和 `theme.toLight`：

| 语言 | 切到暗色 | 切到浅色 |
| --- | --- | --- |
| zh | 切换到蓝晒夜图 | 切换到暖白图纸 |
| en | Switch to Blueprint | Switch to Paper |
| ja | 青焼きに切り替え | 白図面に切り替え |
| ko | 청사진으로 전환 | 백지 도면으로 전환 |

- 默认与记忆：首次访问跟随系统 `prefers-color-scheme`。用户点过之后写 `localStorage['repocrew.theme']`。没有存储值时监听 `matchMedia('(prefers-color-scheme: dark)')` 的 `change` 实时跟随；有存储值后不再跟随。v1 不提供「恢复跟随系统」的入口。
- 切换过程：浏览器支持 `document.startViewTransition` 且用户没开减少动态效果时，用 180ms 交叉淡入。否则直接切换，同时在 `<html>` 上临时加 `data-theme-switching`，配合 `[data-theme-switching] * { transition: none !important }`，下一帧移除。
- 运行时切换同步更新三处：`data-theme`、`colorScheme`、`meta[name="theme-color"]`。

防首屏闪烁脚本内联在 `web/index.html` 的 `<head>`，放在所有样式表之前：

```html
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#F4F2EC">
<script>
(function () {
	try {
		var t = localStorage.getItem('repocrew.theme');
		if (t !== 'light' && t !== 'dark') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
		var d = document.documentElement;
		d.setAttribute('data-theme', t);
		d.style.colorScheme = t;
		document.querySelector('meta[name="theme-color"]').content = t === 'dark' ? '#0E2136' : '#F4F2EC';
	} catch (e) {}
})();
</script>
```

`web/public/_headers` 若配置 CSP，要把这段脚本的 `sha256` 哈希加进 `script-src`。自查标准：浅色和暗色各刷新 10 次，首帧都不先闪成另一套颜色；切换时画布、抽屉、Shiki 代码块、标题栏都没有残留旧色。

### 6.6 组件规格

**节点卡与连线**

- 节点卡固定 240×88，`sheet` 底，1.25px `node-border` 边框，圆角 2px。左上角是等宽的类型标签框（`API`、`DATA`、`WORKER`）。标签区固定两行高，中日韩约 16 字换行。底部用等宽字写文件数。右上角挂 `Auditor` 角标：红圈数字是槽点数，绿色 ✓ 数字是亮点数。角标等 `Architect` 和 `Auditor` 都完成后才挂。
- 连线：1.25px `edge`，窄角实心箭头。连线标签用 11px 等宽字放在纸底色上，不加边框，把线打断。
- 流动墨点（v2）：3px，平时每条边 1 颗，焦点边 3 颗。用 SVG `<animateMotion>` 或 CSS `offset-path`，不用 `stroke-dasharray` 动画，不加 `filter`。`prefers-reduced-motion: reduce` 时只去掉墨点，箭头保留。
- 非焦点状态：节点变成 `construction` 色的虚线框，文字用 `ink-3`，不是简单降透明度。

**指挥条：标题栏 Title Block**（固定在画布右下角，宽 380px）

```text
┌──────────┬────────────────┬─────────────────┬────────┬───────────┐
│ 测绘     │ ▲ Scout        │ agent1q…x7f  ⧉  │  4.1 s │ —         │
│ 绘制     │ ■ Architect    │ agent1q…a2c  ⧉  │  6.8 s │ asi1-mini │
│ 审核     │ ● Auditor      │ agent1q…9d0  ⧉  │  5.2 s │ asi1-mini │
├──────────┴────────────────┴─────────────────┴────────┴───────────┤
│ 图号 pallets/flask@a1b2c3d   回放 · 2026-12-14 09:12   Coordinator ↗ │
└──────────────────────────────────────────────────────────────────┘
```

- 格线是图纸标题栏的规范，不算「盒子套盒子」。三位专家用颜色加形状双重区分：▲ `pen-scout`、■ `pen-architect`、● `pen-auditor`。耗时用 tabular-nums，列宽固定。
- 实况发言写在画布左上角的「说明 GENERAL NOTES」栏，编号依次追加，每行前面是专家的形状符号。超出固定高度后，最早的几条淡出。这一栏离所有可点击控件都远。
- 375px 下标题栏收成底部一行。

**评审面板：修订表 REVISIONS**（画布右上角，宽度与标题栏一致，可收起）

- 每条发现一行：`△1  高  耦合  标题  证据路径 ↗`。槽点用红色修订三角，亮点用绿色 ✓。
- `nodeIds` 为空的发现只在这里出现。
- `Auditor` 失败时显示失败原因和 **重试**，按钮固定在表头右侧。

**5 步导览：详图索引圈**

- 镜头用 `fitView({ nodes, duration: 720, interpolate: "smooth", ease: easeInOutCubic, padding })` 飞到焦点组。
- 焦点组旁出现直径 28px 的详图索引圈：横线上写步骤号，下写 5，用引线连到焦点组外框。
- 讲解面板在左下角，固定 6 行高。上一步、播放、下一步三个图标按钮固定在面板左缘，不随文案移动。面板顶部一排 5 个小索引圈，当前步骤实心。
- 自动播放中点任意节点，立即打断镜头动画并暂停。

**节点详图抽屉**（Base UI Drawer，右侧 440px，375px 下改为底部弹层）

- `sheet` 底，左边 1px `node-border` 竖线。抬头写「详图 · 节点名」加类型标签。内容只靠间距分组，不套框。
- 文件列表是等宽行，每行带 ↗。代码预览按 Diffs 的层级：文件路径做文件头，右侧「在 GitHub 打开 ↗」；行号从 `Excerpt.startLine` 起；`Auditor` 引用的行加 `data-cited`。
- 槽点前面是红色铅笔点，亮点前面是绿色 ✓。
- 抽屉打开时，`fitView` 设 `padding.right` 把焦点节点让到抽屉左侧。

**首屏**：整页是一张图纸。仓库输入框是图纸的「标题」字段，`owner/repo` 用大号等宽字。4 张预设卡片编号 A-01 到 A-04，v1 先做文字卡片。

**签名时刻（只在实时运行时触发）**：`Architect` 完成时连线用 `pathLength` 逐笔画出，总时长 ≤ 600ms；`Auditor` 完成时修订表逐行写入；两者都完成后，红色修订云逐个圈住有槽点的节点，旁边挂与修订表编号对应的 `△1`。回放模式直接显示结果。

v1 必做：纸面 token、固定尺寸节点卡、标题栏、说明栏、修订表、非焦点蓝色虚线、详图索引圈加 smooth 镜头、图纸式抽屉加 Shiki、静态修订云。移到 v2（见 `TASKS.md` 的 v2 区块）：流动墨点、连线逐笔画出、修订云绘制动画、50 fps 验收、首屏缩略图。

### 6.7 动效参数

统一用 `visualDuration` 加 `bounce`，全局包一层 `<MotionConfig reducedMotion="user">`。

| 场景 | 参数 |
| --- | --- |
| 按钮、开关按下 | `{ type: "spring", visualDuration: 0.16, bounce: 0 }` |
| 抽屉进出（PRD 要求 ≤ 300ms） | `{ type: "spring", visualDuration: 0.26, bounce: 0 }` |
| 专家发言入场 | `{ type: "spring", visualDuration: 0.3, bounce: 0.1 }`，`y: 4 → 0`，不缩放 |
| 卡片和面板 layout 变化 | `{ type: "spring", visualDuration: 0.35, bounce: 0.15, mass: "auto" }` |
| 导览镜头 | React Flow `fitView`：`duration: 720`，`interpolate: "smooth"`，`ease: easeInOutCubic` |

规则：高频操作不做动画；不从 `scale(0)` 开始；退场比入场快；动画都能被打断。

### 6.8 字体

- Latin：IBM Plex Sans（400、500、600）和 IBM Plex Mono（路径、agent 地址、sha、标题栏）。字号阶梯 12、14、16、20、28，正文 14/22。标题栏里的 Latin 标签用 Plex Mono 11px 大写，字距 +0.08em。
- Latin 字面单独声明 `unicode-range: U+0000-00FF, U+0100-024F, U+2122`，让中日文的引号、省略号、间隔号落到 CJK 字体上。
- CJK：v1 用系统字体栈，不加载 webfont。zh 不走 Google Fonts。

### 6.9 四语 CJK 排版

1. 按 `<html lang>` 分别配字体栈，避免同一汉字码位在中文页面显示成日文字形：

```css
:lang(zh) { font-family: var(--font-latin), "PingFang SC", "HarmonyOS Sans SC", "MiSans", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans CJK SC", "Noto Sans SC", sans-serif; }
:lang(ja) { font-family: var(--font-latin), "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic UI", Meiryo, sans-serif; }
:lang(ko) { font-family: var(--font-latin), "Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif; }
```

2. 行高与字距：Latin 正文 14/20，标题字距 -0.02em。CJK 正文 14/22 到 24（行高 1.6 到 1.7），标题字距 0。CJK 不用 400 以下的字重。
3. 断行：ko 用 `word-break: keep-all`；ja 用 `line-break: strict`；标题用 `text-wrap: balance`，正文用 `text-wrap: pretty`；路径和 agent 地址用 `overflow-wrap: anywhere`。
4. 渐进增强：`text-autospace: normal`；`text-spacing-trim: trim-start`（只有 Chromium 支持，其他浏览器忽略）。
5. 长短文案不撑爆布局：
	- 节点卡固定尺寸，标签区固定两行。
	- 导览讲解面板固定 6 行高，控件在不随文字移动的固定一行。
	- 导览控件用纯图标按钮，`aria-label` 和 Tooltip 本地化。
	- 语言切换器触发按钮固定 112px 宽，显示各语言自称：中文、English、日本語、한국어。
	- 带文字的按钮（如 **实时重跑**）设最小宽度，不和高频控件挨着。
6. 数字：耗时、计数、「n / 5」、sha 一律 `tabular-nums`，最小宽度用 `ch`。`Intl.NumberFormat` 固定 1 位小数，例如 `4.1 s`。

## 7. 标杆参考站

| 站点 | 学什么 |
| --- | --- |
| [Stately](https://stately.ai) | 当前状态只加约 2px 的描边，不改填色、不发光，导览聚焦照此克制处理。图下方一行等宽摘要（`7 states · 8 transitions · 1 unreachable`），指挥条摘要行照此写。连线中段的大写等宽事件名胶囊，节点右上角的警告小角标 |
| [Railway](https://railway.com) | 详情面板从右侧盖在画布上，画布不重新布局。画布控件是左侧一列 24px 小方块。日志每行左侧 2px 彩色竖线表示来源，耗时 tabular 右对齐，专家发言照此格式 |
| [Diffs by Pierre](https://diffs.com) | 代码抽屉的层级：行号极弱灰，改动行只用 2px 左竖线加极淡底色，不加边框、不套盒子，文件头写路径，右侧放 tabular 数字 |
| [Linear](https://linear.app)，及 [How we redesigned the Linear UI](https://linear.app/now/how-we-redesigned-the-linear-ui) | 主题从少数几个源变量派生，换主题不会漏改。标签、图标、按钮横竖严格对齐 4px 网格。浮在内容右下角的 Agent 面板，v2 追问输入框参考它 |
| [Vercel Geist](https://vercel.com/geist/introduction) | [色阶语义](https://vercel.com/geist/colors)：背景、边框、高对比底色、次要文字、主要文字各占固定级数。token 换主题只改值、不改用法 |
| [Rauno Freiberg](https://rauno.me) 与 [Emil Kowalski](https://emilkowal.ski) | Rauno 的 [Invisible Details of Interaction Design](https://rauno.me/craft/interaction-design)：自动播放中点节点要立即打断镜头。Emil 的 [Great Animations](https://emilkowal.ski/ui/great-animations)：高频操作不做动画、不从 `scale(0)` 开始、退场比入场快、动画可打断 |

反面检验：[GitDiagram](https://gitdiagram.com) 是直接竞品，用淡紫渐变大背景、紫色强调字、深色节点卡下方写等宽文件名。紫色加「仓库转图」加等宽文件名卡片这套组合已被它占用。RepoCrew 约束如下：

- 全站不用紫色和蓝紫渐变。
- Name-Swap 检验：标题栏三人署名、三色笔迹、详图索引圈、修订云都直接来自三位专家和 5 步导览。任何新增视觉元素都要回答「换成 GitDiagram 或 DeepWiki 还讲得通吗」，讲得通就不做。

## 8. 验证纪律

- 出网：生产出网和 `cloudflared` 的长连接都经过 Sin 的 Clash Verge（系统代理 `127.0.0.1:7897`，TUN 模式）。任何脚本都不修改或关闭代理设置。`ops/probe-egress.sh` 的报告见 `.workflow/gates/g0-egress.md`。
- 浏览器验证用 `ego-browser` 独立临时空间（`Sin (Chrome)` / `Profile 6`），验完 `await task.finish({ keep: [] })`。验色前先对 localhost 和生产域名关闭暗色扩展。
- UI 自查矩阵：1440px 和 375px，乘以 `light` 和 `dark`，乘以 zh、en、ja、ko。
- 包管理只用 `pnpm`，严禁 `npm` 和 `npx`。Python 只用 `agents/.venv`。
- 长驻进程（Vite、wrangler、四个 Agent 的前台调试进程）用完即关。

## 9. 阶段 3 首日实测闸门

| 闸门 | 测什么 | 怎么测 | 通过标准 | 不通过时 |
| --- | --- | --- | --- | --- |
| G1 ASI:One | structured output 能否与 `stream=True` 同时用；`asi1-mini`（关 thinking）和 `asi1`（推理深度最低）在 4 个预设仓库上各跑 2 次的严格 JSON 合格率；约 3 万 token 输入下的首 token 时延和输出速率 | `agents/scripts/gate_asi_one.py`，报告写进 `.workflow/gates/g1-asi-one.md` | 选出合格率最高、并行后整轮 p50 ≤ 15 秒的模型 | 按 3.8 的对应条目处理；并行后 p50 仍超过 15 秒，按 PRD 5.5 把网页 SLA 改为「首图 ≤ 15 秒」。结果回写 PRD 5.5 和本文件 3.6 |
| G2 美区冷启动 | 单用户冷启动经生产域名的端到端耗时，覆盖 GitHub、ASI:One、Tunnel 三段。对象一律是非预设仓库 `expressjs/express`，不污染预设缓存 | 测量脚本 `ops/gate-cold-start.sh`：先在本机对生产域名跑 3 次作基线；再由 `.github/workflows/gate-us-egress.yml`（只能 `workflow_dispatch` 手动触发）开 7 个 matrix 作业、`max-parallel: 1`，每个作业串行跑 3 次 `force: true`，共 21 个样本，约 12 分钟。3 次正好等于单 IP 每 10 分钟的重跑限额。返回 `client_rate_limited` 的样本无效，按 `retryAfterSec` 等待后重测，不计入失败率。报告写进 `.workflow/gates/g2-us-egress.md` | p50 ≤ 15 秒且失败率 ≤ 5% | 用 `ops/run-agent.sh` 这套启动方式迁到美区云主机，其余契约不变 |
| G3 聊天入口与消息上限 | Agentverse Mailbox 往返时延（10 次）；ASI:One 是否渲染第二张卡片；专家之间 256 KB 消息能否送达 | ASI:One 实发消息计时；本机构造 256 KB 的 `AuditRequest` 送一次。报告写进 `.workflow/gates/g3-chat-entry.md` | Mailbox 往返 ≤ 3 秒；256 KB 消息送达 | 往返超过 3 秒：改为经 Tunnel 直连 `/submit`，并按 PRD 5.1 限制请求体 ≤ 512 KB。Cloudflare 免费档若无法按请求体大小拦截，改由桥接服务反代 `/submit` 并限 512 KB，同时在 PRD 修订记录登记。第二张卡片不渲染：只发一张 |

聊天软线 = 15 秒 − G3 实测的投递往返 − 1 秒，结果回写 PRD 5.5。

## 10. 来源

- PyPI：`uagents`、`uagents-core`、`httpx`、`aiohttp`、`pydantic`、`openai`、`python-dotenv`、`pytest`、`pytest-asyncio`、`respx`、`cosmpy`
- npm registry：第 5.1 节全部前端包、`wrangler`、`@cloudflare/workers-types`
- GitHub releases：`cloudflare/cloudflared`
- 本机：`ShipRoast/agent/.venv` 已安装版本；`uagents/asgi.py`、`uagents/resolver.py`、`uagents/agent.py` 源码
- 文档：[uAgents REST endpoints](https://uagents.fetch.ai/docs/guides/rest_endpoints)、[ASI:One Models](https://docs.asi1.ai/documentation/models)、[ASI:One Structured Data](https://docs.asi1.ai/documentation/build-with-asi-one/structured-data)、[ASI:One OpenAI Compatibility](https://docs.asi1.ai/documentation/build-with-asi-one/openai-compatibility)、[Cloudflare Workers Limits](https://developers.cloudflare.com/workers/platform/limits/)
- 前端与视觉：UI Agent 阶段 2 调研报告第 7 节列出的全部来源，包括 React Flow 13 更新说明与迁移指南、shadcn Base UI 默认化公告、Base UI Drawer、Shiki Bundles、Motion 过渡参数、IBM Plex、Pretendard、W3C 中日文行内空白

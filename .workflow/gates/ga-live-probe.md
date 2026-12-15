# G-A 真实 ASI:One 与 Cloudflare Workers AI 实测

| 项 | 值 |
| --- | --- |
| 时间 | 2026-12-15 |
| 主端点 | `https://api.asi1.ai/v1`，`asi1-mini`，`stream=True` + `json_schema` `strict: true` + `enable_thinking: false` |
| Fallback | Cloudflare Workers AI `@cf/meta/llama-3.3-70b-instruct-fp8-fast`（OpenAI 兼容端点，免费档） |
| GitHub | 匿名（未设 `GITHUB_TOKEN`），全程 23 次 REST 调用（每小时 60 次） |
| 样本仓库 | `sindresorhus/escape-string-regexp`（13 个文件）、`pallets/flask`（228 个文件，提示约 2.1 万 token）、`honojs/hono`（534 个文件） |
| 缓存 | 全部写进临时目录，未碰生产缓存；KV 只写了非预设的 `escape-string-regexp` |
| 密钥 | 探针进程内读取，所有输出经脱敏；`llm.py` 的切换告警里 0 处密钥、0 处探针假 Key |

时间单位为秒。TTFT 是从发出请求到第一个内容分块。

## 1. 协议兼容

- `asi1-mini` 接受 `stream=True` 与 `strict` 的 `json_schema` 同时使用，也接受 `enable_thinking: false`；小请求 TTFT 1.96，返回合法 JSON。
- `strict` 模式会强制执行数组的 `maxItems`：要求 8 项、上限 3 时，3 次都只返回 3 项。
- `strict` 模式会把 JSON 排版成带缩进的多行文本，约 42% 是空白字符。

## 2. 修复前暴露的问题

| 问题 | 证据 | 修复 |
| --- | --- | --- |
| 系统图被 `max_tokens` 截断 | 11 次 `Architect` 中 6 次在 7.1k 到 7.9k 字符处断成不完整的 JSON；放开上限后，完整系统图为 10k 到 13.5k 字符 | `MAP_MAX_TOKENS` 2500 → 8000，`LOCALIZE_MAX_TOKENS` 3000 → 6000，`AUDIT_MAX_TOKENS` 1500 → 3000 |
| 首 token 3 秒太紧 | flask 规模的 TTFT 为 3.6 到 7.4，生产配置下每次都会切到 Fallback | `FIRST_TOKEN_TIMEOUT_SEC` 3 → 10 |
| 节点超出上限 | 一次返回 12 个节点，V4 判无效 | LLM schema 给 nodes 3–10、edges 2–24、tour 5–5、findings 3–6、duel 证据每边 1–3 设上下限，ASI:One 会强制执行；校验照旧检查计数 |
| 阶段超时太紧 | `Scout` 9.7–11、`Architect` 11.7–16.6，而原超时是 10 和 12 | `Scout` 25、`Architect` 60、`Auditor` 30、duel 结论 30（给 Fallback 留出余量） |
| Workers AI 流式 JSON 损坏 | `stream=True` 加 `json_schema` 返回 `{"answer"::{,"count":}` 这类残片，结构化调用全部失败 | 从环境变量读取的 Fallback 设 `stream_structured=False`：结构化调用整段返回，单次请求最长 60 秒；纯文本追问仍然流式 |
| Workers AI 整段请求超时 | 客户端默认 30 秒读超时，小仓库系统图要 33 秒 | 整段请求单独设 60 秒超时 |

## 3. 修复后：ASI:One 生产配置

TTFT 上限 10 秒，Fallback 已配置；结果全部为 `provider = asi-one`，没有发生一次切换。

| 调用 | 次数 | 成功 | TTFT 最小 / p50 / 最大 | 总耗时最小 / p50 / 最大 |
| --- | --- | --- | --- | --- |
| `Architect` 英文（小仓库、flask、hono） | 12 | 12 | 2.13 / 4.59 / 5.93 | 9.52 / 14.53 / 17.21 |
| `Auditor` 英文 | 6 | 6 | 2.61 / 4.82 / 6.23 | 4.07 / 7.07 / 8.77 |
| `localize` flask 系统图 → zh、ja、ko | 3 | 3 | 1.79 / 2.28 / 2.31 | 4.75 / 4.85 / 7.09 |
| Repo Duel 结论，小仓库 vs flask，4 语 | 4 | 4 | 2.03 / 2.84 / 3.19 | 3.23 / 3.57 / 3.80 |

修复前、放开 `max_tokens` 的那轮里，`localize`（flask 的系统图和评审各 3 语，共 6 次）全部成功，总耗时 2.6 到 4.0；duel 的 4 语结论也全部成功。

### 四语与 `language_ok`

- Repo Duel 结论两轮共 8 次（en、zh、ja、ko 各 2 次），`language_ok` 8/8 通过。中日韩结论里虽有英文仓库名和路径（例如「ES module는 …」「Flask更紧密耦合…」），也没有被误杀。
- `localize` 9 次全部通过 `checked_texts` 的语种检查。

### 追问（三专家，flask）

| 专家与语言 | TTFT | 总耗时 | 引用 | `Scout` 补读文件 | 流中 URL |
| --- | --- | --- | --- | --- | --- |
| `Scout` en（指定节点） | 7.11 | 7.69 | 3 | 5 | 0 |
| `Architect` en（指定节点） | 3.96 | 4.57 | 3 | 0 | 0 |
| `Auditor` en（整仓） | 4.75 | 5.37 | 1 | 0 | 0 |
| `Architect` zh | 5.19 | 5.31 | 1 | 0 | 0 |
| `Architect` ja | 4.67 | 5.22 | 0 | 0 | 0 |
| `Architect` ko | 4.09 | 4.21 | 2 | 0 | 0 |

`Scout` 的 TTFT 包含先从 raw.githubusercontent.com 补读 5 个文件的时间。

### `asi1` 对比 `asi1-mini`（flask）

`asi1`：`Architect` 2/2 成功，TTFT 5.55 和 5.24，总耗时 12.81 和 19.36；`Auditor` 1/1 成功，TTFT 5.33，总耗时 9.34。两者都合法，`asi1` 的首 token 略慢，所以默认模型保留 `asi1-mini`。

## 4. 端到端（`agents/scripts/warm_presets.py`，在单进程里跑真实管线，只用 ASI:One）

| 仓库与语言 | 结果 | 耗时 |
| --- | --- | --- |
| `escape-string-regexp` en、zh、ja、ko | 4/4，写入 KV | 13.2、5.4、4.0、6.0 |
| `pallets/flask` en、zh、ja、ko | 4/4 | 44.8（第 1 次尝试失败，第 2 次成功：`Scout` 9.9 + `Architect` 14.0，`Auditor` 8.1 与之并行）、3.9、5.2、4.5 |
| `honojs/hono` en、zh、ja、ko | 4/4 | 24.3（`Scout` 10.1 + `Architect` 14.2）、5.5、6.1、5.7 |
| Repo Duel flask vs hono，4 语 | 4/4 结论写入缓存，`provider = asi-one` | 2.9 到 3.6 |

flask 第一次冷启动失败的原因当时没有记录。之后在同样的快照上又跑了 12 次 `Architect` 和 `Auditor`，0 失败。脚本现在会在结果行里写出失败的尝试和原因。

KV 闭环：`escape-string-regexp` 4 个语种的 `latest:` 指针和分析经 Cloudflare REST API 读回，与本机缓存逐字段相同，`provider` 全为 `asi-one`，共 8 次写入。

## 5. Fallback（Cloudflare Workers AI）

| 调用 | 方式 | 结果 | 耗时 |
| --- | --- | --- | --- |
| 结构化（小 schema、系统图、评审） | 流式 | JSON 损坏，全部无效 | 不适用 |
| 小 schema | 整段 | 合法 | 2.16 |
| 小仓库评审 | 整段（经真实切换） | 合法，`provider = fallback` | 19.78 |
| 小仓库系统图 | 整段（经真实切换） | 合法，7 个节点、5 步导览 | 33.01 |
| 小仓库系统图 → ja | 整段（经真实切换） | 合法 | 29.59 |
| duel 结论 en、zh | 整段（经真实切换） | 合法，`language_ok` 通过 | 7.50、10.07 |
| 纯文本追问 | 流式 | 正常 | 3.04 |
| flask 系统图 | 整段 | HTTP 413：输入约 2.08 万 token 加 `max_tokens` 超出模型 2.4 万 token 的上下文 | 不适用 |

- 主端点用错误 Key 返回 401，告警写明「switching to fallback model …」；告警里 0 处真实密钥，也没有探针假 Key。
- Fallback 只兜得住中小仓库：接近 8.2 上限的快照会超出 Workers AI 的上下文窗口；而且比 ASI:One 慢 2 到 3 倍。

## 6. 尚未完成的 G-A 项

- `GITHUB_TOKEN` 没有配置：4 个预设的 `Scout` 还没用只读 Token 跑过；匿名额度每小时 60 次。
- `fetchai/uAgents`、`umami-software/umami` 还没有跑。
- `asi1` 与 `asi1-mini` 在 4 个预设上各跑 2 次的严格 JSON 合格率：目前只有 flask 的数据。
- `expressjs/express` 的 dev 冷启动：本轮在单进程里跑了 flask 和 hono 的真实管线，没有起 4 个 uAgents 进程。

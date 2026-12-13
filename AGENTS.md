# RepoCrew — 项目工程协作规范

## 项目定位
**RepoCrew** 是面向 **Merry Shipmas 2026（Fetch.ai 主赛道 + Shelled AI Power-Up）** 的新一代旗舰作品：雇佣一支真实运行在 Fetch.ai 上的工程专家 Agent 团队（`Scout` / `Architect` / `Auditor`），把任意公开 GitHub 仓库一键变成「可交互系统漫游图 + 5 步镜头导览 + 实况专家协作解说」，默认随浏览器语言自动适配 **中文 / 英文 / 日文 / 韩语** 四语种。

## 真相源文档（严禁绕过）
- 工作流总控配置：`.workflow/config.md`
- 需求唯一真相源：`PRD.md`（阶段 1 经 Advisor (0) 审查并由 Sin 冻结）
- 技术栈与视觉锚点：`TechStack.md`（阶段 2 由 Main + UI 调研并由 Sin 拍板锁定）
- 串行任务账本：`TASKS.md`（阶段 3 串行推进，严禁多写手并行改同一工作区）

## 全局与项目铁律
1. **包管理**：本机磁盘空间紧张，一律使用 `pnpm`，严禁使用 `npm` / `npx`。
2. **文件删除**：禁止 `rm -rf` 等批量删除命令；删单文件只能使用 `rm -- "<exact-path>"`。
3. **浏览器验证**：使用 `ego-browser` 独立临时空间（`Sin (Chrome)` / `Profile 6`），验完务必 `await task.finish({ keep: [] })` 释放；严禁触碰日常 Google Chrome、Ego Lite `space 0`（番茄）与 `space 45`（`xianyu-im-bridge`）。
4. **Fetch.ai 真一体化**：网页端必须真正调用 Fetch.ai 多 Agent 编排后端与真实大模型推理（优先 Fetch.ai `ASI:One` 推理 API），绝不做两张皮割裂或静态 if/else 假壳；严禁将任何 API Key、`AGENT_SEED`、`MS_INGEST_KEY` 写入 Git。
5. **Git 规范**：使用中文 Conventional Commits，个人项目提交与 PR 描述**严禁添加 `Co-Authored-By: Claude`**。
6. **上线红线**：未经 Sin 明确放行，严禁直推生产部署或点击 Merry Shipmas 最终提交。

## 常用命令
- 全量检查（每条任务验收的第一行）：`bash ops/check.sh`
- Python 依赖：`agents/.venv`（本机 Python 3.14），安装用 `agents/.venv/bin/python -m pip install --no-cache-dir -r agents/requirements.txt`
- 前端依赖：`pnpm -C web install`（只用 pnpm）
- 打印 4 个 Agent 地址（不输出 seed）：`agents/.venv/bin/python agents/scripts/print_addresses.py --profile dev|prod`；生成 `web/src/lib/agents.ts`：加 `--ts`
- 启动单个 Agent：`REPOCREW_PROFILE=dev ops/run-agent.sh coordinator`（开发联调一律用 dev profile，用完关掉）
- 出网探针：`bash ops/probe-egress.sh`，报告写进 `.workflow/gates/g0-egress.md`
- `agents/.env`（prod seed 与密钥）和 `agents/.env.dev`（dev 固定 seed）不入库，任何输出都不打印 seed

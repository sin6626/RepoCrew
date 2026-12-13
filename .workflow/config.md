# Workflow Config

- **Project**: RepoCrew
- **Default Track**: Track 1（0→1 完整轨 · 黑客松高速迭代）
- **Branch Strategy**: main（空仓新项目直接在 main 推进）
- **Stage 2 Ryugi Policy**: 高速迭代阶段**跳过 Ryugi 多轮交互画板展示**；阶段 2 仅交付「视觉层技术栈选型 + 设计师/标杆风格调研」供 Sin 选定方向后直接锁定 `TechStack.md` 进入阶段 3，仅在 Sin 主动提出抠细节时再开启 Ryugi 画板
- **Production Red Line**: 未经 Sin 明确放行，严禁擅自部署生产或公开提交 Merry Shipmas 最终评审

## Models（Sin 已确认）
- **Main Agent**: `claude/claude-opus-5-5` (`--effort xhigh`)
- **UI Agent** (`--keep-open`): `claude/claude-opus-5-5` (`--effort xhigh`)
- **Reviewer Agent**: `antigravity/gemini-4-carbon-high`
- **Sweep Agent** (fresh each run): `antigravity/gemini-4-neon-xhigh`
- **Advisor Agent** (fresh each run): `claude/claude-fable-5-2` (`--effort high`)
- **Benchmark Agent** (optional, fresh each run): `antigravity/gemini-4-neon-xhigh`

## UI 禁碰核心功能清单（Protected Core Flows）
- [ ] Fetch.ai uAgents 真实多 Agent 编排与 ASI:One 推理管线契约
- [ ] GitHub 公开仓库实时只读抓取与真实文件路径锚定（零幻觉）
- [ ] 四语种自动检测（zh / en / ja / ko）与一键切换状态契约
- [ ] 交互漫游图核心节点/连线数据模型与 5 步导览状态机
- [ ] Merry Shipmas 官方遥测（`fetch_users_ping.py` / 公开访客统计）

## 选定的标杆参考站（Taste Anchors）
- 待阶段 2 UI Agent 调研并由 Sin 挑选后填入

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
Sin 于 2026-12-13 拍板，风格方向为「方向 A · 制图台 Drafting Table」，暖白图纸与蓝晒夜图双主题。完整规范见 `TechStack.md` 第 6 节和第 7 节。

- Stately: <https://stately.ai>（学习点：当前状态只加约 2px 描边、不改填色不发光；图下方等宽摘要行；连线中段的等宽事件名胶囊和节点警告角标）
- Railway: <https://railway.com>（学习点：详情面板盖在画布上、画布不重新布局；24px 极简画布控件；日志左侧 2px 来源竖线加 tabular 耗时）
- Diffs by Pierre: <https://diffs.com>（学习点：代码抽屉层级，行号极弱灰，引用行只用 2px 左竖线加淡底色，不加边框不套盒子）
- Linear: <https://linear.app>（学习点：主题从少数源变量派生；横竖严格对齐 4px 网格；浮在内容右下角的 Agent 面板）
- Vercel Geist: <https://vercel.com/geist/introduction>（学习点：色阶语义固定级数，换主题只改值不改用法）
- Rauno Freiberg / Emil Kowalski: <https://rauno.me>、<https://emilkowal.ski>（学习点：动画可打断，自动播放中点节点立即打断镜头；高频操作不做动画、不从 `scale(0)` 开始、退场比入场快）
- 反面检验 GitDiagram: <https://gitdiagram.com>（直接竞品，占用了紫色加等宽文件名卡片的组合；RepoCrew 全站不用紫色和蓝紫渐变，新增视觉元素必须通过 Name-Swap 检验）

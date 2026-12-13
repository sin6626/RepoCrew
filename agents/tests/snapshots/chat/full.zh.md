**pallets/flask@49943b5** · Python · 236 个文件

Flask 是一个 WSGI 微框架：sans-IO 核心外面包一层很薄的 WSGI，每个请求一个上下文，会话、JSON 和模板都可以替换。

**系统结构** · 共 10 个组件，列出 6 个
- **CLI 加载器** · `src/flask/cli.py`
- **Flask 应用** · `src/flask/app.py`
- **Scaffold 基类** · `src/flask/sansio/scaffold.py`
- **蓝图** · `src/flask/blueprints.py`
- **应用与请求上下文** · `src/flask/ctx.py`
- **请求与响应** · `src/flask/wrappers.py`

**亮点**
- sans-IO 核心便于测试 · `src/flask/sansio/app.py`
- 上下文变量基于 contextvars · `src/flask/globals.py`

**槽点**
- app.py 是 1686 行的枢纽 · `src/flask/app.py`
- 会话安全取决于 SECRET_KEY · `src/flask/sessions.py`

**专家**
- Scout · `agent1qtmj5n03utrvvndlvaxc94cq6nh49almwp648hvgxkldz3a6vedes3f0d45` · 跳过
- Architect · `agent1qt6m55s6qpmrt2w76qh42p8dlylhkp2lz3dl793k4nlhr3m7fk7qxwhe9nf` · 3.4 秒 · asi1-mini
- Auditor · `agent1qfasnr4vk3wyu0kj7qzgm5h8978yyfw20k5umz0kqv540qc503y4gdnfjq3` · 2.9 秒 · asi1-mini

[打开交互漫游图](https://repocrew.sin6626.me/tour/pallets/flask?lang=zh&sha=49943b5a94413a530761350f04e896f76e8d620e)

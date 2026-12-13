**pallets/flask@49943b5** · Python · 236 files

Flask is a WSGI micro-framework: a sans-IO core under a thin WSGI layer, with a context per request and pluggable sessions, JSON, and templates.

**Architecture** · 6 of 10 components
- **CLI loader** · `src/flask/cli.py`
- **Flask application** · `src/flask/app.py`
- **Scaffold base** · `src/flask/sansio/scaffold.py`
- **Blueprints** · `src/flask/blueprints.py`
- **App and request context** · `src/flask/ctx.py`
- **Request and Response** · `src/flask/wrappers.py`

**Highlights**
- Sans-IO core keeps logic testable · `src/flask/sansio/app.py`
- Context locals use contextvars · `src/flask/globals.py`

**Risks**
- app.py is a 1,686-line hub · `src/flask/app.py`
- Sessions depend on SECRET_KEY · `src/flask/sessions.py`

**Agents**
- Scout · `agent1qtmj5n03utrvvndlvaxc94cq6nh49almwp648hvgxkldz3a6vedes3f0d45` · 3.9 s
- Architect · `agent1qt6m55s6qpmrt2w76qh42p8dlylhkp2lz3dl793k4nlhr3m7fk7qxwhe9nf` · 6.4 s · asi1-mini
- Auditor · `agent1qfasnr4vk3wyu0kj7qzgm5h8978yyfw20k5umz0kqv540qc503y4gdnfjq3` · 5.1 s · asi1-mini

[Open the interactive tour](https://repocrew.sin6626.me/tour/pallets/flask?lang=en&sha=49943b5a94413a530761350f04e896f76e8d620e)

**pallets/flask@49943b5** · Python · 파일 236개

Flask는 sans-IO 코어에 얇은 WSGI 계층을 얹고, 요청마다 컨텍스트를 쌓으며, 세션·JSON·템플릿을 교체할 수 있는 WSGI 마이크로 프레임워크입니다.

**시스템 구조** · 전체 10개 구성 요소 중 6개
- **CLI 로더** · `src/flask/cli.py`
- **Flask 앱** · `src/flask/app.py`
- **Scaffold 기반 클래스** · `src/flask/sansio/scaffold.py`
- **블루프린트** · `src/flask/blueprints.py`
- **앱 및 요청 컨텍스트** · `src/flask/ctx.py`
- **요청과 응답** · `src/flask/wrappers.py`

**장점**
- sans-IO 코어로 테스트가 쉬움 · `src/flask/sansio/app.py`
- contextvars 기반 컨텍스트 변수 · `src/flask/globals.py`

**위험**
- app.py는 1686줄짜리 허브 · `src/flask/app.py`
- 세션 보안은 SECRET_KEY에 달림 · `src/flask/sessions.py`

**에이전트**
- Scout · `agent1qtmj5n03utrvvndlvaxc94cq6nh49almwp648hvgxkldz3a6vedes3f0d45` · 건너뜀
- Architect · `agent1qt6m55s6qpmrt2w76qh42p8dlylhkp2lz3dl793k4nlhr3m7fk7qxwhe9nf` · 3.4초 · asi1-mini
- Auditor · `agent1qfasnr4vk3wyu0kj7qzgm5h8978yyfw20k5umz0kqv540qc503y4gdnfjq3` · 2.9초 · asi1-mini

[인터랙티브 투어 열기](https://repocrew.sin6626.me/tour/pallets/flask?lang=ko&sha=49943b5a94413a530761350f04e896f76e8d620e)

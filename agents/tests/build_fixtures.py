import json
import re
import sys
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from repocrew.models import (
	MAX_EXCERPT_JSON_BYTES,
	Analysis,
	ArchitectureMap,
	AuditReport,
	RepoSnapshot,
	RunResponse,
	ScoutSummary,
	StageEvent,
	json_bytes,
)
from repocrew.validate import backfill_node_ids, cited_paths

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "shared" / "fixtures"
ADDRESSES = dict(re.findall(r'(\w+): "(agent1\w+)"', (ROOT / "web/src/lib/agents.ts").read_text()))
IGNORED_DIRS = {"node_modules", "vendor", "dist", "build", "out", "target", ".next", "coverage", "__pycache__"}
DOC_EXTENSIONS = {".md", ".mdx", ".txt", ".rst", ".adoc", ".json", ".yaml", ".yml", ".toml", ".csv"}
EXCERPT_WINDOW = 40
FETCHED_AT = "2026-12-13T10:00:00Z"
CREATED_AT = "2026-12-13T10:00:11Z"

FLASK = {
	"owner": "pallets",
	"name": "flask",
	"sha": "49943b5a94413a530761350f04e896f76e8d620e",
	"excerpts": {
		"pyproject.toml": ("[project]", "manifest"),
		"src/flask/cli.py": ("def find_best_app(", "entry"),
		"src/flask/app.py": ("class Flask(App):", "core"),
		"src/flask/sansio/app.py": ("class App(Scaffold):", "core"),
		"src/flask/sansio/scaffold.py": ("class Scaffold:", "core"),
		"src/flask/blueprints.py": ("class Blueprint(SansioBlueprint):", "core"),
		"src/flask/sansio/blueprints.py": ("def record(", "core"),
		"src/flask/ctx.py": ("si = self.app.session_interface", "core"),
		"src/flask/globals.py": ("_cv_app: ContextVar", "core"),
		"src/flask/wrappers.py": ("class Request(RequestBase):", "core"),
		"src/flask/sessions.py": ("class SecureCookieSessionInterface(", "core"),
		"src/flask/templating.py": ("def render_template(", "core"),
		"src/flask/json/provider.py": ("class DefaultJSONProvider(", "core"),
		"src/flask/config.py": ("def from_envvar(", "config"),
	},
	"nodes": [
		("cli", "entry", [("src/flask/cli.py", "def find_best_app(", 3)]),
		("app", "service", [("src/flask/app.py", "class Flask(App):", 2), ("src/flask/sansio/app.py", "class App(Scaffold):", 2)]),
		("scaffold", "service", [("src/flask/sansio/scaffold.py", "class Scaffold:", 2)]),
		("blueprints", "api", [("src/flask/blueprints.py", "class Blueprint(SansioBlueprint):", 2), ("src/flask/sansio/blueprints.py", "def record(", 8)]),
		("context", "service", [("src/flask/ctx.py", "def push(self)", 6), ("src/flask/globals.py", "_cv_app: ContextVar", 0)]),
		("wrappers", "api", [("src/flask/wrappers.py", "class Request(RequestBase):", 2)]),
		("sessions", "data", [("src/flask/sessions.py", "class SecureCookieSessionInterface(", 4)]),
		("templating", "ui", [("src/flask/templating.py", "def render_template(", 14)]),
		("json", "service", [("src/flask/json/provider.py", "class DefaultJSONProvider(", 4)]),
		("config", "config", [("src/flask/config.py", "def from_envvar(", 6)]),
	],
	"edges": [
		("e01", "cli", "app", "calls", [("src/flask/cli.py", "def find_best_app(", 12)]),
		("e02", "cli", "config", "reads", [("src/flask/cli.py", "def load_dotenv(", 2)]),
		("e03", "app", "scaffold", "imports", [("src/flask/sansio/app.py", "class App(Scaffold):", 0)]),
		("e04", "app", "config", "reads", [("src/flask/sansio/app.py", "def make_config(", 2)]),
		("e05", "app", "context", "calls", [("src/flask/app.py", "def wsgi_app(", 2)]),
		("e06", "app", "wrappers", "calls", [("src/flask/app.py", "def make_response(", 2)]),
		("e07", "app", "sessions", "calls", [("src/flask/app.py", "session_interface: SessionInterface", 0)]),
		("e08", "app", "templating", "calls", [("src/flask/app.py", "def create_jinja_environment(", 2)]),
		("e09", "app", "json", "calls", [("src/flask/sansio/app.py", "json_provider_class: type[JSONProvider]", 0)]),
		("e10", "app", "blueprints", "calls", [("src/flask/sansio/app.py", "def register_blueprint(", 2)]),
		("e11", "blueprints", "scaffold", "imports", [("src/flask/sansio/blueprints.py", "class Blueprint(Scaffold):", 0)]),
		("e12", "blueprints", "app", "writes", [("src/flask/sansio/blueprints.py", "def record(", 8)]),
		("e13", "context", "wrappers", "reads", [("src/flask/ctx.py", "def push(self)", 6)]),
		("e14", "context", "sessions", "reads", [("src/flask/ctx.py", "si = self.app.session_interface", 2)]),
		("e15", "context", "app", "reads", [("src/flask/globals.py", '_cv_app, "app"', 0)]),
		("e16", "templating", "context", "reads", [("src/flask/templating.py", "def render_template(", 14)]),
		("e17", "templating", "wrappers", "renders", [("src/flask/templating.py", "def stream_template(", 2)]),
		("e18", "sessions", "json", "calls", [("src/flask/sessions.py", "def get_signing_serializer(", 5)]),
		("e19", "wrappers", "json", "calls", [("src/flask/wrappers.py", "class Request(RequestBase):", 0)]),
		("e20", "json", "wrappers", "renders", [("src/flask/json/provider.py", "def response(", 2)]),
		("e21", "sessions", "config", "reads", [("src/flask/sessions.py", 'app.config["SECRET_KEY_FALLBACKS"]', 0)]),
		("e22", "scaffold", "templating", "reads", [("src/flask/sansio/scaffold.py", "template_folder", 0)]),
		("e23", "blueprints", "cli", "emits", [("src/flask/blueprints.py", "self.cli = AppGroup()", 0)]),
		("e24", "app", "cli", "emits", [("src/flask/app.py", "self.cli = cli.AppGroup()", 0)]),
	],
	"tour": [
		(["cli", "app"], ["e01"]),
		(["app", "scaffold", "blueprints"], ["e03", "e10", "e11"]),
		(["context", "wrappers"], ["e05", "e13"]),
		(["sessions", "json"], ["e18", "e20"]),
		(["templating", "config"], ["e08", "e04"]),
	],
	"findings": [
		("f1", "highlight", "structure", None, [("src/flask/sansio/app.py", "class App(Scaffold):", 2)]),
		("f2", "highlight", "maintainability", None, [("src/flask/globals.py", "_cv_app: ContextVar", 0)]),
		("f3", "highlight", "structure", None, [("src/flask/json/tag.py", None, 0)]),
		("f4", "risk", "coupling", "high", [("src/flask/app.py", None, 0)]),
		("f5", "risk", "security", "medium", [("src/flask/sessions.py", "def get_signing_serializer(", 5), ("src/flask/app.py", '"SECRET_KEY": None', 0)]),
		("f6", "risk", "maintainability", "low", [("src/flask/globals.py", '_cv_app, "g"', 0)]),
	],
}

ESCAPE = {
	"owner": "sindresorhus",
	"name": "escape-string-regexp",
	"sha": "a7f7dabaf336bda98d2166848af15d9168b10bcf",
	"excerpts": {
		"package.json": ('"type": "module"', "manifest"),
		"index.js": ("export default function", "entry"),
		"index.d.ts": ("Escape RegExp special characters.", "core"),
		"test.js": ("import test from 'ava';", "core"),
	},
	"nodes": [
		("escape", "entry", [("index.js", "export default function", 10)]),
		("types", "api", [("index.d.ts", "export default function", 0)]),
		("manifest", "config", [("package.json", '"exports": "./index.js"', 1)]),
	],
	"edges": [
		("s1", "manifest", "escape", "imports", [("package.json", '"exports": "./index.js"', 0)]),
		("s2", "types", "escape", "imports", [("index.d.ts", "export default function", 0)]),
	],
	"tour": [
		(["manifest"], ["s1"]),
		(["escape"], []),
		(["escape"], []),
		(["types", "escape"], ["s2"]),
		(["manifest", "types"], ["s1"]),
	],
	"findings": [
		("h1", "highlight", "structure", None, [("index.js", "export default function", 10)]),
		("h2", "highlight", "maintainability", None, [("index.d.ts", "@example", 8)]),
		("r1", "risk", "testing", "low", [("test.js", "test('main'", 5)]),
	],
}

TEXT = {
	"en": {
		"headline": "Flask is a WSGI micro-framework: a sans-IO core under a thin WSGI layer, with a context per request and pluggable sessions, JSON, and templates.",
		"nodes": {
			"cli": ("CLI loader", "The `flask` command finds your app object and runs it. It also loads `.env` files before the app starts."),
			"app": ("Flask application", "The central object that wires routing, config, and extensions together. `Flask` adds the WSGI entry point on top of the sans-IO `App` core."),
			"scaffold": ("Scaffold base", "Shared base for apps and blueprints. It stores routes, error handlers, and template and static folder settings."),
			"blueprints": ("Blueprints", "Reusable bundles of routes that record their setup steps. The app replays those steps when you register the blueprint."),
			"context": ("App and request context", "Pushes a context for each request and stores it in a `ContextVar`. Globals like `request` and `g` read from it."),
			"wrappers": ("Request and Response", "Flask's subclasses of the Werkzeug request and response objects. They add JSON helpers and app-aware limits."),
			"sessions": ("Cookie sessions", "Signs session data into a cookie with `itsdangerous`. Without `SECRET_KEY` the app only gets a null session."),
			"templating": ("Jinja templating", "Renders templates through an app-aware Jinja environment. One loader searches the template folders of every blueprint."),
			"json": ("JSON provider", "Pluggable JSON serialization used by `jsonify`, request parsing, and sessions."),
			"config": ("Config", "A dict subclass that loads settings from files, objects, and environment variables."),
		},
		"edges": {
			"e01": "locates and runs the app", "e02": "loads .env before startup", "e03": "inherits the route registry",
			"e04": "builds app.config", "e05": "pushes a context per request", "e06": "makes Response objects",
			"e07": "opens and saves sessions", "e08": "creates the Jinja environment", "e09": "instantiates app.json",
			"e10": "registers blueprints", "e11": "inherits the route registry", "e12": "replays deferred setup",
			"e13": "binds the request object", "e14": "loads the session lazily", "e15": "exposes current_app",
			"e16": "injects request, g, session", "e17": "streams template responses", "e18": "serializes tagged JSON",
			"e19": "parses request JSON", "e20": "builds JSON responses", "e21": "reads SECRET_KEY",
			"e22": "sets template folders", "e23": "adds blueprint commands", "e24": "exposes the app.cli group",
		},
		"tour": [
			("Start at the CLI", "Running `flask run` starts in the CLI loader. It finds your `Flask` object and hands control to the app."),
			("One core, two layers", "`Flask` extends the sans-IO `App`, which extends `Scaffold`. Blueprints share the same base, so routes look the same in both."),
			("A context per request", "For each request the app pushes a context into a `ContextVar`. `request` and `g` read from it, so handlers never pass it around."),
			("Sessions ride on JSON", "Cookie sessions sign their data with the app secret. They serialize through the tagged JSON provider, the same one `jsonify` uses."),
			("Templates and config", "Jinja rendering pulls `request`, `g`, and `session` from the context. Config loaded from files and the environment shapes all of it."),
		],
		"audit": "A clean sans-IO core, held back by one very large app module and implicit globals.",
		"findings": {
			"f1": ("Sans-IO core keeps logic testable", "Routing and config live in `sansio/app.py` with no WSGI code. The WSGI layer in `app.py` stays thin and swappable."),
			"f2": ("Context locals use contextvars", "`globals.py` binds `request` and `g` to a `ContextVar`, which isolates threads and async tasks alike."),
			"f3": ("Tagged JSON keeps session types", "`json/tag.py` encodes tuples, bytes, and datetimes, so a session comes back with the same types."),
			"f4": ("app.py is a 1,686-line hub", "Dispatch, error handling, template hooks, and the WSGI entry all live in one module. A change there touches every request."),
			"f5": ("Sessions depend on SECRET_KEY", "Without `SECRET_KEY`, `get_signing_serializer` returns `None` and sessions silently become null sessions."),
			"f6": ("Global proxies hide dependencies", "Code that reads `request` or `g` depends on an active context that its signature does not show."),
		},
	},
	"zh": {
		"headline": "Flask 是一个 WSGI 微框架：sans-IO 核心外面包一层很薄的 WSGI，每个请求一个上下文，会话、JSON 和模板都可以替换。",
		"nodes": {
			"cli": ("CLI 加载器", "`flask` 命令负责找到你的应用对象并启动它。启动前它还会加载 `.env` 文件。"),
			"app": ("Flask 应用", "把路由、配置和扩展串起来的中心对象。`Flask` 在 sans-IO 的 `App` 核心上加了 WSGI 入口。"),
			"scaffold": ("Scaffold 基类", "应用和蓝图共用的基类。它保存路由、错误处理器，以及模板和静态文件目录。"),
			"blueprints": ("蓝图", "可复用的路由集合，先把注册步骤记下来。注册蓝图时，应用再逐条回放这些步骤。"),
			"context": ("应用与请求上下文", "每个请求推入一个上下文，存进 `ContextVar`。`request`、`g` 这些全局对象都从这里读取。"),
			"wrappers": ("请求与响应", "Flask 对 Werkzeug 请求和响应对象的子类。它们加上了 JSON 辅助方法和应用级限制。"),
			"sessions": ("Cookie 会话", "用 `itsdangerous` 把会话数据签名后写进 Cookie。没有 `SECRET_KEY` 时只能得到空会话。"),
			"templating": ("Jinja 模板", "通过感知应用的 Jinja 环境渲染模板。各个蓝图的模板目录由同一个加载器统一查找。"),
			"json": ("JSON 提供器", "可替换的 JSON 序列化层，`jsonify`、请求解析和会话都用它。"),
			"config": ("配置", "继承自 dict 的配置对象，可以从文件、对象和环境变量加载设置。"),
		},
		"edges": {
			"e01": "查找并启动应用", "e02": "启动前加载 .env", "e03": "继承路由注册表",
			"e04": "构建 app.config", "e05": "每个请求推入上下文", "e06": "生成 Response 对象",
			"e07": "打开并保存会话", "e08": "创建 Jinja 环境", "e09": "实例化 app.json",
			"e10": "注册蓝图", "e11": "继承路由注册表", "e12": "回放延迟的注册步骤",
			"e13": "绑定 request 对象", "e14": "按需加载会话", "e15": "暴露 current_app",
			"e16": "注入 request、g 和 session", "e17": "流式返回模板响应", "e18": "序列化带标签的 JSON",
			"e19": "解析请求中的 JSON", "e20": "生成 JSON 响应", "e21": "读取 SECRET_KEY",
			"e22": "设置模板目录", "e23": "添加蓝图命令", "e24": "暴露 app.cli 命令组",
		},
		"tour": [
			("从 CLI 开始", "执行 `flask run` 时先进入 CLI 加载器。它找到你的 `Flask` 对象，再把控制权交给应用。"),
			("一个核心，两层结构", "`Flask` 继承 sans-IO 的 `App`，`App` 又继承 `Scaffold`。蓝图共用同一个基类，所以两边的路由写法一样。"),
			("每个请求一个上下文", "每来一个请求，应用就把上下文推入 `ContextVar`。`request` 和 `g` 从这里读取，处理函数不用层层传参。"),
			("会话建立在 JSON 之上", "Cookie 会话用应用密钥给数据签名。序列化走带标签的 JSON 提供器，和 `jsonify` 用的是同一个。"),
			("模板与配置", "Jinja 渲染时从上下文里取 `request`、`g` 和 `session`。从文件和环境变量加载的配置决定了这一切的行为。"),
		],
		"audit": "sans-IO 核心很干净，但一个超大的应用模块和隐式的全局对象拖了后腿。",
		"findings": {
			"f1": ("sans-IO 核心便于测试", "路由和配置放在 `sansio/app.py`，不含任何 WSGI 代码。`app.py` 里的 WSGI 层很薄，可以替换。"),
			"f2": ("上下文变量基于 contextvars", "`globals.py` 把 `request` 和 `g` 绑定到 `ContextVar`，线程和异步任务都能正确隔离。"),
			"f3": ("带标签的 JSON 保留会话类型", "`json/tag.py` 会编码元组、字节和日期时间，会话读回来时类型不变。"),
			"f4": ("app.py 是 1686 行的枢纽", "请求分发、错误处理、模板钩子和 WSGI 入口全在一个模块里。改动这里会影响每一个请求。"),
			"f5": ("会话安全取决于 SECRET_KEY", "没有 `SECRET_KEY` 时，`get_signing_serializer` 返回 `None`，会话会悄悄变成空会话。"),
			"f6": ("全局代理隐藏了依赖", "读取 `request` 或 `g` 的代码依赖一个活跃的上下文，函数签名里却看不出来。"),
		},
	},
	"ja": {
		"headline": "Flask は、sans-IO のコアに薄い WSGI 層を重ね、リクエストごとのコンテキストと差し替え可能なセッション・JSON・テンプレートを備えた WSGI マイクロフレームワークです。",
		"nodes": {
			"cli": ("CLI ローダー", "`flask` コマンドがアプリオブジェクトを探して起動します。起動前に `.env` ファイルも読み込みます。"),
			"app": ("Flask アプリ", "ルーティング、設定、拡張をつなぐ中心のオブジェクトです。`Flask` は sans-IO の `App` コアに WSGI の入口を加えます。"),
			"scaffold": ("Scaffold 基底クラス", "アプリとブループリントが共有する基底クラスです。ルート、エラーハンドラ、テンプレートと静的ファイルのフォルダを保持します。"),
			"blueprints": ("ブループリント", "再利用できるルートのまとまりで、登録手順を記録しておきます。ブループリントを登録すると、アプリがその手順を再生します。"),
			"context": ("アプリとリクエストのコンテキスト", "リクエストごとにコンテキストを積み、`ContextVar` に保存します。`request` や `g` などのグローバルはここから読みます。"),
			"wrappers": ("リクエストとレスポンス", "Werkzeug のリクエストとレスポンスを継承した Flask のクラスです。JSON 用のヘルパーとアプリ単位の制限を追加します。"),
			"sessions": ("Cookie セッション", "`itsdangerous` でセッションデータに署名して Cookie に保存します。`SECRET_KEY` がないと空のセッションになります。"),
			"templating": ("Jinja テンプレート", "アプリを認識する Jinja 環境でテンプレートを描画します。ブループリントのテンプレートフォルダも一つのローダーで探します。"),
			"json": ("JSON プロバイダ", "差し替え可能な JSON シリアライズ層で、`jsonify`、リクエストの解析、セッションが使います。"),
			"config": ("設定", "dict を継承した設定オブジェクトで、ファイル、オブジェクト、環境変数から値を読み込みます。"),
		},
		"edges": {
			"e01": "アプリを探して起動", "e02": "起動前に .env を読む", "e03": "ルート登録を継承",
			"e04": "app.config を構築", "e05": "リクエストごとにコンテキストを積む", "e06": "Response を生成",
			"e07": "セッションを開いて保存", "e08": "Jinja 環境を作成", "e09": "app.json を生成",
			"e10": "ブループリントを登録", "e11": "ルート登録を継承", "e12": "保留した手順を再生",
			"e13": "request を結び付ける", "e14": "セッションを遅延読み込み", "e15": "current_app を公開",
			"e16": "request・g・session を注入", "e17": "テンプレートをストリームで返す", "e18": "タグ付き JSON で直列化",
			"e19": "リクエストの JSON を解析", "e20": "JSON レスポンスを生成", "e21": "SECRET_KEY を読む",
			"e22": "テンプレートフォルダを設定", "e23": "ブループリントのコマンドを追加", "e24": "app.cli グループを公開",
		},
		"tour": [
			("CLI から始まる", "`flask run` を実行すると、まず CLI ローダーが動きます。`Flask` オブジェクトを見つけてアプリに制御を渡します。"),
			("一つのコア、二つの層", "`Flask` は sans-IO の `App` を継承し、`App` は `Scaffold` を継承します。ブループリントも同じ基底クラスなので、ルートの書き方は共通です。"),
			("リクエストごとのコンテキスト", "リクエストのたびに、アプリはコンテキストを `ContextVar` に積みます。`request` と `g` はここから読むので、ハンドラに引数で渡す必要はありません。"),
			("セッションは JSON の上に", "Cookie セッションはアプリの秘密鍵でデータに署名します。直列化には `jsonify` と同じタグ付き JSON プロバイダを使います。"),
			("テンプレートと設定", "Jinja の描画では `request`、`g`、`session` をコンテキストから取り出します。ファイルや環境変数から読んだ設定が全体の動きを決めます。"),
		],
		"audit": "sans-IO のコアはきれいですが、巨大なアプリモジュールと暗黙のグローバルが足を引っ張っています。",
		"findings": {
			"f1": ("sans-IO コアでテストしやすい", "ルーティングと設定は `sansio/app.py` にあり、WSGI のコードを含みません。`app.py` の WSGI 層は薄く、差し替えられます。"),
			"f2": ("contextvars によるコンテキスト変数", "`globals.py` は `request` と `g` を `ContextVar` に結び付けるので、スレッドでも非同期タスクでも正しく分離されます。"),
			"f3": ("タグ付き JSON で型を保つ", "`json/tag.py` はタプル、バイト列、日時をエンコードするので、セッションを読み戻しても型が変わりません。"),
			"f4": ("app.py は 1686 行のハブ", "ディスパッチ、エラー処理、テンプレートのフック、WSGI の入口がすべて一つのモジュールにあります。ここを変えるとすべてのリクエストに影響します。"),
			"f5": ("セッションは SECRET_KEY 頼み", "`SECRET_KEY` がないと `get_signing_serializer` は `None` を返し、セッションは黙って空のセッションになります。"),
			"f6": ("グローバルプロキシが依存を隠す", "`request` や `g` を読むコードは有効なコンテキストに依存しますが、関数のシグネチャからはそれが見えません。"),
		},
	},
	"ko": {
		"headline": "Flask는 sans-IO 코어에 얇은 WSGI 계층을 얹고, 요청마다 컨텍스트를 쌓으며, 세션·JSON·템플릿을 교체할 수 있는 WSGI 마이크로 프레임워크입니다.",
		"nodes": {
			"cli": ("CLI 로더", "`flask` 명령이 앱 객체를 찾아 실행합니다. 시작하기 전에 `.env` 파일도 불러옵니다."),
			"app": ("Flask 앱", "라우팅, 설정, 확장을 하나로 묶는 중심 객체입니다. `Flask`는 sans-IO `App` 코어 위에 WSGI 진입점을 더합니다."),
			"scaffold": ("Scaffold 기반 클래스", "앱과 블루프린트가 함께 쓰는 기반 클래스입니다. 라우트, 오류 처리기, 템플릿과 정적 파일 폴더를 보관합니다."),
			"blueprints": ("블루프린트", "재사용할 수 있는 라우트 묶음으로, 등록 단계를 기록해 둡니다. 블루프린트를 등록하면 앱이 그 단계를 다시 실행합니다."),
			"context": ("앱 및 요청 컨텍스트", "요청마다 컨텍스트를 쌓고 `ContextVar`에 저장합니다. `request`, `g` 같은 전역 객체는 여기서 읽습니다."),
			"wrappers": ("요청과 응답", "Werkzeug 요청·응답 객체를 상속한 Flask 클래스입니다. JSON 도우미와 앱 단위 제한을 추가합니다."),
			"sessions": ("쿠키 세션", "`itsdangerous`로 세션 데이터에 서명해 쿠키에 저장합니다. `SECRET_KEY`가 없으면 빈 세션이 됩니다."),
			"templating": ("Jinja 템플릿", "앱을 인식하는 Jinja 환경으로 템플릿을 렌더링합니다. 블루프린트의 템플릿 폴더도 하나의 로더로 찾습니다."),
			"json": ("JSON 제공자", "교체할 수 있는 JSON 직렬화 계층으로, `jsonify`, 요청 파싱, 세션이 사용합니다."),
			"config": ("설정", "dict를 상속한 설정 객체로, 파일, 객체, 환경 변수에서 값을 불러옵니다."),
		},
		"edges": {
			"e01": "앱을 찾아 실행", "e02": "시작 전에 .env 로드", "e03": "라우트 등록 상속",
			"e04": "app.config 생성", "e05": "요청마다 컨텍스트 푸시", "e06": "Response 객체 생성",
			"e07": "세션 열기와 저장", "e08": "Jinja 환경 생성", "e09": "app.json 생성",
			"e10": "블루프린트 등록", "e11": "라우트 등록 상속", "e12": "보류된 설정 재실행",
			"e13": "request 객체 연결", "e14": "세션을 지연 로드", "e15": "current_app 노출",
			"e16": "request·g·session 주입", "e17": "템플릿 응답 스트리밍", "e18": "태그된 JSON으로 직렬화",
			"e19": "요청 JSON 파싱", "e20": "JSON 응답 생성", "e21": "SECRET_KEY 읽기",
			"e22": "템플릿 폴더 설정", "e23": "블루프린트 명령 추가", "e24": "app.cli 그룹 노출",
		},
		"tour": [
			("CLI에서 시작", "`flask run`을 실행하면 먼저 CLI 로더가 동작합니다. `Flask` 객체를 찾아 앱에 제어를 넘깁니다."),
			("하나의 코어, 두 개의 계층", "`Flask`는 sans-IO `App`을 상속하고, `App`은 `Scaffold`를 상속합니다. 블루프린트도 같은 기반 클래스라 라우트 작성법이 같습니다."),
			("요청마다 하나의 컨텍스트", "요청이 올 때마다 앱은 컨텍스트를 `ContextVar`에 쌓습니다. `request`와 `g`는 여기서 읽으므로 핸들러에 인자로 넘길 필요가 없습니다."),
			("JSON 위의 세션", "쿠키 세션은 앱 비밀 키로 데이터에 서명합니다. 직렬화에는 `jsonify`와 같은 태그된 JSON 제공자를 씁니다."),
			("템플릿과 설정", "Jinja 렌더링은 컨텍스트에서 `request`, `g`, `session`을 꺼냅니다. 파일과 환경 변수에서 읽은 설정이 전체 동작을 결정합니다."),
		],
		"audit": "sans-IO 코어는 깔끔하지만, 거대한 앱 모듈과 암묵적인 전역 객체가 발목을 잡습니다.",
		"findings": {
			"f1": ("sans-IO 코어로 테스트가 쉬움", "라우팅과 설정은 `sansio/app.py`에 있고 WSGI 코드가 없습니다. `app.py`의 WSGI 계층은 얇아서 교체할 수 있습니다."),
			"f2": ("contextvars 기반 컨텍스트 변수", "`globals.py`는 `request`와 `g`를 `ContextVar`에 묶어 스레드와 비동기 작업 모두에서 올바르게 분리합니다."),
			"f3": ("태그된 JSON이 타입을 보존", "`json/tag.py`가 튜플, 바이트, 날짜와 시간을 인코딩해서 세션을 다시 읽어도 타입이 그대로입니다."),
			"f4": ("app.py는 1686줄짜리 허브", "디스패치, 오류 처리, 템플릿 훅, WSGI 진입점이 모두 한 모듈에 있습니다. 여기를 바꾸면 모든 요청에 영향을 줍니다."),
			"f5": ("세션 보안은 SECRET_KEY에 달림", "`SECRET_KEY`가 없으면 `get_signing_serializer`가 `None`을 반환하고 세션은 조용히 빈 세션이 됩니다."),
			"f6": ("전역 프록시가 의존성을 숨김", "`request`나 `g`를 읽는 코드는 활성 컨텍스트에 의존하지만 함수 시그니처에는 드러나지 않습니다."),
		},
	},
}

ESCAPE_TEXT = {
	"headline": "escape-string-regexp is a single-function ESM package that escapes RegExp special characters.",
	"nodes": {
		"escape": ("escapeStringRegexp", "The only runtime code. It rejects non-strings and escapes RegExp syntax, with a hex escape for hyphens."),
		"types": ("Type declarations", "Declares the default export for TypeScript users. The doc comment shows a full example."),
		"manifest": ("Package manifest", "Publishes `index.js` as the ESM entry and `index.d.ts` as its types."),
	},
	"edges": {"s1": "exports ./index.js", "s2": "types the default export"},
	"tour": [
		("Start at the manifest", "The manifest marks `index.js` as the only export. There is no build step."),
		("The one function", "`escapeStringRegexp` checks its input first. A non-string throws a `TypeError`."),
		("Escaping rules", "It backslash-escapes RegExp syntax characters. Hyphens get a hex escape so Unicode-mode patterns stay valid."),
		("Types for callers", "The declaration file mirrors the function signature. Its doc comment shows a full example."),
		("How it ships", "Only `index.js` and `index.d.ts` are published. Consumers get the code and its types, nothing else."),
	],
	"audit": "A tiny, dependency-free function with typed docs; its tests cover only a few inputs.",
	"findings": {
		"h1": ("Zero dependencies, one function", "`index.js` is eleven lines with no imports, so there is nothing to audit beyond the escape rules."),
		"h2": ("Types ship with an example", "`index.d.ts` documents the call with a runnable example, which editors show on hover."),
		"r1": ("Tests cover few inputs", "`test.js` checks the core escape set and two hyphen cases. Inputs such as an empty string are untested."),
	},
}


def fetch_repo(spec: dict) -> tuple[dict, dict, list[str], dict[str, list[str]]]:
	with httpx.Client(timeout=30, follow_redirects=True) as client:
		api = f"https://api.github.com/repos/{spec['owner']}/{spec['name']}"
		meta = client.get(api).raise_for_status().json()
		languages = client.get(f"{api}/languages").raise_for_status().json()
		tree = client.get(f"{api}/git/trees/{spec['sha']}", params={"recursive": 1}).raise_for_status().json()
		paths = sorted(item["path"] for item in tree["tree"] if item["type"] == "blob")
		raw = f"https://raw.githubusercontent.com/{spec['owner']}/{spec['name']}/{spec['sha']}"
		wanted = {path for path in spec["excerpts"]}
		wanted |= {ref[0] for _, _, refs in spec["nodes"] for ref in refs}
		wanted |= {ref[0] for *_, refs in spec["edges"] for ref in refs}
		wanted |= {ref[0] for *_, refs in spec["findings"] for ref in refs}
		sources = {path: client.get(f"{raw}/{path}").raise_for_status().text.splitlines() for path in sorted(wanted)}
	return meta, languages, paths, sources


def anchor_line(lines: list[str], anchor: str, path: str) -> int:
	for number, line in enumerate(lines, start=1):
		if anchor in line:
			return number
	raise ValueError(f"anchor {anchor!r} not found in {path}")


def build_excerpts(spec: dict, sources: dict[str, list[str]]) -> list[dict]:
	excerpts = []
	for path, (anchor, reason) in spec["excerpts"].items():
		lines = sources[path]
		start = max(1, anchor_line(lines, anchor, path) - 4)
		end = min(len(lines), start + EXCERPT_WINDOW - 1)
		while json_bytes("\n".join(lines[start - 1 : end])) > MAX_EXCERPT_JSON_BYTES:
			end -= 1
		excerpts.append({"path": path, "startLine": start, "endLine": end, "content": "\n".join(lines[start - 1 : end]), "reason": reason})
	return excerpts


def file_ref(path: str, anchor: str | None, span: int, sources: dict[str, list[str]], excerpts: list[dict]) -> dict:
	if anchor is None:
		return {"path": path}
	start = anchor_line(sources[path], anchor, path)
	end = start + span
	if any(e["path"] == path and e["startLine"] <= start and end <= e["endLine"] for e in excerpts):
		return {"path": path, "startLine": start, "endLine": end}
	return {"path": path}


def tree_summary(paths: list[str]) -> str:
	counts: dict[str, int] = {}
	for path in paths:
		parts = path.split("/")
		key = "/".join(parts[:3]) + "/" if len(parts) > 3 else path
		counts[key] = counts.get(key, 0) + 1
	return "\n".join(f"{key} ({count} files)" if key.endswith("/") else key for key, count in counts.items())


def build_snapshot(spec: dict) -> tuple[RepoSnapshot, dict[str, list[str]], list[dict]]:
	meta, languages, paths, sources = fetch_repo(spec)
	kept = [p for p in paths if not IGNORED_DIRS & set(p.split("/")[:-1])]
	excerpts = build_excerpts(spec, sources)
	snapshot = RepoSnapshot.parse_obj(
		{
			"repo": {
				"owner": spec["owner"],
				"name": spec["name"],
				"fullName": meta["full_name"],
				"commitSha": spec["sha"],
				"defaultBranch": meta["default_branch"],
				"description": meta["description"],
				"stars": meta["stargazers_count"],
			},
			"languages": languages,
			"citablePaths": kept[:600],
			"treeSummary": tree_summary(kept),
			"excerpts": excerpts,
			"coverage": {"totalFiles": len(paths), "keptFiles": len(kept), "excerptFiles": len(excerpts), "treeTruncated": False},
			"fetchedAt": FETCHED_AT,
			"github": {"restCalls": 3, "rateLimitRemaining": 4987},
		}
	)
	return snapshot, sources, excerpts


def build_map(spec: dict, text: dict, sources, excerpts) -> ArchitectureMap:
	def refs(items):
		return [file_ref(path, anchor, span, sources, excerpts) for path, anchor, span in items]

	return ArchitectureMap.parse_obj(
		{
			"headline": text["headline"],
			"nodes": [
				{"id": node_id, "kind": kind, "label": text["nodes"][node_id][0], "summary": text["nodes"][node_id][1], "files": refs(files)}
				for node_id, kind, files in spec["nodes"]
			],
			"edges": [
				{"id": edge_id, "from": source, "to": target, "kind": kind, "label": text["edges"][edge_id], "evidence": refs(evidence)}
				for edge_id, source, target, kind, evidence in spec["edges"]
			],
			"tour": [
				{"index": index, "title": title, "narration": narration, "focusNodeIds": nodes, "focusEdgeIds": edges}
				for index, ((nodes, edges), (title, narration)) in enumerate(zip(spec["tour"], text["tour"]), start=1)
			],
		}
	)


def build_audit(spec: dict, text: dict, sources, excerpts) -> AuditReport:
	findings = []
	for finding_id, kind, category, severity, evidence in spec["findings"]:
		title, detail = text["findings"][finding_id]
		finding = {
			"id": finding_id,
			"type": kind,
			"category": category,
			"title": title,
			"detail": detail,
			"evidence": [file_ref(path, anchor, span, sources, excerpts) for path, anchor, span in evidence],
		}
		if severity:
			finding["severity"] = severity
		findings.append(finding)
	return AuditReport.parse_obj({"headline": text["audit"], "findings": findings})


def stage(name: str, status: str, started: str, duration: int, model: str | None = None, error: str | None = None) -> dict:
	record = {"stage": name, "agentAddress": ADDRESSES[name], "status": status, "startedAt": started, "durationMs": duration}
	if model:
		record |= {"model": model, "provider": "asi-one"}
	if error:
		record["error"] = error
	return record


def build_analysis(run_id, snapshot, map_, audit, lang, stages) -> Analysis:
	audit = backfill_node_ids(audit, map_) if audit else None
	paths = cited_paths(map_, audit)
	return Analysis(
		runId=run_id,
		status="done" if audit else "partial",
		repo=snapshot.repo,
		lang=lang,
		baseLang="en",
		scout=ScoutSummary(repo=snapshot.repo, languages=snapshot.languages, coverage=snapshot.coverage, fetchedAt=snapshot.fetchedAt),
		map=map_,
		audit=audit,
		excerpts=[e for e in snapshot.excerpts if e.path in paths],
		stages=stages,
		createdAt=CREATED_AT,
	)


def event(run_id: str, seq: int, stage_name: str, status: str, elapsed: int, **extra) -> dict:
	address = ADDRESSES["coordinator" if stage_name == "run" else stage_name]
	return {"runId": run_id, "seq": seq, "stage": stage_name, "agentAddress": address, "status": status, "elapsedMs": elapsed} | extra


def numbered(events: list[dict]) -> list[dict]:
	return [StageEvent.parse_obj(e | {"seq": seq}).dict() for seq, e in enumerate(events)]


def scout_lines(snapshot: RepoSnapshot) -> tuple[str, str]:
	repo = snapshot.repo
	share = max(snapshot.languages.values()) / sum(snapshot.languages.values())
	language = max(snapshot.languages, key=snapshot.languages.get)
	entry = next(e.path for e in snapshot.excerpts if e.reason == "entry")
	return (
		f"Reading `{repo.fullName}@{repo.commitSha[:7]}` from GitHub.",
		f"Read `{repo.fullName}@{repo.commitSha[:7]}`: {snapshot.coverage.totalFiles} files, {language} {share:.0%}, entry `{entry}`.",
	)


def cold_start_events(run_id, snapshot, analysis, partial=False) -> list[dict]:
	start, done = scout_lines(snapshot)
	summary = analysis.scout.dict()
	map_ = analysis.map
	events = [
		event(run_id, 0, "run", "started", 0),
		event(run_id, 0, "scout", "started", 40, line=start),
		event(run_id, 0, "scout", "done", 3910, line=done, result=summary),
		event(run_id, 0, "architect", "started", 3930, line="Drawing the system map with ASI:One.", model="asi1-mini"),
		event(run_id, 0, "auditor", "started", 3930, line="Reviewing the same source for highlights and risks.", model="asi1-mini"),
	]
	if partial:
		events.append(event(run_id, 0, "auditor", "timeout", 13930, line="Auditor ran out of time; the map is still usable.", error="agent_timeout"))
	else:
		audit = analysis.audit.copy(update={"findings": [f.copy(update={"nodeIds": []}) for f in analysis.audit.findings]})
		highlights = sum(f.type == "highlight" for f in audit.findings)
		events.append(event(run_id, 0, "auditor", "done", 9050, line=f"{audit.headline} {highlights} highlights, {len(audit.findings) - highlights} risks.", model="asi1-mini", result=audit.dict()))
	events.append(event(run_id, 0, "architect", "done", 10340, line=f"{map_.headline} {len(map_.nodes)} modules, {len(map_.edges)} data flows.", model="asi1-mini", result=map_.dict()))
	events.append(event(run_id, 0, "run", "done", 13950 if partial else 10360, runStatus="partial" if partial else "done", analysis=analysis.dict()))
	return numbered(events)


def localize_events(run_id, analysis) -> list[dict]:
	map_, audit = analysis.map, analysis.audit
	return numbered(
		[
			event(run_id, 0, "run", "started", 0),
			event(run_id, 0, "scout", "skipped", 0),
			event(run_id, 0, "architect", "started", 10, line="正在把系统图翻译成中文。", model="asi1-mini"),
			event(run_id, 0, "auditor", "started", 10, line="正在把评审意见翻译成中文。", model="asi1-mini"),
			event(run_id, 0, "auditor", "done", 2870, line=f"评审已翻译：{len(audit.findings)} 条发现。", model="asi1-mini", result=audit.dict()),
			event(run_id, 0, "architect", "done", 3420, line=f"系统图已翻译：{len(map_.nodes)} 个模块，{len(map_.edges)} 条数据流。", model="asi1-mini", result=map_.dict()),
			event(run_id, 0, "run", "done", 3440, runStatus="done", analysis=analysis.dict()),
		]
	)


def error_fixtures(snapshot: RepoSnapshot) -> dict[str, dict]:
	start, done = scout_lines(snapshot)
	summary = ScoutSummary(repo=snapshot.repo, languages=snapshot.languages, coverage=snapshot.coverage, fetchedAt=snapshot.fetchedAt).dict()

	def run_failure(code: str, tail: list[dict]) -> dict:
		run_id = f"run_fixture_{code}"
		events = [event(run_id, 0, "run", "started", 0), *[e | {"runId": run_id} for e in tail]]
		events.append(event(run_id, 0, "run", "failed", tail[-1]["elapsedMs"] + 20, runStatus="failed", error=code))
		return {"response": RunResponse(runId=run_id).dict(), "events": numbered(events)}

	scout_ok = [
		event("", 0, "scout", "started", 40, line=start),
		event("", 0, "scout", "done", 3910, line=done, result=summary),
		event("", 0, "architect", "started", 3930, model="asi1-mini"),
		event("", 0, "auditor", "started", 3930, model="asi1-mini"),
	]
	return {
		"invalid_input": {"response": RunResponse(error="invalid_input").dict(), "events": []},
		"repo_not_found": {"response": RunResponse(error="repo_not_found").dict(), "events": []},
		"repo_empty": {"response": RunResponse(error="repo_empty").dict(), "events": []},
		"github_rate_limited": {"response": RunResponse(error="github_rate_limited", retryAfterSec=1680).dict(), "events": []},
		"backend_unavailable": {"response": RunResponse(error="backend_unavailable").dict(), "events": []},
		"client_rate_limited": {"response": RunResponse(error="client_rate_limited", retryAfterSec=412).dict(), "events": []},
		"repo_no_code": run_failure("repo_no_code", [
			event("", 0, "scout", "started", 40, line="Reading `sindresorhus/awesome@5f6d9ff` from GitHub."),
			event("", 0, "scout", "failed", 1210, line="No analyzable source: 0 code files among 3 kept files.", error="repo_no_code"),
		]),
		"github_unavailable": run_failure("github_unavailable", [
			event("", 0, "scout", "started", 40, line=start),
			event("", 0, "scout", "failed", 2460, line="GitHub returned 502 while reading the file tree.", error="github_unavailable"),
		]),
		"agent_timeout": run_failure("agent_timeout", [
			event("", 0, "scout", "started", 40, line=start),
			event("", 0, "scout", "timeout", 10040, error="agent_timeout"),
		]),
		"llm_unavailable": run_failure("llm_unavailable", [
			*scout_ok,
			event("", 0, "architect", "failed", 15930, line="ASI:One and the fallback model both failed to answer.", error="llm_unavailable"),
		]),
		"llm_invalid_output": run_failure("llm_invalid_output", [
			*scout_ok,
			event("", 0, "architect", "failed", 14210, line="The map failed validation twice: tour step 3 lost all focus nodes.", error="llm_invalid_output"),
		]),
	}


def write(name: str, data: object) -> None:
	path = OUT / name
	path.parent.mkdir(parents=True, exist_ok=True)
	path.write_text(json.dumps(data, indent="\t", ensure_ascii=False) + "\n")


def main() -> None:
	snapshot, sources, excerpts = build_snapshot(FLASK)
	write("snapshot.flask.json", snapshot.dict())
	cold = [
		stage("scout", "done", "2026-12-13T10:00:00Z", 3870),
		stage("architect", "done", "2026-12-13T10:00:04Z", 6410, model="asi1-mini"),
		stage("auditor", "done", "2026-12-13T10:00:04Z", 5120, model="asi1-mini"),
	]
	analyses = {}
	for lang, text in TEXT.items():
		map_ = build_map(FLASK, text, sources, excerpts)
		audit = build_audit(FLASK, text, sources, excerpts)
		stages = cold if lang == "en" else [
			stage("scout", "skipped", "2026-12-13T10:02:00Z", 0),
			stage("architect", "done", "2026-12-13T10:02:00Z", 3410, model="asi1-mini"),
			stage("auditor", "done", "2026-12-13T10:02:00Z", 2860, model="asi1-mini"),
		]
		run_id = "run_fixture_flask_cold" if lang == "en" else f"run_fixture_flask_localize_{lang}"
		analyses[lang] = build_analysis(run_id, snapshot, map_, audit, lang, stages)
		write(f"analysis.flask.{lang}.json", analyses[lang].dict())

	partial_stages = [*cold[:2], stage("auditor", "timeout", "2026-12-13T10:00:04Z", 10000, error="agent_timeout")]
	partial = build_analysis("run_fixture_flask_partial", snapshot, analyses["en"].map, None, "en", partial_stages)
	write("analysis.flask.partial.en.json", partial.dict())
	write("response.stale.en.json", RunResponse(analysis=analyses["en"], stale=True).dict())

	small, small_sources, small_excerpts = build_snapshot(ESCAPE)
	write("snapshot.escape-string-regexp.json", small.dict())
	small_map = build_map(ESCAPE, ESCAPE_TEXT, small_sources, small_excerpts)
	small_audit = build_audit(ESCAPE, ESCAPE_TEXT, small_sources, small_excerpts)
	write("analysis.escape-string-regexp.en.json", build_analysis("run_fixture_escape", small, small_map, small_audit, "en", cold).dict())

	write("events/cold-start.en.json", cold_start_events("run_fixture_flask_cold", snapshot, analyses["en"]))
	write("events/partial.en.json", cold_start_events("run_fixture_flask_partial", snapshot, partial, partial=True))
	write("events/localize.zh.json", localize_events("run_fixture_flask_localize_zh", analyses["zh"]))
	for code, fixture in error_fixtures(snapshot).items():
		write(f"errors/{code}.json", fixture)


if __name__ == "__main__":
	main()

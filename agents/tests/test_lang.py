import pytest

from repocrew.lang import SITE_URL, detect_chat_lang, language_ok, usage_text


@pytest.mark.parametrize(
	("text", "lang"),
	[
		("看看 expressjs/express", "zh"),
		("このリポジトリを分析して pallets/flask", "ja"),
		("日本語", "zh"),
		("日本語のテスト", "ja"),
		("이 저장소 분석해 줘", "ko"),
		("한국어 漢字 かな", "ko"),
		("analyze https://github.com/pallets/flask", "en"),
		("", "en"),
	],
)
def test_detect_chat_lang(text, lang):
	assert detect_chat_lang(text) == lang


@pytest.mark.parametrize("lang", ["zh", "en", "ja", "ko"])
def test_usage_text_is_in_its_language_and_shows_how_to_start(lang):
	text = usage_text(lang)
	assert detect_chat_lang(text) == lang
	assert "https://github.com/pallets/flask" in text
	assert SITE_URL in text


@pytest.mark.parametrize(
	("lang", "text"),
	[
		("en", "Wraps the 東京 Metro client and the `日本語` parser."),
		("zh", "这个模块封装了 ソニー 的 SDK，负责解析配置文件、校验签名并把结果写入缓存目录。"),
		("ja", "このモジュールは Next.js と React Server Components の境界を扱います。"),
		("ko", "이 모듈은 Kubernetes API 서버와 etcd 클라이언트를 연결합니다."),
	],
)
def test_language_ok_tolerates_foreign_product_names(lang, text):
	assert language_ok([text], lang)


@pytest.mark.parametrize(
	("lang", "text"),
	[
		("en", "这个模块负责解析配置文件和路由。"),
		("zh", "このモジュールはルーティングを担当します。"),
		("ja", "这个模块负责路由。"),
		("ko", "This module handles routing."),
	],
)
def test_language_ok_rejects_output_in_another_language(lang, text):
	assert not language_ok([text], lang)


def test_language_ok_ignores_code_spans_and_rejects_empty_text():
	assert language_ok(["Calls `処理を開始する` twice."], "en")
	assert not language_ok(["   "], "en")

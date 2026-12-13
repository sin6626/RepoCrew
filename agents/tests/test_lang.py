import pytest

from repocrew.lang import SITE_URL, detect_chat_lang, usage_text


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

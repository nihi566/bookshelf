"""
test_crawler_price.py
---------------------
crawler.extract_sell_price の単体テスト。実ブラウザは使わず、セレクタごとの表示テキストを差し替える。

2026-12 に Amazon のページ構造が変わり旧セレクタが全て外れた結果、最後の予備の
span.a-color-price が「+9 pt (1%)」のポイント表示に当たり、販売価格が 9 円と記録された
（公開ページが 0 円・マイナスの価格だらけになった）。その再発を防ぐ。

使い方:
    python -m unittest discover -s test -p "test_crawler_price.py" -v
"""

import asyncio
import os
import sys
import unittest

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BASE_DIR)

from src import crawler


class _Element:
    def __init__(self, text):
        self._text = text

    async def inner_text(self):
        return self._text


class FakePage:
    def __init__(self, texts):
        self._texts = texts

    async def query_selector(self, selector):
        text = self._texts.get(selector)
        return _Element(text) if text is not None else None

    async def evaluate(self, script):
        return None


def extract(texts):
    return asyncio.run(crawler.extract_sell_price(FakePage(texts)))


class ExtractSellPriceTest(unittest.TestCase):
    def test_reads_current_amazon_price_block(self):
        self.assertEqual(extract({"#apex_price .apex-pricetopay-value": "￥1,215"}), 1215)

    def test_points_text_is_never_read_as_a_price(self):
        self.assertIsNone(extract({"span.a-color-price": "+9 pt (1%)"}))

    def test_points_text_does_not_hide_a_real_price_found_later(self):
        texts = {"#kindle-price": "+9 pt (1%)", "#price_inside_buybox": "￥880"}
        self.assertEqual(extract(texts), 880)

    def test_no_price_block_returns_none(self):
        self.assertIsNone(extract({}))


if __name__ == "__main__":
    unittest.main()

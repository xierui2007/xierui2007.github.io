# -*- coding: utf-8 -*-
"""把线上全部随笔的汉字抓下来，存成 tools/memo-corpus.txt。

为什么需要这一步：随笔正文存在数据库里，不在任何 .html 里，所以
tools/subset-fonts.py 扫文件是扫不到它的。以前的做法是「随笔缺字就手动
往字表里塞几个字」，塞了又漏。这里改成把真实语料落盘，字体子集按语料生成，
缺不缺字就有据可查。

用法（发过新随笔之后跑一次，再重建字体）：
    python tools/pull-memo-text.py
    python tools/subset-fonts.py "C:/Users/H/Desktop/字体源"
"""
import io
import json
import os
import subprocess
import time

API = "https://netlify-starter-jysx.netlify.app/.netlify/functions/comment"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "tools", "memo-corpus.txt")
PAGE = 100


def fetch(offset):
    """用 curl 取，不用 urllib：本机 Python 的 SSL 走不干净，抓一次报一次
    UNEXPECTED_EOF_WHILE_READING，而 curl 一直稳定。"""
    url = "%s?action=memos&limit=%d&offset=%d" % (API, PAGE, offset)
    raw = subprocess.run(
        ["curl", "-sS", "--max-time", "40", "-A", "Mozilla/5.0 font-corpus", url],
        capture_output=True,
        check=True,
    ).stdout
    return json.loads(raw.decode("utf-8"))


def flatten(o):
    """把任意嵌套结构里的字符串都摊出来。

    以前这里只挑 book / author / note 三个键，结果 meta.chapter 与
    meta.abstract（微信读书的章节名、摘要）被漏掉，「對極積質錄難題類顧驗體」
    这些字就一直在页面上掉字形 —— 随笔的坑从来不缺新的，所以别再按白名单取。
    """
    if isinstance(o, dict):
        for v in o.values():
            yield from flatten(v)
    elif isinstance(o, list):
        for v in o:
            yield from flatten(v)
    elif isinstance(o, str):
        yield o


def text_of(item):
    return "\n".join(flatten(item))


def main():
    chars = set()
    total = None
    offset = 0
    got = 0
    while True:
        data = fetch(offset)
        payload = data.get("data") or {}
        if total is None:
            total = payload.get("allTotal") or payload.get("total") or 0
        items = payload.get("items") or []
        if not items:
            break
        for it in items:
            for ch in text_of(it):
                if "\u3400" <= ch <= "\u9fff":
                    chars.add(ch)
        got += len(items)
        offset += PAGE
        if got >= total:
            break
        time.sleep(0.15)

    body = "".join(sorted(chars))
    io.open(OUT, "w", encoding="utf-8").write(body)
    print("随笔 %d 条，汉字 %d 个 -> %s" % (got, len(chars), OUT))


if __name__ == "__main__":
    main()

# -*- coding: utf-8 -*-
"""
字体缺字检测：站内文字 VS 四套子集字体实际覆盖的字符。

检查两件事：
  ① 站内所有汉字（静态 HTML + JS）是否被每一套字体覆盖 —— 静态内容精确子集的要求
  ② 阅读体（songti-r）是否覆盖 GB2312 一级 3755 字 —— 动态内容（随笔）的兜底要求

用途：新增文章、改了文案之后跑一遍，确认没有字掉到系统字体。
     有缺口就重跑 tools/subset-fonts.py，不要靠肉眼。

用法：python tools/check-fonts.py
退出码 0 = 全部覆盖；1 = 有缺字。
"""
import glob
import io
import os
import sys

from fontTools.ttLib import TTFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONTS = os.path.join(ROOT, "assets", "fonts")

# 母字体本身就没有的字形，子集化也补不出来，只能靠 fallback。
# 星岩乐黑是小型显示字体（约 1500 字），不含〇与日文汉字；
# 这些字只出现在正文里（正文走宋体/黑体，都覆盖），不进大标题。
KNOWN_LIMITS = {
    "xingyan.woff2": "〇時榊沢皐隬",
}

TARGETS = [
    ("simhei.woff2", "界面黑体"),
    ("songti.woff2", "宋体粗 / 标题"),
    ("songti-r.woff2", "宋体常规 / 阅读"),
    ("xingyan.woff2", "星岩乐黑 / 标记"),
]


def site_text():
    chars = set()
    files = glob.glob(os.path.join(ROOT, "*.html")) + glob.glob(
        os.path.join(ROOT, "assets", "js", "*.js")
    )
    for path in files:
        with io.open(path, encoding="utf-8", errors="ignore") as f:
            for ch in f.read():
                if "\u3400" <= ch <= "\u9fff":
                    chars.add(ch)
    return chars


def memo_corpus():
    """线上随笔的真实用字（tools/pull-memo-text.py 拉下来的语料）。
    这部分不在任何 .html 里，扫文件扫不到，只能单独查。"""
    path = os.path.join(ROOT, "tools", "memo-corpus.txt")
    if not os.path.exists(path):
        return set()
    with io.open(path, encoding="utf-8") as f:
        return {ch for ch in f.read() if "\u3400" <= ch <= "\u9fff"}


def gb2312_level1():
    chars = set()
    for hi in range(0xB0, 0xD8):
        for lo in range(0xA1, 0xFF):
            try:
                chars.add(bytes([hi, lo]).decode("gb2312"))
            except UnicodeDecodeError:
                continue
    return chars


def main():
    text = site_text()
    print("站内汉字：%d 个\n" % len(text))
    failed = False
    cmaps = {}

    for name, label in TARGETS:
        path = os.path.join(FONTS, name)
        if not os.path.exists(path):
            print("✗ %s 不存在" % name)
            failed = True
            continue
        cmap = set(chr(k) for k in TTFont(path).getBestCmap())
        cmaps[name] = cmap
        limits = set(KNOWN_LIMITS.get(name, ""))
        miss = sorted(text - cmap - limits)
        known = sorted(text & limits)
        if miss:
            failed = True
            print("✗ %-14s %-16s 缺 %d 字：%s" % (label, name, len(miss), "".join(miss)))
        else:
            note = "（%s 母字体无此字形，已知例外）" % "".join(known) if known else ""
            print("✓ %-14s %-16s 站内全覆盖 %s" % (label, name, note))

    # ② 动态内容的兜底：阅读体必须扛得住常用字 + 线上随笔语料
    if "songti-r.woff2" in cmaps:
        base = gb2312_level1()
        memo = memo_corpus()
        gap = (base | memo) - cmaps["songti-r.woff2"]
        if gap:
            failed = True
            print(
                "\n✗ 阅读体缺常用字/随笔语料 %d 字：%s" % (len(gap), "".join(sorted(gap))[:100])
            )
        else:
            print(
                "\n✓ 阅读体覆盖 GB2312 一级 %d 字 + 随笔语料 %d 字（动态文字的兜底）"
                % (len(base), len(memo))
            )

    if failed:
        print("\n有缺字 → 跑一次：python tools/subset-fonts.py <母字体目录>")
        return 1
    print("\n全部覆盖。")
    return 0


if __name__ == "__main__":
    sys.exit(main())

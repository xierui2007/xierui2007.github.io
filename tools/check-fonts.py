# -*- coding: utf-8 -*-
"""
字体缺字检测：站内文字 VS 三套子集字体实际覆盖的字符。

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
    ("simhei.woff2", "正文黑体 / 界面"),
    ("songti.woff2", "宋体 / 刊头 / 页脚"),
    ("xingyan.woff2", "显示体 / 大标题"),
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


def main():
    text = site_text()
    print(f"站内汉字：{len(text)} 个\n")
    failed = False

    for name, label in TARGETS:
        path = os.path.join(FONTS, name)
        if not os.path.exists(path):
            print(f"✗ {name} 不存在")
            failed = True
            continue
        covered = set(chr(k) for k in TTFont(path).getBestCmap())
        miss = sorted(text - covered - set(KNOWN_LIMITS.get(name, "")))
        known = sorted((text & covered & set(KNOWN_LIMITS.get(name, ""))) | (set(KNOWN_LIMITS.get(name, "")) & text))
        if miss:
            failed = True
            print(f"✗ {label:14s} {name:14s} 缺 {len(miss)} 字：{''.join(miss)}")
        else:
            note = f"（{''.join(known)} 母字体无此字形，已知例外）" if known else ""
            print(f"✓ {label:14s} {name:14s} 全覆盖 {note}")

    if failed:
        print("\n有缺字 → 跑一次：python tools/subset-fonts.py <母字体目录>")
        return 1
    print("\n全部覆盖。")
    return 0


if __name__ == "__main__":
    sys.exit(main())

# -*- coding: utf-8 -*-
"""
字体子集化：把 23MB 的三套中文字体，压成只含站内实际会用到的字形。

  原文件                          用途                子集体积
  simhei.ttf              9.7MB   正文（黑体）          ~185KB
  NotoSerifSC-Bold.otf   12.1MB   宋体（刊头/叙事）      ~375KB
  zihun189.ttf            1.5MB   显示体（大标题）       ~158KB

字表 = 三层并集：
  ① 所有 .html 全文（含属性、内联脚本、注释 —— 汉字只要出现就可能被渲染）
  ② 所有 assets/js/*.js 的汉字（脚本里的干支表、文案会写进页面，以前漏了这里）
  ③ 保底表：60 甲子用到的 22 个字 + 四季 + 中文数字 + 界面符号

为什么要有 ③：首页刊头的「丙午年冬」是 issue.js 按当前日期算出来的，
字体里没有「丙」「午」就一直回退。60 年里 45 个年份都会踩到，
所以干支必须常驻字表，不能只依赖「当前页面上正好有」。

用法：python tools/subset-fonts.py <原始字体目录>
新增文章、或页面出现新汉字后请重跑一次，否则新字会回落到系统字体。
"""
import glob
import os
import sys

from fontTools import subset

SRC = sys.argv[1] if len(sys.argv) > 1 else "fonts"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "fonts")

# 基础字符集：ASCII + 常用中英标点 + 站内装饰符
BASE = "".join(chr(c) for c in range(32, 127))
PUNCT = (
    "，。、；：？！“”‘’（）《》〈〉【】「」『』…—·～￥"
    "⌒★☆←→↑↓←↑→↓↗↘↙↖↦│·　"
    "０１２３４５６７８９"
    "０%％°℃×÷＝＋－…©®"
)

# ③ 保底表：不论页面上现在有没有，都必须进字库
GUARANTEE = (
    "甲乙丙丁戊己庚辛壬癸"      # 天干
    "子丑寅卯辰巳午未申酉戌亥"  # 地支
    "春夏秋冬"                  # 四季
    "〇一二三四五六七八九十百千万亿零两"  # 中文数字 / 帖数
    "年月日时帖第共最新旧前後"  # 刊头与基线的固定用词
)


def site_text():
    """站内所有可能被渲染的汉字 + 基础字符 + 保底表"""
    chars = set(BASE + PUNCT + GUARANTEE)

    def harvest(path):
        with open(path, encoding="utf-8", errors="ignore") as f:
            for ch in f.read():
                if "\u3400" <= ch <= "\u9fff" or ch in PUNCT:
                    chars.add(ch)

    for path in glob.glob(os.path.join(ROOT, "*.html")):
        harvest(path)
    for path in glob.glob(os.path.join(ROOT, "assets", "js", "*.js")):
        harvest(path)

    return "".join(sorted(chars))


def build(src, dst, text, label):
    chars = "".join(sorted(set(text)))
    opts = subset.Options()
    opts.flavor = "woff2"
    opts.desubroutinize = True
    opts.notdef_outline = True
    opts.recalc_bounds = True
    opts.name_IDs = ["*"]
    opts.drop_tables += ["DSIG"]

    font = subset.load_font(src, opts)
    subsetter = subset.Subsetter(options=opts)
    subsetter.populate(unicodes=[ord(c) for c in chars])
    subsetter.subset(font)
    subset.save_font(font, dst, opts)

    before = os.path.getsize(src) / 1024
    after = os.path.getsize(dst) / 1024
    print(f"{label:16s} {len(chars):5d} 字  {before:9.1f}KB -> {after:7.1f}KB")


def main():
    os.makedirs(OUT, exist_ok=True)
    text = site_text()
    cn = sum(1 for c in set(text) if "\u3400" <= c <= "\u9fff")
    print(f"字表：{len(set(text))} 个字符，其中汉字 {cn} 个\n")

    jobs = [
        ("simhei.ttf", "simhei.woff2", "黑体 / 正文"),
        ("NotoSerifSC-Bold.otf", "songti.woff2", "宋体 / 刊头"),
        ("zihun189.ttf", "xingyan.woff2", "星岩乐黑 / 标题"),
    ]
    total = 0
    for src, dst, label in jobs:
        src_path = os.path.join(SRC, src)
        if not os.path.exists(src_path):
            print(f"跳过 {label}：找不到 {src_path}")
            continue
        out_path = os.path.join(OUT, dst)
        build(src_path, out_path, text, label)
        total += os.path.getsize(out_path) / 1024

    print(f"\n三套合计 {total:.1f}KB")
    print("提示：adobe-heiti.woff2 已废弃（仅 22 汉字、无页面引用），不要再生成。")


if __name__ == "__main__":
    main()

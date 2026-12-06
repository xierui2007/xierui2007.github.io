# -*- coding: utf-8 -*-
"""
字体子集化：把 23MB 的三套中文字体，压成只含站内实际会用到的字形。

  原文件                          用途                子集体积
  simhei.ttf              9.7MB   界面小字（黑体）      ~185KB
  NotoSerifSC-Bold.otf   12.1MB   宋体（刊头/标题）      ~375KB
  NotoSerifSC-Regular.otf 11.6MB  正文阅读（宋体常规）   ~900KB
  zihun189.ttf            1.5MB   显示体（短标记）       ~158KB

字表分两种粒度，因为这个站的文字来源有两类：

  静态文字（.html / .js 里写死的）  → 精确子集，一个字都不多给
  动态文字（随笔正文来自数据库）    → 必须用大字符集，永远猜不到用户下一句写什么

所以 songti-r（正文阅读）走 GB2312 一级字 3755 + 站内字 + 保底表 ≈ 3900 字；
另外三套仍走精确子集 + 保底表，因为标题、界面都是静态的，新文章跑一次脚本就能补。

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


def gb2312_level1():
    """GB2312 一级汉字 3755 个（按拼音序，覆盖现代中文 99.7% 的用字频率）。
    动态内容（随笔）没法预知，只能按这个基线兜。"""
    chars = []
    for hi in range(0xB0, 0xD8):
        for lo in range(0xA1, 0xFF):
            try:
                ch = bytes([hi, lo]).decode("gb2312")
            except UnicodeDecodeError:
                continue
            chars.append(ch)
    return "".join(chars)


def big5_common(limit=None):
    """BIG5 常用字区（0xA440-0xC67E，5401 字）。

    随笔里会摘台版书的句子（「個們兩動對從愛極藝術」这一类），GB2312 是简体
    编码，一个都不含它们；只靠一级字库必然掉字形，掉下去就是 SimSun 的
    另一套字形，混在思源宋里很跳。BIG5 常用区整段取下来，去掉与一级字重复的，
    增量约两千多字、约 600KB，换来繁体引文不再掉字。
    """
    chars = []
    for hi in range(0xA4, 0xC7):
        for lo in range(0x40, 0xFF):
            if lo == 0x7F:
                continue
            try:
                ch = bytes([hi, lo]).decode("big5")
            except UnicodeDecodeError:
                continue
            chars.append(ch)
            if limit and len(chars) >= limit:
                return "".join(chars)
    return "".join(chars)


def memo_corpus():
    """线上随笔的真实用字（tools/pull-memo-text.py 生成）。

    随笔是唯一一类「内容在数据库里、不在仓库里」的文字，扫 .html 扫不到。
    没这个文件也能跑，只是随笔里的异体字、繁体引文可能掉字形。
    """
    path = os.path.join(ROOT, "tools", "memo-corpus.txt")
    if not os.path.exists(path):
        print("（未找到 memo-corpus.txt，随笔用字未纳入字表；可先跑 pull-memo-text.py）")
        return set()
    with open(path, encoding="utf-8") as f:
        return {ch for ch in f.read() if "\u3400" <= ch <= "\u9fff"}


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
    narrow = site_text()
    memo = memo_corpus()
    wide = "".join(
        sorted(set(narrow) | set(gb2312_level1()) | set(big5_common(3000)) | memo)
    )
    cn = sum(1 for c in set(narrow) if "\u3400" <= c <= "\u9fff")
    print(f"精确字表：{len(set(narrow))} 个字符（汉字 {cn}）")
    print(
        "阅读字表：%d 个字符（GB2312 一级 + BIG5 常用 3000 + 随笔语料 %d + 站内）\n"
        % (len(set(wide)), len(memo))
    )

    jobs = [
        ("simhei.ttf", "simhei.woff2", "界面黑体", narrow),
        ("NotoSerifSC-Bold.otf", "songti.woff2", "宋体粗 / 标题", narrow),
        ("NotoSerifSC-Regular.otf", "songti-r.woff2", "宋体常规 / 阅读", wide),
        ("zihun189.ttf", "xingyan.woff2", "星岩乐黑 / 标记", narrow),
    ]
    total = 0
    for src, dst, label, text in jobs:
        src_path = os.path.join(SRC, src)
        if not os.path.exists(src_path):
            print(f"跳过 {label}：找不到 {src_path}")
            continue
        out_path = os.path.join(OUT, dst)
        build(src_path, out_path, text, label)
        total += os.path.getsize(out_path) / 1024

    print(f"\n四套合计 {total:.1f}KB")
    print("提示：adobe-heiti.woff2 已废弃（仅 22 汉字、无页面引用），不要再生成。")


if __name__ == "__main__":
    main()


#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""把 Docs/语音提示-验收单.html 转成可直接发给审查员的 Word 版验收单。

HTML 是唯一的数据源：改了 HTML 里的条目、预期结果、判定规则，重跑本脚本即可。
不依赖 pandoc / Word，只用 python-docx 手搓表格，保证边框、底纹、分组行、
复选框、签字栏在 Word 和 WPS 里都还是原样，而不是一堆跑版的 div。

用法:
    python Docs/tools/build_checklist_docx.py
    python Docs/tools/build_checklist_docx.py --html X.html --out Y.docx

依赖: pip install python-docx
"""

from __future__ import annotations

import argparse
import datetime
import html as html_mod
import os
import re
import sys
import time
import zipfile
from pathlib import Path

from docx import Document
from docx.enum.table import WD_ALIGN_VERTICAL
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Mm, Pt, RGBColor

ROOT = Path(__file__).resolve().parents[2]
DEF_HTML = ROOT / "Docs" / "语音提示-验收单.html"
DEF_OUT = ROOT / "Docs" / "语音提示-验收单.docx"

# ---------- 版式常量（改这里就能调，不用翻下面的代码） ----------
FONT = "Microsoft YaHei"
SYMBOL_FONT = "Segoe UI Symbol"  # ☐ 用它渲染才不会变成方块

PAGE_MARGIN_TB = 12.0  # mm
PAGE_MARGIN_LR = 12.0
CONTENT_W = 210.0 - PAGE_MARGIN_LR * 2  # 186mm

SIZE_TITLE = 14.0
SIZE_SUB = 8.5
SIZE_BODY = 9.0
SIZE_TABLE = 8.0
SIZE_TIP = 7.8

COL_W = [10.0, 82.0, 84.0, 10.0]  # 编号 / 操作 / 预期 / 结论，合计 186

C_TEXT = "1B1B1B"
C_SUB = "5A6B73"
C_LINE = "9AA7AD"
C_TH_BG = "E9EEF1"
C_GRP_BG = "F4F6F7"
C_GRP_FG = "1D4E63"
C_TAG = "6B7A80"
C_LEAD_BG = "F2F6F8"
C_LEAD_BAR = "2F6F8F"
C_CHECK = "8A969B"
C_WARN = "8A3B12"
C_TIP = "77868C"
C_FILL = "6B7A80"

ORDER_TCPR = [
    "cnfStyle", "tcW", "gridSpan", "hMerge", "vMerge", "tcBorders",
    "shd", "noWrap", "tcMar", "textDirection", "tcFitText", "vAlign", "hideMark",
]
ORDER_TBLPR = [
    "tblStyle", "tblpPr", "tblOverlap", "bidiVisual", "tblStyleRowBandSize",
    "tblStyleColBandSize", "tblW", "jc", "tblCellSpacing", "tblInd", "tblBorders",
    "shd", "tblLayout", "tblCellMar", "tblLook", "tblCaption", "tblDescription",
]
ORDER_TRPR = [
    "cnfStyle", "divId", "gridBefore", "gridAfter", "wBefore", "wAfter",
    "cantSplit", "trHeight", "tblHeader", "tblCellSpacing", "jc", "hidden",
]
ORDER_RPR = [
    "rStyle", "rFonts", "b", "bCs", "i", "iCs", "caps", "smallCaps", "strike",
    "dstrike", "outline", "shadow", "emboss", "imprint", "noProof", "snapToGrid",
    "vanish", "webHidden", "color", "spacing", "w", "kern", "position", "sz",
    "szCs", "highlight", "u", "effect", "bdr", "shd", "fitText", "vertAlign",
    "rtl", "cs", "em", "lang", "eastAsianLayout", "specVanish", "oMath",
]


def mm2dxa(mm: float) -> int:
    return int(round(mm * 1440 / 25.4))


def reorder(parent, order: list[str]) -> None:
    """按 OOXML schema 顺序重排子元素，否则 Word 会报「内容有问题」。"""
    idx = {qn("w:" + n): i for i, n in enumerate(order)}
    children = list(parent)
    children.sort(key=lambda el: idx.get(el.tag, 999))
    for el in children:
        parent.remove(el)
    for el in children:
        parent.append(el)


# ---------------- HTML 取数 ----------------
def clean(s: str) -> str:
    """去掉标签，但保留文本里真正的空格：只吃 HTML 的排版换行与缩进。"""
    s = re.sub(r"<[^>]+>", "", s)
    s = html_mod.unescape(s)
    s = re.sub(r"[ \t]*\n[ \t]*", "", s)   # 源码换行 = 排版缩进，不是空格
    s = re.sub(r"[ \t]{2,}", " ", s)
    s = re.sub(r"\u3000{2,}", "\u3000", s)
    return s.strip(" \t\r\n")


def rich(s: str) -> list[tuple[str, bool]]:
    """按 <b> 切段，保留加粗。"""
    out = []
    for part in re.split(r"(<b>.*?</b>)", s, flags=re.S):
        if not part.strip():
            continue
        bold = part.startswith("<b>")
        txt = clean(part)
        if txt:
            out.append((txt, bold))
    return out


def parse_html(path: Path) -> dict:
    src = path.read_text(encoding="utf-8")
    d: dict = {}

    d["title"] = clean(re.search(r"<h1>(.*?)</h1>", src, re.S).group(1))
    d["sub"] = clean(re.search(r'<div class="sub">(.*?)</div>', src, re.S).group(1))

    meta_html = re.search(r'<table class="meta">(.*?)</table>', src, re.S).group(1)
    d["meta"] = re.findall(r">([^<>]*?：)<span class=\"fill\"", meta_html)

    lead = re.search(r'<div class="lead">(.*?)</div>', src, re.S).group(1)
    d["lead"] = rich(lead)

    table_html = re.search(r'<table class="t">(.*?)</table>', src, re.S).group(1)
    thead = re.search(r"<thead>(.*?)</thead>", table_html, re.S).group(1)
    d["thead"] = [clean(x) for x in re.findall(r"<th[^>]*>(.*?)</th>", thead, re.S)]

    tbody = re.search(r"<tbody>(.*?)</tbody>", table_html, re.S).group(1)
    rows = []
    for m in re.finditer(r"<tr([^>]*)>(.*?)</tr>", tbody, re.S):
        attrs, inner = m.group(1), m.group(2)
        tds = re.findall(r"<td[^>]*>(.*?)</td>", inner, re.S)
        if 'class="grp"' in attrs:
            raw = tds[0]
            tm = re.search(r'<span class="tag">(.*?)</span>', raw, re.S)
            tag = clean(tm.group(1)) if tm else ""
            name = clean(raw.split('<span class="tag">')[0])
            rows.append({"type": "grp", "name": name, "tag": tag})
        else:
            rows.append({
                "type": "row",
                "no": clean(tds[0]),
                "op": clean(tds[1]),
                "exp": clean(tds[2]),
                "chk": clean(tds[3]) if len(tds) > 3 else "☐",
            })
    d["rows"] = rows

    judges = re.findall(r'<div class="judge"[^>]*>(.*?)</div>\s*(?=<div|<div class="sign"|$)', src, re.S)
    # 上面正则容易跨块，改用更稳的切法：按 <div class="judge" 出现位置切
    judges = []
    parts = src.split('<div class="judge"')
    for p in parts[1:]:
        body = p.split("</div>")[0] if "</div>" in p else p
        judge_paras = re.findall(r"<p[^>]*>(.*?)</p>", body, re.S)
        judges.append([rich(x) for x in judge_paras])
    d["judges"] = judges

    sign_html = re.search(r'<div class="sign">(.*?)</div>', src, re.S).group(1)
    d["sign"] = [clean(re.sub(r'<span class="fill"[^>]*></span>', "", s))
                 for s in re.findall(r"<span>(.*?)</span>", sign_html, re.S)]

    tip = re.search(r'<div class="tip">(.*?)</div>', src, re.S).group(1)
    d["tip"] = clean(tip)
    return d


# ---------------- docx 底层小工具 ----------------
def set_run(run, size=SIZE_BODY, bold=False, color=C_TEXT, font=FONT):
    run.font.name = font
    run.font.size = Pt(size)
    run.font.bold = bold
    if color:
        run.font.color.rgb = RGBColor.from_string(color)
    rpr = run._element.get_or_add_rPr()
    rf = rpr.find(qn("w:rFonts"))
    if rf is None:
        rf = OxmlElement("w:rFonts")
        rpr.insert(0, rf)
    rf.set(qn("w:ascii"), font)
    rf.set(qn("w:hAnsi"), font)
    rf.set(qn("w:eastAsia"), font)
    rf.set(qn("w:cs"), font)
    reorder(rpr, ORDER_RPR)
    return run


def fmt_para(p, align=None, before=0, after=0, line=1.2, left=0.0, right=0.0):
    pf = p.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = line
    pf.left_indent = Mm(left)
    pf.right_indent = Mm(right)
    if align is not None:
        p.alignment = align
    # 关掉中文的「如果定义了文档网格，则对齐到网格」，行距才准
    ppr = p._p.get_or_add_pPr()
    snap = OxmlElement("w:snapToGrid")
    snap.set(qn("w:val"), "0")
    ppr.append(snap)
    reorder_ppr(ppr)
    return p


def reorder_ppr(ppr):
    order = [
        "pStyle", "keepNext", "keepLines", "pageBreakBefore", "framePr",
        "widowControl", "numPr", "suppressLineNumbers", "pBdr", "shd", "tabs",
        "suppressAutoHyphens", "kinsoku", "wordWrap", "overflowPunct",
        "topLinePunct", "autoSpaceDE", "autoSpaceDN", "bidi", "adjustRightInd",
        "snapToGrid", "spacing", "ind", "contextualSpacing", "mirrorIndents",
        "suppressOverlap", "jc", "textDirection", "textAlignment",
        "textboxTightWrap", "outlineLvl", "divId", "cnfStyle", "rPr",
        "sectPr", "pPrChange",
    ]
    idx = {qn("w:" + n): i for i, n in enumerate(order)}
    ch = list(ppr)
    ch.sort(key=lambda el: idx.get(el.tag, 999))
    for el in ch:
        ppr.remove(el)
    for el in ch:
        ppr.append(el)


def shade(cell, fill):
    tcpr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    tcpr.append(shd)
    reorder(tcpr, ORDER_TCPR)


def cell_borders(cell, sides, sz=4, color=C_LINE, val="single"):
    tcpr = cell._tc.get_or_add_tcPr()
    bd = tcpr.find(qn("w:tcBorders"))
    if bd is None:
        bd = OxmlElement("w:tcBorders")
        tcpr.append(bd)
    for s in ("top", "left", "bottom", "right"):
        el = bd.find(qn("w:" + s))
        if el is None:
            el = OxmlElement("w:" + s)
            bd.append(el)
        if s in sides:
            el.set(qn("w:val"), val)
            el.set(qn("w:sz"), str(sz))
            el.set(qn("w:space"), "0")
            el.set(qn("w:color"), color)
        else:
            el.set(qn("w:val"), "nil")
    reorder(tcpr, ORDER_TCPR)


def vcenter(cell):
    tcpr = cell._tc.get_or_add_tcPr()
    va = OxmlElement("w:vAlign")
    va.set(qn("w:val"), "center")
    tcpr.append(va)
    reorder(tcpr, ORDER_TCPR)


def row_geom(row, height_mm=0.0, cant_split=True, header=False):
    trpr = row._tr.get_or_add_trPr()
    if cant_split:
        trpr.append(OxmlElement("w:cantSplit"))
    if header:
        trpr.append(OxmlElement("w:tblHeader"))
    if height_mm:
        h = OxmlElement("w:trHeight")
        h.set(qn("w:val"), str(mm2dxa(height_mm)))
        h.set(qn("w:hRule"), "atLeast")
        trpr.append(h)
    reorder(trpr, ORDER_TRPR)


def _child(parent, tag):
    """取已有子元素，没有才新建——重复的同名节点会让 Word 报「内容有问题」。"""
    el = parent.find(qn("w:" + tag))
    if el is None:
        el = OxmlElement("w:" + tag)
        parent.append(el)
    return el


def fix_table(table, col_mm, cell_pad=(0.8, 1.5)):
    """固定列宽 + 统一内边距，避免 Word 自作主张重排列宽。"""
    tbl = table._tbl
    tblpr = tbl.tblPr
    for gc, w in zip(tbl.tblGrid.findall(qn("w:gridCol")), col_mm):
        gc.set(qn("w:w"), str(mm2dxa(w)))

    layout = _child(tblpr, "tblLayout")
    layout.set(qn("w:type"), "fixed")

    tblw = _child(tblpr, "tblW")
    tblw.set(qn("w:type"), "dxa")
    tblw.set(qn("w:w"), str(mm2dxa(sum(col_mm))))

    old = tblpr.find(qn("w:tblCellMar"))
    if old is not None:
        tblpr.remove(old)
    mar = OxmlElement("w:tblCellMar")
    for side, val in (("top", mm2dxa(cell_pad[0])), ("left", mm2dxa(cell_pad[1])),
                      ("bottom", mm2dxa(cell_pad[0])), ("right", mm2dxa(cell_pad[1]))):
        el = OxmlElement("w:" + side)
        el.set(qn("w:w"), str(val))
        el.set(qn("w:type"), "dxa")
        mar.append(el)
    tblpr.append(mar)

    look = _child(tblpr, "tblLook")
    look.set(qn("w:val"), "0000")
    look.set(qn("w:firstRow"), "0")
    look.set(qn("w:lastRow"), "0")
    look.set(qn("w:firstColumn"), "0")
    look.set(qn("w:lastColumn"), "0")
    look.set(qn("w:noHBand"), "1")
    look.set(qn("w:noVBand"), "1")

    table.autofit = False
    table.alignment = 2  # center
    reorder(tblpr, ORDER_TBLPR)


def add_para(cell, first=True):
    return cell.paragraphs[0] if first else cell.add_paragraph()


def tiny_gap(doc, pt=1.0):
    """Word 要求两个表格之间必须有段落，否则会粘成一个表。这里压到 1pt。"""
    sp = doc.add_paragraph()
    fmt_para(sp, line=1.0, before=0, after=0)
    ppr = sp._p.get_or_add_pPr()
    rpr = ppr.find(qn("w:rPr"))
    if rpr is None:
        rpr = OxmlElement("w:rPr")
        ppr.append(rpr)
    sz = OxmlElement("w:sz")
    sz.set(qn("w:val"), str(int(pt * 2)))
    rpr.append(sz)
    reorder_ppr(ppr)
    return sp


# ---------------- 各区块 ----------------
def add_footer(doc, text):
    for sec in doc.sections:
        p = sec.footer.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        fmt_para(p, line=1.0)
        set_run(p.add_run(text + "　第 "), size=7.5, color=C_TIP)
        r = p.add_run()
        set_run(r, size=7.5, color=C_TIP)
        for t, instr in (("begin", None), (None, " PAGE "), ("end", None)):
            if t:
                fc = OxmlElement("w:fldChar")
                fc.set(qn("w:fldCharType"), t)
                r._r.append(fc)
            else:
                it = OxmlElement("w:instrText")
                it.set(qn("xml:space"), "preserve")
                it.text = instr
                r._r.append(it)
        r2 = p.add_run()
        set_run(r2, size=7.5, color=C_TIP)
        for t, instr in (("begin", None), (None, " NUMPAGES "), ("end", None)):
            if t:
                fc = OxmlElement("w:fldChar")
                fc.set(qn("w:fldCharType"), t)
                r2._r.append(fc)
            else:
                it = OxmlElement("w:instrText")
                it.set(qn("xml:space"), "preserve")
                it.text = instr
                r2._r.append(it)
        set_run(p.add_run(" 页"), size=7.5, color=C_TIP)


def build(data: dict, out: Path, src_mtime: float):
    doc = Document()

    sec = doc.sections[0]
    sec.page_width = Mm(210)
    sec.page_height = Mm(297)
    sec.top_margin = Mm(PAGE_MARGIN_TB)
    sec.bottom_margin = Mm(PAGE_MARGIN_TB)
    sec.left_margin = Mm(PAGE_MARGIN_LR)
    sec.right_margin = Mm(PAGE_MARGIN_LR)
    sec.header_distance = Mm(7)
    sec.footer_distance = Mm(7)

    normal = doc.styles["Normal"]
    normal.font.name = FONT
    normal.font.size = Pt(SIZE_BODY)
    normal.element.rPr.rFonts.set(qn("w:eastAsia"), FONT)
    normal.paragraph_format.space_before = Pt(0)
    normal.paragraph_format.space_after = Pt(0)

    # 标题
    p = doc.add_paragraph()
    fmt_para(p, align=WD_ALIGN_PARAGRAPH.CENTER, after=1.2, line=1.0)
    r = p.add_run(data["title"])
    set_run(r, size=SIZE_TITLE, bold=True)
    rpr = r._element.get_or_add_rPr()  # 标题字距拉开 1.5pt
    sp = OxmlElement("w:spacing")
    sp.set(qn("w:val"), "30")  # 1.5pt = 30 twentieths
    rpr.append(sp)
    reorder(rpr, ORDER_RPR)

    p = doc.add_paragraph()
    fmt_para(p, align=WD_ALIGN_PARAGRAPH.CENTER, after=2.0, line=1.0)
    set_run(p.add_run(data["sub"]), size=SIZE_SUB, color=C_SUB)

    # 版本信息三栏（下划线填空）
    mt = doc.add_table(rows=1, cols=3)
    mt.alignment = 2
    widths = [96.0, 45.0, 45.0]
    fills = [22, 9, 9]
    for i, label in enumerate(data["meta"][:3]):
        cell = mt.rows[0].cells[i]
        cell_borders(cell, sides=())
        p = add_para(cell)
        fmt_para(p, line=1.0, before=1.0, after=1.0)
        set_run(p.add_run(label), size=SIZE_BODY)
        run = p.add_run("\u3000" * fills[i])
        run.underline = True
        set_run(run, size=SIZE_BODY, color=C_FILL)
    fix_table(mt, widths, cell_pad=(0.5, 0.4))
    tiny_gap(doc)

    # 说明块（左侧竖条 + 浅底）
    lt = doc.add_table(rows=1, cols=1)
    lt.alignment = 2
    cell = lt.rows[0].cells[0]
    shade(cell, C_LEAD_BG)
    cell_borders(cell, sides=("left",), sz=18, color=C_LEAD_BAR)
    p = add_para(cell)
    fmt_para(p, line=1.28, before=0.9, after=0.9)
    for txt, bold in data["lead"]:
        set_run(p.add_run(txt), size=SIZE_BODY, bold=bold,
                color=C_GRP_FG if bold else "22333B")
    fix_table(lt, [CONTENT_W], cell_pad=(0.8, 2.2))
    tiny_gap(doc)

    # 主表
    n_rows = 1 + len(data["rows"])
    t = doc.add_table(rows=n_rows, cols=4)

    # 表头
    hdr = t.rows[0]
    row_geom(hdr, 6.0, header=True)
    for i, txt in enumerate(data["thead"][:4]):
        cell = hdr.cells[i]
        shade(cell, C_TH_BG)
        cell_borders(cell, sides=("top", "left", "bottom", "right"))
        vcenter(cell)
        p = add_para(cell)
        fmt_para(p, line=1.05, before=0.5, after=0.5,
                 align=WD_ALIGN_PARAGRAPH.CENTER if i in (0, 3) else None,
                 left=0.0 if i != 1 else 1.6)
        set_run(p.add_run(txt), size=SIZE_TABLE + 0.3, bold=True)

    # 数据行 / 分组行
    for ri, rec in enumerate(data["rows"], start=1):
        row = t.rows[ri]
        if rec["type"] == "grp":
            row_geom(row, 5.4)
            cell = row.cells[0].merge(row.cells[3])
            shade(cell, C_GRP_BG)
            cell_borders(cell, sides=("top", "left", "bottom", "right"))
            vcenter(cell)
            p = add_para(cell)
            fmt_para(p, line=1.05, before=0.8, after=0.8, left=1.0)
            set_run(p.add_run(rec["name"].rstrip("\u3000 ")),
                    size=SIZE_TABLE + 0.3, bold=True, color=C_GRP_FG)
            if rec["tag"]:
                set_run(p.add_run("   " + rec["tag"]), size=SIZE_TABLE, color=C_TAG)
            continue

        row_geom(row, 5.0)
        for ci, key in enumerate(("no", "op", "exp", "chk")):
            cell = row.cells[ci]
            cell_borders(cell, sides=("top", "left", "bottom", "right"))
            vcenter(cell)
            p = add_para(cell)
            if key == "no":
                fmt_para(p, line=1.0, before=0.5, after=0.5, align=WD_ALIGN_PARAGRAPH.CENTER)
                set_run(p.add_run(rec[key]), size=SIZE_TABLE, bold=True)
            elif key == "chk":
                fmt_para(p, line=1.0, before=0.5, after=0.5, align=WD_ALIGN_PARAGRAPH.CENTER)
                set_run(p.add_run(rec[key]), size=9.0, color=C_CHECK, font=SYMBOL_FONT)
            else:
                fmt_para(p, line=1.0, before=0.5, after=0.5, left=1.0)
                set_run(p.add_run(rec[key]), size=SIZE_TABLE)

    fix_table(t, COL_W, cell_pad=(0.7, 1.4))

    # 判定规则 / 未通过项登记
    def box(paras, dashed=False, gap=1.0):
        tb = doc.add_table(rows=1, cols=1)
        tb.alignment = 2
        c = tb.rows[0].cells[0]
        cell_borders(c, sides=("top", "left", "bottom", "right"),
                     val="dashed" if dashed else "single")
        for pi, segs in enumerate(paras):
            p = add_para(c, first=(pi == 0)) if pi == 0 else c.add_paragraph()
            fmt_para(p, line=1.2, before=gap if pi else 0.6, after=gap,
                     left=2.2, right=2.2)
            for txt, bold in segs:
                set_run(p.add_run(txt), size=SIZE_BODY, bold=bold,
                        color=C_WARN if bold else C_TEXT)
        fix_table(tb, [CONTENT_W], cell_pad=(0.6, 1.4))
        return tb

    for j in data["judges"]:
        if not j:
            continue
        dashed = any("未通过项登记" in seg[0] for para in j for seg in para)
        tb = box(j, dashed=dashed)
        if dashed:
            # 两条手写登记线
            c = tb.rows[0].cells[0]
            for _ in range(2):
                p = c.add_paragraph()
                fmt_para(p, line=1.0, before=4.6, after=0.6, left=2.2, right=2.2)
                ppr = p._p.get_or_add_pPr()
                pbdr = OxmlElement("w:pBdr")
                bot = OxmlElement("w:bottom")
                bot.set(qn("w:val"), "single")
                bot.set(qn("w:sz"), "4")
                bot.set(qn("w:space"), "1")
                bot.set(qn("w:color"), C_FILL)
                pbdr.append(bot)
                ppr.append(pbdr)
                reorder_ppr(ppr)
        # 块间距：Word 里相邻表格必须夹一个段落，把它压到 1pt，别浪费高度
        tiny_gap(doc)

    # 签字栏
    if data["sign"]:
        st = doc.add_table(rows=1, cols=len(data["sign"]))
        st.alignment = 2
        widths = [62.0, 62.0, 62.0][:len(data["sign"])]
        for i, label in enumerate(data["sign"]):
            cell = st.rows[0].cells[i]
            cell_borders(cell, sides=())
            p = add_para(cell)
            fmt_para(p, line=1.0, before=1.2, after=0.8)
            set_run(p.add_run(label), size=SIZE_BODY + 0.5)
            run = p.add_run("\u3000" * 9)
            run.underline = True
            set_run(run, size=SIZE_BODY + 0.5, color=C_FILL)
        fix_table(st, widths, cell_pad=(0.6, 0.4))

    # 底部提示
    p = doc.add_paragraph()
    fmt_para(p, line=1.28, before=1.2, after=0)
    set_run(p.add_run(data["tip"]), size=SIZE_TIP, color=C_TIP)

    add_footer(doc, "无障碍语音提示 · 功能验收单")

    cp = doc.core_properties
    cp.title = data["title"]
    cp.subject = "儿童安全桌面系统 V1.0 无障碍语音提示功能验收"
    cp.author = "儿童安全桌面项目组"
    cp.last_modified_by = "儿童安全桌面项目组"
    cp.keywords = "验收单;无障碍;语音提示;视障"
    # 时间取 HTML 的定稿时间：同一份 HTML 重跑，产出字节完全一致，提交时不会全是噪音 diff
    stamp = datetime.datetime.fromtimestamp(src_mtime)
    cp.created = stamp
    cp.modified = stamp
    cp.revision = 1

    out.parent.mkdir(parents=True, exist_ok=True)
    doc.save(str(out))
    normalize_zip(out, stamp)
    return out


def normalize_zip(path: Path, stamp: datetime.datetime) -> None:
    """固定 zip 内各条目的时间戳，让同一份 HTML 重跑出来的字节完全一致。"""
    tmp = path.with_name(path.name + ".tmp")
    dt = max(stamp.timetuple()[:6], (1980, 1, 1, 0, 0, 0))
    with zipfile.ZipFile(path) as zin:
        items = [(i, zin.read(i.filename)) for i in zin.infolist()]
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zout:
        for item, data in items:
            zi = zipfile.ZipInfo(item.filename, date_time=dt)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = item.external_attr
            zout.writestr(zi, data)
    # Windows 上目标文件可能被预览器/杀软短暂占用，删不掉就等一下再来
    for attempt in range(6):
        try:
            if path.exists():
                path.unlink()
            os.replace(tmp, path)
            return
        except PermissionError:
            if attempt == 5:
                raise
            time.sleep(0.3)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--html", default=str(DEF_HTML))
    ap.add_argument("--out", default=str(DEF_OUT))
    a = ap.parse_args()

    html_path = Path(a.html)
    data = parse_html(html_path)
    if not data["rows"]:
        sys.exit("没解析到验收条目，检查 HTML 结构是否变了")
    out = build(data, Path(a.out), html_path.stat().st_mtime)

    n_item = sum(1 for r in data["rows"] if r["type"] == "row")
    n_grp = sum(1 for r in data["rows"] if r["type"] == "grp")
    print(f"OK  {out}")
    print(f"    {n_grp} 组 / {n_item} 条 / 判定块 {len(data['judges'])} 个 / 签字 {len(data['sign'])} 项")


if __name__ == "__main__":
    main()

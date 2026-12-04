# -*- coding: utf-8 -*-
"""生成 v1.21 发版验收清单（Word）。

排版细节（边框、底纹、列宽、OOXML 元素顺序、幂等 zip）全部复用
`build_checklist_docx.py` 里已经调好的实现，这里只负责数据与版式编排 ——
那份脚本为一个 A4 单页调过很多轮，重写一遍只会重踩同样的坑。

用法：
    python Docs/tools/build_release_checklist_docx.py
输出：
    Docs/v1.21-发版验收清单.docx
"""

import datetime
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Mm, Pt

import build_checklist_docx as base
from build_checklist_docx import (
    CONTENT_W, C_CHECK, C_FILL, C_GRP_BG, C_GRP_FG, C_LEAD_BAR, C_LEAD_BG,
    C_LINE, C_SUB, C_TAG, C_TH_BG, C_TIP, C_WARN, FONT, ORDER_RPR,
    SIZE_BODY, SIZE_SUB, SIZE_TABLE, SIZE_TITLE, SIZE_TIP, SYMBOL_FONT,
    add_footer, add_para, cell_borders, fix_table, fmt_para, normalize_zip,
    reorder, reorder_ppr, row_geom, set_run, shade, tiny_gap, vcenter,
)

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "Docs" / "v1.21-发版验收清单.docx"

# 编号 / 检查项 / 通过判据 / 结果 / 证据与备注
COL_W = [11.0, 60.0, 57.0, 16.0, 42.0]


# ---------------- 数据 ----------------
GROUPS = [
    {
        "name": "A　P0-1 语音真机验收",
        "tag": "必过 · 11 项",
        "items": [
            ("A1", "Windows 真机安装 1.21 包，打开总开关，从首页进 3 个页面",
             "每页进入即报读页面名，不晚于 1 秒", "录屏 30s"),
            ("A2", "Android 低端机清数据后冷启动，直接进首页",
             "首启即有报读，不卡首屏、不崩", "录屏"),
            ("A3", "飞行模式 + 首次启动（从未下载过语音包）",
             "只靠内置 28 条出声，不弹网络错误", "录屏 + 日志"),
            ("A4", "联网后进家长后台「语音包」查看状态",
             "显示 225 条 / v3 / 约 4.5MB，可增量续传", "截图"),
            ("A5", "语音包下载到一半断网，再进页面",
             "自动回退设备 TTS 出声，不静默", "日志 grep"),
            ("A6", "首页点某个入口一次，不点第二次",
             "只读入口名，不进入页面", "录屏"),
            ("A7", "同一入口连点两下",
             "读名后进入，不重复播报、不叠音", "录屏"),
            ("A8", "页面念读未播完时切到另一页",
             "新页从头播，上一句立即中断", "录屏"),
            ("A9", "家长后台改三个三态开关后返回，再进",
             "设置不丢；总开关关掉后全程无播报", "截图"),
            ("A10", "家长端改开关，客户端保持前台 60 秒",
             "30 秒内生效，无需重启", "日志时间戳"),
            ("A11", "225 条抽听 30 条（含数字、单位、反馈语）",
             "无错读、漏字、静音、截断", "抽听表"),
        ],
    },
    {
        "name": "B　P0-2 版本与打包",
        "tag": "必过 B1 / B8 · 9 项",
        "items": [
            ("B1", "csproj 版本号 1.21 / code 22，四端统一",
             "安装包属性、关于页、release 三处一致", "截图"),
            ("B2", "Windows setup 装到干净机器",
             "安装、启动、语音可听、卸载无残留", "录屏"),
            ("B3", "Windows zip 便携版解压运行",
             "不依赖安装目录，语音资源随包带走", "截图"),
            ("B4", "Android cn APK 覆盖安装（1.20 → 1.21）",
             "设置与账号不丢，语音开关保留", "截图"),
            ("B5", "Android global APK 同上",
             "海外配置正常，登录域名正确", "截图"),
            ("B6", "Linux deb 安装（`build-deb.sh`）",
             "启动正常；装了 spd-say 时朗读正常", "终端输出"),
            ("B7", "鸿蒙 HAP 签名后真机安装",
             "可安装、可启动、能进家长门禁", "截图"),
            ("B8", "解包 APK 与 Windows 输出目录，数 voiceguide",
             "各 29 项（28 音频 + 1 清单）", "解包命令输出"),
            ("B9", "产物命名并归档 `_release/v1.21`",
             "文件名含版本号，与官网下载链接一致", "ls 输出"),
        ],
    },
    {
        "name": "C　P0-3 整包更新兜底",
        "tag": "必过 · 7 项",
        "items": [
            ("C1", "家长面板「关于」新增「检查更新」",
             "只在家长门禁后；儿童界面无入口", "截图"),
            ("C2", "服务端发布 1.21 后点「检查更新」",
             "显示有更新、版本号与更新说明", "截图"),
            ("C3", "构造 signatureChanged=false 的场景",
             "给出下载入口，下载后校验通过", "录屏"),
            ("C4", "构造 signatureChanged=true 的场景",
             "只说明「需卸载后安装」，不给跳转", "截图"),
            ("C5", "Android 下载完成后安装",
             "经 FileProvider 拉起系统安装器并装成功", "录屏"),
            ("C6", "断网或服务端 500 时点检查",
             "明确失败提示，不白屏、不卡死", "录屏"),
            ("C7", "补丁可用时点检查",
             "走增量，不重复下载整包", "日志"),
        ],
    },
    {
        "name": "D　P0-4 发布配套",
        "tag": "必过 D1 / D2 / D5 · 7 项",
        "items": [
            ("D1", "官网 changelog 增加 1.21 条目",
             "版本、日期、更新点与「更新记录」一致", "URL"),
            ("D2", "download 页版本号、文件名、大小、日期",
             "与实际产物一致，点击能下", "截图"),
            ("D3", "生成 1.20 → 1.21 补丁清单并上传",
             "`/api/app/patch?from=1.20` 返回 available", "curl 输出"),
            ("D4", "服务端 release 记录与接口",
             "`/api/app/release/v1.21` 返回 200", "curl 输出"),
            ("D5", "部署后逐个访问官网页面地址",
             "全部 200，无 404、无旧版本号残留", "状态码表"),
            ("D6", "更新记录补 1.21 一节",
             "含验收结论与未通过项处置", "文件路径"),
            ("D7", "家长群与反馈页告知本次更新",
             "文案与 changelog 一致，附回滚方式", "截图"),
        ],
    },
]

TITLE = "v1.21 发版验收清单"
SUB = "拾光儿童守护 · P0 收口：真机验收 / 打包 / 整包更新 / 发布配套"
META = ["产品版本", "验收日期", "验收设备"]
SIGN = ["验收人", "复核人", "发版人"]
TIP = ("打印：A4 双面一张。电子版可直接在 Word 的「结果」列勾选；"
       "证据填文件名或链接即可，不必贴图 —— 需要看细节时按编号找。"
       "A 组是 18 项验收单的现场速查版，正式归档仍用 Docs/语音提示-验收单.docx。")

COUNT_TOTAL = sum(len(g["items"]) for g in GROUPS)
COUNT_MUST = 11 + 2 + 7 + 3  # A 全组 + B1/B8 + C 全组 + D1/D2/D5

LEAD = [
    ("共 %d 项，分 4 组；其中 %d 项必过 —— " % (COUNT_TOTAL, COUNT_MUST), False),
    ("A 全组、B1／B8、C 全组、D1／D2／D5。", True),
    ("任一必过项未过即不发版，修复后整单重跑；"
     "可记录项不阻断发版，但要写进下个版本。", False),
]


# ---------------- 版式 ----------------
def add_meta(doc):
    t = doc.add_table(rows=1, cols=3)
    t.alignment = 2
    widths = [70.0, 58.0, 58.0]
    fills = [12, 8, 8]
    for i, label in enumerate(META):
        cell = t.rows[0].cells[i]
        cell_borders(cell, sides=())
        p = add_para(cell)
        fmt_para(p, line=1.0, before=1.0, after=1.0)
        set_run(p.add_run(label), size=SIZE_BODY)
        run = p.add_run("\u3000" * fills[i])
        run.underline = True
        set_run(run, size=SIZE_BODY, color=C_FILL)
    fix_table(t, widths, cell_pad=(0.5, 0.4))
    tiny_gap(doc)


def add_lead(doc):
    t = doc.add_table(rows=1, cols=1)
    t.alignment = 2
    cell = t.rows[0].cells[0]
    shade(cell, C_LEAD_BG)
    cell_borders(cell, sides=("left",), sz=18, color=C_LEAD_BAR)
    p = add_para(cell)
    fmt_para(p, line=1.25, before=0.9, after=0.9)
    for txt, bold in LEAD:
        set_run(p.add_run(txt), size=SIZE_BODY, bold=bold,
                color=C_GRP_FG if bold else "22333B")
    fix_table(t, [CONTENT_W], cell_pad=(0.8, 2.2))
    tiny_gap(doc)


def add_main_table(doc):
    rows = 1 + sum(1 + len(g["items"]) for g in GROUPS)
    t = doc.add_table(rows=rows, cols=5)

    hdr = t.rows[0]
    row_geom(hdr, 6.0, header=True)
    for i, txt in enumerate(("编号", "检查项（怎么做）", "通过判据", "结果", "证据 / 备注")):
        cell = hdr.cells[i]
        shade(cell, C_TH_BG)
        cell_borders(cell, sides=("top", "left", "bottom", "right"))
        vcenter(cell)
        p = add_para(cell)
        fmt_para(p, line=1.05, before=0.5, after=0.5,
                 align=WD_ALIGN_PARAGRAPH.CENTER if i in (0, 3) else None,
                 left=0.0 if i in (0, 3) else 1.4)
        set_run(p.add_run(txt), size=SIZE_TABLE + 0.3, bold=True)

    ri = 1
    for g in GROUPS:
        row = t.rows[ri]
        row_geom(row, 5.2)
        cell = row.cells[0].merge(row.cells[4])
        shade(cell, C_GRP_BG)
        cell_borders(cell, sides=("top", "left", "bottom", "right"))
        vcenter(cell)
        p = add_para(cell)
        fmt_para(p, line=1.05, before=0.8, after=0.8, left=1.0)
        set_run(p.add_run(g["name"].rstrip("\u3000 ")),
                size=SIZE_TABLE + 0.3, bold=True, color=C_GRP_FG)
        set_run(p.add_run("　　" + g["tag"]), size=SIZE_TABLE, color=C_TAG)
        ri += 1

        for no, op, exp, ev in g["items"]:
            row = t.rows[ri]
            row_geom(row, 4.6)
            for ci in range(5):
                cell = row.cells[ci]
                cell_borders(cell, sides=("top", "left", "bottom", "right"))
                vcenter(cell)

            cell = row.cells[0]
            p = add_para(cell)
            fmt_para(p, line=1.0, before=0.4, after=0.4, align=WD_ALIGN_PARAGRAPH.CENTER)
            set_run(p.add_run(no), size=SIZE_TABLE, bold=True)

            for ci, txt in ((1, op), (2, exp), (4, ev)):
                p = add_para(row.cells[ci])
                fmt_para(p, line=1.0, before=0.4, after=0.4, left=1.0)
                set_run(p.add_run(txt), size=SIZE_TABLE,
                        color=C_TIP if ci == 4 else base.C_TEXT)

            # 结果列：两个复选框分两行，行高不够横排
            cell = row.cells[3]
            for k, label in enumerate(("通过", "未过")):
                p = add_para(cell, first=(k == 0))
                fmt_para(p, line=1.0, before=0.3 if k else 0.4,
                         after=0.4, align=WD_ALIGN_PARAGRAPH.CENTER)
                set_run(p.add_run("☐"), size=9.0, color=C_CHECK, font=SYMBOL_FONT)
                set_run(p.add_run(label), size=SIZE_TABLE - 0.3, color=C_TIP)
            ri += 1

    fix_table(t, COL_W, cell_pad=(0.6, 1.3))


def add_box(doc, segs, dashed=False, lines=0):
    t = doc.add_table(rows=1, cols=1)
    t.alignment = 2
    c = t.rows[0].cells[0]
    cell_borders(c, sides=("top", "left", "bottom", "right"),
                 val="dashed" if dashed else "single")
    p = add_para(c)
    fmt_para(p, line=1.18, before=0.7, after=0.7, left=2.2, right=2.2)
    for txt, bold in segs:
        set_run(p.add_run(txt), size=SIZE_BODY, bold=bold,
                color=C_WARN if bold else base.C_TEXT)
    for _ in range(lines):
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
    fix_table(t, [CONTENT_W], cell_pad=(0.6, 1.4))
    tiny_gap(doc)


def add_sign(doc):
    t = doc.add_table(rows=1, cols=3)
    t.alignment = 2
    for i, label in enumerate(SIGN):
        cell = t.rows[0].cells[i]
        cell_borders(cell, sides=())
        p = add_para(cell)
        fmt_para(p, line=1.0, before=2.0, after=0.8)
        set_run(p.add_run(label), size=SIZE_BODY + 0.5)
        run = p.add_run("\u3000" * 8)
        run.underline = True
        set_run(run, size=SIZE_BODY + 0.5, color=C_FILL)
    fix_table(t, [62.0, 62.0, 62.0], cell_pad=(0.6, 0.4))


def build(out: Path, stamp: float):
    doc = Document()
    sec = doc.sections[0]
    sec.page_width = Mm(210)
    sec.page_height = Mm(297)
    sec.top_margin = Mm(base.PAGE_MARGIN_TB)
    sec.bottom_margin = Mm(base.PAGE_MARGIN_TB)
    sec.left_margin = Mm(base.PAGE_MARGIN_LR)
    sec.right_margin = Mm(base.PAGE_MARGIN_LR)
    sec.header_distance = Mm(7)
    sec.footer_distance = Mm(7)

    normal = doc.styles["Normal"]
    normal.font.name = FONT
    normal.font.size = Pt(SIZE_BODY)
    normal.element.rPr.rFonts.set(qn("w:eastAsia"), FONT)
    normal.paragraph_format.space_before = Pt(0)
    normal.paragraph_format.space_after = Pt(0)

    p = doc.add_paragraph()
    fmt_para(p, align=WD_ALIGN_PARAGRAPH.CENTER, after=1.0, line=1.0)
    r = p.add_run(TITLE)
    set_run(r, size=SIZE_TITLE, bold=True)
    rpr = r._element.get_or_add_rPr()
    sp = OxmlElement("w:spacing")
    sp.set(qn("w:val"), "30")
    rpr.append(sp)
    reorder(rpr, ORDER_RPR)

    p = doc.add_paragraph()
    fmt_para(p, align=WD_ALIGN_PARAGRAPH.CENTER, after=1.8, line=1.0)
    set_run(p.add_run(SUB), size=SIZE_SUB, color=C_SUB)

    add_meta(doc)
    add_lead(doc)
    add_main_table(doc)
    tiny_gap(doc, 3.0)

    add_box(doc, [("未通过项登记", True),
                  ("　按「编号 + 现象 + 日志文件 + 复现步骤」写，一行一项；"
                   "必过项未过时本版本不发布。", False)], dashed=True, lines=3)
    add_sign(doc)

    p = doc.add_paragraph()
    fmt_para(p, line=1.3, before=1.4, after=0)
    set_run(p.add_run(TIP), size=SIZE_TIP, color=C_TIP)

    add_footer(doc, "拾光儿童守护 · v1.21 发版验收清单")

    cp = doc.core_properties
    cp.title = TITLE
    cp.subject = "拾光儿童守护 v1.21 发版验收"
    cp.author = "拾光儿童守护项目组"
    cp.last_modified_by = "拾光儿童守护项目组"
    cp.keywords = "验收清单;发版;v1.21;语音提示;打包"
    st = datetime.datetime.fromtimestamp(stamp)
    cp.created = st
    cp.modified = st
    cp.revision = 1

    out.parent.mkdir(parents=True, exist_ok=True)
    doc.save(str(out))
    normalize_zip(out, st)
    return out


def main():
    src = Path(__file__).resolve()
    out = build(OUT, src.stat().st_mtime)
    print("wrote", out, out.stat().st_size, "bytes;", COUNT_TOTAL, "项")


if __name__ == "__main__":
    main()

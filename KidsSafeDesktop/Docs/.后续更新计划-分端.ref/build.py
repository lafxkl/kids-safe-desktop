# -*- coding: utf-8 -*-
"""生成《后续更新计划-分端.xlsx》：Windows+Android / Linux+iOS / 鸿蒙 三张表。

内容依据：Docs/后续更新方向.md（2026-12-02）与各端代码现状。
三张表结构一致，便于横向比对；按批次排序，P0 在最上。

布局锚点（每张表相同）：
    第 1 行  标题条
    第 2 行  一句话说明
    第 3 行  统计（公式，引用数据区）
    第 4 行  表头
    第 5 行起 数据
"""

try:
    import openpyxl
except ImportError:
    import subprocess
    import sys
    subprocess.check_call([sys.executable, "-m", "pip", "install", "--quiet", "openpyxl>=3.1.0"])
    import openpyxl

from openpyxl import Workbook
from openpyxl.formatting.rule import CellIsRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation


def xl_color(css_hex: str) -> str:
    value = css_hex.removeprefix("#").upper()
    if len(value) != 6:
        raise ValueError(f"Expected #RRGGBB, got: {css_hex}")
    return "FF" + value


XL_TITLE_BG = xl_color("#2F5597")
XL_HDR_BG = xl_color("#4472C4")
XL_WHITE = xl_color("#FFFFFF")
XL_TEXT = xl_color("#1A1A1A")
XL_NOTE = xl_color("#5A6B73")
XL_LINE = xl_color("#BFBFBF")
XL_ZEBRA = xl_color("#F7F9FC")
XL_DONE_BG = xl_color("#C6EFCE")
XL_DONE_FG = xl_color("#006100")
XL_DOING_BG = xl_color("#FFEB9C")
XL_DOING_FG = xl_color("#9C6500")
XL_HOLD_BG = xl_color("#EDEDED")
XL_HOLD_FG = xl_color("#595959")
XL_P0_FG = xl_color("#C00000")

FONT = "Microsoft YaHei"
HEADERS = ["序号", "平台", "更新方向", "具体内容", "完成判据", "批次", "目标版本", "规模", "状态", "依赖与风险"]
WIDTHS = [6, 19, 17, 50, 40, 7, 10, 7, 9, 32]

STATUS = ["未开始", "进行中", "已完成", "暂缓"]
BATCH = ["P0", "P1", "P2", "P3"]
SIZE = ["S", "M", "L"]

SHEETS = [
    {
        "name": "Windows+Android",
        "title": "Windows + Android 未来更新计划",
        "sub": "同一套 MAUI 代码，改一次两端同时生效；P0 为发版收口，未完成不推进后续批次。",
        "rows": [
            ["Windows · Android", "语音真机验收",
             "两台真机各跑一遍 18 项验收单；专项：断网首启只听内置 28 条、语音包下载失败回退设备 TTS、两步确认连点、切页不叠音",
             "11 项必过全过；未过项按「编号+现象+日志+复现」闭环", "P0", "v1.21", "M",
             "需真机与安静环境；音色听感主观，不作发布闸门", "未开始"],
            ["Windows · Android", "打 1.21 版本包",
             "Win setup + zip、Android cn/global APK，versionCode 22；产物归档 _release/v1.21",
             "四端装上能启动；解包 voiceguide = 29 项；覆盖安装不丢设置", "P0", "v1.21", "M",
             "上行 7–13 KB/s，大包必须分片续传", "未开始"],
            ["Windows · Android", "整包更新兜底",
             "家长面板「关于」接入 update-check；Android 用 FileProvider 拉起系统安装器；signatureChanged=true 只说明不跳转",
             "改版本能收到 hasUpdate；原生/清单变更可整包升级；儿童界面无升级入口", "P0", "v1.21", "M",
             "依赖服务端 release 记录；增量补丁覆盖不到原生改动", "未开始"],
            ["Windows · Android", "发布配套",
             "changelog / download 版本与文件名同步；生成 1.20→1.21 补丁清单；更新记录补一节",
             "官网下载地址 200；1.20 能增量升到 1.21", "P0", "v1.21", "S",
             "deploy 脚本 $CoreFiles 漏页会线上 404", "未开始"],
            ["Windows · Android", "语音换真人录音",
             "先录内置 28 句定风格，通过后录全量 225 句；build_voicepack 用 --engine files 切换；签授权书",
             "构建 0 缺句；时长与合成版偏差 <15%；盲听 20 条音色一致", "P1", "v1.22", "M",
             "需播音/老师 2–3 小时；改一句文案就要重录", "未开始"],
            ["Windows · Android", "语料与界面名对齐",
             "225 条逐条过：多音字、量词、按钮名与界面一致；93 个 page key 做标题映射校验",
             "脚本校验 0 处「播报名 ≠ 界面标题」", "P1", "v1.22", "S",
             "页面标题一改，对应音频必须重出", "未开始"],
            ["Windows · Android", "儿童心理内容复核",
             "关爱中心「被取笑」「没考好」两节请儿童心理工作者过一遍，家长课素材同步",
             "书面意见归档；改动落到素材与代码", "P1", "v1.22", "S",
             "外部人手，时间不可控", "未开始"],
            ["Windows · Android", "软著提交",
             "提交已备材料（417 文件 / 59,876 行 / 1,214 页）；把生成脚本移出被忽略目录后入库",
             "拿到受理号；脚本可一键重跑且页数稳定", "P1", "—", "S",
             "目录含个人信息，只搬脚本不搬申请表", "未开始"],
            ["Windows · Android", "注册开关收口",
             "首个真实账号建立后 AllowRegister=false，改为后台建号；确认 owner 归属",
             "前台注册关闭后文案明确，老账号登录不受影响", "P1", "—", "S",
             "关早了没人能注册，关晚了会出无主账号", "未开始"],
            ["Windows · Android", "绘本外链核对",
             "绘本清单里三个公益站点每半年核一次可用性",
             "三个站点均 200；三处数据源同步", "P1", "—", "S",
             "公益站点会关站或换域名", "未开始"],
            ["Windows · Android", "天气逐小时与预警",
             "现有天气源支持则接首页卡片；断网时降级到缓存",
             "有逐小时数据；断网不出现空白卡片", "P3", "未定", "M",
             "天气源授权与调用配额", "暂缓"],
        ],
    },
    {
        "name": "Linux+iOS",
        "title": "Linux + iOS 未来更新计划",
        "sub": "两端技术栈不同，缺的却是同一类东西：Linux 缺音频包与高年级题库，iOS 缺家长端。",
        "rows": [
            ["Linux", "接语音包",
             "音频优先（拉 manifest + 本地缓存 + sha 增量），spd-say 只做降级；两步确认同步",
             "断网首启有内置包声音；装了 spd-say 仍优先放音频", "P2", "v1.23", "L",
             "要写播放器与缓存；音频焦点需单独处理", "未开始"],
            ["Linux", "五年级以上口算",
             "SQL 题库打成只读资源包 + 本地查询；出题器只保留一至四年级",
             "五年级四类题型答案正确，非负、余数合法", "P2", "v1.23", "L",
             "缺的是题库内容，不是代码；不能照搬出题器", "未开始"],
            ["Linux", "模拟考试",
             "卷面渲染 + 交卷评分，卷子同样来自资源包",
             "评分与 C# 端逐题一致", "P2", "v1.23", "L",
             "依赖题库生产进度", "未开始"],
            ["Linux", "deb 打包与升级",
             "build-deb.sh 出包，版本号与更新说明同步；升级保留配置",
             "安装/升级不丢配置；卸载无残留", "P2", "v1.23", "S",
             "各发行版依赖有差异，需在 Ubuntu/Debian 各测一次", "未开始"],
            ["iOS", "家长端",
             "KidsSafeParent 加 net10.0-ios，独立 Bundle ID，复用共享库",
             "登录、设置、语音开关、日志查看真机可用", "P2", "v1.23", "M",
             "需 Apple 开发者账号与证书", "未开始"],
            ["iOS", "iPad 分栏布局",
             "首页时钟与天气卡片按宽度重排（LauncherMetrics 已自适应）",
             "横屏不拉伸变形，竖屏不裁切", "P2", "v1.23", "S",
             "纯布局，风险低", "未开始"],
            ["iOS", "App Store 上架",
             "隐私清单、审核文案、截图与年龄分级；写清「家长监控」是家庭自用",
             "通过审核并上架", "P2", "v1.23", "M",
             "审核对监控类描述敏感，文案要先过一遍", "未开始"],
            ["iOS", "语音输入",
             "SFSpeechRecognizer + 麦克风/语音识别两条权限文案，入口放在家长门禁之后",
             "门禁后可语音输入；拒绝权限能降级", "P3", "未定", "M",
             "权限文案需与隐私清单一致", "暂缓"],
            ["iOS", "屏幕使用时间",
             "FamilyControls + DeviceActivity，需向 Apple 申请 entitlement",
             "申请到 entitlement 并通过审核", "P3", "未定", "L",
             "审核结果不确定，先申请再排期", "暂缓"],
            ["iOS", "Singular 归因",
             "xcframework + 绑定工程，按 ATT 要求弹窗",
             "安装归因数据可回传", "P3", "未定", "L",
             "需海外投放预算；无预算不做", "暂缓"],
        ],
    },
    {
        "name": "鸿蒙",
        "title": "鸿蒙（HarmonyOS）未来更新计划",
        "sub": "口算与模拟考试已在 ArkTS 端实现，缺的是语音提示、日志上传与签名上架。",
        "rows": [
            ["鸿蒙", "语音提示接入",
             "ArkTS 用 AVPlayer 播音频包，缓存与 sha 增量对齐 MAUI 端；CoreSpeechKit 只做降级；家长后台三个开关",
             "断网首启有内置包声音；开关三态生效；切页不叠音", "P2", "v1.23", "L",
             "音频焦点、后台播放、锁屏控制要单独处理", "未开始"],
            ["鸿蒙", "语音包下发",
             "复用 /api/voicepack/manifest 与本地缓存协议，不另写一套更新逻辑",
             "225 条增量下载成功率 ≥99%，中断可续传", "P2", "v1.23", "M",
             "协议要与 MAUI 端保持一致，避免两套口径", "未开始"],
            ["鸿蒙", "HAP 签名",
             "DevEco 配 p12 / p7b，重打签名包",
             "真机可安装并启动", "P2", "v1.23", "S",
             "依赖证书与平台指纹登记", "未开始"],
            ["鸿蒙", "平台登记与上架",
             "登记证书指纹（当前 10202 提示未登记），提交应用市场审核",
             "审核通过，商店可下载", "P2", "v1.23", "M",
             "平台审核周期不可控", "未开始"],
            ["鸿蒙", "日志上传",
             "对齐 Win/Android 的上传与崩溃四类口径",
             "后台能看到鸿蒙端日志与崩溃分类", "P2", "v1.24", "M",
             "端上实现不同，采集侧需重写", "未开始"],
            ["鸿蒙", "更新机制",
             "跟随应用市场更新，不自建补丁通道",
             "旧版本能收到市场更新提示", "P2", "v1.24", "S",
             "市场审核节奏决定生效时间", "暂缓"],
            ["鸿蒙", "家长端能力对齐",
             "先盘一次与 Win/Android 的功能差异（账号、云配置、语音开关、关爱中心）",
             "差异清单归零，或每项写明豁免理由", "P2", "v1.24", "M",
             "需先做差异盘点，才有准确工作量", "未开始"],
        ],
    },
]

ROW_TITLE, ROW_SUB, ROW_STAT, ROW_HDR = 1, 2, 3, 4


def build_sheet(wb, spec):
    ws = wb.create_sheet(spec["name"])
    n = len(spec["rows"])
    FIRST = ROW_HDR + 1
    LAST = ROW_HDR + n
    NC = len(HEADERS)

    def merged_row(row, value, height, font, fill=None, indent=1):
        ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=NC)
        c = ws.cell(row=row, column=1, value=value)
        c.font = font
        if fill:
            c.fill = PatternFill("solid", fgColor=fill)
        c.alignment = Alignment(horizontal="left", vertical="center", indent=indent)
        ws.row_dimensions[row].height = height

    merged_row(ROW_TITLE, spec["title"], 28,
               Font(name=FONT, size=13, bold=True, color=XL_WHITE), XL_TITLE_BG)
    merged_row(ROW_SUB, spec["sub"], 20, Font(name=FONT, size=9, color=XL_NOTE))

    # 统计行：公式直接引用数据区，改了状态自动跟着变
    merged_row(ROW_STAT, (
        f'="共 "&COUNTA($D${FIRST}:$D${LAST})&" 项　·　未开始 "&COUNTIF($I${FIRST}:$I${LAST},"未开始")'
        f'&"　·　进行中 "&COUNTIF($I${FIRST}:$I${LAST},"进行中")'
        f'&"　·　已完成 "&COUNTIF($I${FIRST}:$I${LAST},"已完成")'
        f'&"　·　P0 待办 "&COUNTIFS($F${FIRST}:$F${LAST},"P0",$I${FIRST}:$I${LAST},"未开始")'
    ), 20, Font(name=FONT, size=9, bold=True, color=XL_NOTE))

    # 表头
    for i, name in enumerate(HEADERS, start=1):
        c = ws.cell(row=ROW_HDR, column=i, value=name)
        c.font = Font(name=FONT, size=10, bold=True, color=XL_WHITE)
        c.fill = PatternFill("solid", fgColor=XL_HDR_BG)
        c.alignment = Alignment(horizontal="center", vertical="center")
        c.border = Border(bottom=Side(style="thin", color=XL_LINE))
    ws.row_dimensions[ROW_HDR].height = 24

    # 数据区
    # 源数据顺序：平台, 方向, 内容, 判据, 批次, 版本, 规模, 依赖与风险, 状态
    # 表头顺序：  平台, 方向, 内容, 判据, 批次, 版本, 规模, 状态, 依赖与风险
    # 状态往前挪一列，扫描时不用滑到最右；下面按表头顺序重排。
    for ri, row in enumerate(spec["rows"]):
        r = FIRST + ri
        ordered = row[:7] + [row[8], row[7]]
        for ci, v in enumerate([ri + 1] + ordered, start=1):
            c = ws.cell(row=r, column=ci, value=v)
            c.font = Font(name=FONT, size=10, color=XL_TEXT)
            wrap = ci in (2, 4, 5, 10)
            c.alignment = Alignment(
                horizontal="left" if wrap else "center",
                vertical="top" if wrap else "center",
                wrap_text=wrap,
            )
            if ri % 2 == 1:
                c.fill = PatternFill("solid", fgColor=XL_ZEBRA)
            c.border = Border(
                bottom=Side(style="hair", color=XL_LINE),
                right=Side(style="hair", color=XL_LINE),
            )

    for i, w in enumerate(WIDTHS, start=1):
        ws.column_dimensions[get_column_letter(i)].width = w

    ws.freeze_panes = f"A{FIRST}"
    ws.auto_filter.ref = f"A{ROW_HDR}:{get_column_letter(NC)}{LAST}"

    # 下拉枚举
    dv_status = DataValidation(type="list", formula1='"' + ",".join(STATUS) + '"', allow_blank=False)
    dv_status.error = "只能选：" + " / ".join(STATUS)
    dv_status.prompt = "选择当前进度"
    ws.add_data_validation(dv_status)
    dv_status.add(f"I{FIRST}:I{LAST}")

    dv_batch = DataValidation(type="list", formula1='"' + ",".join(BATCH) + '"', allow_blank=False)
    ws.add_data_validation(dv_batch)
    dv_batch.add(f"F{FIRST}:F{LAST}")

    dv_size = DataValidation(type="list", formula1='"' + ",".join(SIZE) + '"', allow_blank=True)
    ws.add_data_validation(dv_size)
    dv_size.add(f"H{FIRST}:H{LAST}")

    # 状态高亮 + P0 标红
    rng = f"I{FIRST}:I{LAST}"
    for value, fill, fg in (("已完成", XL_DONE_BG, XL_DONE_FG),
                            ("进行中", XL_DOING_BG, XL_DOING_FG),
                            ("暂缓", XL_HOLD_BG, XL_HOLD_FG)):
        ws.conditional_formatting.add(rng, CellIsRule(
            operator="equal", formula=[f'"{value}"'],
            fill=PatternFill("solid", fgColor=fill),
            font=Font(name=FONT, color=fg)))
    ws.conditional_formatting.add(f"F{FIRST}:F{LAST}", CellIsRule(
        operator="equal", formula=['"P0"'],
        font=Font(name=FONT, bold=True, color=XL_P0_FG)))

    # 打印：横向、缩一页宽、表头重复
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.print_title_rows = f"{ROW_HDR}:{ROW_HDR}"
    return ws


def main():
    wb = Workbook()
    wb.remove(wb.active)
    for spec in SHEETS:
        build_sheet(wb, spec)
    wb.properties.title = "后续更新计划-分端"
    wb.properties.creator = "拾光儿童守护项目组"
    wb.save(r"D:\WorkBuddy\KidsSafeDesktop\Docs\后续更新计划-分端.xlsx")
    print("saved; sheets:", wb.sheetnames)


if __name__ == "__main__":
    main()

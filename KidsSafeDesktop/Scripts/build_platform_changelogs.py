# -*- coding: utf-8 -*-
"""生成 Linux / 鸿蒙 / iOS 三份分端更新日志。

和 changelog.html（Windows + Android）共用一套视觉，但版本各自独立：
Linux 从 1.19.0 起、鸿蒙从 1.0.0 起、iOS 还是内测。以后加一条，
在 ENTRIES 里补一个 dict 再跑一次即可，不用手抄 HTML。

    python Scripts/build_platform_changelogs.py
    python Scripts/build_platform_changelogs.py --check   # 只比对，不落盘
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import apply_site_nav  # noqa: E402  生成完顺手挂导航

WEB = Path(__file__).resolve().parent.parent / "Website"
SITE = "https://kids.siguangblog.cc"

TAG_CLASS = {
    "新增": "t-new",
    "修复": "t-fix",
    "优化": "t-opt",
    "合规": "t-law",
    "重点": "t-key",
    "内测": "t-first",
}

CSS = """
  :root{
    --purple:#E2603D; --purple-d:#B4552F; --teal:#2FB8CE;
    --ink:#3A2B22; --soft:#7A8290; --bg:#FDF6EC; --card:#fff;
    --grad:linear-gradient(135deg,#F2A03D 0%,#E2603D 100%);
  }
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:"Microsoft YaHei","PingFang SC","Segoe UI",sans-serif;color:var(--ink);
       background:var(--bg);line-height:1.7;-webkit-font-smoothing:antialiased}
  a{color:var(--purple);text-decoration:none}
  .wrap{max-width:880px;margin:0 auto;padding:0 22px}

  .hero{padding:52px 0 10px}
  .hero h1{font-size:38px;font-weight:900;letter-spacing:1px}
  .hero h1 span{background:var(--grad);-webkit-background-clip:text;background-clip:text;color:transparent}
  .hero p.lead{margin-top:14px;font-size:17px;color:var(--soft);max-width:680px}
  .hero p.lead b{color:var(--purple)}
  .meta-row{display:flex;gap:10px;flex-wrap:wrap;margin-top:20px}
  .pill{background:#fff;border:1px solid #F6E0C9;border-radius:999px;padding:7px 15px;
        font-size:13.5px;font-weight:700;color:var(--purple-d)}

  .list{padding:14px 0 60px}
  .rel{display:grid;grid-template-columns:104px 1fr;gap:22px;padding:26px 0;position:relative}
  .rel + .rel{border-top:1px solid #EADFFB}
  .rel .side{position:relative;padding-left:18px}
  .rel .side::before{content:"";position:absolute;left:0;top:9px;width:10px;height:10px;border-radius:50%;
                     background:var(--grad);box-shadow:0 0 0 4px #FBEEDF}
  /* 时间线竖线：只在连续多个版本之间画 */
  .rel .side::after{content:"";position:absolute;left:4px;top:24px;bottom:-46px;width:2px;
                    background:linear-gradient(#F6DFC7,#FCF1E3)}
  .rel:last-of-type .side::after{display:none}
  .rel .vno{font-size:26px;font-weight:900;color:var(--purple);line-height:1.1}
  .rel .date{font-size:12.5px;color:var(--soft);margin-top:4px}
  .rel .code{font-size:12px;color:#A7A0B8;margin-top:2px}
  .rel .body h2{font-size:20px;font-weight:800;line-height:1.4}
  .tags{display:flex;gap:6px;flex-wrap:wrap;margin:9px 0 12px}
  .tag{font-size:12px;font-weight:800;border-radius:7px;padding:3px 9px}
  .t-new{background:#E6F6EC;color:#1B7A3E}
  .t-fix{background:#FFF0E3;color:#B45309}
  .t-opt{background:#FBEEDF;color:#B4552F}
  .t-law{background:#FBEEDF;color:#8C4A2A}
  .t-key{background:#FDE7E7;color:#B3261E}
  .t-first{background:#FFF6DA;color:#8A6100}
  .rel ul{list-style:none;display:grid;gap:7px}
  .rel li{position:relative;padding-left:17px;font-size:15px;color:#3E4A54}
  .rel li::before{content:"";position:absolute;left:2px;top:9px;width:6px;height:6px;
                  border-radius:50%;background:#EFD3BB}
  .rel .warn{margin-top:12px;background:#FFF8E1;border-left:3px solid #FB8C00;
             border-radius:0 10px 10px 0;padding:10px 14px;font-size:14px;color:#6B4E00}

  /* 滚动更新：没有跳版本号的那批改动 */
  .roll{margin-top:34px}
  .roll>h2{font-size:20px;font-weight:800}
  .roll>.hint{margin:8px 0 6px;font-size:14px;color:var(--soft)}
  .rit{display:grid;grid-template-columns:104px 1fr;gap:22px;padding:20px 0;
       border-top:1px solid #EADFFB}
  .rit:first-of-type{border-top:none}
  .rit .rd{font-size:13px;font-weight:800;color:var(--purple-d);padding-top:3px}
  .rit h3{font-size:17px;font-weight:800;margin-bottom:8px}
  .rit ul{list-style:none;display:grid;gap:7px}
  .rit li{position:relative;padding-left:17px;font-size:15px;color:#3E4A54}
  .rit li::before{content:"";position:absolute;left:2px;top:9px;width:6px;height:6px;
                  border-radius:50%;background:#EFD3BB}

  /* 说明块：已知限制 / 还没做 / 怎么装 */
  .box{background:#fff;border-radius:18px;padding:22px 24px;margin:26px 0;
       box-shadow:0 10px 28px rgba(176,96,54,.08)}
  .box h2{font-size:18px;font-weight:800;margin-bottom:6px}
  .box .say{font-size:14.5px;color:var(--soft);margin-bottom:12px}
  .box ul{list-style:none;display:grid;gap:8px}
  .box li{position:relative;padding-left:18px;font-size:14.8px;color:#3E4A54}
  .box li::before{content:"";position:absolute;left:2px;top:9px;width:6px;height:6px;
                  border-radius:50%;background:#F0C9A8}
  .box code{background:#FBF1E6;border-radius:5px;padding:1px 5px;font-size:13.5px}

  .tail{background:#fff;border-radius:24px;padding:30px;text-align:center;
        box-shadow:0 12px 34px rgba(176,96,54,.1);margin:34px 0 60px}
  .tail h3{font-size:20px;margin-bottom:8px}
  .tail p{color:var(--soft);font-size:14.5px;margin-bottom:18px}
  .tail .links{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}
  .tail a{padding:11px 22px;border-radius:22px;font-weight:700;font-size:15px}
  .tail .primary{background:var(--grad);color:#fff;box-shadow:0 8px 20px rgba(214,110,74,.3)}
  .tail .ghost{background:#FCF1E3;color:var(--purple)}

  footer{background:#3A2A20;color:#EFE1D0;padding:30px 0;font-size:13.5px;text-align:center}
  footer a{color:#F0C8AC;margin:0 8px}

  @media(max-width:720px){
    .hero{padding:34px 0 6px}
    .hero h1{font-size:28px}
    .rel,.rit{grid-template-columns:1fr;gap:10px}
    .rel .side{display:flex;align-items:baseline;gap:10px;padding-left:18px}
    .rel .side::before{top:8px}
    .rel .vno{font-size:22px}
    .rel .date,.rel .code{margin:0}
    .rel .body h2{font-size:18px}
    .rel li,.rit li{font-size:14.6px}
    .rit .rd{padding-top:0}
    .box{padding:18px}
    .tail{padding:22px}
  }
"""

PLATFORMS = [
    ("changelog.html", "Windows 与 Android"),
    ("changelog-linux.html", "Linux"),
    ("changelog-harmony.html", "鸿蒙 HarmonyOS"),
    ("changelog-ios.html", "iOS"),
]


def art(vno: str, date: str, code: str, title: str, tags: list[str],
        items: list[str], warn: str | None = None) -> str:
    tag_html = "".join(f'<span class="tag {TAG_CLASS[t]}">{t}</span>' for t in tags)
    li = "\n".join(f"          <li>{x}</li>" for x in items)
    warn_html = f'\n        <div class="warn">{warn}</div>' if warn else ""
    return f"""    <article class="rel">
      <div class="side">
        <div class="vno">{vno}</div>
        <div class="date">{date}</div>
        <div class="code">{code}</div>
      </div>
      <div class="body">
        <h2>{title}</h2>
        <div class="tags">{tag_html}</div>
        <ul>
{li}
        </ul>{warn_html}
      </div>
    </article>"""


def roll(dates: list[tuple[str, str, list[str]]], hint: str) -> str:
    parts = []
    for date, title, items in dates:
        li = "\n".join(f"            <li>{x}</li>" for x in items)
        parts.append(f"""      <div class="rit">
        <div class="rd">{date}</div>
        <div>
          <h3>{title}</h3>
          <ul>
{li}
          </ul>
        </div>
      </div>""")
    return f"""    <div class="roll">
      <h2>滚动更新</h2>
      <p class="hint">{hint}</p>
{chr(10).join(parts)}
    </div>"""


def box(title: str, say: str, items: list[str]) -> str:
    li = "\n".join(f"        <li>{x}</li>" for x in items)
    return f"""    <div class="box">
      <h2>{title}</h2>
      <p class="say">{say}</p>
      <ul>
{li}
      </ul>
    </div>"""


def plats(active: str) -> str:
    out = []
    for href, label in PLATFORMS:
        cls = ' class="on"' if href == active else ""
        out.append(f'      <a href="{href}"{cls}>{label}</a>')
    return '    <div class="plats">\n' + "\n".join(out) + "\n    </div>"


def page(*, file: str, title: str, desc: str, h1: str, lead: str,
         pills: list[str], sections: list[str], tail: str) -> str:
    url = f"{SITE}/{file}"
    pill_html = "".join(f'      <span class="pill">{p}</span>\n' for p in pills)
    body = "\n\n".join(sections)
    return f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>{title}</title>
<meta name="description" content="{desc}" />
<style>{CSS}</style>
<link rel="canonical" href="{url}" />
<link rel="icon" href="/favicon.ico" sizes="any" />
<link rel="icon" type="image/png" sizes="512x512" href="assets/icon.png" />
<link rel="apple-touch-icon" href="assets/apple-touch-icon.png" />
<meta name="theme-color" content="#E2603D" />
<meta name="robots" content="index,follow,max-image-preview:large" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="儿童安全桌面" />
<meta property="og:locale" content="zh_CN" />
<meta property="og:url" content="{url}" />
<meta property="og:title" content="{title}" />
<meta property="og:description" content="{desc}" />
<meta property="og:image" content="{SITE}/assets/header.png" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:image" content="{SITE}/assets/header.png" />
</head>
<body>

<header class="nav">
</header>

<section class="hero">
  <div class="wrap">
    <h1>{h1}</h1>
    <p class="lead">{lead}</p>
    <div class="meta-row">
{pill_html}    </div>
{plats(file)}
  </div>
</section>

<section class="list">
  <div class="wrap">

{body}

    <div class="tail">
      {tail}
    </div>

  </div>
</section>

<footer>
  <div class="wrap">
    © 2026 儿童安全桌面 ·
    <a href="index.html">首页</a>
    <a href="download.html">下载部署</a>
    <a href="about.html">关于我们</a>
    <a href="changelog.html">更新日志</a>
    <a href="care-sources.html">内容来源</a>
    <a href="privacy.html">隐私政策</a>
    <a href="https://pd.qq.com/s/doahjnw75" target="_blank" rel="noopener">QQ 频道</a>
    <a href="https://gitee.com/lafxluc/kids-safe-desktop" target="_blank" rel="noopener">Gitee 源码</a>
  </div>
</footer>

</body>
</html>
"""


# ────────────────────────────── Linux ──────────────────────────────

LINUX = page(
    file="changelog-linux.html",
    title="Linux 版更新日志 · 儿童安全桌面",
    desc="儿童安全桌面 Linux 端的更新记录：1.19.0 首发带来了什么，之后的口算移植、桌面环境、"
         "自带运行时打包等滚动更新分别解决了什么问题，以及各发行版的安装取舍。",
    h1="Linux 更新<span>日志</span>",
    lead="Linux 端是单独维护的：会话层、桌面环境、内容包都按发行版实际情况重写，版本号不跟 "
         "Windows / Android 同步。下面分两段记——<b>跳了版本号的</b>，和<b>没跳但已发出去的</b>。",
    pills=[
        "当前 1.19.0",
        "首发 2026-11-21",
        "最近改动 2026-12-01",
        "X11 / Wayland 双会话",
    ],
    sections=[
        art(
            "1.19.0", "2026-11-21", "首个发行版",
            "第一个 Linux 版：登录进去就是一个受控桌面",
            ["新增", "重点"],
            [
                "<b>两套会话入口都注册到登录界面</b>：X11 与 Wayland 各一份 <code>.desktop</code>，"
                "在显示管理器里选中「儿童安全桌面」就进儿童环境。Wayland 下 QtWebEngine 走 XWayland，"
                "网页小游戏照常开。",
                "<b>会话崩了会自己回来</b>：桌面进程被守护进程盯着，异常退出后自动重新拉起并回到桌面；"
                "只有家长在后台点「退出会话」才算真正结束，孩子关不掉。",
                "<b>桌面本身</b>：应用白名单、每日时长、护眼柔光、头像与昵称。应用全部收进抽屉，"
                "桌面只留系统图标，减少「随手点开」的机会。",
                "<b>家长后台</b>：4 位 PIN 验证、临时延长时长、按应用勾选白名单、重置 PIN、"
                "退出会话。设置存在本机，不上传。",
                "<b>内容</b>：安全学堂 10 个主题、故事屋（可接自建服务端）、15 款网页小游戏、"
                "红白机（SimpleNes）。故事屋与网页游戏都跑在 QtWebEngine 里，不依赖系统浏览器。",
                "<b>打包</b>：<code>scripts/build-deb.sh</code> 在本机产出 "
                "<code>kidssafe_1.19.0_amd64.deb</code>，依赖写进 <code>Depends</code>，"
                "缺 Qt6 / KF6 的机器 apt 会直接报缺哪个包，不会装完才黑屏。"
                "官网不发预编译包——发行版太多，一个包覆盖不了几种机器。",
            ],
            "Linux 版没有「替换系统桌面」这一步：它是显示管理器里的一个独立会话，"
            "家长账户照常可以登录自己的桌面，孩子账户只会进儿童环境。想彻底隔离，"
            "给两个账户分设不同的会话即可。",
        ),
        roll(
            [
                ("2026-12-01", "故事屋默认连官方服务器，学习世界·口算练习移植过来", [
                    "故事屋不再要求家长先填服务端地址，默认 <code>https://api.siguangblog.cc</code>；"
                    "想用自己的服务器，在家长后台改基址即可。",
                    "口算练习按年级出题：1–4 年级现场生成、5 年级以上读题库；答完当场判对错，"
                    "判分规则与 Windows / Android 共用同一套归一化逻辑（全角、空格、多写法都算对）。",
                ]),
                ("2026-11-30", "所有接口统一到一个基址", [
                    "更新检查、日志上传、意见反馈、故事屋原来各写一份地址，现在统一走 "
                    "<code>https://api.siguangblog.cc</code>；局域网自建服务端仍支持 "
                    "<code>http://192.168.x.x</code>，按地址类型自动选协议。",
                ]),
                ("2026-11-27", "桌面环境补齐：文件管理器、终端、任务管理器", [
                    "文件管理器：新建文件 / 文件夹改成先起名再创建（原来建完再改名，中途取消会留下空文件）；"
                    "图标右键可打开、重命名、删除。",
                    "终端：中文不再显示成方块（按首字节判断 UTF-8 长度再解码，而不是固定按 2 字节切）；"
                    "修好「打字变空行」；补上光标，并把 PTY 窗口尺寸同步给子进程。",
                    "任务管理器：能看当前会话里的进程并结束，卡死时不用切 tty 敲命令。",
                    "顺便修了桌面白屏：某个右键菜单组件里 <code>font.pixelSize</code> 赋了小数，"
                    "整个 QML 编译失败，表现是整页白。",
                ]),
                ("2026-11-27", "自带运行时打包：用户不用先装一屏 qt6-* 包", [
                    "<code>bundle-runtime.sh</code> 把 Qt、KF6、QtWebEngine 一起打进 deb / tgz，"
                    "装完直接能用，代价是包体变大。",
                    "薄包（<code>build-deb.sh</code>）保留：系统里已经有 Qt 6.5+ 的机器，"
                    "装薄包更省空间，也避免和发行版自带的 Qt 打架。",
                ]),
                ("2026-11-26", "儿童编程 32 关、作业判题、学习情况上报，华容道与象棋联机", [
                    "儿童编程 32 关：拼指令块 → 运行看结果，关卡从顺序执行一路到循环与条件。",
                    "作业判题复用共享库的判分规则，家长拍不了照也没关系，题目在本地。",
                    "学习情况按天汇总，家长后台能看到练了什么、错了哪几类。",
                    "华容道与国际象棋支持局域网联机：一台开房，另一台填地址进。",
                ]),
            ],
            "Linux 端在这些改动之后没有跳版本号，所以「装的是哪一版」不能只看 "
            "<code>1.19.0</code>，要看构建日期（<code>kidssafe --version</code> 会打印构建时间）。"
            "下一次正式发版会把版本号补上，并把这段时间的改动写进版本条目。",
        ),
        box(
            "怎么装、装哪个包",
            "两条路，按机器情况选，都要在自己机器上构建——官网不发预编译包，"
            "发行版太多，一个包覆盖不了几种机器。",
            [
                "<b>自带运行时</b>：<code>scripts/bundle-runtime.sh --deb</code> 把 Qt、KF6、"
                "QtWebEngine 一起打进包里，不依赖系统 Qt，适合大多数桌面发行版。",
                "<b>薄包</b>：<code>scripts/build-deb.sh</code>，系统已有 Qt 6.5+ 与 KF6 时用，"
                "装完体积小，但缺包会启动失败——先跑 <code>scripts/check-host.sh</code> 自检。",
                "从源码编译见 <a href=\"linux.html\">Linux 安装页</a>；"
                "起不来、没声音、内容不出现这类问题按现象查 "
                "<a href=\"linux-help.html\">Linux 排障手册</a>。",
            ],
        ),
    ],
    tail="""<h3>Linux 版怎么装？</h3>
      <p>两条路：自带运行时的 deb，或者按发行版编译。装之前先跑一次环境自检，能省掉大半黑屏问题。</p>
      <div class="links">
        <a class="primary" href="linux.html">看安装步骤</a>
        <a class="ghost" href="linux-help.html">排障手册</a>
        <a class="ghost" href="changelog.html">Windows / Android 日志</a>
      </div>""",
)


# ────────────────────────────── 鸿蒙 ──────────────────────────────

HARMONY = page(
    file="changelog-harmony.html",
    title="鸿蒙版更新日志 · 儿童安全桌面",
    desc="儿童安全桌面鸿蒙端（HarmonyOS 5 / NEXT）的更新记录：ArkTS 独立实现的 1.0.0 开发版包含什么、"
         "哪些系统能力拿不到、HAP 签名还缺什么材料。",
    h1="鸿蒙更新<span>日志</span>",
    lead="鸿蒙端是独立的 ArkTS + ArkUI 工程，不复用 MAUI 代码，所以版本单独记。"
         "当前 <b>1.0.0 开发版</b>：功能齐了，HAP 还没签名，也没上架。",
    pills=[
        "当前 1.0.0",
        "首次入库 2026-11-25",
        "最近改动 2026-11-30",
        "API 12（HarmonyOS 5.0）",
    ],
    sections=[
        art(
            "1.0.0", "2026-11-25", "开发版 · 未签名",
            "从零写一遍：ArkTS 独立实现，不是把安卓版搬过来",            ["新增", "内测"],
            [
                "<b>独立工程</b>：ArkTS + ArkUI（Stage 模型），按共享库里六个 "
                "<code>I*Service</code> 接口一一对应实现——设置、时长、应用目录、启动器、锁定、故事服务。"
                "接口对齐的好处是行为能和 Windows / Android 对照着测，不必重新定义一遍预期。",
                "<b>30 个页面</b>：启动、引导、家长门、首页、锁定、家长后台、故事屋与阅读器、"
                "古诗、口诀、安全学堂与问答、学习天地、口算、模拟考、关怀中心、心情日记、"
                "呼吸练习、游戏、排行榜、星星商店。",
                "<b>16 款离线小游戏</b>打进 <code>rawfile/playland</code>：中国象棋、五子棋、"
                "数独、24 点、2048、植物大战僵尸、蛇蛇方块、宝贝三十六计、病毒斗士、成语大挑战、"
                "猫国建设者、记住它、三三合成、词语组合、单词组合、老鼠吃奶酪。全部本地资源，断网可玩。",
                "<b>内容全离线</b>：古诗 26 首、安全知识 10 个主题 + 40 道问答、口算题库 368 道、"
                "模拟卷 21 套共 252 题、关怀中心课程。数据由 <code>tools/port-*.js</code> 从 "
                "C# / SQL 内容生成，不手抄，避免两端内容对不上。",
                "<b>语音</b>：走系统 CoreSpeechKit，不额外带音频包；朗读用系统音色，"
                "换设备音色会跟着变。",
                "<b>API 12 编译</b>（HarmonyOS 5.0），覆盖绝大多数在售设备。要上 HarmonyOS 6 的 SDK，"
                "把 <code>build-profile.json5</code> 里三处 <code>5.0.0(12)</code> 改成 "
                "<code>6.0.0(20)</code> 即可，业务代码不用动。",
            ],
            "这一版是开发版：HAP 没有签名，普通设备装不上。官网下载页那份 HAP 需要用 DevEco Studio "
            "配好签名后重新打包，或者用 AGC 证书重签。",
        ),
        roll(
            [
                ("2026-11-30", "接口统一到官方服务器", [
                    "故事屋、反馈、更新检查原来各写一份地址，现在统一到 "
                    "<code>https://api.siguangblog.cc</code>，与其余三端一致。",
                    "家长自建服务端仍可填局域网地址，<code>module.json5</code> 里已放行 "
                    "cleartext（只申请了 INTERNET 一条权限，没有多余授权）。",
                    "官网补了鸿蒙下载入口与 GitHub 镜像，源码在 <code>Harmony/</code> 目录。",
                ]),
            ],
            "1.0.0 之后没有再跳版本号，这批改动按日期记。下次正式发版会把版本号补上。",
        ),
        box(
            "为什么白名单是「预设 + 手填包名」",
            "不是偷懒，是系统不给。这两条限制决定了鸿蒙版的产品定位。",
            [
                "<b>拿不到已装应用列表</b>：枚举全部应用要 "
                "<code>ohos.permission.GET_BUNDLE_INFO_PRIVILEGED</code>（system_basic 级），"
                "普通应用申请不到，调用直接返回 201。所以白名单改成「从常见应用里勾」或"
                "「自己填 <code>bundleName</code> / <code>abilityName</code>」，"
                "包名在「设置 → 应用和元服务 → 应用信息」里能看到。",
                "<b>消费级设备拦不住 Home 和多任务</b>：真正的锁机是 "
                "<code>kioskManager</code>（API 26 / HarmonyOS 7），要企业实名认证 + "
                "AGC 申请 <code>ENTERPRISE_SET_KIOSK</code> + 企业签名 Profile + 商用固件，"
                "个人开发者和普通手机平板用不了。",
                "所以 <code>Kiosk.ets</code> 只做沉浸式：全屏、隐藏状态栏与导航栏、常亮、拦返回键。"
                "企业版接入模板留在 <code>KioskEnterprise.ets.sample</code>，改名即可启用。",
                "<b>因此定位是「内容与时长管理」，不是「锁机」。</b>要真锁，配华为系统自带的"
                "「健康使用设备」比任何第三方应用都彻底——这句话也写在鸿蒙工程的 README 第一屏。",
            ],
        ),
        box(
            "还没做的",
            "下面这几项是明确知道缺的，不是「大概有」。",
            [
                "<b>日志上传</b>：服务端接口是现成的，端上没接，所以鸿蒙端的运行日志目前只在本机。",
                "<b>自建更新通道</b>：不适用增量补丁，跟着应用市场更新；"
                "「检查更新」在鸿蒙上恒为「已是最新」。",
                "<b>HAP 签名</b>：签名要四样东西——keystore <code>.p12</code>、"
                "<code>.csr</code>（只是一份申请）、AGC 签发的 <code>.cer</code>、"
                "绑定 bundleName 的 <code>.p7b</code>。前两样在仓库里，后两样只能走 AGC 流程。",
                "<b>上架</b>：签名齐了才能提交，平台还要登记证书指纹。",
                "<b>家长端独立应用</b>：现在家长后台在同一个应用里，没有单独的鸿蒙家长端。",
            ],
        ),
    ],
    tail="""<h3>想先装上看看？</h3>
      <p>官网那份 HAP 未签名，普通设备装不进去。用 DevEco Studio 打开仓库里的
         <code>Harmony/</code> 工程，配好签名再 Run，十分钟能跑起来。</p>
      <div class="links">
        <a class="primary" href="download.html">去下载页</a>
        <a class="ghost" href="https://gitee.com/lafxluc/kids-safe-desktop" target="_blank" rel="noopener">看源码</a>
        <a class="ghost" href="changelog.html">Windows / Android 日志</a>
      </div>""",
)


# ────────────────────────────── iOS ──────────────────────────────

IOS = page(
    file="changelog-ios.html",
    title="iOS 版更新日志 · 儿童安全桌面",
    desc="儿童安全桌面 iOS 版（内容版）的更新记录：保留了哪些内容、哪些系统能力做不到、"
         "隐私清单申报了什么，以及上架前还差哪些步骤。",
    h1="iOS 更新<span>日志</span>",
    lead="iOS 版是<b>内容版</b>：能玩、能学、能听，但不替换桌面、不锁机——这是系统限制，不是没做。"
         "当前 1.20 内测，未上架 App Store，官网不提供下载。",
    pills=[
        "1.20 内测",
        "首次提交 2026-11-26",
        "最低 iOS 15.0",
        "iPhone + iPad",
    ],
    sections=[
        art(
            "1.20", "2026-11-26", "内测 · 未上架",
            "把内容侧完整搬过来，把做不到的做成桩",
            ["新增", "内测"],
            [
                "<b>先说定位</b>：Android 版的核心卖点是替换桌面 + 应用白名单 + 使用时长 + 防退出，"
                "这四件事在 iOS 上全部依赖系统不开放的权限。所以 iOS 版落地为内容版，"
                "而不是做一个「看起来能管、其实管不住」的版本。",
                "<b>完整保留</b>：首页 19 个内置入口、30 多款小游戏、听一听、阅读、学习天地、"
                "关爱中心、家长 PIN、意见反馈。离线可用，学习记录只存本机。",
                "<b>听一听能锁屏播</b>：音频走 AVPlayer，声明 <code>UIBackgroundModes=audio</code>，"
                "锁屏与切后台继续放，控制中心能暂停。用途写清楚是「睡前故事与白噪音」，不是保活。",
                "<b>做不到的做成桩</b>：桌面替换、应用白名单、使用时长、检查更新四项在 iOS 上"
                "注册为空实现——界面按「没有可管理的外部应用」呈现空状态，不崩、不卡、不假装成功。"
                "「检查更新」恒为「已是最新」，更新走 App Store（审核指南 2.5.2 不允许下发可执行代码）。",
                "<b>护眼</b>：在 key window 上叠一层暖色遮罩，不拦截触摸；它是叠加层不是系统滤镜，"
                "所以截图不会被染色，孩子也关不掉。",
                "<b>隐私</b>：<code>PrivacyInfo.xcprivacy</code> 申报「反馈内容 + 可选邮箱」两项，"
                "声明不做追踪；全应用无广告、无第三方统计 SDK。外链与提交入口都在家长门之后"
                "（审核指南 1.3 / 5.1.4 对儿童类应用的要求）。",
                "<b>工程</b>：<code>net10.0-ios</code>，Bundle ID <code>cc.siguangblog.kidsafe</code>，"
                "国内与海外共用一个包（iOS 版不带归因 SDK，不存在安卓那边拆两个包的分叉）。",
                "<b>构建</b>：macOS 上 <code>bash Scripts/build-ios.sh sim|device|ipa</code>；"
                "Windows 上只能做编译检查（<code>-p:EnableIosTarget=true</code>），产不出可运行的 .app，"
                "原生链接与资源编译需要 Xcode。",
            ],
            "未上架，所以没有下载入口。中国区上架还需要移动互联网应用程序备案；"
            "在此之前想试用，只能自己用 Mac + Xcode 构建到真机。",
        ),
        box(
            "与 Android 版的差异（家长需要知道）",
            "不是功能缩水，是 iOS 不给这些能力。逐条写清楚，免得家长以为是 bug。",
            [
                "首页「外部应用」区域为空——iOS 无法枚举其他 App，内置入口不受影响。",
                "「家长中心 → 设备守护」里的桌面替换、悬浮窗、电池白名单按钮会提示「仅安卓支持」。",
                "「检查更新」永远是「已是最新」。",
                "听一听支持锁屏播放；护眼是暖色叠加层，不是系统级滤镜。",
                "防退出只能靠系统「引导式访问」由家长手动开启，App 自身无法强制。",
            ],
        ),
        box(
            "上架前还差什么",
            "按顺序做，前一步不完成后面都推不动。",
            [
                "<b>App Store 提交</b>：隐私清单、儿童类审核要求、审核备注模板都已备好，"
                "见 <code>Docs/iOS上架说明.md</code> 第五节。",
                "<b>国内备案</b>：中国区需要移动互联网应用程序备案号；海外区不需要，功能一致。",
                "<b>家长端 iOS</b>：<code>KidsSafeParent</code> 加 <code>net10.0-ios</code> 即可复用共享库，"
                "但要单独 Bundle ID。",
                "<b>屏幕使用时间</b>：FamilyControls + DeviceActivity，需向 Apple 单独申请 entitlement，"
                "审批结果不确定，所以没有排进这一版。",
                "<b>语音输入</b>：<code>SFSpeechRecognizer</code>，麦克风与语音识别两条权限文案，"
                "需在家长门之后再申请。",
                "<b>iPad 分栏</b>：现有布局已按宽度自适应，主要差首页时钟与天气卡片。",
                "<b>归因 SDK</b>：目前一个都没接。以后接 Singular，必须同时改隐私清单、"
                "<code>Info.plist</code> 的 ATT 文案与官网隐私政策，否则会出现「清单与政策不一致」的拒审。",
            ],
        ),
    ],
    tail="""<h3>iOS 版现在能装吗？</h3>
      <p>还不能。未上架 App Store，也没有 TestFlight 邀请。想提前看，只能在 macOS 上用 Xcode 构建到真机。</p>
      <div class="links">
        <a class="primary" href="changelog.html">看 Windows / Android 日志</a>
        <a class="ghost" href="download.html">其他平台下载</a>
        <a class="ghost" href="privacy.html">隐私政策</a>
      </div>""",
)


PAGES = [
    ("changelog-linux.html", LINUX),
    ("changelog-harmony.html", HARMONY),
    ("changelog-ios.html", IOS),
]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="只比对，不写文件")
    a = ap.parse_args()

    changed = 0
    for filename, html in PAGES:
        # 生成时顺手挂上全员统一的折叠导航，省得每次再跑一遍 apply_site_nav
        html, _ = apply_site_nav.patch_text(filename, html)
        target = WEB / filename
        old = target.read_text(encoding="utf-8") if target.exists() else ""
        if old == html:
            print(f"  {filename}: 无变化")
            continue
        changed += 1
        if not a.check:
            target.write_text(html, encoding="utf-8")
        print(f"  {filename}: {'将更新' if a.check else '已写入'}（{len(html):,} 字节）")

    print(f"\n{len(PAGES)} 页，{changed} 页有改动")
    return 0


if __name__ == "__main__":
    sys.exit(main())

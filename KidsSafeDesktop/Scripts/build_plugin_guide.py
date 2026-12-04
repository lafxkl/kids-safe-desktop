# -*- coding: utf-8 -*-
"""把 Docs/插件开发指南.md 转成官网页 Website/plugin-guide.html。

为什么是生成而不是手写 HTML：这份文档是给开发者看的，会随运行时一起改。
手抄一份 HTML 就等于维护两份，改一处忘一处，最后官网写的和代码里跑的对不上。
这里以 Markdown 为唯一数据源，改完文档跑一次即可。

    python Scripts/build_plugin_guide.py
    python Scripts/build_plugin_guide.py --check   # 只比对，不落盘（CI / 部署前用）

生成的页面会顺带调用 apply_site_nav 注入统一导航，单独跑也不会把菜单冲掉。
"""
from __future__ import annotations

import argparse
import html
import re
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import apply_site_nav  # noqa: E402  生成完顺手挂导航

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "Docs" / "插件开发指南.md"
OUT = ROOT / "Website" / "plugin-guide.html"
SITE = "https://kids.siguangblog.cc"
FILE = "plugin-guide.html"

# 页面底部那个「下载示例清单」不指去 Gitee：外部仓库的深链接会撞登录/风控页，
# 而且改一次文件链接就可能失效。这里把随包示例同步一份到 assets/，由本站直接给。
SAMPLE_SRC = ROOT / "Resources" / "Raw" / "plugins" / "xfyun-spark" / "plugin.json"
SAMPLE_OUT = ROOT / "Website" / "assets" / "xfyun-spark.plugin.json"

CSS = """
  :root{
    --purple:#E2603D; --purple-d:#B4552F; --teal:#2FB8CE;
    --ink:#3A2B22; --soft:#7A8290; --bg:#FDF6EC; --card:#fff;
    --grad:linear-gradient(135deg,#F2A03D 0%,#E2603D 100%);
    --line:#EFE1D2;
  }
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:"Microsoft YaHei","PingFang SC","Segoe UI",sans-serif;color:var(--ink);
       background:var(--bg);line-height:1.75;-webkit-font-smoothing:antialiased}
  a{color:var(--purple);text-decoration:none}
  a:hover{text-decoration:underline}
  .wrap{max-width:900px;margin:0 auto;padding:0 22px}

  .hero{padding:52px 0 8px}
  .hero h1{font-size:38px;font-weight:900;letter-spacing:1px}
  .hero h1 span{background:var(--grad);-webkit-background-clip:text;background-clip:text;color:transparent}
  .hero p.lead{margin-top:14px;font-size:17px;color:var(--soft);max-width:700px}
  .hero p.lead b{color:var(--purple)}
  .meta-row{display:flex;gap:10px;flex-wrap:wrap;margin-top:20px}
  .pill{background:#fff;border:1px solid #F6E0C9;border-radius:999px;padding:7px 15px;
        font-size:13.5px;font-weight:700;color:var(--purple-d)}

  /* 目录：12 节铺成两列，长标题自己换行，不做吸顶——文档不长，吸顶反而占地方 */
  .toc{background:#fff;border-radius:20px;padding:24px 26px;margin:26px 0 22px;
       box-shadow:0 10px 28px rgba(176,96,54,.08)}
  .toc h2{font-size:15px;font-weight:800;color:var(--soft);letter-spacing:1px;margin-bottom:14px}
  .toc ol{list-style:none;display:grid;grid-template-columns:1fr 1fr;gap:2px 22px}
  .toc a{display:flex;gap:10px;padding:6px 0;font-size:14.5px;color:var(--ink);line-height:1.5}
  .toc a:hover{color:var(--purple);text-decoration:none}
  .toc a i{font-style:normal;font-weight:800;font-size:12px;color:#C9B39F;
           min-width:20px;padding-top:2px;font-variant-numeric:tabular-nums}

  .doc{background:#fff;border-radius:22px;padding:14px 40px 40px;
       box-shadow:0 12px 34px rgba(176,96,54,.09);margin-bottom:34px}
  .doc > h2{font-size:23px;font-weight:900;line-height:1.4;padding-top:32px;margin-top:26px;
            border-top:1px solid var(--line);scroll-margin-top:78px}
  .doc > h2:first-child{border-top:none;margin-top:0;padding-top:22px}
  .doc > h2 .num{display:inline-block;font-size:13px;font-weight:800;color:#fff;
                 background:var(--grad);border-radius:7px;padding:2px 7px;
                 margin-right:10px;vertical-align:3px;letter-spacing:.5px}
  .doc h3{font-size:17px;font-weight:800;margin:26px 0 8px;color:var(--purple-d)}
  .doc p{margin:12px 0;font-size:15.5px;color:#3E4A54}
  .doc strong{color:var(--ink)}
  .doc ul,.doc ol{margin:12px 0 12px 4px;padding-left:20px;display:grid;gap:7px}
  .doc li{font-size:15.5px;color:#3E4A54}
  .doc ul li::marker{color:#D9A276}
  .doc ol li::marker{color:var(--purple);font-weight:800}
  .doc code{background:#FBF1E6;border-radius:5px;padding:1px 5px;font-size:13.8px;
            font-family:ui-monospace,"SFMono-Regular",Consolas,"Courier New",monospace;
            color:#A9472A;word-break:break-word}

  /* 表格：窄屏不撑破布局，横向滚 */
  .tw{overflow-x:auto;margin:16px 0;border:1px solid var(--line);border-radius:12px}
  .doc table{border-collapse:collapse;width:100%;min-width:480px;font-size:14.5px}
  .doc th,.doc td{padding:10px 14px;text-align:left;border-bottom:1px solid var(--line);
                  vertical-align:top}
  .doc thead th{background:#FDF4E9;font-weight:800;color:var(--purple-d);white-space:nowrap}
  .doc tbody tr:last-child td{border-bottom:none}
  .doc tbody tr:nth-child(even){background:#FFFBF5}
  .doc td code{white-space:nowrap}

  /* 代码块：深色，和图里那一堆 JSON 拉开层次 */
  .code{position:relative;margin:16px 0;border-radius:12px;overflow:hidden;
        background:#2E2620;box-shadow:0 8px 20px rgba(58,43,34,.16)}
  .code .lang{position:absolute;top:0;right:0;font-size:11px;font-weight:800;letter-spacing:.5px;
              color:#C9AE94;background:rgba(255,255,255,.07);padding:4px 10px;border-radius:0 0 0 8px}
  .code pre{padding:16px 18px;overflow-x:auto}
  .code code{background:none;padding:0;color:#F3E6D8;font-size:13.4px;line-height:1.65;
             font-family:ui-monospace,"SFMono-Regular",Consolas,"Courier New",monospace;
             display:block;white-space:pre}
  .code .k{color:#F0B27A}      /* 键名 */
  .code .s{color:#A8D8A0}      /* 字符串 */
  .code .c{color:#8C8078;font-style:italic}  /* 注释 */
  .code .n{color:#E8C07D}      /* 数字 */
  .code .w{color:#7FBFD8}      /* 关键字 */

  .note{background:#FFF8E1;border-left:3px solid #FB8C00;border-radius:0 10px 10px 0;
        padding:12px 16px;margin:16px 0;font-size:15px;color:#6B4E00}

  .path{background:#FBF1E6;border-radius:10px;padding:9px 14px;margin:14px 0;
        font-size:13.5px;color:#8A5A38;font-family:ui-monospace,Consolas,monospace}

  .tail{background:linear-gradient(135deg,#FFF7EC,#FDEBDD);border-radius:24px;padding:30px;
        text-align:center;margin:0 0 60px;box-shadow:0 12px 30px rgba(176,96,54,.1)}
  .tail h3{font-size:20px;margin-bottom:8px}
  .tail p{color:var(--soft);font-size:14.5px;margin-bottom:18px}
  .tail .links{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}
  .tail a{padding:11px 22px;border-radius:22px;font-weight:700;font-size:15px}
  .tail .primary{background:var(--grad);color:#fff;box-shadow:0 8px 20px rgba(214,110,74,.3)}
  .tail .primary:hover{text-decoration:none;filter:brightness(1.03)}
  .tail .ghost{background:#fff;color:var(--purple);border:1px solid #F3D8BF}

  footer{background:#3A2A20;color:#EFE1D0;padding:30px 0;font-size:13.5px;text-align:center}
  footer a{color:#F0C8AC;margin:0 8px}

  @media(max-width:760px){
    .hero{padding:34px 0 4px}
    .hero h1{font-size:27px}
    .hero p.lead{font-size:15.5px}
    .toc{padding:18px;margin:20px 0 16px}
    .toc ol{grid-template-columns:1fr}
    .doc{padding:8px 20px 26px;border-radius:18px}
    .doc > h2{font-size:19px;padding-top:26px}
    .doc h3{font-size:16px}
    .doc p,.doc li{font-size:15px}
    .code code{font-size:12.6px}
    .tail{padding:22px}
  }
"""

LANG_LABEL = {
    "json": "JSON",
    "jsonc": "JSONC · 仅文档",
    "bash": "终端",
    "sh": "终端",
    "csharp": "C#",
    "cs": "C#",
}


def esc(s: str) -> str:
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


# ─────────────────────────── 行内与代码高亮 ───────────────────────────

def inline(s: str) -> str:
    """转义 + `code` / **粗** / [文字](链接)。

    顺序很关键：先把行内代码抽成占位符再处理粗体。反过来的话，
    「粗体里夹代码」的那种写法会被切成几段，星号就留在页面上了。
    """
    s = esc(s)
    codes: list[str] = []

    def stash(m: re.Match) -> str:
        codes.append(m.group(1))
        return f"\x00{len(codes) - 1}\x00"

    s = re.sub(r"`([^`]+)`", stash, s)
    s = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", s)
    s = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", r'<a href="\2">\1</a>', s)
    s = re.sub(r"\x00(\d+)\x00", lambda m: f"<code>{codes[int(m.group(1))]}</code>", s)
    return s


JSON_RE = re.compile(
    r'(?P<c>//[^\n]*)'
    r'|(?P<k>"(?:[^"\\]|\\.)*"(?=\s*:))'
    r'|(?P<s>"(?:[^"\\]|\\.)*")'
    r'|(?P<n>-?\b\d+(?:\.\d+)?\b)'
    r'|(?P<w>\b(?:true|false|null)\b)'
)
BASH_RE = re.compile(r'(?P<c>#[^\n]*)|(?P<s>"[^"]*"|\'[^\']*\')')
CS_RE = re.compile(
    r'(?P<c>//[^\n]*)'
    r'|(?P<s>"(?:[^"\\]|\\.)*")'
    r'|(?P<w>\b(?:public|private|internal|sealed|static|class|async|await|return|new|var|'
    r'string|bool|void|int|Task|CancellationToken|PluginResult|IKidsSafePlugin|'
    r'BuiltinPluginRegistry|true|false|null)\b)'
)


def highlight(code: str, lang: str) -> str:
    """单趟替换。分多趟会二次处理自己插进去的 class="k"，越描越乱。"""
    e = esc(code)
    if lang in ("json", "jsonc"):
        rx, cls = JSON_RE, {"c": "c", "k": "k", "s": "s", "n": "n", "w": "w"}
    elif lang in ("bash", "sh"):
        rx, cls = BASH_RE, {"c": "c", "s": "s"}
    elif lang in ("csharp", "cs"):
        rx, cls = CS_RE, {"c": "c", "s": "s", "w": "w"}
    else:
        return e

    def repl(m: re.Match) -> str:
        kind = m.lastgroup
        return f'<span class="{cls.get(kind, "")}">{m.group(0)}</span>'

    return rx.sub(repl, e)


def code_block(code: str, lang: str) -> str:
    label = LANG_LABEL.get(lang)
    cap = f'<span class="lang">{label}</span>' if label else ""
    return (f'<div class="code">{cap}<pre><code>{highlight(code, lang)}</code></pre></div>')


# ─────────────────────────── 块级解析 ───────────────────────────

CJK_END = re.compile(r"[\u4e00-\u9fff，。、；：？！）」』】]$")
CJK_START = re.compile(r"^[\u4e00-\u9fff（「『【]")
LIST_RE = re.compile(r"^(?:[-*+]\s+(.*)|(\d+)\.\s+(.*))$")
H_RE = re.compile(r"^(#{1,6})\s+(.*)$")
NUM_HEAD = re.compile(r"^([一二三四五六七八九十]+)、(.*)$")


def join_lines(parts: list[str]) -> str:
    """Markdown 里的硬换行只是排版，拼回一段。中文之间不补空格，英文之间补。"""
    out = parts[0].strip()
    for p in parts[1:]:
        p = p.strip()
        if not p:
            continue
        if CJK_END.search(out) or CJK_START.search(p):
            out += p
        else:
            out += " " + p
    return out


def convert(md: str) -> tuple[str, list[tuple[str, str]]]:
    lines = md.split("\n")
    blocks: list[str] = []
    toc: list[tuple[str, str]] = []
    i, n = 0, len(lines)
    seen_h1 = False
    sec = 0

    while i < n:
        raw = lines[i]
        s = raw.strip()

        if not s:
            i += 1
            continue

        # 代码块
        if s.startswith("```"):
            lang = s[3:].strip().lower()
            i += 1
            buf = []
            while i < n and not lines[i].strip().startswith("```"):
                buf.append(lines[i])
                i += 1
            i += 1
            blocks.append(code_block("\n".join(buf), lang))
            continue

        # 分隔线：各节之间已经用标题 + 上边框分开了，多余的横线不画
        if re.fullmatch(r"-{3,}|\*{3,}", s):
            i += 1
            continue

        # 表格
        if s.startswith("|") and i + 1 < n and re.match(r"^\|[\s:|-]+\|$", lines[i + 1].strip()):
            def cells(row: str) -> list[str]:
                return [c.strip() for c in row.strip().strip("|").split("|")]

            head = cells(s)
            i += 2
            body = []
            while i < n and lines[i].strip().startswith("|"):
                body.append(cells(lines[i].strip()))
                i += 1
            th = "".join(f"<th>{inline(c)}</th>" for c in head)
            trs = []
            for row in body:
                row = (row + [""] * len(head))[: len(head)]
                trs.append("<tr>" + "".join(f"<td>{inline(c)}</td>" for c in row) + "</tr>")
            blocks.append(
                '<div class="tw"><table><thead><tr>' + th + "</tr></thead><tbody>"
                + "".join(trs) + "</tbody></table></div>"
            )
            continue

        # 引用块 → 提醒框
        if s.startswith(">"):
            buf = []
            while i < n and lines[i].strip().startswith(">"):
                buf.append(lines[i].strip().lstrip(">").strip())
                i += 1
            blocks.append(f'<div class="note">{inline(join_lines(buf))}</div>')
            continue

        # 标题
        m = H_RE.match(s)
        if m:
            lvl, text = len(m.group(1)), m.group(2).strip()
            if lvl == 1 and not seen_h1:
                seen_h1 = True
                i += 1
                continue
            if lvl == 2:
                plain = text
                m2 = NUM_HEAD.match(text)
                if m2:
                    plain = m2.group(2).strip()
                sec += 1
                sid = f"s{sec}"
                toc.append((sid, plain))
                blocks.append(
                    f'<h2 id="{sid}"><span class="num">{sec:02d}</span>{inline(plain)}</h2>'
                )
            else:
                blocks.append(f"<h3>{inline(text)}</h3>")
            i += 1
            continue

        # 列表
        lm = LIST_RE.match(s)
        if lm:
            ordered = lm.group(2) is not None
            items: list[list[str]] = []
            while i < n:
                cur = lines[i]
                cs = cur.strip()
                if not cs:
                    break
                cm = LIST_RE.match(cs)
                if cm and not cur[:1].isspace():
                    items.append([cm.group(1) or cm.group(3)])
                elif items and cur[:1].isspace():
                    # 缩进的续行属于上一条
                    items[-1].append(cs)
                else:
                    break
                i += 1
            tag = "ol" if ordered else "ul"
            lis = "".join(f"<li>{inline(join_lines(it))}</li>" for it in items)
            blocks.append(f"<{tag}>{lis}</{tag}>")
            continue

        # 段落
        buf = [s]
        i += 1
        while i < n:
            nxt = lines[i]
            ns = nxt.strip()
            if not ns:
                break
            if ns.startswith(("```", "|", ">", "#")) or LIST_RE.match(ns):
                break
            if re.fullmatch(r"-{3,}", ns):
                break
            buf.append(ns)
            i += 1
        text = join_lines(buf)
        if text.startswith("=>"):
            text = "→" + text[2:]
        blocks.append(f"<p>{inline(text)}</p>")

    return "\n\n".join(blocks), toc


# ─────────────────────────── 页面 ───────────────────────────

def build() -> str:
    md = SRC.read_text(encoding="utf-8")
    body, toc = convert(md)
    updated = datetime.fromtimestamp(SRC.stat().st_mtime).strftime("%Y-%m-%d")

    toc_items = "\n".join(
        f'          <li><a href="#{sid}"><i>{idx:02d}</i>{html.escape(title)}</a></li>'
        for idx, (sid, title) in enumerate(toc, 1)
    )
    url = f"{SITE}/{FILE}"
    title = "插件开发指南 · 儿童安全桌面"
    desc = ("给儿童安全桌面写插件：plugin.json 全字段、四种鉴权、模板变量、JSONPath 取值、"
            "流式响应、命令行联调与报错对照，附讯飞星火完整示例。")

    page = f"""<!DOCTYPE html>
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
<meta property="og:type" content="article" />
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
    <h1>插件开发<span>指南</span></h1>
    <p class="lead">给「儿童安全桌面」加能力的方式：<b>一个目录、一份 plugin.json</b>，
      不用编译、不用重新发版，拷到 <code>plugins/</code> 里就能用。</p>
    <div class="meta-row">
      <span class="pill">声明式插件</span>
      <span class="pill">四端通用（含 iOS）</span>
      <span class="pill">命令行即可验证</span>
      <span class="pill">不加载第三方 DLL</span>
      <span class="pill">更新于 {updated}</span>
    </div>
  </div>
</section>

<section class="wrap">
  <div class="toc">
    <h2>本页目录</h2>
    <ol>
{toc_items}
    </ol>
  </div>

  <article class="doc">

{body}

  </article>

  <div class="tail">
    <h3>照着一个能跑的改，比从空白开始快</h3>
    <p>下面这份就是随包示例，改 <code>url</code> 和 <code>response</code> 就能接自己的接口。</p>
    <div class="links">
      <a class="primary" href="assets/xfyun-spark.plugin.json" download="xfyun-spark.plugin.json">下载示例清单</a>
      <a class="ghost" href="https://gitee.com/lafxluc/kids-safe-desktop" target="_blank" rel="noopener">源码仓库</a>
      <a class="ghost" href="download.html">下载部署</a>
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
    return apply_site_nav.patch_text(FILE, page)[0]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="只比对，不写文件")
    a = ap.parse_args()

    if not SRC.exists():
        print(f"找不到源文档：{SRC}")
        return 1

    out = build()
    old = OUT.read_text(encoding="utf-8") if OUT.exists() else ""

    # 示例清单也一起同步：页面上的「下载示例清单」就是这份文件。
    # 走字节读写，别经过文本模式的换行转换——否则 Windows 上会把 LF 改成 CRLF，
    # 副本和原件永远「不一致」。
    sample = SAMPLE_SRC.read_bytes() if SAMPLE_SRC.exists() else None
    old_sample = SAMPLE_OUT.read_bytes() if SAMPLE_OUT.exists() else b""
    sample_stale = sample is not None and sample != old_sample

    page_stale = out != old
    if not page_stale and not sample_stale:
        print("  页面与示例清单都是最新")
        return 0

    if a.check:
        if page_stale:
            print(f"  {OUT.name}: 与 {SRC.name} 不同步，请跑一次生成")
        if sample_stale:
            print(f"  {SAMPLE_OUT.name}: 与随包示例不同步，请跑一次生成")
        return 1

    if page_stale:
        OUT.write_text(out, encoding="utf-8")
        print(f"  {OUT.name}: 已生成（{len(out.encode('utf-8')):,} B）")
    if sample_stale:
        SAMPLE_OUT.write_bytes(sample)
        print(f"  {SAMPLE_OUT.name}: 已同步（{len(sample):,} B）")
    return 0


if __name__ == "__main__":
    sys.exit(main())

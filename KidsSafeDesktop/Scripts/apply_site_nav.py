# -*- coding: utf-8 -*-
"""把官网导航统一换成「可折叠列表」，并挂上共享的 CSS / JS。

为什么要脚本：导航是 11 个页面里各抄一份的 HTML，手改必然漏。
改一次跑一次，保证每页的菜单项、当前页高亮、样式都一致。

用法：
    python Scripts/apply_site_nav.py            # 改所有页面
    python Scripts/apply_site_nav.py --check    # 只检查有没有漏挂，不写文件
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "Website"

CSS_TAG = '<link rel="stylesheet" href="assets/site-nav.css"/>'
JS_TAG = '<script src="assets/site-nav.js" defer></script>'

# 页面文件名 -> 菜单里要高亮的项（None 表示不高亮任何一项）
ACTIVE = {
    "index.html": "index.html",
    "download.html": "download.html",
    "changelog.html": "changelog.html",
    "changelog-linux.html": "changelog-linux.html",
    "changelog-harmony.html": "changelog-harmony.html",
    "changelog-ios.html": "changelog-ios.html",
    "linux.html": "linux.html",
    "linux-help.html": "linux-help.html",
    "comments.html": "comments.html",
    "feedback.html": "feedback.html",
    "care-sources.html": "care-sources.html",
    "opensource.html": "opensource.html",
    "plugin-guide.html": "plugin-guide.html",
    "about.html": "about.html",
}

GROUPS = [
    ("了解产品", [
        ("首页", "index.html"),
        ("功能", "index.html#features"),
        ("界面", "index.html#screens"),
        ("家长守护", "index.html#parent"),
        ("安全", "index.html#safety"),
    ]),
    ("更新日志", [
        ("Windows 与 Android", "changelog.html"),
        ("Linux", "changelog-linux.html"),
        ("鸿蒙 HarmonyOS", "changelog-harmony.html"),
        ("iOS", "changelog-ios.html"),
    ]),
    ("安装与帮助", [
        ("下载部署", "download.html"),
        ("Linux 安装", "linux.html"),
        ("Linux 排障手册", "linux-help.html"),
        ("家长评价", "comments.html"),
        ("反馈与问卷", "feedback.html"),
    ]),
    ("文档与合规", [
        ("权限说明", "permissions.html"),
        ("隐私政策", "privacy.html"),
        ("内容来源", "care-sources.html"),
        ("开源引用", "opensource.html"),
        ("插件开发指南", "plugin-guide.html"),
        ("关于", "about.html"),
        ("Gitee 源码", "https://gitee.com/lafxluc/kids-safe-desktop", True),
        ("GitHub 源码", "https://github.com/lafxkl/kids-safe-desktop", True),
    ]),
]


def nav_html(active: str | None) -> str:
    cols = []
    for title, links in GROUPS:
        items = []
        for link in links:
            text, href = link[0], link[1]
            ext = len(link) > 2 and link[2]
            attrs = [f'href="{href}"']
            if ext:
                attrs.append('class="ext"')
                attrs.append('target="_blank"')
                attrs.append('rel="noopener"')
            if href == active:
                attrs.append('aria-current="page"')
            items.append(f'        <a {" ".join(attrs)}>{text}</a>')
        cols.append(
            '      <div class="menu-group">\n'
            f'        <p class="menu-title">{title}</p>\n'
            + "\n".join(items)
            + "\n      </div>"
        )
    return (
        '<header class="nav" id="siteNav">\n'
        '  <div class="wrap">\n'
        '    <a class="brand" href="index.html"><img src="assets/icon.png" alt="拾光儿童守护图标"/>拾光儿童守护</a>\n'
        '    <details class="navmenu">\n'
        '      <summary class="menu-toggle" aria-label="展开站点导航">\n'
        '        <span class="mt-bars" aria-hidden="true"><i></i><i></i><i></i></span>\n'
        '        <span class="mt-text">菜单</span>\n'
        '      </summary>\n'
        '      <nav class="menu-panel" aria-label="站点导航">\n'
        + "\n".join(cols)
        + "\n      </nav>\n"
        '    </details>\n'
        '    <a class="nav-cta" href="download.html">立即下载</a>\n'
        '  </div>\n'
        '</header>'
    )


HEADER_RE = re.compile(r'<header class="nav"[^>]*>.*?</header>', re.S)


def patch_text(name: str, src: str) -> tuple[str, list[str]]:
    """在文本层面注入导航，返回 (新文本, 说明)。供其它生成脚本复用。"""
    out = src
    notes: list[str] = []

    if HEADER_RE.search(out):
        before = out
        out = HEADER_RE.sub(nav_html(ACTIVE.get(name)), out, count=1)
        # 替换本身不产生 note，会让「加了一个菜单项」这类真改动被报成「已是统一导航」。
        # 这里显式记一笔，部署前看输出就知道这次到底动没动。
        if out != before:
            notes.append("导航已更新")
    elif name in ACTIVE:
        notes.append("没有 <header class=\"nav\">，跳过导航替换")
        return out, notes

    if "assets/site-nav.css" not in out:
        if "</head>" in out:
            out = out.replace("</head>", f"{CSS_TAG}\n</head>", 1)
            notes.append("挂上 site-nav.css")
        else:
            notes.append("缺 </head>，CSS 没挂上")
    if "assets/site-nav.js" not in out:
        if "</body>" in out:
            out = out.replace("</body>", f"{JS_TAG}\n</body>", 1)
            notes.append("挂上 site-nav.js")
        else:
            notes.append("缺 </body>，JS 没挂上")

    return out, notes


def patch(path: Path, check_only: bool) -> list[str]:
    src = path.read_text(encoding="utf-8")
    out, notes = patch_text(path.name, src)
    if out != src and not check_only:
        path.write_text(out, encoding="utf-8")
    return notes


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="只检查，不写文件")
    a = ap.parse_args()

    if not WEB.is_dir():
        print(f"找不到官网目录：{WEB}")
        return 1

    changed = 0
    for name in ACTIVE:
        p = WEB / name
        if not p.exists():
            print(f"  ! 缺页面 {name}")
            continue
        notes = patch(p, a.check)
        if notes:
            changed += 1
            print(f"  {name}: {'; '.join(notes)}")
        elif not a.check:
            print(f"  {name}: 已是统一导航")

    print(f"\n共 {len(ACTIVE)} 页，{changed} 页有改动")
    return 0


if __name__ == "__main__":
    sys.exit(main())

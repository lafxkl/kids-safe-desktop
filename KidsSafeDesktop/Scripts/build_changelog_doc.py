# -*- coding: utf-8 -*-
"""把 KidsSafeServer/Releases.cs 里的发布清单导出成一份完整的更新日志文档。

Releases.cs 是单一数据源（App 内的「更新日志」、官网 changelog.html、
/api/app/changelog 都来自它），这里只做搬运和排版，不新增内容：
改版本请改 Releases.cs，然后重跑本脚本，文档与站点自然一致。

产出：
  Docs/更新日志.md      —— 纯文本版，方便 diff 和贴到别处
  Docs/更新日志.html    —— A4 打印版，给 Word 转换用（@page 已设好页边距）

    python Scripts/build_changelog_doc.py
    python Scripts/build_changelog_doc.py --check   # 只比对，不落盘
"""
from __future__ import annotations

import argparse
import datetime as dt
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT.parent / "KidsSafeServer" / "Releases.cs"
OUT_MD = ROOT / "Docs" / "更新日志.md"
OUT_HTML = ROOT / "Docs" / "更新日志.html"

TAG_ORDER = ["新增", "内容", "优化", "修复", "合规", "布局", "家长端", "重要", "首发"]


# --------------------------------------------------------------------------- 解析

def _strip_cs_string(line: str) -> str | None:
    """从一条 C# 字符串字面量里取内容；不是字符串行返回 None。"""
    s = line.strip()
    if not s.startswith('"'):
        return None
    end = s.rfind('"')
    if end <= 0:
        return None
    raw = s[1:end]
    # Releases.cs 里目前没有用到转义，出现说明脚本该升级了
    if "\\" in raw:
        raise SystemExit(f"暂不支持带转义的字符串，请检查：{s[:60]}")
    return raw


def parse(text: str) -> tuple[list[dict], str, list[tuple[str, str]]]:
    notes: list[dict] = []
    head_re = re.compile(
        r'new\("([^"]+)",\s*(\d+),\s*"([^"]+)",\s*"([^"]+)",\s*\[([^\]]*)\]')
    for m in head_re.finditer(text):
        version, code, date, title, tags = m.groups()
        rest = text[m.end():]
        lines = rest.split("\n")
        bullets: list[str] = []
        seen_open = False
        for line in lines[:400]:
            s = line.strip()
            if not seen_open:
                if s == "[":
                    seen_open = True
                elif s.startswith("[") and s != "[":
                    seen_open = True
                continue
            if s.startswith("])") or s.startswith("]"):
                break
            val = _strip_cs_string(line)
            if val:
                bullets.append(val)
        if not seen_open or not bullets:
            raise SystemExit(f"解析 {version} 的要点失败")
        notes.append({
            "version": version,
            "code": int(code),
            "date": date,
            "title": title,
            "tags": [t.strip().strip('"') for t in tags.split(",") if t.strip()],
            "points": bullets,
        })

    sv = re.search(r'ServerVersion\s*=\s*"([^"]+)"', text)
    server_version = sv.group(1) if sv else "?"

    remarks_block = ""
    rm = re.search(r'<remarks>(.*?)</remarks>', text, re.S)
    if rm:
        remarks_block = rm.group(1)
    server_notes: list[tuple[str, str]] = []
    for line in remarks_block.split("\n"):
        s = line.strip()
        if not s.startswith("///"):
            continue
        body = s[3:].strip()
        mm = re.match(r'^(\d+(?:\.\d+)*)[：:](.+)$', body)
        if mm:
            server_notes.append((mm.group(1), mm.group(2).strip()))
    return notes, server_version, server_notes


# --------------------------------------------------------------------------- 文本

def span(notes: list[dict]) -> str:
    """v1.0 – v1.21 ｜ 22 个版本 ｜ 2026-10-31 → 2026-12-04"""
    oldest, newest = notes[-1], notes[0]

    def cn(d: str) -> str:
        y, m, dd = d.split("-")
        return f"{y} 年 {int(m)} 月 {int(dd)} 日"

    return (f"v{oldest['version']} – v{newest['version']}",
            f"{len(notes)} 个版本",
            f"{cn(oldest['date'])} → {cn(newest['date'])}")


def tag_stats(notes: list[dict]) -> list[tuple[str, int]]:
    cnt: dict[str, int] = {}
    for n in notes:
        for t in n["tags"]:
            cnt[t] = cnt.get(t, 0) + 1
    order = {t: i for i, t in enumerate(TAG_ORDER)}
    return sorted(cnt.items(), key=lambda kv: (-kv[1], order.get(kv[0], 99)))


def point_count(notes: list[dict]) -> int:
    return sum(len(n["points"]) for n in notes)


# --------------------------------------------------------------------------- Markdown

def build_md(notes: list[dict], server_version: str, server_notes: list[tuple[str, str]]) -> str:
    rng, cnt, dates = span(notes)
    out: list[str] = []
    add = out.append

    add("# 思光儿童守护 · 更新日志\n")
    add(f"> {rng}　|　{cnt}　|　{dates}\n")
    add("> 数据源：`KidsSafeServer/Releases.cs`（App 内「更新日志」与官网更新页面的同一份数据），"
        "由 `Scripts/build_changelog_doc.py` 生成，请不要直接改本文件。\n")

    add("## 一、版本总览\n")
    add("| 版本 | 日期 | versionCode | 主题 | 类型 |")
    add("|---|---|---:|---|---|")
    for n in notes:
        add(f"| v{n['version']} | {n['date']} | {n['code']} | {n['title']} | {'、'.join(n['tags'])} |")
    add("")

    add("## 二、各版本详情\n")
    for n in notes:
        add(f"### v{n['version']}　{n['date']}　versionCode {n['code']}\n")
        add(f"**{n['title']}**　`{'`　`'.join(n['tags'])}`\n")
        for p in n["points"]:
            add(f"- {p}")
        add("")

    add("## 三、服务端接口版本\n")
    add("App 版本由客户端决定；服务端另有自己的接口版本，只反映家长端服务程序的能力，"
        "客户端可据此判断某个接口是否可用。\n")
    add(f"当前服务端接口版本：**{server_version}**（下表从 1.3 起有记录，更早的接口没有单独编版本号）\n")
    add("| 接口版本 | 新增 / 变更 |")
    add("|---|---|")
    for v, desc in server_notes:
        add(f"| {v} | {desc} |")
    add("")

    add("## 四、安装与升级\n")
    add("- **可以直接覆盖安装**：versionCode 单调递增，签名未变（自 v1.8 / versionCode 9 起为同一张证书）。")
    add("- **更早的包要先卸载**：versionCode 小于 9 的安装包用的是旧证书，与现在的包签名冲突，"
        "直接覆盖会失败，需要先卸载再安装。")
    add("- **Windows 端**：安装版与免安装版可共存于不同目录，卸载走系统「应用和功能」，不留服务与自启动项。")
    add("")
    add(f"---\n\n共 {len(notes)} 个版本、{point_count(notes)} 条要点。"
        f"本文档生成于 {dt.date.today().isoformat()}。")
    return "\n".join(out) + "\n"


# --------------------------------------------------------------------------- HTML

CSS = """
  @page { size: A4; margin: 18mm 16mm 16mm 16mm; }
  * { box-sizing: border-box; }
  body { font-family: "Songti SC", SimSun, "Microsoft YaHei", serif;
         font-size: 10.5pt; line-height: 1.62; color: #222; margin: 0; }
  h1 { font-family: "SimHei", "Microsoft YaHei", sans-serif; font-size: 20pt;
       text-align: center; margin: 0 0 4pt 0; letter-spacing: 1pt; }
  .sub { text-align: center; font-size: 10pt; color: #555; margin: 0 0 6pt 0; }
  .meta { font-size: 8.8pt; color: #777; text-align: center; margin: 0 0 16pt 0;
          padding-bottom: 10pt; border-bottom: 1pt solid #D8D2C8; }
  h2 { font-family: "SimHei", "Microsoft YaHei", sans-serif; font-size: 13pt;
       color: #8C3A1E; margin: 16pt 0 6pt 0; padding-left: 6pt;
       border-left: 3pt solid #E2603D; }
  h3 { font-family: "SimHei", "Microsoft YaHei", sans-serif; font-size: 11pt;
       margin: 13pt 0 3pt 0; page-break-after: avoid; }
  h3 .d { font-family: inherit; font-size: 9pt; color: #777; font-weight: normal; margin-left: 6pt; }
  h3 .c { font-size: 8.5pt; color: #999; font-weight: normal; margin-left: 6pt; }
  .tl { font-size: 10pt; color: #8C3A1E; margin: 0 0 3pt 0; }
  .tl .tag { font-size: 8pt; color: #6B5748; background: #F3ECE1; border-radius: 3pt;
             padding: 0.6pt 4pt; margin-left: 4pt; }
  ul { margin: 3pt 0 0 0; padding-left: 15pt; }
  li { margin: 2pt 0; text-align: justify; }
  table { width: 100%; border-collapse: collapse; font-size: 9pt; margin: 4pt 0 8pt 0; }
  th, td { border: 0.5pt solid #CFC7BA; padding: 3.5pt 5pt; text-align: left; vertical-align: top; }
  th { background: #F5EFE4; font-family: "SimHei", "Microsoft YaHei", sans-serif; font-weight: 700; }
  td.n { text-align: right; white-space: nowrap; }
  .note { font-size: 9.2pt; color: #555; background: #FBF7F0; border: 0.5pt solid #E8DECB;
          padding: 6pt 8pt; margin: 0 0 10pt 0; }
  .foot { font-size: 8.5pt; color: #888; text-align: right; margin-top: 14pt; }
"""


def esc(s: str) -> str:
    return (s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))


def build_html(notes: list[dict], server_version: str, server_notes: list[tuple[str, str]]) -> str:
    rng, cnt, dates = span(notes)
    o: list[str] = []
    a = o.append

    a('<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">')
    a("<title>思光儿童守护 · 更新日志</title>")
    a(f"<style>{CSS}</style>\n</head>\n<body>")

    a("<h1>思光儿童守护 · 更新日志</h1>")
    a(f'<p class="sub">{rng}　|　{cnt}　|　{dates}</p>')
    a('<p class="meta">数据源 KidsSafeServer/Releases.cs（与 App 内更新日志、官网更新页面同源）'
      '　·　由 Scripts/build_changelog_doc.py 生成</p>')

    # 一、总览
    a("<h2>一、版本总览</h2>")
    a('<table><thead><tr><th style="width:14%">版本</th><th style="width:17%">日期</th>'
      '<th style="width:15%">versionCode</th><th>主题</th><th style="width:18%">类型</th></tr></thead><tbody>')
    for n in notes:
        a(f'<tr><td>v{n["version"]}</td><td>{n["date"]}</td><td class="n">{n["code"]}</td>'
          f'<td>{esc(n["title"])}</td><td>{"、".join(n["tags"])}</td></tr>')
    a("</tbody></table>")

    stats = "　".join(f"{t} {c} 次" for t, c in tag_stats(notes))
    a(f'<p class="note">按类型统计：{stats}。一个版本常同时包含多类改动，故合计大于版本数。</p>')

    # 二、详情
    a("<h2>二、各版本详情</h2>")
    for n in notes:
        a(f'<h3>v{n["version"]}<span class="d">{n["date"]}</span>'
          f'<span class="c">versionCode {n["code"]}</span></h3>')
        tags = "".join(f'<span class="tag">{t}</span>' for t in n["tags"])
        a(f'<p class="tl">{esc(n["title"])}{tags}</p>')
        a("<ul>")
        for p in n["points"]:
            a(f"<li>{esc(p)}</li>")
        a("</ul>")

    # 三、服务端
    a("<h2>三、服务端接口版本</h2>")
    a('<p class="note">App 版本由客户端决定；服务端另有自己的接口版本，只反映家长端服务程序的能力，'
      f'客户端据此判断某个接口是否可用。当前为 <b>{server_version}</b>；'
      '下表从 1.3 起有记录，更早的接口没有单独编版本号。</p>')
    a('<table><thead><tr><th style="width:16%">接口版本</th><th>新增 / 变更</th></tr></thead><tbody>')
    for v, desc in server_notes:
        a(f'<tr><td>{v}</td><td>{esc(desc)}</td></tr>')
    a("</tbody></table>")

    # 四、安装
    a("<h2>四、安装与升级</h2>")
    a("<ul>")
    a("<li><b>可以直接覆盖安装</b>：versionCode 单调递增，签名未变（自 v1.8 / versionCode 9 起为同一张证书）。</li>")
    a("<li><b>更早的包要先卸载</b>：versionCode 小于 9 的安装包用的是旧证书，与现在的包签名冲突，"
      "直接覆盖会失败，需先卸载再安装。</li>")
    a("<li><b>Windows 端</b>：安装版与免安装版可放在不同目录共存，卸载走系统「应用和功能」，"
      "不留服务与自启动项。</li>")
    a("</ul>")
    a(f'<p class="foot">共 {len(notes)} 个版本、{point_count(notes)} 条要点　·　'
      f'{dt.date.today().isoformat()}</p>')
    a("</body></html>")
    return "\n".join(o) + "\n"


# --------------------------------------------------------------------------- main

def main() -> int:
    ap = argparse.ArgumentParser(description="从 Releases.cs 生成更新日志文档")
    ap.add_argument("--check", action="store_true", help="只比对是否与已生成文件一致，不写盘")
    args = ap.parse_args()

    if not SRC.exists():
        print(f"找不到数据源：{SRC}", file=sys.stderr)
        return 2

    notes, server_version, server_notes = parse(SRC.read_text(encoding="utf-8"))
    notes.sort(key=lambda n: n["code"], reverse=True)

    md = build_md(notes, server_version, server_notes)
    html = build_html(notes, server_version, server_notes)

    if args.check:
        bad = 0
        for path, want in ((OUT_MD, md), (OUT_HTML, html)):
            got = path.read_text(encoding="utf-8") if path.exists() else ""
            if got != want:
                print(f"✗ 需要重新生成：{path.relative_to(ROOT)}")
                bad += 1
            else:
                print(f"✓ {path.relative_to(ROOT)}")
        return 1 if bad else 0

    OUT_MD.parent.mkdir(parents=True, exist_ok=True)
    OUT_MD.write_text(md, encoding="utf-8")
    OUT_HTML.write_text(html, encoding="utf-8")
    print(f"✓ {OUT_MD.relative_to(ROOT)}  （{len(md)} 字符）")
    print(f"✓ {OUT_HTML.relative_to(ROOT)}  （{len(html)} 字符）")
    print(f"   {len(notes)} 个版本 / {point_count(notes)} 条要点 / 服务端 {server_version}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

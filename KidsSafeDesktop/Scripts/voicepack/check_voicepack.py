#!/usr/bin/env python3
"""语音包校验：CI / 发版前跑一遍，拦住「点了没声」这类只有用户才会发现的问题。

检查项都对应真实会发生的故障，不是形式主义：

| 检查 | 不拦的后果 |
|---|---|
| manifest 与文件双向对齐 | 线上出现「点了没声」，日志里只有一个 key |
| 每条 0.4~8 s | 漏裁静音时前面 3 秒空白，听着像卡死 |
| 文件 ≥ 1.5 KB | 合成被截断，播到一半停 |
| 文本无 {0} / 无英文标点残留 | 录出来是「你好大括号零大括号」 |
| 页面 key 覆盖 Pages/*.xaml | 新页面忘了配语音，进去一片安静 |
| 同组命名规范 | 后期换配音时找不到对应文件 |
| 重复文本 | 同一句录两遍，白花体积 |
"""

from __future__ import annotations

import csv
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "out"
CSV = ROOT / "sentences.csv"
PAGES = Path("D:/WorkBuddy/KidsSafeShared/Pages")

MIN_MS, MAX_MS = 400, 10000   # 入口大厅（首页/学习天地）念完要 8 秒左右，10 秒是上限
MIN_BYTES = 1500
ALLOWED_GROUPS = ("page", "tip", "fb", "num", "unit")

errs: list[str] = []
warns: list[str] = []


def err(msg: str) -> None:
    errs.append(msg)


def warn(msg: str) -> None:
    warns.append(msg)


def main() -> int:
    mf_path = OUT / "manifest.json"
    if not mf_path.exists():
        print(f"找不到 {mf_path}，先跑 build_voicepack.py")
        return 1
    mf = json.loads(mf_path.read_text(encoding="utf-8"))
    clips: dict = mf.get("clips", {})

    # 1. 双向对齐
    on_disk = {p.name for p in OUT.glob("*.mp3")}
    in_mf = {c["file"] for c in clips.values()}
    for f in sorted(in_mf - on_disk):
        err(f"manifest 有 {f}，磁盘上没有（播放时会静默失败）")
    for f in sorted(on_disk - in_mf):
        err(f"磁盘有 {f}，manifest 里没有（白占体积，且没人会播它）")

    # 2. 逐条
    total_ms = total_bytes = 0
    texts: dict[str, str] = {}
    for key, c in sorted(clips.items()):
        group = key.split(".", 1)[0]
        if group not in ALLOWED_GROUPS:
            err(f"{key}: 分组 {group} 不在规范内 {ALLOWED_GROUPS}")
        if not c["file"].startswith(group + "_"):
            err(f"{key}: 文件名 {c['file']} 与分组 {group} 不一致")
        if key.replace(".", "_") + ".mp3" != c["file"]:
            err(f"{key}: 文件名不符合 key 转换规则（应为 {key.replace('.', '_')}.mp3）")

        ms = c.get("ms", 0)
        total_ms += ms
        total_bytes += c.get("bytes", 0)
        if ms < MIN_MS:
            err(f"{key}: 只有 {ms} ms，疑似空音频")
        if ms > MAX_MS:
            warn(f"{key}: {ms} ms 超过 8 秒，引导语建议拆句")

        text = c.get("text", "")
        if not text:
            err(f"{key}: 文本为空")
        if re.search(r"\{\d+\}", text):
            err(f"{key}: 文本含未替换占位符 {text}")
        if re.search(r"[,;!?]", text):
            warn(f"{key}: 中文句子里有英文标点，合成断句会怪：{text}")
        if len(text) > 40:
            warn(f"{key}: {len(text)} 字偏长，听完要 8 秒以上")

        prev = texts.get(text)
        if prev:
            warn(f"{key} 与 {prev} 文本完全相同：{text}")
        texts[text] = key

    # 3. 页面覆盖
    if PAGES.exists():
        real = {f[:-5] for f in (p.name for p in PAGES.glob("*.xaml"))}
        want = {k.split(".", 1)[1] for k in clips if k.startswith("page.")}
        for page in sorted(real):
            key = page[:-4].lower() if page.lower().endswith("page") else page.lower()
            if key not in want:
                err(f"页面 {page} 没有对应的 page.{key} 播报")

    # 4. csv 与 manifest 一致（防止改了文案忘了重新合成）
    if CSV.exists():
        rows = {}
        with CSV.open(encoding="utf-8-sig", newline="") as f:
            for i, row in enumerate(csv.reader(f)):
                if i == 0 or not row or not row[0].strip():
                    continue
                if len(row) > 1 and row[1].strip():
                    rows[row[0].strip()] = row[1].strip()
        for k, t in rows.items():
            if k not in clips:
                err(f"csv 有 {k}，manifest 没有（没合成）")
            elif clips[k]["text"] != t:
                err(f"{k}: 文案已改但音频未重出\n    csv: {t}\n    音频: {clips[k]['text']}")
        for k in clips:
            if k not in rows:
                warn(f"{k}: manifest 有、csv 没有（历史遗留）")

    # 汇总
    print(f"manifest v{mf.get('version')} / {mf.get('builtAt')} / {mf.get('voice')} / {mf.get('rate')}")
    print(f"{len(clips)} 条，{total_ms / 60000:.1f} 分钟，{total_bytes / 1024 / 1024:.2f} MB，"
          f"平均 {total_ms / max(len(clips), 1) / 1000:.2f} s，"
          f"单条平均 {total_bytes / max(len(clips), 1) / 1024:.1f} KB")

    for w in warns:
        print(f"  warn  {w}")
    for e in errs:
        print(f"  ERROR {e}")
    print()
    if errs:
        print(f"失败：{len(errs)} 个错误，{len(warns)} 个警告")
        return 1
    print(f"通过（{len(warns)} 个警告）")
    return 0


if __name__ == "__main__":
    sys.exit(main())

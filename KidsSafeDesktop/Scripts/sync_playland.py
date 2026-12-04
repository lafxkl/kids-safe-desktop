#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把客户端的游戏资源同步到服务端 wwwroot/playland。

为什么要同步而不是各放一份：网页小游戏的唯一数据源是
`KidsSafeDesktop/Resources/Raw/Playland/`（开发者改的是这里，也是 Linux 版拷贝的来源）。
服务端只是「发货仓」，不能自己长出一份会漂移的副本，所以每次改完游戏都跑一次本脚本。

安装包不再内置这批文件（见 KidsSafeDesktop.csproj 里的 MauiAsset Remove），
客户端改为进入游戏乐园时从 /api/playland/bundle 下载并缓存。

用法：
    python Scripts/sync_playland.py            # 同步 + 生成 manifest.json
    python Scripts/sync_playland.py --check    # 只比较，不写（CI / 发版前用）
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
DESKTOP = HERE.parent                      # KidsSafeDesktop
SRC = DESKTOP / "Resources" / "Raw" / "Playland"
SERVER = DESKTOP.parent / "KidsSafeServer" / "wwwroot" / "playland"

MANIFEST = "manifest.json"
VERSION_LEN = 10


def walk(root: Path) -> list[Path]:
    """按相对路径排序返回所有文件（顺序固定，哈希才稳定）。"""
    files = [p for p in root.rglob("*") if p.is_file() and p.name != MANIFEST]
    return sorted(files, key=lambda p: p.relative_to(root).as_posix())


def digest(root: Path) -> tuple[str, int, int]:
    """返回 (版本号, 文件数, 总字节)。

    版本号 = 所有「相对路径 + 内容」的 sha256 前 10 位。换一个字节就变，
    不需要人工记得给版本号 +1 —— 人工版本号迟早会漏。
    """
    outer = hashlib.sha256()
    count = 0
    total = 0
    for p in walk(root):
        rel = p.relative_to(root).as_posix()
        data = p.read_bytes()
        outer.update(rel.encode("utf-8"))
        outer.update(b"\0")
        outer.update(hashlib.sha256(data).digest())
        count += 1
        total += len(data)
    return outer.hexdigest()[:VERSION_LEN], count, total


def mb(n: int) -> str:
    return f"{n / 1024 / 1024:.2f} MB"


def build_manifest(root: Path) -> dict:
    version, count, total = digest(root)
    return {
        "version": version,
        "builtAt": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        "files": count,
        "bytes": total,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="只比较，不写入")
    args = ap.parse_args()

    if not SRC.is_dir():
        print(f"[X] 源目录不存在：{SRC}")
        return 2

    if not SERVER.parent.is_dir():
        print(f"[X] 服务端目录不存在：{SERVER.parent}")
        return 2

    manifest = build_manifest(SRC)
    version = manifest["version"]

    if args.check:
        if not (SERVER / MANIFEST).exists():
            print(f"[!] 服务端还没有资源：{SERVER}")
            return 1
        remote = json.loads((SERVER / MANIFEST).read_text(encoding="utf-8"))
        if remote.get("version") != version:
            print(f"[!] 版本不一致：客户端 {version} / 服务端 {remote.get('version')}")
            return 1
        # 版本号只覆盖「源目录的清单」，还得确认文件真的都在
        missing = [p for p in walk(SRC) if not (SERVER / p.relative_to(SRC)).exists()]
        if missing:
            print(f"[!] 服务端缺 {len(missing)} 个文件，例如 {missing[0].relative_to(SRC).as_posix()}")
            return 1
        print(f"[OK] 已同步：v{version} · {manifest['files']} 个文件 · {mb(manifest['bytes'])}")
        return 0

    SERVER.mkdir(parents=True, exist_ok=True)

    # 清空旧文件：删了某个游戏后，残留的 HTML 仍会被客户端一起打进包
    for p in SERVER.iterdir():
        if p.name == MANIFEST:
            continue
        if p.is_dir():
            shutil.rmtree(p)
        else:
            p.unlink()

    for p in walk(SRC):
        dest = SERVER / p.relative_to(SRC)
        dest.parent.mkdir(parents=True, exist_ok=True)
        # 字节级复制：文本模式在 Windows 上会偷偷把 LF 换成 CRLF，
        # 页面本身没事，但会让「服务端版本」和「源目录版本」永远对不上。
        dest.write_bytes(p.read_bytes())

    (SERVER / MANIFEST).write_bytes(
        (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    )

    print(f"[OK] 已同步到 {SERVER}")
    print(f"     v{version} · {manifest['files']} 个文件 · {mb(manifest['bytes'])}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

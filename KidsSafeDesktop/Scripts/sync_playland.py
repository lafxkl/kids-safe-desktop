#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把客户端的游戏资源打包为内置 zip，并同步到服务端 wwwroot/playland。

为什么要同步而不是各放一份：网页小游戏的唯一数据源是
`KidsSafeDesktop/Resources/Raw/Playland/`（开发者改的是这里，也是 Linux 版拷贝的来源）。
服务端只是「发货仓」，不能自己长出一份会漂移的副本，所以每次改完游戏都跑一次本脚本。

v1.27 起客户端安装包重新内置这批文件：本脚本会把源目录压成
`KidsSafeDesktop/Resources/Raw/Playland.zip`（单个 MauiAsset，进入游戏时释放到本地，
直接 file:// 打开，不联网下载）。同时仍把同样的文件同步到服务端 /api/playland/bundle，
供 ≤v1.26 的旧客户端按需下载（旧客户端升级完之前不能停）。

用法：
    python Scripts/sync_playland.py            # 生成内置 zip + 同步服务端 + manifest.json
    python Scripts/sync_playland.py --zip-only # 只生成内置 Playland.zip
    python Scripts/sync_playland.py --check    # 只比较，不写（CI / 发版前用）
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
DESKTOP = HERE.parent                      # KidsSafeDesktop
SRC = DESKTOP / "Resources" / "Raw" / "Playland"
ZIP = DESKTOP / "Resources" / "Raw" / "Playland.zip"
ZIP_TOP = "Playland"                       # zip 内部顶层目录（PlaylandAssets.cs 里的 ZipTop）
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


def build_zip(root: Path, dest: Path) -> tuple[int, int]:
    """把源目录压成内置 Playland.zip，返回 (文件数, 字节数)。

    固定时间戳与排序，同样的源文件总得到字节级相同的 zip（避免无意义的 diff）。
    """
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".zip.tmp")
    count = 0
    total = 0
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for p in walk(root):
            rel = p.relative_to(root).as_posix()
            data = p.read_bytes()
            info = zipfile.ZipInfo(f"{ZIP_TOP}/{rel}", date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            zf.writestr(info, data)
            count += 1
            total += len(data)
    tmp.replace(dest)
    return count, total


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="只比较，不写入")
    ap.add_argument("--zip-only", action="store_true", help="只生成内置 Playland.zip，不同步服务端")
    args = ap.parse_args()

    if not SRC.is_dir():
        print(f"[X] 源目录不存在：{SRC}")
        return 2

    if args.zip_only:
        count, total = build_zip(SRC, ZIP)
        print(f"[OK] 已生成内置 {ZIP.name} · {count} 个文件 · {mb(total)} → {ZIP}")
        return 0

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

    # 增量同步，不整目录清空：
    #   · 源目录里已经没有的多余文件要删（删了某个游戏后残留的 HTML 仍会被旧客户端打进包）；
    #   · 内容相同的文件不重写（重复同步不产生无意义改动，也避免整目录批量删除被安全策略拦下）。
    wanted = {p.relative_to(SRC).as_posix(): p for p in walk(SRC)}

    removed = 0
    for p in SERVER.rglob("*"):
        if not p.is_file():
            continue
        if p.parent == SERVER and p.name == MANIFEST:
            continue
        if p.relative_to(SERVER).as_posix() not in wanted:
            p.unlink()
            removed += 1
    # 顺手清掉删文件后留下的空目录（自底向上）
    for d in sorted((d for d in SERVER.rglob("*") if d.is_dir()), key=lambda x: len(x.parts), reverse=True):
        try:
            d.rmdir()
        except OSError:
            pass

    written = 0
    for rel, src in wanted.items():
        dest = SERVER / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        # 字节级复制：文本模式在 Windows 上会偷偷把 LF 换成 CRLF，
        # 页面本身没事，但会让「服务端版本」和「源目录版本」永远对不上。
        data = src.read_bytes()
        if dest.exists() and dest.read_bytes() == data:
            continue
        dest.write_bytes(data)
        written += 1

    # manifest 里的 builtAt 每次都会变：版本没变且文件都在时保留旧 manifest，避免无意义的 diff
    mpath = SERVER / MANIFEST
    manifest_bytes = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    old_version = None
    if mpath.exists():
        try:
            old_version = json.loads(mpath.read_text(encoding="utf-8")).get("version")
        except Exception:
            old_version = None
    if old_version != version or not mpath.exists():
        mpath.write_bytes(manifest_bytes)
    build_zip(SRC, ZIP)

    print(f"[OK] 已同步到 {SERVER}")
    print(f"     v{version} · {manifest['files']} 个文件 · {mb(manifest['bytes'])}"
          + (f"（更新 {written} 个，删除 {removed} 个）" if written or removed else "（无变化）"))
    print(f"[OK] 已生成内置 {ZIP.name} → {ZIP}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

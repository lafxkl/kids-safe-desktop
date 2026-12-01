#!/usr/bin/env python3
"""语音包生产脚本：把 sentences.csv 合成为可离线播放的音频文件 + manifest.json。

设计要点
--------
1. **运行期零 TTS 依赖**。合成只发生在开发机上，产物是普通 mp3 文件；
   用户设备不装语音引擎、不联网也能播。
2. **音源可替换**。--engine edge 走在线神经语音（默认，用于先出声）；
   --engine files 直接用 recordings/ 下的人工录音（后配音时把文件丢进去即可，
   脚本按同名覆盖，文案不变就无需改代码）。
3. **增量构建**。缓存 .build.json 记录每个 key 的文本哈希与参数指纹，
   只重出「文本变了 / 参数变了 / 文件丢了」的条目，改一句不会重跑 200 条。
4. **零第三方解码依赖**。mp3 时长用帧头自解析，不依赖 mutagen / ffmpeg；
   若本机恰好有 ffmpeg，则额外做响度归一与首尾裁静音（可选增强）。

用法
----
    python build_voicepack.py                 # 增量构建全部
    python build_voicepack.py --only page.    # 只重出页面报读
    python build_voicepack.py --force         # 全部重出
    python build_voicepack.py --engine files  # 用人工录音（recordings/）替换
"""

from __future__ import annotations

import argparse
import asyncio
import csv
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
from dataclasses import dataclass
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DEFAULT_CSV = ROOT / "sentences.csv"
DEFAULT_OUT = ROOT / "out"
RECORD_DIR = ROOT / "recordings"
CACHE_NAME = ".build.json"

# ---------------------------------------------------------------------------
# 音频基础：mp3 帧头自解析（edge-tts 输出 CBR，误差 <1%）
# ---------------------------------------------------------------------------

_MPEG2_L3_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0]
_MPEG1_L3_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0]
_MPEG1_RATES = [44100, 48000, 32000]
_MPEG2_RATES = [22050, 24000, 16000]


def mp3_info(path: Path) -> dict:
    """读第一个有效帧头，返回 {kbps, hz, ms}。解析失败时按 48kbps 估算。"""
    size = path.stat().st_size
    try:
        data = path.read_bytes()[:8192]
        i = 0
        if data[:3] == b"ID3":
            tag = int.from_bytes(data[6:10], "big")
            i = 10 + tag
        while i < len(data) - 4:
            if data[i] == 0xFF and (data[i + 1] & 0xE0) == 0xE0:
                b1, b2 = data[i + 1], data[i + 2]
                ver = (b1 >> 3) & 0x03          # 3=MPEG1, 2=MPEG2
                layer = (b1 >> 1) & 0x03        # 1=Layer III
                br_idx = (b2 >> 4) & 0x0F
                sr_idx = (b2 >> 2) & 0x03
                if layer == 1 and 0 < br_idx < 15 and sr_idx < 3:
                    table = _MPEG1_L3_BITRATES if ver == 3 else _MPEG2_L3_BITRATES
                    rates = _MPEG1_RATES if ver == 3 else _MPEG2_RATES
                    kbps, hz = table[br_idx], rates[sr_idx]
                    if kbps:
                        return {"kbps": kbps, "hz": hz, "ms": int(size * 8 / kbps)}
                i += 1
            else:
                i += 1
    except Exception:
        pass
    return {"kbps": 48, "hz": 24000, "ms": int(size * 8 / 48)}


# ---------------------------------------------------------------------------
# 语料
# ---------------------------------------------------------------------------

@dataclass
class Line:
    key: str
    text: str
    file: str
    group: str


def file_name(key: str) -> str:
    """page.gameshub -> page_gameshub.mp3（下划线分段，便于人工在资源管理器里找）"""
    return key.replace(".", "_") + ".mp3"


def load_csv(path: Path) -> list[Line]:
    lines: list[Line] = []
    seen: set[str] = set()
    with path.open(encoding="utf-8-sig", newline="") as f:
        for idx, row in enumerate(csv.reader(f)):
            if not row or not row[0].strip():
                continue
            if idx == 0 and row[0].strip().lower() == "key":
                continue
            key = row[0].strip()
            text = (row[1] if len(row) > 1 else "").strip()
            if not text:
                print(f"  ! 跳过空文本 {key}")
                continue
            if key in seen:
                print(f"  ! 重复 key {key}")
                continue
            seen.add(key)
            group = (row[2] if len(row) > 2 else "").strip() or key.split(".", 1)[0]
            lines.append(Line(key, text, file_name(key), group))
    return lines


# ---------------------------------------------------------------------------
# 合成器
# ---------------------------------------------------------------------------

def fingerprint(text: str, voice: str, rate: str, engine: str) -> str:
    raw = f"{engine}|{voice}|{rate}|{text}".encode()
    return hashlib.sha1(raw).hexdigest()[:16]


async def synth_edge(text: str, dest: Path, voice: str, rate: str) -> None:
    import edge_tts
    last: Exception | None = None
    for attempt in range(3):
        try:
            await edge_tts.Communicate(text, voice, rate=rate).save(str(dest))
            if dest.exists() and dest.stat().st_size > 1500:
                return
            last = RuntimeError(f"产物过小 {dest.stat().st_size if dest.exists() else 0} B")
        except Exception as ex:                      # 网络抖动很常见，退避重试
            last = ex
        await asyncio.sleep(1.2 * (attempt + 1))
    raise RuntimeError(f"合成失败：{last}")


def synth_files(line: Line, dest: Path) -> None:
    src = RECORD_DIR / line.file
    if not src.exists():
        raise RuntimeError(f"缺少人工录音 {src}")
    shutil.copyfile(src, dest)


def postprocess(path: Path) -> str | None:
    """可选的响度归一 + 首尾裁静音（需要 ffmpeg）。返回 None 表示跳过。"""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        return None
    tmp = path.with_suffix(".norm.mp3")
    try:
        subprocess.run(
            [ffmpeg, "-y", "-loglevel", "error", "-i", str(path),
             "-af", "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.02,"
                    "areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05,areverse,"
                    "loudnorm=I=-16:TP=-1.5:LRA=11",
             "-c:a", "libmp3lame", "-b:a", "48k", "-ar", "24000", "-ac", "1", str(tmp)],
            check=True, timeout=60)
        if tmp.exists() and tmp.stat().st_size > 1500:
            tmp.replace(path)
            return "ffmpeg"
    except Exception as ex:
        print(f"    ! ffmpeg 后处理失败，保留原始音频：{ex}")
    finally:
        tmp.unlink(missing_ok=True)
    return None


# ---------------------------------------------------------------------------
# 主流程
# ---------------------------------------------------------------------------

async def run(args) -> int:
    lines = load_csv(Path(args.csv))
    if args.keys:
        wanted = {k.strip() for k in Path(args.keys).read_text(encoding="utf-8").splitlines()
                  if k.strip() and not k.strip().startswith("#")}
        lines = [l for l in lines if l.key in wanted]
        missing = wanted - {l.key for l in lines}
        if missing:
            print(f"  ! 名单里的 key 不存在：{sorted(missing)[:5]}")
    if args.only:
        prefixes = tuple(p.strip() for p in args.only.split(",") if p.strip())
        lines = [l for l in lines if l.key.startswith(prefixes)]
    if args.limit:
        lines = lines[: args.limit]
    if not lines:
        print("没有匹配的语料")
        return 1

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    cache_path = out / CACHE_NAME
    cache: dict = {}
    if cache_path.exists() and not args.force:
        try:
            cache = json.loads(cache_path.read_text(encoding="utf-8"))
        except Exception:
            cache = {}

    print(f"语料 {len(lines)} 条 → {out}")
    print(f"音源 {args.engine} / {args.voice} / {args.rate}")

    todo: list[Line] = []
    for l in lines:
        fp = fingerprint(l.text, args.voice, args.rate, args.engine)
        hit = cache.get(l.key)
        if hit and hit.get("fp") == fp and (out / l.file).exists():
            continue
        todo.append(l)

    if not todo:
        print("全部命中缓存，无需合成")
    else:
        print(f"需合成 {len(todo)} 条，并发 {args.concurrency}")

    sem = asyncio.Semaphore(args.concurrency)
    done = 0
    failed: list[tuple[str, str]] = []
    t0 = time.time()

    async def one(l: Line) -> None:
        nonlocal done
        async with sem:
            tmp = out / (l.file + ".part")
            try:
                if args.engine == "files":
                    await asyncio.to_thread(synth_files, l, tmp)
                else:
                    await synth_edge(l.text, tmp, args.voice, args.rate)
                tmp.replace(out / l.file)
                cache[l.key] = {"fp": fingerprint(l.text, args.voice, args.rate, args.engine),
                                "text": l.text}
                done += 1
                if done % 10 == 0 or done == len(todo):
                    print(f"  {done}/{len(todo)}  {time.time() - t0:.0f}s")
            except Exception as ex:
                failed.append((l.key, str(ex)))
                tmp.unlink(missing_ok=True)

    await asyncio.gather(*(one(l) for l in todo))

    if args.postprocess:
        have = [l for l in lines if (out / l.file).exists()]
        print(f"后处理 {len(have)} 条（ffmpeg 可用时归一响度）")
        for l in have:
            postprocess(out / l.file)

    # manifest
    clips = {}
    total_ms = total_bytes = 0
    for l in lines:
        p = out / l.file
        if not p.exists():
            continue
        info = mp3_info(p)
        size = p.stat().st_size
        clips[l.key] = {
            "file": l.file,
            "text": l.text,
            "group": l.group,
            "ms": info["ms"],
            "hz": info["hz"],
            "kbps": info["kbps"],
            "bytes": size,
            "sha": hashlib.sha1(p.read_bytes()).hexdigest()[:12],
        }
        total_ms += info["ms"]
        total_bytes += size

    old_version = 0
    mf_path = out / "manifest.json"
    if mf_path.exists() and not args.fixed_version:
        try:
            old_version = int(json.loads(mf_path.read_text(encoding="utf-8")).get("version", 0))
        except Exception:
            old_version = 0

    manifest = {
        "version": args.fixed_version if args.fixed_version is not None else old_version + 1,
        "builtAt": date.today().isoformat(),
        "voice": args.voice,
        "rate": args.rate,
        "engine": args.engine,
        "format": "mp3",
        "sampleRate": 24000,
        "clips": clips,
    }
    mf_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    cache_path.write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf-8")

    # 清掉不在语料里的历史文件（改 key 后不留垃圾）
    keep = {l.file for l in lines} | {"manifest.json", CACHE_NAME}
    orphans = [p for p in out.iterdir() if p.is_file() and p.name not in keep]
    for p in orphans:
        p.unlink()
    if orphans:
        print(f"清理无用文件 {len(orphans)} 个")

    print()
    print(f"manifest v{manifest['version']}：{len(clips)} 条，"
          f"{total_ms / 60000:.1f} 分钟，{total_bytes / 1024 / 1024:.2f} MB，"
          f"平均 {total_ms / max(len(clips), 1) / 1000:.2f} s")
    if failed:
        print(f"失败 {len(failed)} 条：")
        for k, e in failed[:10]:
            print(f"  {k}: {e}")
        return 2
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="生成语音包（mp3 + manifest.json）")
    ap.add_argument("--csv", default=str(DEFAULT_CSV))
    ap.add_argument("--out", default=str(DEFAULT_OUT))
    ap.add_argument("--engine", choices=["edge", "files"], default="edge")
    ap.add_argument("--voice", default="zh-CN-XiaoxiaoNeural")
    ap.add_argument("--rate", default="-10%", help="语速，比正常慢一点更适合引导")
    ap.add_argument("--concurrency", type=int, default=4)
    ap.add_argument("--only", default="", help="按 key 前缀过滤，逗号分隔")
    ap.add_argument("--keys", default="", help="只出这个文件里列出的 key（一行一个），用于内置冷启动包")
    ap.add_argument("--version", dest="fixed_version", type=int, default=None,
                    help="固定版本号（内置包用 0：服务端一有全量包就会覆盖它）")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--force", action="store_true", help="忽略缓存全部重出")
    ap.add_argument("--no-postprocess", dest="postprocess", action="store_false")
    args = ap.parse_args()
    return asyncio.run(run(args))


if __name__ == "__main__":
    sys.exit(main())

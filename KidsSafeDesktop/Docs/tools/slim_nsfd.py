#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 Nsfd.zip 里的语音从 wav 转成 mp3，安装包直接小 40 MB。

为什么值得做
------------
这个包里 45.8 MB 有 43.6 MB 是 180 个 wav。它们不是音乐，是朗读的指导语和
单字 / 音节刺激，44100 Hz 立体声 16 bit——按 CD 规格存的说话声。

实测（导言1.wav，35.2 秒）：

    原始 wav  5.93 MB
    64 kbps   0.27 MB    ← 22 倍

单声道 64 kbps 对语音清晰度绰绰有余（普通电话是 64 kbps 以内），
而立体声对「听一段指导语」没有任何意义：两只耳朵听到的是同一段话。

所以这里做三件事，不改变任何交互：
  1. wav → mp3（64 kbps，立体声先混成单声道）
  2. 文本文件里的 ".wav" 引用改成 ".mp3"
  3. 重新打包，目录结构、文件名（除扩展名）全部保持原样

file:// 下 WebView 播 mp3 与 wav 没有区别，仍然是完全离线。

运行：
    python Docs/tools/slim_nsfd.py            # 就地压缩 Nsfd.zip
    python Docs/tools/slim_nsfd.py --check    # 只报告能省多少，不写文件
"""
from __future__ import annotations

import argparse
import array
import io
import os
import shutil
import sys
import wave
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ZIP = os.path.join(ROOT, "Resources", "Raw", "Nsfd.zip")

BITRATE = 64          # kbps，单声道。语音够用；音乐不能用这个值
TEXT_EXT = (".js", ".html", ".css", ".json")


def transcode_wav(data: bytes, bitrate: int = BITRATE) -> bytes:
    """wav 字节 → mp3 字节。立体声先混成单声道。"""
    import lameenc

    with wave.open(io.BytesIO(data)) as w:
        channels, width, rate = w.getnchannels(), w.getsampwidth(), w.getframerate()
        raw = w.readframes(w.getnframes())

    if width != 2:
        raise ValueError(f"只处理 16 bit PCM，遇到 {width * 8} bit")

    if channels == 2:
        samples = array.array("h")
        samples.frombytes(raw)
        # 取两声道均值。语音左右基本同相，直接相加会削顶，必须除 2
        mono = array.array("h", [(samples[i] + samples[i + 1]) // 2
                                 for i in range(0, len(samples), 2)])
        raw = mono.tobytes()
        channels = 1

    enc = lameenc.Encoder()
    enc.set_bit_rate(bitrate)
    enc.set_in_sample_rate(rate)
    enc.set_channels(channels)
    enc.set_quality(2)          # 2 = 高质量，语音编码耗时仍在毫秒级
    return enc.encode(raw) + enc.flush()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="只统计，不写文件")
    ap.add_argument("--bitrate", type=int, default=BITRATE, help="mp3 码率 kbps，默认 64")
    args = ap.parse_args()

    if not os.path.exists(ZIP):
        print(f"找不到 {ZIP}")
        return 1

    with zipfile.ZipFile(ZIP) as src:
        entries = [(i, src.read(i.filename)) for i in src.infolist() if not i.is_dir()]

    before = sum(len(d) for _, d in entries)
    wavs = [(i, d) for i, d in entries if i.filename.lower().endswith(".wav")]
    print(f"当前：{len(entries)} 个文件，{before / 1048576:.1f} MB，其中 wav {len(wavs)} 个")

    if args.check:
        # 抽样估算：转码比值在 1/18 ~ 1/24 之间，取 1/20
        est = before - sum(len(d) for _, d in wavs) + sum(len(d) for _, d in wavs) / 20
        print(f"预估压缩后：约 {est / 1048576:.1f} MB（省 {(before - est) / 1048576:.1f} MB）")
        return 0

    if os.path.exists(ZIP.replace(".zip", ".wav.bak")):
        print("备份已存在，说明上一步没做完，请先处理：" + ZIP.replace(".zip", ".wav.bak"))
        return 1

    tmp = ZIP + ".tmp"
    converted = 0
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as dst:
        for info, data in entries:
            name = info.filename

            if name.lower().endswith(".wav"):
                try:
                    mp3 = transcode_wav(data, args.bitrate)
                except Exception as ex:
                    print(f"  !! 转码失败，原样保留：{name}（{ex}）")
                    dst.writestr(name, data)
                    continue
                dst.writestr(name[:-4] + ".mp3", mp3)
                converted += 1

            elif name.lower().endswith(TEXT_EXT):
                text = data.decode("utf-8", "surrogateescape")
                dst.writestr(name, text.replace(".wav", ".mp3").encode("utf-8", "surrogateescape"))

            else:
                dst.writestr(name, data)

    shutil.copy2(ZIP, ZIP.replace(".zip", ".wav.bak"))
    os.replace(tmp, ZIP)

    after = os.path.getsize(ZIP)
    print(f"完成：转码 {converted} 条，{before / 1048576:.1f} MB → {after / 1048576:.1f} MB"
          f"（省 {(before - after) / 1048576:.1f} MB）")
    print(f"原包保留在 {os.path.basename(ZIP.replace('.zip', '.wav.bak'))}，确认无问题后可删除")
    return 0


if __name__ == "__main__":
    sys.exit(main())

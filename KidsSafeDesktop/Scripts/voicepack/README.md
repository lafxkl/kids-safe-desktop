# 语音包生产工具

给「全程语音提示」（视障辅助）生成音频素材。**运行期不装任何语音引擎**——
合成只发生在这台开发机上，产物是普通 mp3 文件，用户设备离线可播。

```
sentences.csv          ← 文案唯一真源（改文案只改这里）
build_voicepack.py     ← 合成 + 转码 + 写 manifest
check_voicepack.py     ← 校验（CI / 发版前跑）
bootstrap.txt          ← 内置冷启动包的 key 名单
out/                   ← 全量包产物（manifest.json + *.mp3）
```

## 一次性准备

```bash
python -m pip install edge-tts
```

`edge-tts` 只是「录音棚的替代品」。它不在客户端、不在服务器运行，
所以「用合成音」不等于「用户设备依赖 TTS」。

## 日常改文案

```bash
# 1. 改 sentences.csv 里的一行
# 2. 增量重出（只重跑文本变了的条目，改一句约 3 秒）
python build_voicepack.py

# 3. 校验
python check_voicepack.py

# 4. 同步到服务端
cp out/*.mp3 out/manifest.json ../../KidsSafeServer/wwwroot/voicepack/
```

`version` 会自动 +1，客户端下次联网时发现版本不同，只下改动的那几条。

## 内置冷启动包

全量包在服务端（约 4.5 MB），但「第一次开机、还没连网」的那一刻也必须有声。
`bootstrap.txt` 里的 28 条会打进安装包（约 730 KB）：

```bash
python build_voicepack.py --keys bootstrap.txt \
       --out ../../Resources/Raw/voiceguide --version 0
```

`--version 0` 是故意的：服务端一有全量包（version ≥ 1），客户端就会把它补齐覆盖。

## 换成真人配音

1. 把录音按 `key -> 文件名` 放好（`page.home` → `page_home.mp3`），丢进 `recordings/`；
2. `python build_voicepack.py --engine files`；
3. `recordings/` 里没有的条目会报错——这正是想要的：**缺哪句一眼看到**，不会悄悄退回机器音。

也可以只换一部分：`--keys` 指定要换的 key 即可。

## 音源与参数

| 项 | 值 | 说明 |
|---|---|---|
| 音色 | `zh-CN-XiaoxiaoNeural` | 女声，温和，适合儿童引导 |
| 语速 | `-10%` | 比正常慢一点；视障儿童需要更清楚的断句 |
| 格式 | mp3 24 kHz 单声道 ~48 kbps | Android / Windows / Qt 三端都原生支持，不需要额外解码器 |
| 单条时长 | 0.4~10 s | 超过 10 秒的引导语建议拆句（入口大厅允许到 8 秒） |

改音色/语速会改变**所有**条目的指纹，`--force` 才会全部重出（否则会认为「参数变了但文本没变」而跳过——
实际不会，指纹里含参数，参数一变指纹就变，自然全部重出）。

## 校验拦什么

`check_voicepack.py` 的每一项都对应真实会发生的故障：

| 检查 | 不拦的后果 |
|---|---|
| manifest ↔ 文件双向对齐 | 线上「点了没声」，日志里只有一个 key |
| 时长 0.4~10 s | 漏裁静音时前面 3 秒空白，听着像卡死 |
| 文件 ≥ 1.5 KB | 合成被截断，播到一半停 |
| 文案无 `{0}` 占位符 | 录出来是「你好大括号零大括号」 |
| 页面 key 覆盖 `Pages/*.xaml` | 新页面忘了配语音，进去一片安静 |
| 命名规范 `page_` / `tip_` / `fb_` | 换配音时找不到对应文件 |
| 文案改了但音频没重出 | 听见的和写的不一致（最难发现的一类） |

## 命名规则

`key` 用点号分组，文件名把点换成下划线：

```
page.gameshub   → page_gameshub.mp3    页面报读（类名去掉 Page 后小写）
tip.tap_again   → tip_tap_again.mp3    操作提示
fb.time_up      → fb_time_up.mp3       反馈与错误
num.15          → num_15.mp3           数字片段（拼分数、时长用）
unit.and        → unit_and.mp3         量词
```

页面 key 必须与 `Pages/*.xaml` 的类名一致（`GamesHubPage` → `page.gameshub`），
因为客户端是按类型名自动推导的——加新页面时补一行 csv 就自动生效，不用改代码。

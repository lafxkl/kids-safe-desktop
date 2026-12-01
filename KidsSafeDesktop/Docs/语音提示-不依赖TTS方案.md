# 语音提示：不依赖 TTS 的落地方案

> 适用范围：儿童桌面「全程语音提示」无障碍模式（面向视障儿童）
> 状态：**已实施**（2026-12-01）。四条决策与最终实现见 `语音提示-实现说明.md`
> 结论先说：**把提示语做成随包发布的音频素材，运行期只播文件，完全不碰 TTS 引擎。**
> 与初版的一处不同：语音包最终放**服务端**（客户端按需自动下载），另配 28 条内置包保证开机有声。

---

## 一、为什么要把 TTS 拿掉

现在的语音走 `Microsoft.Maui.Media.TextToSpeech`（封装在 `Helpers/Tts.cs`），它在三种真实场景里会失效，
而视障用户恰好在这三种场景里最需要声音：

| 场景 | 现象 | 现在的表现 |
|---|---|---|
| Android 设备没有中文语音包（大量国产 ROM、精简包、部分平板） | `GetLocalesAsync` 返回 0 条或没有 zh | `Tts.SpeakAsync` 静默失败，只在 `LastError` 里留一行 |
| Linux / deepin 没装 speech-dispatcher 或输出模块是 dummy | `spd-say` 在，但不出声 | 按钮置灰，功能等于不存在 |
| Windows 没装中文语音（精简系统、Server 版） | 只能读英文，中文念不出来 | 回退到默认语音，读成乱码音节 |

TTS 还有一个隐性成本：**语气不可控**。同一句话在 MIUI、ColorOS、Windows 上音色、语速、断句全不一样，
而面向视障儿童的引导语需要**稳定、慢、断句清楚**。预录音频一次录好，所有设备听起来完全一致。

---

## 二、四条可选路线

| 方案 | 原理 | 运行期依赖 | 包体 | 覆盖能力 | 工程量 | 主要风险 |
|---|---|---|---|---|---|---|
| **A. 预录音频包**（推荐） | 提示语离线做成音频文件随包发布，按 key 播放 | 无 | +2~3 MB | 固定语料全覆盖，动态内容靠片段拼接 | 中 | 语料要先定稿；拼接处可能不自然 |
| **B. 服务端下发语音包** | 音频放服务器，按版本增量下载 | 网络 | 0（初次下载 ~2 MB） | 同 A，且可热更新 | 中高 | 首次无网即哑；自建服务器的家庭要单独配 |
| **C. 音效语言（earcon）** | 不讲话，用不同音高/节奏表示「进入 / 返回 / 选中 / 错误」 | 无 | <50 KB（可纯合成） | 只能表达状态，不能表达内容 | 低 | 对全盲儿童信息量不足，只能当辅助 |
| **D. 系统读屏 + 语义属性** | 补齐 `SemanticProperties`，交给 TalkBack / Narrator 读 | 用户需自己开读屏 | 0 | 全站，且系统级 | 中（93 个页面逐个补） | 依赖用户会开读屏；国产 ROM 的读屏质量参差 |

**推荐组合：A 为主 + C 兜底 + D 补位，B 作为二期可选。**

- A 保证「不装任何东西也有声音」，这是本需求的核心；
- C 用于 A 也失效时（比如解包失败）至少还能表达「进 / 退 / 错」；
- D 是长期正确的事：语义属性补齐后，用 TalkBack 的孩子体验立刻对齐主流 App，而且不占包体；
- B 解决「发版后才发现某句话读着别扭」的问题，但一期不做，避免把「能不能出声」绑到网络上。

---

## 三、方案 A 的详细设计

### 3.1 分句策略：整句为主，片段只用于可变部分

语料分两类，**不要混着拼**：

| 类型 | 例子 | 处理 |
|---|---|---|
| **固定整句**（占 90%） | 「进入游戏乐园。这里有三排游戏，双击选中，再点一次进入。」 | 一句一个文件，整句录制，断句和语气最自然 |
| **可变槽位** | 「你好，**小明**」「这一关得了 **8** 分」 | 模板句录音 + 名词片段拼接；片段单独录，同一录音环境、同一语速 |

拼接规则（决定听感）：

- 片段前后统一留 **80 ms** 静音，拼接时做 **30 ms 交叉淡化**，避免「咔」声；
- 片段语速与模板句一致（录制时统一 4.2~4.6 字/秒，比正常播报慢约 15%）；
- 数字读法沿用现有 `Helpers/ChineseNumber.cs` 的规则（`1005` 读「一千零五」而不是「一零零五」），
  避免出现「一百零五减八」被读成「一零零五减八」这种低级错误；
- 拼接超过 3 段就退化成 TTS（如果可用）或直接省略该细节，**不硬拼**——四段以上的拼接听感会崩。

### 3.2 首批语料清单（估算 371 条 ≈ 10 分钟净时长）

| 组 | 条数 | 内容 | 平均时长 |
|---|---|---|---|
| 页面报读 | 91 | 每页一句：「进入 X。」+ 一句操作提示 | 2.0 s |
| 操作提示 | 60 | 「再点一次进入」「向左滑是返回」「这里是列表，上下滑选择」 | 2.4 s |
| 名词片段 | 180 | 昵称、分数、时间、高频游戏/故事/课本名 | 1.2 s |
| 反馈与错误 | 40 | 「时间到了，休息一下」「网络没连上，先用本地的」「已返回首页」 | 1.6 s |

**91 条页面报读是现成的**：`Pages/*.xaml` 里 93 个页面已有 91 个写了中文 `Title`（见附录 A），
直接导出就是录音稿，不需要再起一套命名。

### 3.3 音频规范

| 项 | 值 | 理由 |
|---|---|---|
| 声道 / 采样率 | 单声道 44.1 kHz | 语音不需要立体声，省一半体积 |
| 编码 | AAC-LC 32 kbps（`.m4a`） | Android `MediaPlayer` 与 Windows `Windows.Media.Playback.MediaPlayer` 都原生支持，无需额外解码器 |
| Linux 包 | 同内容 `.opus`（Ogg，24 kbps） | Qt6 的 ffmpeg/gstreamer 后端对 Opus 支持最稳；两套文件由同一份母版转码 |
| 响度 | −16 LUFS，峰值 ≤ −1 dBTP | 与系统提示音接近，不会在深夜吓人，也不会被音乐盖住 |
| 首尾静音 | ≤ 120 ms | 太长会让「点一下就出声」变成「点完等一下」 |
| 单条时长 | 0.4~8 s | 超 8 s 的引导语要拆句 |

按 AAC 32 kbps 估算，371 条 ≈ **2.4 MB**（不含 Linux 的 opus 副本，约 +1.2 MB）。
作为对比：现在 `Resources/Raw/Audio` 里 11 个 WAV 就占了 9.8 MB——**用 WAV 存语音包是不可行的**，
这也是必须先定编码的原因。

### 3.4 目录与清单

```
Resources/Raw/VoiceGuide/
├── manifest.json
├── page_home.m4a            # 页面报读：page_<page 键名>
├── page_gameshub.m4a
├── tip_double_tap.m4a       # 操作提示：tip_<语义名>
├── slot_nickname_xiaoming.m4a
├── fb_time_up.m4a           # 反馈：fb_<语义名>
└── ...
```

`manifest.json` 只做三件事：把语义 key 映射到文件名、记录版本、记录每条的字幕文本（给「视觉兜底」和自动化校验用）：

```json
{
  "version": 3,
  "builtAt": "2026-12-01",
  "voice": "女声·普通话·4.4字/秒",
  "clips": {
    "page.home":        { "file": "page_home.m4a",        "text": "儿童桌面。这里是你的首页，下面有三排入口。", "ms": 2140 },
    "page.gameshub":    { "file": "page_gameshub.m4a",    "text": "游戏乐园。这里有三排游戏，双击选中，再点一次进入。", "ms": 2680 },
    "tip.double_tap":   { "file": "tip_double_tap.m4a",   "text": "再点一次，就进去了。", "ms": 1180 },
    "fb.returned_home": { "file": "fb_returned_home.m4a", "text": "已回到儿童桌面。", "ms": 1320 }
  }
}
```

**约定**：`clips` 里没有的 key 一律视为「该句不读」，而不是读一句「未知」。宁可少说一句，
也不要让视障孩子听到「未找到语音」这种面向开发者的提示。

### 3.5 播放引擎

新增一个服务，**不要复用现有的两个**：

- `ISoundService` 是合成音调（`PlayClick/PlayCorrect`），没有文件播放能力；
- `IAudioPlayerService` 是「听一听」的单实例播放器，被故事、音乐共用，
  拿它播提示音会把孩子正在听的儿歌 Stop 掉。

```csharp
/// 语音引导播放器：只播 VoiceGuide 包里的短音频，与故事/音乐互不干扰。
public interface IVoicePlayer
{
    bool Ready { get; }
    Task<bool> PrepareAsync();                       // 加载 manifest、必要时解包到 cache
    Task PlayAsync(string key);                      // 单条，已在播则排队
    void Stop();                                     // 页面切换 / 退出时立刻静音
    event EventHandler? QueueDrained;
}
```

关键行为（这几条决定「用起来像不像读屏」）：

1. **页面切换立刻打断**：正在念「进入游戏乐园，这里有…」时孩子已经退回首页，
   就不要再念完。`Stop()` 绑在导航 `Pushed` / `Popped` 上。
2. **错误与时间提醒优先级最高**：不进队列，直接抢断当前语句（「时间到了」晚 2 秒说等于没说）。
3. **同一句 1.5 s 内不重复读**：防止连点导致「再点一次进入」刷屏。
4. **与故事朗读互斥**：故事页正在用 TTS 读故事时，引导语只播「短提示」，
   页面报读改为轻音效——否则两条声音叠在一起，孩子一个字都听不清。
5. **解包成本只付一次**：Android 的 `OpenAppPackageFileAsync` 拿到的是 APK 内压缩流，
   `MediaPlayer` 不能直接播，必须首次解到 `CacheDir/voiceguide/`（约 2.4 MB，一次性）；
   Windows 的 `Resources/Raw` 在安装目录下是真实文件，直接播路径即可。
   解包失败 → 走第 3.6 的降级链，**不能抛异常把首页拖崩**。

`Helpers/VoiceGuide.cs` 作为对外的门面（沿用现有 `Tts` 的静态风格，页面侧只有一行）：

```csharp
// 页面进入（导航 Pushed 里统一调用，页面自己不用写）
await VoiceGuide.AnnouncePageAsync(pageKey: "gameshub", fallbackText: "游戏乐园");

// 播一条提示
await VoiceGuide.SayAsync("tip.double_tap");

// 家长后台总开关
VoiceGuide.Enabled = settings.VoiceGuideEnabled;
```

### 3.6 降级链（这是「不依赖 TTS」的关键，也是必须写清楚的）

```
① 音频包里有这句 → 播音频（99% 的情况走这里）
② 没有 → 设备 TTS 可用 → 用 TTS 念 manifest 里的 text（不用现编文案）
③ TTS 也不可用 → 播 earcon（短音效表示「进入/返回/错误」）+ 屏幕上的大字提示
④ 连音效都失败 → 静默，但保证界面上的文字提示照常显示，不弹任何技术性错误
```

每一级都写日志（`[voice] 命中音频 / 回退 TTS / 回退音效`），家长在「诊断日志」页能查到，
不用靠猜「为什么没声音」。

---

## 四、方案 C（earcon）怎么做，不单独做成一件事

三个音就够用，全部用现有 `ISoundService.PlayNotes` 合成，**零素材**：

| 事件 | 音型 | 含义 |
|---|---|---|
| 进入页面 | 上行三音（C5-E5-G5，各 90 ms） | 「换地方了」 |
| 返回上一页 | 下行三音（G5-E5-C5） | 「退回去了」 |
| 操作失败 / 被拦 | 低频两短音（A3，120 ms × 2） | 「这一步不行」 |

它的定位是「方案 A 的保险丝」，不是主要输出：全盲儿童需要知道**是什么页面**，
音效只能表达**发生了什么**。

---

## 五、方案 D（系统读屏）要顺手做的事

即使不做语音包，这一条也该补——成本低、收益长期：

- 给首页磁贴、四大厅卡片、返回按钮补 `SemanticProperties.Description`（现有 `Title` 可直接复用）；
- 游戏里的关键状态（得分、剩余时间、答对答错）用 `SemanticProperties.Description` 动态更新；
- 不在纯装饰元素上挂语义（否则 TalkBack 会念一堆没用的字）。

**注意**：D 不能替代 A。国产 ROM 的 TalkBack 常被裁剪，且读屏开关默认关闭，
家长不会为了一个儿童桌面去教孩子用读屏手势；而本需求是「家长在后台勾一下，孩子就能用」。

---

## 六、家长后台怎么呈现

放在家长设置页「护眼模式」下面，一张卡片，标题 **「🔊 语音提示（视障辅助）」**：

| 控件 | 作用 | 默认 |
|---|---|---|
| 总开关「全程语音提示」 | 进入每个页面时朗读页面名与操作提示 | 关 |
| 子项「点一下先读名字，再点才进入」 | 防误触，盲童靠声音找目标时必开 | 开（随总开关） |
| 子项「状态变化用音效提示」 | 进/退/失败三个音，音量再小也听得见 | 开 |
| 按钮「试听一段」 | 播 `tip.sample`，家长当场判断音量与语速是否合适 | — |
| 说明文字 | 「不联网、不装语音包也能用；文案由官方随版本更新。」 | — |

总开关与「点两下进入」都写进 `ChildSettings`，随其他配置一起同步到服务器，
家长在手机上改、孩子那台立即生效（沿用现有 `LiveSyncService` 通道）。

---

## 七、Linux 端怎么复用（同一份素材，不同播放器）

| 项 | 做法 |
|---|---|
| 素材 | 与 Android/Windows 同一份 `manifest.json`，音频用 `opus` 版本 |
| 播放 | `QMediaPlayer`（Qt6 Multimedia，已有依赖）；短音效用 `QSoundEffect` |
| 解包 | 装包时直接把 `voiceguide/` 装到 `<prefix>/share/kidssafe/`，无需运行时解包 |
| 打断 | `StackView` 的 `currentItemChanged` 里 `stop()` |
| 兜底 | `Speech`（spd-say）不可用时同样退到 earcon，和 Windows 行为一致 |

这与现有 `Speech` 服务并存：**页面报读走音频包，动态内容（故事正文、口算题）继续走 spd-say**。
两者不冲突，因为前者是有限集合、后者是无限集合。

---

## 八、音频怎么生产（两条路，建议先走第二条）

| 路线 | 流程 | 优点 | 代价 |
|---|---|---|---|
| 真人录制 | 一位播音/老师按稿录 371 句，安静房间 + 手机麦克风即可 | 最有温度，语气可控 | 一次 2~3 小时；改文案要重录；需要有人愿意出镜（声音） |
| **构建期合成** | 用开源 TTS（Piper 等）在**开发机**上批量生成母版 → 人工逐条审听 → 只把音频文件入库 | 改文案 10 分钟重出一版；音色统一；**运行期零 TTS 依赖** | 机器味；需要有人审听（371 条约 40 分钟） |

关键点：**「构建期合成」不等于「依赖 TTS」**。用户设备上不装任何语音引擎、不联网，
播的就是普通音频文件——这正是本方案要的效果。合成工具只是代替录音棚，产物是静态素材。

生产脚本（`Scripts/voicepack/`）建议包含：

- `sentences.csv`：key / 文本 / 分组，文案的唯一真源；
- `build_voicepack.py`：读 csv → 调合成 → 裁静音 → 响度归一 → 转 AAC/Opus → 写 manifest；
- `check_voicepack.py`：校验（见下节），CI 里跑。

---

## 九、验收与自动化检查

`check_voicepack.py` 必须拦住这几类问题（都是真实会发生的）：

| 检查 | 不拦的后果 |
|---|---|
| manifest 里的 key 都有文件、文件都在 manifest 里 | 线上出现「点了没声」，日志里只有 key |
| 每条时长 0.4~8 s | 漏了裁静音，第一条就 3 秒空白，听着像卡死 |
| 响度 −18~−14 LUFS、峰值 ≤ −1 dBTP | 某条突然爆音，孩子会吓一跳 |
| 首尾静音 ≤ 120 ms | 连播时节奏拖沓 |
| 同组命名规范（`page_` / `tip_` / `fb_` / `slot_`） | 后期替换时找不到对应文件 |
| 文本里没有未替换的 `{0}` 占位符 | 录出来就是「你好大括号零大括号」 |

**人工验收（不看屏幕，只听）**：关闭 TalkBack、关闭屏幕朗读，只靠语音走完一条链路——
开机 → 首页 → 游戏乐园 → 进一个游戏 → 返回 → 故事屋 → 播放故事 → 退出。
整条链路里不允许出现「沉默超过 3 秒且没有任何声音提示」的节点，也不允许走进去出不来。

---

## 十、分期与工作量（估算）

| 期 | 内容 | 产出 | 估算 |
|---|---|---|---|
| 一期 | 语料定稿（371 条）+ 生产脚本 + `IVoicePlayer`（Android/Windows）+ `VoiceGuide` 门面 + 家长开关 + 主路径接入（首页、四大厅、家长验证、退出） | 能听完整条主链路的可用版本 | 5~6 人日 |
| 二期 | 91 个页面全量报读 + 「点两下进入」+ earcon 降级 + 语义属性补齐 | 全站可听 | 4~5 人日 |
| 三期 | Linux 端接入（同一素材）+ 服务端语音包热更新（可选） | 三端一致 | 3~4 人日 |

一期之所以最贵，是因为**语料要先定稿**：文案改一次，371 条音频要重出一版。
所以第 3.2 节的清单需要先过一遍产品口径。

---

## 十一、风险与开放问题

| 风险 | 影响 | 缓解 |
|---|---|---|
| 语料定稿太晚 | 一期被文案拖住 | 先把 91 条页面报读 + 20 条核心提示定下来，其余可以二期补 |
| 「点两下进入」改变所有孩子的操作 | 非视障孩子也会觉得别扭 | 只在总开关打开时生效；默认关 |
| 拼接不自然 | 听着像机器人念单词 | 片段限制在 2 段以内；超过就用 TTS 或省略 |
| 包体增加 2.4 MB | 安卓安装包从 ~93 MB 变 ~95 MB | 可接受；WAV 方案（+30 MB）不可接受 |
| 服务端语音包与版本错配 | 新客户端配旧语音包，key 对不上 | manifest 带 version，缺 key 就静默跳过 |
| 合成音色的版权 | 商用发布有风险 | 只用可商用许可的模型/音源；真人录制需签授权 |

**需要拍板的四件事**（决定后我就按这个开工）：

1. 音源：先走「构建期合成 + 人工审听」，还是直接找真人录？
2. 一期范围：只做主路径（首页 → 四大厅 → 退出），还是一上来就 91 页全量？
3. 是否保留「点一下先读、再点才进」的两步确认？（对盲童很有用，但对普通孩子是负体验）
4. 语音包要不要放服务端热更新，还是死跟版本走？

---

## 附录 A：页面报读音源清单（从 `Pages/*.xaml` 的 `Title` 导出，91 条）

| 页面 | 播报名 | 页面 | 播报名 | 页面 | 播报名 |
|---|---|---|---|---|---|
| AccountPage | 我的账号 | ArticleReaderPage | 亲子阅 | AudioPlayerPage | 播放 |
| BalloonGamePage | 欢乐打气球 | BodyEncyclopediaPage | 身体百科 | BreathingPage | 呼吸放松 |
| CareCenterPage | 关爱中心 | CareLessonDetailPage | 心理小课堂 | CareLessonPage | 心理小课堂 |
| ChildPsychPage | 儿童心理学 | ChoreHeroPage | 小小家务英雄 | CountingGamePage | 数一数 |
| DepressionPage | 抑郁症专区 | DiagnosticsPage | 诊断日志 | DiaryPage | 我的日记 |
| DoodleGamePage | 快乐涂鸦 | Edu36Page | 教育36计 | EmotionMatchGamePage | 表情配对 |
| EncouragePage | 学习打卡 | EncyclopediaQuizGamePage | 百科问答 | EnglishStudyPage | 英语学习 |
| EnglishWorldPage | 英语学习 | ExamPage | 模拟考试 | ExamPaperListPage | 模拟考试 |
| EyeExercisePage | 眼保健操 | FeedbackPage | 意见反馈 | FindColorGamePage | 找颜色 |
| FishGamePage | 大鱼吃小鱼 | GameMakerPage | 小游戏工坊 | GamesHubPage | 游戏乐园 |
| GoGamePage | 围棋小课堂 | HappyLiteracyPage | 开心识字 | HelpPage | 操作帮助 |
| HomePage | 儿童桌面 | LeaderboardPage | 我的排行榜 | LearnWorldPage | 学习天地 |
| LetterToParentsPage | 想对爸妈说 | LinkMatchGamePage | 连连看 | ListenGamePage | 听音选物 |
| LockoutPage | 时间到 | LoginPage | 登录 | MatchingGamePage | 拼图配对 |
| MathGamePage | 算术乐园 | MathRhymeDetailPage | 口诀 | MathRhymesPage | 口诀乐园 |
| MazeGamePage | 走迷宫 | MediaHubPage | 媒体中心 | MindReadGamePage | 心灵感应魔法 |
| MoodJournalPage | 心情日记 | OnboardingPage | 首次设置 | OralPracticePage | 口算练习 |
| ParentDashboardPage | 家长设置 | ParentGatePage | 家长验证 | ParentGuidePage | 成长指南 |
| PictureWordGamePage | 看图识字 | PinyinLiteracyPage | 拼音识字 | PlaylandPage | 游戏乐园 |
| PoemDetailPage | 古诗学习 | PoemWorldPage | 古诗学习 | PrivacyConsentPage | 隐私保护 |
| PrivacyPolicyPage | 隐私政策 | ReadingPage | 绘本怎么找 | RewardResultPage | 本局结算 |
| RhythmLightGamePage | 节奏光影 | SafetyKnowledgeDetailPage | 安全小贴士 | SafetyKnowledgePage | 安全知识 |
| SafetyQuizGamePage | 安全小问答 | SatisfactionPage | 满意度调查 | SignCardGamePage | 手语图卡 |
| SoundOddOneGamePage | 听声辨物 | SoundSequenceGamePage | 听音复述 | SoundTreasureGamePage | 声音寻宝 |
| SpecialHubPage | 特需关爱 | SpecialParentGuidePage | 家长心理守护 | SplashPage | 启动中 |
| StarBoardPage | 我的星星 | StoryHousePage | 星夜故事屋 | StoryListPage | 故事屋 |
| StoryLoomPage | 无限想象 | StoryPlayerPage | 听故事 | StoryReaderPage | 故事 |
| SudokuGamePage | 数独小游戏 | SurveyPage | 使用问卷 | TetrisGamePage | 俄罗斯方块 |
| TextbookReaderPage | 翻课本 | TextbookShelfPage | 电子课本 | ThemePickerPage | 换皮肤 |
| ThirdPartySdkPage | 第三方 SDK 清单 | TypingGamePage | 打字游戏 | VideoPlayerPage | 宝宝看 |
| WhackMoleGamePage | 打地鼠 | | | | |

> 缺标题的 2 个页面（`NsfdPage`、`ScienceLabPage`）需要先补 `Title`，否则只能播「新页面」。

## 附录 B：与现有语音的关系

| 现有实现 | 用途 | 本方案后 |
|---|---|---|
| `Helpers/Tts.cs` | 故事朗读、口算读题、特需训练页播报（**动态语料**） | 保留不动 |
| `Helpers/A11y.cs` 的 `SayAsync` | 视障训练页的状态播报 | 保留；若 TTS 不可用，改由 `VoiceGuide` 播对应片段 |
| `ISoundService` | 点按 / 答对 / 答错音效 | 扩展为 earcon 的三个语义音 |
| `IAudioPlayerService` | 「听一听」故事与儿歌播放 | **不复用**，避免互相 Stop |

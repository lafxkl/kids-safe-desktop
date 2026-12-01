using KidsSafeDesktop.Services;
using Microsoft.Maui.Controls;
using Microsoft.Maui.Storage;

namespace KidsSafeDesktop.Helpers;

/// <summary>
/// 「全程语音提示」的对外门面：页面侧只写一行 <c>VoiceGuide.SayAsync("tip.back")</c>。
///
/// 为什么是静态类（而不是注入的服务）：
/// 导航钩子、异常兜底、锁定页这些地方拿不到 DI 容器（或拿到时页面已经快崩了），
/// 静态门面最不容易在关键时刻失效。内部真正干活的仍是注入进来的单例。
///
/// **降级链**（这是「不依赖 TTS」的关键）：
/// <code>
/// ① 语音包里有这句 → 播音频（99% 走这里，音色语速在所有设备上完全一致）
/// ② 没有 → 设备 TTS 可用 → 念这一条的文案（不现编，避免两套话术）
/// ③ TTS 也不可用 → 播 earcon（上行=进入 / 下行=返回 / 低频两短=失败）
/// ④ 全失败 → 静默，但界面上的文字提示照常显示，绝不弹技术性错误
/// </code>
/// 每一级都写 <c>[语音]</c> 日志，家长在诊断页能看到「为什么没声音」。
/// </summary>
public static class VoiceGuide
{
    private static IVoicePlayer? _player;
    private static IVoicePackStore? _store;
    private static ISoundService? _sound;

    private static Page? _pendingPage;
    private static string _pendingKey = string.Empty;
    private static long _pendingAt;
    private static readonly TimeSpan TwoStepWindow = TimeSpan.FromSeconds(3);

    /// <summary>总开关（家长后台「全程语音提示」）。</summary>
    public static bool Enabled { get; set; }

    /// <summary>两步确认：点一下先读名字，再点才进入。</summary>
    public static bool TwoStepConfirm { get; set; }

    /// <summary>状态音效（进 / 退 / 失败）。</summary>
    public static bool EarconEnabled { get; set; } = true;

    /// <summary>语音包是否可用（家长后台显示用）。</summary>
    public static bool Ready => _player?.Ready ?? false;

    public static int PackVersion => _store?.Version ?? 0;
    public static int PackCount => _store?.Count ?? 0;
    public static bool RemoteAvailable => _store?.RemoteAvailable ?? false;
    public static string? LastSyncError => _store?.LastSyncError;

    // ------------------------------------------------------------------
    // 初始化
    // ------------------------------------------------------------------

    /// <summary>由启动流程调用一次。内部自己吞掉所有异常——语音是辅助功能，不能影响启动。</summary>
    public static async Task InitAsync(IVoicePlayer? player = null,
                                       IVoicePackStore? store = null,
                                       ISoundService? sound = null)
    {
        try
        {
            _player ??= player ?? ServiceProvider.Get<IVoicePlayer>();
            _store ??= store ?? ServiceProvider.Get<IVoicePackStore>();
            _sound ??= sound ?? ServiceProvider.Get<ISoundService>();

            LoadSwitches();
            await _player.PrepareAsync();

            AppLog.I("语音", $"语音引导已初始化：{(Enabled ? "开" : "关")}，"
                             + $"两步确认 {(TwoStepConfirm ? "开" : "关")}，"
                             + $"本地 {PackCount} 条 v{PackVersion}");

            // 后台补齐全量包：不 await，不阻塞首页；没网就下次再说
            _ = Task.Run(async () =>
            {
                try { await _store!.SyncAsync(); }
                catch (Exception ex) { AppLog.W("语音", "后台同步语音包失败", ex); }
            });
        }
        catch (Exception ex)
        {
            AppLog.W("语音", "语音引导初始化失败，将静默降级", ex);
        }
    }

    /// <summary>从设置里同步三个开关（家长后台改完立即生效）。</summary>
    public static void LoadSwitches()
    {
        try
        {
            var s = ServiceProvider.Get<ISettingsService>().Current;
            Enabled = s.VoiceGuideEnabled;
            TwoStepConfirm = s.VoiceTwoStepConfirm;
            EarconEnabled = s.VoiceEarconEnabled;
        }
        catch (Exception ex)
        {
            AppLog.W("语音", "读取语音开关失败，按关闭处理", ex);
            Enabled = false;
        }
    }

    // ------------------------------------------------------------------
    // 播报
    // ------------------------------------------------------------------

    /// <summary>
    /// 报读当前页面。key 由页面类型自动推导（<c>GamesHubPage</c> → <c>page.gameshub</c>），
    /// 所以新增页面只要在 sentences.csv 里补一行，不用改这行代码。
    /// </summary>
    public static Task AnnouncePageAsync(Page page)
    {
        if (!Enabled || page is null) return Task.CompletedTask;
        var key = KeyOf(page);
        return SayAsync(key);
    }

    /// <summary>播一条。语音包有就用音频，没有就走降级链。</summary>
    public static async Task SayAsync(string key)
    {
        if (!Enabled || string.IsNullOrWhiteSpace(key)) return;

        try
        {
            if (_player is not null && _player.Ready && _store?.PathOf(key) is not null)
            {
                await _player.PlayAsync(key);
                return;
            }

            await FallbackAsync(key);
        }
        catch (Exception ex)
        {
            AppLog.W("语音", $"播报 {key} 失败", ex);
        }
    }

    /// <summary>抢断当前语句（时间到 / 被拦住）。</summary>
    public static void SayNow(string key)
    {
        if (!Enabled || string.IsNullOrWhiteSpace(key)) return;
        try
        {
            if (_player is not null && _player.Ready && _store?.PathOf(key) is not null)
            {
                _player.PlayNow(key);
                return;
            }
            _ = FallbackAsync(key);
        }
        catch (Exception ex)
        {
            AppLog.W("语音", $"抢断播报 {key} 失败", ex);
        }
    }

    /// <summary>页面切换立刻打断（念到一半的那句不再继续）。</summary>
    public static void Stop()
    {
        try { _player?.Stop(); } catch { }
    }

    private static async Task FallbackAsync(string key)
    {
        var text = _store?.TextOf(key);
        if (!string.IsNullOrWhiteSpace(text))
        {
            var ok = await TryTtsAsync(text!);
            if (ok)
            {
                AppLog.I("语音", $"回退设备语音：{key}");
                return;
            }
        }

        PlayEarcon(key);
        AppLog.I("语音", $"回退音效：{key}");
    }

    /// <summary>设备 TTS 是否能用（结果缓存，避免每次都探测）。</summary>
    private static bool? _ttsUsable;

    private static async Task<bool> TryTtsAsync(string text)
    {
        if (_ttsUsable == false) return false;
        if (_ttsUsable is null)
        {
            try
            {
                var (available, _) = await Tts.ProbeAsync();
                _ttsUsable = available;
            }
            catch
            {
                _ttsUsable = false;
            }
        }
        if (_ttsUsable != true) return false;

        try
        {
            await Tts.SpeakAsync(text, "zh");
            return true;
        }
        catch (Exception ex)
        {
            AppLog.W("语音", "设备语音朗读失败", ex);
            _ttsUsable = false;
            return false;
        }
    }

    /// <summary>
    /// 三个音就够用：上行=换地方了、下行=退回去了、低频两短=这一步不行。
    /// 纯合成，零素材，是语音包彻底失效时的最后一道保险。
    /// </summary>
    private static void PlayEarcon(string key)
    {
        if (!EarconEnabled || _sound is null) return;
        try
        {
            if (key.StartsWith("page.", StringComparison.Ordinal))
            {
                _sound.PlayNotes(new[] { (523.25, 90), (659.25, 90), (783.99, 110) });   // C5-E5-G5
            }
            else if (key.StartsWith("fb.went_back", StringComparison.Ordinal) ||
                     key.StartsWith("fb.returned_home", StringComparison.Ordinal))
            {
                _sound.PlayNotes(new[] { (783.99, 90), (659.25, 90), (523.25, 110) });   // G5-E5-C5
            }
            else if (key.StartsWith("fb.wrong", StringComparison.Ordinal) ||
                     key.StartsWith("fb.need_parent", StringComparison.Ordinal) ||
                     key.StartsWith("fb.wrong_pin", StringComparison.Ordinal))
            {
                _sound.PlayNotes(new[] { (220.00, 120), (0.0, 60), (220.00, 120) });       // A3 两短
            }
        }
        catch (Exception ex)
        {
            AppLog.W("语音", "音效播放失败", ex);
        }
    }

    // ------------------------------------------------------------------
    // 导航挂接
    // ------------------------------------------------------------------

    /// <summary>
    /// 挂到根 <see cref="NavigationPage"/> 上，覆盖所有 Push / Pop。
    /// 这是「93 个页面全量报读」而不改 93 个文件的关键。
    /// </summary>
    public static void Attach(NavigationPage nav)
    {
        if (nav is null || _attached.Contains(nav)) return;
        _attached.Add(nav);

        nav.Pushed += (_, e) => OnEntered(e.Page);
        nav.Popped += (_, e) => OnWentBack(nav);
    }

    private static readonly HashSet<NavigationPage> _attached = new();

    private static void OnEntered(Page? page)
    {
        if (!Enabled || page is null) return;
        Stop();                                  // 上一页那句话不再念完
        _ = AnnouncePageAsync(page);
    }

    private static void OnWentBack(NavigationPage nav)
    {
        if (!Enabled) return;
        Stop();
        _ = SayAsync("fb.went_back");
        var top = nav.Navigation?.NavigationStack.LastOrDefault();
        if (top is not null && top != nav.RootPage)
            _ = AnnouncePageAsync(top);
    }

    // ------------------------------------------------------------------
    // 两步确认
    // ------------------------------------------------------------------

    /// <summary>
    /// 页面 key 推导：类名去掉 <c>Page</c> 后缀再小写。
    /// 与 <c>Scripts/voicepack/sentences.csv</c> 的命名规则一一对应。
    /// </summary>
    public static string KeyOf(Page page)
    {
        var name = page.GetType().Name;
        if (name.EndsWith("Page", StringComparison.Ordinal))
            name = name[..^4];
        return "page." + name.ToLowerInvariant();
    }

    /// <summary>
    /// 这几类页面不能被两步确认拦住，必须点了就进：
    /// 锁定页（超时必须立刻生效，晚一步孩子就多玩一步）、
    /// 家长验证页（家长按两次会很困惑，而且它本身就是一道闸门）、
    /// 启动/同意页（不是孩子点进来的）。
    /// </summary>
    private static readonly HashSet<string> GateExempt = new(StringComparer.Ordinal)
    {
        "LockoutPage", "ParentGatePage", "SplashPage", "PrivacyConsentPage",
    };

    /// <summary>
    /// 两步确认的闸门。返回要 push 的页面；返回 null 表示「这次不放行，只播报」。
    ///
    /// 为什么在这里而不是每个点击事件里：所有导航最终都过 <see cref="NavFx.Push"/>，
    /// 拦一层就等于拦了全部；拦 93 个页面等于给未来每个新页面留一个漏。
    /// </summary>
    public static Page? Gate(Page page)
    {
        if (!Enabled || !TwoStepConfirm || page is null) return page;
        if (GateExempt.Contains(page.GetType().Name)) return page;

        var key = KeyOf(page);
        var now = Environment.TickCount64;

        if (_pendingPage is not null && _pendingKey == key &&
            now - _pendingAt < TwoStepWindow.TotalMilliseconds)
        {
            // 第二次点同一个目标：放行，并且用第一次那个实例，避免重复构造
            var target = _pendingPage;
            _pendingPage = null;
            _pendingKey = string.Empty;
            return target;
        }

        _pendingPage = page;
        _pendingKey = key;
        _pendingAt = now;

        // 先读名字，再告诉他怎么进 —— 盲童靠这两句判断「这是不是我要去的地方」
        _ = SayAsync(key);
        _ = SayAsync("tip.tap_again");
        return null;
    }

    /// <summary>页面被销毁 / 退出登录时清掉待确认状态，避免跨会话误放行。</summary>
    public static void ResetPending()
    {
        _pendingPage = null;
        _pendingKey = string.Empty;
        _pendingAt = 0;
    }
}

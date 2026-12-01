using System.Collections.Concurrent;
using System.Threading.Channels;
using KidsSafeDesktop.Helpers;
using Microsoft.Maui.ApplicationModel;

namespace KidsSafeDesktop.Services;

/// <summary>
/// 语音引导播放器实现。
///
/// 五条行为决定了「用起来像不像读屏」，每条都有对应的真实场景：
///
/// 1. **页面切换立刻打断**：念到「进入游戏乐园，这里有三排…」时孩子已经退回首页，
///    不能让他再听 3 秒错位的话。导航事件里调 <see cref="Stop"/>。
/// 2. **同一句 1.5 秒内不重播**：孩子连点会刷出「再点一次进入」×5，听着像卡住。
/// 3. **排队而不是叠加**：两条提示音同时响等于两条都听不清，所以走队列。
/// 4. **紧急句抢断**：「时间到了」晚两秒说等于没说，走 <see cref="PlayNow"/>。
/// 5. **绝不抛异常**：语音是辅助功能，播放失败顶多没声，不能把首页拖崩。
/// </summary>
public sealed class VoicePlayer : IVoicePlayer
{
    private static readonly TimeSpan DedupWindow = TimeSpan.FromMilliseconds(1500);

    private readonly IAudioPlayerService _audio;
    private readonly IVoicePackStore _store;
    private readonly Channel<string> _queue = Channel.CreateUnbounded<string>(
        new UnboundedChannelOptions { SingleReader = true });
    private readonly ConcurrentDictionary<string, long> _lastPlayed = new(StringComparer.Ordinal);

    private TaskCompletionSource<bool>? _ended;
    private Task? _loop;
    private volatile bool _prepared;
    private volatile bool _speaking;

    public VoicePlayer(IAudioPlayerService audio, IVoicePackStore store)
    {
        _audio = audio;
        _store = store;

        // 播放结束（含出错）都要放行等待方，否则循环会卡在 Task.Delay 里
        _audio.Ended += (_, _) => _ended?.TrySetResult(true);
    }

    public bool Ready => _prepared && _store.Ready;
    public bool IsSpeaking => _speaking;

    public event EventHandler? Drained;

    public async Task PrepareAsync()
    {
        if (_prepared) return;
        try
        {
            await _store.EnsureAsync().ConfigureAwait(false);
            _loop ??= Task.Run(() => LoopAsync());
            _prepared = true;
            if (!_store.Ready)
                AppLog.I("语音", "语音包为空，将回退设备语音");
        }
        catch (Exception ex)
        {
            AppLog.W("语音", "播放器初始化失败", ex);
        }
    }

    public Task PlayAsync(string key)
    {
        if (!Ready || string.IsNullOrWhiteSpace(key)) return Task.CompletedTask;
        if (ShouldSkip(key)) return Task.CompletedTask;

        _queue.Writer.TryWrite(key);
        return Task.CompletedTask;
    }

    public void PlayNow(string key)
    {
        if (!Ready || string.IsNullOrWhiteSpace(key)) return;
        Stop();
        _lastPlayed[key] = Environment.TickCount64;
        _queue.Writer.TryWrite(key);
    }

    public void Stop()
    {
        // 先放开等待中的那条，再清队列，最后停硬件
        _ended?.TrySetResult(true);
        while (_queue.Reader.TryRead(out _)) { }
        try { _audio.Stop(); } catch { }
        _speaking = false;
    }

    private bool ShouldSkip(string key)
    {
        var now = Environment.TickCount64;
        if (_lastPlayed.TryGetValue(key, out var last) && now - last < DedupWindow.TotalMilliseconds)
            return true;
        _lastPlayed[key] = now;
        return false;
    }

    private async Task LoopAsync()
    {
        try
        {
            while (await _queue.Reader.WaitToReadAsync().ConfigureAwait(false))
            {
                var playedAny = false;
                while (_queue.Reader.TryRead(out var key))
                {
                    await PlayOneAsync(key).ConfigureAwait(false);
                    playedAny = true;
                }
                if (playedAny)
                    Drained?.Invoke(this, EventArgs.Empty);
            }
        }
        catch (Exception ex)
        {
            AppLog.W("语音", "播放循环异常退出", ex);
        }
    }

    private async Task PlayOneAsync(string key)
    {
        var path = _store.PathOf(key);
        if (string.IsNullOrEmpty(path) || !File.Exists(path)) return;

        var tcs = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        _ended = tcs;
        _speaking = true;
        try
        {
            // 必须在主线程装载：Android 的 MediaPlayer 依赖 Looper 分发 Prepared 回调，
            // 在后台线程 PrepareAsync 会永远等不到回调（表现为「点了没声也不报错」）。
            await MainThread.InvokeOnMainThreadAsync(async () =>
            {
                await _audio.SetSourceAsync(path, loop: false).ConfigureAwait(true);
                _audio.Play();
            }).ConfigureAwait(false);

            // 兜底超时：某些机型不出 Ended 也不出错，靠清单里的时长放行
            var ms = _store.MsOf(key);
            var timeout = TimeSpan.FromMilliseconds(Math.Max(4000, ms + 3000));
            await Task.WhenAny(tcs.Task, Task.Delay(timeout)).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            AppLog.W("语音", $"播放 {key} 失败", ex);
        }
        finally
        {
            _speaking = false;
            _ended = null;
        }
    }
}

namespace KidsSafeDesktop.Services;

/// <summary>
/// 语音引导播放器：只播语音包里的短音频，与故事 / 儿歌互不干扰。
///
/// 为什么单独做一个接口，而不是复用 <see cref="IAudioPlayerService"/>：
/// 那个是「听一听」的单实例播放器，孩子正在听儿歌时点一下卡片，
/// 提示音会把儿歌 Stop 掉——听故事的孩子会以为「故事自己停了」。
/// 这里用第二个播放器实例，两条声音可以并存（提示音短，压过去就结束）。
/// </summary>
public interface IVoicePlayer
{
    /// <summary>语音包已就绪（能查到文件且至少有一条可用）。</summary>
    bool Ready { get; }

    /// <summary>当前是否正在播提示音。</summary>
    bool IsSpeaking { get; }

    /// <summary>初始化：加载语音包清单（含首次解包），失败不抛异常。</summary>
    Task PrepareAsync();

    /// <summary>排队播一条。已有一条在播时不打断，播完接着播。</summary>
    Task PlayAsync(string key);

    /// <summary>
    /// 立刻抢断当前语句并播这条。
    /// 只给「时间到了」「被拦住」这类晚两秒说就等于没说的场景用。
    /// </summary>
    void PlayNow(string key);

    /// <summary>立刻停止并清空队列（页面切换 / 退出时调用）。</summary>
    void Stop();

    /// <summary>队列播空时触发。</summary>
    event EventHandler? Drained;
}

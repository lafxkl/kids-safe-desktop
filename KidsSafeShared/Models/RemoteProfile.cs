namespace KidsSafeDesktop.Models;

/// <summary>
/// 家长端服务器下发的托管配置（字段与服务端 ManagedProfile 一致，便于直接 JSON 映射）。
/// 儿童端拉取后合并到本地 ChildSettings。
/// </summary>
public class RemoteProfile
{
    public int DailyLimitMinutes { get; set; } = 60;
    public bool GamesEnabled { get; set; } = true;
    public List<string> EnabledGames { get; set; } = new();
    public string ThemeId { get; set; } = "sunshine";
    public string Nickname { get; set; } = "小朋友";
    public string WeatherCity { get; set; } = "auto";
    public string XimalayaDefaultCategory { get; set; } = "story";

    /// <summary>
    /// 家长在服务器后台打开的「在线内容」开关：开启后宝宝听 / 宝宝看 / 亲子阅 /
    /// 故事屋 / 电子课本会从该服务器拉取补充内容，关闭则只用离线内置内容。
    /// </summary>
    public bool OnlineContentEnabled { get; set; }

    public List<RemoteApp> AllowedApps { get; set; } = new();

    // ── 语音提示（视障辅助）──
    // 用可空类型是有意的：null = 「家长从没在网页后台设过这一项」，
    // 此时保留设备本地的值；只有明确设过 true/false 才覆盖。
    // 用 bool 会让「在设备上开启语音提示」的孩子被一次云同步悄悄关掉。

    /// <summary>全程语音提示总开关。</summary>
    public bool? VoiceGuideEnabled { get; set; }

    /// <summary>两步确认（点一下先读名字，再点才进入）。</summary>
    public bool? VoiceTwoStepConfirm { get; set; }

    /// <summary>状态音效（进 / 退 / 失败）。</summary>
    public bool? VoiceEarconEnabled { get; set; }
}

/// <summary>服务端定义的一个允许应用。</summary>
public class RemoteApp
{
    public string Name { get; set; } = string.Empty;
    public string? PackageName { get; set; }
    public string? LaunchTarget { get; set; }
    public string? Emoji { get; set; }
    public string? AccentColor { get; set; }
}

using System.Text.Json.Serialization;

namespace KidsSafeDesktop.Updates;

/// <summary>
/// 服务端「有一个更新的正式版本」这件事，给界面看的完整信息。
///
/// 和 <see cref="UpdateManifest"/> 的区别要说清楚，否则很容易混：
///   · <b>Manifest</b> 是增量补丁：签过名、分文件、下载完等重启落盘，能省流量；
///   · <b>ReleaseNotice</b> 是发版清单：服务端 Releases.All 的第一条，只说明「出了 1.23」。
/// 补丁可能还没发（刚发的版本通常要等第二天才做补丁），所以提醒**必须先看清单**——
/// 只看补丁的话，家长永远等不到「有新版本」这句话。
/// </summary>
public sealed record ReleaseNotice(
    string Version,
    int VersionCode,
    string Date,
    string Title,
    string[] Tags,
    string[] Highlights,
    bool SignatureChanged,
    string? DownloadUrl,
    string? ReleasePage)
{
    /// <summary>弹窗里给人看的一行标题，如「v1.23 · 新增题库练习」。</summary>
    public string Headline => string.IsNullOrWhiteSpace(Title)
        ? "v" + Version
        : $"v{Version} · {Title}";

    /// <summary>最多取几条要点，弹窗放不下更多。</summary>
    public IReadOnlyList<string> Bullets(int max = 3) =>
        Highlights.Take(max).Where(h => !string.IsNullOrWhiteSpace(h)).ToArray();
}

/// <summary>/api/app/update-check 的响应。</summary>
internal sealed class UpdateCheckResponse
{
    public bool Ok { get; set; }
    public bool HasUpdate { get; set; }
    public int CurrentVersionCode { get; set; }
    public BriefDto? Latest { get; set; }
    public string[]? LatestHighlights { get; set; }
    public bool SignatureChanged { get; set; }
    public string? DownloadUrl { get; set; }
    public string? ReleasePage { get; set; }
}

internal sealed class BriefDto
{
    public string Version { get; set; } = string.Empty;
    public int VersionCode { get; set; }
    public string Date { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string[]? Tags { get; set; }
}

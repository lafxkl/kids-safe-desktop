namespace KidsSafeDesktop.Helpers;

/// <summary>
/// 全网唯一的接口地址出处。
///
/// 2026-12-01 之前，同一串 <c>https://api.siguangblog.cc</c> 在四个地方各写了一遍
/// （LoginPage、FeedbackService、AccountPageViewModel、故事屋回退），改域名要翻四个文件，
/// 漏一个就会出现「反馈走新域名、故事屋还在老地址」这种半截故障。统一收到这里。
///
/// 另一条规矩：**空地址一律回落到官方服务器**。故事屋、宝宝听、宝宝看、亲子阅、
/// 电子课本都靠这一条——家长没填地址不代表不联网，只代表用开发者的服务器。
/// 家长真要离线，关的是「在线内容」开关，而不是把地址清空。
/// </summary>
public static class AppEndpoints
{
    /// <summary>官方接口域名（独立于官网 kids 域名，443 反代到容器 5180）。</summary>
    public const string OfficialServer = "https://api.siguangblog.cc";

    /// <summary>
    /// 取一个可用的基地址：用户填了就用用户的，没填就是官方服务器。
    /// 返回的串不带尾部斜杠，可直接拼 <c>"/api/..."</c>。
    /// </summary>
    public static string ResolveServer(string? raw)
    {
        var s = Normalize(raw);
        return s ?? OfficialServer;
    }

    /// <summary>
    /// 只做规范化，不回落：空值返回 <c>null</c>。
    /// 用于「家长到底填过没有」这种需要区分空值的场合。
    /// </summary>
    public static string? Normalize(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;

        var s = raw!.Trim();
        if (!s.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
            !s.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        {
            // 不带协议的按 http 处理：局域网自建服务器多半没有证书，
            // 强行补 https 会直接连不上，家长只会看到「连不上」。
            s = "http://" + s;
        }
        return s.TrimEnd('/');
    }

    /// <summary>
    /// 判断是不是官方服务器（含带路径/端口的写法）。
    /// 故事屋据此在界面上区分「开发者提供的故事」与「家长自建服务器」。
    /// </summary>
    public static bool IsOfficial(string? raw)
    {
        var s = ResolveServer(raw);
        return s.Equals(OfficialServer, StringComparison.OrdinalIgnoreCase);
    }
}

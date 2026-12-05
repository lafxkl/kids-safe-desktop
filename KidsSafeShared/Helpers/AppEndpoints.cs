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
    /// 官网域名。只用于「用浏览器打开一个网页」的场合（更新提醒里的下载页）——
    /// 接口一律走 <see cref="OfficialServer"/>。
    /// </summary>
    public const string OfficialSite = "https://kids.siguangblog.cc";

    /// <summary>官网下载页：不依赖服务端配置，任何时候都能打开。</summary>
    public const string DownloadPage = OfficialSite + "/download.html";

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

    /// <summary>
    /// 判断是不是「本机回环」地址。
    ///
    /// 注意和局域网严格区分：<c>192.168.x / 10.x / 172.16-31.x</c> 是家长真有可能自建的
    /// 服务器，不能动；<c>127.x / localhost / ::1</c> 只可能是开发者在本机调试时留下的，
    /// 对最终用户没有任何正当用途。
    /// </summary>
    public static bool IsLoopback(string? raw)
    {
        var s = Normalize(raw);
        if (s is null) return false;
        if (!Uri.TryCreate(s, UriKind.Absolute, out var uri)) return false;

        var host = uri.Host.ToLowerInvariant();
        return host is "localhost" or "127.0.0.1" or "::1" or "[::1]"
               || host.StartsWith("127.", StringComparison.Ordinal);
    }

    /// <summary>
    /// 启动时给存下来的地址做一次纠正：回环地址一律当没填，回落官方服务器。
    ///
    /// 起因是 2026-12-02 的现场日志 —— Windows 客户端里残留了 <c>http://127.0.0.1:5180</c>，
    /// 「增量更新」「日志上传」「实时下发」三条链路全部连本机被拒，用户侧表现就是
    /// 「一直连不上」，但代码里的默认值其实一直是官方域名，只是被存下来的旧值盖住了。
    ///
    /// 空值不在这里处理：「没填 = 官方」这条规矩由 <see cref="ResolveServer"/> 兜，
    /// 这里若写死域名，界面上的输入框会凭空多出一串地址。
    /// </summary>
    public static string? PreferOfficialIfLoopback(string? raw)
    {
        var s = raw?.Trim();
        if (string.IsNullOrEmpty(s)) return s;   // 空值保持空：留给各处 ResolveServer 回落，
                                                 // 不动「没填」这个语义，界面也不会凭空多出一串域名
#if DEBUG
        // 调试包要连本地服务端，原样放行
        return s;
#else
        // 发布包里回环地址没有意义；万一确实要在本机调试，设这个环境变量放行
        if (Environment.GetEnvironmentVariable("KIDSSAFE_ALLOW_LOCAL_SERVER") == "1")
            return s;

        // 注意：这里只做「回环 → 官方」的替换，绝不顺手规范化其它地址。
        // 补协议得留给 ServerSyncService.Normalize —— 它会按局域网/公网分别补 http 与 https，
        // 在这里补成 http:// 会让公网域名的 POST 在 301 处变成 GET，登录直接失败。
        return IsLoopback(s) ? OfficialServer : s;
#endif
    }
}

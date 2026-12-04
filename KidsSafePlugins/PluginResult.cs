namespace KidsSafeDesktop.Plugins;

/// <summary>插件清单本身有问题、或调用参数不合法。这类错误不该重试，直接告诉调用方改配置。</summary>
public sealed class PluginException : Exception
{
    public PluginException(string message, Exception? inner = null) : base(message, inner) { }
}

/// <summary>
/// 一次插件调用的结果。
/// 约定：<see cref="Ok"/> 为 false 时 <see cref="Error"/> 一定是能直接给人看的中文，
/// 不含堆栈、不含密钥——界面会原样显示它。
/// </summary>
public sealed class PluginResult
{
    public bool Ok { get; init; }

    /// <summary>成功时的回答正文；失败时为 null。</summary>
    public string? Text { get; init; }

    /// <summary>失败原因（给人看的）。</summary>
    public string? Error { get; init; }

    /// <summary>服务端返回的错误码（星火是 header.code，HTTP 是状态码）。排查时最有用的一项。</summary>
    public string? ErrorCode { get; init; }

    /// <summary>HTTP 状态码；ws 传输为 null。</summary>
    public int? StatusCode { get; init; }

    /// <summary>原始响应（截断后）。只在失败时保留，方便开发者对着文档看字段。</summary>
    public string? Raw { get; init; }

    public long ElapsedMs { get; init; }

    /// <summary>流式累积了几帧，排查「只收到半句就断」时看这个。</summary>
    public int Frames { get; init; }

    public static PluginResult Success(string text, long elapsedMs, int frames = 1) => new()
    {
        Ok = true,
        Text = text,
        ElapsedMs = elapsedMs,
        Frames = frames,
    };

    public static PluginResult Failure(string error, long elapsedMs, string? code = null,
        int? status = null, string? raw = null, int frames = 0) => new()
    {
        Ok = false,
        Error = error,
        ErrorCode = code,
        StatusCode = status,
        Raw = raw,
        ElapsedMs = elapsedMs,
        Frames = frames,
    };
}

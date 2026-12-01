using System.Net.Http.Json;
using System.Text;
using System.Text.RegularExpressions;
using KidsSafeDesktop.Helpers;
using Microsoft.Maui.ApplicationModel;
using Microsoft.Maui.Devices;
using Microsoft.Maui.Storage;

namespace KidsSafeDesktop.Services;

/// <summary>
/// 运行日志定时上传（Windows / Android / iOS 共用）。
///
/// 工作方式：每 30 分钟看一眼 <c>runtime.log</c> 有没有新增内容，有就按行解析、脱敏、
/// 分批 POST 到家长服务器（<c>/api/logs/upload</c>）。不整包传，只传「上次之后新增的字节」。
///
/// 四个必须做对的点：
/// 1) **offset 是按字节的，不是按行**。日志在应用运行中被别的线程持续追加，
///    只能记住「读到第几个字节」。而且写失败时**不能推进** offset，否则那几行就永远丢了。
/// 2) **切分要归零**。文件超过 512 KB 会滚成 runtime.1.log、新文件从 0 开始；
///    这时 offset 比文件还大，必须判定为「从头读」，否则会一直读到空。
/// 3) **不能切在半个字上**。UTF-8 中文一个字 3 字节，按 512 KB 硬切可能把一个字切成两半；
///    只读到最后一个换行处，剩下的下次再读。
/// 4) **异步写库要幂等**。批次 id 由 (offset, target, 序号) 决定，重传时服务端认得出是同一批。
///
/// 隐私：开关默认关；没同意隐私政策不传；没登录服务器不传；发之前逐行脱敏
/// （Windows 用户名、URL 里的 token/key、邮箱、长十六进制串、IP）。
/// </summary>
public sealed class LogUploadService : ILogUploadService
{
    // ── 偏好项键名。改名前先想清楚：改了等于让所有老用户重新传一遍全量。
    private const string KeyEnabled = "log_upload.enabled";
    private const string KeyOffset = "log_upload.offset";
    private const string KeyLastAt = "log_upload.last_at";
    private const string KeyDevice = "log_upload.device_id";

    /// <summary>上传间隔。半小时一批，一天最多 48 批，对服务器和流量都很轻。</summary>
    private static readonly TimeSpan Interval = TimeSpan.FromMinutes(30);

    /// <summary>启动后先等一会儿，别和更新检查、配置拉取抢带宽。</summary>
    private static readonly TimeSpan FirstDelay = TimeSpan.FromMinutes(3);

    /// <summary>单批行数上限，与服务端的 500 留出余量。</summary>
    private const int MaxLinesPerBatch = 400;

    /// <summary>一轮最多读这么多字节（约 512 KB）。超出的部分下一轮继续。</summary>
    private const int MaxReadBytes = 512 * 1024;

    private static readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(25) };

    private readonly ISettingsService _settings;
    private readonly SemaphoreSlim _gate = new(1, 1);

    private CancellationTokenSource? _cts;
    private DateTime _lastWarnAt = DateTime.MinValue;
    private int _uploadedLines;

    public LogUploadService(ISettingsService settings) => _settings = settings;

    // ───────────────────────── 状态 ─────────────────────────

    public bool Enabled
    {
        get
        {
            try { return Preferences.Get(KeyEnabled, false); }
            catch { return false; }
        }
        set
        {
            try
            {
                Preferences.Set(KeyEnabled, value);
                if (value) Start();
                Status = value ? "已开启，约 30 分钟上传一次" : "已关闭";
            }
            catch { }
        }
    }

    public string Status { get; private set; } = "未开启";

    public DateTime? LastUploadAt
    {
        get
        {
            var raw = Preferences.Get(KeyLastAt, string.Empty);
            return DateTime.TryParse(raw, out var t) ? t : null;
        }
    }

    public int UploadedLines => _uploadedLines;

    // ───────────────────────── 定时器 ─────────────────────────

    public void Start()
    {
        if (_cts is not null) return;
        if (!Enabled) return;

        _cts = new CancellationTokenSource();
        _ = LoopAsync(_cts.Token);
        Status = "已开启，约 30 分钟上传一次";
    }

    public void Stop()
    {
        try { _cts?.Cancel(); } catch { }
        _cts?.Dispose();
        _cts = null;
    }

    private async Task LoopAsync(CancellationToken ct)
    {
        try
        {
            await Task.Delay(FirstDelay, ct);
        }
        catch (OperationCanceledException)
        {
            return;
        }

        using var timer = new PeriodicTimer(Interval);
        do
        {
            try
            {
                await UploadCoreAsync(ct);
            }
            catch (OperationCanceledException)
            {
                return;
            }
            catch (Exception ex)
            {
                // 定时任务里抛异常会静默杀掉整个循环，必须自己兜住
                WarnOnce("定时上传异常：" + ex.Message);
            }
        }
        while (await SafeWaitAsync(timer, ct));
    }

    private static async Task<bool> SafeWaitAsync(PeriodicTimer timer, CancellationToken ct)
    {
        try { return await timer.WaitForNextTickAsync(ct); }
        catch (OperationCanceledException) { return false; }
    }

    // ───────────────────────── 上传 ─────────────────────────

    public async Task<int> UploadNowAsync()
    {
        try
        {
            return await UploadCoreAsync(CancellationToken.None);
        }
        catch (Exception ex)
        {
            Status = "上传失败：" + ex.Message;
            WarnOnce("手动上传异常：" + ex.Message);
            return 0;
        }
    }

    private async Task<int> UploadCoreAsync(CancellationToken ct)
    {
        if (!Enabled) { Status = "未开启自动上传"; return 0; }

        // 三重前置条件，任一不满足都安静跳过 —— 不该在用户没同意的情况下联网
        if (!PrivacyConsent.HasAgreed) { Status = "未同意隐私政策，暂不上传"; return 0; }

        var c = _settings.Current;
        if (!c.ServerEnabled || string.IsNullOrWhiteSpace(c.ServerUrl) || string.IsNullOrWhiteSpace(c.ServerToken))
        {
            Status = "未登录家长服务器，暂不上传";
            return 0;
        }

        var baseUrl = ServerSyncService.Normalize(c.ServerUrl);
        if (baseUrl is null) { Status = "服务器地址无效"; return 0; }

        await _gate.WaitAsync(ct);
        try
        {
            var outcome = await ReadIncrementAsync();
            if (outcome.Lines.Count == 0)
            {
                // 即使没有有效行，也要把 offset 推到读到的位置，否则下次还会读同一段空白
                if (outcome.NewOffset > outcome.OldOffset) SaveOffset(outcome.NewOffset);
                Status = "没有新的日志";
                return 0;
            }

            var deviceId = DeviceId();
            var total = 0;

            var index = 0;
            foreach (var chunk in Chunks(outcome.Lines, MaxLinesPerBatch))
            {
                // 批次 id 由区间和序号决定：重传时服务端认得出是同一批，不会重复入库
                var batchId = $"d{deviceId[Math.Max(0, deviceId.Length - 8)..]}-{outcome.OldOffset}-{outcome.NewOffset}-{index}";
                var ok = await PostAsync(baseUrl, c.ServerToken!, deviceId, batchId, chunk, ct);
                if (!ok)
                {
                    // 有一批没成功：offset 一律不推进，整段下次重来（前面的批次会被判重复，不会重复计数）
                    Status = "服务器没响应，稍后重试";
                    return total;
                }
                total += chunk.Count;
                index++;
            }

            SaveOffset(outcome.NewOffset);
            _uploadedLines += total;
            Preferences.Set(KeyLastAt, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"));
            Status = $"已上传 {total} 行（{DateTime.Now:HH:mm}）";
            return total;
        }
        finally
        {
            _gate.Release();
        }
    }

    private sealed record Increment(long OldOffset, long NewOffset, List<LogLineIn> Lines);

    /// <summary>读 offset 之后的新增内容，解析成待上传的行。不推进任何状态，由调用方决定。</summary>
    private async Task<Increment> ReadIncrementAsync()
    {
        var path = AppLog.FilePath;
        if (!File.Exists(path)) return new Increment(0, 0, new List<LogLineIn>());

        long len;
        try { len = new FileInfo(path).Length; }
        catch { return new Increment(0, 0, new List<LogLineIn>()); }

        var offset = Preferences.Get(KeyOffset, 0L);

        // 文件变小了 → 被切分或清空过，只能从头读
        if (offset > len) offset = 0;
        if (offset == len) return new Increment(offset, len, new List<LogLineIn>());

        var take = (int)Math.Min(MaxReadBytes, len - offset);
        var buffer = new byte[take];

        try
        {
            using var fs = new FileStream(path, FileMode.Open, FileAccess.Read,
                FileShare.ReadWrite | FileShare.Delete);
            fs.Seek(offset, SeekOrigin.Begin);
            var read = 0;
            while (read < take)
            {
                var n = await fs.ReadAsync(buffer.AsMemory(read, take - read));
                if (n <= 0) break;
                read += n;
            }
            take = read;
        }
        catch (Exception ex)
        {
            WarnOnce("读取日志失败：" + ex.Message);
            return new Increment(offset, offset, new List<LogLineIn>());
        }

        if (take <= 0) return new Increment(offset, offset, new List<LogLineIn>());

        var text = Encoding.UTF8.GetString(buffer, 0, take);

        // 没读完整个文件时，退到最后一个换行，避免半行被解析成残句
        var consumed = take;
        if (offset + take < len)
        {
            var lastNl = text.LastIndexOf('\n');
            if (lastNl < 0)
            {
                // 单行就超过 512KB（几乎只可能是堆栈被写成一整行）：放弃这段，跳过它
                return new Increment(offset, offset + take, new List<LogLineIn>());
            }
            consumed = lastNl + 1;
            text = text[..consumed];
        }

        var lines = ParseLines(text);
        return new Increment(offset, offset + consumed, lines);
    }

    // ───────────────────────── 解析 ─────────────────────────

    /// <summary>
    /// 把 runtime.log 的文本切成结构化的行。
    /// 格式：<c>12-01 08:30:12.123 I [分类] 消息</c>，异常堆栈是紧随其后、不以时间开头的多行。
    /// </summary>
    private static readonly Regex RxHead = new(
        @"^(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})\.(\d{3}) ([TIWE]) \[([^\]]*)\] ?(.*)$",
        RegexOptions.Compiled);

    private static List<LogLineIn> ParseLines(string text)
    {
        var list = new List<LogLineIn>();
        LogLineIn? current = null;
        var stack = new StringBuilder();

        void Flush()
        {
            if (current is null) return;
            if (stack.Length > 0)
            {
                current.stack = Redact(stack.ToString().TrimEnd());
                stack.Clear();
            }
            list.Add(current);
            current = null;
        }

        foreach (var raw in text.Split('\n'))
        {
            var line = raw.TrimEnd('\r');
            if (line.Trim().Length == 0) continue;

            var m = RxHead.Match(line);
            if (!m.Success)
            {
                // 续行：堆栈、或异常消息里本身就带换行
                if (current is not null) stack.Append(line).Append('\n');
                continue;
            }

            Flush();

            current = new LogLineIn
            {
                t = BuildTime(m.Groups[1].Value, m.Groups[2].Value, m.Groups[3].Value,
                              m.Groups[4].Value, m.Groups[5].Value, m.Groups[6].Value),
                level = m.Groups[7].Value switch
                {
                    "E" => 3,
                    "W" => 2,
                    "T" => 0,
                    _ => 1,
                },
                category = m.Groups[8].Value,
                message = Redact(m.Groups[9].Value),
            };
        }

        Flush();
        return list;
    }

    /// <summary>
    /// runtime.log 里只有「月-日 时:分:秒」，没有年份。按当前年补，
    /// 补出来比现在还晚一天以上就说明是去年 12 月的日志（跨年）。
    /// </summary>
    private static string BuildTime(string mm, string dd, string hh, string mi, string ss, string ms)
    {
        try
        {
            var now = DateTime.Now;
            var t = new DateTime(now.Year,
                int.Parse(mm), int.Parse(dd),
                int.Parse(hh), int.Parse(mi), int.Parse(ss), int.Parse(ms),
                DateTimeKind.Local);

            if (t > now.AddDays(1)) t = t.AddYears(-1);

            // 带偏移输出：服务端存 UTC，页面按浏览器时区显示，跨时区也不会错位
            return new DateTimeOffset(t).ToString("yyyy-MM-ddTHH:mm:ss.fffzzz");
        }
        catch
        {
            return DateTimeOffset.Now.ToString("yyyy-MM-ddTHH:mm:ss.fffzzz");
        }
    }

    // ───────────────────────── 脱敏 ─────────────────────────

    private static readonly Regex RxGuid = new(
        @"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}",
        RegexOptions.Compiled);

    private static readonly Regex RxHexLong = new(@"\b[0-9a-fA-F]{32,}\b", RegexOptions.Compiled);

    private static readonly Regex RxWinUser = new(
        @"([A-Za-z]:\\Users\\)[^\\/\s]+", RegexOptions.Compiled);

    private static readonly Regex RxSecret = new(
        @"(?i)\b(token|key|secret|password|passwd|pin|sig|signature|authorization)=([^&\s,;""']+)",
        RegexOptions.Compiled);

    private static readonly Regex RxEmail = new(
        @"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}", RegexOptions.Compiled);

    private static readonly Regex RxIpv4 = new(
        @"\b(?:\d{1,3}\.){3}\d{1,3}\b", RegexOptions.Compiled);

    /// <summary>
    /// 发出去之前抹掉能定位到「哪个人、哪台机器」的东西。
    /// 保留：包名、页面名、异常类型、分类、版本号 —— 这些是诊断必需的，且不指向个人。
    /// </summary>
    private static string Redact(string s)
    {
        if (string.IsNullOrEmpty(s)) return s;

        s = RxGuid.Replace(s, "<guid>");
        s = RxHexLong.Replace(s, "<hex>");
        s = RxWinUser.Replace(s, "$1<user>");
        s = RxSecret.Replace(s, "$1=***");
        s = RxEmail.Replace(s, "<email>");
        s = RxIpv4.Replace(s, "<ip>");
        return s;
    }

    // ───────────────────────── HTTP ─────────────────────────

    private async Task<bool> PostAsync(string baseUrl, string token, string deviceId,
        string batchId, List<LogLineIn> lines, CancellationToken ct)
    {
        try
        {
            var payload = new
            {
                deviceId,
                platform = PlatformTag(),
                appVersion = Safe(() => AppInfo.Current.VersionString),
                os = Safe(() => $"{DeviceInfo.Current.Platform} {DeviceInfo.Current.VersionString}"),
                model = Safe(() => $"{DeviceInfo.Current.Manufacturer} {DeviceInfo.Current.Model}"),
                batchId,
                lines,
            };

            using var req = new HttpRequestMessage(HttpMethod.Post, $"{baseUrl}/api/logs/upload")
            {
                Content = JsonContent.Create(payload)
            };
            req.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);
            req.Headers.UserAgent.ParseAdd($"KidsSafeDesktop/{Safe(() => AppInfo.Current.VersionString)} ({PlatformTag()})");

            using var resp = await _http.SendAsync(req, ct);

            // 401 说明令牌失效（家长重置了密码 / 换了账号）：不刷日志，等下次登录写入新令牌
            if (resp.StatusCode == System.Net.HttpStatusCode.Unauthorized)
            {
                Status = "登录已失效，重新登录后再传";
                return false;
            }

            return resp.IsSuccessStatusCode;
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (Exception ex)
        {
            WarnOnce("上传失败：" + ex.Message);
            return false;
        }
    }

    private static string PlatformTag()
    {
#if ANDROID
        return "android";
#elif WINDOWS
        return "windows";
#elif IOS
        return "ios";
#elif MACCATALYST
        return "mac";
#else
        return "unknown";
#endif
    }

    private static string Safe(Func<string?> get)
    {
        try { return get() ?? "?"; }
        catch { return "?"; }
    }

    // ───────────────────────── 杂项 ─────────────────────────

    /// <summary>本机随机标识（不是硬件号，卸载重装会变），用于在后台区分设备。</summary>
    private static string DeviceId()
    {
        var id = Preferences.Get(KeyDevice, string.Empty);
        if (!string.IsNullOrWhiteSpace(id)) return id;

        id = "d" + Guid.NewGuid().ToString("n")[..15];
        Preferences.Set(KeyDevice, id);
        return id;
    }

    private static void SaveOffset(long offset)
    {
        try { Preferences.Set(KeyOffset, offset); } catch { }
    }

    private static IEnumerable<List<T>> Chunks<T>(List<T> src, int size)
    {
        for (var i = 0; i < src.Count; i += size)
            yield return src.GetRange(i, Math.Min(size, src.Count - i));
    }

    /// <summary>同样的错误一小时内只记一次，避免「上传失败」自己把自己写进日志、再触发上传。</summary>
    private void WarnOnce(string message)
    {
        var now = DateTime.Now;
        if ((now - _lastWarnAt).TotalHours < 1) return;
        _lastWarnAt = now;
        AppLog.W("日志上传", message);
    }
}

/// <summary>
/// 上报体里的一行（和服务端 Logs.cs 的 LogLineIn 对应）。
/// 字段名全小写是刻意的：序列化后就是接口字段，少一层命名策略。
/// </summary>
internal sealed class LogLineIn
{
    public string? t { get; set; }
    public int level { get; set; }
    public string? category { get; set; }
    public string? message { get; set; }
    public string? stack { get; set; }
}

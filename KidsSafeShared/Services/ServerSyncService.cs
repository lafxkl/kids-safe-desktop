using System.Net.Http.Json;
using KidsSafeDesktop.Models;

namespace KidsSafeDesktop.Services;

/// <summary>
/// 家长端服务器同步实现（共享，全平台通用）。
/// 通过 HTTP 与 KidsSafeServer 通信；断网或未配置时静默失败，不影响本地使用。
/// </summary>
public class ServerSyncService : IServerSyncService
{
    private static readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(10) };
    private readonly ISettingsService _settings;

    public string Status { get; private set; } = string.Empty;

    /// <summary>登录时使用的账号名（配对码/老密码登录时为空）。</summary>
    public string? DeviceAccount { get; private set; }

    /// <summary>服务器上的显示名（登录/注册响应里的 name），给首屏登录页写昵称用。</summary>
    public string? DisplayName { get; private set; }

    /// <summary>当前令牌是不是「儿童设备」令牌 —— 这种令牌只能拉配置，不能改。</summary>
    public bool IsDeviceToken { get; private set; }

    public bool IsConfigured
    {
        get
        {
            var c = _settings.Current;
            return c.ServerEnabled && !string.IsNullOrWhiteSpace(c.ServerUrl);
        }
    }

    public ServerSyncService(ISettingsService settings)
    {
        _settings = settings;
    }

    public async Task<bool> LoginAsync(string? username, string secret)
    {
        try
        {
            var baseUrl = Normalize(_settings.Current.ServerUrl);
            if (baseUrl is null) { Status = "请先填写服务器地址"; return false; }
            if (string.IsNullOrWhiteSpace(secret)) { Status = "请填写密码或配对码"; return false; }

            // 填了账号 → 账号密码登录（可写）；只填密码 → 老密码或 6 位配对码（只读）
            object body = string.IsNullOrWhiteSpace(username)
                ? new { pin = secret.Trim() }
                : new { username = username!.Trim(), password = secret };

            var resp = await _http.PostAsJsonAsync($"{baseUrl}/api/auth/login", body);
            if (!resp.IsSuccessStatusCode)
            {
                // 服务端会说明原因（密码错 / 配对码过期 / 尝试过多），尽量原样展示
                var err = await SafeErrorAsync(resp);
                Status = string.IsNullOrWhiteSpace(err) ? "密码错误" : err!;
                return false;
            }
            var d = await resp.Content.ReadFromJsonAsync<LoginResp>();
            if (d is null || !d.ok || string.IsNullOrEmpty(d.token))
            {
                Status = "登录失败";
                return false;
            }
            _settings.Current.ServerToken = d.token;
            await _settings.SaveAsync();

            DeviceAccount = d.user?.username;
            DisplayName = d.user?.name;
            IsDeviceToken = d.user?.device == true;
            Status = IsDeviceToken ? "已配对 ✓（只读同步）" : "已登录 ✓";
            return true;
        }
        catch (Exception ex)
        {
            Status = "连接失败：" + ex.Message;
            return false;
        }
    }

    /// <summary>服务端 401 的 JSON 里带 error 字段，读出来给界面用；失败就返回 null。</summary>
    private static async Task<string?> SafeErrorAsync(HttpResponseMessage resp)
    {
        try
        {
            var body = await resp.Content.ReadFromJsonAsync<LoginResp>();
            return body?.error;
        }
        catch { return null; }
    }

    public async Task<bool> RegisterAsync(string username, string password, string displayName)
    {
        try
        {
            var baseUrl = Normalize(_settings.Current.ServerUrl);
            if (baseUrl is null) { Status = "请先填写服务器地址"; return false; }

            var resp = await _http.PostAsJsonAsync($"{baseUrl}/api/auth/register",
                new { username = username.Trim(), password, displayName = displayName.Trim() });
            if (!resp.IsSuccessStatusCode)
            {
                var err = await SafeErrorAsync(resp);
                Status = string.IsNullOrWhiteSpace(err) ? "注册失败" : err!;
                return false;
            }

            var d = await resp.Content.ReadFromJsonAsync<LoginResp>();
            if (d is null || !d.ok || string.IsNullOrEmpty(d.token))
            {
                Status = "注册失败";
                return false;
            }

            _settings.Current.ServerToken = d.token;
            await _settings.SaveAsync();

            DeviceAccount = d.user?.username;
            DisplayName = d.user?.name;
            IsDeviceToken = false;
            Status = "注册成功 ✓";
            return true;
        }
        catch (Exception ex)
        {
            Status = "连接失败：" + ex.Message;
            return false;
        }
    }

    public async Task<bool> PullAsync()
    {
        if (!IsConfigured) { Status = "未启用服务器"; return false; }
        var token = _settings.Current.ServerToken;
        if (string.IsNullOrEmpty(token)) { Status = "请先登录"; return false; }

        try
        {
            var baseUrl = Normalize(_settings.Current.ServerUrl)!;
            var url = $"{baseUrl}/api/settings?token={Uri.EscapeDataString(token)}";
            using var resp = await _http.GetAsync(url);
            if (resp.StatusCode == System.Net.HttpStatusCode.Unauthorized)
            {
                Status = "令牌失效，请重新登录";
                return false;
            }
            if (!resp.IsSuccessStatusCode) { Status = "拉取失败（" + (int)resp.StatusCode + "）"; return false; }

            var p = await resp.Content.ReadFromJsonAsync<RemoteProfile>();
            if (p is null) { Status = "数据为空"; return false; }

            Apply(p);
            Status = "已同步 ✓ " + DateTime.Now.ToString("HH:mm");
            return true;
        }
        catch (Exception ex)
        {
            Status = "同步失败：" + ex.Message;
            return false;
        }
    }

    private void Apply(RemoteProfile p)
    {
        var c = _settings.Current;
        c.DailyLimitMinutes = p.DailyLimitMinutes;
        c.GamesEnabled = p.GamesEnabled;
        c.EnabledGames = p.EnabledGames ?? new List<string>();
        if (!string.IsNullOrWhiteSpace(p.Nickname)) c.Nickname = p.Nickname;
        if (!string.IsNullOrWhiteSpace(p.WeatherCity)) c.WeatherCity = p.WeatherCity;
        if (!string.IsNullOrWhiteSpace(p.XimalayaDefaultCategory)) c.XimalayaDefaultCategory = p.XimalayaDefaultCategory;
        if (!string.IsNullOrWhiteSpace(p.ThemeId)) c.ThemeId = p.ThemeId;

        // 在线内容由家长在服务器后台统一控制：关掉后儿童端只用离线内置内容
        c.OnlineContentEnabled = p.OnlineContentEnabled;

        // 语音提示：只在网页后台明确设过时才覆盖，null 表示「没设过」，保留设备本地值。
        // 这一段等于「家长在手机上勾一下，孩子那台下次连上就生效」。
        if (p.VoiceGuideEnabled is bool vg) c.VoiceGuideEnabled = vg;
        if (p.VoiceTwoStepConfirm is bool vt) c.VoiceTwoStepConfirm = vt;
        if (p.VoiceEarconEnabled is bool ve) c.VoiceEarconEnabled = ve;

        c.AllowedApps = p.AllowedApps
            .Where(a => !string.IsNullOrWhiteSpace(a.Name))
            .Select(a => new AppItem
            {
                Name = a.Name,
                PackageName = a.PackageName,
                LaunchTarget = a.LaunchTarget,
                Emoji = a.Emoji ?? "⭐",
                AccentColor = a.AccentColor ?? "#4C8BF5"
            })
            .ToList();

        _ = _settings.SaveAsync();
        // 云同步改了开关后，静态门面要立刻跟上，否则这次运行期间仍按旧值播报
        KidsSafeDesktop.Helpers.VoiceGuide.LoadSwitches();
        ThemeService.Instance.SetTheme(c.ThemeId);
    }

    /// <summary>规范化服务器地址：补全协议、去掉尾部斜杠。</summary>
    /// <summary>
    /// 把用户填的地址规范成可用基地址。公开给日志上传等其它服务复用 ——
    /// 少了这一步，「公网域名不带 https」会在 301 处把 POST 变成 GET。
    /// </summary>
    public static string? Normalize(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var s = raw!.Trim();
        if (!s.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
            !s.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        {
            // 公网域名默认走 https：nginx 的 80 是 301 到 443，而 HttpClient 跟随 301 时
            // 会把 POST 改成 GET，登录/注册会直接失败。局域网自建服务器仍是 http。
            s = (LooksLocal(s) ? "http://" : "https://") + s;
        }
        s = s.TrimEnd('/');
        return s;
    }

    /// <summary>判断是不是局域网/本机地址（这些默认用 http，公网域名默认 https）。</summary>
    private static bool LooksLocal(string s)
    {
        var probe = s.Contains("://", StringComparison.Ordinal) ? s : "http://" + s;
        if (!Uri.TryCreate(probe, UriKind.Absolute, out var uri)) return false;

        var host = uri.Host.ToLowerInvariant();
        if (host is "localhost" or "127.0.0.1" or "::1" or "[::1]") return true;
        if (host.StartsWith("127.") || host.StartsWith("192.168.") || host.StartsWith("10.")) return true;
        if (host.StartsWith("172."))
        {
            // 172.16.0.0 – 172.31.255.255
            var parts = host.Split('.');
            if (parts.Length > 1 && int.TryParse(parts[1], out var second) && second is >= 16 and <= 31)
                return true;
        }
        return host.EndsWith(".local") || host.EndsWith(".lan");
    }

    private class LoginResp
    {
        public bool ok { get; set; }
        public string? token { get; set; }
        public string? error { get; set; }
        public LoginUser? user { get; set; }
    }

    private class LoginUser
    {
        public string? id { get; set; }
        public string? name { get; set; }
        public string? username { get; set; }
        public bool device { get; set; }
    }
}

using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using KidsSafeDesktop.Models;
using Microsoft.Maui.Storage;

namespace KidsSafeDesktop.Services;

/// <summary>
/// 配置服务：加载/保存设置、密码哈希与校验、首启种子数据。
/// </summary>
public class SettingsService : ISettingsService
{
    private ChildSettings _current = new();
    private bool _loaded;
    private const string StorageKey = "kids_settings_v1";

    public ChildSettings Current => _current;
    public bool HasPin => !string.IsNullOrEmpty(_current.PinHash);

    public async Task LoadAsync()
    {
        if (_loaded) return;
        _loaded = true;

        try
        {
            var json = await SecureStorage.Default.GetAsync(StorageKey);
            if (!string.IsNullOrWhiteSpace(json))
            {
                var loaded = JsonSerializer.Deserialize<ChildSettings>(json);
                if (loaded is not null)
                    _current = loaded;
            }
        }
        catch (Exception ex)
        {
            // 读不出来就回默认设置 —— 但这意味着家长设好的 PIN / 白名单可能凭空消失。
            // 这是「设置没保存上」类反馈的唯一线索，必须留痕。
            KidsSafeDesktop.Helpers.AppLog.W("设置", "读取设置失败，已回退到默认设置（家长 PIN 可能失效）", ex);
            _current = new ChildSettings();
        }

        if (_current.AllowedApps.Count == 0)
            SeedDefaults();

        await RepairServerUrlAsync();
    }

    /// <summary>
    /// 启动时纠正一次服务器地址。老版本（或本机调试）存下的 <c>http://127.0.0.1:5180</c>
    /// 会让「增量更新」「日志上传」「实时下发」全部打向本机 —— 现场表现就是「一直连不上」，
    /// 而代码里的默认值一直是官方域名，只是被存下来的旧值盖住了。
    ///
    /// 只针对回环地址，局域网自建服务器（192.168.x / 10.x）原样保留。
    /// </summary>
    private async Task RepairServerUrlAsync()
    {
        try
        {
            var before = _current.ServerUrl;
            var after = KidsSafeDesktop.Helpers.AppEndpoints.PreferOfficialIfLoopback(before);

            if (string.IsNullOrEmpty(after) || string.Equals(after, before, StringComparison.Ordinal))
                return;

            _current.ServerUrl = after!;
            KidsSafeDesktop.Helpers.AppLog.I("设置",
                $"服务器地址原为「{before}」，已回落官方服务器「{after}」");

            await SaveAsync();
        }
        catch (Exception ex)
        {
            // 纠正失败不影响启动：这次先用旧值跑，下次启动再试
            KidsSafeDesktop.Helpers.AppLog.W("设置", "纠正服务器地址失败，本次仍用原值", ex);
        }
    }

    public async Task SaveAsync()
    {
        try
        {
            var json = JsonSerializer.Serialize(_current);
            await SecureStorage.Default.SetAsync(StorageKey, json);
        }
        catch (Exception ex)
        {
            // 在某些环境下安全存储不可用，退化为明文偏好设置
            KidsSafeDesktop.Helpers.AppLog.W("设置", "安全存储不可用，改用明文偏好设置保存", ex);
            try
            {
                var json = JsonSerializer.Serialize(_current);
                Preferences.Default.Set(StorageKey, json);
            }
            catch (Exception ex2)
            {
                // 两条路都断了：这次的改动会丢，重启后回到旧设置
                KidsSafeDesktop.Helpers.AppLog.E("设置", "设置保存彻底失败，本次修改重启后会丢失", ex2);
            }
        }
    }

    public bool VerifyPin(string pin) => Hash(pin) == _current.PinHash;

    public void SetPin(string pin) => _current.PinHash = Hash(pin);

    private static string Hash(string pin)
    {
        using var sha = SHA256.Create();
        var bytes = sha.ComputeHash(Encoding.UTF8.GetBytes("kids_salt_" + pin));
        var sb = new StringBuilder(bytes.Length * 2);
        foreach (var b in bytes)
            sb.Append(b.ToString("x2"));
        return sb.ToString();
    }

    /// <summary>
    /// 首启时给一个合理的默认应用集合（平台相关）。
    /// </summary>
    private void SeedDefaults()
    {
#if ANDROID
        // Android 上家长应在后台从已安装应用列表中选择；这里留空。
#elif WINDOWS
        _current.AllowedApps.Add(new AppItem { Name = "计算器", LaunchTarget = "calc.exe", Emoji = "🧮", AccentColor = "#2E7D32" });
        _current.AllowedApps.Add(new AppItem { Name = "画图", LaunchTarget = "mspaint.exe", Emoji = "🎨", AccentColor = "#AD1457" });
        _current.AllowedApps.Add(new AppItem { Name = "记事本", LaunchTarget = "notepad.exe", Emoji = "📝", AccentColor = "#1565C0" });
#endif
    }
}

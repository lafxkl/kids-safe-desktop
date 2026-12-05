using KidsSafeDesktop.Services;
using KidsSafeDesktop.Updates;
using Microsoft.Maui.ApplicationModel;
using Microsoft.Maui.Controls;
using Microsoft.Maui.Storage;

namespace KidsSafeDesktop.Helpers;

/// <summary>
/// 「有新版本了」的那个弹窗。服务端版本是唯一判据（<see cref="IUpdateService.CheckReleaseAsync"/>），
/// 本文件只负责怎么问、问几次、点了之后干什么。
///
/// 三条克制：
///   · 一次运行只问一次，而且放在首页加载完之后，不跟启动抢那几秒；
///   · 点「以后再说」会记住这个版本号，7 天内不再提；出了更新的版本才重新提；
///   · 更新失败绝不影响使用 —— 弹窗里说明白「继续用旧的也可以」，不阻塞任何入口。
/// </summary>
public static class UpdatePrompter
{
    private const string KeySkipCode = "update_skip_code";
    private const string KeySkipAt = "update_skip_at";

    /// <summary>点过「以后再说」之后，多久之内不再提同一个版本。</summary>
    private static readonly TimeSpan QuietPeriod = TimeSpan.FromDays(7);

    private static bool _askedThisRun;

    /// <summary>首页出现后调用一次即可。</summary>
    /// <param name="host">用来弹窗的页面。</param>
    /// <param name="force">家长中心手动点「检查更新」时用，跳过安静期。</param>
    public static async Task PromptIfNeededAsync(Page host, bool force = false)
    {
        if (_askedThisRun && !force) return;

        try
        {
            var update = ServiceProvider.Get<IUpdateService>();
            var notice = await update.CheckReleaseAsync();
            if (notice is null) return;

            if (!force && ShouldKeepQuiet(notice.VersionCode)) return;

            _askedThisRun = true;
            await MainThread.InvokeOnMainThreadAsync(() => ShowAsync(host, update, notice));
        }
        catch (Exception ex)
        {
            AppLog.W("更新提醒", "弹窗流程失败（已忽略）", ex);
        }
    }

    // ------------------------------------------------------------------

    private static async Task ShowAsync(Page host, IUpdateService update, ReleaseNotice notice)
    {
        var body = new System.Text.StringBuilder();
        if (!string.IsNullOrWhiteSpace(notice.Title))
            body.AppendLine(notice.Title).AppendLine();

        foreach (var h in notice.Bullets())
            body.AppendLine("· " + h);

        body.AppendLine();
        body.Append(notice.SignatureChanged
            ? "这次更新的安装包换了签名，新包要重新下载安装（先卸载旧的），孩子的日记、语音包、家长 PIN 都还在。"
            : "下载完自动更新，孩子的日记、语音包、家长 PIN 都还在，不用重新设置。");

        var accept = notice.SignatureChanged ? "去下载" : "立即更新";
        var go = await host.DisplayAlert($"发现新版本 v{notice.Version}", body.ToString(), accept, "以后再说");

        if (!go)
        {
            RememberSkip(notice.VersionCode);
            return;
        }

        // 换了签名：没法自动装，只能把官网下载页打开让家长手动装
        if (notice.SignatureChanged)
        {
            await OpenAsync(notice.DownloadUrl);
            RememberSkip(notice.VersionCode);
            return;
        }

        // 有增量补丁就走自动更新（省流量），没有就直接给下载页
        var hasPatch = await update.CheckAsync();
        if (!hasPatch)
        {
            await host.DisplayAlert("需要完整安装包",
                "这个版本还没有做增量补丁，请到下载页安装完整的安装包。\n\n装完以后，孩子的数据都还在。",
                "去打下载页", "稍后");
            await OpenAsync(notice.DownloadUrl);
            return;
        }

        var ok = await update.DownloadAsync();
        if (!ok)
        {
            await host.DisplayAlert("更新没有完成",
                "刚才的下载没有成功，但不影响继续使用，下次打开应用会自动再试一次。\n\n" +
                "急着用新版本的话，可以到下载页装完整安装包。",
                "知道了", "去打下载页");
            await OpenAsync(notice.DownloadUrl);
            return;
        }

        await host.DisplayAlert("更新已就绪",
            OperatingSystem.IsAndroid()
                ? "更新已下载好，下次打开应用会自动生效。"
                : "更新已下载好，下次关闭应用时会自动安装。",
            "知道了");
    }

    private static async Task OpenAsync(string? url)
    {
        // 服务端没配下载地址时（老服务端 / 自己搭的服务器）不能静默失败：
        // v1.23 之前 DownloadUrl 为空，家长点「去打下载页」屏幕上什么都不会发生，
        // 看起来像按钮坏了。这里一律退回官网下载页。
        var target = string.IsNullOrWhiteSpace(url) ? AppEndpoints.DownloadPage : url.Trim();
        if (!target.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
            !target.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        {
            target = AppEndpoints.OfficialSite + "/" + target.TrimStart('/');
        }

        try { await Launcher.OpenAsync(target); }
        catch (Exception ex) { AppLog.W("更新提醒", "打开下载页失败：" + target, ex); }
    }

    // ------------------------------------------------------------------

    private static bool ShouldKeepQuiet(int versionCode)
    {
        try
        {
            var skipped = Preferences.Get(KeySkipCode, 0);
            if (skipped != versionCode) return false;

            var at = Preferences.Get(KeySkipAt, string.Empty);
            if (!DateTimeOffset.TryParse(at, out var when)) return false;

            return DateTimeOffset.Now - when < QuietPeriod;
        }
        catch (Exception)
        {
            return false;
        }
    }

    private static void RememberSkip(int versionCode)
    {
        try
        {
            Preferences.Set(KeySkipCode, versionCode);
            Preferences.Set(KeySkipAt, DateTimeOffset.Now.ToString("O"));
        }
        catch (Exception)
        {
            // 记不住最多再问一次，不影响功能
        }
    }
}

using KidsSafeDesktop.Helpers;
using KidsSafeDesktop.Models;
using KidsSafeDesktop.Updates;
using Microsoft.Maui.ApplicationModel;
using Microsoft.Maui.Controls;

namespace KidsSafeDesktop.Pages;

/// <summary>
/// 应用内的「关于」页。
///
/// 为什么要有这一页：此前版本号只是家长中心底部一行灰字，开源引用又藏在「隐私与合规」
/// 的按钮里，家长想查「你们用了谁的项目」得先知道去哪儿点。商店审核与许可证（MIT / CC BY-NC）
/// 都要求这条信息在应用内**显眼可达**，所以收成一页正经的「关于」。
///
/// 页内顺序按家长的真实疑问排：这是什么（身份）→ 用了别人的什么（开源引用）→
/// 我的隐私怎么办（合规入口）→ 你们承诺不做什么 → 出问题找谁。
///
/// 开源条目正文只在 <see cref="OpenSourceContent"/> 一处维护，
/// 必须与 <c>Website/opensource.html</c>、<c>Docs/开源引用.md</c> 口径一致。
/// </summary>
public partial class AboutPage : ContentPage
{
    public AboutPage()
    {
        InitializeComponent();
        NavigationPage.SetHasNavigationBar(this, false);

        BindableLayout.SetItemTemplate(SourceHost, (DataTemplate)Resources["SourceRow"]);
        BindableLayout.SetItemsSource(SourceHost, OpenSourceContent.Items);

        var version = AppVersion.Version;
        VersionChip.Text = "v" + version;

        // 大标题已经写了应用名，这行只放版本：Android 的 BuildString 是 versionCode，
        // Windows 上是版本号本身——两者相同就不显示「构建号」，免得出现「v1.24 · 1.24」。
        var build = AppInfo.Current.BuildString;
        BuildLabel.Text = string.IsNullOrWhiteSpace(build) || build == version
            ? $"版本 v{version}"
            : $"版本 v{version} · 构建 {build}";
    }

    private async void OnBack(object? sender, EventArgs e)
    {
        if (Navigation.NavigationStack.Count > 1)
            await Navigation.PopAsync();
        else
            await Navigation.PushGuardedAsync(new ParentDashboardPage());
    }

    // ---------------- 开源引用 ----------------

    /// <summary>点清单里的任一行，进完整说明页。</summary>
    private async void OnOpenSourceTapped(object? sender, TappedEventArgs e)
        => await Navigation.PushGuardedAsync(new OpenSourcePage());

    private async void OnOpenSourcePage(object? sender, EventArgs e)
        => await Navigation.PushGuardedAsync(new OpenSourcePage());

    // ---------------- 合规与支持 ----------------

    private async void OnOpenPrivacy(object? sender, EventArgs e)
        => await Navigation.PushGuardedAsync(new PrivacyPolicyPage());

    private async void OnOpenSdk(object? sender, EventArgs e)
        => await Navigation.PushGuardedAsync(new ThirdPartySdkPage());

    private async void OnOpenChangelog(object? sender, EventArgs e)
        => await OpenUrlAsync(AppEndpoints.OfficialSite + "/changelog.html");

    private async void OnOpenSite(object? sender, EventArgs e)
        => await OpenUrlAsync(AppEndpoints.OfficialSite + "/");

    // ---------------- 检查更新 ----------------

    /// <summary>
    /// 手动检查更新。判据只有服务端清单（<see cref="IUpdateService.CheckReleaseAsync"/>）：
    /// 本机版本号高低不作数，家长自己搭的服务器可能根本没有发布记录。
    ///
    /// 有新版本就交给 <see cref="UpdatePrompter"/> 走统一弹窗——那里已经处理了
    /// 「有增量补丁就自动更新 / 没补丁就打开下载页 / 换签名要手动装」三条分支，
    /// 这里再写一遍必然走岔。
    /// </summary>
    private async void OnCheckUpdate(object? sender, EventArgs e)
    {
        var update = ServiceProvider.GetOrDefault<IUpdateService>();
        if (update is null)
        {
            await DisplayAlert("这个版本不支持在线检查",
                $"当前是 v{AppVersion.Version}。请到官网下载页看看有没有新版本。", "好的");
            return;
        }

        CheckButton.IsEnabled = false;
        CheckButton.Text = "正在检查…";
        try
        {
            var notice = await update.CheckReleaseAsync();
            if (notice is null)
            {
                await DisplayAlert("已是最新版本",
                    $"当前 v{AppVersion.Version}，服务端没有更新的正式版本。", "好的");
                return;
            }

            // force: 家长是主动点的，不受「7 天内不再提醒」的安静期限制
            await UpdatePrompter.PromptIfNeededAsync(this, force: true);
        }
        catch (Exception ex)
        {
            AppLog.W("关于页", "检查更新失败", ex);
            await DisplayAlert("检查没有完成", "网络不通或服务器暂时没有响应，不影响继续使用。", "好的");
        }
        finally
        {
            CheckButton.Text = "🔄 检查更新";
            CheckButton.IsEnabled = true;
        }
    }

    // ---------------- 工具 ----------------

    private async Task OpenUrlAsync(string url)
    {
        try
        {
            await Launcher.Default.OpenAsync(url);
        }
        catch
        {
            await DisplayAlert("无法打开浏览器", "请手动访问：\n\n" + url, "好的");
        }
    }
}

using KidsSafeDesktop.Helpers;
using KidsSafeDesktop.Models;
using Microsoft.Maui.Controls;

namespace KidsSafeDesktop.Pages;

/// <summary>
/// 应用内的「开源引用」页。
///
/// 为什么要有这一页：游戏乐园里的汤圆小游戏、占城棋、扫雷，以及首页的「题库练习」，
/// 都来自别人的项目或设计。许可证要求署名（MIT / CC BY-NC），AGPL 还要求给源码；
/// 官网上有详版，但家长在应用里翻不到，等于没履行。所以这里做一份同样口径的简版。
///
/// 内容改动请同时改 <see cref="OpenSourceContent"/>、<c>Website/opensource.html</c>
/// 与 <c>Docs/开源引用.md</c>，三处说法必须一致。
/// </summary>
public partial class OpenSourcePage : ContentPage
{
    public OpenSourcePage()
    {
        InitializeComponent();
        NavigationPage.SetHasNavigationBar(this, false);

        BindableLayout.SetItemTemplate(ItemHost, (DataTemplate)Resources["SourceCard"]);
        BindableLayout.SetItemsSource(ItemHost, OpenSourceContent.Items);
    }

    private async void OnBack(object? sender, EventArgs e)
    {
        if (Navigation.NavigationStack.Count > 1)
            await Navigation.PopAsync();
        else
            await Navigation.PushGuardedAsync(new ParentDashboardPage());
    }

    /// <summary>打开上游仓库。没核实到地址的条目不会显示这个按钮。</summary>
    private async void OnOpenUpstream(object? sender, EventArgs e)
    {
        if (sender is not Button btn || btn.BindingContext is not OpenSourceItem item) return;
        if (string.IsNullOrWhiteSpace(item.Url)) return;

        try
        {
            await Launcher.Default.OpenAsync(item.Url);
        }
        catch
        {
            await DisplayAlert("无法打开浏览器",
                "请手动访问：\n\n" + item.Url, "好的");
        }
    }

    /// <summary>
    /// 官网详版：许可证对照表、我们自己的 MIT 边界、纠错入口都在那边。
    /// 应用内空间有限，写不下的部分交给浏览器。
    /// </summary>
    private async void OnOpenWebPage(object? sender, EventArgs e)
    {
        var url = AppEndpoints.OfficialSite + "/opensource.html";
        try
        {
            await Launcher.Default.OpenAsync(url);
        }
        catch
        {
            await DisplayAlert("无法打开浏览器",
                "请手动访问：\n\n" + url, "好的");
        }
    }
}

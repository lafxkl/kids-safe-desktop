using KidsSafeDesktop.Helpers;
using Microsoft.Maui.Controls;

namespace KidsSafeDesktop.Pages;

/// <summary>
/// 网页小游戏容器：用 WebView 加载内置的网页资源。
///
/// 资源随安装包内置（Resources/Raw/Playland.zip，见 <see cref="PlaylandAssets"/>），
/// 第一次进入时释放到应用数据目录，之后直接打开本地文件——全程不联网、不需要下载。
/// 准备失败时不白屏，把原因和「重试」按钮摆在页面上——孩子看不懂，但家长一眼能处理。
///
/// 合并入口后它不再单独出现在首页，而是由「小游戏乐园」大厅点击某一款游戏进入，
/// 所以构造时要带上网页的相对路径（如 pages/plane_war.html）和显示名。
/// 不传参数时退回加载 Playland/index.html 大厅，保持旧调用仍可用。
/// </summary>
public partial class PlaylandPage : ContentPage
{
    private readonly string _gameFile;
    private bool _started;
    private bool _ready;
    private bool _loading;

    public PlaylandPage(string gameFile = "index.html", string title = "🎮 小游戏")
    {
        InitializeComponent();
        NavigationPage.SetHasNavigationBar(this, false);

        _gameFile = gameFile;
        TitleLabel.Text = title;

        GameView.Navigating += OnNavigating;
        GameView.Navigated += OnNavigated;
        ConfigurePlatformWebView();
    }

    protected override void OnAppearing()
    {
        base.OnAppearing();
        if (_started) return;
        _started = true;
        _ = LoadAsync(force: false);
    }

    /// <summary>
    /// 准备本地资源并打开游戏。失败时留在提示页上，等用户点「重试」再走一遍（force 会强制重新释放内置资源）。
    /// </summary>
    private async Task LoadAsync(bool force)
    {
        if (_loading) return;
        _loading = true;

        ShowLoading("🎮 正在打开游戏…", hint: null);
        try
        {
            var result = await PlaylandAssets.EnsureAsync(force);
            if (!result.Ok || string.IsNullOrEmpty(result.HomeUrl))
            {
                ShowError(result.Error ?? "游戏资源准备失败");
                return;
            }

            GameView.Source = new UrlWebViewSource { Url = ResolveUrl(result.HomeUrl!, _gameFile) };
            _ready = true;
        }
        catch (Exception ex)
        {
            ShowError("游戏打开失败：" + ex.Message);
        }
        finally
        {
            _loading = false;
        }
    }

    /// <summary>把 pages/xxx.html 拼到缓存目录下；传入 index.html 时直接用大厅地址。</summary>
    private static string ResolveUrl(string homeUrl, string gameFile)
    {
        if (string.IsNullOrEmpty(gameFile) || gameFile == "index.html") return homeUrl;

        var slash = homeUrl.LastIndexOf('/');
        return slash < 0 ? homeUrl : homeUrl[..(slash + 1)] + gameFile;
    }

    // ===== 提示层 =====
    private void ShowLoading(string text, string? hint)
    {
        LoadingMask.IsVisible = true;
        LoadingSpinner.IsRunning = true;
        LoadingSpinner.IsVisible = true;
        LoadingText.Text = text;

        LoadBar.IsVisible = false;
        LoadBar.Progress = 0;

        LoadingHint.Text = hint ?? string.Empty;
        LoadingHint.IsVisible = !string.IsNullOrEmpty(hint);
        LoadingHint.TextColor = Color.FromArgb("#C5CAE9");

        RetryButton.IsVisible = false;
    }

    private void ShowError(string message)
    {
        LoadingMask.IsVisible = true;
        LoadingSpinner.IsRunning = false;
        LoadingSpinner.IsVisible = false;
        LoadingText.Text = "😕 " + message;
        LoadBar.IsVisible = false;

        LoadingHint.Text = "游戏资源已内置在应用里，点「重试」再打开一次；若仍失败，可重新安装应用";
        LoadingHint.IsVisible = true;
        LoadingHint.TextColor = Color.FromArgb("#C5CAE9");

        RetryButton.IsVisible = true;
    }

    private async void OnRetry(object sender, EventArgs e) => await LoadAsync(force: true);

    // ===== 工具栏 =====
    private async void OnBack(object sender, EventArgs e)
    {
        // 网页内部有跳转时先退回上一屏，否则直接回到游戏大厅
        if (GameView.CanGoBack)
            GameView.GoBack();
        else
            await Navigation.PopAsync();
    }

    private async void OnReload(object sender, EventArgs e)
    {
        // 还没加载出来时，刷新按钮等于重试；否则交给 WebView 自己重载
        if (_ready)
            GameView.Reload();
        else
            await LoadAsync(force: true);
    }

    // ===== WebView 生命周期 =====
    private void OnNavigating(object? sender, WebNavigatingEventArgs e)
    {
        // 只放行本地文件；外链交给系统浏览器，避免在应用内打开陌生网页
        if (e.Url.StartsWith("file://", StringComparison.OrdinalIgnoreCase)) return;

        e.Cancel = true;
        _ = OpenExternalAsync(e.Url);
    }

    private async Task OpenExternalAsync(string url)
    {
        try { await Microsoft.Maui.ApplicationModel.Browser.Default.OpenAsync(url); }
        catch { /* 忽略：无法打开浏览器 */ }
    }

    private void OnNavigated(object? sender, WebNavigatedEventArgs e)
    {
        LoadingMask.IsVisible = false;

        // 网页加载完成后按当前设置刷新护眼遮罩（WebView 可能覆盖在最上层）
        EyeCare.Refresh();
    }

    // ===== 平台相关配置 =====
    private void ConfigurePlatformWebView()
    {
        GameView.HandlerChanged += (_, _) =>
        {
#if ANDROID
            if (GameView.Handler?.PlatformView is Android.Webkit.WebView awv)
            {
                var s = awv.Settings;
                s.JavaScriptEnabled = true;
                s.DomStorageEnabled = true;
                s.AllowFileAccess = true;
                s.AllowContentAccess = true;
                s.AllowFileAccessFromFileURLs = true;
                s.MediaPlaybackRequiresUserGesture = false;

                // 视口：必须让页面按 device-width 布局，否则 WebView 会用 980px 的桌面视口，
                // 页面按桌面排版后再被缩放，出现「棋盘只露一半、按钮叠在一起」。
                s.UseWideViewPort = true;
                s.LoadWithOverviewMode = false;
                s.SetSupportZoom(false);
                s.BuiltInZoomControls = false;
                s.DisplayZoomControls = false;

                // 字体缩放固定 100%：部分国产 ROM 把系统字体调大后，WebView 会跟着放大文字，
                // 结果固定像素的布局被撑破。网页自己的字号在 CSS 里定义，不需要系统再放大。
                s.TextZoom = 100;

                // 去掉滚动到边界时的蓝色辉光，避免和页面背景色冲突
                awv.OverScrollMode = Android.Views.OverScrollMode.Never;
            }
#endif
        };
    }

    protected override bool OnBackButtonPressed()
    {
        if (GameView.CanGoBack)
        {
            GameView.GoBack();
            return true;
        }
        _ = Navigation.PopAsync();
        return true;
    }
}

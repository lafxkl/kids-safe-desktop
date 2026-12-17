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
    /// <summary>标记本页的 WebView，供 Android 映射器识别（只给游戏容器套用游戏专用 WebView 参数）。</summary>
    private const string GameViewId = "playland-game";

    private readonly string _gameFile;
    private bool _started;
    private bool _ready;
    private bool _loading;

    static PlaylandPage()
    {
#if ANDROID
        // 必须挂在「Source」映射之前：Android 11+ 的 WebView 默认 AllowFileAccess=false，
        // 而 MAUI 是先把 Source 加载出去、之后才触发 HandlerChanged。
        // 资源已经解压过时 LoadAsync 很快返回，Source 会在 Handler 挂上之前设好，
        // 加载那一刻文件访问还是关的 → 页面直接显示 net::ERR_ACCESS_DENIED（时好时坏就是这个竞态）。
        // 放在映射器最前面，保证无论 Source 什么时候设，加载前文件访问和视口参数都已生效。
        Microsoft.Maui.Handlers.WebViewHandler.Mapper.PrependToMapping("Source", (handler, view) =>
        {
            if (view is WebView wv && wv.AutomationId == GameViewId)
                ApplyAndroidSettings(handler.PlatformView);
        });
#endif
    }

    public PlaylandPage(string gameFile = "index.html", string title = "🎮 小游戏")
    {
        InitializeComponent();
        NavigationPage.SetHasNavigationBar(this, false);

        _gameFile = gameFile;
        TitleLabel.Text = title;

        GameView.AutomationId = GameViewId;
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
        _ready = false;

        ShowLoading("🎮 正在打开游戏…", hint: null);
        try
        {
            var result = await PlaylandAssets.EnsureAsync(force);
            if (!result.Ok || string.IsNullOrEmpty(result.HomeUrl))
            {
                ShowError(result.Error ?? "游戏资源准备失败");
                return;
            }

            // 目标页面缺失（比如上一次释放不完整）时，强制重放一次内置资源再打开
            if (!TargetExists())
            {
                result = await PlaylandAssets.EnsureAsync(force: true);
                if (!result.Ok || string.IsNullOrEmpty(result.HomeUrl))
                {
                    ShowError(result.Error ?? "游戏资源准备失败");
                    return;
                }
                if (!TargetExists())
                {
                    ShowError("内置游戏资源不完整，请重新安装应用");
                    return;
                }
            }

            GameView.Source = new UrlWebViewSource { Url = ResolveUrl(result.HomeUrl!, _gameFile) };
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

    /// <summary>要打开的游戏页面是否已释放到本地（大厅页 index.html 由 PlaylandAssets 自己校验）。</summary>
    private bool TargetExists()
    {
        if (string.IsNullOrEmpty(_gameFile) || _gameFile == "index.html") return true;
        var path = Path.Combine(PlaylandAssets.RootPath, _gameFile.Replace('/', Path.DirectorySeparatorChar));
        return File.Exists(path);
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
        // 加载失败时不要揭开遮罩把 WebView 自带的英文报错页露给孩子，
        // 留在本页的「😕 + 重试」上，家长点一下就能重来。
        if (e.Result == WebNavigationResult.Failure || e.Result == WebNavigationResult.Timeout)
        {
            AppLog.W("游戏", $"网页加载失败：{e.Url}（{e.Result}）");
            _ready = false;
            ShowError("游戏页面没能打开，请点「重试」再试一次");
            return;
        }

        // 外链被 OnNavigating 拦下时也会来一次 Cancel，不算失败
        if (e.Result == WebNavigationResult.Cancel) return;

        _ready = true;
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
                ApplyAndroidSettings(awv);
#endif
        };
    }

#if ANDROID
    /// <summary>游戏 WebView 的 Android 端参数（文件访问 + 视口 + 字号缩放），可重复调用。</summary>
    private static void ApplyAndroidSettings(Android.Webkit.WebView awv)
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

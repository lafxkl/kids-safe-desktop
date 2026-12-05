using KidsSafeDesktop.Helpers;
using KidsSafeDesktop.Services;
using Microsoft.Maui.Controls;

namespace KidsSafeDesktop.Pages;

/// <summary>
/// 「题库练习」的容器页：把服务端的 <c>/pscg/quiz.html</c> 装进 WebView。
///
/// 为什么用网页而不是原生页面：题目排版、选项长短、解析长短都随题库变化，
/// 原生列表要写一堆自适应逻辑；网页那边家长还能自己在管理端加题型，
/// 客户端不用跟着发版。代价是必须联网 —— 界面把这一点说清楚，并给重试。
///
/// 它是「学习」入口，不进游戏乐园：游戏乐园是玩的地方，刷题是学的地方，
/// 混在一起孩子会以为这也是游戏。
/// </summary>
public partial class PscgPage : ContentPage
{
    private bool _loading;
    private bool _ready;

    public PscgPage()
    {
        InitializeComponent();
        NavigationPage.SetHasNavigationBar(this, false);

        QuizView.Navigating += OnNavigating;
        QuizView.Navigated += OnNavigated;
        ConfigurePlatformWebView();
    }

    protected override void OnAppearing()
    {
        base.OnAppearing();
        if (!_ready) _ = LoadAsync();
    }

    private async Task LoadAsync()
    {
        if (_loading) return;
        _loading = true;

        ShowLoading();
        try
        {
            var settings = ServiceProvider.GetOrDefault<ISettingsService>();
            var baseUrl = AppEndpoints.ResolveServer(settings?.Current.ServerUrl);

            if (string.IsNullOrWhiteSpace(baseUrl))
            {
                ShowError("没有设置家长服务器地址，请先到家长中心填好服务器");
                return;
            }

            // 设备号跟着地址走：成绩按设备归档，同一台设备换服务器也不会混在一起
            var url = $"{baseUrl.TrimEnd('/')}/pscg/quiz.html?d={Uri.EscapeDataString(AppDevice.Id)}&v={AppVersion.Version}";
            QuizView.Source = new UrlWebViewSource { Url = url };
        }
        catch (Exception ex)
        {
            AppLog.W("题库", "打开题库失败", ex);
            ShowError("题库打开失败：" + ex.Message);
        }
        finally
        {
            _loading = false;
        }
    }

    // ===== 提示层 =====

    private void ShowLoading()
    {
        Mask.IsVisible = true;
        Spinner.IsRunning = true;
        Spinner.IsVisible = true;
        MaskText.Text = "📚 正在打开题库…";
        MaskHint.IsVisible = false;
        RetryButton.IsVisible = false;
    }

    private void ShowError(string message)
    {
        Mask.IsVisible = true;
        Spinner.IsRunning = false;
        Spinner.IsVisible = false;
        MaskText.Text = "😕 " + message;
        MaskHint.Text = "题库在家长服务器上，需要联网。地址填错时，到家长中心 → 服务器设置里改。";
        MaskHint.IsVisible = true;
        RetryButton.IsVisible = true;
    }

    // ===== 工具栏 =====

    private async void OnBack(object sender, EventArgs e)
    {
        if (QuizView.CanGoBack)
            QuizView.GoBack();
        else
            await Navigation.PopAsync();
    }

    private async void OnRetry(object sender, EventArgs e) => await LoadAsync();

    private async void OnReload(object sender, EventArgs e)
    {
        if (_ready)
            QuizView.Reload();
        else
            await LoadAsync();
    }

    // ===== WebView 生命周期 =====

    private void OnNavigating(object? sender, WebNavigatingEventArgs e)
    {
        // 只放行自己服务器的页面；外链交给系统浏览器，避免在应用里打开陌生网页
        var url = e.Url ?? string.Empty;
        if (url.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
            url.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ||
            url.StartsWith("file://", StringComparison.OrdinalIgnoreCase))
        {
            return;
        }

        e.Cancel = true;
        _ = OpenExternalAsync(url);
    }

    private async Task OpenExternalAsync(string url)
    {
        try { await Microsoft.Maui.ApplicationModel.Browser.Default.OpenAsync(url); }
        catch { /* 忽略：无法打开浏览器 */ }
    }

    private void OnNavigated(object? sender, WebNavigatedEventArgs e)
    {
        if (e.Result == WebNavigationResult.Success)
        {
            _ready = true;
            Mask.IsVisible = false;
        }
        else if (e.Result != WebNavigationResult.Cancel)
        {
            // 连不上服务器：把原因摆出来，别让孩子对着白屏
            ShowError("连不上家长服务器");
        }

        EyeCare.Refresh();
    }

    // ===== 平台相关配置 =====

    private void ConfigurePlatformWebView()
    {
        QuizView.HandlerChanged += (_, _) =>
        {
#if ANDROID
            if (QuizView.Handler?.PlatformView is Android.Webkit.WebView awv)
            {
                var s = awv.Settings;
                s.JavaScriptEnabled = true;
                s.DomStorageEnabled = true;
                s.MediaPlaybackRequiresUserGesture = false;

                // 按 device-width 布局；页面自己做了移动端适配，不需要 WebView 再缩放
                s.UseWideViewPort = true;
                s.LoadWithOverviewMode = false;
                s.SetSupportZoom(false);
                s.BuiltInZoomControls = false;
                s.DisplayZoomControls = false;
                s.TextZoom = 100;
                awv.OverScrollMode = Android.Views.OverScrollMode.Never;
            }
#endif
        };
    }

    protected override bool OnBackButtonPressed()
    {
        if (QuizView.CanGoBack)
        {
            QuizView.GoBack();
            return true;
        }
        return base.OnBackButtonPressed();
    }
}

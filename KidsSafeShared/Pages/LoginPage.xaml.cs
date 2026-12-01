using KidsSafeDesktop.Helpers;
using KidsSafeDesktop.Services;
using Microsoft.Maui.ApplicationModel;
using Microsoft.Maui.Storage;

namespace KidsSafeDesktop.Pages;

/// <summary>
/// 首屏登录/注册页。
///
/// 产品取舍：**登录是可选的**。这个应用的核心是本地离线可用的儿童桌面，
/// 账号只用来把家长设置同步到服务器；强制登录会把「没网/不想注册」的家庭挡在门外。
/// 所以这里必须有「跳过，先离线使用」，跳过后与登录前完全一样，功能不缺。
///
/// 登录成功后把服务器显示名写成本机昵称，并把 ServerUrl / ServerToken 落盘；
/// 之后启动就看 `login_choice_made` 与令牌，不再重复弹这一页。
/// </summary>
public partial class LoginPage : ContentPage
{
    /// <summary>默认接口地址：与反馈上报、故事屋、电子课本共用同一个常量。</summary>
    private const string DefaultServer = AppEndpoints.OfficialServer;

    private readonly IAccountService _account;
    private bool _registerMode;
    private bool _busy;

    public LoginPage()
    {
        InitializeComponent();
        NavigationPage.SetHasNavigationBar(this, false);

        _account = ServiceProvider.Get<IAccountService>();

        var saved = _account.Current.ServerUrl;
        UrlEntry.Text = string.IsNullOrWhiteSpace(saved) ? DefaultServer : saved;
    }

    protected override bool OnBackButtonPressed() => true; // 首屏不允许返回启动页

    private async void OnSwitchModeClicked(object sender, EventArgs e)
    {
        if (_busy) return;
        _registerMode = !_registerMode;

        PrimaryButton.Text = _registerMode ? "注册并登录" : "登录";
        SwitchButton.Text = _registerMode ? "已有账号？去登录" : "还没有账号？去注册";
        NameLabel.IsVisible = _registerMode;
        NameEntry.IsVisible = _registerMode;
        SetStatus("", false);
        await Task.CompletedTask;
    }

    private async void OnPrimaryClicked(object sender, EventArgs e)
    {
        if (_busy) return;

        var url = (UrlEntry.Text ?? "").Trim();
        var user = (UserEntry.Text ?? "").Trim();
        var pass = PassEntry.Text ?? "";
        var name = (NameEntry.Text ?? "").Trim();

        if (url.Length == 0) { SetStatus("请填写服务器地址", true); return; }
        if (user.Length == 0) { SetStatus("请填写账号", true); return; }
        if (pass.Length < 6) { SetStatus("密码至少 6 位", true); return; }

        SetBusy(true);
        SetStatus(_registerMode ? "正在注册…" : "正在登录…", false);

        try
        {
            var result = _registerMode
                ? await _account.SignUpAsync(url, user, pass, name)
                : await _account.SignInAsync(url, user, pass);

            if (!result.Ok)
            {
                SetStatus(result.Message, true);
                return;
            }

            SetStatus(result.Message, false);
            await CompleteAsync();
        }
        catch (Exception ex)
        {
            SetStatus("连接失败：" + ex.Message, true);
        }
        finally
        {
            SetBusy(false);
        }
    }

    private async void OnSkipClicked(object sender, EventArgs e)
    {
        if (_busy) return;
        KidsSafeDesktop.Helpers.AppLog.I("登录", "用户选择跳过登录，进入离线模式");
        await CompleteAsync();
    }

    /// <summary>记下「已经做过选择」，再按引导状态进入向导或桌面。</summary>
    private async Task CompleteAsync()
    {
        Preferences.Set("login_choice_made", true);

        await MainThread.InvokeOnMainThreadAsync(() =>
        {
            var onboarded = Preferences.Get("onboarding_done", false);
            Page root = onboarded ? new HomePage() : new OnboardingPage();

            var page = KidsSafeDesktop.Helpers.AppNav.Create(root);
            var app = Application.Current;
            if (app is not null && app.Windows.Count > 0)
                app.Windows[0].Page = page;
        });

        await Task.CompletedTask;
    }

    private void SetBusy(bool busy)
    {
        _busy = busy;
        Busy.IsRunning = busy;
        Busy.IsVisible = busy;
        PrimaryButton.IsEnabled = !busy;
        SwitchButton.IsEnabled = !busy;
    }

    private void SetStatus(string text, bool isError)
    {
        StatusLabel.Text = text;
        StatusLabel.TextColor = isError ? Color.FromArgb("#C0392B") : Color.FromArgb("#2E7D32");
        StatusLabel.IsVisible = !string.IsNullOrEmpty(text);
    }
}

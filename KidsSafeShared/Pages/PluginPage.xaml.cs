using KidsSafeDesktop.Helpers;
using KidsSafeDesktop.Plugins;
using KidsSafeDesktop.Services;
using Microsoft.Maui.Controls.Shapes;

namespace KidsSafeDesktop.Pages;

/// <summary>
/// 插件中心（家长入口）。
///
/// 界面跟着清单长：插件声明了几个密钥就有几个输入框，写的是「联网」就先给一段数据说明。
/// 这样加新插件不用改这个页面的代码——否则每来一个插件就要发一次 App 版本。
/// </summary>
public partial class PluginPage : ContentPage
{
    private readonly IPluginService _plugins = ServiceProvider.Get<IPluginService>();

    /// <summary>每个插件的密钥输入框，key 是插件 id。「保存并试运行」时统一落盘。</summary>
    private readonly Dictionary<string, List<(PluginSecretField Field, Entry Entry)>> _secretInputs = new();

    /// <summary>已保存的密钥：渲染前一次性读出来。密文不回显，只用来判断「填过没填过」。</summary>
    private readonly Dictionary<string, string> _savedSecrets = new(StringComparer.Ordinal);

    private bool _loaded;

    public PluginPage()
    {
        InitializeComponent();
        NavigationPage.SetHasNavigationBar(this, true);
        RootLabel.Text = "插件目录：" + _plugins.RootDirectory +
                         (_plugins.RootIsExternal
                             ? "\n把带 plugin.json 的插件文件夹拷进这个目录，再点「重新扫描目录」。"
                             : "\n这个目录在应用内部，外部看不到；用电脑 adb 或重新安装应用后再试。");
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        if (_loaded) return;
        _loaded = true;
        await ReloadAsync(seed: true);
    }

    private async Task ReloadAsync(bool seed)
    {
        try
        {
            if (seed) await _plugins.SeedSamplesAsync();

            var list = await _plugins.ListAsync(refresh: true);

            // 先把已存的密钥读出来：SecureStorage 是异步的，不能在生成界面的同步代码里等它
            _savedSecrets.Clear();
            foreach (var e in list)
            {
                if (e.Manifest is null) continue;
                foreach (var f in e.Manifest.Secrets)
                {
                    var v = await _plugins.GetSecretAsync(e.Id, f.Key);
                    if (!string.IsNullOrEmpty(v)) _savedSecrets[e.Id + "/" + f.Key] = v;
                }
            }

            Render(list);
        }
        catch (Exception ex)
        {
            NavFx.Log(ex);
            Host.Children.Clear();
            Host.Children.Add(Note("插件列表加载失败：" + ex.Message, "#C62828"));
        }
    }

    private void Render(IReadOnlyList<PluginEntry> list)
    {
        Host.Children.Clear();
        _secretInputs.Clear();

        if (list.Count == 0)
        {
            Host.Children.Add(Note(
                "还没有插件。把插件目录（里面有 plugin.json）放进上面的路径，再点下面的「重新扫描」。",
                "#546E7A"));
        }
        else
        {
            foreach (var entry in list) Host.Children.Add(BuildCard(entry));
        }

        var rescan = new Button
        {
            Text = "重新扫描目录",
            FontSize = 13,
            HeightRequest = 38,
            CornerRadius = 10,
            BackgroundColor = Color.FromArgb("#ECEFF1"),
            TextColor = Color.FromArgb("#37474F"),
        };
        rescan.Clicked += async (_, _) => await ReloadAsync(seed: false);
        Host.Children.Add(rescan);
    }

    private View BuildCard(PluginEntry entry)
    {
        var stack = new VerticalStackLayout { Spacing = 8 };

        // ── 标题行：名字 + 版本 + 开关 ──
        var titleRow = new Grid { ColumnSpacing = 8 };
        titleRow.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Star));
        titleRow.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Auto));
        titleRow.ColumnDefinitions.Add(new ColumnDefinition(GridLength.Auto));

        titleRow.Add(new Label
        {
            Text = entry.Name,
            FontSize = 15,
            FontAttributes = FontAttributes.Bold,
            TextColor = Color.FromArgb("#263238"),
            VerticalOptions = LayoutOptions.Center,
        }, 0);

        titleRow.Add(new Label
        {
            Text = entry.Manifest is null ? "" : "v" + entry.Manifest.Version,
            FontSize = 11,
            TextColor = Color.FromArgb("#90A4AE"),
            VerticalOptions = LayoutOptions.Center,
        }, 1);

        var toggle = new Switch
        {
            IsToggled = _plugins.IsEnabled(entry.Id),
            OnColor = Color.FromArgb("#00897B"),
            VerticalOptions = LayoutOptions.Center,
        };
        titleRow.Add(toggle, 2);
        stack.Children.Add(titleRow);

        // ── 清单有问题：只显示原因，不给开关和输入框 ──
        if (!entry.Ok)
        {
            foreach (var err in entry.Errors) stack.Children.Add(Note("✗ " + err, "#C62828"));
            stack.Children.Add(Note("目录：" + entry.Directory, "#90A4AE"));
            return Card(stack, "#FFEBEE");
        }

        var m = entry.Manifest!;

        if (m.Description.Length > 0)
            stack.Children.Add(Note(m.Description, "#546E7A"));

        if (m.Capabilities.Contains("network"))
            stack.Children.Add(Note("🌐 联网：" + m.Privacy, "#EF6C00"));

        // ── 密钥输入 ──
        if (m.Secrets.Count > 0)
        {
            stack.Children.Add(Divider());
            var inputs = new List<(PluginSecretField, Entry)>();
            foreach (var field in m.Secrets)
            {
                var saved = _savedSecrets.ContainsKey(entry.Id + "/" + field.Key);

                stack.Children.Add(new Label
                {
                    Text = string.IsNullOrEmpty(field.Hint) ? field.Label : $"{field.Label}（{field.Hint}）",
                    FontSize = 12,
                    TextColor = Color.FromArgb("#37474F"),
                });

                var entryBox = new Entry
                {
                    IsPassword = field.Secret,
                    FontSize = 13,
                    TextColor = Color.FromArgb("#263238"),
                    BackgroundColor = Color.FromArgb("#F5F7FA"),
                    // 密文一律回填空：只提示「已保存」，避免把密钥摊在屏幕上给旁边的人看。
                    // 明文项（比如 APPID）直接显示，方便家长核对是不是抄错了。
                    Placeholder = saved
                        ? (field.Secret ? "已保存，留空则不修改" : "")
                        : field.Label,
                };
                if (saved && !field.Secret)
                    entryBox.Text = _savedSecrets[entry.Id + "/" + field.Key];

                stack.Children.Add(entryBox);
                inputs.Add((field, entryBox));
            }
            _secretInputs[entry.Id] = inputs;
        }

        // ── 试运行 ──
        stack.Children.Add(Divider());
        stack.Children.Add(new Label { Text = m.Input.Label, FontSize = 12, TextColor = Color.FromArgb("#37474F") });

        var input = m.Input.Multiline
            ? (View)new Editor
            {
                Placeholder = m.Input.Placeholder,
                HeightRequest = 76,
                FontSize = 13,
                TextColor = Color.FromArgb("#263238"),
                BackgroundColor = Color.FromArgb("#F5F7FA"),
            }
            : new Entry
            {
                Placeholder = m.Input.Placeholder,
                FontSize = 13,
                TextColor = Color.FromArgb("#263238"),
                BackgroundColor = Color.FromArgb("#F5F7FA"),
            };
        stack.Children.Add(input);

        var result = new Label
        {
            Text = "",
            FontSize = 13,
            TextColor = Color.FromArgb("#263238"),
            LineBreakMode = LineBreakMode.WordWrap,
            IsVisible = false,
        };
        stack.Children.Add(result);

        var runButton = new Button
        {
            Text = "保存并试运行",
            FontSize = 13,
            HeightRequest = 38,
            CornerRadius = 10,
            BackgroundColor = Color.FromArgb("#00897B"),
            TextColor = Colors.White,
        };
        stack.Children.Add(runButton);

        runButton.Clicked += async (_, _) =>
        {
            if (!toggle.IsToggled)
            {
                await DisplayAlert("先打开开关", "插件还处于关闭状态。打开右上角的开关后再试。", "知道了");
                return;
            }

            var text = input switch
            {
                Editor ed => ed.Text ?? "",
                Entry en => en.Text ?? "",
                _ => "",
            };
            if (m.Input.Required && string.IsNullOrWhiteSpace(text))
            {
                await DisplayAlert("还没输入", m.Input.Placeholder.Length > 0 ? m.Input.Placeholder : m.Input.Label, "好");
                return;
            }

            // 先落盘再跑：家长改了密钥却还在用旧的，会以为改配置没生效
            if (_secretInputs.TryGetValue(entry.Id, out var inputs))
            {
                foreach (var (field, box) in inputs)
                {
                    var v = box.Text ?? "";
                    // 密文留空 = 保留原值。否则「只想测一下」就会把已存的密钥清掉
                    if (field.Secret && v.Length == 0) continue;
                    await _plugins.SetSecretAsync(entry.Id, field.Key, v);
                    if (!field.Secret) _savedSecrets[entry.Id + "/" + field.Key] = v;
                }
            }

            runButton.IsEnabled = false;
            runButton.Text = "调用中……";
            result.IsVisible = true;
            result.TextColor = Color.FromArgb("#546E7A");
            result.Text = "正在请求插件服务……";
            try
            {
                var r = await _plugins.RunAsync(entry.Id, text);
                if (r.Ok)
                {
                    result.TextColor = Color.FromArgb("#263238");
                    result.Text = r.Text ?? "";
                }
                else
                {
                    result.TextColor = Color.FromArgb("#C62828");
                    var code = string.IsNullOrEmpty(r.ErrorCode) ? "" : $"[{r.ErrorCode}] ";
                    result.Text = "✗ " + code + r.Error +
                                  (r.Raw is null ? "" : "\n\n原始返回：\n" + r.Raw);
                }
            }
            catch (Exception ex)
            {
                NavFx.Log(ex);
                result.TextColor = Color.FromArgb("#C62828");
                result.Text = "✗ 出错了：" + ex.Message;
            }
            finally
            {
                runButton.IsEnabled = true;
                runButton.Text = "保存并试运行";
            }
        };

        // ── 开关：开之前先说清楚数据去哪 ──
        toggle.Toggled += async (_, e) =>
        {
            if (e.Value && m.Capabilities.Contains("network"))
            {
                var ok = await DisplayAlert("确认启用「" + m.Name + "」",
                    m.Privacy + "\n\n只有你点「试运行」时才会把输入发出去。", "启用", "取消");
                if (!ok)
                {
                    toggle.IsToggled = false;
                    return;
                }
            }
            await _plugins.SetEnabledAsync(entry.Id, e.Value);
        };

        return Card(stack, "#FFFFFF");
    }

    // ── 小工具 ──────────────────────────────────────────────

    private static Border Card(View content, string background) => new()
    {
        BackgroundColor = Color.FromArgb(background),
        StrokeThickness = 0,
        StrokeShape = new RoundRectangle { CornerRadius = 16 },
        Padding = 14,
        Content = content,
    };

    private static Label Note(string text, string color) => new()
    {
        Text = text,
        FontSize = 12,
        TextColor = Color.FromArgb(color),
        LineBreakMode = LineBreakMode.WordWrap,
    };

    private static BoxView Divider() => new()
    {
        HeightRequest = 1,
        Color = Color.FromArgb("#ECEFF1"),
        Margin = new Thickness(0, 2),
    };
}

using System.Collections;
using System.Collections.ObjectModel;
using System.Collections.Specialized;
using KidsSafeDesktop.Helpers;
using KidsSafeDesktop.Models;
using Microsoft.Maui.Controls;
using Microsoft.Maui.Devices;
using Microsoft.Maui.Layouts;

namespace KidsSafeDesktop.Controls;

/// <summary>
/// 统一的「手机桌面式」图标网格，两种布局模式自动切换：
///
/// ① 换行模式（Windows 桌面）：FlexLayout + BindableLayout，按宽度决定列数（4~8 列），
///    超出屏幕纵向滚动 —— 与改造前完全一致。
/// ② 分页模式（手机 Android/iOS）：每页放固定的「列 × 行」个图标，横向滑动翻页，
///    页面吸附 + 底部指示点，与系统桌面的操作习惯一致。
///
/// 模式判定只发生在构造函数里，WinUI 永远走 ①，因此不会重蹈
/// 「CollectionView + 动态 Span 在 WinUI 上 LayoutCycleException」的覆辙（详见 XAML 顶部注释）。
///
/// 尺寸算法统一在 <see cref="LauncherMetrics"/>，首页与各子页面共用同一份：
/// 「同宽度 ⇒ 同列数 ⇒ 同磁贴尺寸」，PC 上不会再出现两页图标不一样大。
/// </summary>
public partial class LauncherGridView : Grid
{
    /// <summary>
    /// 名称胶囊 + 磁贴上下 Margin 的单行高度预算，用于推算「一屏能放几行」。
    /// 组成：根 Grid 上下 Margin 16 + 名称胶囊上 Margin 6 + 胶囊上下 Padding 6
    /// + 一行中文文字（安卓中文字体行高约为字号的 2 倍）+ 余量，合计约 54。
    /// 旧值 46 偏小：孔位按 46 分配，实际一行却要 50+，第三行名称就会被底部裁掉。
    /// </summary>
    private const double NameRowExtra = 54;

    /// <summary>底部指示点占用的高度（含 IndicatorView 自身高度与上下 Margin），换算可用高度时要扣掉。</summary>
    private const double DotsHeight = 28;

    private readonly List<LauncherItem> _items = new();
    private readonly ObservableCollection<LauncherPage> _pages = new();

    /// <summary>是否启用横向分页（仅移动端）。</summary>
    private readonly bool _pagedMode;

    private double _tileWidth;
    private double _pageWidth;
    private double _pageHeight;
    private int _capacity;
    private bool _rebuilding;
    private bool _rebuildQueued;
    private INotifyCollectionChanged? _observed;

    public LauncherGridView()
    {
        InitializeComponent();

        // 只认移动端：Windows 保持原有的换行 + 纵向滚动观感
        _pagedMode = DeviceInfo.Platform == DevicePlatform.Android
                     || DeviceInfo.Platform == DevicePlatform.iOS;

        WrapScroll.IsVisible = !_pagedMode;
        Pager.IsVisible = _pagedMode;

        // 换行模式下 BindableLayout 动态创建子项时，立刻套用当前目标尺寸
        WrapFlex.ChildAdded += OnTileChildAdded;

        if (_pagedMode)
        {
            Pager.ItemsSource = _pages;
            Pager.PositionChanged += OnPagePositionChanged;
        }
    }

    public static readonly BindableProperty ItemsSourceProperty =
        BindableProperty.Create(nameof(ItemsSource), typeof(IEnumerable), typeof(LauncherGridView),
            propertyChanged: OnItemsSourceChanged);

    public IEnumerable ItemsSource
    {
        get => (IEnumerable)GetValue(ItemsSourceProperty);
        set => SetValue(ItemsSourceProperty, value);
    }

    private static void OnItemsSourceChanged(BindableObject bindable, object oldValue, object newValue)
    {
        if (bindable is LauncherGridView g)
            g.SetItems((IEnumerable?)newValue);
    }

    /// <summary>图标被点击时触发，携带对应的 LauncherItem。</summary>
    public event EventHandler<LauncherItem>? ItemTapped;

    /// <summary>上一次点击时间，用于手势去重（见 OnTileTapped）。</summary>
    private DateTime _lastTapAt = DateTime.MinValue;

    private async void OnTileTapped(object sender, EventArgs e)
    {
        // 磁贴上的手势同时挂在了 Grid / Frame / Label 三处：
        // 安卓上子元素会消费触摸、只触发一次；但 Windows 上 Tapped 会从子元素冒泡到父级，
        // 一次点击可能触发两次（导致连推两个页面）。这里用 400ms 去重，两端都安全。
        var now = DateTime.UtcNow;
        if ((now - _lastTapAt).TotalMilliseconds < 400) return;
        _lastTapAt = now;

        if (sender is not View view || view.BindingContext is not LauncherItem item) return;

        // 等按下去的缩放画完再抛事件：接事件的一方通常会 new 一个页面（XAML 展开占满 UI 线程），
        // 若同时进行，缩放动画会卡在半途，看起来就是「点一下先顿住」。
        await view.PopAsync(60, 90);

        try
        {
            ItemTapped?.Invoke(this, item);
        }
        catch (Exception ex)
        {
            // 页面构造/导航失败时必须留下痕迹（此前静默吞掉，表现为「点了没反应」）
            _ = NavFx.ReportAsync("打不开", ex);
        }
    }

    // ── 数据 ────────────────────────────────────────────────────────────────

    private void SetItems(IEnumerable? source)
    {
        if (_observed is not null)
        {
            _observed.CollectionChanged -= OnItemsCollectionChanged;
            _observed = null;
        }

        _items.Clear();
        if (source is not null)
            foreach (var o in source)
                if (o is LauncherItem item) _items.Add(item);

        // 换行模式：直接把集合交给 BindableLayout，增删由它自己响应
        if (!_pagedMode)
        {
            BindableLayout.SetItemsSource(WrapFlex, source);
            return;
        }

        // 分页模式：页面按「每页容量」切块，集合变了要重新切
        if (source is INotifyCollectionChanged observable)
        {
            _observed = observable;
            observable.CollectionChanged += OnItemsCollectionChanged;
        }

        RebuildPages();
    }

    private void OnItemsCollectionChanged(object? sender, NotifyCollectionChangedEventArgs e)
    {
        _items.Clear();
        if (ItemsSource is IEnumerable src)
            foreach (var o in src)
                if (o is LauncherItem item) _items.Add(item);

        // 首页的 BuildLauncher 是「先 Clear 再逐个 Add」，一次会触发 20 次事件。
        // 这里合并成一次重建，否则会连续建 20 遍页面（每个页面都要展开一遍磁贴模板）。
        if (_rebuildQueued) return;
        _rebuildQueued = true;
        Dispatcher.Dispatch(() =>
        {
            _rebuildQueued = false;
            RebuildPages();
        });
    }

    // ── 分页 ────────────────────────────────────────────────────────────────

    /// <summary>
    /// 按当前尺寸重新切页。只在「换页容量或页宽变化」时调用，避免滑动过程中反复重建。
    /// </summary>
    private void RebuildPages()
    {
        if (_rebuilding) return;
        if (_pageWidth <= 0 || _capacity <= 0) return;   // 尚未完成首次布局

        _rebuilding = true;
        try
        {
            _pages.Clear();

            for (int start = 0; start < _items.Count; start += _capacity)
            {
                var chunk = _items.GetRange(start, Math.Min(_capacity, _items.Count - start));

                // 只放数据，不放 View：模板由 CarouselView.ItemTemplate 提供
                // （详见 Models/LauncherPage 的注释，v1.25 安卓无图标就是这里踩的坑）
                _pages.Add(new LauncherPage(chunk, _tileWidth));
            }
        }
        finally
        {
            _rebuilding = false;
        }

        Dots.Count = _pages.Count;
        Dots.Position = 0;
        Dots.IsVisible = _pages.Count > 1;

        // 页面重建后回到第一页（孩子不会因为图标增减被甩到空页上）
        if (_pages.Count > 0) Pager.Position = 0;
    }

    private void OnPagePositionChanged(object? sender, PositionChangedEventArgs e)
    {
        Dots.Position = Math.Clamp(e.CurrentPosition, 0, Math.Max(0, _pages.Count - 1));
    }

    private void OnTileChildAdded(object? sender, ElementEventArgs e)
    {
        if (e.Element is View v) ApplyTileSize(v, _tileWidth);
    }

    /// <summary>
    /// 计算「每页几列几行、磁贴多大」。
    /// 列数沿用 LauncherMetrics（手机 4 列），行数由可用高度推出来（3~6 行），
    /// 若行高放不下，就把磁贴整体缩小 —— 保证一页正好一屏，孩子不会滑到一半卡住。
    ///
    /// 名称行预算（NameRowExtra=54）必须按「真实渲染高度」算：
    /// 以前按 46 分配，图标把高度吃满，第三行名称被 CarouselView 裁掉一半。
    /// 现在优先保证 3 行（首页观感不变），放不下时先缩磁贴、再退到 2 行，
    /// 任何情况下都不让名称超出页面可视区域。
    /// </summary>
    private static (int Cols, int Rows, double Tile) ComputeGrid(double width, double height)
    {
        int cols = LauncherMetrics.SpanFor(width);
        double tile = LauncherMetrics.TileFor(width);
        double minRow = LauncherMetrics.MinTile + NameRowExtra;

        int rows = (int)Math.Floor(height / (tile + NameRowExtra));
        rows = Math.Clamp(rows, 3, 6);
        // 超小可用高度（分屏/横屏小窗）连 3 行最小磁贴都放不下时，退回能放下的行数
        if (height < 3 * minRow)
            rows = Math.Max(1, (int)Math.Floor(height / minRow));

        // 按「每行实际总高」反推磁贴边长：宁可图标略小，也不裁掉底部名称
        double fit = Math.Floor(height / rows) - NameRowExtra;
        if (fit < tile) tile = Math.Max(LauncherMetrics.MinTile, fit);

        return (cols, rows, tile);
    }

    // ── 布局 ────────────────────────────────────────────────────────────────

    /// <summary>
    /// 按可用尺寸重算磁贴大小。注意：这里只改「子项尺寸」和分页结构，不会改变本控件
    /// 自身的分配尺寸（它由父级 Grid 的 * 行决定），因此不会再触发 OnSizeAllocated，
    /// 属于一次性收敛的布局，不存在反馈死循环。
    /// </summary>
    protected override void OnSizeAllocated(double width, double height)
    {
        base.OnSizeAllocated(width, height);
        if (double.IsNaN(width) || width <= 0 || double.IsNaN(height) || height <= 0) return;

        double contentWidth = width - Padding.HorizontalThickness;
        double contentHeight = height - Padding.VerticalThickness;
        if (contentWidth <= 0 || contentHeight <= 0) return;

        // ① 换行模式：只调磁贴尺寸
        if (!_pagedMode)
        {
            double tile = LauncherMetrics.TileFor(contentWidth);
            if (Math.Abs(tile - _tileWidth) < 1) return;
            _tileWidth = tile;

            foreach (var child in WrapFlex.Children)
                if (child is View v) ApplyTileSize(v, _tileWidth);
            return;
        }

        // ② 分页模式：一页一屏，先算容量再决定要不要重建页面
        double pageHeight = Math.Max(0, contentHeight - DotsHeight);
        var (cols, rows, pageTile) = ComputeGrid(contentWidth, pageHeight);

        bool changed = Math.Abs(pageTile - _tileWidth) >= 1
                       || Math.Abs(contentWidth - _pageWidth) >= 1
                       || Math.Abs(pageHeight - _pageHeight) >= 1;

        _tileWidth = pageTile;
        _pageWidth = contentWidth;
        _pageHeight = pageHeight;
        _capacity = cols * rows;

        int expected = _items.Count == 0
            ? 0
            : Math.Max(1, (int)Math.Ceiling(_items.Count / (double)_capacity));

        if (changed || _pages.Count != expected)
            RebuildPages();
    }

    /// <summary>
    /// 缩放单个磁贴。实现搬到 <see cref="LauncherTile"/>，分页模式的 LauncherPageView 也用它，
    /// 保证两种模式同一宽度下磁贴一样大。
    /// </summary>
    private static void ApplyTileSize(View tile, double size) => LauncherTile.Apply(tile, size);
}

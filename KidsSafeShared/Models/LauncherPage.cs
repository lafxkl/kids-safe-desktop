using System.Collections.Generic;

namespace KidsSafeDesktop.Models;

/// <summary>
/// 手机分页模式下的「一页图标」。
///
/// 为什么要这个类：CarouselView 的 ItemsSource 直接放 View（FlexLayout）时，
/// CarouselView 没有 ItemTemplate 就会用默认模板把元素 ToString() 出来，
/// 屏幕上看到的是一行「Microsoft.Maui.Controls.FlexLayout」——v1.25 安卓上
/// 「没有任何应用图标」就是这么来的。所以分页数据必须是纯数据模型，
/// 真正的 FlexLayout 由 CarouselView.ItemTemplate 里的 LauncherPageView 创建。
/// </summary>
public sealed class LauncherPage
{
    public LauncherPage(IReadOnlyList<LauncherItem> items, double tileSize)
    {
        Items = items;
        TileSize = tileSize;
    }

    /// <summary>本页要显示的磁贴（数量不超过「列 × 行」）。</summary>
    public IReadOnlyList<LauncherItem> Items { get; }

    /// <summary>本页磁贴边长（dp）。同一时刻所有页都一样，随屏宽/屏高重算。</summary>
    public double TileSize { get; }
}

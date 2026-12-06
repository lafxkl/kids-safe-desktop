using System.Collections.Generic;
using KidsSafeDesktop.Helpers;
using KidsSafeDesktop.Models;
using Microsoft.Maui.Controls;
using Microsoft.Maui.Layouts;

namespace KidsSafeDesktop.Controls;

/// <summary>
/// 分页模式下「一页图标」的容器（FlexLayout + BindableLayout）。
///
/// 这个控件存在的唯一原因：CarouselView 的 ItemTemplate 只能接收**数据模型**，
/// 不能直接塞一个 View。之前把 FlexLayout 直接放进 ItemsSource，CarouselView
/// 用默认模板把它们 ToString 了出来，屏幕上只剩一行
/// 「Microsoft.Maui.Controls.FlexLayout」——即安卓「没有应用图标」的 bug。
/// 现在模板里放本控件，数据是 <see cref="LauncherPage"/>，磁贴照旧由 BindableLayout 生成。
///
/// 磁贴尺寸由本控件在 ChildAdded 时套用 <see cref="LauncherTile"/>：
/// BindableLayout 生成子项不会经过外部的钩子，所以缩放必须落在这一层。
/// </summary>
public sealed class LauncherPageView : FlexLayout
{
    public static readonly BindableProperty ItemsProperty = BindableProperty.Create(
        nameof(Items), typeof(IReadOnlyList<LauncherItem>), typeof(LauncherPageView),
        propertyChanged: static (b, _, _) => ((LauncherPageView)b).SyncItems());

    public static readonly BindableProperty TileTemplateProperty = BindableProperty.Create(
        nameof(TileTemplate), typeof(DataTemplate), typeof(LauncherPageView),
        propertyChanged: static (b, _, _) => ((LauncherPageView)b).SyncItems());

    public static readonly BindableProperty TileSizeProperty = BindableProperty.Create(
        nameof(TileSize), typeof(double), typeof(LauncherPageView), 72.0,
        propertyChanged: static (b, _, _) => ((LauncherPageView)b).ApplyTileSizes());

    public LauncherPageView()
    {
        Wrap = FlexWrap.Wrap;
        Direction = FlexDirection.Row;
        JustifyContent = FlexJustify.Center;
        AlignItems = FlexAlignItems.Start;
        AlignContent = FlexAlignContent.Start;
        HorizontalOptions = LayoutOptions.Fill;
        VerticalOptions = LayoutOptions.Fill;

        // BindableLayout 生成的子项不会走外部的钩子，缩放只能落在这一层
        ChildAdded += (_, e) =>
        {
            if (e.Element is View v) LauncherTile.Apply(v, TileSize);
        };
    }

    /// <summary>本页的磁贴数据。</summary>
    public IReadOnlyList<LauncherItem>? Items
    {
        get => (IReadOnlyList<LauncherItem>?)GetValue(ItemsProperty);
        set => SetValue(ItemsProperty, value);
    }

    /// <summary>磁贴模板（与换行模式共用 LauncherGridView 里的同一份 TileTemplate）。</summary>
    public DataTemplate? TileTemplate
    {
        get => (DataTemplate?)GetValue(TileTemplateProperty);
        set => SetValue(TileTemplateProperty, value);
    }

    /// <summary>磁贴边长（dp）。</summary>
    public double TileSize
    {
        get => (double)GetValue(TileSizeProperty);
        set => SetValue(TileSizeProperty, value);
    }

    private void SyncItems()
    {
        BindableLayout.SetItemTemplate(this, TileTemplate);
        BindableLayout.SetItemsSource(this, Items);

        // 模板或数据在尺寸之后才绑定时，已经生成的子项要补一次缩放
        ApplyTileSizes();
    }

    private void ApplyTileSizes()
    {
        foreach (var child in Children)
            if (child is View v) LauncherTile.Apply(v, TileSize);
    }
}

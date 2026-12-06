using Microsoft.Maui.Controls;

namespace KidsSafeDesktop.Helpers;

/// <summary>
/// 把一个磁贴（模板根 Grid + 内部 Frame / 图标 / 名称）整体缩放到目标宽度。
///
/// 关键：内部 Frame 与图标必须一起缩放，否则 Frame 的固定宽度会把磁贴撑大，
/// 导致「算出来 4 列、实际只排得下 3 列」（安卓手机上就是这样挤成 3 列的）。
///
/// 换行模式（Windows）与分页模式（手机）共用这一份，保证同一宽度下磁贴一样大。
/// </summary>
public static class LauncherTile
{
    /// <summary>
    /// 应用到单个磁贴。传进来的必须是 <c>TileTemplate</c> 的根元素（Grid）。
    /// </summary>
    public static void Apply(View tile, double size)
    {
        if (size <= 0) return;

        if (tile is not Grid root) return;
        root.WidthRequest = size;
        // 行高锁定成磁贴尺寸：单元格被拉高时图标也不会被拉成竖长条
        if (root.RowDefinitions.Count > 0)
            root.RowDefinitions[0].Height = new GridLength(size);

        if (root.Children.Count > 0 && root.Children[0] is Frame frame)
        {
            frame.WidthRequest = size;
            frame.HeightRequest = size;
            // 33% 圆角 = 现代「squircle」观感（与首页 HomePage 保持一致）
            frame.CornerRadius = (float)Math.Round(size * 0.33);

            if (frame.Content is Grid inner)
            {
                double iconSize = Math.Round(size * 0.62);
                double emojiSize = Math.Round(size * 0.52);
                foreach (var e in inner.Children)
                {
                    switch (e)
                    {
                        case Image img:
                            img.WidthRequest = iconSize;
                            img.HeightRequest = iconSize;
                            break;
                        case Label lb:
                            lb.FontSize = emojiSize;
                            break;
                    }
                }
            }
        }

        // 名称现在包在圆角 Border（胶囊底）里，需要取到里面的 Label 再调字号
        if (root.Children.Count > 1)
        {
            var nameHost = root.Children[1] as Border;
            Label? name = root.Children[1] as Label ?? nameHost?.Content as Label;
            if (name is not null)
                name.FontSize = Math.Max(10.5, Math.Round(size * 0.145));
        }
    }
}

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

        // 名称字号：按「磁贴宽度 + 名称字数」自适应。
        // 以前固定 0.145×边长，加上父布局只给了胶囊不到磁贴宽度的可用空间，
        // 4 个汉字的名字只能放下 3 个（游戏乐园→游戏乐）。现在胶囊横向撑满磁贴，
        // 字号再按字数收一点，4~5 个汉字保证一行完整显示；特别长的外部应用名
        // 才交给 MaxLines=2 换行（下限 8dp，避免小到看不清）。
        if (root.Children.Count > 1 && root.Children[1] is Border nameHost
            && nameHost.Content is Label name)
        {
            double baseFont = Math.Max(9.5, Math.Round(size * 0.135));
            // 胶囊左右各 2dp 外边距 + 4dp 内边距
            double innerWidth = Math.Max(24, size - 4 - 8);
            double units = 0;
            foreach (char ch in name.Text ?? string.Empty)
                units += ch >= 0x2E80 ? 1.0 : 0.56;   // 汉字按 1 字宽，字母数字按 0.56 字宽估算
            if (units > 0.1)
                baseFont = Math.Min(baseFont, innerWidth / units);
            name.FontSize = Math.Max(8.0, Math.Floor(baseFont * 2) / 2);
        }
    }
}

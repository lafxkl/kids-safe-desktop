using Microsoft.Maui.Storage;

namespace KidsSafeDesktop.Helpers;

/// <summary>
/// 本机标识（不是硬件号，卸载重装会变）。
///
/// 为什么放在这里而不是各功能各存一份：题库的答题记录、日志上传统计都按设备归档，
/// 两处用不同的 Id 会让「这是同一台设备吗」永远对不上。存储键沿用日志上传最早用的那个，
/// 升级上来的设备不需要迁移。
/// </summary>
public static class AppDevice
{
    private const string Key = "log_upload.device_id";

    private static string? _cached;

    public static string Id
    {
        get
        {
            if (!string.IsNullOrEmpty(_cached)) return _cached;

            try
            {
                var id = Preferences.Get(Key, string.Empty);
                if (string.IsNullOrWhiteSpace(id))
                {
                    id = "d" + Guid.NewGuid().ToString("n")[..15];
                    Preferences.Set(Key, id);
                }
                _cached = id;
                return id;
            }
            catch (Exception)
            {
                // Preferences 不可用（极少数沙箱环境）时退化成进程内 Id：
                // 成绩记不住也不能让页面打不开
                return _cached ??= "d" + Guid.NewGuid().ToString("n")[..15];
            }
        }
    }
}

namespace KidsSafeDesktop.Services;

/// <summary>
/// 运行日志自动上传。
///
/// 这是个**默认关闭**的功能，理由不是技术而是边界：
/// 日志里有设备型号、页面路径、异常堆栈，虽然脱敏过，但「不打招呼就传走」在儿童产品上
/// 是不能接受的。开关放在家长设置 → 诊断日志，文案写明传什么、传到哪、用来干什么。
/// </summary>
public interface ILogUploadService
{
    /// <summary>家长是否打开上传（持久化到偏好项，默认 false）。</summary>
    bool Enabled { get; set; }

    /// <summary>当前状态，给诊断页显示一行文字。</summary>
    string Status { get; }

    /// <summary>最近一次成功上传的时间（本地时间）。</summary>
    DateTime? LastUploadAt { get; }

    /// <summary>本次会话累计上传行数。</summary>
    int UploadedLines { get; }

    /// <summary>启动定时器（幂等，重复调用只生效一次）。</summary>
    void Start();

    /// <summary>停止定时器。</summary>
    void Stop();

    /// <summary>立刻上传一次（诊断页的「立即上传」按钮）。返回本次上传行数。</summary>
    Task<int> UploadNowAsync();
}

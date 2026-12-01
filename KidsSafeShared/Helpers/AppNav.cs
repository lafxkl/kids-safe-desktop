using Microsoft.Maui.Controls;

namespace KidsSafeDesktop.Helpers;

/// <summary>
/// 根导航页的创建点。
///
/// 全项目有 4 处 <c>new NavigationPage(root)</c>（启动页、登录、首次设置、隐私同意），
/// 语音提示的「进入/返回」事件必须挂在**每一处**，否则换个入口进来就没有声音。
/// 与其在四个地方各写一遍 <see cref="VoiceGuide.Attach"/>，不如收口到这里——
/// 以后新增入口只要用 <see cref="Create"/>，不会漏。
/// </summary>
public static class AppNav
{
    /// <summary>创建根导航页并挂上语音提示。</summary>
    public static NavigationPage Create(Page root)
    {
        var nav = new NavigationPage(root);
        try
        {
            VoiceGuide.Attach(nav);
        }
        catch (Exception ex)
        {
            // 挂不上只是没语音，不能让整个 App 起不来
            AppLog.W("语音", "导航挂接失败", ex);
        }
        return nav;
    }
}

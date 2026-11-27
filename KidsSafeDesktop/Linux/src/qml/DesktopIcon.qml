import QtQuick

/*
 * 桌面上的一个图标（图标 + 名字）。
 *
 * 单击就打开，不等双击。双击是成人习惯，七八岁的孩子经常两次点击间隔太长、
 * 或者手一抖拖动了几个像素，结果「点了没反应」。所以这里单击直接激活，
 * 代价是无法「选中」图标 —— 但桌面上的图标只有 4 个，也不需要框选。
 *
 * 底座用半透明白 + 一点阴影，因为壁纸是渐变的暖色：纯白会在浅色区域糊成一团，
 * 纯透明又会在深色区域看不见。
 */
Item {
    id: root

    property string label: ""
    property string glyph: "folder"
    /*
     * 系统图标（.desktop 的 Icon 字段），由 C++ 的 ThemeIconProvider 渲染。
     *
     * 外部应用没有我们的 glyph 名字，只有这一串主题图标名；给了就优先显示它，
     * 拿不到（主题缺图标、字段为空）再退回 glyph 手绘。这样「全部应用」抽屉
     * 里，自家应用和外部应用是同一套白底圆角底座，不会一半方一半圆。
     */
    property string iconName: ""
    property color accent: "#3B82F6"
    property bool hovered: false

    signal activated()

    /*
     * 在图标上按了右键。
     *
     * 不带坐标：桌面那边要把菜单弹在图标旁边，用 item.mapToItem 自己算更准
     * （图标有缩放、有布局偏移，把本地坐标传出去反而容易算歪）。固定工具
     * （文件管理器 / 终端 / 任务管理器 / 全部应用）不接这个信号 —— 它们不是
     * 磁盘上的东西，改名和删除对它们没有意义。
     */
    signal contextRequested()

    implicitWidth: 96
    implicitHeight: 104

    // 悬停时整体轻微放大 + 图标底座加深，给出「可以点」的反馈。
    // 缩放锚在顶部，否则放大会把下面的文字往上顶。
    scale: hovered ? 1.06 : 1.0
    Behavior on scale {
        NumberAnimation { duration: 110; easing.type: Easing.OutCubic }
    }

    Rectangle {
        id: tile

        anchors.horizontalCenter: parent.horizontalCenter
        anchors.top: parent.top
        width: 64
        height: 64
        radius: 18
        color: root.hovered ? "#FFFFFF" : "#F2FFFFFF"
        border.width: 1
        border.color: root.hovered ? "#FFFFFF" : "#66FFFFFF"

        // 底部一点投影，让图标从壁纸上「浮」起来
        Rectangle {
            anchors.fill: parent
            anchors.margins: -1
            z: -1
            radius: parent.radius + 1
            color: "#16000000"
        }

        // 外部应用的真实图标。visible 绑的是 status，没加载出来时下面那个
        // GlyphIcon 自动接管，不会出现「白方块 + 空白」。
        Image {
            id: appIcon

            anchors.centerIn: parent
            width: 38
            height: 38
            sourceSize.width: 76
            sourceSize.height: 76
            fillMode: Image.PreserveAspectFit
            asynchronous: true
            smooth: true
            // 图标名可能含空格 / 中文，必须编码后再拼进 image:// URL
            source: root.iconName.length > 0
                    ? "image://theme/" + encodeURIComponent(root.iconName)
                    : ""
            visible: root.iconName.length > 0 && status === Image.Ready
        }

        GlyphIcon {
            anchors.centerIn: parent
            visible: !appIcon.visible
            name: root.glyph
            width: 34
            height: 34
            color: root.accent
        }
    }

    Text {
        anchors.top: tile.bottom
        anchors.topMargin: 7
        anchors.horizontalCenter: parent.horizontalCenter
        width: parent.width
        text: root.label
        horizontalAlignment: Text.AlignHCenter
        elide: Text.ElideRight
        font.pixelSize: 13
        font.weight: Font.DemiBold
        // 壁纸是暖浅色，白字读不出来；用深棕并加一层淡阴影，深浅区域都能看清
        color: "#4A3B32"
        style: Text.Raised
        styleColor: "#B3FFFFFF"
    }

    HoverHandler {
        id: hover
        onHoveredChanged: root.hovered = hovered
    }

    TapHandler {
        // 只认左键。单击直接打开 —— 这里不用双击，理由见头注释。
        acceptedButtons: Qt.LeftButton
        onTapped: root.activated()
    }

    // 右键：交给外面弹「打开 / 重命名 / 删除」那套菜单。
    //
    // 用 MouseArea 而不是第二个 TapHandler：MouseArea 在**按下**的那一刻就
    // 拿走右键，桌面那层全屏右键 MouseArea 因此收不到。TapHandler 要等手势
    // 判定完才 accept，中间那几帧可能已经被下面那层接走了 —— 表现就是
    // 「右键图标弹出的是桌面菜单」。只声明 RightButton，所以它不看左键，
    // 左键照旧交给上面的 TapHandler（单击打开）。
    MouseArea {
        anchors.fill: parent
        acceptedButtons: Qt.RightButton
        onPressed: root.contextRequested()
    }
}

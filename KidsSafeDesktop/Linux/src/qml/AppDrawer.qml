import QtQuick
import QtQuick.Layouts

/*
 * 「全部应用」抽屉。
 *
 * 为什么不做成再推一页（HomePage）：桌面是「一台电脑」，点「全部应用」却整页
 * 换成一个问候语 + 天气 + 彩色横幅的页面，视觉和操作都断了 —— 孩子会以为
 * 自己进了另一个软件。抽屉是从底部升起来的一层，桌面还在背后，收起就回来，
 * 和真电脑的启动器、手机的应用抽屉是同一个心智模型。
 *
 * 图标也用桌面那一套（DesktopIcon：白底圆角 + 手绘图标 + 深棕名字），
 * 而不是首页那排 84px 的彩色色块 —— 两个地方摆的是同一批应用，
 * 长相不该换一套。
 *
 * 层叠关系（重要）：
 *   z 比顶栏（900）和程序坞（900）低，比窗口（≤400）和桌面图标（2）高。
 *   于是遮罩把桌面压暗、抽屉盖住窗口，而顶栏和程序坞仍然亮着、仍然能点 ——
 *   和 macOS 启动器把 Dock 留在前面是一个意思。抽屉面板的底边也停在程序坞
 *   上方，不压住它。
 *
 * 收起时 visible 为 false（不是只把 opacity 归零）：一块铺满屏幕、能吃掉
 * 点击的透明遮罩留在桌面上是最难查的一类 bug。visible 绑在遮罩的实际
 * opacity 上，淡出动画跑完才彻底让开。
 */
Item {
    id: drawer

    /// 打开 / 收起。外部只改这一个属性，动画自己会跟上。
    property bool open: false

    /// 应用列表，每一项：{ label, glyph, iconName, accent, url | exec, name }
    /// 由桌面组装（内置的几个 + 家长放行的外部应用），本组件只负责画。
    property var apps: []

    /// 用户点了某一项。打开页面 / 拉起外部应用由桌面做，本组件不碰导航。
    signal activated(var entry)

    anchors.fill: parent

    // 打开时立刻可见（不能等遮罩 opacity 涨过阈值，会闪一帧空白）；
    // 收起后要等淡出跑完才隐藏，否则面板还在半路就消失。
    visible: open || scrim.opacity > 0.001

    /*
     * 尺寸全在这里算一次，面板和网格都读它。
     *
     * 宽度封顶 760（≈7 格）：内置只有 5 个应用，铺成 1040 宽的全幅面板会得到
     * 「左边一排图标 + 右边一大片空」，像做坏了的弹窗。760 是一个「抽屉」该有
     * 的宽度 —— 应用多了靠加行、滚动，而不是把面板越拉越宽。
     *
     * 高度按「行数」长，不写死一个 470 的大壳子；超过窗口 62% 才滚动。
     */
    readonly property real panelWidth: Math.min(width - 96, 760)
    readonly property int columns: Math.max(4, Math.floor((panelWidth - 44) / 104))
    readonly property int rows: Math.max(1, Math.ceil(Math.max(1, apps.length) / columns))
    // 111 = 头部（24 + 38 + 14 + 1 + 16）+ 底部留白 18
    readonly property real panelHeight: Math.max(252, 111 + rows * 116)

    // ------------------------------------------------------------------
    // 遮罩：点空白处收起
    // ------------------------------------------------------------------
    Rectangle {
        id: scrim

        anchors.fill: parent
        // 暖深棕而不是纯黑：整块界面是奶油色系，纯黑压上去会发灰发脏
        color: "#662A1D12"
        opacity: drawer.open ? 1 : 0

        Behavior on opacity {
            // 和面板的滑出时长对齐（260）：遮罩先淡完的话，visible 会先变 false，
            // 面板还在半路就被切掉，收起的动作会「缺一截」。
            NumberAnimation { duration: 260; easing.type: Easing.OutCubic }
        }

        TapHandler {
            acceptedButtons: Qt.LeftButton
            onTapped: drawer.open = false
        }
    }

    // ------------------------------------------------------------------
    // 抽屉本体
    // ------------------------------------------------------------------
    Rectangle {
        id: panel

        x: Math.round((parent.width - width) / 2)
        width: drawer.panelWidth
        height: Math.min(drawer.height * 0.62, drawer.panelHeight)

        /*
         * 收起时把面板整个挪到窗口下沿之外（y > parent.height），配合透明度
         * 一起收。用 y 而不是 height 做动画：改高度会让里面 GridView 的
         * 每帧都重新布局，格子会跟着抖。
         */
        y: drawer.open ? parent.height - 104 - height : parent.height + 24

        radius: 28
        color: "#FDF7EE"
        border.width: 1
        border.color: "#FFFFFF"
        opacity: drawer.open ? 1 : 0

        Behavior on y {
            NumberAnimation { duration: 260; easing.type: Easing.OutCubic }
        }
        Behavior on opacity {
            NumberAnimation { duration: 160; easing.type: Easing.OutCubic }
        }

        // 投影：抽屉是浮在桌面上的，没阴影会和壁纸糊在一起
        Rectangle {
            anchors.fill: parent
            anchors.margins: -3
            z: -1
            radius: parent.radius + 3
            color: "#1F000000"
        }

        /*
         * 吞掉面板上的空点击。
         *
         * Rectangle 本身不接收鼠标事件，面板的留白处（标题两侧、格子之间）
         * 原本会穿透到下面的遮罩，一松手抽屉就收了 —— 孩子点两格的空隙也会
         * 「莫名其妙自己关上」。这个 handler 不做事，只把点抢在面板这一层。
         */
        TapHandler {
            acceptedButtons: Qt.LeftButton
        }

        RowLayout {
            id: header

            anchors.top: parent.top
            anchors.left: parent.left
            anchors.right: parent.right
            anchors.topMargin: 24
            anchors.leftMargin: 28
            anchors.rightMargin: 22
            height: 38
            spacing: 12

            Text {
                Layout.alignment: Qt.AlignVCenter
                text: "全部应用"
                font.pixelSize: 21
                font.weight: Font.Bold
                color: "#4A3B32"
            }

            Text {
                Layout.alignment: Qt.AlignVCenter
                text: "点一下就能打开"
                font.pixelSize: 13
                color: "#A5907D"
            }

            // 把「收起」推到最右边
            Item {
                Layout.fillWidth: true
                Layout.fillHeight: true
            }

            Rectangle {
                id: closeBtn

                Layout.preferredWidth: 38
                Layout.preferredHeight: 38
                Layout.alignment: Qt.AlignVCenter
                radius: 19
                color: closeHover.hovered ? "#FFFFFF" : "#1A8A7565"

                GlyphIcon {
                    anchors.centerIn: parent
                    name: "close"
                    width: 16
                    height: 16
                    color: "#7A6759"
                }

                HoverHandler {
                    id: closeHover
                }

                TapHandler {
                    acceptedButtons: Qt.LeftButton
                    onTapped: drawer.open = false
                }
            }
        }

        // 头部和格子之间一条极淡的分隔线，比留一段空白更能说明「这是两层」
        Rectangle {
            id: divider

            anchors.top: header.bottom
            anchors.topMargin: 14
            anchors.left: parent.left
            anchors.right: parent.right
            anchors.leftMargin: 28
            anchors.rightMargin: 28
            height: 1
            color: "#14000000"
        }

        GridView {
            id: grid

            anchors.top: divider.bottom
            anchors.topMargin: 16
            anchors.left: parent.left
            anchors.right: parent.right
            anchors.bottom: parent.bottom
            anchors.leftMargin: 22
            anchors.rightMargin: 22
            anchors.bottomMargin: 18

            clip: true
            // 滚到边界就停，别做橡皮筋：孩子会把列表一直往下拽
            boundsBehavior: Flickable.StopAtBounds

            cellWidth: Math.floor((drawer.panelWidth - 44) / drawer.columns)
            cellHeight: 116
            model: drawer.apps

            delegate: DesktopIcon {
                required property var modelData

                width: grid.cellWidth
                height: grid.cellHeight

                label: modelData.label || ""
                glyph: modelData.glyph || "star"
                iconName: modelData.iconName || ""
                accent: modelData.accent || "#4C8BF5"

                onActivated: drawer.activated(modelData)
            }
        }
    }
}

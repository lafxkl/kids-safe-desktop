import QtQuick
import QtQuick.Layouts
import QtQuick.Window
import KidsSafe 1.0

/*
 * 学习世界：口算练习的年级入口。
 *
 * 对应 Windows 端的 LearnWorldPage —— 但只搬了一半，而且是刻意的一半：
 *   · 口算练习：题目由 OralGenerator.js 现场出，纯离线，一～四年级都能做；
 *   · 模拟考试：卷子和题目存在服务端题库里（ExamPaperListPage 走 SQL），
 *     Linux 版还没有那套题库接口，所以这张卡不出现，而不是做了点进去空白。
 *
 * 五年级往上同理：C# 端从五年级起改用 SQL 题库出小数/分数/有理数/方程，
 * 程序生成的四则运算撑不起那个难度。所以这里只列一～四年级，
 * 并在下面写清楚 5..9 年级为什么缺席 —— 摆一排灰卡更让人以为是坏了。
 */
Item {
    id: page

    readonly property var navWin: Window.window

    /// 一套题的数量，与 Windows 端「简单 6 / 中等 8 / 困难 10」对齐。
    property int count: 8

    Backdrop {
        anchors.fill: parent
    }

    // 只列一～四年级：这四档的题由 OralGenerator.js 现场出，纯离线。
    // 五年级往上（小数 / 分数 / 有理数 / 方程）在 C# 端走 SQL 题库，
    // Linux 版还没接那套题库 —— 与其摆一排点不动的灰卡，不如把原因写在下面。
    readonly property var grades: [
        { grade: 1, title: "一年级", sub: "20 以内 · 不进位 / 不借位", accent: "#29B6F6" },
        { grade: 2, title: "二年级", sub: "进退位 · 表内乘除 · 两步混合", accent: "#26A69A" },
        { grade: 3, title: "三年级", sub: "万以内加减 · 三位数乘一位数", accent: "#7E57C2" },
        { grade: 4, title: "四年级", sub: "三位数乘两位数 · 四则混合", accent: "#EF6C00" }
    ]

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: 26
        spacing: 16

        // ---- 顶部 ----
        RowLayout {
            Layout.fillWidth: true
            spacing: 14

            Rectangle {
                Layout.preferredWidth: backLabel.implicitWidth + 36
                Layout.preferredHeight: 48
                radius: 24
                color: "#FFFFFF"
                border.color: "#F2E1CD"
                border.width: 1

                Text {
                    id: backLabel

                    anchors.centerIn: parent
                    text: "‹ " + Settings.t("common.back")
                    font.pixelSize: 17
                    font.weight: Font.DemiBold
                    color: "#7A6759"
                }

                TapHandler {
                    onTapped: page.navWin.popPage()
                }
            }

            Rectangle {
                Layout.preferredWidth: 46
                Layout.preferredHeight: 46
                radius: 15
                color: "#29B6F6"

                GlyphIcon {
                    anchors.centerIn: parent
                    width: 26
                    height: 26
                    name: "pencil"
                    color: "white"
                }
            }

            Text {
                text: "学习世界"
                font.pixelSize: 26
                font.weight: Font.Bold
                color: "#4A3B32"
            }

            Item {
                Layout.fillWidth: true
            }

            // ---- 题量：与游戏大厅同一套三档胶囊 ----
            Repeater {
                model: [
                    { "label": "6 题", "value": 6 },
                    { "label": "8 题", "value": 8 },
                    { "label": "10 题", "value": 10 }
                ]

                Rectangle {
                    required property var modelData

                    Layout.preferredWidth: 74
                    Layout.preferredHeight: 44
                    radius: 22
                    color: page.count === modelData.value ? "#7E57C2" : "#FFFFFF"
                    border.color: page.count === modelData.value ? "#7E57C2" : "#F2E1CD"
                    border.width: 1

                    Text {
                        anchors.centerIn: parent
                        text: modelData.label
                        font.pixelSize: 16
                        font.weight: Font.DemiBold
                        color: page.count === modelData.value ? "white" : "#7A6759"
                    }

                    TapHandler {
                        onTapped: page.count = modelData.value
                    }
                }
            }
        }

        // ---- 说明 ----
        Text {
            Layout.leftMargin: 6
            text: "选一个年级开始口算，做完会帮你批改、圈出错题"
            font.pixelSize: 16
            color: "#9B8574"
        }

        // ---- 年级卡 ----
        GridLayout {
            Layout.fillWidth: true
            Layout.topMargin: 6
            columns: 4
            columnSpacing: 16
            rowSpacing: 16

            Repeater {
                model: page.grades

                Rectangle {
                    required property var modelData

                    Layout.fillWidth: true
                    Layout.preferredHeight: 132
                    radius: 22
                    color: "#FFFFFF"
                    border.width: 1
                    border.color: Qt.lighter(modelData.accent, 1.55)

                    // 顶部色条只给可用的年级，灰卡不上色，一眼能分出「能点 / 不能点」
                    Rectangle {
                        anchors.left: parent.left
                        anchors.right: parent.right
                        anchors.top: parent.top
                        height: 8
                        radius: 4
                        color: modelData.accent
                    }

                    ColumnLayout {
                        anchors.fill: parent
                        anchors.margins: 16
                        anchors.topMargin: 22
                        spacing: 4

                        Text {
                            text: modelData.title
                            font.pixelSize: 22
                            font.weight: Font.Bold
                            color: "#4A3B32"
                        }

                        Text {
                            text: modelData.sub
                            font.pixelSize: 14
                            color: "#8C7A6B"
                            elide: Text.ElideRight
                            Layout.fillWidth: true
                        }

                        Item { Layout.fillHeight: true }

                        Text {
                            text: "开始练习 ›"
                            font.pixelSize: 14
                            font.weight: Font.DemiBold
                            color: modelData.accent
                        }
                    }

                    TapHandler {
                        onTapped: {
                            page.navWin.pushPage(Qt.resolvedUrl("OralPracticePage.qml"), {
                                "grade": modelData.grade,
                                "count": page.count
                            });
                        }
                    }
                }
            }
        }

        // ---- 常驻说明：为什么只有四个年级 ----
        Rectangle {
            Layout.fillWidth: true
            Layout.preferredHeight: 64
            radius: 14
            color: "#FFF8E1"
            border.color: "#FFE082"
            border.width: 1

            Text {
                anchors.fill: parent
                anchors.leftMargin: 16
                anchors.rightMargin: 16
                verticalAlignment: Text.AlignVCenter
                text: "五年级往上要用服务端题库出题（小数 / 分数 / 方程 / 有理数），"
                      + "Linux 版还没接入这套题库，所以先只放一～四年级 —— 这几档的题是现场生成的原生题，离线也能做。"
                font.pixelSize: 15
                color: "#8D6E00"
                wrapMode: Text.WordWrap
            }
        }

        Item { Layout.fillHeight: true }
    }
}

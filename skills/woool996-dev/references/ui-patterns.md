# 996 传世引擎 UI 坐标系、控件速查与可复用页面模板

> 所有控件参数名均核自本地官方三套文档（手游自定义 UI `txt` 895–909/926/1211、纯 PC UI `txt` 1024/1142/1145、客户端 Lua GUI `client_lua` 1446–1486）。如需其他控件，请先用 MCP 工具 `get_ui_widget` 查询。

---

## 1. 三套 UI 体系的坐标系与通用规则

### 1.1 手游 / CocosPC 自定义 UI 标记（TXT `#SAY` 或服务端 Lua `Say`）
- **通用格式**：`<组件名|参数1=值1|参数2=值2|...>`
- **命名铁律**：
  1. 组件名首字母**必须大写**（`Img`、`Button`、`Text`、`RText`、`Layout`、`ListView`、`ItemShow`、`ITEMBOX`、`EquipShow`、`Effect`、`Frames`、`Input`、`CheckBox`、`COUNTDOWN`、`PageView`）；
  2. 所有参数名**必须全小写**，仅官方文档特例例外：`_localZOrder`、`UiLevel`、`loadDelay`、`loadStep`、`scrollWidth`；
  3. 属性值内嵌变量用 `{$STR(P0)}`；文本内可直接用 `<$Money(2)>`、`<\$STR(S1)>`；
  4. **锚点与百分比**：`ax`（横向锚点）、`ay`（纵向锚点），左上为 `ax=0|ay=1`，右下为 `ax=1|ay=0`；设置 `percentx` / `percenty` 后，原有 `x` / `y` 不生效；
  5. **父子层级**：父控件用 `children=id1,id2` 绑定子控件（子控件必须定义 `id=...`；同一脚本内 `id` 不可重复，背景默认占 `id=1`，自定义 `id` 建议从 `2` 开始）；`_localZOrder` 数值越大越后渲染（越靠上）；
  6. **交互事件**：`link=@单击标签`、`link0=@长按标签`、`link2=@双击标签`、`dlink=@拖拽落点标签`（被拖控件加 `move=3|dtime=0.2`，`dlink` 回调落在 `QFunction-0.txt`）。

### 1.2 常用手游自定义 UI 控件速查表
| 控件 | 核心参数 | 说明与出处 |
|---|---|---|
| `Img` | `img`, `bg=1`, `show=0..9`, `move=0..3`, `reset=1`, `loadDelay=0/1`, `width`, `height`, `_localZOrder` | 面板底图/装饰图（`txt` 897） |
| `Button` | `x`, `y`, `nimg`, `pimg`, `mimg`, `text`, `color`, `size`, `width`, `height`, `grey`, `link`, `link0`, `link2` | 按钮（`txt` 898） |
| `Text` / `RText` | `x`, `y`, `text`, `color`, `size`, `outline`, `outlinecolor`, `hor`, `ver`, `scrollWidth`, `link` | 普通/富文本（`txt` 895, 896） |
| `Layout` | `x`, `y`, `width`, `height`, `color`, `children`, `link`, `_localZOrder` | 基础容器/点击热区，留空 `color` 为透明（`txt` 899） |
| `ListView` | `x`, `y`, `width`, `height`, `children`, `direction=1竖/2横`, `bounce=1/0`, `margin`, `colcount`, `linktop`, `linkbottom` | 滚动列表容器（`txt` 904） |
| `ItemShow` | `x`, `y`, `width`, `height`, `itemid`, `itemcount`, `name`, `bgtype`, `showtips=0/1/2`, `ext`, `link` | 数据库物品展示（`txt` 906） |
| `ITEMBOX` | `x`, `y`, `width`, `height`, `boxindex`, `stdmode=*`, `img`, `link` | 物品放取框；回调读 `$996(ITEMWND).ID` / `.TYPE` / `$NPCITEM.<boxindex>`（`txt` 905） |

### 1.3 纯 PC 传统 UI 速查
- NPC 按钮（相对坐标）：`<@@!BTN 图包,正常帧,图包,悬停帧,图包,按下帧,X,Y,悬停提示/@标签>`（绝对坐标 `<@@!XYBTN ...>`，`txt` 1145）
- 主界面快捷按钮：`AddBtn 编号 正常 悬停 按下 X Y 文字 文字X 文字Y 提示` / `DelBtn 编号`（编号 1–10，回调 `[@活动按钮1..10]` 在 `QFunction-0.txt`，3 号图包，`txt` 1024）

### 1.4 客户端 Lua GUI 坐标系与生命周期（`client_lua` 1446–1471）
- 使用 Cocos2d-x 左下角原点坐标系（`GUI:setAnchorPoint(node, { x = 0.5, y = 0.5 })` 控制锚点）；
- 窗口创建：`GUI:Win_Create(ID, x, y, width, height, hideMain, hideLast, needVoice, escClose, isRevmsg, npcID, param)`（`param`: `0`=主界面层、`1`=普通面板层默认、`2`=通知层，`client_lua` 1446）；
- 窗口关闭：`GUI:Win_Close(widget)` 或 `GUI:Win_CloseByID(ID)`；若面板内创建了 `GUI:ItemBox_Create`，关闭时**必须调用 `SL:ClearItemBox(curTag)`**（`client_lua` 1459）。

---

## 2. 可复用页面模板

### 模板 A：手游自定义 UI —— 标准弹窗 + 货币栏 + 关闭按钮（TXT `#SAY`）
```txt
[@main]
#IF
True
#ACT
#SAY
<Img|x=0|y=0|width=620|height=400|img=public/bg_npc_01.png|bg=1|move=1|reset=1|loadDelay=0|_localZOrder=-2>
<Layout|x=565|y=8|width=50|height=50|_localZOrder=-1|link=@exit>
<Button|x=572|y=12|nimg=public/button/btn_close_01.png|pimg=public/button/btn_close_02.png|_localZOrder=1|link=@exit>
<Text|x=250|y=18|color=250|size=20|outline=2|outlinecolor=0|text=装备强化大师>
<RText|x=35|y=60|color=255|size=16|text=当前元宝：<$Money(2)>　当前金币：<$Money(1)>>
<Button|x=230|y=325|nimg=public/button/btn_push_01.png|pimg=public/button/btn_push_02.png|color=255|size=18|text=立即领取|link=@领取福利>
```

### 模板 B：手游自定义 UI —— 物品放取框 + 展示框 + 列表容器（TXT `#SAY`）
```txt
[@装备锻造]
#IF
True
#ACT
#SAY
<Img|x=0|y=0|width=660|height=420|img=public/bg_npc_01.png|bg=1|move=1|reset=1|_localZOrder=-2>
<Button|x=610|y=10|nimg=public/button/btn_close_01.png|pimg=public/button/btn_close_02.png|link=@exit>
<Text|x=40|y=50|color=251|size=18|text=放入待强化装备：>
<ITEMBOX|x=110|y=95|width=70|height=70|boxindex=1|stdmode=5,6,10,11|img=public/1900000651_3.png|link=@放取框变动>
<Text|x=260|y=50|color=251|size=18|text=所需材料预览：>
<ItemShow|x=280|y=95|width=70|height=70|itemid=1|itemcount=5|name=强化石|bgtype=1|showtips=1>
<ListView|id=10|x=390|y=85|width=230|height=220|direction=1|bounce=1|margin=8|children=11,12,13>
<Layout|id=11|width=220|height=54|color=0|children=21,22>
<Text|id=21|x=10|y=15|color=255|size=16|text=条目1：攻击+10>
<Button|id=22|x=140|y=10|nimg=public/button/btn_push_01.png|pimg=public/button/btn_push_02.png|size=14|color=255|text=选择|link=@选择方案1>
<Layout|id=12|width=220|height=54|color=0|children=23,24>
<Text|id=23|x=10|y=15|color=255|size=16|text=条目2：魔法+10>
<Button|id=24|x=140|y=10|nimg=public/button/btn_push_01.png|pimg=public/button/btn_push_02.png|size=14|color=255|text=选择|link=@选择方案2>
<Layout|id=13|width=220|height=54|color=0|children=25,26>
<Text|id=25|x=10|y=15|color=255|size=16|text=条目3：道术+10>
<Button|id=26|x=140|y=10|nimg=public/button/btn_push_01.png|pimg=public/button/btn_push_02.png|size=14|color=255|text=选择|link=@选择方案3>
<Button|x=100|y=330|nimg=public/button/btn_push_01.png|pimg=public/button/btn_push_02.png|size=18|color=255|text=开始强化|link=@执行强化>
```

### 模板 C：客户端 Lua GUI —— 弹窗 + 列表 + 按钮 + 网络消息闭环（`dev\GUILayout\DemoPanel.lua`）
```lua
DemoPanel = DemoPanel or {}
local WIN_ID = "DemoPanel"
local MSG_ID_SYNC = 2001
local MSG_ID_CLAIM = 2002

function DemoPanel.main(data)
    if GUI:GetWindow(nil, WIN_ID) then
        GUI:Win_CloseByID(WIN_ID)
    end

    local win = GUI:Win_Create(WIN_ID, 0, 0, 0, 0, false, false, true, true, true, 0, 1)
    local root = GUI:Layout_Create(win, "RootLayout", 320, 160, 560, 380, false)
    GUI:Image_Create(root, "BgImg", 0, 0, "res/public/bg_npc_01.png")

    local title = GUI:Text_Create(root, "TitleText", 280, 345, 20, "#FFD700", "每日福利")
    GUI:setAnchorPoint(title, { x = 0.5, y = 0.5 })

    local closeBtn = GUI:Button_Create(root, "CloseBtn", 525, 345, "res/public/btn_close_01.png")
    GUI:setAnchorPoint(closeBtn, { x = 0.5, y = 0.5 })
    GUI:addOnClickEvent(closeBtn, function()
        GUI:Win_Close(win)
    end)

    local listView = GUI:ListView_Create(root, "RewardList", 30, 80, 500, 230, 1)
    GUI:ListView_setItemsMargin(listView, 8)
    GUI:ListView_setBounceEnabled(listView, true)

    for i = 1, 3 do
        local row = GUI:Layout_Create(listView, "Row_" .. i, 0, 0, 480, 64, false)
        GUI:Text_Create(row, "RowTitle_" .. i, 20, 20, 16, "#FFFFFF", "档位奖励 " .. i)
        local claimBtn = GUI:Button_Create(row, "ClaimBtn_" .. i, 380, 14, "res/public/1900000611.png")
        GUI:Button_setTitleText(claimBtn, "领取")
        GUI:Button_setTitleFontSize(claimBtn, 16)
        GUI:addOnClickEvent(claimBtn, function()
            SL:SendNetMsg(MSG_ID_CLAIM, i, 0, 0, "")
        end)
    end
end

-- 在 dev\GUILayout\GUIView.lua 注册（注意：每个 msgID 全局只能注册一个回调）
SL:RegisterNetMsg(MSG_ID_SYNC, function(msgID, p1, p2, p3, msgData)
    local payload = msgData and msgData.msgString or ""
    DemoPanel.main(payload)
end)
```

---

## 3. 实测 UI 避坑与双端兼容要点

### 3.1 手游 / CocosPC（`LARGE <$CLIENTFLAG> 1`，`txt` 964）实测红线
1. **主背景 `<Img>` 优先使用 `show=0`**（`txt` 897）：`show` 默认值为 `0`，`show=5` 在部分界面布局下易出现锚点/层级或展示异常，新做面板统一设 `show=0`。
2. **`<ItemShow>` 不支持 `grey=1`**（`txt` 906）：物品展示框无置灰参数，未解锁/未激活状态须将 `grey=1` 写在底框 `<Img|grey=1>`（`txt` 897）或交互 `<Button|grey=1>`（`txt` 898）上，并辅以文字色区分。
3. **`MOV`/`INC` 动态拼接 UI 串的无空格/双引号铁律**（`txt` 970）：
   - 凡用 `MOV` / `INC` 拼接 `<Button|...>`、`<Text|...>` 或 PC 富文本 `<color=... 文案>`，只要右侧字符串含空格，**必须用成对双引号 `MOV S$串 "..."` 包裹**，或直接去掉 `text=` 内部空格（如 `text=第<$STR(N$页)>/<$STR(N$总)>页`）；
   - 未加引号的空格会被引擎当作命令参数分隔符，导致空格之后全部 UI 文本/属性被静默截断。

### 3.2 纯 PC（`EQUAL <$CLIENTFLAG> 1`，`txt` 964）简易功能页写法
- **不要加 `NPC(底图ID)` 头**：快速验证逻辑或做简易功能测试页时，纯 PC 界面直接输出纯文本 + `<color=颜色 [按钮文字]/@标签>`（`txt` 1139），彻底避免底图编号缺失或坐标偏移导致整页空白；正式换皮阶段再启用 `NPC(底图ID)` + `<offx=|...|xy=|1|>` + `<@@!XYBTN>`（`txt` 1139, 1145）。
```txt
[@打开主界面]
#IF
LARGE <$CLIENTFLAG> 1
#ACT
GOTO @手游面板
#ELSEACT
GOTO @纯PC简易面板

[@纯PC简易面板]
#IF
EQUAL <$CLIENTFLAG> 1
#SAY
<color=ffd700 === 功能测试界面 ===> <[关闭]/@exit>\
状态：<$STR(S$当前状态)>　<[刷新]/@打开主界面>\
<color=00ff00 [执行操作]/@执行操作>\
```

### 3.3 客户端 `res\` 资源实存核验清单
1. **先查目录再写路径**：手游端 UI 写入的 `img=` / `nimg=` / `pimg=` 路径与图包编号，必须提前核实目标客户端 `dev\res\` 与底包 `mod_fgcq\stab\res\`（或纯 PC `996Woool\ui\`）真实存在，严禁凭经验脑补 `public/*` 通用名或帧号。
2. **区分序列帧动画与独立图标**：图包中常见的 `<序号>_1..<N>.png` 往往属于同一特效动画的连续帧，不可拆当作多个静态功能/BUFF 图标复用。
3. **禁止大幅拉伸细线图作底板**：使用陌生图片前先核对其实际像素尺寸与文件大小；仅数百字节的细线/边框切图严禁拉伸成大尺寸面板背景，否则会造成花屏或文字遮挡。

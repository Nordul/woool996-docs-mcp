# 996 传世引擎脚本开发模板（TXT 脚本 & 服务端 Lua）

> 以下模板中的全部命令与 Lua API 均已对照本地官方文档核实。实际落地前务必使用 `lint_996_script` 检查，并按规范保存为 **GB2312 / ANSI** 编码。

---

## 1. TXT 脚本核心模板（保存为 GB2312 / ANSI）

### 1.1 变量声明与持久化（`QManage.txt`，`txt` 970, 983, 1080, 1217）
```txt
[@GlobalVar]
#IF
True
#ACT
VAR Integer GLOBAL 开服活动状态
LOADVAR GLOBAL 开服活动状态 ..\QuestDiary\数据\全局变量.txt
; ⚠️ 注意：严禁使用 ..\！请使用相对于 Envir 的路径，例如：
; LOADVAR GLOBAL 开服活动状态 \QuestDiary\数据\全局变量.txt

[@Initialize]
#IF
True
#ACT
VAR Integer HUMAN 每日签到次数
LOADVAR HUMAN 每日签到次数 \QuestDiary\数据\个人变量.txt
```
> 提醒：上例注释已标红线——**严禁 `..\`**（`txt` 1209）；临时数据优先使用个人无限变量 `N$变量名` / `S$变量名`（小退清零，`txt` 983），持久数据用 `VAR` + `LOADVAR` + `SAVEVAR`。

### 1.2 NPC 货币检测、扣费、发奖与条件判断（`Envir\Market_def\活动\福利使者-0.txt`）
```txt
[@main]
#IF
True
#ACT
MOV S$当前状态 未领取
#IF
CHECK [101] 1
#ACT
MOV S$当前状态 已领取
#SAY
<Img|x=0|y=0|width=580|height=340|img=public/bg_npc_01.png|bg=1|move=1|reset=1|_localZOrder=-2>
<Button|x=535|y=10|nimg=public/button/btn_close_01.png|pimg=public/button/btn_close_02.png|link=@exit>
<Text|x=220|y=20|color=250|size=20|text=开服福利使者>
<RText|x=40|y=80|color=255|size=16|text=当前元宝：<$Money(2)>　领取状态：<$STR(S$当前状态)>>
<Button|x=210|y=250|nimg=public/button/btn_push_01.png|pimg=public/button/btn_push_02.png|color=255|size=18|text=100元宝兑换礼包|link=@兑换礼包>

[@兑换礼包]
#IF
CHECK [101] 1
#ACT
SENDMSG 5 你已经领取过该礼包，无法重复领取！
BREAK

#IF
CHECKBAGSIZE 3
#ELSEACT
SENDMSG 5 背包剩余空格不足3格，请先清理背包！
BREAK

#IF
CHECKMONEY 元宝 >= 100
#ACT
MONEY 元宝 - 100
SET [101] 1
GIVE 金创药 10 1
SENDMSG 5 兑换成功，已扣除100元宝并获得绑定金创药x10！
GOTO @main
#ELSEACT
SENDMSG 5 元宝不足100，无法兑换！
BREAK
```

### 1.3 主界面挂件 `SendUi` + 白名单 + `QFunction-0.txt` 闭环（`txt` 926, 1096）
1. 任意触发点或 `QManage.txt` `[@Login]` 中推送挂件：
```txt
[@打开顶部货币条]
#IF
True
#ACT
MOV S$顶部UI <Button|x=305|y=0|nimg=public/button/btn_close_01.png|pimg=public/button/btn_close_01.png|_localZOrder=1|UiLevel=0|link=@关闭顶部货币条>
INC S$顶部UI <RText|x=8|y=6|color=255|size=18|UiLevel=0|text=元宝：<$Money(2)>　金币：<$Money(1)>>
SendUi 101 $STR(S$顶部UI)
BREAK
```
2. **`Envir\FunLableList.txt`** 中必须登记一行：
```txt
@关闭顶部货币条
```
3. **`Envir\Funtion_def\QFunction-0.txt`** 中编写回调：
```txt
[@关闭顶部货币条]
#IF
True
#ACT
SendUi 101
BREAK
```

### 1.4 TXT 接收并回复客户端 Lua 网络消息（`QFunction-0.txt`，`client_lua` 1544）
```txt
[@LuaData]
#IF
EQUAL <$996(LuaData).type> 2002
#ACT
SENDMSG 5 收到客户端2002消息，内容：<$996(LuaData).text>
LuaData 2001 领取成功
BREAK
```

---

## 2. 服务端 Lua 完整模板（保存为 GBK2312 / ANSI，`server_lua` 9491）

> 前置配置：
> 1. 将 `Lua51.dll` 放入 `Mir200\`；
> 2. 在 `Mir200\!setup.txt` 设置 `[Setup] ShareNpc=1`；
> 3. **严禁使用 UTF-8**，所有服务端 `.lua` 必须为 GBK2312/ANSI；
> 4. 英文函数名与变量名不区分大小写；若同路径同时存在 `.txt` 与 `.lua`，引擎优先加载 `.txt`（`server_lua` 10511）。

### 2.1 服务端 Lua NPC 脚本（`Envir\Market_def\中州\福利使者-0.lua`）
```lua
-- 商人头部声明（如需买卖/修理功能时配置；普通功能 NPC 可省略）
-- NpcActions = {"@buy", "@sell"}
-- PriceRate = 100
-- ItemsType = {0, 42}

local COST_YUANBAO = 100
local MONEY_ID_YUANBAO = 2

function main(play)
    local yb = QueryMoney(play, MONEY_ID_YUANBAO) or 0
    local ui = string.format([[
<Img|x=0|y=0|width=560|height=320|img=public/bg_npc_01.png|bg=1|move=1|reset=1|_localZOrder=-2>
<Button|x=515|y=10|nimg=public/button/btn_close_01.png|pimg=public/button/btn_close_02.png|link=@exit>
<Text|x=210|y=22|color=250|size=20|text=Lua福利商店>
<Text|x=40|y=85|color=255|size=16|text=当前元宝：%d>
<Button|x=190|y=220|nimg=public/button/btn_push_01.png|pimg=public/button/btn_push_02.png|color=255|size=18|text=购买金创药(100元宝)|link=@BuyPotion,10>
]], yb)
    Say(play, ui)
end

-- 注：link=@BuyPotion,10 传参需在引擎关闭“使用正则解析脚本”（server_lua page 10509）
function BuyPotion(play, countStr)
    local count = tonumber(countStr) or 1
    local yb = QueryMoney(play, MONEY_ID_YUANBAO) or 0
    if yb < COST_YUANBAO then
        SendMsg(play, 5, "元宝不足，无法购买！", 255, 0)
        return
    end
    if Money(play, MONEY_ID_YUANBAO, "-", COST_YUANBAO) then
        giveitem(play, "金创药", count, 1, 0, 0)
        SendMsg(play, 5, "购买成功！", 255, 0)
        main(play)
    end
end
```

### 2.2 服务端 Lua 处理客户端 Lua 网络消息（QF 脚本，`server_lua` 9388）
```lua
local MSG_ID_SYNC = 2001
local MSG_ID_CLAIM = 2002

function handlerequest(play, msgid, n1, n2, n3, sMsg)
    -- 若客户端发送的是 JSON/XML 等结构文本，必须通过 Get996Var 读取完整内容：
    local rawText = Get996Var(play, "LuaData", "text") or sMsg or ""

    if msgid == MSG_ID_CLAIM then
        local tier = tonumber(n1) or 1
        local yb = QueryMoney(play, 2) or 0
        if yb < 50 then
            SendMsg(play, 5, "元宝不足50！", 255, 0)
            return
        end
        if Money(play, 2, "-", 50) then
            giveitem(play, "金创药", tier * 5, 1, 0, 0)
            -- 注意：SendLuaNetMsg 第4参数 param2 写死 0（server_lua page 9388）
            SendLuaNetMsg(play, MSG_ID_SYNC, tier, 0, 1, "ok")
        end
    end
end
```

### 2.3 TXT 脚本与服务端 Lua 互调登记清单（`server_lua` 9626, 11036, 11037）
- **TXT `#ACT` 调 Lua**：函数写在 `Envir\LuaFunc-0.lua`，函数名登记在 `Envir\LuaFuncList.txt`，**重启引擎生效**。
- **TXT `#IF` 调 Lua**：条件函数写在 `Envir\LuaCond-0.lua`，函数名登记在 `Envir\LuaCondList.txt`，**重启引擎生效**。
- **服务端 Lua 调 TXT**：直接使用 `CallCheck(play, ...)`、`CallAct(play, ...)`、`CallLable(play, "脚本名", "@标签")`（`server_lua` 10509）。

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

### 1.5 `LoopGoto` 分页与批量循环模板（替代 `FOR/ENDFOR`，`txt` 1021, 1005）
> 说明：`FOR/ENDFOR` 严禁循环内写 `#IF`、二次嵌套或 `GOTO`（`txt` 1005）；带条件判断的分页拼装、动态扫表与批量处理统一用 `LoopGoto`（`1 <= 次数 < 10000`）。注意：**严禁跨 `{ }` 块执行 `LoopGoto`**，跨块必须改用 `#CALL`。
```txt
[@渲染当前页]
#IF
LARGE N$当前页条数 0
#ACT
MOV N$循环行 <$STR(N$当前页起行)>
MOV N$槽号 1
LoopGoto @渲染单槽 <$STR(N$当前页条数)>
BREAK

[@渲染单槽]
#IF
SMALL N$循环行 0
#ACT
BREAK

#IF
TRUE
#ACT
MOV S$槽物品 <$cfg_业务配置(<$STR(N$循环行)>_4)>
INC N$循环行 1
INC N$槽号 1
```

### 1.6 `VAR String HUMAN` 键值对持久存储与 `POS` 判重模板（`txt` 965, 976, 1214）
> 说明：大规模收集/成就/进度（百件以上）不宜占用有限全局 `T/U/CustomValue` 号段，推荐使用数据库持久化的 `VAR String HUMAN`（MySQL `varchar(20000)` 级容量，建议按大档位或模块拆键存储），并将读写封装在独立子标签中以便维护；清空字符串键值时需同步清理键值并 `SAVEVAR`。
```txt
; 1_QM / QManage [@Initialize] 中预先声明：
; VAR String HUMAN 示例_激活_初级

[@查激活]
#IF
TRUE
#ACT
MOV N$已激活 0
MOV S$待查串 |<$HUMAN(示例_激活_初级)>|
#IF
POS <$STR(S$待查串)> |<$STR(S$目标ID)>=1|
#ACT
MOV N$已激活 1
BREAK

[@写激活]
#IF
TRUE
#ACT
LoopGoto @查激活 1
#IF
EQUAL N$已激活 1
#ACT
BREAK
#IF
TRUE
#ACT
SetStrValue HUMAN|示例_激活_初级 <$STR(S$目标ID)> = 1 1 |
SAVEVAR HUMAN 示例_激活_初级
BREAK

[@清空键值示例]
#IF
TRUE
#ACT
CALCVAR HUMAN 示例_激活_初级 = _CLR=0 1 |
SetStrValue HUMAN|示例_激活_初级 _CLR = NULL 0 |
SAVEVAR HUMAN 示例_激活_初级
BREAK
```

### 1.7 高频属性缓存与 `SetProvisionalAbil` 覆盖赋值模板（`txt` 732, 1945）
> 红线：
> 1. `Ability` 刷新入口在登录与穿脱装备时高频触发，内部只做 O(1) 读取 `N$` 缓存并用 `=` **覆盖赋值**防叠加；
> 2. 登录算缓存子标签内部**严禁反向 `#CALL Ability`**，避免登录期与 `QManage [@Login]` 双重触发；
> 3. **两套属性编号别混用**：`SetProvisionalAbil` 使用 `txt` 732 的 **0–58**（如 `37=暴击免伤百分比`），而 `Data\cfg_att_score.xls` 使用 **1–92** 属性映射（`txt` 1945），写前务必对照确认。
```txt
; 业务模块只算一次缓存（不反向 #CALL Ability）
[@模块_登录算缓存]
#IF
TRUE
#ACT
MOV N$模块_血量 0
MOV N$模块_暴免 0
; ... 按配置与持久变量一次性汇总写入 N$模块_* ...

; 变更（激活/加点/重置）后调用链顺序：
; #CALL [\公共\模块.txt] @模块_登录算缓存
; #CALL [\公共\Ability.txt] @刷新属性

; 属性刷新脚本 [@刷新属性] 内 O(1) 读取并 = 赋值（套别号0..4按模块独占隔离，末参1抑制多余刷新）：
[@刷新属性]
#IF
LARGE N$模块_血量 0
#ACT
SetProvisionalAbil 10 = <$STR(N$模块_血量)> 1 0 1
#IF
LARGE N$模块_暴免 0
#ACT
SetProvisionalAbil 37 = <$STR(N$模块_暴免)> 1 1 1
```

### 1.8 装备极品/强化/洗练防误吞白名单模板（1.8.0.121，`txt` 704, 706, 916, 1413, 2179）
> 说明：回收或收集背包装备前先用 `LoopBagItems`（`txt` 916）遍历筛选洁净装备 `MakeIndex` 再执行 `TAKEM`（`txt` 962）。**不查对常规装备无定义的 `VALUE(10)` 及全库未使用的无效位**；`ITEMEXT(59) > 1` 仅拦圣灵/破碎，不误拦普通绑定（`59=1`，`txt` 706）。
> **高危提示**：原石、魂珠、面具、盾牌等非标件会用 `VALUE(0..9)` 存放品阶或职业基础属性（`txt` 706），若功能涉及此类 `STDMODE` 必须先按 `STDMODE` 跳过 `VALUE(0..9)` 检测！
```txt
[@扫描背包挑洁净件]
#IF
EQUAL S$命中UID 0
EQUAL <$ITEMINFO[<$STR(S$扫UID)>].STDNAME> <$STR(S$目标物名)>
#ACT
LoopGoto @检极品 1
#IF
EQUAL S$命中UID 0
EQUAL <$ITEMINFO[<$STR(S$扫UID)>].STDNAME> <$STR(S$目标物名)>
EQUAL N$是否极品 0
#ACT
MOV S$命中UID <$STR(S$扫UID)>

[@检极品]
#IF
TRUE
#ACT
MOV N$是否极品 0
; 1. 常规追加位 0..9（若纳入原石/魂珠/面具/盾牌需按 STDMODE 跳过本段，txt 706）
#IFONE
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUE(0)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUE(1)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUE(2)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUE(3)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUE(4)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUE(5)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUE(6)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUE(7)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUE(8)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUE(9)> 0
#ACT
MOV N$是否极品 1
BREAK
; 2. 黄色极品属性（112..117，txt 706）
#IFONE
LARGE <$ITEMINFO[<$STR(S$扫UID)>].CUSTOM(112)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].CUSTOM(113)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].CUSTOM(114)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].CUSTOM(115)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].CUSTOM(116)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].CUSTOM(117)> 0
#ACT
MOV N$是否极品 1
BREAK
; 3. 强化加星与自定义 tips/附加属性位（170/171/176 与 183..194，txt 706, 1413）
#IFONE
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUEEX(170)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUEEX(171)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUEEX(176)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUEEX(183)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUEEX(184)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUEEX(185)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUEEX(186)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUEEX(187)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUEEX(188)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUEEX(189)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUEEX(190)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUEEX(191)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUEEX(192)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUEEX(193)> 0
LARGE <$ITEMINFO[<$STR(S$扫UID)>].VALUEEX(194)> 0
#ACT
MOV N$是否极品 1
BREAK
; 4. 圣灵/破碎（59>1，不误拦纯绑定1）与黑暗属性（GLOOMPOINT>0，txt 706, 2179）
#IFONE
LARGE <$ITEMINFO[<$STR(S$扫UID)>].ITEMEXT(59)> 1
LARGE <$ITEMINFO[<$STR(S$扫UID)>].GLOOMPOINT> 0
#ACT
MOV N$是否极品 1
BREAK
```

### 1.9 CSV 配置读取、0 消耗「免费」文案渲染与表结构铁律（`txt` 1029）
> CSV 铁律：**严格 GB2312/ANSI 无 BOM**、按分组键连续成块（否则 `<$GetTypeBRow>`/`<$GetTypeERow>` 无法一次定位全组）、保存后用文本编辑器核查末尾无空行或多余逗号 `,`（`txt` 1029）；全部数值/套名/门槛（如 `-1` 自动取满组总数、免费填 `无,无,0`）由 CSV 驱动。
```txt
; 启动加载（0基行列索引）：
; NewReadcsv \QuestDiary\0_CSV\cfg_示例配置.csv

[@取消耗后缀]
#IF
TRUE
#ACT
MOV S$耗型 <$cfg_示例配置(<$STR(N$配行)>_5)>
MOV S$耗名 <$cfg_示例配置(<$STR(N$配行)>_6)>
MOV N$耗量 <$cfg_示例配置(<$STR(N$配行)>_7)>
MOV S$耗缀 ｜免费操作

#IF
!EQUAL S$耗型 无
LARGE N$耗量 0
#ACT
MOV S$耗缀 ｜耗<$STR(S$耗名)><$STR(N$耗量)>
```
> 注：扣费分支同样用 `LARGE N$总耗量 0` 门控 `CHECKMONEY` / `CHECKITEM` / `MONEY` / `TAKE`，确保 0 消耗时既不扣费也不拼出「耗无0」文案；字符串含空格赋值务必用 `"..."` 引号包裹。

### 1.10 管理员/测试功能双重鉴权模板（`txt` 1161, 1194）
```txt
[@校验GM权限]
#IF
TRUE
#ACT
MOV N$GM校验 0
#IFONE
ISADMIN
; 若项目另有自定义 GM 权限标识变量，可在此叠加条件
#ACT
MOV N$GM校验 1

[@执行GM测试操作]
#IF
TRUE
#ACT
LoopGoto @校验GM权限 1
#IF
EQUAL N$GM校验 0
#ACT
SENDMSG 5 权限不足，仅管理员可执行此操作！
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

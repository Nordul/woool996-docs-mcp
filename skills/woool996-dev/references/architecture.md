# 996 传世引擎前后端架构、触发链与通信协议详解

本文档严格整理自本地同步的官方三套 ShowDoc 文档（`txt` item_id=17、`server_lua` item_id=43、`client_lua` item_id=24），所有关键结论均附官方 `page_id`。

---

## 1. 服务端完整目录树与职责（`Mir200\`）

```text
Mir200\
├── !setup.txt                  # 引擎主配置（Lua 模式设 [Setup] ShareNpc=1，TXT 模式勿开）[995, 9491]
├── Lua51.dll                   # 服务端 Lua 解释器插件 [9491]
├── 996Log\                     # 引擎运行日志
├── ConLog\                     # 角色登录日志
├── Castle\                     # 沙城/城堡配置
├── Config\                     # 引擎附加配置
├── Map\                        # 地图文件
├── Notice\                     # 公告文件
└── Envir\
    ├── DB\                     # 物品/怪物/技能数据库（物品 0-99 必须为货币）[698, 1209]
    ├── Data\                   # xls/数值配置表
    ├── Merchant.txt            # 交易/功能 NPC 注册表 [1108]
    ├── Npcs.txt                # 系统管理 NPC 注册表 [1108]
    ├── FunLableList.txt        # SendUi 等特殊界面 @标签白名单 [1096, 926]
    ├── LuaFuncList.txt         # TXT #ACT 可调用的服务端 Lua 函数白名单 [11036]
    ├── LuaCondList.txt         # TXT #IF 可调用的服务端 Lua 条件白名单 [11037]
    ├── Funtion_def\
    │   └── QFunction-0.txt     # 核心功能触发脚本（或 Lua 版 QF）[858, 1076]
    ├── MapQuest_def\
    │   └── QManage.txt         # 登录与全局变量初始化脚本 [966, 1080]
    ├── Market_def\             # 交易 NPC 脚本：<路径>-<地图号>.txt（优先 .txt，无则 .lua）[1108, 10511]
    ├── Npc_def\                # 管理 NPC 脚本目录
    ├── QuestDiary\             # #CALL 公共模块与自定义数据/INI 存储目录
    ├── Robot_def\              # 定时机器人脚本目录
    ├── MonItems\               # 怪物爆率文件目录
    └── Task\                   # 任务系统目录
```

### NPC 注册与脚本加载优先级（`txt` 1108 / `server_lua` 10511）
- `Merchant.txt` 格式：`脚本名 地图号 X Y NPC显示名 标识 外观ID 是否沙城 是否移动 ...`
  - 例：`中州\老兵 0 468 226 老兵 0 0 0 0` → 加载 `Envir\Market_def\中州\老兵-0.txt`
  - 名字前加 `同读`（如 `同读<活动使者>`）可不带地图号后缀。
- **TXT / Lua 优先级**：同名脚本引擎**优先加载 `.txt`**，找不到 `.txt` 才加载 `.lua`。

---

## 2. 客户端目录结构与资源覆盖机制

### 2.1 手游 & CocosPC（`txt` 1130 / `client_lua` 1440, 1544）
客户端首次启动后自动生成 `dev\` 目录，其层级等同于 `mod_fgcq\stab\`，**同名文件优先读取 `dev\`**：

```text
dev\
├── anim\                       # 外观模型（player/weapon/wings/monster/npc/magic/effect/dragon 等）
├── data_config\                # 客户端 JSON 配置（全部必须 UTF-8，如 cfg_global.json）[1130, 1208]
├── res\                        # UI 图片素材与图包（public/...、picpackage/3/...）
├── GUIExport\                  # 客户端 Lua UI 布局脚本（按功能建子目录）[1544]
└── GUILayout\                  # 客户端 Lua 逻辑脚本 [1440, 1544]
    ├── GUIUtil.lua             # 最先加载（早于主界面及 LUA_EVENT_ENTER_WORLD）[1440]
    └── GUIView.lua             # 网络消息号注册总入口 [1544]
```

### 2.2 纯 PC 端（`txt` 1208, 1024, 1145）
- `996Woool\ini\`：PC 端 INI 配置（GB2312/ANSI）
- `996Woool\xml\`：PC 端 XML 配置（UTF-8）
- `996Woool\ui\`：PC 端 UI 资源与传统图包（3 号图包对应 `interface`）

---

## 3. 服务端核心触发链

### 3.1 `QManage.txt` 登录与生命周期触发（`txt` 1080 / 966）
1. `[@GlobalVar]`：引擎启动执行，声明/读取全局变量。
2. `[@GuildVar]`：角色登录且有行会时执行，声明/读取行会变量。
3. `[@Initialize]`：角色每次登录执行，声明/读取个人持久变量。
4. `[@LoginNotice]`：点击公告后触发（`CHANGEMODE` 类命令放此处）。
5. `[@Login]`：角色登录主入口（常 `#CALL [\登陆设置\新手登陆.txt] @新手登陆`）。
6. `[@PlayReconnection]` / `[@PlayOffLine]` / `[@Resume]`：小退 / 大退 / 离线挂机重连。

### 3.2 `QFunction-0.txt` 功能与行为触发（`txt` 858, 926, 1024, 1211）
- 物品双击、穿戴/脱下、攻击/被攻击、杀怪、升级、拾取、地图跳转等引擎事件；
- `AddBtn` 主界面按钮回调：`[@活动按钮1]` ~ `[@活动按钮10]`（`txt` 1024）；
- `SendUi` 面板中所有 `link` 按钮回调（必须在 `FunLableList.txt` 登记，`txt` 926）；
- 组件拖拽回调 `dlink=@标签`（`txt` 1211）；
- 客户端 Lua 发来的网络消息：`[@LuaData]`（`client_lua` 1544）。

### 3.3 服务端 Lua 触发汇聚（`server_lua` 9490, 9491）
- 开启 `!setup.txt` 的 `[Setup] ShareNpc=1` 后，QM 与 Robot 触发自动转到 QF；
- TXT 引擎触发转小写即可在服务端 Lua 直接定义同名函数触发（详见 `server_lua` page 9490 触发大纲）。

---

## 4. 前后端通信协议闭环

### 通道一：NPC 对话与自定义 UI（服务端驱动）
1. 服务端 TXT `#SAY` 或服务端 Lua `Say(play, uiMarkup)` 下发 `<Img|...><Button|...|link=@目标标签>`；
2. 玩家点击按钮后，客户端回传 `@目标标签` 到当前 NPC 脚本（若为 `SendUi` 或 `dlink` 则回传到 `QFunction-0.txt`）；
3. 服务端 Lua 支持 `link=@函数名,参数1,参数2` 直接向 `function 函数名(play, a, b)` 传参（需在引擎关闭“使用正则解析脚本”，`server_lua` 10509）。

### 通道二：客户端 Lua ↔ 服务端 TXT（`client_lua` 1544）
- **客户端发**：`SL:SendNetMsg(msgID, p1, p2, p3, sendStr)`
- **服务端 TXT 收**（`QFunction-0.txt`）：
  - 触发 `[@LuaData]`，用 `<$996(LuaData).type>` 取 `msgID`，`<$996(LuaData).text>` 取消息体；
- **服务端 TXT 发**：`LuaData <消息号> <消息内容>`
- **客户端收**：
  ```lua
  SL:RegisterNetMsg(msgID, function(id, p1, p2, p3, msgData)
      local rawStr = msgData and msgData.msgString or ""
  end)
  ```
  > 注意：同一 `msgID` 全局只能注册一个回调！

### 通道三：客户端 Lua ↔ 服务端 Lua（`server_lua` 9388 + `client_lua` 1544）
- **客户端发**：`SL:SendNetMsg(msgID, p1, p2, p3, jsonStr)`
- **服务端 Lua 收**：
  ```lua
  function handlerequest(play, msgid, n1, n2, n3, sMsg)
      -- 若消息体为 JSON/XML/自定义结构文本，必须使用 Get996Var 读取完整原文：
      local raw = Get996Var(play, "LuaData", "text")
  end
  ```
- **服务端 Lua 发**：`SendLuaNetMsg(play, msgid, p1, 0, p3, smsg)`（注意第 4 参数 `param2` 固定写 `0`）。
- **客户端收**：同通道二，`SL:RegisterNetMsg(msgID, callback)`。

### 通道四：客户端本地事件与触发（`client_lua` 1441, 1442）
- 监听引擎状态变化（经验/背包/放取框等）：`SL:RegisterLUAEvent(eventID, eventTag, callback)`
- 拦截/扩展官方客户端行为：`SL:RegisterTrigger(eventName, callback)`（返回 `true` 阻断官方逻辑，返回 `false` 放行）。

---

## 5. 真源表辨认、锁表读取与无版本控制发版闭环

### 5.1 权威真源表辨认（防误读空壳与同名表）
1. **启用 xls 配置模式下的 NPC / 刷怪真源（`txt` 1552, 9561）**：当引擎勾选「使用 NPC 配置 xls 文件」或「使用刷怪配置 xls 文件」时，真实生效的配置文件是 **`Envir\Data\MerChant.xls`** 与 **`Envir\Data\MonGen.xls`**，而根目录下同名 `Merchant.txt` / `MonGen.txt` 可能为空壳或已被屏蔽。新增/排查 NPC 与刷怪前必先核实引擎开关状态。
2. **`Data\cfg_itemSet.xls` 职责边界（`txt` 1068, 9560）**：该表为**极品属性细分规则表**（引擎「启动极品文件配置」开启后读取，支持 `Ctrl+J` 快捷加载），**并非套装成员配置表**（套装外观/提示/触发分走套装配置或自定义 CSV，详见 `txt` 1945, 4295）。
3. **Excel 文件被占用时的只读解析**：当策划 `.xlsx` 或 `Data\*.xls` 正被 Excel、引擎或配置工具打开锁定时，脚本或工具应使用只读共享流（例如 `FileShare.ReadWrite` 打开后再复制到临时目录读取），严禁直接覆写或强制结束占用进程。

### 5.2 改动生效边界（热重载 vs 重启引擎）
| 改动对象 | 生效方式 | 说明与出处 |
|---|---|---|
| TXT 脚本（`Market_def` / `QF` / `QM` / `QuestDiary`） | **免重启**：控制台「重新加载 -> 游戏脚本」 | 支持分模块/全脚本热重载（`txt` 1080） |
| 自定义 CSV（`NewReadcsv`） | **免重启**：重载脚本 + GM/控制台重载 CSV | `Getcsv` / `GetTypeBRow` 随 CSV 重载刷新（`txt` 1029） |
| 新增自定义 Buff 编号（`cfg_buff.xls`） | 仅新增号支持重载，**改/删已有 Buff 需重启** | 修改已有 Buff 编号热重载不生效（`txt` 1945） |
| 新增/改名 `LuaFuncList.txt` / `LuaCondList.txt` | **必须重启引擎** | 函数白名单仅启动阶段注册（`server_lua` 11036, 11037） |
| `!setup.txt` 核心开关、常规 `Merchant.txt`/`Npcs.txt` 增删 | **通常需重启引擎** | 新增 NPC 登记或引擎底层开关需重启生效（`txt` 4279） |

### 5.3 无 Git/SVN 环境下安全发版闭环
1. **契约先行与合包交叉核验**：业务脚本与共享层并行开发前，先锁定持久化 `HUMAN` 变量名、缓存 `N$`/`S$` 变量名、CSV 文件名及列索引；合包时通过自动化脚本 100% 校验双端契约对齐、GB2312 无 BOM 编码（TXT/服务端 Lua/CSV）、末尾无多余空行逗号、标签全局唯一与 `#CALL` 目标全命中。
2. **静态门禁双跑**：`lint_996_script`（含“剥离外层 `{}` 复检”）+ 全文件扫描无引号 `MOV`/`INC` 空格 + 客户端 `res\` 图片实存与 UI 控件包围盒无重叠检查。
3. **覆写前预检 SHA256 与 mtime（防覆盖线上热改）**：无版本控制环境写入远端前，先采集线上对应文件当前 SHA256 与最后修改时间，与本轮发版前基准比对；发现不一致必须先原样备份并逐行 diff 交确认，确认无误后再覆盖。
4. **独立日期备份与回滚脚本**：每次发版新建独立日期时间备份目录（不覆盖历史备份），保留发版前原始文件副本并同步生成一键回滚脚本 `ROLLBACK.ps1`。
5. **部署与全库一致性校验**：写入文件后立即在目标 `Envir` 复查全部改动文件编码（GB2312 无 BOM）、全库 `#CALL` 路径可达性与 `@标签` 存在性（0 悬空、0 重名）。
6. **分界刷新与日志核验**：按生效边界执行「重载脚本 + 重载 CSV」（或窗口期重启引擎），核查 `Mir200\996Log\` 确认 0 脚本报错、0 `#CALL` 失败，并通过测试/GM 账号完成端到端验收。

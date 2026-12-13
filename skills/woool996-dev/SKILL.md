---
name: woool996-dev
description: 996传世引擎（Woool996）全栈开发技能：覆盖服务端 TXT 脚本、自定义 UI（手游/CocosPC/纯PC）、服务端 Lua、客户端 Lua GUI 及前后端通信闭环，并结合 woool996-docs-mcp 精准查文档与静态校验。在编写、修改、排错 996 传世脚本、自定义界面、NPC/活动功能或 Lua 模块时使用。
---

# 996 传世引擎全栈开发指南（woool996-dev）

> 严格基于官方三套文档（`txt` item_id=17 / `server_lua` item_id=43 / `client_lua` item_id=24）。**禁止脑补任何命令、Lua API 或 UI 参数名**——一切以 `woool996-docs-mcp` 查询结果为准。

## 1. 前后端整体架构与目录映射

### 服务端（`Mir200\`）
| 路径 | 职责与核心规则 | 官方出处 |
|---|---|---|
| `Mir200\!setup.txt` | 引擎总配置；**服务端 Lua 必须开 `[Setup] ShareNpc=1`**（合并 QM/Robot 到 QF），**纯 TXT 严禁开启** | `txt` 995 / `server_lua` 9491 |
| `Mir200\Lua51.dll` | 服务端 Lua 插件，放置于 `Mir200\` 启用服务端 Lua | `server_lua` 9491 |
| `Envir\DB\` | 物品/怪物/技能库；**物品编号 `0–99` 必须为货币类型，100 以下不可做普通道具** | `txt` 1209 / 698 |
| `Envir\Merchant.txt` | 交易/功能 NPC 注册表，指向 `Market_def\<路径>-<地图号>.txt`（或同名 `.lua`，优先加载 `.txt`） | `txt` 1108 / `server_lua` 10511 |
| `Envir\Market_def\` | NPC 脚本目录（TXT 或 Lua） | `txt` 1108 |
| `Envir\Funtion_def\QFunction-0.txt` | 核心功能触发脚本（`SendUi` 回调、`dlink`、`[@活动按钮X]`、`[@LuaData]`、引擎行为触发） | `txt` 858 / 926 / 1024 |
| `Envir\FunLableList.txt` | **标签白名单**：`SendUi` 等特殊界面中的 `@标签` 必须登记于此，否则点击无效 | `txt` 1096 / 926 |
| `Envir\MapQuest_def\QManage.txt` | 登录与全局触发（`[@GlobalVar]`、`[@Initialize]`、`[@Login]`、`[@LoginNotice]`、`[@PlayOffLine]`） | `txt` 1080 / 966 |
| `Envir\QuestDiary\` | 公共子脚本（`#CALL`）与自定义数据/INI 目录 | `txt` 1080 |
| `Envir\Robot_def\` | 定时机器人脚本 | `server_lua` 9491 |
| `Envir\LuaFunc-0.lua` / `LuaFuncList.txt` | TXT `#ACT` 调服务端 Lua 函数入口（需注册并重启引擎） | `server_lua` 11036 |
| `Envir\LuaCond-0.lua` / `LuaCondList.txt` | TXT `#IF` 调服务端 Lua 条件函数入口（需注册并重启引擎） | `server_lua` 11037 |

### 客户端（手游 & CocosPC / 纯 PC）
- **手游 & CocosPC**：自定义资源放 `dev\`（同名优先覆盖 `mod_fgcq\stab\`，`txt` 1130）：
  - `dev\data_config\*.json`：客户端配置（**必须 UTF-8**）
  - `dev\res\`：界面图片/图包（如 `public/...`、`picpackage\3`）
  - `dev\GUIExport\`：客户端 Lua 页面 UI 布局（`client_lua` 1544）
  - `dev\GUILayout\`：客户端 Lua 页面逻辑，入口 `GUIUtil.lua`（最先加载，早于 `LUA_EVENT_ENTER_WORLD`）与消息注册 `GUIView.lua`（`client_lua` 1440 / 1544）
- **纯 PC**：`996Woool\ini\`（GB2312）、`996Woool\xml\`（UTF-8）、`996Woool\ui\`（传统 `<@@!BTN ...>` 图包）。

---

## 2. 三种开发范式选型与前后端通信闭环

| 范式 | 适用场景 | 通信与渲染闭环 |
|---|---|---|
| **A. 服务端 TXT + 自定义 UI 标记** | 常规 NPC、活动弹窗、挂件面板、兼容老版本 | NPC `#SAY` 输出 `<Img\|...><Button\|...\|link=@回调>`；主界面挂件用 `SendUi 101..109`（标签写入 `FunLableList.txt`，回调进 `QFunction-0.txt`） |
| **B. 服务端 Lua + 自定义 UI / 客户端 Lua** | 复杂逻辑、表驱动系统、高可维护版本 | 放 `Lua51.dll` + `ShareNpc=1`；NPC 用 `Say(play, msg)` 发 UI（支持 `link=@函数,p1,p2` 传参）；与客户端 Lua 用 `handlerequest` / `SendLuaNetMsg` 通信 |
| **C. 客户端 Lua GUI + 服务端（TXT 或 Lua）** | 高定制交互、动画、复杂分页列表、非阻塞窗口（手游 `1000802-001+`） | 客户端用 `GUI:Win_Create` / `GUI:Button_Create` 等构建 UI；发消息 `SL:SendNetMsg(msgID, p1, p2, p3, str)`、收消息 `SL:RegisterNetMsg(msgID, cb)`；服务端 TXT 在 QF `[@LuaData]` 用 `LuaData` 回发，服务端 Lua 在 `handlerequest` 用 `SendLuaNetMsg` 回发 |

---

## 3. 强制工作流（写任何功能必须按步执行）

1. **需求拆解与范式确认**：明确目标端（手游/CocosPC/纯PC）、服务端脚本形态（TXT / 服务端 Lua）与 UI 形态（标记 UI / 客户端 Lua GUI）。
2. **先查文档，严禁盲写**：
   - 调用 `search_commands` / `search_docs` 核实将要使用的每一条 TXT 命令、检测条件、引擎触发或服务端/客户端 Lua API 签名。
   - 调用 `get_ui_widget` 核实 UI 控件的真实参数名与取值范围。
   - 超大页面（如 `page 962`、`1438`、`1439`）用 `get_page(page_id, section=...)` 精确切片阅读。
3. **编写完整可落地代码**：输出完整前后端文件（不省略关键校验、扣费、防重入、关闭/清理逻辑）。
4. **必须静态自检**：对生成的每段代码调用 `lint_996_script`（按 `txt_script` / `ui_markup` / `server_lua` / `client_lua` 对应模式），修复全部 `errors` 并逐条核实 `warnings` 中的未知命令/API。
5. **交付落地清单**：每次交付必须附带：
   - **文件路径清单**（精确到 `Mir200\Envir\...` 或 `dev\...`）；
   - **编码要求**（GB2312/ANSI vs UTF-8）；
   - **配置登记清单**（`Merchant.txt` / `FunLableList.txt` / `LuaFuncList.txt` / `!setup.txt` / `GUIUtil.lua` / `GUIView.lua` 及是否需要重载或重启引擎）。

---

## 4. 必守避坑红线（带官方出处）

1. **编码铁律**：服务端 `.txt`、`.ini` **及服务端 `.lua`** 必须保存为 **GB2312 / ANSI**，**严禁 UTF-8**（`txt` 1208、`server_lua` 9491）；`.xml`、`.json` 必须为 **UTF-8**（`txt` 1208、1130）。
2. **禁裸 `{}`**：TXT 脚本逻辑中严禁出现 `{}`（`txt` 1209）；仅 UI 标记属性值中允许 `{$STR(P0)}` 形式变量插值（`txt` 898、905）。
3. **禁 `..\` 路径**：不支持 `..\..\` 返回上级目录（`txt` 1209）。
4. **禁 PC F12 小表情**：会导致乱码（`txt` 1208）。
5. **物品库 0–99 为货币段**：不可作为普通物品；升级经验不超 40 亿；属性/`shape` 不超 255（`txt` 1209、698）。
6. **UI 标记大小写**：`<组件名|...>` 首字母必须大写，参数名必须全小写，仅 `_localZOrder`、`UiLevel`、`loadDelay`、`loadStep`、`scrollWidth` 等官方特例除外（`txt` 895–906、926）。
7. **`SendUi` 必登白名单**：界面所有 `@标签` 必须登记 `Envir\FunLableList.txt`，且回调写在 `QFunction-0.txt`（`txt` 926、1096）。
8. **服务端 Lua 特殊规则**：英文函数与变量名**不区分大小写**（`server_lua` 9491）；同名脚本**优先加载 `.txt`**（`server_lua` 10511）；`handlerequest` 收 JSON/XML 等结构文本必须用 `Get996Var(play, "LuaData", "text")`；`SendLuaNetMsg` 第 4 参数 `param2` 写死 `0`（`server_lua` 9388）。
9. **客户端 Lua 特殊规则**：同一 `msgID` 只能 `SL:RegisterNetMsg` 注册一次（`client_lua` 1544）；页面含 `ItemBox` 关闭前必须调 `SL:ClearItemBox(curTag)`（`client_lua` 1459）；`SL:JsonDecode` 默认过滤 `lib`/`function`/`end`/`index`/`set`/`_` 等违禁词（`client_lua` 1439）。
10. **版本升级分包**：1.6→1.7、1.6/1.7→1.8 均不可热升，必须重新分包（`txt` 1287）。

---

## 5. 按需加载参考文档
- 前后端目录、触发链与通信协议细节：`references/architecture.md`
- 手游 UI / 纯 PC UI / 客户端 Lua GUI 坐标系、控件速查与页面模板：`references/ui-patterns.md`
- TXT 脚本与服务端 Lua 完整功能代码模板：`references/script-patterns.md`

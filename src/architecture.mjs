const SECTIONS = {
  server_dirs: `## 服务端目录结构（Mir200\\ 与 Envir\\）
- \`Mir200\\!setup.txt\`：引擎核心配置。使用服务端 Lua 时必须开启 \`[Setup] ShareNpc=1\`，将 QM/Robot 触发合并到 QFunction-0；纯 TXT 版本切勿开启，否则脚本效率低下。（出处：\`txt\` page 995 / \`server_lua\` page 9491）
- \`Mir200\\Lua51.dll\`：服务端 Lua 插件 DLL，放入 \`Mir200\\\` 目录启用服务端 Lua。（出处：\`server_lua\` page 9491）
- \`Mir200\\Envir\\DB\\\`：数据库配置目录（物品、怪物、技能等表）。**重要**：物品库 0-99 编号必须保留给货币类型，100 以下不可作为常规物品！（出处：\`txt\` page 1209、698）
- \`Mir200\\Envir\\Data\\\`：xls/配置表目录。
- \`Mir200\\Envir\\Merchant.txt\`：交易 NPC 配置文件（格式：\`脚本路径 地图 X Y 显示名 标识 外观 ...\`），对应脚本在 \`Market_def\\<路径>-<地图号>.txt\`（前加 \`同读\` 可省地图号）。（出处：\`txt\` page 1108）
- \`Mir200\\Envir\\Npcs.txt\` & \`Npc_def\\\`：管理/系统功能 NPC 配置与脚本目录。（出处：\`txt\` page 1108）
- \`Mir200\\Envir\\Market_def\\\`：交易/功能 NPC 脚本目录（TXT 或 Lua）。
- \`Mir200\\Envir\\Funtion_def\\QFunction-0.txt\`（或 Lua 模式下的 QF 脚本）：核心功能触发脚本，承接 \`SendUi\` 按钮回调、\`dlink\` 拖拽回调、\`[@活动按钮X]\`、\`[@LuaData]\` 客户端消息、攻击/拾取/穿戴等引擎触发。（出处：\`txt\` page 858、926、1024、1076；\`client_lua\` page 1544）
- \`Mir200\\Envir\\FunLableList.txt\`：标签白名单。\`SendUi\` 等特殊界面中的 \`@标签\` 必须登记在此文件才能触发，否则点击无效。（出处：\`txt\` page 1096、926）
- \`Mir200\\Envir\\MapQuest_def\\QManage.txt\`：登录与全局初始化脚本（\`[@GlobalVar]\`、\`[@GuildVar]\`、\`[@Initialize]\`、\`[@LoginNotice]\`、\`[@Login]\`、\`[@PlayOffLine]\` 等）。（出处：\`txt\` page 1080、966）
- \`Mir200\\Envir\\QuestDiary\\\`：公共功能模块与 \`#CALL\` 引用脚本目录，以及自定义变量/INI 数据目录。
- \`Mir200\\Envir\\Robot_def\\\`：定时机器人脚本目录。
- \`Mir200\\Envir\\MonItems\\\`：怪物爆率文件目录；\`Task\\\`：任务目录；\`Map\\\`：地图文件；\`Notice\\\`：公告目录；\`Castle\\\`：城堡配置；\`996Log\\\` / \`ConLog\\\`：日志目录。`,

  client_dirs: `## 客户端目录结构（手游 & CocosPC / 纯 PC）
### 1. 手游 & CocosPC（\`dev\\\` 自定义覆盖目录）
- 首次运行客户端会自动生成 \`dev\\\` 目录，**等同于 \`mod_fgcq\\stab\\\`，存在同名文件优先读取 \`dev\\\`**。（出处：\`txt\` page 1130）
- \`dev\\anim\\\`：模型/外观/特效素材（\`player\`、\`weapon\`、\`wings\`、\`monster\`、\`npc\`、\`magic\`、\`effect\`、\`dragon\` 等）。
- \`dev\\data_config\\\`：客户端 JSON 配置表（\`cfg_global.json\`、\`cfg_setupnew.json\`、\`cfg_audio.json\` 等），**全部必须为 UTF-8 编码**。（出处：\`txt\` page 1130、1208）
- \`dev\\res\\\`：界面图片与图包资源（\`res\\public\\...\`、\`res\\picpackage\\3\\...\` 等）。（出处：\`txt\` page 1024、898）
- \`dev\\GUIExport\\\`：客户端 Lua 页面 UI 布局文件存放路径（可按功能建子目录）。（出处：\`client_lua\` page 1544）
- \`dev\\GUILayout\\\`：客户端 Lua 页面逻辑路径，其中：
  - \`dev\\GUILayout\\GUIUtil.lua\`：最先加载的入口初始化文件（早于主界面及 \`LUA_EVENT_ENTER_WORLD\`）。（出处：\`client_lua\` page 1440、1544）
  - \`dev\\GUILayout\\GUIView.lua\`：网络消息号注册文件。（出处：\`client_lua\` page 1544）

### 2. 纯 PC 端
- \`996Woool\\ini\\\`：纯 PC 端 INI 配置文件（GB2312/ANSI 编码）。
- \`996Woool\\xml\\\`：纯 PC 端 XML 界面配置（**UTF-8 编码**）。（出处：\`txt\` page 1208）
- \`996Woool\\ui\\\`：纯 PC 端 UI 素材与自定义界面资源（如 NPC 按钮 \`<@@!BTN ...>\` 调用 3 号图包 \`interface\`）。（出处：\`txt\` page 1024、1145）`,

  txt_ui: `## TXT 脚本与自定义界面 UI 体系
### 1. TXT 脚本执行模型
- 标准段落结构：\`[@标签名]\` + \`#IF\`（条件检测）+ \`#ACT\`（执行命令）+ \`#SAY\`（展示对话/自定义 UI）+ \`#ELSEACT\` / \`#ELSESAY\`。
- 变量体系：
  - 经典个人临时变量：\`P0-P99\`、\`D0-D99\`、\`M0-M99\`、\`S0-S99\`（下线清空）；全局持久变量：\`G0-G99\`、\`A0-A99\`；持久自定义变量：\`VAR\` / \`LOADVAR\` / \`SAVEVAR\`（HUMAN/GUILD/GLOBAL）。（出处：\`txt\` page 1217、970）
  - 扩展无限变量：\`S$名\`（个人文本）、\`N$名\`（个人数字，小退清零）、\`G$名\`（全局数字）、\`A$名\`（全局文本，重启清零），取值 \`<$STR(S$名)>\`。（出处：\`txt\` page 983）
- 货币体系：物品库 ID \`0-99\` 为货币（如 \`1=金币\`、\`2=元宝\`、\`3=绑定金币\`、\`4=绑定元宝\`），展示用 \`<$Money(2)>\`。（出处：\`txt\` page 1209、698、926）

### 2. 手游/CocosPC 自定义 UI 标记语法
- 语法：\`<组件名|参数1=值1|参数2=值2|...>\`，如 \`<Img|...>\`、\`<Button|...>\`、\`<Text|...>\`、\`<RText|...>\`、\`<Layout|...>\`、\`<ListView|...>\`、\`<ItemShow|...>\`、\`<ITEMBOX|...>\`、\`<EquipShow|...>\`。（出处：\`txt\` page 895–909）
- **铁律**：组件名首字母必须大写；**所有参数名必须小写**（官方例外：\`_localZOrder\`、\`UiLevel\`）；属性值中插值变量用 \`{$STR(P0)}\`。（出处：\`txt\` page 898、905、926）
- 交互事件：\`link=@单击标签\`、\`link0=@长按标签\`、\`link2=@双击标签\`、拖拽目标 \`dlink=@标签\`（配合被拖组件 \`move=3|dtime=0.2\`，触发在 QF 中）。（出处：\`txt\` page 1211）
- 主界面挂件 \`SendUi\`：\`SendUi <101-109> <UI内容或变量>\`（留空关闭）；所有 \`link\` 标签必须写入 \`Envir\\FunLableList.txt\`，回调落入 \`QFunction-0.txt\`。（出处：\`txt\` page 926、1096）
- 纯 PC 端传统按钮：\`<@@!BTN 图包,正常,图包,悬停,图包,按下,X,Y,/@标签>\`（绝对坐标 \`<@@!XYBTN ...>\`），或主界面按钮 \`AddBtn\` / \`DelBtn\`（触发 \`[@活动按钮1..10]\` 在 QF）。（出处：\`txt\` page 1145、1024）`,

  server_lua: `## 服务端 Lua 开发体系（book: server_lua）
- **启用方式**：将 \`Lua51.dll\` 放入 \`Mir200\\\`，并在 \`!Setup.txt\` 中设置 \`[Setup] ShareNpc=1\`，将 QM/Robot 触发统一汇聚至 QF 减少内存开销。（出处：\`server_lua\` page 9491）
- **语法特性**：支持中文函数名、中英混合变量名，且**英文函数名与变量名不区分大小写**。（出处：\`server_lua\` page 9491）
- **编码红线**：服务端 Lua 文件**必须使用 GBK2312 / ANSI 编码，千万不要用 UTF-8**！（出处：\`server_lua\` page 9491）
- **与 TXT 互通**：
  - TXT \`#ACT\` 调用 Lua：写入 \`LuaFunc-0.lua\` 并在 \`LuaFuncList.txt\` 注册（需重启引擎）。（出处：\`server_lua\` page 11036、9626）
  - TXT \`#IF\` 调用 Lua：写入 \`LuaCond-0.lua\` 并在 \`LuaCondList.txt\` 注册（需重启引擎）。（出处：\`server_lua\` page 11037）
- **引擎触发**：TXT 的所有引擎触发转小写后均可直接在服务端 Lua 使用（参见 \`触发大纲\` page 9490、\`脚本触发\` page 9595、\`引擎触发\` page 9693）。
- **常用接口**：\`Say\`、\`giveitem\`（page 9168）、\`QueryMoney\`（page 9116）、\`Money\`（page 9171）、\`GetSysVar\` / \`SetSysVar\`（page 9192）、\`Var\` / \`LoadVar\` / \`SaveVar\`（page 9185–9190）。
- **网络通信（与客户端 Lua 交互）**：
  - 接收客户端消息：实现 \`handlerequest(play, msgid, param1, param2, param3, sMsg)\`；若 \`sMsg\` 为 JSON/XML 等结构文本，必须使用 \`Get996Var(play, "LuaData", "text")\` 接收！（出处：\`server_lua\` page 9388）
  - 发送消息到客户端：\`SendLuaNetMsg(play, msgid, param1, 0, param3, smsg)\`（\`param2\` 写死 \`0\`）。（出处：\`server_lua\` page 9388）`,

  client_lua: `## 客户端 Lua GUI 开发体系（book: client_lua）
- **版本要求**：手游版本号 \`1000802-001\` 起支持客户端 Lua。（出处：\`client_lua\` page 1544）
- **核心命名空间**：
  - \`GUI:*\`：Cocos2d UI 构建与控件操作（\`GUI:Win_Create\`、\`GUI:Win_Open\`、\`GUI:Win_Close\`、\`GUI:Button_Create\`、\`GUI:Text_Create\`、\`GUI:ListView_Create\`、\`GUI:ItemShow_Create\`、\`GUI:addOnClickEvent\` 等，40 个组件页）。（出处：\`client_lua\` page 1446–1483）
  - \`SL:*\`：游戏核心能力、网络通信、事件与元变量（\`SL:SendNetMsg\`、\`SL:RegisterNetMsg\`、\`SL:GetMetaValue\`、\`SL:RegisterLUAEvent\`、\`SL:RegisterTrigger\`、\`SL:JsonDecode\` 等）。（出处：\`client_lua\` page 1438、1439、1441、1442、1544）
- **前后端通信闭环**：
  - 客户端发消息：\`SL:SendNetMsg(msgID, p1, p2, p3, sendStr)\`
  - 客户端收消息：\`SL:RegisterNetMsg(msgID, function(msgID, p1, p2, p3, msgData) local str = msgData.msgString ... end)\`（注意：**同一个 msgID 只能注册一个回调**；注销用 \`SL:UnRegisterEvent(msgID)\`）。（出处：\`client_lua\` page 1544）
  - 服务端若为 TXT：在 \`QFunction-0.txt\` 的 \`[@LuaData]\` 中通过 \`<$996(LuaData).type>\` 与 \`<$996(LuaData).text>\` 接收，并用 \`LuaData 消息号 文本\` 回发。（出处：\`client_lua\` page 1544）
  - 服务端若为 Lua：在 \`handlerequest\` 中接收（JSON 用 \`Get996Var(play, "LuaData", "text")\`），并用 \`SendLuaNetMsg\` 回发。（出处：\`server_lua\` page 9388）
- **JSON 违禁词注意**：\`SL:JsonDecode(jsonStr, isfilter)\` 默认开启违禁词过滤（含 \`lib\`、\`function\`、\`then\`、\`end\`、\`_G\`、\`return\`、\`index\`、\`set\`、\`_\` 等），字段命名需避开或显式控制 \`isfilter\`。（出处：\`client_lua\` page 1439）`,

  pitfalls: `## 996 传世引擎必守避坑红线
1. **文件编码红线（极易导致乱码/脚本失效）**：
   - 服务端 \`TXT\`、\`INI\` **以及服务端 \`Lua\`** 必须使用 **GB2312 / ANSI** 编码，严禁 UTF-8！（出处：\`txt\` page 1208；\`server_lua\` page 9491）
   - \`XML\`、\`JSON\`（如 \`dev\\data_config\\*.json\`）必须使用 **UTF-8** 编码！（出处：\`txt\` page 1208、1130）
2. **脚本禁用裸 \`{}\`**：TXT 脚本逻辑中禁止出现裸 \`{}\`（仅允许 UI 组件属性里的变量插值如 \`size={$STR(P0)}\`）。（出处：\`txt\` page 1209、898）
3. **禁止 \`..\\\` 路径回退**：引擎不支持 \`..\\..\\\` 返回上级目录读取文件。（出处：\`txt\` page 1209）
4. **禁止使用 PC 端 F12 小表情**：版本内使用会导致乱码。（出处：\`txt\` page 1208）
5. **物品数据库 0–99 为货币保留段**：100 以下编号不可用作普通道具，0–99 必须配置为货币类型。（出处：\`txt\` page 1209、698）
6. **数值上限红线**：人物升级经验不可超过 40 亿；属性暂不支持 255 以上，\`shape\` 暂不支持超过 255。（出处：\`txt\` page 1209）
7. **跨大版本需重新分包**：不可从 1.6 直接升级到 1.7，也不可从 1.6/1.7 直接升级到 1.8，均需重新分包。（出处：\`txt\` page 1287）
8. **\`SendUi\` 白名单与落点**：\`SendUi\` 界面中的所有 \`@标签\` 必须登记到 \`Envir\\FunLableList.txt\`，且回调脚本必须写在 \`QFunction-0.txt\` 中；否则点击无反应。（出处：\`txt\` page 926、1096）
9. **自定义 UI 大小写规则**：组件名首字母必须大写，参数名必须全小写（仅 \`_localZOrder\`、\`UiLevel\` 等官方特例除外）。（出处：\`txt\` page 898、905、926）
10. **\`ShareNpc=1\` 开关差异**：服务端 Lua 推荐开启 \`!Setup.txt\` 的 \`ShareNpc=1\`；纯 TXT 模式严禁开启。（出处：\`server_lua\` page 9491）
11. **服务端 Lua 接收结构化网络消息**：客户端发 JSON/XML 到服务端 Lua 时，\`handlerequest\` 里要用 \`Get996Var(play, "LuaData", "text")\` 取完整内容，且 \`SendLuaNetMsg\` 的 \`param2\` 写死 \`0\`。（出处：\`server_lua\` page 9388）
12. **客户端 Lua \`SL:RegisterNetMsg\` 唯一性**：同一个 \`msgID\` 只能注册一个回调，重复注册会覆盖。（出处：\`client_lua\` page 1544）`,
};

export function getArchitectureOverview(scope = 'all') {
  if (scope === 'all') {
    return [
      '# 996 传世引擎全栈架构与避坑总览',
      SECTIONS.server_dirs,
      SECTIONS.client_dirs,
      SECTIONS.txt_ui,
      SECTIONS.server_lua,
      SECTIONS.client_lua,
      SECTIONS.pitfalls,
    ].join('\n\n---\n\n');
  }
  return SECTIONS[scope] || SECTIONS.pitfalls;
}

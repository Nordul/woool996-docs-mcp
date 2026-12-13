# woool996-docs-mcp

**996 传世引擎全量官方文档离线索引 + 标准 stdio MCP 服务器 + `woool996-dev` Skill 知识包**。

覆盖 996 传世全部三套官方 ShowDoc 文档（零外部编译依赖，基于 Node.js 内置 `node:sqlite` + FTS5 中英文检索）：
1. `txt`（`item_id=17`）：《996传世引擎在线文档（新版）》（前后端目录、数据库、变量、自定义 UI、TXT 脚本命令、检测命令、引擎触发）
2. `server_lua`（`item_id=43`）：《服务端Lua说明》（服务端 Lua 接口与触发）
3. `client_lua`（`item_id=24`）：《传世Lua客户端说明》（客户端 Lua GUI、GUI-TXT、元变量、SL、事件/触发）

---

## 环境要求
- Node.js `>= 22.5`（本项目在 Node `v26.15.0` 验证通过，使用内置 `node:sqlite`）

---

## 快速开始

```bash
# 1. 安装依赖
npm install

# 2. 一键同步全部三套官方文档并构建本地 SQLite 索引（data/docs.sqlite + data/meta.json）
npm run sync

# 如需强制全量重新抓取（忽略增量时间戳）：
npm run sync:force

# 3. 运行自动化与端到端 MCP 验证测试
npm test

# 4. 启动 stdio MCP 服务器
npm start
```

> 说明：`data/docs.sqlite` 体积较大，默认列入 `.gitignore`，不会提交到 Git 仓库；克隆仓库后执行 `npm run sync` 即可在 10 秒内重建全量索引（后续执行 `npm run sync` 自动按 ShowDoc `addtime` 增量跳过未变更页面，耗时 < 1 秒）。

---

## MCP 工具列表（`src/server.mjs`）

| 工具名 | 功能说明 |
|---|---|
| `get_architecture_overview` | 获取 996 传世前后端目录、TXT/UI、服务端 Lua、客户端 Lua 架构与避坑红线（带官方 `page_id`） |
| `list_catalog` | 浏览三套文档目录树，或按 `cat_id` / `keyword` 列出目录下页面清单 |
| `search_docs` | 中英文高精度全文检索（支持 2 字以上中文词、英文命令/Lua API 标识符），返回带 snippet 摘录 |
| `search_commands` | 结构化查询 TXT 命令/检测/触发/UI 组件、服务端 Lua API/触发、客户端 Lua GUI/SL API 签名与参数 |
| `get_ui_widget` | 按平台（`mobile` / `pc` / `lua_gui` / `all`）查询自定义 UI 控件完整参数表与示例 |
| `get_page` | 按 `page_id` 精确读取原文，支持 `section` 关键词定位与 `offset`/`max_chars` 分段阅读超大页（如 6 万字命令汇总页 962） |
| `lint_996_script` | 静态校验 `txt_script` / `ui_markup` / `server_lua` / `client_lua`：红线检查（裸 `{}`、`..\`、UI 大小写、块闭合、SendUi 白名单）并对照本地索引标出疑似幻觉命令/API |
| `sync_docs` | 在线增量或强制全量同步官方文档并即时刷新本地索引 |

---

## 挂载到 AI 客户端

### 1. Orca
```bash
orca bot tools add --name woool996-docs --command node --args "D:/woool996-docs-mcp/src/server.mjs"
```

### 2. Claude Code
```bash
claude mcp add woool996-docs -- node D:/woool996-docs-mcp/src/server.mjs
```

### 3. Codex CLI
在 `~/.codex/config.toml` 中添加：
```toml
[mcp_servers.woool996-docs]
command = "node"
args = ["D:/woool996-docs-mcp/src/server.mjs"]
```

### 4. Cursor / Antigravity / 其他标准 MCP 客户端
在 MCP 配置文件中加入：
```json
{
  "mcpServers": {
    "woool996-docs": {
      "command": "node",
      "args": ["D:/woool996-docs-mcp/src/server.mjs"]
    }
  }
}
```

---

## 安装与使用 Skill 知识包（`skills/woool996-dev/`）

本仓库内置完整 Skill 包：
- `skills/woool996-dev/SKILL.md`：主技能指令（架构映射、开发范式、强制查文档+Lint 工作流、官方避坑红线）
- `skills/woool996-dev/references/architecture.md`：前后端目录树、触发链与四条通信协议闭环
- `skills/woool996-dev/references/ui-patterns.md`：手游自定义 UI / 纯 PC UI / 客户端 Lua GUI 控件速查与页面模板
- `skills/woool996-dev/references/script-patterns.md`：TXT 脚本与服务端 Lua 完整功能代码模板

将 `skills/woool996-dev` 目录复制到你的全局或项目技能目录（例如 `~/.agents/skills/woool996-dev`、`.claude/skills/woool996-dev` 或 `.cursor/skills/woool996-dev`），即可配合本 MCP 服务器进行 996 传世全栈开发。

---

## 目录结构

```text
woool996-docs-mcp/
├── src/
│   ├── config.mjs          # 三套文档与 ShowDoc API 常量
│   ├── text.mjs            # HTML 实体解码、CJK 分词与 snippet 摘录
│   ├── db.mjs              # node:sqlite 表结构、FTS5 索引与检索排序
│   ├── extractor.mjs       # 结构化命令/触发/UI控件/Lua API 提取器
│   ├── sync.mjs            # 并发增量同步器（npm run sync）
│   ├── architecture.mjs    # 架构总览与避坑红线（带官方 page_id）
│   ├── lint.mjs            # 996 TXT / UI / 服务端Lua / 客户端Lua 静态校验器
│   └── server.mjs          # 标准 stdio MCP 服务器（npm start）
├── skills/woool996-dev/
│   ├── SKILL.md
│   └── references/
│       ├── architecture.md
│       ├── ui-patterns.md
│       └── script-patterns.md
├── tests/
│   └── verify.mjs          # 数据库、检索与真实 MCP stdio 客户端端到端测试
├── data/
│   ├── meta.json           # 同步统计与目录摘要
│   └── docs.sqlite         # 本地离线 SQLite 数据库（.gitignore 忽略，npm run sync 生成）
└── package.json
```

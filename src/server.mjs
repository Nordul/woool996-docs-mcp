#!/usr/bin/env node
import fs from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { BOOKS, BOOK_KEYS, DB_PATH, META_PATH } from './config.mjs';
import { openDb, searchCommands, searchPages } from './db.mjs';
import { getArchitectureOverview } from './architecture.mjs';
import { lint996Script } from './lint.mjs';
import { syncBooks } from './sync.mjs';

function withDb(fn) {
  if (!fs.existsSync(DB_PATH)) {
    throw new Error(
      `Local docs database not found at ${DB_PATH}. Please run \`npm run sync\` or call the \`sync_docs\` tool first.`
    );
  }
  const db = openDb(DB_PATH, { readonly: true });
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

function textResult(text) {
  return {
    content: [{ type: 'text', text }],
  };
}

function jsonResult(data) {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
  };
}

const server = new McpServer({
  name: 'woool996-docs-mcp',
  version: '1.0.0',
});

// 1. get_architecture_overview
server.tool(
  'get_architecture_overview',
  '获取 996 传世引擎前后端架构总览、目录结构、TXT/自定义UI、服务端Lua、客户端Lua 及官方避坑红线（含官方 page_id 出处）。',
  {
    scope: z
      .enum(['all', 'server_dirs', 'client_dirs', 'txt_ui', 'server_lua', 'client_lua', 'pitfalls'])
      .default('all')
      .describe('查看范围：all（全量）、server_dirs、client_dirs、txt_ui、server_lua、client_lua、pitfalls'),
  },
  async ({ scope }) => {
    return textResult(getArchitectureOverview(scope));
  }
);

// 2. list_catalog
server.tool(
  'list_catalog',
  '浏览三套 996 官方文档的目录树，或按 cat_id / keyword 列出指定目录下的页面清单。',
  {
    book: z
      .enum(['txt', 'server_lua', 'client_lua', 'all'])
      .default('all')
      .describe('文档库：txt（996传世在线文档）、server_lua（服务端Lua）、client_lua（客户端Lua）、all'),
    cat_id: z.number().int().optional().describe('可选目录 ID；传入时返回该目录及其子目录的页面列表'),
    keyword: z.string().optional().describe('可选关键词，按目录路径或页面标题过滤'),
  },
  async ({ book, cat_id, keyword }) => {
    const data = withDb((db) => {
      const targetBooks = book === 'all' ? BOOK_KEYS : [book];
      const kw = keyword ? keyword.trim() : '';

      // If cat_id is provided, list pages inside that catalog (and its descendant catalogs)
      if (cat_id !== undefined) {
        const catRows = db
          .prepare('SELECT book, cat_id, cat_name, cat_path FROM catalogs WHERE cat_id = ?')
          .all(cat_id);
        const cat = book === 'all' ? catRows[0] : catRows.find((r) => r.book === book) || catRows[0];
        if (!cat) {
          return { error: `Catalog cat_id=${cat_id} not found.` };
        }
        const subCats = db
          .prepare('SELECT cat_id, cat_name, cat_path FROM catalogs WHERE book = ? AND (cat_id = ? OR cat_path LIKE ?) ORDER BY sort_order')
          .all(cat.book, cat.cat_id, `${cat.cat_path}/%`);
        const pages = db
          .prepare(`
            SELECT page_id, book, cat_id, cat_path, title, url, char_len
            FROM pages
            WHERE book = ? AND (cat_id = ? OR cat_path LIKE ?)
              ${kw ? 'AND (title LIKE ? OR cat_path LIKE ?)' : ''}
            ORDER BY cat_path, page_id
            LIMIT 200
          `)
          .all(...(kw ? [cat.book, cat.cat_id, `${cat.cat_path}/%`, `%${kw}%`, `%${kw}%`] : [cat.book, cat.cat_id, `${cat.cat_path}/%`]));

        return {
          catalog: cat,
          sub_catalogs: subCats,
          pages_count: pages.length,
          pages,
        };
      }

      // If keyword is provided without cat_id, return matching catalogs and pages
      if (kw) {
        const placeholders = targetBooks.map(() => '?').join(',');
        const matchingCatalogs = db
          .prepare(`
            SELECT book, cat_id, cat_name, cat_path
            FROM catalogs
            WHERE book IN (${placeholders}) AND (cat_name LIKE ? OR cat_path LIKE ?)
            ORDER BY book, sort_order
            LIMIT 60
          `)
          .all(...targetBooks, `%${kw}%`, `%${kw}%`);

        const matchingPages = db
          .prepare(`
            SELECT page_id, book, cat_id, cat_path, title, url, char_len
            FROM pages
            WHERE book IN (${placeholders}) AND (title LIKE ? OR cat_path LIKE ?)
            ORDER BY book, page_id
            LIMIT 80
          `)
          .all(...targetBooks, `%${kw}%`, `%${kw}%`);

        return {
          book,
          keyword: kw,
          catalogs: matchingCatalogs,
          pages: matchingPages,
        };
      }

      // Default: return catalog tree summary per book
      const result = {};
      for (const b of targetBooks) {
        const cats = db
          .prepare(`
            SELECT c.cat_id, c.parent_cat_id, c.cat_name, c.cat_path,
                   (SELECT COUNT(*) FROM pages p WHERE p.book = c.book AND p.cat_id = c.cat_id) AS direct_pages
            FROM catalogs c
            WHERE c.book = ?
            ORDER BY c.sort_order
          `)
          .all(b);
        const rootPages = db
          .prepare('SELECT page_id, title, char_len FROM pages WHERE book = ? AND cat_id = 0 ORDER BY page_id')
          .all(b);
        const totalPages = db.prepare('SELECT COUNT(*) AS cnt FROM pages WHERE book = ?').get(b).cnt;

        result[b] = {
          item_id: BOOKS[b].item_id,
          label: BOOKS[b].label,
          total_pages: totalPages,
          total_catalogs: cats.length,
          root_pages: rootPages,
          catalogs: cats,
        };
      }
      return result;
    });

    return jsonResult(data);
  }
);

// 3. search_docs
server.tool(
  'search_docs',
  '全文检索 996 传世三套官方文档（支持中英文混合、2字以上中文词、英文命令/Lua函数名），返回按相关性排序的页面与摘录。',
  {
    query: z.string().min(1).describe('搜索关键词（如 SendUi、自定义按钮、QFunction、货币、SendLuaNetMsg、GUI:Button_Create）'),
    book: z.enum(['txt', 'server_lua', 'client_lua', 'all']).default('all').optional().describe('限定文档库'),
    category: z.string().optional().describe('可选目录过滤（模糊匹配 cat_path，如 自定义界面、手游UI、接口/道具）'),
    limit: z.number().int().min(1).max(20).default(8).optional().describe('返回条数（默认 8，最大 20）'),
  },
  async ({ query, book = 'all', category, limit = 8 }) => {
    const hits = withDb((db) =>
      searchPages(db, {
        query,
        book: book === 'all' ? null : book,
        category: category || null,
        limit,
      })
    );
    return jsonResult({
      query,
      book,
      category: category || null,
      count: hits.length,
      results: hits,
    });
  }
);

// 4. search_commands
server.tool(
  'search_commands',
  '结构化检索 996 TXT 脚本命令、检测命令、引擎触发、自定义UI组件、服务端Lua API/触发、客户端Lua GUI/SL API，返回精准签名、参数与出处 page_id。',
  {
    query: z.string().min(1).describe('命令名、函数名、触发名或中文说明关键词'),
    book: z.enum(['txt', 'server_lua', 'client_lua', 'all']).default('all').optional().describe('限定文档库'),
    kind: z
      .enum(['command', 'check', 'trigger', 'ui_widget', 'lua_api', 'lua_trigger', 'all'])
      .default('all')
      .optional()
      .describe('条目类型过滤'),
    limit: z.number().int().min(1).max(30).default(12).optional().describe('返回条数（默认 12，最大 30）'),
  },
  async ({ query, book = 'all', kind = 'all', limit = 12 }) => {
    const hits = withDb((db) =>
      searchCommands(db, {
        query,
        book: book === 'all' ? null : book,
        kind: kind === 'all' ? null : kind,
        limit,
      })
    );
    return jsonResult({
      query,
      book,
      kind,
      count: hits.length,
      results: hits,
    });
  }
);

// 5. get_ui_widget
server.tool(
  'get_ui_widget',
  '查询 996 传世自定义 UI 控件（手游自定义UI、传统PC端UI、客户端Lua GUI）的完整参数表与代码示例。',
  {
    query: z.string().min(1).describe('控件名或中文关键词（如 Button、按钮、放取框、ListView、EquipShow、GUI:Button_Create、ITEMBOX）'),
    platform: z
      .enum(['mobile', 'pc', 'lua_gui', 'all'])
      .default('all')
      .optional()
      .describe('目标平台：mobile（手游自定义UI）、pc（传统PC UI）、lua_gui（客户端Lua GUI）、all'),
  },
  async ({ query, platform = 'all' }) => {
    const result = withDb((db) => {
      const q = query.trim();
      const qLower = q.toLowerCase();
      const bareName = qLower.replace(/^gui[:.]/, '').replace(/_.*$/, '');

      const matchedPages = new Map();

      function addCandidate(row, priority) {
        const prev = matchedPages.get(row.page_id);
        if (!prev || priority < prev.priority) {
          matchedPages.set(row.page_id, { ...row, priority });
        }
      }

      // Platform SQL filters
      const queriesByPlatform = [];
      if (platform === 'mobile' || platform === 'all') {
        queriesByPlatform.push({
          tag: 'mobile',
          book: 'txt',
          catSql: "(p.cat_path LIKE '%手游UI%' OR p.cat_path = '自定义界面专题')",
        });
      }
      if (platform === 'pc' || platform === 'all') {
        queriesByPlatform.push({
          tag: 'pc',
          book: 'txt',
          catSql: "(p.cat_path LIKE '%传统PC端UI%' OR p.cat_path LIKE '%纯PC%' OR p.cat_path = '自定义界面专题')",
        });
      }
      if (platform === 'lua_gui' || platform === 'all') {
        queriesByPlatform.push({
          tag: 'lua_gui',
          book: 'client_lua',
          catSql: "(p.cat_path = 'GUI' OR p.cat_path = 'GUI-TXT')",
        });
      }

      for (const spec of queriesByPlatform) {
        // 1. Direct command/widget index match
        const cmdHits = db.prepare(`
          SELECT DISTINCT p.page_id, p.book, p.cat_path, p.title, p.url, p.content_md, p.char_len
          FROM commands c
          JOIN pages p ON p.page_id = c.page_id
          WHERE p.book = ? AND ${spec.catSql}
            AND (c.name_lower = ? OR c.name_lower LIKE ? OR c.name_lower LIKE ? OR p.title LIKE ?)
          LIMIT 6
        `).all(spec.book, qLower, `${qLower}%`, `%${bareName}%`, `%${q}%`);
        for (const r of cmdHits) {
          const exactTitle = r.title.toLowerCase().includes(qLower) || r.title.toLowerCase().includes(bareName);
          addCandidate({ ...r, platform_tag: spec.tag }, exactTitle ? 1 : 2);
        }

        // 2. Full-text / title match in that platform's UI pages
        const pageHits = db.prepare(`
          SELECT p.page_id, p.book, p.cat_path, p.title, p.url, p.content_md, p.char_len
          FROM pages p
          WHERE p.book = ? AND ${spec.catSql}
            AND (LOWER(p.title) LIKE ? OR LOWER(p.content_plain) LIKE ?)
          LIMIT 6
        `).all(spec.book, `%${qLower}%`, `%${qLower}%`);
        for (const r of pageHits) {
          const inTitle = r.title.toLowerCase().includes(qLower);
          addCandidate({ ...r, platform_tag: spec.tag }, inTitle ? 0 : 3);
        }
      }

      const sorted = Array.from(matchedPages.values())
        .sort((a, b) => a.priority - b.priority || a.char_len - b.char_len)
        .slice(0, 5);

      const perPageCap = sorted.length <= 2 ? 4500 : 2800;
      return sorted.map((p) => {
        const truncated = p.content_md.length > perPageCap;
        return {
          page_id: p.page_id,
          book: p.book,
          platform: p.platform_tag,
          cat_path: p.cat_path,
          title: p.title,
          url: p.url,
          char_len: p.char_len,
          truncated,
          hint: truncated ? `内容已截断（共 ${p.char_len} 字），请调用 get_page(page_id=${p.page_id}) 分段读取完整文档。` : undefined,
          content_md: truncated ? `${p.content_md.slice(0, perPageCap)}\n\n...[truncated]` : p.content_md,
        };
      });
    });

    return jsonResult({
      query,
      platform,
      count: result.length,
      widgets: result,
    });
  }
);

// 6. get_page
server.tool(
  'get_page',
  '精确读取指定 page_id 的官方文档内容，支持通过 section 关键词定位章节/行以及 offset/max_chars 分段读取超大页面（如 6 万字命令汇总页 962）。',
  {
    page_id: z.number().int().describe('ShowDoc 官方页面 ID（如 962、1208、1209、926、9388、1544）'),
    section: z.string().optional().describe('可选定位关键词；若命中则自动从该章节/行附近开始切片'),
    offset: z.number().int().min(0).default(0).optional().describe('字符偏移量（默认 0）'),
    max_chars: z.number().int().min(200).max(20000).default(8000).optional().describe('本次返回最大字符数（默认 8000，最大 20000）'),
  },
  async ({ page_id, section, offset = 0, max_chars = 8000 }) => {
    const data = withDb((db) => {
      const page = db
        .prepare('SELECT page_id, book, item_id, cat_id, cat_path, title, url, addtime, content_md, char_len FROM pages WHERE page_id = ?')
        .get(page_id);
      if (!page) {
        return { error: `Page page_id=${page_id} not found in local database.` };
      }

      const full = page.content_md || '';
      const safeMax = Math.max(200, Math.min(20000, max_chars || 8000));
      let startOffset = Math.max(0, offset || 0);
      let matchedSectionAt = null;

      if (section && section.trim()) {
        const needle = section.trim().toLowerCase();
        const lowerFull = full.toLowerCase();
        // Prefer heading match first, then any match
        const headingRegex = new RegExp(`^#{1,6}[^\\n]*${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^\\n]*$`, 'im');
        const hm = full.match(headingRegex);
        let idx = hm ? hm.index : lowerFull.indexOf(needle, startOffset);
        if (idx === -1 && startOffset > 0) {
          idx = lowerFull.indexOf(needle);
        }
        if (idx !== -1) {
          // Back up to start of line (or slightly before for table context)
          const lineStart = full.lastIndexOf('\n', Math.max(0, idx - 120));
          startOffset = lineStart === -1 ? 0 : lineStart + 1;
          matchedSectionAt = idx;
        }
      }

      const slice = full.slice(startOffset, startOffset + safeMax);
      const nextOffset = startOffset + slice.length < full.length ? startOffset + slice.length : null;

      return {
        page_id: page.page_id,
        book: page.book,
        cat_path: page.cat_path,
        title: page.title,
        url: page.url,
        total_chars: full.length,
        offset: startOffset,
        returned_chars: slice.length,
        has_more: nextOffset !== null,
        next_offset: nextOffset,
        section_query: section || null,
        section_matched: section ? matchedSectionAt !== null : undefined,
        content_md: slice,
      };
    });

    return jsonResult(data);
  }
);

// 7. lint_996_script
server.tool(
  'lint_996_script',
  '静态校验 996 传世 TXT 脚本、自定义 UI 标记、服务端 Lua 或客户端 Lua 代码，检查官方红线（裸 {}、..\\ 路径、块闭合、UI大小写、SendUi 白名单、疑似幻觉命令/API）。',
  {
    code: z.string().min(1).describe('待校验的脚本或 UI 源码'),
    mode: z
      .enum(['txt_script', 'ui_markup', 'server_lua', 'client_lua'])
      .describe('校验模式：txt_script / ui_markup / server_lua / client_lua'),
    filename: z.string().optional().describe('可选文件名，用于在提示中标明落地文件'),
  },
  async ({ code, mode, filename }) => {
    const report = withDb((db) => lint996Script(db, { code, mode, filename }));
    return jsonResult(report);
  }
);

// 8. sync_docs
server.tool(
  'sync_docs',
  '从官方 ShowDoc 站点在线增量同步（或强制全量同步）三套 996 传世文档到本地 SQLite 并重建索引。',
  {
    books: z
      .array(z.enum(['txt', 'server_lua', 'client_lua']))
      .optional()
      .describe('可选要同步的文档库列表，默认同步全部三套'),
    force: z.boolean().default(false).optional().describe('是否强制全量重新抓取（默认 false，仅增量同步变化页面）'),
  },
  async ({ books, force = false }) => {
    const meta = await syncBooks({
      books: books && books.length > 0 ? books : BOOK_KEYS,
      force,
      dbPath: DB_PATH,
      metaPath: META_PATH,
      log: (msg) => console.error(msg),
    });
    return jsonResult({
      synced_at: meta.synced_at,
      duration_ms: meta.duration_ms,
      total_pages: meta.total_pages,
      total_catalogs: meta.total_catalogs,
      total_commands: meta.total_commands,
      last_run: meta.last_run.totals,
      books: meta.last_run.books,
    });
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[woool996-docs-mcp] MCP stdio server ready.');
}

main().catch((err) => {
  console.error('[woool996-docs-mcp] Fatal startup error:', err);
  process.exit(1);
});

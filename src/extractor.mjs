import { markdownToPlain } from './text.mjs';

function cleanCell(str) {
  return String(str || '')
    .replace(/<br\s*\/?>/gi, '; ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\\_/g, '_')
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitTableRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((c) => cleanCell(c));
}

function isTableSeparator(line) {
  const t = line.trim();
  if (!t.includes('-')) return false;
  return /^\|?[\s:|-]+\|?$/.test(t);
}

/**
 * Parse markdown tables from content_md into arrays of { headers, rows }.
 */
function parseMarkdownTables(md) {
  const lines = md.split('\n');
  const tables = [];
  let i = 0;
  while (i < lines.length - 1) {
    const line = lines[i].trim();
    const next = lines[i + 1]?.trim() || '';
    if (line.includes('|') && isTableSeparator(next)) {
      const headers = splitTableRow(line);
      const rows = [];
      i += 2;
      while (i < lines.length) {
        const rowLine = lines[i].trim();
        if (!rowLine || !rowLine.includes('|') || rowLine.startsWith('#')) break;
        if (!isTableSeparator(rowLine)) {
          rows.push(splitTableRow(rowLine));
        }
        i++;
      }
      if (headers.length >= 2 && rows.length > 0) {
        tables.push({ headers, rows });
      }
      continue;
    }
    i++;
  }
  return tables;
}

function extractParamSummaryFromTable(table) {
  if (!table || !table.rows.length) return '';
  const h = table.headers.map((x) => x.toLowerCase());
  const isParamTable = h.some((x) => /参数|param|字段|属性|key|名称|类型/.test(x));
  if (!isParamTable) return '';
  return table.rows
    .slice(0, 16)
    .map((r) => r.filter(Boolean).join(': '))
    .filter(Boolean)
    .join(' | ')
    .slice(0, 600);
}

function dedupeEntries(entries) {
  const map = new Map();
  for (const e of entries) {
    const name = String(e.name || '').trim();
    if (!name || name.length > 100) continue;
    const key = `${e.book}|${e.kind}|${name.toLowerCase()}|${e.page_id}`;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, {
        ...e,
        name,
        name_lower: name.toLowerCase(),
        signature: String(e.signature || name).slice(0, 300),
        params: String(e.params || '').slice(0, 600),
        description: String(e.description || '').slice(0, 500),
      });
    } else {
      if (e.signature && e.signature.length > prev.signature.length) {
        prev.signature = String(e.signature).slice(0, 300);
      }
      if (e.params && e.params.length > prev.params.length) {
        prev.params = String(e.params).slice(0, 600);
      }
      if (e.description && e.description.length > prev.description.length) {
        prev.description = String(e.description).slice(0, 500);
      }
    }
  }
  return Array.from(map.values());
}

function extractTxtPage(page) {
  const results = [];
  const md = page.content_md || '';
  const catPath = page.cat_path || '';
  const title = page.title || '';
  const base = {
    book: page.book,
    page_id: page.page_id,
    cat_path: catPath,
    title,
    url: page.url,
  };

  // 1. Parse command/check/trigger/widget summary tables
  const tables = parseMarkdownTables(md);
  for (const t of tables) {
    const h0 = (t.headers[0] || '').toLowerCase();
    const hAll = t.headers.join(' ');
    const looksLikeCmdTable =
      /命令|格式|指令|函数|脚本|检测|触发|标签/.test(h0) ||
      page.page_id === 962 ||
      /命令及格式|检测命令|脚本命令/.test(hAll);

    if (looksLikeCmdTable) {
      for (const row of t.rows) {
        const col0 = row[0] || '';
        if (!col0 || col0.length < 2) continue;

        const trigMatch = col0.match(/\[@[A-Za-z0-9_\u4e00-\u9fff-]+\]/);
        if (trigMatch) {
          results.push({
            ...base,
            kind: 'trigger',
            name: trigMatch[0],
            signature: col0,
            params: row[1] || '',
            description: row.slice(2).filter(Boolean).join('；') || row[1] || '',
          });
          continue;
        }

        const cmdMatch = col0.match(/^(#?[A-Za-z][A-Za-z0-9_]{1,48})\b/);
        if (cmdMatch) {
          const name = cmdMatch[1];
          const isCheck =
            /^check/i.test(name) ||
            /^equal$/i.test(name) ||
            /^large$/i.test(name) ||
            /^small$/i.test(name) ||
            /^(?:is|has|have|in|on|gender|random|dayofweek|hour|min)/i.test(name) ||
            /检测/.test(catPath) ||
            /检测/.test(title);
          const params = [row[1], row[2]].filter(Boolean).join(' | ');
          const desc = row[3] || row[2] || row[1] || title;
          results.push({
            ...base,
            kind: isCheck ? 'check' : 'command',
            name,
            signature: col0,
            params,
            description: desc,
          });
        }
      }
    }
  }

  // 2. UI widget pages under 自定义界面专题 or containing <Tag|...> syntax
  const isUiPage = /自定义界面|界面控件|UI|按钮|面板|组件/i.test(catPath) || /自定义界面|界面控件|组件/.test(title);
  if (isUiPage) {
    const tagRegex = /<([A-Za-z][A-Za-z0-9_]{1,30})\|([^>\n]{2,200})>/g;
    const seenTags = new Set();
    let m;
    while ((m = tagRegex.exec(md)) !== null) {
      const tag = m[1];
      if (/^(?:br|font|img|span|div|p|b|i|u|tr|td|th|table)$/i.test(tag)) continue;
      if (seenTags.has(tag.toLowerCase())) continue;
      seenTags.add(tag.toLowerCase());
      const firstLineDesc = markdownToPlain(md).slice(0, 220);
      results.push({
        ...base,
        kind: 'ui_widget',
        name: tag,
        signature: `<${tag}|${m[2].slice(0, 140)}>`,
        params: tables[0] ? extractParamSummaryFromTable(tables[0]) : '',
        description: `${title}：${firstLineDesc}`,
      });
    }

    const titleWidgetMatch = title.match(/\b([A-Z][A-Za-z0-9_]{1,30})\b/);
    if (titleWidgetMatch && !seenTags.has(titleWidgetMatch[1].toLowerCase())) {
      results.push({
        ...base,
        kind: 'ui_widget',
        name: titleWidgetMatch[1],
        signature: title,
        params: tables[0] ? extractParamSummaryFromTable(tables[0]) : '',
        description: `${title} (${catPath})`,
      });
    }
  }

  // 3. Extract [@Trigger] markers from trigger / QFunction / QManage / Robot pages
  if (/触发|QFunction|QManage|QF|QM|Robot|事件/i.test(`${catPath} ${title}`)) {
    const triggerLines = md.match(/\[@[A-Za-z0-9_]+\][^\n]*/g) || [];
    const seenTrig = new Set();
    for (const line of triggerLines.slice(0, 120)) {
      const tm = line.match(/^(\[@[A-Za-z0-9_]+\])\s*(.*)$/);
      if (!tm) continue;
      const trigName = tm[1];
      if (seenTrig.has(trigName.toLowerCase())) continue;
      seenTrig.add(trigName.toLowerCase());
      results.push({
        ...base,
        kind: 'trigger',
        name: trigName,
        signature: trigName,
        params: '',
        description: cleanCell(tm[2]) || `${title} 引擎触发`,
      });
    }
  }

  // 4. Dedicated command/check pages in 脚本命令专题 or 系统功能专题
  if (/脚本命令|检测命令|功能命令|系统功能|变量专题/.test(catPath)) {
    const formatRegex = /(?:命令格式|语法格式|格式)\s*[:：]\s*`?([A-Za-z][A-Za-z0-9_]{1,48}(?:[^\n`]{0,160}))`?/g;
    let fm;
    while ((fm = formatRegex.exec(md)) !== null) {
      const sig = cleanCell(fm[1]);
      const nameMatch = sig.match(/^([A-Za-z][A-Za-z0-9_]{1,48})\b/);
      if (!nameMatch) continue;
      const name = nameMatch[1];
      const isCheck = /^check/i.test(name) || /检测/.test(catPath) || /检测/.test(title);
      results.push({
        ...base,
        kind: isCheck ? 'check' : 'command',
        name,
        signature: sig,
        params: tables[0] ? extractParamSummaryFromTable(tables[0]) : '',
        description: title,
      });
    }

    const titleCmd = title.match(/\b([A-Za-z][A-Za-z0-9_]{2,40})\b/);
    if (titleCmd) {
      const name = titleCmd[1];
      if (!/^(?:txt|lua|ini|ui|pc|npc|cfg|qq|qa|ok|no|id|ip|db|http|https|utf|gbk)$/i.test(name)) {
        const isCheck = /^check/i.test(name) || /检测/.test(catPath) || /检测/.test(title);
        results.push({
          ...base,
          kind: isCheck ? 'check' : 'command',
          name,
          signature: title,
          params: tables[0] ? extractParamSummaryFromTable(tables[0]) : '',
          description: markdownToPlain(md).slice(0, 220),
        });
      }
    }
  }

  return results;
}

const LUA_STOPWORDS = new Set([
  'function', 'if', 'for', 'while', 'return', 'local', 'end', 'then', 'else', 'elseif',
  'print', 'pairs', 'ipairs', 'tonumber', 'tostring', 'type', 'require', 'pcall', 'xpcall',
  'assert', 'error', 'select', 'unpack', 'setmetatable', 'getmetatable', 'string', 'table',
  'math', 'os', 'io', 'nil', 'true', 'false', 'number', 'int', 'bool', 'boolean', 'obj',
  'object', 'any', 'void', 'play', 'player', 'actor', 'param',
]);

function extractServerLuaPage(page) {
  const results = [];
  const md = page.content_md || '';
  const catPath = page.cat_path || '';
  const title = page.title || '';
  const base = {
    book: page.book,
    page_id: page.page_id,
    cat_path: catPath,
    title,
    url: page.url,
  };

  const isTriggerCat = catPath === '触发' || catPath.startsWith('触发/');

  if (isTriggerCat) {
    const tables = parseMarkdownTables(md);
    for (const t of tables) {
      for (const row of t.rows) {
        const c0 = row[0] || '';
        const fnMatch = c0.match(/\b([a-zA-Z_][a-zA-Z0-9_.:]{1,60})\b/);
        if (!fnMatch) continue;
        const name = fnMatch[1];
        if (LUA_STOPWORDS.has(name.toLowerCase())) continue;
        results.push({
          ...base,
          kind: 'lua_trigger',
          name,
          signature: c0,
          params: row[1] || '',
          description: row.slice(1).filter(Boolean).join(' | ') || title,
        });
      }
    }

    const funcRegex = /(?:function\s+|[-*]\s*`|###+\s*`?)([a-zA-Z_][a-zA-Z0-9_.:]{2,60}\s*\([^)\n]{0,160}\))/g;
    let m;
    while ((m = funcRegex.exec(md)) !== null) {
      const sig = cleanCell(m[1]);
      const name = sig.split('(')[0].trim();
      if (LUA_STOPWORDS.has(name.toLowerCase())) continue;
      results.push({
        ...base,
        kind: 'lua_trigger',
        name,
        signature: sig,
        params: '',
        description: `${title} (${catPath})`,
      });
    }
    return results;
  }

  // Split multi-function API pages by horizontal rules (*** or standalone --- after blank line) or level-3 ### headings
  const blocks = md.split(/(?:^\*{3,}\s*$|\n\n-{3,}\s*$|(?=^###(?!#)[^\n]+))/m).filter((b) => b.trim().length > 0);
  const effectiveBlocks = blocks.length > 0 ? blocks : [md];

  for (const block of effectiveBlocks) {
    const blockTables = parseMarkdownTables(block);
    const paramTable = blockTables.find((t) => /参数|param/i.test((t.headers[0] || '') + (t.headers[1] || ''))) || blockTables[0];
    const paramSummary = blockTables.map(extractParamSummaryFromTable).filter(Boolean).join(' || ');
    const inferredParams = paramTable && /参数|param/i.test(paramTable.headers[0] || '')
      ? paramTable.rows.map((r) => r[0]).filter(Boolean).join(', ')
      : '';

    const blockHeadingMatch = block.match(/^#{2,5}\s*([^\n]+)/m);
    const blockHeading = blockHeadingMatch ? cleanCell(blockHeadingMatch[1]) : title;

    // Pattern A: `- \`FuncName\`` or `- \`FuncName(a, b)\`` (standard format across all 500 server_lua API pages)
    const bulletRegex = /^\s*[-*]\s+`([a-zA-Z_][a-zA-Z0-9_.:]{1,60})(?:\s*(\([^)\n]{0,180}\)))?`\s*([^\n]*)/gm;
    let bm;
    let foundInBlock = false;
    while ((bm = bulletRegex.exec(block)) !== null) {
      const name = bm[1].trim();
      if (LUA_STOPWORDS.has(name.toLowerCase())) continue;
      if (/\.(?:lua|txt|ini|dll)$/i.test(name)) continue;
      foundInBlock = true;
      const explicitArgs = bm[2] ? cleanCell(bm[2]) : '';
      const trailingDesc = cleanCell(bm[3]);
      // Also check if code example shows an actual call signature
      const sig = explicitArgs
        ? `${name}${explicitArgs}`
        : inferredParams
          ? `${name}(${inferredParams})`
          : `${name}()`;
      const desc = trailingDesc || (blockHeading !== title ? `${title} - ${blockHeading}` : title);
      results.push({
        ...base,
        kind: /触发/.test(title) ? 'lua_trigger' : 'lua_api',
        name,
        signature: sig,
        params: paramSummary,
        description: desc,
      });
    }

    if (!foundInBlock) {
      // Pattern B: Setext heading (`FuncName`\n---- or FuncName\n----)
      const setextRegex = /^`?([a-zA-Z_][a-zA-Z0-9_.:]{1,60})`?\s*\n-{3,}\s*$/gm;
      let sx;
      while ((sx = setextRegex.exec(block)) !== null) {
        const name = sx[1].trim();
        if (LUA_STOPWORDS.has(name.toLowerCase())) continue;
        foundInBlock = true;
        results.push({
          ...base,
          kind: /触发/.test(title) ? 'lua_trigger' : 'lua_api',
          name,
          signature: inferredParams ? `${name}(${inferredParams})` : `${name}()`,
          params: paramSummary,
          description: title,
        });
      }
    }

    if (!foundInBlock) {
      // Pattern C: explicit call in heading or backticks
      const callRegex = /`([a-zA-Z_][a-zA-Z0-9_.:]{2,60})\s*(\([^)\n]{0,160}\))`/g;
      let cm;
      while ((cm = callRegex.exec(block)) !== null) {
        const name = cm[1].trim();
        if (LUA_STOPWORDS.has(name.toLowerCase())) continue;
        results.push({
          ...base,
          kind: /触发/.test(title) ? 'lua_trigger' : 'lua_api',
          name,
          signature: `${name}${cleanCell(cm[2])}`,
          params: paramSummary,
          description: title,
        });
      }
    }
  }

  // Fallback: if page title itself is an ASCII function name (e.g., "Camp", "LOLMission") and nothing matched
  if (results.length === 0) {
    const titleFnMatch = title.trim().match(/^([a-zA-Z_][a-zA-Z0-9_.:]{1,60})$/);
    if (titleFnMatch && !LUA_STOPWORDS.has(titleFnMatch[1].toLowerCase())) {
      const tables = parseMarkdownTables(md);
      const paramSummary = tables.map(extractParamSummaryFromTable).filter(Boolean).join(' || ');
      const inferredParams = tables[0] && /参数|param/i.test(tables[0].headers[0] || '')
        ? tables[0].rows.map((r) => r[0]).filter(Boolean).join(', ')
        : '';
      results.push({
        ...base,
        kind: 'lua_api',
        name: titleFnMatch[1],
        signature: `${titleFnMatch[1]}(${inferredParams})`,
        params: paramSummary,
        description: markdownToPlain(md).slice(0, 220),
      });
    }
  }

  return results;
}

function extractClientLuaPage(page) {
  const results = [];
  const md = page.content_md || '';
  const catPath = page.cat_path || '';
  const title = page.title || '';
  const base = {
    book: page.book,
    page_id: page.page_id,
    cat_path: catPath,
    title,
    url: page.url,
  };

  const isGuiCat = /^GUI$/i.test(catPath) || catPath.startsWith('GUI/');
  const isGuiTxtCat = /GUI-TXT/i.test(catPath);

  // Extract LUA_EVENT_* and LUA_TRIGGER_* constants from 游戏事件 / 游戏触发 pages
  if (/事件|触发/.test(title)) {
    const tables = parseMarkdownTables(md);
    for (const t of tables) {
      for (const row of t.rows) {
        const c0 = (row[0] || '').replace(/\\_/g, '_');
        const evMatch = c0.match(/\b(LUA_(?:EVENT|TRIGGER)_[A-Z0-9_]+)\b/);
        if (evMatch) {
          results.push({
            ...base,
            kind: 'lua_trigger',
            name: evMatch[1],
            signature: evMatch[1],
            params: row[1] || '',
            description: row.slice(1).filter(Boolean).join(' | ') || title,
          });
        }
      }
    }
    const evRegex = /\b(LUA_(?:EVENT|TRIGGER)_[A-Z0-9_]+)\b/g;
    let em;
    while ((em = evRegex.exec(md.replace(/\\_/g, '_'))) !== null) {
      results.push({
        ...base,
        kind: 'lua_trigger',
        name: em[1],
        signature: em[1],
        params: '',
        description: title,
      });
    }
  }

  // Split by headings #### or ### to pair each API with its heading description and parameter table
  const sections = md.split(/(?=^#{2,5}\s+)/m);
  for (const sec of sections) {
    const headingMatch = sec.match(/^#{2,5}\s+([^\n]+)/);
    const heading = headingMatch ? cleanCell(headingMatch[1]) : title;
    const secTables = parseMarkdownTables(sec);
    const paramSummary = secTables.map(extractParamSummaryFromTable).filter(Boolean).join(' || ');

    // Match explicit backticked or prefixed calls: `* \`Win_Create(...)\``, `SL:GetMetaValue(...)`, `GUI:Button_Create(...)`
    const apiRegex = /(?:^[-*]\s+`|`|\b)((?:(?:GUI|SL|SSR)[:.])?[A-Za-z_][A-Za-z0-9_]{2,60})\s*\(([^)\n]{0,220})\)/gm;
    let m;
    while ((m = apiRegex.exec(sec)) !== null) {
      const rawName = m[1];
      const args = cleanCell(m[2]);

      if (LUA_STOPWORDS.has(rawName.toLowerCase())) continue;
      // Reject prose parentheticals like SUPEREQUIP_SHOW(暂不可用) or Button(按钮) where args is pure Chinese note
      if (/^[\u4e00-\u9fff\s，。！？、；：（）()0-9A-Za-z-]+$/.test(args) && /暂不可用|已废弃|仅PC|仅手游|必填|可选|无|按钮|文本|图片|输入框/.test(args)) {
        continue;
      }
      // Reject ALL_CAPS meta keys unless prefixed with GUI:/SL:/SSR:
      if (!/^(?:GUI|SL|SSR)[:.]/.test(rawName) && /^[A-Z0-9_]+$/.test(rawName)) {
        continue;
      }

      let fullName = rawName;
      if (isGuiCat && !/^(?:GUI|SL|SSR)[:.]/.test(rawName) && /^[A-Z][A-Za-z0-9]*_[A-Za-z0-9_]+$/.test(rawName)) {
        fullName = `GUI:${rawName}`;
      }

      // Skip random non-API lowercase calls outside prefixed GUI/SL/SSR unless in GUI catalog
      if (!isGuiCat && !/^(?:GUI|SL|SSR)[:.]/.test(fullName)) {
        continue;
      }

      results.push({
        ...base,
        kind: 'lua_api',
        name: fullName,
        signature: `${fullName}(${args})`,
        params: paramSummary,
        description: `${title} - ${heading}`,
      });

      if (fullName !== rawName) {
        results.push({
          ...base,
          kind: 'lua_api',
          name: rawName,
          signature: `${fullName}(${args})`,
          params: paramSummary,
          description: `${title} - ${heading}`,
        });
      }
    }
  }

  // Also index GUI component page itself as ui_widget (e.g. "按钮(Button)" -> Button)
  if (isGuiCat || isGuiTxtCat) {
    const widgetMatch = title.match(/\(([A-Za-z][A-Za-z0-9_ -]{1,30})\)/) || title.match(/\b([A-Za-z][A-Za-z0-9_]{2,30})\b/);
    if (widgetMatch) {
      const wName = widgetMatch[1].trim();
      results.push({
        ...base,
        kind: 'ui_widget',
        name: wName,
        signature: `${title} (${catPath})`,
        params: '',
        description: markdownToPlain(md).slice(0, 220),
      });
    }
  }

  return results;
}

/**
 * Extract structured commands/APIs/triggers/widgets from all pages in the DB and rebuild `commands` table.
 */
export function rebuildCommandsTable(db) {
  const pages = db.prepare(`
    SELECT page_id, book, item_id, cat_id, cat_path, title, url, content_md
    FROM pages
    ORDER BY book, page_id
  `).all();

  const allEntries = [];
  for (const page of pages) {
    if (!page.content_md) continue;
    if (page.book === 'txt') {
      allEntries.push(...extractTxtPage(page));
    } else if (page.book === 'server_lua') {
      allEntries.push(...extractServerLuaPage(page));
    } else if (page.book === 'client_lua') {
      allEntries.push(...extractClientLuaPage(page));
    }
  }

  const deduped = dedupeEntries(allEntries);

  db.exec('DELETE FROM commands;');
  const insert = db.prepare(`
    INSERT INTO commands (book, kind, name, name_lower, signature, params, description, page_id, cat_path, title, url)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN;');
  try {
    for (const c of deduped) {
      insert.run(
        c.book,
        c.kind,
        c.name,
        c.name_lower,
        c.signature,
        c.params,
        c.description,
        c.page_id,
        c.cat_path,
        c.title,
        c.url
      );
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  const byBookKind = db.prepare(`
    SELECT book, kind, COUNT(*) AS cnt
    FROM commands
    GROUP BY book, kind
    ORDER BY book, kind
  `).all();

  return {
    total: deduped.length,
    breakdown: byBookKind,
  };
}

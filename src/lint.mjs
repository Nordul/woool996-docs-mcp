const BUILTIN_TXT_COMMANDS = new Set([
  'true', 'false', 'break', 'close', 'goto', 'delaygoto', 'cleardelaygoto', 'delaycall',
  'mov', 'movr', 'inc', 'dec', 'mul', 'div', 'mod', 'equal', 'large', 'small', 'random',
  'var', 'loadvar', 'savevar', 'calcvar', 'checkvar', 'sendmsg', 'sendcentermsg', 'messagebox',
  'give', 'take', 'takew', 'set', 'reset', 'check', 'checkitem', 'checkitemw', 'checklevel',
  'checkjob', 'checkgender', 'checkgold', 'checkmoney', 'money', 'changemoney', 'gamegold',
  'map', 'mapmove', 'recall', 'addbtn', 'delbtn', 'sendui', 'luadata', 'openweb', 'playeffect',
  'changemode', 'changeexp', 'killmon', 'mongen', 'param1', 'param2', 'param3', 'param4',
  'setonTimer', 'setontimer', 'setofftimer', 'addnamelist', 'delnamelist', 'checknamelist',
  'clearnamelist', 'addtextlist', 'deltextlist', 'checktextlist', 'getrandomtext', 'readrandomstr',
  'getstringpos', 'includetext', 'call', 'gmexecute', 'guildnoticemsg', 'sendtopchatboardmsg',
  'seticon', 'adduieffect', 'deluieffect', 'showitem', 'openbox', 'refreshbag', 'recalcabilitys',
  'changespeed', 'changelevel', 'checkbagsize', 'checkpkpoint', 'checkhum', 'checkmonmap',
  'checkonline', 'checkmarry', 'checkguild', 'checkcastlewar', 'checkrangehumcount', 'checkrangemoncount',
  'checkposelevel', 'checkslavecount', 'checkslaveName', 'checkslavename', 'checktitle', 'confertitle',
  'deprivetitle', 'addbuff', 'delbuff', 'hasbuff', 'checkbuff', 'setitemaddvalue', 'changeitemaddvalue',
  'setitemname', 'changeitemnamecolor', 'getvalidstr', 'getvalidstrex', 'comparetext', 'equaltext',
  'decstr', 'incstr', 'formulation', 'calcpercent', 'openbigdialogbox', 'closebigdialogbox',
  'not', 'or', 'and',
]);

// Official exceptions to the lowercase-only UI attribute rule (verified from pages 895, 897, 898, 926)
const UI_ATTR_CASE_EXCEPTIONS = new Set(['_localZOrder', 'UiLevel', 'loadDelay', 'loadStep', 'scrollWidth']);

// 官方高频 TXT 命令：抽取器只在 server_lua/其它页索引到，或标题页未收录，导致 txt 模式误报 UNKNOWN_TXT_COMMAND。
// 逐条核对 data/docs.sqlite 后补入（命令 => 文档页码）。
const EXTRA_KNOWN_TXT_COMMANDS = new Map([
  ['loopgoto', 1021], // 循环调用标签（LoopGoto @标签 次数）
  ['setstrvalue', 9203], // SetStrValue（server_lua 索引；TXT 亦可用）
  ['loopbagitems', 9328], // LoopBagItems(play, p1, p2)
  ['newreadcsv', 9292], // NewReadCsv / NewReadcsv（9292、9294）
  ['ceil', 970], // 变量操作说明：CEIL 向上取整
  ['floor', 970], // 变量操作说明：Floor 向下取整
]);

/**
 * 判断某个尖括号字符是否是 TXT 脚本里的比较运算符（而非 UI 标签定界符）。
 * 规则：`<` / `>` 两侧均为空白，或紧跟 `=`（`<=`/`>=`），或组成 `<>`，即视为比较运算符。
 * UI 标签形如 `<Img|...>`、变量 `< $STR(...)>`（后者以 `$` 开头）不会命中。
 */
function isComparisonOperator(line, i) {
  const ch = line[i];
  const prev = i === 0 ? ' ' : line[i - 1];
  const next = i + 1 >= line.length ? ' ' : line[i + 1];
  if (!/\s/.test(prev)) return false;
  if (/\s/.test(next)) return true;
  if (next === '=') return true; // <= >=
  if (ch === '<' && next === '>') return true; // <>
  if (ch === '>' && prev === '<') return true; // <>
  return false;
}

/**
 * 把 MOV/INC 的参数按“未加引号的空白”拆成 token（引号内的空格保留在同一个 token）。
 * 996 的 MOV/INC 只有 `变量 值` 两参数（page 962：MOV A B / INC A B），
 * 值里若出现未加引号的空格，引擎会在空格处截断。
 */
function splitUnquotedTokens(text) {
  const tokens = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (cur) {
        tokens.push(cur);
        cur = '';
      }
      continue;
    }
    cur += ch;
  }
  if (cur) tokens.push(cur);
  return tokens;
}

// Lua standard library & language keywords excluded when validating engine API calls
const LUA_STDLIB_GLOBALS = new Set([
  'assert', 'collectgarbage', 'dofile', 'error', 'getfenv', 'getmetatable', 'ipairs', 'load',
  'loadfile', 'loadstring', 'module', 'next', 'pairs', 'pcall', 'print', 'rawequal', 'rawget',
  'rawset', 'require', 'select', 'setfenv', 'setmetatable', 'tonumber', 'tostring', 'type',
  'unpack', 'xpcall', 'release_print', 'Release_Print',
  'string', 'table', 'math', 'io', 'os', 'debug', 'coroutine', 'package', 'bit', 'bit32', 'utf8',
  'if', 'elseif', 'else', 'then', 'end', 'for', 'while', 'repeat', 'until', 'function', 'local',
  'return', 'not', 'and', 'or', 'in', 'do', 'break', 'nil', 'true', 'false',
]);

// PC F12 built-in emoji patterns (e.g. /01.. /99 or #face or typical F12 emoji tokens / Unicode pictographs)
const PC_F12_EMOJI_REGEX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]|\[\s*表情\d*\s*\]|\{#\d{1,3}\}/u;

function buildKnownCommandSet(db, book) {
  const rows = db.prepare('SELECT DISTINCT name_lower FROM commands WHERE book = ?').all(book);
  return new Set(rows.map((r) => r.name_lower));
}

function lintUiMarkup(code) {
  const errors = [];
  const warnings = [];
  const callbacks = [];
  const tagsFound = [];

  const lines = code.split('\n');
  lines.forEach((rawLine, idx) => {
    const lineNo = idx + 1;
    const line = rawLine.trim();
    if (!line || line.startsWith(';')) return;

    // Detect unbalanced angle brackets on lines containing UI tags.
    // 比较运算符（`CHECKVAR ... < 100`、`CHECKMONEY 元宝 < 100` 等）不是 UI 标签，
    // 跳过两侧带空白 / `<=` `>=` / `<>` 的独立尖括号，避免误报 UNCLOSED_OPEN_ANGLE。
    let openCount = 0;
    for (let i = 0; i < line.length; i++) {
      if (isComparisonOperator(line, i)) continue;
      if (line[i] === '<') openCount++;
      else if (line[i] === '>') {
        openCount--;
        if (openCount < 0) {
          errors.push({ line: lineNo, code: 'UNMATCHED_CLOSE_ANGLE', message: '检测到多余的右尖括号 `>`，请检查 UI 标签闭合。' });
          openCount = 0;
        }
      }
    }
    if (openCount > 0) {
      errors.push({ line: lineNo, code: 'UNCLOSED_OPEN_ANGLE', message: `检测到 ${openCount} 个未闭合的左尖括号 \`<\`，请检查 UI 标签闭合。` });
    }

    // Parse <Tag|k=v|...> tags (handle nested <$VAR> inside values!)
    // Find each `<([A-Za-z][A-Za-z0-9_]*)\|` and scan to matching `>` accounting for nested `<$...>`
    let pos = 0;
    while (pos < line.length) {
      const start = line.indexOf('<', pos);
      if (start === -1) break;
      // Ignore variables <$...> or PC old buttons <@@!...> or simple links <文字/@tag>
      const rest = line.slice(start + 1);
      if (rest.startsWith('$') || rest.startsWith('@@') || rest.startsWith('/')) {
        pos = start + 1;
        continue;
      }

      // Scan to matching '>' considering nested '<$...>'
      let depth = 1;
      let end = start + 1;
      while (end < line.length && depth > 0) {
        if (line[end] === '<') depth++;
        else if (line[end] === '>') depth--;
        end++;
      }
      if (depth !== 0) {
        pos = start + 1;
        continue;
      }

      const inner = line.slice(start + 1, end - 1);
      pos = end;

      if (!inner.includes('|')) continue;

      const segments = inner.split('|');
      const tagName = segments[0].trim();
      if (!tagName || !/^[A-Za-z][A-Za-z0-9_]*$/.test(tagName)) continue;

      tagsFound.push({ line: lineNo, tag: tagName });

      // Rule 1: Component name must start with uppercase
      if (!/^[A-Z]/.test(tagName)) {
        errors.push({
          line: lineNo,
          code: 'UI_TAG_CASE',
          message: `自定义 UI 组件名 \`${tagName}\` 首字母必须大写（如 Button、Img、Text、Layout）。`,
        });
      }

      // Rule 2: Attribute names must be lowercase (excluding official exceptions)
      const attrs = Object.create(null);
      for (let s = 1; s < segments.length; s++) {
        const seg = segments[s];
        if (!seg) continue;
        const eqIdx = seg.indexOf('=');
        if (eqIdx === -1) {
          warnings.push({
            line: lineNo,
            code: 'UI_ATTR_NO_VALUE',
            message: `组件 \`<${tagName}>\` 中存在缺少 \`=\` 的参数片段 \`${seg}\`。`,
          });
          continue;
        }
        const key = seg.slice(0, eqIdx).trim();
        const val = seg.slice(eqIdx + 1).trim();
        if (key) attrs[key.toLowerCase()] = val;

        if (key && /[A-Z]/.test(key) && !UI_ATTR_CASE_EXCEPTIONS.has(key)) {
          errors.push({
            line: lineNo,
            code: 'UI_ATTR_CASE',
            message: `组件 \`<${tagName}>\` 的参数名 \`${key}\` 包含大写字母；996 手游 UI 规定除 \`_localZOrder\`、\`UiLevel\` 外所有参数名必须全小写。`,
          });
        }

        if (/^(?:link|link0|link2|dlink)$/.test(key.toLowerCase())) {
          callbacks.push({ line: lineNo, tag: tagName, attr: key, target: val });
        }
      }

      // Rule 3: <ItemShow> 不支持 grey=（官方 page 906 实证；灰态应写在 <Img|grey=1> / <Button|grey=1>）
      if (tagName.toLowerCase() === 'itemshow' && Object.prototype.hasOwnProperty.call(attrs, 'grey')) {
        errors.push({
          line: lineNo,
          code: 'ITEMSHOW_FORBIDDEN_GREY',
          message: '`<ItemShow>` 不支持 `grey=` 参数（官方 page 906 实证）：物品框置灰请改用 `<Img|grey=1>` 或 `<Button|grey=1>` 实现。',
        });
      }

      // Rule 4: <Img bg=1 show=5> 易导致背景定位/显示异常（实测建议 show=0）
      if (tagName.toLowerCase() === 'img' && attrs.bg === '1' && attrs.show === '5') {
        warnings.push({
          line: lineNo,
          code: 'BG_IMG_SHOW_5_WARNING',
          message: '`<Img|bg=1|show=5>`：实测主背景使用 `show=5` 容易出现定位/显示异常，建议核实是否应改为 `show=0`。',
        });
      }
    }
  });

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    summary: {
      mode: 'ui_markup',
      tags_count: tagsFound.length,
      callbacks,
      notes: [
        '组件名首字母必须大写，参数名全小写（例外：_localZOrder、UiLevel）。',
        '若通过 SendUi 展示，所有 link/link0/link2/dlink 回调标签需登记在 Envir\\FunLableList.txt 并在 QFunction-0.txt 中实现。',
      ],
    },
  };
}

function lintTxtScript(code, db, filename) {
  const errors = [];
  const warnings = [];
  const unknownCommands = [];
  const knownCommands = buildKnownCommandSet(db, 'txt');

  const lines = code.split('\n');
  let currentLabel = null;
  let currentBlock = null; // 'IF' | 'ACT' | 'SAY' | 'ELSEACT' | 'ELSESAY' | null
  let hasIfInLabel = false;
  let usesSendUi = false;
  const uiLines = [];

  lines.forEach((rawLine, idx) => {
    const lineNo = idx + 1;
    // Strip ; comments (preserve text inside UI tags if any, though ; at start or after whitespace is comment)
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith(';') || trimmed.startsWith('//')) return;

    // Check ..\ path traversal (page 1209)
    if (/\.\.\\|\.\.\//.test(trimmed)) {
      errors.push({
        line: lineNo,
        code: 'FORBIDDEN_PARENT_PATH',
        message: '检测到 `..\\` 或 `../` 路径回退：996 传世引擎明确禁止使用 `..\\..\\` 返回根目录（出处：page 1209）。',
      });
    }

    // Check PC F12 emojis (page 1208)
    if (PC_F12_EMOJI_REGEX.test(trimmed)) {
      errors.push({
        line: lineNo,
        code: 'FORBIDDEN_EMOJI',
        message: '检测到疑似表情符/PC F12 表情编码：引擎禁止使用 PC 端 F12 小表情，会导致乱码（出处：page 1208）。',
      });
    }

    // Check bare `{}` (page 1209), while allowing documented UI variable interpolation `{$...}` (page 898/905)
    const withoutUiInterpolation = trimmed.replace(/\{\$[A-Za-z0-9_()$.\u4e00-\u9fff-]+\}/g, '');
    if (/[{}]/.test(withoutUiInterpolation)) {
      errors.push({
        line: lineNo,
        code: 'FORBIDDEN_BRACES',
        message: '检测到非法花括号 `{}`：996 传世脚本严禁使用裸 `{}`（仅允许 UI 属性变量插值如 `{$STR(P0)}`；出处：page 1209、898）。',
      });
    }

    // Label line [@xxx]
    if (/^\[@[^\]]+\]/.test(trimmed)) {
      currentLabel = trimmed.match(/^(\[@[^\]]+\])/)[1];
      currentBlock = null;
      hasIfInLabel = false;
      return;
    }

    // Block directives
    const upper = trimmed.toUpperCase();
    if (upper === '#IF') {
      if (!currentLabel) {
        warnings.push({ line: lineNo, code: 'IF_WITHOUT_LABEL', message: '`#IF` 出现在任何 `[@标签]` 之前，请确认是否为片段脚本。' });
      }
      if (currentBlock === 'IF') {
        warnings.push({ line: lineNo, code: 'CONSECUTIVE_IF', message: '连续出现两个 `#IF` 而中间缺少 `#ACT`/`#SAY`。' });
      }
      currentBlock = 'IF';
      hasIfInLabel = true;
      return;
    }
    if (upper === '#ACT') {
      currentBlock = 'ACT';
      return;
    }
    if (upper === '#SAY') {
      currentBlock = 'SAY';
      return;
    }
    if (upper === '#ELSEACT') {
      if (!hasIfInLabel) {
        errors.push({ line: lineNo, code: 'ELSEACT_WITHOUT_IF', message: '`#ELSEACT` 之前缺少对应的 `#IF` 块。' });
      }
      currentBlock = 'ELSEACT';
      return;
    }
    if (upper === '#ELSESAY') {
      if (!hasIfInLabel) {
        errors.push({ line: lineNo, code: 'ELSESAY_WITHOUT_IF', message: '`#ELSESAY` 之前缺少对应的 `#IF` 块。' });
      }
      currentBlock = 'ELSESAY';
      return;
    }
    if (/^#(?:CALL|INCLUDE|DEFINE|CHILD)\b/i.test(trimmed)) {
      return;
    }

    // Collect UI markup lines inside #SAY / #ELSESAY or after SendUi / MOV s$... <Tag|...>
    if (currentBlock === 'SAY' || currentBlock === 'ELSESAY' || /<[A-Za-z][A-Za-z0-9_]*\|/.test(trimmed)) {
      uiLines.push({ lineNo, text: trimmed });
    }

    // Inspect commands inside #IF / #ACT / #ELSEACT
    if (currentBlock === 'IF' || currentBlock === 'ACT' || currentBlock === 'ELSEACT') {
      const codeOnly = trimmed.split(';')[0].trim();
      if (!codeOnly) return;

      if (/^sendui\b/i.test(codeOnly)) {
        usesSendUi = true;
      }

      const cmdMatch = codeOnly.match(/^([A-Za-z][A-Za-z0-9_]{1,48})\b/);
      if (cmdMatch) {
        const cmd = cmdMatch[1];
        const lower = cmd.toLowerCase();
        if (!BUILTIN_TXT_COMMANDS.has(lower) && !knownCommands.has(lower) && !EXTRA_KNOWN_TXT_COMMANDS.has(lower)) {
          unknownCommands.push({ line: lineNo, command: cmd });
          warnings.push({
            line: lineNo,
            code: 'UNKNOWN_TXT_COMMAND',
            message: `命令 \`${cmd}\` 未在本地 996 TXT 文档索引中命中，请用 \`search_commands\` / \`search_docs\` 核实拼写与存在性。`,
          });
        }

        // Rule 5: MOV/INC 只有 `变量 值` 两参数（page 962：MOV A B / INC A B）。
        // 值若含未加引号的内部空格，996 引擎会在第一个空格处截断（UI/文本丢失）。
        if (lower === 'mov' || lower === 'inc') {
          const args = splitUnquotedTokens(codeOnly.slice(cmdMatch[0].length));
          if (args.length > 2) {
            errors.push({
              line: lineNo,
              code: 'UNQUOTED_MOV_SPACE',
              message:
                `\`${cmd}\` 的赋值内容含 ${args.length - 1} 个未加引号的空白分隔片段：` +
                '996 引擎会按空格截断导致 UI/文本丢失，请用成对双引号 `"..."` 包裹整段值，或去掉 `text=` 内的空格（出处：page 962）。',
            });
          }
        }
      }
    }
  });

  // Also run UI markup checks on any embedded <Tag|...> lines
  let extractedCallbacks = [];
  if (uiLines.length > 0) {
    const uiRes = lintUiMarkup(code);
    for (const e of uiRes.errors) {
      errors.push(e);
    }
    for (const w of uiRes.warnings) {
      warnings.push(w);
    }
    extractedCallbacks = uiRes.summary.callbacks;
  }

  if (usesSendUi) {
    warnings.push({
      line: 0,
      code: 'SENDUI_CHECKLIST',
      message: '检测到 `SendUi` 调用：请务必将界面中的所有 `@标签` 登记到 `Envir\\FunLableList.txt`，并将对应回调写在 `Envir\\Funtion_def\\QFunction-0.txt` 中（出处：page 926、1096）。',
    });
  }

  warnings.push({
    line: 0,
    code: 'ENCODING_REMINDER',
    message: `编码提醒：${filename ? `${filename} 等 ` : ''}TXT/INI 脚本文件必须保存为 GB2312 / ANSI 编码，严禁 UTF-8（出处：page 1208）。`,
  });

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    summary: {
      mode: 'txt_script',
      uses_sendui: usesSendUi,
      ui_callbacks: extractedCallbacks,
      unknown_commands: unknownCommands,
    },
  };
}

/**
 * Strip Lua comments and string literals while preserving line numbers so keyword/bracket checks don't false-trigger.
 */
function stripLuaCommentsAndStrings(code) {
  let out = '';
  let i = 0;
  const len = code.length;

  while (i < len) {
    const ch = code[i];
    const next = code[i + 1];

    // Long comment --[=[ ... ]=]
    if (ch === '-' && next === '-') {
      const longMatch = code.slice(i + 2).match(/^\[(=*)\[/);
      if (longMatch) {
        const closeToken = `]${longMatch[1]}]`;
        const closeIdx = code.indexOf(closeToken, i + 2 + longMatch[0].length);
        const endIdx = closeIdx === -1 ? len : closeIdx + closeToken.length;
        out += code.slice(i, endIdx).replace(/[^\n]/g, ' ');
        i = endIdx;
        continue;
      }
      // Single-line comment
      const nl = code.indexOf('\n', i);
      const endIdx = nl === -1 ? len : nl;
      out += ' '.repeat(endIdx - i);
      i = endIdx;
      continue;
    }

    // Long string [=[ ... ]=]
    if (ch === '[') {
      const longStr = code.slice(i).match(/^\[(=*)\[/);
      if (longStr) {
        const closeToken = `]${longStr[1]}]`;
        const closeIdx = code.indexOf(closeToken, i + longStr[0].length);
        const endIdx = closeIdx === -1 ? len : closeIdx + closeToken.length;
        out += code.slice(i, endIdx).replace(/[^\n]/g, ' ');
        i = endIdx;
        continue;
      }
    }

    // Quoted string '...' or "..."
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      while (j < len) {
        if (code[j] === '\\') {
          j += 2;
          continue;
        }
        if (code[j] === quote) {
          j++;
          break;
        }
        if (code[j] === '\n') break;
        j++;
      }
      out += ' '.repeat(j - i);
      i = j;
      continue;
    }

    out += ch;
    i++;
  }
  return out;
}

function lintLuaScript(code, mode, db, filename) {
  const errors = [];
  const warnings = [];
  const stripped = stripLuaCommentsAndStrings(code);
  const lines = stripped.split('\n');

  // 1. Check bracket balance (), [], {}
  const stack = [];
  const pairs = { '(': ')', '[': ']', '{': '}' };
  const closing = { ')': '(', ']': '[', '}': '{' };

  lines.forEach((line, idx) => {
    const lineNo = idx + 1;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (pairs[ch]) {
        stack.push({ ch, line: lineNo });
      } else if (closing[ch]) {
        const top = stack[stack.length - 1];
        if (!top || top.ch !== closing[ch]) {
          errors.push({
            line: lineNo,
            code: 'LUA_UNMATCHED_BRACKET',
            message: `检测到不匹配的闭合符号 \`${ch}\`。`,
          });
        } else {
          stack.pop();
        }
      }
    }
  });
  for (const unclosed of stack) {
    errors.push({
      line: unclosed.line,
      code: 'LUA_UNCLOSED_BRACKET',
      message: `符号 \`${unclosed.ch}\` 未闭合。`,
    });
  }

  // 2. Check Lua block balance (function/if/for/while/repeat vs end/until)
  const blockStack = [];
  lines.forEach((line, idx) => {
    const lineNo = idx + 1;
    const tokens = line.match(/\b(?:function|if|for|while|repeat|until|end|elseif)\b/g) || [];
    for (const tok of tokens) {
      if (tok === 'function' || tok === 'if' || tok === 'for' || tok === 'while' || tok === 'repeat') {
        blockStack.push({ tok, line: lineNo });
      } else if (tok === 'until') {
        const top = blockStack[blockStack.length - 1];
        if (!top || top.tok !== 'repeat') {
          errors.push({ line: lineNo, code: 'LUA_UNMATCHED_UNTIL', message: '`until` 缺少对应的 `repeat`。' });
        } else {
          blockStack.pop();
        }
      } else if (tok === 'end') {
        const top = blockStack[blockStack.length - 1];
        if (!top || top.tok === 'repeat') {
          errors.push({ line: lineNo, code: 'LUA_UNMATCHED_END', message: '检测到多余的 `end`（缺少匹配的 `function/if/for/while`）。' });
        } else {
          blockStack.pop();
        }
      }
    }
  });
  for (const unclosed of blockStack) {
    errors.push({
      line: unclosed.line,
      code: 'LUA_UNCLOSED_BLOCK',
      message: `块关键字 \`${unclosed.tok}\` 缺少对应的 \`${unclosed.tok === 'repeat' ? 'until' : 'end'}\`。`,
    });
  }

  // 3. Collect locally defined function names so we don't flag user helpers as unknown engine APIs
  const definedFuncs = new Set();
  const defRegex = /\b(?:local\s+)?function\s+([A-Za-z_][A-Za-z0-9_.:]*)/g;
  let dm;
  while ((dm = defRegex.exec(stripped)) !== null) {
    definedFuncs.add(dm[1].toLowerCase());
    const lastSeg = dm[1].split(/[.:]/).pop();
    if (lastSeg) definedFuncs.add(lastSeg.toLowerCase());
  }
  const localAssignFuncRegex = /\blocal\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*function\b/g;
  while ((dm = localAssignFuncRegex.exec(stripped)) !== null) {
    definedFuncs.add(dm[1].toLowerCase());
  }

  // 4. Extract engine API calls and verify against local `commands` index
  const knownBook = mode === 'client_lua' ? 'client_lua' : 'server_lua';
  const knownApis = buildKnownCommandSet(db, knownBook);
  const matchedApis = new Set();
  const unknownApis = [];
  const seenUnknown = new Set();

  if (mode === 'client_lua') {
    // Match GUI:xxx, SL:xxx, SSR:xxx (and dot forms)
    const callRegex = /\b((?:GUI|SL|SSR)[:.][A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
    lines.forEach((line, idx) => {
      const lineNo = idx + 1;
      let m;
      while ((m = callRegex.exec(line)) !== null) {
        const raw = m[1];
        const normalized = raw.replace('.', ':');
        const bare = normalized.split(':')[1];
        if (knownApis.has(normalized.toLowerCase()) || knownApis.has(bare.toLowerCase())) {
          matchedApis.add(normalized);
        } else if (!seenUnknown.has(normalized.toLowerCase())) {
          seenUnknown.add(normalized.toLowerCase());
          unknownApis.push({ line: lineNo, api: normalized });
          warnings.push({
            line: lineNo,
            code: 'UNKNOWN_CLIENT_LUA_API',
            message: `客户端 Lua API \`${normalized}\` 未在本地 \`client_lua\` 文档索引中查到，疑似拼写错误或幻觉 API，请用 \`search_commands\` 核实！`,
          });
        }
      }
    });

    warnings.push({
      line: 0,
      code: 'ENCODING_REMINDER',
      message: `提示：客户端 Lua 布局放 \`dev\\GUIExport\\\`、逻辑放 \`dev\\GUILayout\\\`，且同一 \`SL:RegisterNetMsg\` 消息号只能注册一个回调（出处：client_lua page 1544）。`,
    });
  } else {
    // server_lua: check global engine function calls (ignoring method calls obj:foo or module.foo where module is stdlib/local)
    const callRegex = /(?<![.:A-Za-z0-9_])([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
    lines.forEach((line, idx) => {
      const lineNo = idx + 1;
      // Skip function declaration headers
      if (/^\s*(?:local\s+)?function\b/.test(line)) return;
      let m;
      while ((m = callRegex.exec(line)) !== null) {
        const fn = m[1];
        const lower = fn.toLowerCase();
        if (LUA_STDLIB_GLOBALS.has(fn) || LUA_STDLIB_GLOBALS.has(lower) || definedFuncs.has(lower)) {
          continue;
        }
        if (knownApis.has(lower)) {
          matchedApis.add(fn);
        } else if (!seenUnknown.has(lower)) {
          seenUnknown.add(lower);
          unknownApis.push({ line: lineNo, api: fn });
          warnings.push({
            line: lineNo,
            code: 'UNKNOWN_SERVER_LUA_API',
            message: `服务端 Lua 全局调用 \`${fn}\` 未在本地 \`server_lua\` 文档索引中查到，请确认是否为自定义全局函数或疑似幻觉 API（可用 \`search_commands\` 核实）。`,
          });
        }
      }
    });

    warnings.push({
      line: 0,
      code: 'ENCODING_REMINDER',
      message: `编码红线：${filename ? `${filename} 等 ` : ''}服务端 Lua 文件必须保存为 GBK2312 / ANSI 编码，千万不要用 UTF-8！且建议在 \`!Setup.txt\` 中开启 \`ShareNpc=1\`（出处：server_lua page 9491）。`,
    });
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    summary: {
      mode,
      matched_apis: Array.from(matchedApis),
      unknown_apis: unknownApis,
    },
  };
}

export function lint996Script(db, { code, mode, filename = '' }) {
  const text = String(code ?? '');
  if (mode === 'ui_markup') {
    return lintUiMarkup(text);
  }
  if (mode === 'txt_script') {
    return lintTxtScript(text, db, filename);
  }
  if (mode === 'server_lua' || mode === 'client_lua') {
    return lintLuaScript(text, mode, db, filename);
  }
  return {
    ok: false,
    errors: [{ line: 0, code: 'INVALID_MODE', message: `Unsupported lint mode: ${mode}` }],
    warnings: [],
    summary: { mode },
  };
}

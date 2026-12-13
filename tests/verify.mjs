import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { DB_PATH, META_PATH, ROOT_DIR } from '../src/config.mjs';
import { openDb, searchCommands, searchPages } from '../src/db.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    console.error(`  [FAIL] ${name}`);
    console.error(err);
    process.exitCode = 1;
    throw err;
  }
}

function parseToolJson(res) {
  assert.ok(res && Array.isArray(res.content) && res.content.length > 0, 'Tool result must have content');
  assert.equal(res.content[0].type, 'text');
  return JSON.parse(res.content[0].text);
}

console.log('=== 1. Local SQLite & Meta Verification ===');

await test('data/docs.sqlite and data/meta.json exist', () => {
  assert.ok(fs.existsSync(DB_PATH), `Missing DB at ${DB_PATH}`);
  assert.ok(fs.existsSync(META_PATH), `Missing meta at ${META_PATH}`);
});

await test('all three doc books are indexed with expected counts', () => {
  const db = openDb(DB_PATH, { readonly: true });
  try {
    const byBook = Object.fromEntries(
      db.prepare('SELECT book, COUNT(*) AS cnt FROM pages GROUP BY book').all().map((r) => [r.book, r.cnt])
    );
    assert.ok(byBook.txt >= 500, `Expected >=500 txt pages, got ${byBook.txt}`);
    assert.ok(byBook.server_lua >= 450, `Expected >=450 server_lua pages, got ${byBook.server_lua}`);
    assert.ok(byBook.client_lua >= 50, `Expected >=50 client_lua pages, got ${byBook.client_lua}`);

    const cmdByBook = Object.fromEntries(
      db.prepare('SELECT book, COUNT(*) AS cnt FROM commands GROUP BY book').all().map((r) => [r.book, r.cnt])
    );
    assert.ok(cmdByBook.txt >= 500, `Expected >=500 txt commands, got ${cmdByBook.txt}`);
    assert.ok(cmdByBook.server_lua >= 600, `Expected >=600 server_lua commands, got ${cmdByBook.server_lua}`);
    assert.ok(cmdByBook.client_lua >= 800, `Expected >=800 client_lua commands, got ${cmdByBook.client_lua}`);
  } finally {
    db.close();
  }
});

await test('Chinese (2+ chars) and English searches return accurate hits', () => {
  const db = openDb(DB_PATH, { readonly: true });
  try {
    const cases = [
      { q: 'SendUi', book: 'txt', expectPageId: 926 },
      { q: '自定义按钮', book: 'txt' },
      { q: 'QFunction', book: 'txt' },
      { q: '货币', book: 'txt' },
      { q: 'SendLuaNetMsg', book: 'server_lua', expectPageId: 9388 },
      { q: 'GUI:Button_Create', book: 'client_lua' },
    ];
    for (const c of cases) {
      const hits = searchPages(db, { query: c.q, book: c.book, limit: 8 });
      assert.ok(hits.length > 0, `searchPages("${c.q}", ${c.book}) returned 0 results`);
      if (c.expectPageId) {
        assert.ok(
          hits.some((h) => h.page_id === c.expectPageId),
          `Expected page_id ${c.expectPageId} for query "${c.q}", got ${hits.map((h) => h.page_id).join(',')}`
        );
      }
    }

    const cmdCases = [
      { q: 'giveitem', book: 'server_lua', expectName: 'giveitem' },
      { q: 'SendLuaNetMsg', book: 'server_lua', expectName: 'SendLuaNetMsg' },
      { q: 'GUI:Button_Create', book: 'client_lua', expectName: 'GUI:Button_Create' },
      { q: 'ITEMBOX', book: 'txt', expectName: 'ITEMBOX' },
    ];
    for (const c of cmdCases) {
      const hits = searchCommands(db, { query: c.q, book: c.book, limit: 8 });
      assert.ok(hits.length > 0, `searchCommands("${c.q}") returned 0 results`);
      assert.ok(
        hits.some((h) => h.name.toLowerCase() === c.expectName.toLowerCase()),
        `Expected command ${c.expectName} for query "${c.q}", got ${hits.map((h) => h.name).join(',')}`
      );
    }
  } finally {
    db.close();
  }
});

console.log('\n=== 2. Real MCP Stdio End-to-End Verification ===');

const serverPath = path.join(ROOT_DIR, 'src', 'server.mjs');
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [serverPath],
  cwd: ROOT_DIR,
  stderr: 'pipe',
});

const client = new Client(
  { name: 'woool996-verify-client', version: '1.0.0' },
  { capabilities: {} }
);

try {
  await client.connect(transport);

  await test('listTools exposes all 8 required MCP tools', async () => {
    const res = await client.listTools();
    const names = new Set(res.tools.map((t) => t.name));
    const expected = [
      'get_architecture_overview',
      'list_catalog',
      'search_docs',
      'search_commands',
      'get_ui_widget',
      'get_page',
      'lint_996_script',
      'sync_docs',
    ];
    for (const name of expected) {
      assert.ok(names.has(name), `Missing MCP tool: ${name}`);
    }
  });

  await test('get_architecture_overview returns grounded overview with page citations', async () => {
    const res = await client.callTool({ name: 'get_architecture_overview', arguments: { scope: 'pitfalls' } });
    const text = res.content[0].text;
    assert.ok(text.includes('GB2312'), 'pitfalls must mention GB2312');
    assert.ok(text.includes('FunLableList.txt'), 'pitfalls must mention FunLableList.txt');
    assert.ok(text.includes('1208') && text.includes('1209'), 'pitfalls must cite pages 1208 & 1209');
  });

  await test('list_catalog returns book trees and filters by cat_id / keyword', async () => {
    const allRes = parseToolJson(await client.callTool({ name: 'list_catalog', arguments: { book: 'all' } }));
    assert.ok(allRes.txt.total_pages >= 500);
    assert.ok(allRes.server_lua.total_pages >= 450);
    assert.ok(allRes.client_lua.total_pages >= 50);

    const kwRes = parseToolJson(
      await client.callTool({ name: 'list_catalog', arguments: { book: 'txt', keyword: '自定义界面' } })
    );
    assert.ok(kwRes.catalogs.length > 0 || kwRes.pages.length > 0, 'keyword filter should match 自定义界面');

    const catRes = parseToolJson(
      await client.callTool({ name: 'list_catalog', arguments: { book: 'client_lua', cat_id: 269 } })
    );
    assert.ok(catRes.pages_count >= 35, `Expected >=35 GUI pages in cat_id=269, got ${catRes.pages_count}`);
  });

  await test('search_docs handles Chinese and English queries with category filtering', async () => {
    const r1 = parseToolJson(
      await client.callTool({ name: 'search_docs', arguments: { query: 'SendUi', book: 'txt', limit: 5 } })
    );
    assert.ok(r1.count > 0 && r1.results.some((x) => x.page_id === 926));

    const r2 = parseToolJson(
      await client.callTool({
        name: 'search_docs',
        arguments: { query: '放取框', book: 'txt', category: '自定义界面', limit: 5 },
      })
    );
    assert.ok(r2.count > 0 && r2.results.every((x) => x.cat_path.includes('自定义界面')));
  });

  await test('search_commands returns structured signatures across all three books', async () => {
    const r1 = parseToolJson(
      await client.callTool({
        name: 'search_commands',
        arguments: { query: 'giveitem', book: 'server_lua', kind: 'lua_api', limit: 5 },
      })
    );
    assert.ok(r1.count > 0 && r1.results[0].signature.includes('giveitem('));

    const r2 = parseToolJson(
      await client.callTool({
        name: 'search_commands',
        arguments: { query: 'Button_Create', book: 'client_lua', kind: 'lua_api', limit: 5 },
      })
    );
    assert.ok(r2.count > 0 && r2.results.some((x) => x.name.includes('Button_Create')));
  });

  await test('get_ui_widget returns mobile, pc, and lua_gui widget documentation', async () => {
    const mobile = parseToolJson(
      await client.callTool({ name: 'get_ui_widget', arguments: { query: '放取框', platform: 'mobile' } })
    );
    assert.ok(mobile.count > 0 && mobile.widgets.some((w) => w.page_id === 905));

    const luaGui = parseToolJson(
      await client.callTool({ name: 'get_ui_widget', arguments: { query: 'GUI:Button_Create', platform: 'lua_gui' } })
    );
    assert.ok(luaGui.count > 0 && luaGui.widgets.some((w) => w.page_id === 1449));
  });

  await test('get_page supports section lookup and paginated reading on huge page 962', async () => {
    const p1 = parseToolJson(
      await client.callTool({ name: 'get_page', arguments: { page_id: 962, offset: 0, max_chars: 2000 } })
    );
    assert.ok(p1.total_chars > 50000, 'page 962 should be >50k chars');
    assert.equal(p1.returned_chars, 2000);
    assert.equal(p1.has_more, true);
    assert.equal(p1.next_offset, 2000);

    const p2 = parseToolJson(
      await client.callTool({ name: 'get_page', arguments: { page_id: 962, section: 'TAKEW', max_chars: 1500 } })
    );
    assert.equal(p2.section_matched, true);
    assert.ok(p2.content_md.includes('TAKEW'));
  });

  console.log('\n=== 3. Static Linter (lint_996_script) Verification ===');

  await test('lint_996_script passes valid txt_script and reminds SendUi checklist', async () => {
    const validTxt = `
[@main]
#IF
True
#ACT
MOV S$Ui <Button|x=10|y=20|size={$STR(P0)}|nimg=public/a.png|_localZOrder=1|UiLevel=0|link=@关闭面板>
SendUi 101 $STR(S$Ui)
BREAK
`;
    const r = parseToolJson(
      await client.callTool({
        name: 'lint_996_script',
        arguments: { code: validTxt, mode: 'txt_script', filename: 'test.txt' },
      })
    );
    assert.equal(r.ok, true, `Expected valid txt_script to pass, got errors: ${JSON.stringify(r.errors)}`);
    assert.equal(r.summary.uses_sendui, true);
    assert.ok(r.warnings.some((w) => w.code === 'SENDUI_CHECKLIST'));
    assert.ok(r.warnings.some((w) => w.code === 'ENCODING_REMINDER'));
  });

  await test('lint_996_script catches forbidden braces, parent path, bad block order, and unknown command', async () => {
    const badTxt = `
[@broken]
#ELSEACT
MOV S1 {非法花括号}
LOADVAR HUMAN 测试 ..\\QuestDiary\\bad.txt
HallucinatedMagicCmd 123
`;
    const r = parseToolJson(
      await client.callTool({ name: 'lint_996_script', arguments: { code: badTxt, mode: 'txt_script' } })
    );
    assert.equal(r.ok, false);
    const errCodes = new Set(r.errors.map((e) => e.code));
    const warnCodes = new Set(r.warnings.map((w) => w.code));
    assert.ok(errCodes.has('ELSEACT_WITHOUT_IF'), 'Should detect #ELSEACT without #IF');
    assert.ok(errCodes.has('FORBIDDEN_BRACES'), 'Should detect bare {}');
    assert.ok(errCodes.has('FORBIDDEN_PARENT_PATH'), 'Should detect ..\\ path');
    assert.ok(warnCodes.has('UNKNOWN_TXT_COMMAND'), 'Should warn on unknown TXT command');
  });

  await test('lint_996_script validates ui_markup (valid vs invalid)', async () => {
    const goodUi = `
<Img|x=0|y=0|img=public/bg.png|bg=1|loadDelay=0|_localZOrder=-2>
<Button|x=10|y=20|nimg=public/btn.png|text=确认|link=@确认按钮|dlink=@拖拽回调>
`;
    const rg = parseToolJson(
      await client.callTool({ name: 'lint_996_script', arguments: { code: goodUi, mode: 'ui_markup' } })
    );
    assert.equal(rg.ok, true, `Expected valid ui_markup to pass, got: ${JSON.stringify(rg.errors)}`);
    assert.equal(rg.summary.callbacks.length, 2);

    const badUi = `
<button|X=10|Color=255|text=错误按钮>
<Img|x=0|y=0|img=public/bg.png
`;
    const rb = parseToolJson(
      await client.callTool({ name: 'lint_996_script', arguments: { code: badUi, mode: 'ui_markup' } })
    );
    assert.equal(rb.ok, false);
    const codes = new Set(rb.errors.map((e) => e.code));
    assert.ok(codes.has('UI_TAG_CASE'), 'Should detect lowercase component tag');
    assert.ok(codes.has('UI_ATTR_CASE'), 'Should detect uppercase attribute name');
    assert.ok(codes.has('UNCLOSED_OPEN_ANGLE'), 'Should detect unclosed < tag');
  });

  await test('lint_996_script validates server_lua (valid APIs vs unclosed block & hallucinated API)', async () => {
    const goodLua = `
function main(play)
    local yb = QueryMoney(play, 2)
    if yb >= 100 then
        Money(play, 2, "-", 100)
        giveitem(play, "金创药", 5, 1, 0, 0)
        SendLuaNetMsg(play, 100, 0, 0, 1, "ok")
    end
end
`;
    const rg = parseToolJson(
      await client.callTool({ name: 'lint_996_script', arguments: { code: goodLua, mode: 'server_lua' } })
    );
    assert.equal(rg.ok, true, `Expected valid server_lua to pass, got: ${JSON.stringify(rg.errors)}`);
    assert.equal(rg.summary.unknown_apis.length, 0, `Unexpected unknown APIs: ${JSON.stringify(rg.summary.unknown_apis)}`);
    assert.ok(rg.summary.matched_apis.length >= 4);

    const badLua = `
function broken(play)
    if QueryMoney(play, 2) > 0 then
        FakeServerHallucinatedApi(play, 999)
end
`;
    const rb = parseToolJson(
      await client.callTool({ name: 'lint_996_script', arguments: { code: badLua, mode: 'server_lua' } })
    );
    assert.equal(rb.ok, false);
    assert.ok(rb.errors.some((e) => e.code === 'LUA_UNCLOSED_BLOCK'));
    assert.ok(rb.summary.unknown_apis.some((u) => u.api === 'FakeServerHallucinatedApi'));
  });

  await test('lint_996_script validates client_lua (valid GUI/SL APIs vs hallucinated APIs)', async () => {
    const goodClientLua = `
local function openDemo()
    local win = GUI:Win_Create("Demo", 0, 0, 400, 300, false, false, true, true, true, 0, 1)
    local btn = GUI:Button_Create(win, "OkBtn", 100, 50, "res/public/btn.png")
    GUI:addOnClickEvent(btn, function()
        SL:SendNetMsg(100, 1, 0, 0, "hello")
    end)
end
`;
    const rg = parseToolJson(
      await client.callTool({ name: 'lint_996_script', arguments: { code: goodClientLua, mode: 'client_lua' } })
    );
    assert.equal(rg.ok, true, `Expected valid client_lua to pass, got: ${JSON.stringify(rg.errors)}`);
    assert.equal(rg.summary.unknown_apis.length, 0, `Unexpected unknown client APIs: ${JSON.stringify(rg.summary.unknown_apis)}`);
    assert.ok(rg.summary.matched_apis.includes('GUI:Win_Create'));
    assert.ok(rg.summary.matched_apis.includes('SL:SendNetMsg'));

    const badClientLua = `
local function badDemo()
    GUI:FakeWidget_Create("x")
    SL:NotARealNetFunction(123)
end
`;
    const rb = parseToolJson(
      await client.callTool({ name: 'lint_996_script', arguments: { code: badClientLua, mode: 'client_lua' } })
    );
    assert.equal(rb.ok, true); // syntactically valid, but flagged with unknown API warnings
    assert.ok(rb.summary.unknown_apis.some((u) => u.api === 'GUI:FakeWidget_Create'));
    assert.ok(rb.summary.unknown_apis.some((u) => u.api === 'SL:NotARealNetFunction'));
  });

  console.log(`\nALL ${passed} TESTS PASSED!`);
} finally {
  await client.close();
}

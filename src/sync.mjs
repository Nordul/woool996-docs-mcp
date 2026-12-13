import fs from 'node:fs';
import path from 'node:path';
import {
  BOOKS,
  BOOK_KEYS,
  DB_PATH,
  META_PATH,
  SHOWDOC_ITEM_API,
  SHOWDOC_PAGE_API,
  pageUrl,
} from './config.mjs';
import { openDb, rebuildFtsIndexes } from './db.mjs';
import { rebuildCommandsTable } from './extractor.mjs';
import { cleanMarkdown, markdownToPlain } from './text.mjs';

const DEFAULT_CONCURRENCY = 7;
const MAX_RETRIES = 3;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function postFormJson(url, formParams, retries = MAX_RETRIES) {
  const body = new URLSearchParams(formParams).toString();
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 20000);
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'User-Agent': 'woool996-docs-mcp/1.0',
          },
          body,
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} ${res.statusText}`);
        }
        const json = await res.json();
        if (json.error_code !== 0 && json.error_code !== '0') {
          throw new Error(`ShowDoc API error ${json.error_code}: ${json.error_message || 'unknown'}`);
        }
        return json.data;
      } finally {
        clearTimeout(timeout);
      }
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await sleep(300 * attempt * attempt);
      }
    }
  }
  throw lastErr;
}

/**
 * Flatten ShowDoc item menu into catalogs list and pages list.
 */
function flattenMenu(bookKey, itemId, menu) {
  const catalogs = [];
  const pages = [];

  // Root-level pages (cat_id = 0)
  for (const p of menu?.pages || []) {
    pages.push({
      book: bookKey,
      item_id: itemId,
      page_id: Number(p.page_id),
      cat_id: 0,
      cat_path: '',
      title: String(p.page_title || '').trim() || `Page ${p.page_id}`,
      menu_addtime: String(p.addtime || ''),
    });
  }

  let orderCounter = 0;
  function walk(catList, parentId, prefix) {
    for (const c of catList || []) {
      const catId = Number(c.cat_id);
      const catName = String(c.cat_name || '').trim();
      const catPath = prefix ? `${prefix}/${catName}` : catName;
      catalogs.push({
        book: bookKey,
        item_id: itemId,
        cat_id: catId,
        parent_cat_id: parentId,
        cat_name: catName,
        cat_path: catPath,
        sort_order: orderCounter++,
      });

      for (const p of c.pages || []) {
        pages.push({
          book: bookKey,
          item_id: itemId,
          page_id: Number(p.page_id),
          cat_id: catId,
          cat_path: catPath,
          title: String(p.page_title || '').trim() || `Page ${p.page_id}`,
          menu_addtime: String(p.addtime || ''),
        });
      }

      if (Array.isArray(c.catalogs) && c.catalogs.length > 0) {
        walk(c.catalogs, catId, catPath);
      }
    }
  }

  walk(menu?.catalogs, 0, '');
  return { catalogs, pages };
}

async function runPool(items, concurrency, worker) {
  let idx = 0;
  const results = new Array(items.length);
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await worker(items[current], current);
    }
  });
  await Promise.all(runners);
  return results;
}

function buildCatalogSummary(db) {
  const booksSummary = {};
  for (const key of BOOK_KEYS) {
    const info = BOOKS[key];
    const pageCount = db.prepare('SELECT COUNT(*) AS cnt FROM pages WHERE book = ?').get(key).cnt;
    const emptyCount = db.prepare('SELECT COUNT(*) AS cnt FROM pages WHERE book = ? AND char_len = 0').get(key).cnt;
    const catCount = db.prepare('SELECT COUNT(*) AS cnt FROM catalogs WHERE book = ?').get(key).cnt;
    const cmdCount = db.prepare('SELECT COUNT(*) AS cnt FROM commands WHERE book = ?').get(key).cnt;
    const topCatalogs = db.prepare(`
      SELECT cat_id, cat_name, cat_path
      FROM catalogs
      WHERE book = ? AND parent_cat_id = 0
      ORDER BY sort_order
    `).all(key);

    booksSummary[key] = {
      item_id: info.item_id,
      label: info.label,
      catalogs_count: catCount,
      pages_count: pageCount,
      empty_pages_count: emptyCount,
      commands_count: cmdCount,
      top_catalogs: topCatalogs,
    };
  }
  return booksSummary;
}

/**
 * Sync one or more ShowDoc books into local SQLite and rebuild commands + FTS5 + meta.json.
 */
export async function syncBooks({
  books = BOOK_KEYS,
  force = false,
  concurrency = DEFAULT_CONCURRENCY,
  dbPath = DB_PATH,
  metaPath = META_PATH,
  log = () => {},
} = {}) {
  const targetBooks = (Array.isArray(books) && books.length > 0 ? books : BOOK_KEYS).filter(
    (b) => Object.prototype.hasOwnProperty.call(BOOKS, b)
  );
  if (targetBooks.length === 0) {
    throw new Error(`Invalid books list. Valid keys: ${BOOK_KEYS.join(', ')}`);
  }

  const startedAt = Date.now();
  const db = openDb(dbPath);
  const stats = {
    started_at: new Date(startedAt).toISOString(),
    force,
    books: {},
    totals: {
      catalogs: 0,
      pages_discovered: 0,
      fetched: 0,
      skipped: 0,
      empty: 0,
      failed: 0,
      removed: 0,
    },
  };

  try {
    const existingRows = db.prepare('SELECT page_id, addtime, char_len FROM pages').all();
    const existingMap = new Map(existingRows.map((r) => [r.page_id, r]));

    const upsertPage = db.prepare(`
      INSERT INTO pages (page_id, book, item_id, cat_id, cat_path, title, url, addtime, content_md, content_plain, char_len, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(page_id) DO UPDATE SET
        book = excluded.book,
        item_id = excluded.item_id,
        cat_id = excluded.cat_id,
        cat_path = excluded.cat_path,
        title = excluded.title,
        url = excluded.url,
        addtime = excluded.addtime,
        content_md = excluded.content_md,
        content_plain = excluded.content_plain,
        char_len = excluded.char_len,
        updated_at = excluded.updated_at
    `);

    const updatePageMeta = db.prepare(`
      UPDATE pages SET cat_id = ?, cat_path = ?, title = ?, url = ? WHERE page_id = ?
    `);

    const insertCatalog = db.prepare(`
      INSERT INTO catalogs (book, item_id, cat_id, parent_cat_id, cat_name, cat_path, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    for (const bookKey of targetBooks) {
      const cfg = BOOKS[bookKey];
      log(`[sync] Fetching catalog for ${bookKey} (item_id=${cfg.item_id}: ${cfg.label})...`);
      const itemData = await postFormJson(SHOWDOC_ITEM_API, { item_id: String(cfg.item_id) });
      const { catalogs, pages } = flattenMenu(bookKey, cfg.item_id, itemData.menu);

      // Deduplicate pages by page_id in case ShowDoc lists any page twice
      const uniquePagesMap = new Map();
      for (const p of pages) {
        if (!uniquePagesMap.has(p.page_id)) uniquePagesMap.set(p.page_id, p);
      }
      const uniquePages = Array.from(uniquePagesMap.values());

      // Refresh catalogs table for this book
      db.exec('BEGIN;');
      try {
        db.prepare('DELETE FROM catalogs WHERE book = ?').run(bookKey);
        for (const c of catalogs) {
          insertCatalog.run(c.book, c.item_id, c.cat_id, c.parent_cat_id, c.cat_name, c.cat_path, c.sort_order);
        }
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }

      // Remove pages that no longer exist in ShowDoc menu for this book
      const currentIds = new Set(uniquePages.map((p) => p.page_id));
      const oldBookPages = db.prepare('SELECT page_id FROM pages WHERE book = ?').all(bookKey);
      let removedCount = 0;
      db.exec('BEGIN;');
      try {
        const delStmt = db.prepare('DELETE FROM pages WHERE page_id = ?');
        for (const old of oldBookPages) {
          if (!currentIds.has(old.page_id)) {
            delStmt.run(old.page_id);
            removedCount++;
          }
        }
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }

      // Decide which pages to fetch vs skip (incremental by page_id + addtime)
      const toFetch = [];
      const skippedPages = [];
      for (const p of uniquePages) {
        const existing = existingMap.get(p.page_id);
        const canSkip =
          !force &&
          existing &&
          p.menu_addtime &&
          existing.addtime === p.menu_addtime;
        if (canSkip) {
          skippedPages.push(p);
        } else {
          toFetch.push(p);
        }
      }

      // Update catalog path / title for skipped pages in case a page moved directories
      if (skippedPages.length > 0) {
        db.exec('BEGIN;');
        try {
          for (const p of skippedPages) {
            updatePageMeta.run(p.cat_id, p.cat_path, p.title, pageUrl(cfg.item_id, p.page_id), p.page_id);
          }
          db.exec('COMMIT;');
        } catch (err) {
          db.exec('ROLLBACK;');
          throw err;
        }
      }

      log(
        `[sync] ${bookKey}: ${catalogs.length} dirs, ${uniquePages.length} pages (toFetch=${toFetch.length}, skipped=${skippedPages.length})`
      );

      let fetched = 0;
      let empty = 0;
      const failed = [];
      let completed = 0;

      const fetchedRecords = await runPool(toFetch, concurrency, async (p) => {
        try {
          const data = await postFormJson(SHOWDOC_PAGE_API, { page_id: String(p.page_id) });
          const rawContent = data?.page_content ?? '';
          const md = cleanMarkdown(rawContent);
          const plain = markdownToPlain(md);
          const title = String(data?.page_title || p.title || '').trim() || p.title;
          const addtime = p.menu_addtime || String(data?.addtime || '');
          fetched++;
          if (plain.length === 0) empty++;
          completed++;
          if (completed % 100 === 0 || completed === toFetch.length) {
            log(`[sync] ${bookKey}: fetched ${completed}/${toFetch.length}...`);
          }
          return {
            ok: true,
            record: {
              page_id: p.page_id,
              book: bookKey,
              item_id: cfg.item_id,
              cat_id: p.cat_id,
              cat_path: p.cat_path,
              title,
              url: pageUrl(cfg.item_id, p.page_id),
              addtime,
              content_md: md,
              content_plain: plain,
              char_len: md.length,
              updated_at: new Date().toISOString(),
            },
          };
        } catch (err) {
          completed++;
          failed.push({ page_id: p.page_id, title: p.title, error: String(err?.message || err) });
          return { ok: false };
        }
      });

      // Batch upsert fetched pages
      db.exec('BEGIN;');
      try {
        for (const item of fetchedRecords) {
          if (item && item.ok && item.record) {
            const r = item.record;
            upsertPage.run(
              r.page_id,
              r.book,
              r.item_id,
              r.cat_id,
              r.cat_path,
              r.title,
              r.url,
              r.addtime,
              r.content_md,
              r.content_plain,
              r.char_len,
              r.updated_at
            );
          }
        }
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }

      stats.books[bookKey] = {
        item_id: cfg.item_id,
        label: cfg.label,
        catalogs: catalogs.length,
        pages_discovered: uniquePages.length,
        fetched,
        skipped: skippedPages.length,
        empty,
        failed_count: failed.length,
        failed_pages: failed.slice(0, 20),
        removed: removedCount,
      };

      stats.totals.catalogs += catalogs.length;
      stats.totals.pages_discovered += uniquePages.length;
      stats.totals.fetched += fetched;
      stats.totals.skipped += skippedPages.length;
      stats.totals.empty += empty;
      stats.totals.failed += failed.length;
      stats.totals.removed += removedCount;
    }

    log('[sync] Rebuilding structured commands table...');
    const cmdStats = rebuildCommandsTable(db);
    log(`[sync] Extracted ${cmdStats.total} structured commands/APIs/triggers/widgets.`);

    log('[sync] Rebuilding FTS5 full-text indexes...');
    rebuildFtsIndexes(db);

    const finishedAt = Date.now();
    const booksSummary = buildCatalogSummary(db);
    const meta = {
      synced_at: new Date(finishedAt).toISOString(),
      duration_ms: finishedAt - startedAt,
      total_pages: db.prepare('SELECT COUNT(*) AS cnt FROM pages').get().cnt,
      total_catalogs: db.prepare('SELECT COUNT(*) AS cnt FROM catalogs').get().cnt,
      total_commands: cmdStats.total,
      commands_breakdown: cmdStats.breakdown,
      books: booksSummary,
      last_run: stats,
    };

    fs.mkdirSync(path.dirname(metaPath), { recursive: true });
    fs.writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
    log(`[sync] Done in ${((finishedAt - startedAt) / 1000).toFixed(1)}s. Wrote ${metaPath}`);

    return meta;
  } finally {
    db.close();
  }
}

// CLI entrypoint
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isMain) {
  const args = process.argv.slice(2);
  const force = args.includes('--force') || args.includes('-f');
  const bookArg = args.find((a) => a.startsWith('--books='));
  const books = bookArg ? bookArg.slice('--books='.length).split(',').map((s) => s.trim()).filter(Boolean) : BOOK_KEYS;

  syncBooks({
    books,
    force,
    log: (msg) => console.error(msg),
  })
    .then((meta) => {
      console.log(JSON.stringify({
        synced_at: meta.synced_at,
        duration_ms: meta.duration_ms,
        total_pages: meta.total_pages,
        total_catalogs: meta.total_catalogs,
        total_commands: meta.total_commands,
        commands_breakdown: meta.commands_breakdown,
        last_run_totals: meta.last_run.totals,
      }, null, 2));
    })
    .catch((err) => {
      console.error('[sync] Fatal error:', err);
      process.exit(1);
    });
}

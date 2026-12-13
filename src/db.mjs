import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DB_PATH } from './config.mjs';
import { buildFtsQuery, cjkTokenize, extractSnippet } from './text.mjs';

export function openDb(dbPath = DB_PATH, { readonly = false } = {}) {
  if (!readonly) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath, { readOnly: readonly });
  if (!readonly) {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
  }
  db.exec('PRAGMA busy_timeout = 5000;');
  if (!readonly) {
    initSchema(db);
  }
  return db;
}

export function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS catalogs (
      book TEXT NOT NULL,
      item_id INTEGER NOT NULL,
      cat_id INTEGER NOT NULL,
      parent_cat_id INTEGER NOT NULL DEFAULT 0,
      cat_name TEXT NOT NULL,
      cat_path TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (book, cat_id)
    );

    CREATE TABLE IF NOT EXISTS pages (
      page_id INTEGER PRIMARY KEY,
      book TEXT NOT NULL,
      item_id INTEGER NOT NULL,
      cat_id INTEGER NOT NULL DEFAULT 0,
      cat_path TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      addtime TEXT NOT NULL DEFAULT '',
      content_md TEXT NOT NULL DEFAULT '',
      content_plain TEXT NOT NULL DEFAULT '',
      char_len INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_pages_book ON pages(book);
    CREATE INDEX IF NOT EXISTS idx_pages_book_cat ON pages(book, cat_id);
    CREATE INDEX IF NOT EXISTS idx_pages_cat_path ON pages(cat_path);

    CREATE TABLE IF NOT EXISTS commands (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      book TEXT NOT NULL,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      name_lower TEXT NOT NULL,
      signature TEXT NOT NULL DEFAULT '',
      params TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      page_id INTEGER NOT NULL,
      cat_path TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_commands_book_kind ON commands(book, kind);
    CREATE INDEX IF NOT EXISTS idx_commands_name_lower ON commands(name_lower);
    CREATE INDEX IF NOT EXISTS idx_commands_page_id ON commands(page_id);

    CREATE VIRTUAL TABLE IF NOT EXISTS pages_fts USING fts5(
      page_id UNINDEXED,
      book UNINDEXED,
      title,
      cat_path,
      content_plain,
      tokenize="unicode61 remove_diacritics 0 tokenchars '_'"
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS commands_fts USING fts5(
      cmd_id UNINDEXED,
      book UNINDEXED,
      kind UNINDEXED,
      name,
      signature,
      description,
      params,
      tokenize="unicode61 remove_diacritics 0 tokenchars '_'"
    );
  `);
}

export function rebuildFtsIndexes(db) {
  db.exec('DELETE FROM pages_fts;');
  const pages = db.prepare('SELECT page_id, book, title, cat_path, content_plain FROM pages').all();
  const insertPageFts = db.prepare(
    'INSERT INTO pages_fts (page_id, book, title, cat_path, content_plain) VALUES (?, ?, ?, ?, ?)'
  );

  db.exec('BEGIN;');
  try {
    for (const p of pages) {
      insertPageFts.run(
        p.page_id,
        p.book,
        cjkTokenize(p.title),
        cjkTokenize(p.cat_path),
        cjkTokenize(p.content_plain)
      );
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  db.exec('DELETE FROM commands_fts;');
  const cmds = db.prepare('SELECT id, book, kind, name, signature, description, params FROM commands').all();
  const insertCmdFts = db.prepare(
    'INSERT INTO commands_fts (cmd_id, book, kind, name, signature, description, params) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );

  db.exec('BEGIN;');
  try {
    for (const c of cmds) {
      insertCmdFts.run(
        c.id,
        c.book,
        c.kind,
        cjkTokenize(c.name),
        cjkTokenize(c.signature),
        cjkTokenize(c.description),
        cjkTokenize(c.params)
      );
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

/**
 * Search pages with FTS5 (title weighted 10x, cat_path 4x, content 1x) + exact title boost + LIKE fallback.
 */
export function searchPages(db, { query, book = null, category = null, limit = 8 }) {
  const safeLimit = Math.max(1, Math.min(20, Number(limit) || 8));
  const q = String(query || '').trim();
  if (!q) return [];

  const qLower = q.toLowerCase();
  const seen = new Map();

  const filterClauses = [];
  const filterParams = [];
  if (book && book !== 'all') {
    filterClauses.push('p.book = ?');
    filterParams.push(book);
  }
  if (category && category.trim()) {
    filterClauses.push('p.cat_path LIKE ?');
    filterParams.push(`%${category.trim()}%`);
  }
  const extraWhere = filterClauses.length ? ` AND ${filterClauses.join(' AND ')}` : '';

  // 1. Exact/substring title matches first (highest signal for commands/widgets/Chinese titles)
  const titleRows = db.prepare(`
    SELECT p.page_id, p.book, p.cat_path, p.title, p.url, p.content_plain, p.char_len
    FROM pages p
    WHERE (LOWER(p.title) = ? OR LOWER(p.title) LIKE ?) ${extraWhere}
    LIMIT ?
  `).all(qLower, `%${qLower}%`, ...filterParams, safeLimit * 3);

  for (const r of titleRows) {
    const exact = r.title.toLowerCase() === qLower;
    seen.set(r.page_id, {
      ...r,
      score: exact ? -1000 : -200 - (1 / Math.max(1, r.title.length)),
    });
  }

  // 2. FTS5 AND query
  const ftsAnd = buildFtsQuery(q, { mode: 'and' });
  if (ftsAnd) {
    try {
      const ftsRows = db.prepare(`
        SELECT p.page_id, p.book, p.cat_path, p.title, p.url, p.content_plain, p.char_len,
               bm25(pages_fts, 10.0, 4.0, 1.0) AS rank
        FROM pages_fts
        JOIN pages p ON p.page_id = pages_fts.page_id
        WHERE pages_fts MATCH ? ${extraWhere}
        ORDER BY rank ASC
        LIMIT ?
      `).all(ftsAnd, ...filterParams, safeLimit * 4);

      for (const r of ftsRows) {
        const prev = seen.get(r.page_id);
        const s = Number.isFinite(r.rank) ? r.rank : 0;
        if (!prev) {
          seen.set(r.page_id, { ...r, score: s });
        } else {
          prev.score = Math.min(prev.score, prev.score + s * 0.1);
        }
      }
    } catch {
      // Ignore malformed FTS syntax and rely on fallback
    }
  }

  // 3. Fallback: LIKE on content_plain or FTS5 OR if still sparse
  if (seen.size < safeLimit) {
    const likeRows = db.prepare(`
      SELECT p.page_id, p.book, p.cat_path, p.title, p.url, p.content_plain, p.char_len
      FROM pages p
      WHERE (p.content_plain LIKE ? OR p.cat_path LIKE ?) ${extraWhere}
      LIMIT ?
    `).all(`%${q}%`, `%${q}%`, ...filterParams, safeLimit * 3);

    for (const r of likeRows) {
      if (!seen.has(r.page_id)) {
        seen.set(r.page_id, { ...r, score: 50 });
      }
    }
  }

  if (seen.size < safeLimit && q.includes(' ')) {
    const ftsOr = buildFtsQuery(q, { mode: 'or' });
    if (ftsOr) {
      try {
        const orRows = db.prepare(`
          SELECT p.page_id, p.book, p.cat_path, p.title, p.url, p.content_plain, p.char_len,
                 bm25(pages_fts, 10.0, 4.0, 1.0) AS rank
          FROM pages_fts
          JOIN pages p ON p.page_id = pages_fts.page_id
          WHERE pages_fts MATCH ? ${extraWhere}
          ORDER BY rank ASC
          LIMIT ?
        `).all(ftsOr, ...filterParams, safeLimit * 2);

        for (const r of orRows) {
          if (!seen.has(r.page_id)) {
            seen.set(r.page_id, { ...r, score: 100 + (Number.isFinite(r.rank) ? r.rank : 0) });
          }
        }
      } catch {
        // Ignore
      }
    }
  }

  return Array.from(seen.values())
    .sort((a, b) => a.score - b.score)
    .slice(0, safeLimit)
    .map((r) => ({
      page_id: r.page_id,
      book: r.book,
      cat_path: r.cat_path,
      title: r.title,
      url: r.url,
      char_len: r.char_len,
      snippet: extractSnippet(r.content_plain, q, 260),
    }));
}

/**
 * Search structured commands / Lua APIs / triggers / UI widgets.
 */
export function searchCommands(db, { query, book = null, kind = null, limit = 12 }) {
  const safeLimit = Math.max(1, Math.min(30, Number(limit) || 12));
  const q = String(query || '').trim();
  if (!q) return [];

  const qLower = q.toLowerCase();
  const strippedLower = qLower.replace(/^(?:gui|sl|ssr)[:.]/, '');

  const filterClauses = [];
  const filterParams = [];
  if (book && book !== 'all') {
    filterClauses.push('c.book = ?');
    filterParams.push(book);
  }
  if (kind && kind !== 'all') {
    filterClauses.push('c.kind = ?');
    filterParams.push(kind);
  }
  const extraWhere = filterClauses.length ? ` AND ${filterClauses.join(' AND ')}` : '';

  const seen = new Map();

  // 1. Exact / prefix / substring name match
  const directRows = db.prepare(`
    SELECT c.id, c.book, c.kind, c.name, c.signature, c.params, c.description, c.page_id, c.cat_path, c.title, c.url
    FROM commands c
    WHERE (c.name_lower = ? OR c.name_lower = ? OR c.name_lower LIKE ? OR c.name_lower LIKE ?) ${extraWhere}
    LIMIT ?
  `).all(qLower, strippedLower, `${qLower}%`, `%${strippedLower}%`, ...filterParams, safeLimit * 4);

  for (const r of directRows) {
    const nl = r.name.toLowerCase();
    let score = -100;
    if (nl === qLower || nl === strippedLower) score = -2000;
    else if (nl.startsWith(qLower) || nl.startsWith(strippedLower)) score = -600;
    else score = -200;
    seen.set(r.id, { ...r, score });
  }

  // 2. FTS5 search over commands_fts
  const ftsAnd = buildFtsQuery(q, { mode: 'and' });
  if (ftsAnd) {
    try {
      const ftsRows = db.prepare(`
        SELECT c.id, c.book, c.kind, c.name, c.signature, c.params, c.description, c.page_id, c.cat_path, c.title, c.url,
               bm25(commands_fts, 12.0, 6.0, 2.0, 1.0) AS rank
        FROM commands_fts
        JOIN commands c ON c.id = commands_fts.cmd_id
        WHERE commands_fts MATCH ? ${extraWhere}
        ORDER BY rank ASC
        LIMIT ?
      `).all(ftsAnd, ...filterParams, safeLimit * 4);

      for (const r of ftsRows) {
        const s = Number.isFinite(r.rank) ? r.rank : 0;
        if (!seen.has(r.id)) {
          seen.set(r.id, { ...r, score: s });
        }
      }
    } catch {
      // Ignore
    }
  }

  // 3. LIKE fallback on signature / description / params
  if (seen.size < safeLimit) {
    const likeRows = db.prepare(`
      SELECT c.id, c.book, c.kind, c.name, c.signature, c.params, c.description, c.page_id, c.cat_path, c.title, c.url
      FROM commands c
      WHERE (c.signature LIKE ? OR c.description LIKE ? OR c.params LIKE ?) ${extraWhere}
      LIMIT ?
    `).all(`%${q}%`, `%${q}%`, `%${q}%`, ...filterParams, safeLimit * 3);

    for (const r of likeRows) {
      if (!seen.has(r.id)) {
        seen.set(r.id, { ...r, score: 50 });
      }
    }
  }

  return Array.from(seen.values())
    .sort((a, b) => a.score - b.score || a.name.length - b.name.length)
    .slice(0, safeLimit)
    .map(({ score: _score, ...rest }) => rest);
}

const NAMED_ENTITIES = {
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  amp: '&',
  nbsp: ' ',
  ensp: ' ',
  emsp: ' ',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  copy: '©',
  reg: '®',
  times: '×',
  divide: '÷',
  laquo: '«',
  raquo: '»',
  middot: '·',
  bull: '•',
};

/**
 * Decode HTML entities returned by ShowDoc API.
 * Preserves code blocks & markdown readability.
 */
export function decodeHtmlEntities(input) {
  if (!input || typeof input !== 'string') return '';
  let out = input.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  // Decode numeric entities first, then named entities (run twice for double-encoded entities like &amp;lt;)
  for (let pass = 0; pass < 2; pass++) {
    out = out.replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    });
    out = out.replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    });
    out = out.replace(/&([a-zA-Z]+);/g, (full, name) => {
      const key = name.toLowerCase();
      return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, key) ? NAMED_ENTITIES[key] : full;
    });
  }
  return out;
}

/**
 * Normalize ShowDoc markdown content:
 * - decode HTML entities
 * - normalize <br>, <br/>, </br> in tables to readable inline breaks or spaces
 * - trim trailing whitespace
 */
export function cleanMarkdown(raw) {
  let md = decodeHtmlEntities(raw);
  // Convert malformed </br> to <br/>
  md = md.replace(/<\/br\s*>/gi, '<br/>');
  return md.trim();
}

/**
 * Convert markdown to plain searchable text while keeping identifiers, Chinese text, and parameter info.
 */
export function markdownToPlain(md) {
  if (!md) return '';
  return md
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:p|div|span|font|b|strong|i|em|u|center|tr|td|th|table|tbody|thead|ul|ol|li|pre|code|h[1-6])[^>]*>/gi, ' ')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/```[a-zA-Z0-9_-]*\n?/g, '\n')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[|\s:-]+$/gm, '')
    .replace(/\|/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Insert spaces around each CJK character so SQLite FTS5 unicode61 indexes every
 * CJK character as an individual token while keeping ASCII identifiers (with `_`) intact.
 * This allows exact phrase matching for 2+ char Chinese terms (e.g. "货币", "自定义按钮")
 * as well as exact/prefix matching for English identifiers (e.g. SendUi, QFunction, Button_Create).
 */
export function cjkTokenize(text) {
  if (!text) return '';
  return String(text)
    .replace(/([\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff])/g, ' $1 ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Build an FTS5 MATCH expression for a user query.
 * Splits whitespace-separated terms; each term containing CJK becomes a phrase of spaced CJK chars;
 * ASCII terms with `:` or `.` become phrase matches; pure ASCII identifiers allow prefix match when len >= 3.
 */
export function buildFtsQuery(rawQuery, { mode = 'and' } = {}) {
  if (!rawQuery || typeof rawQuery !== 'string') return '';
  const cleaned = rawQuery
    .replace(/["'`*^(){}\[\]]/g, ' ')
    .trim();
  if (!cleaned) return '';

  const parts = cleaned.split(/\s+/).filter(Boolean);
  const clauses = [];

  for (const part of parts) {
    // Split on punctuation except underscore
    const hasCjk = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(part);
    if (hasCjk) {
      const tokenized = cjkTokenize(part).replace(/[^\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaffa-zA-Z0-9_\s]/g, ' ').replace(/\s+/g, ' ').trim();
      if (tokenized) {
        clauses.push(`"${tokenized}"`);
      }
    } else {
      const subTokens = part.split(/[^a-zA-Z0-9_]+/).filter(Boolean);
      if (subTokens.length === 1) {
        const tok = subTokens[0];
        if (tok.length >= 3) {
          clauses.push(`${tok}*`);
        } else {
          clauses.push(`"${tok}"`);
        }
      } else if (subTokens.length > 1) {
        clauses.push(`"${subTokens.join(' ')}"`);
      }
    }
  }

  if (clauses.length === 0) return '';
  return mode === 'or' ? clauses.join(' OR ') : clauses.join(' AND ');
}

/**
 * Generate a focused snippet around the best matching term in plain text.
 */
export function extractSnippet(text, query, maxLen = 280) {
  if (!text) return '';
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= maxLen) return flat;

  const terms = String(query || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  const lower = flat.toLowerCase();
  let bestIdx = -1;
  for (const t of terms) {
    const idx = lower.indexOf(t.toLowerCase());
    if (idx !== -1) {
      bestIdx = idx;
      break;
    }
  }

  if (bestIdx === -1) {
    return `${flat.slice(0, maxLen - 1)}…`;
  }

  const start = Math.max(0, bestIdx - Math.floor(maxLen * 0.3));
  const end = Math.min(flat.length, start + maxLen);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < flat.length ? '…' : '';
  return `${prefix}${flat.slice(start, end)}${suffix}`;
}

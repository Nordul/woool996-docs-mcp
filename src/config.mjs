import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const DB_PATH = path.join(DATA_DIR, 'docs.sqlite');
export const META_PATH = path.join(DATA_DIR, 'meta.json');

export const SHOWDOC_BASE_URL = 'http://cshelp.996m2.com';
export const SHOWDOC_ITEM_API = `${SHOWDOC_BASE_URL}/server/index.php?s=/api/item/info`;
export const SHOWDOC_PAGE_API = `${SHOWDOC_BASE_URL}/server/index.php?s=/api/page/info`;

export const BOOKS = {
  txt: {
    book: 'txt',
    item_id: 17,
    label: '996传世引擎在线文档（新版）',
    description: '前后端目录结构、数据库、变量、自定义界面 UI、TXT 脚本命令大全、检测命令、引擎触发等',
  },
  server_lua: {
    book: 'server_lua',
    item_id: 43,
    label: '服务端Lua说明',
    description: '服务端 Lua 接口与触发说明',
  },
  client_lua: {
    book: 'client_lua',
    item_id: 24,
    label: '传世Lua客户端说明',
    description: '客户端 Lua GUI、GUI-TXT 与更新日志说明',
  },
};

export const BOOK_KEYS = Object.keys(BOOKS);

export function pageUrl(itemId, pageId) {
  return `${SHOWDOC_BASE_URL}/web/#/${itemId}/${pageId}`;
}

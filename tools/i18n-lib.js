// tools/i18n-lib.js — Mizu Phone i18n 共用工具（零依賴）
// 供 tools/i18n-auto.js 使用；日後 tools/i18n-check.js 也可改為共用。
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const CONFIG = path.join(ROOT, 'js', 'config.js');

/* ── Allowlist：允許保留中文的檔案（AI Prompt / 資料 / 純 console 模組） ── */
const ALLOW_FILES = new Set([
  'js/prompt.js',
  'js/meeting-prompt.js',
  'js/ao3-prompt.js',
  'js/channel-ai.js',
  'js/chat-ai.js',
  'js/yume-ai.js',
  'js/mcp-core.js',
  'js/memory.js',
  'js/chat-parse.js',
  'functions/_lib/social-link.js',
  'worker/social-link-worker.js',
]);

/* ── 允許保留的完整字串（品牌 / 語言名） ── */
const ALLOW_STRINGS = new Set([
  '繁體中文', '简体中文', '日本語', '粤语', '廣東話',
  'Mizu Phone', 'Yume', 'AO3', 'Meeting', 'Together', 'iMessage',
]);

/* ── 協定標記前綴（訊息解析格式，不可翻譯） ── */
const ALLOW_PREFIX = [
  '[语音:', '[語音:', '[表情:', '[转账:', '[轉賬:',
  '[图片:', '[圖片:', '[通话:', '[通話:', '【回复】', '【回覆】',
];

/* ── 資料型常數（內容資料，不翻譯） ── */
const DATA_CONST_RE =
  /(?:^|[^A-Za-z0-9_$])(MOOD_ALIAS|MOOD_KINDS|STOPWORD|STOP_WORDS|SYNONYM|SYNONYMS|ALIAS|DEFAULT_CATEGORIES|DEFAULT_MEMBERS)\b/;

/* 資料型常數名稱（用於偵測整個陣列/物件區塊） */
const DATA_NAME_RE =
  /(?:^|_)(?:DEFAULT|SEED|PRESET|SAMPLE|MOCK|RANDOM|NICKNAME|ALIAS|ALIASES|STOPWORD|STOP_WORD|SYNONYM|SYNONYMS|MOOD|MOODS|FLAVOR|MEMBER|MEMBERS|CATEGOR|THEME|THEMES|POOL|PROMPT|PROMPTS|SCHEMA|SCHEMAS|FANWORK|KEYWORDS|KEYWORD|TAGS|TAG|TIERS|TIER|REL|CASES|CASE|TESTS|TEST|NATIVES|NATIVE|PATTERNS|PATTERN|REGEX|STRUCT|COT|WD|DAYLABEL)(?:$|_)/i;

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const CJK_G = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;

function rel(p) {
  return path.relative(ROOT, p).replace(/\\/g, '/');
}

function walk(dir, exts, out) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, exts, out);
    else if (exts.some((e) => name.endsWith(e))) out.push(p);
  }
  return out;
}

/* 回傳 lineAt(pos) → 1-based 行號；O(log n) 查詢 */
function makeLineAt(src) {
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === '\n') starts.push(i + 1);
  return function lineAt(pos) {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

function skipString(src, i) {
  const q = src[i];
  i++;
  while (i < src.length) {
    if (src[i] === '\\') { i += 2; continue; }
    if (src[i] === q) return i + 1;
    i++;
  }
  return i;
}

function skipComment(src, i) {
  if (src[i] === '/' && src[i + 1] === '/') {
    while (i < src.length && src[i] !== '\n') i++;
    return i;
  }
  if (src[i] === '/' && src[i + 1] === '*') {
    i += 2;
    while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++;
    return i + 2;
  }
  return i;
}

/* 由 open 位置的 [ 或 { 找到對應結尾（忽略字串/註解） */
function matchBracket(src, open) {
  const openCh = src[open];
  const closeCh = openCh === '{' ? '}' : ']';
  let depth = 0;
  let i = open;
  while (i < src.length) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '`') { i = skipString(src, i); continue; }
    if (c === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) { i = skipComment(src, i); continue; }
    if (c === openCh) depth++;
    else if (c === closeCh) {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

/* 找出「資料型常數」的陣列/物件區塊，回傳 [[start,end], ...] */
function findDataRanges(src) {
  const ranges = [];
  const re = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(\[|\{)/g;
  let m;
  while ((m = re.exec(src))) {
    if (!DATA_NAME_RE.test(m[1])) continue;
    const open = m.index + m[0].length - 1;
    const close = matchBracket(src, open);
    if (close > open) ranges.push([open, close]);
  }
  return ranges;
}

/* 只把「註解」換成空白（保留字串內容），供 key 參照掃描使用 */
function stripComments(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '`') {
      const end = skipString(src, i);
      out += src.slice(i, end);
      i = end;
      continue;
    }
    if (c === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) {
      const end = skipComment(src, i);
      out += src.slice(i, end).replace(/[^\n]/g, ' ');
      i = end;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/* 找出 LANG.<key> 的物件主體範圍（不含大括號） */
function findBlock(src, key) {
  const marker = key + ': {';
  const at = src.indexOf('\n  ' + marker);
  if (at < 0) return null;
  let i = src.indexOf('{', at);
  const start = i + 1;
  let depth = 1;
  i++;
  while (i < src.length && depth > 0) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '`') { i = skipString(src, i); continue; }
    if (c === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) { i = skipComment(src, i); continue; }
    if (c === '{') depth++;
    else if (c === '}') depth--;
    i++;
  }
  return { start, end: i - 1, text: src.slice(start, i - 1) };
}

/* 用 Node vm 實際執行 js/config.js 取得 LANG */
function loadLang() {
  const code = fs.readFileSync(CONFIG, 'utf8');
  const ctx = { console: { log() {}, warn() {}, error() {} } };
  vm.createContext(ctx);
  vm.runInContext(code + '\n;globalThis.__LANG__ = LANG;', ctx);
  return ctx.__LANG__;
}

/* ── JS 字串 token 掃描（排除註解 / 支援 i18n-ignore） ── */
function scanJsStrings(src) {
  const out = [];
  const n = src.length;
  const lineAt = makeLineAt(src);
  let i = 0;
  let state = 'code';
  let q = null;
  let start = 0;

  // i18n-ignore-start / i18n-ignore-end 區塊
  const ignoreRanges = [];
  let ign = null;
  let idx = 0;
  while ((idx = src.indexOf('i18n-ignore-start', idx)) >= 0) {
    const s = idx;
    const e = src.indexOf('i18n-ignore-end', idx);
    ignoreRanges.push([s, e < 0 ? src.length : e]);
    if (e < 0) break;
    idx = e + 1;
  }
  const inIgnoreRange = (pos) => ignoreRanges.some(([a, b]) => pos >= a && pos <= b);

  while (i < n) {
    const c = src[i];
    const nx = src[i + 1] || '';
    if (state === 'code') {
      if (c === '/' && nx === '/') { state = 'line'; i += 2; continue; }
      if (c === '/' && nx === '*') { state = 'block'; i += 2; continue; }
      if (c === '"' || c === "'" || c === '`') { state = 'str'; q = c; start = i; i++; continue; }
      i++;
      continue;
    }
    if (state === 'line') { if (c === '\n') state = 'code'; i++; continue; }
    if (state === 'block') { if (c === '*' && nx === '/') { state = 'code'; i += 2; continue; } i++; continue; }
    // str
    if (c === '\\') { i += 2; continue; }
    if (c === q) {
      out.push({ start, text: src.slice(start, i + 1), line: lineAt(start) });
      state = 'code';
      i++;
      continue;
    }
    if (q === '`' && c === '$' && nx === '{') {
      let depth = 1;
      i += 2;
      while (i < n && depth > 0) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') depth--;
        i++;
      }
      continue;
    }
    i++;
  }

  // 標記 ignore（同一行註解 / ignore 區塊）
  for (const s of out) {
    const line = src.split('\n')[s.line - 1] || '';
    s.ignore = line.includes('i18n-ignore') || inIgnoreRange(s.start);
  }
  return out;
}

/* 把 <style> / <script> / <!-- --> 換成空白（保留換行，維持行號） */
function maskHtml(src) {
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  return src
    .replace(/<style\b[\s\S]*?<\/style>/gi, blank)
    .replace(/<script\b[\s\S]*?<\/script>/gi, blank)
    .replace(/<!--[\s\S]*?-->/g, blank);
}

/* ── HTML 靜態文字 / 屬性掃描 ── */
function scanHtmlUnits(src) {
  const text = maskHtml(src);
  const lineAt = makeLineAt(src);
  const units = [];
  const n = text.length;
  let i = 0;

  while (i < n) {
    if (text[i] === '<') {
      // 讀到對應的 '>'（跳過屬性引號內的 '>'）
      let j = i + 1;
      let q = null;
      while (j < n) {
        const ch = text[j];
        if (q) { if (ch === q) q = null; }
        else if (ch === '"' || ch === "'") q = ch;
        else if (ch === '>') break;
        j++;
      }
      const tag = text.slice(i, j + 1);
      const attrRe = /(placeholder|title|aria-label|alt|value)\s*=\s*"([^"]*)"/g;
      let m;
      while ((m = attrRe.exec(tag))) {
        const v = m[2];
        if (v && v.trim()) {
          units.push({
            kind: 'attr',
            name: m[1],
            value: v,
            line: lineAt(i + m.index),
          });
        }
      }
      i = j + 1;
      continue;
    }

    let j = i;
    while (j < n && text[j] !== '<') j++;
    const raw = text.slice(i, j);
    const t = raw.trim();
    if (t) {
      units.push({
        kind: 'text',
        name: null,
        value: t,
        line: lineAt(i + Math.max(0, raw.indexOf(t))),
      });
    }
    i = j;
  }
  return units;
}

function unquote(s) {
  return s.length >= 2 ? s.slice(1, -1) : s;
}

function countCjk(s) {
  return (String(s).match(CJK_G) || []).length;
}

/* 字串 token 是否位於未結束的 console.* 呼叫參數內 */
function isConsoleArg(win) {
  const re = /console\.(log|info|warn|error|debug|table|group|groupEnd|trace|dir|assert)\s*\(/g;
  let last = -1;
  let m;
  while ((m = re.exec(win))) last = m.index + m[0].length;
  if (last < 0) return false;
  return !win.slice(last).includes(';');
}

/* AI Prompt / System / Schema 內容啟發 */
function isPromptContext(win, core) {
  // 宣告或賦值給 *PROMPT* / *SYSTEM* / *SCHEMA* 等常數
  if (/(?:const|let|var|globalThis\.)?\s*[A-Za-z_$][\w$]*(?:_?PROMPT|_?SYSTEM|_?SCHEMA|_?TEMPLATE|_?INSTRUCTIONS?|_?PERSONA)\s*[:=]\s*$/i.test(win)) {
    return true;
  }
  // 物件屬性 prompt / system / description / instruction / role / persona
  if (/(?:^|[,{(]\s*)(?:prompt|system|description|instruction|instructions|role|persona)\s*[:=]\s*$/i.test(win)) {
    return true;
  }
  // 多行且偏長 → 多半是 prompt
  if (core.indexOf('\n') >= 0 && core.length > 250) return true;
  // JSON 範例 / schema
  if (/"[A-Za-z_][\w-]*"\s*:\s*["'{[]/.test(core)) return true;
  // 超長純英文指令
  if (!CJK_RE.test(core) && core.length > 400) return true;
  return false;
}

/* 最近 900 字元內是否出現 *Prompt / *SYSTEM / *Schema 變數的賦值（處理字串拼接） */
function isPromptVar(win) {
  return /\b[A-Za-z_$][\w$]*(?:Prompt|PROMPT|System|SYSTEM|Schema|SCHEMA)\s*[:=]/.test(win);
}

/* 回傳 { core, hasCjk, cjkCount, interpolated, kind: 'ui'|'skip', reason, short, manual } */
function classifyJsString(src, token, file, dataRanges) {
  const core = unquote(token.text);
  const res = {
    core,
    hasCjk: CJK_RE.test(core),
    cjkCount: countCjk(core),
    interpolated: token.text[0] === '`' && core.indexOf('${') >= 0,
    kind: 'ui',
    reason: 'other',
    short: false,
    manual: false,
  };

  if (token.ignore) { res.kind = 'skip'; res.reason = 'i18n-ignore'; return res; }
  if (ALLOW_FILES.has(file)) { res.kind = 'skip'; res.reason = 'allowlist-file'; return res; }
  if (ALLOW_STRINGS.has(core)) { res.kind = 'skip'; res.reason = 'brand'; return res; }
  if (ALLOW_PREFIX.some((p) => core.startsWith(p))) { res.kind = 'skip'; res.reason = 'protocol'; return res; }
  if (dataRanges && dataRanges.some(([a, b]) => token.start >= a && token.start <= b)) {
    res.kind = 'skip';
    res.reason = 'data';
    return res;
  }

  const win = src.slice(Math.max(0, token.start - 400), token.start);
  const winLong = src.slice(Math.max(0, token.start - 900), token.start);

  // RegExp pattern 來源（new RegExp('...')）
  if (/(?:new\s+)?RegExp\s*\(\s*$/.test(win)) { res.kind = 'skip'; res.reason = 'regex'; return res; }

  // 形如 [貼圖] / [用户发送贴纸: ...] / [與用戶的對話歷史] 的協定或提示前綴
  if (/^\[[^\]]{0,30}(?:[:：\]])/.test(core)) { res.kind = 'skip'; res.reason = 'protocol'; return res; }

  if (isConsoleArg(win)) { res.kind = 'skip'; res.reason = 'console'; return res; }
  if (isPromptContext(win, core) || isPromptVar(winLong)) { res.kind = 'skip'; res.reason = 'prompt'; return res; }
  if (DATA_CONST_RE.test(win)) { res.kind = 'skip'; res.reason = 'data'; return res; }

  // 呼叫端分類
  if (/showToast\s*\(\s*$/.test(win)) res.reason = 'showToast';
  else if (/(?:^|[^\w$])(?:alert|confirm)\s*\(\s*$/.test(win)) res.reason = 'alert-confirm';
  else if (/<[a-zA-Z][^>]*>/.test(core)) res.reason = 'markup';
  else if (/[A-Za-z0-9_$\])]\s*\.\s*(?:textContent|innerHTML|outerHTML|placeholder|title|aria-label|ariaLabel|value)\s*=\s*$/.test(win)) res.reason = 'dom';
  else if (/setAttribute\s*\(\s*['"](?:placeholder|title|aria-label|alt|value)['"]\s*,\s*$/.test(win)) res.reason = 'attr';
  else res.reason = 'other';

  res.short = res.cjkCount <= 2;
  res.manual = res.reason === 'markup' || res.reason === 'other' || res.short || res.interpolated;
  return res;
}

/* ═══════════════════════════════════════════════════════════
 * Phase B：key 產生 + LANG 字典插入（dict-only）
 * ═══════════════════════════════════════════════════════════ */

const REASON_AREA = {
  showToast: 'Toast',
  'alert-confirm': 'Alert',
  dom: 'Dom',
  attr: 'Attr',
  markup: 'Html',
  other: 'Text',
};

function appPrefix(file) {
  const base = String(file || '')
    .replace(/^js\//, '')
    .replace(/^screens\//, '')
    .replace(/^games\//, '')
    .replace(/\.(js|html)$/, '');
  return base
    .split(/[-_/.]/)
    .filter(Boolean)
    .map((s, i) => {
      const clean = s.replace(/[^A-Za-z0-9]/g, '');
      if (!clean) return '';
      return i === 0 ? clean.charAt(0).toLowerCase() + clean.slice(1) : clean.charAt(0).toUpperCase() + clean.slice(1);
    })
    .join('');
}

/* 穩定 key：同一個 (file, core) 永遠得到同一個 key */
function makeKey(file, reason, core) {
  const app = appPrefix(file) || 'app';
  const area = REASON_AREA[reason] || 'Text';
  const h = crypto.createHash('sha1').update(file + '|' + core).digest('hex').slice(0, 6);
  return app + area + h;
}

/* 轉成安全的 JS 字串字面量 */
function jsStringLiteral(s) {
  return JSON.stringify(String(s))
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/* 把原始字串字面量（含引號與轉義）求值成實際字串 */
function evalStringLiteral(raw) {
  return vm.runInNewContext(raw);
}

/* 把格式化好的多行文字插入 LANG.<langKey> 區塊結尾（結尾 } 之前） */
function insertDictText(src, langKey, text) {
  if (!text) return src;
  const block = findBlock(src, langKey);
  if (!block) throw new Error('找不到 LANG.' + langKey + ' 區塊');
  const insertAt = block.end; // 指向結尾 '}'
  const before = src.slice(0, insertAt).replace(/\s+$/, '');
  const needComma = !/[{,]$/.test(before);
  const insertion = (needComma ? ',' : '') + '\n' + text + '\n  ';
  return before + insertion + src.slice(insertAt);
}

/* 檢查 LANG.en / LANG.zh 對齊、空值 */
function verifyLang(LANG) {
  const errs = [];
  if (!LANG || !LANG.en || !LANG.zh) return ['LANG.en / LANG.zh 不存在'];
  const en = Object.keys(LANG.en);
  const zh = Object.keys(LANG.zh);
  if (en.length !== zh.length) errs.push(`key 數不一致：en=${en.length} zh=${zh.length}`);
  const zhSet = new Set(zh);
  for (const k of en) if (!zhSet.has(k)) errs.push(`zh 缺 key：${k}`);
  const enSet = new Set(en);
  for (const k of zh) if (!enSet.has(k)) errs.push(`en 缺 key：${k}`);
  for (const l of ['en', 'zh']) {
    for (const [k, v] of Object.entries(LANG[l])) {
      if (v == null || String(v).trim() === '') errs.push(`LANG.${l}.${k} 空值`);
    }
  }
  return errs;
}

module.exports = {
  ROOT,
  CONFIG,
  ALLOW_FILES,
  ALLOW_STRINGS,
  ALLOW_PREFIX,
  CJK_RE,
  CJK_G,
  rel,
  walk,
  makeLineAt,
  skipString,
  skipComment,
  matchBracket,
  findDataRanges,
  stripComments,
  findBlock,
  loadLang,
  scanJsStrings,
  maskHtml,
  scanHtmlUnits,
  unquote,
  countCjk,
  classifyJsString,
  REASON_AREA,
  appPrefix,
  makeKey,
  jsStringLiteral,
  evalStringLiteral,
  insertDictText,
  verifyLang,
};

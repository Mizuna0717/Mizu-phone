#!/usr/bin/env node
/* ============================================================
 * tools/i18n-check.js — Mizu Phone i18n 靜態檢查（零依賴）
 *
 * 用法：
 *   node tools/i18n-check.js                 全部檢查
 *   node tools/i18n-check.js --keys          只檢查字典/key 參照
 *   node tools/i18n-check.js --cjk           只掃 CJK UI 殘留（warning）
 *   node tools/i18n-check.js --zh            只檢查 LANG.zh 繁體字
 *   node tools/i18n-check.js --report        依檔案輸出 CJK 待處理清單
 *   node tools/i18n-check.js --file js/x.js  只檢查單一檔案
 *   node tools/i18n-check.js --strict        warning 也視為失敗
 *
 * 結束碼：0 = 通過；1 = 有 error（或 --strict 下有 warning）
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const CONFIG = path.join(ROOT, 'js', 'config.js');

// ── 允許保留中文的檔案（AI Prompt / 資料 / 純 console 模組） ──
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

// 允許保留的完整字串（品牌 / 語言名 / 協定標記）
const ALLOW_STRINGS = new Set([
  '繁體中文', '简体中文', '日本語', '粤语', '廣東話',
  'Mizu Phone', 'Yume', 'AO3', 'Meeting', 'Together', 'iMessage', 'iMessage',
]);
const ALLOW_PREFIX = ['[语音:', '[語音:', '[表情:', '[转账:', '[轉賬:', '[图片:', '[圖片:', '[通话:', '[通話:', '【回复】', '【回覆】'];

// 繁體專用字（用於 --zh 檢查）
const TRAD_CHARS = new Set(
  ('書語這們麼來時開關檔資訊頁電話傳體會發現實東車馬萬與為國學習點樣給裡邊還進過認識說讀寫聽買賣錢價愛戀憶願臉頭髮' +
   '個別對從讓於後隻雙幾張門問間陽陰雲電腦網路線專業務員動態勢記憶檢驗證書寫編輯錄製聲響應' +
   '誰際離啟發佈頂層級質詢補償債務對徵腦' +
   '題週臺鬥麵纔祇傢牠祂妳喫禦慶憂慮懷懼懶戰戲戶拋挾捨掃掛採揀換揮損搶搖撈撐撥撫攝敗敘敵數斂斷無舊艱艷藝節範築簡簽籃籌籤粵糧糾紀約紅紋納純紙紛緊綜綠維綱緒練組細終結絕統絲經綁暫沒兩' +
   '來為與態幾東勢這腦進裡張啟').split('').filter((c) => c !== '路')
);

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const CJK_G = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;

const args = process.argv.slice(2);
const opt = {
  keys: args.includes('--keys'),
  cjk: args.includes('--cjk'),
  zh: args.includes('--zh'),
  report: args.includes('--report'),
  strict: args.includes('--strict'),
  all: !args.includes('--keys') && !args.includes('--cjk') && !args.includes('--zh'),
};
const fileFilter = (() => {
  const i = args.indexOf('--file');
  return i >= 0 && args[i + 1] ? path.resolve(ROOT, args[i + 1]) : null;
})();

let errors = [];
let warnings = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);
const rel = (p) => path.relative(ROOT, p).replace(/\\/g, '/');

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

// ─────────────────────────────────────────────
// 1. 讀 LANG（vm 執行 config.js）
// ─────────────────────────────────────────────
function loadLang() {
  const code = fs.readFileSync(CONFIG, 'utf8');
  const ctx = { console: { log() {}, warn() {}, error() {} } };
  vm.createContext(ctx);
  vm.runInContext(code + '\n;globalThis.__LANG__ = LANG;', ctx);
  return ctx.__LANG__;
}

// ─────────────────────────────────────────────
// 2. 原始碼層級：抓 LANG.en / LANG.zh 區塊（含重複 key）
// ─────────────────────────────────────────────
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

// 只把「註解」換成空白（保留字串內容），供 key 參照掃描使用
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

// 只抓「行首 key」或「同一行逗號後的 key」；不讓分隔符跨行，
// 避免每個 key 被上一行的逗號重複計算。
function extractKeys(text) {
  const keys = [];
  const re = /(?:^|[,{])[ \t]*(?:'([^']+)'|"([^"]+)"|([A-Za-z_$][\w$]*))[ \t]*:/gm;
  let m;
  while ((m = re.exec(text))) keys.push(m[1] || m[2] || m[3]);
  return keys;
}

// ─────────────────────────────────────────────
// 3. JS 字串掃描（排除註解 / console / i18n-ignore）
// ─────────────────────────────────────────────
function scanJsStrings(src) {
  const out = [];
  const n = src.length;
  let i = 0;
  let state = 'code';
  let q = null;
  let start = 0;
  const lineAt = (pos) => src.slice(0, pos).split('\n').length;

  // i18n-ignore 區塊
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
  // 標記 ignore
  for (const s of out) {
    const line = src.split('\n')[s.line - 1] || '';
    s.ignore = line.includes('i18n-ignore') || inIgnoreRange(s.start);
  }
  return out;
}

// ─────────────────────────────────────────────
// 4. HTML 掃描
// ─────────────────────────────────────────────
function scanHtml(src) {
  let text = src
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  const units = [];
  const re = />([^<>]+)</g;
  let m;
  while ((m = re.exec(text))) {
    const s = m[1].trim();
    if (s) units.push(s);
  }
  const attrRe = /(placeholder|title|aria-label|alt|value)\s*=\s*"([^"]*)"/g;
  while ((m = attrRe.exec(text))) {
    const s = m[2].trim();
    if (s) units.push(s);
  }
  return units;
}

// ─────────────────────────────────────────────
// 5. 檢查
// ─────────────────────────────────────────────
function checkKeys(LANG, cfg) {
  const en = Object.keys(LANG.en);
  const zh = Object.keys(LANG.zh);
  if (en.length !== zh.length) err(`LANG key 數不一致：en=${en.length} zh=${zh.length}`);
  const zhSet = new Set(zh);
  for (const k of en) if (!zhSet.has(k)) err(`LANG.zh 缺少 key：${k}`);
  const enSet = new Set(en);
  for (const k of zh) if (!enSet.has(k)) err(`LANG.en 缺少 key：${k}`);
  for (const l of ['en', 'zh']) {
    for (const [k, v] of Object.entries(LANG[l])) {
      if (v == null || String(v).trim() === '') err(`LANG.${l}.${k} 是空值`);
    }
  }
  // 原始碼重複 key
  const src = fs.readFileSync(CONFIG, 'utf8');
  for (const lang of ['en', 'zh']) {
    const block = findBlock(src, lang);
    if (!block) { err(`找不到 LANG.${lang} 區塊`); continue; }
    const keys = extractKeys(block.text);
    const langKeys = new Set(Object.keys(LANG[lang]));
    const seen = new Set();
    for (const k of keys) {
      if (!langKeys.has(k)) continue; // 過濾字串內容造成的誤判
      if (seen.has(k)) err(`LANG.${lang} 重複 key：${k}`);
      seen.add(k);
    }
  }
  // key 參照
  const jsFiles = walk(path.join(ROOT, 'js'), ['.js'], []).filter((p) => !p.endsWith('.bak'));
  const htmlFiles = walk(path.join(ROOT, 'screens'), ['.html'], [])
    .concat(walk(path.join(ROOT, 'games'), ['.html'], []).filter((p) => p.indexOf(path.sep + '_template' + path.sep) < 0))
    .concat([path.join(ROOT, 'index.html')]);
  const refs = [];
  const refRe = /\b(?:T|Tf|Tp)\(\s*['"]([A-Za-z0-9_$.]+)['"]\s*(?=[,)])/g;
  for (const p of jsFiles) {
    const s = stripComments(fs.readFileSync(p, 'utf8'));
    let m;
    while ((m = refRe.exec(s))) refs.push([rel(p), m[1]]);
    const i18nRe = /data-i18n(?:-[a-z-]+)?="([^"]+)"/g;
    while ((m = i18nRe.exec(s))) refs.push([rel(p), m[1]]);
  }
  for (const p of htmlFiles) {
    const s = fs.readFileSync(p, 'utf8');
    let m;
    const i18nRe = /data-i18n(?:-[a-z-]+)?="([^"]+)"/g;
    while ((m = i18nRe.exec(s))) refs.push([rel(p), m[1]]);
  }
  const missing = new Map();
  for (const [file, key] of refs) {
    if (!(key in LANG.en)) missing.set(key, file);
  }
  for (const [key, file] of missing) err(`找不到 key「${key}」（${file}）`);
  // 佔位符一致性
  const ph = (s) => new Set((String(s).match(/\{(\w+)\}/g) || []).map((x) => x.slice(1, -1)));
  for (const k of en) {
    const a = ph(LANG.en[k]);
    const b = ph(LANG.zh[k]);
    const onlyEn = [...a].filter((x) => !b.has(x));
    const onlyZh = [...b].filter((x) => !a.has(x));
    if (onlyEn.length || onlyZh.length) {
      err(`placeholder 不一致：${k}（en 多 [${onlyEn}]，zh 多 [${onlyZh}]）`);
    }
  }
  // data-i18n 元素含子元素（warning）
  for (const p of htmlFiles) {
    const s = fs.readFileSync(p, 'utf8');
    const tagRe = /<([a-zA-Z][\w-]*)([^>]*\bdata-i18n="[^"]+"[^>]*)>/g;
    let m;
    while ((m = tagRe.exec(s))) {
      const rest = s.slice(m.index + m[0].length);
      const close = rest.indexOf('</' + m[1] + '>');
      if (close > 0) {
        const inner = rest.slice(0, close);
        if (/<[a-zA-Z]/.test(inner)) {
          warn(`data-i18n 元素內含子元素（textContent 會覆蓋）：${rel(p)} <${m[1]}>`);
        }
      }
    }
  }
  return refs.length;
}

function checkCjk(LANG) {
  const jsFiles = walk(path.join(ROOT, 'js'), ['.js'], [])
    .filter((p) => !p.endsWith('.bak'))
    .filter((p) => rel(p) !== 'js/config.js');
  const htmlFiles = walk(path.join(ROOT, 'screens'), ['.html'], [])
    .concat(walk(path.join(ROOT, 'games'), ['.html'], []).filter((p) => p.indexOf(path.sep + '_template' + path.sep) < 0))
    .concat([path.join(ROOT, 'index.html')]);
  const report = new Map();
  const bump = (file, n) => report.set(file, (report.get(file) || 0) + n);

  for (const p of jsFiles) {
    const file = rel(p);
    if (ALLOW_FILES.has(file)) continue;
    if (fileFilter && p !== fileFilter) continue;
    const src = fs.readFileSync(p, 'utf8');
    for (const s of scanJsStrings(src)) {
      if (!CJK_RE.test(s.text)) continue;
      if (s.ignore) continue;
      const line = (src.split('\n')[s.line - 1] || '');
      if (/console\.(log|warn|error|info)\s*\(\s*$/.test(src.slice(Math.max(0, s.start - 80), s.start))) continue;
      const core = s.text.slice(1, -1).trim();
      if (!core) continue;
      if (ALLOW_STRINGS.has(core)) continue;
      if (ALLOW_PREFIX.some((x) => core.startsWith(x))) continue;
      if (line.includes('i18n-ignore')) continue;
      const cjkCount = (core.match(CJK_G) || []).length;
      // 單字/兩字資料型（例如心情同義詞）先降級為 warning 雜訊，仍列出
      bump(file, 1);
      warn(`CJK 字串：${file}:${s.line}  ${core.slice(0, 70).replace(/\n/g, '\\n')}`);
    }
  }

  for (const p of htmlFiles) {
    const file = rel(p);
    if (fileFilter && p !== fileFilter) continue;
    const src = fs.readFileSync(p, 'utf8');
    for (const u of scanHtml(src)) {
      if (!CJK_RE.test(u)) continue;
      if (ALLOW_STRINGS.has(u)) continue;
      bump(file, 1);
      warn(`CJK 文字：${file}  ${u.slice(0, 70)}`);
    }
  }

  if (opt.report) {
    console.log('\n=== CJK 待處理檔案統計 ===');
    [...report.entries()].sort((a, b) => b[1] - a[1]).forEach(([f, n]) => console.log(String(n).padStart(5) + '  ' + f));
  }
  return [...report.values()].reduce((a, b) => a + b, 0);
}

function checkZh(LANG) {
  // 語言名稱允許保留原文（不視為繁體殘留）
  const ZH_ALLOW = new Set(['繁體中文', '简体中文', '日本語', '粤语', '廣東話']);
  let n = 0;
  for (const [k, v] of Object.entries(LANG.zh)) {
    const s = String(v);
    if (ZH_ALLOW.has(s)) continue;
    const hits = [...s].filter((ch) => TRAD_CHARS.has(ch));
    if (hits.length) {
      n++;
      warn(`LANG.zh.${k} 含繁體字 [${[...new Set(hits)].join('')}]：${s.slice(0, 40)}`);
    }
  }
  return n;
}

// ─────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────
(function main() {
  let LANG;
  try {
    LANG = loadLang();
  } catch (e) {
    console.error('❌ 無法載入 js/config.js：', e.message);
    process.exit(1);
  }
  if (!LANG || !LANG.en || !LANG.zh) {
    console.error('❌ LANG.en / LANG.zh 不存在');
    process.exit(1);
  }

  let refs = 0;
  if (opt.all || opt.keys) refs = checkKeys(LANG, CONFIG);
  let cjk = 0;
  if (opt.all || opt.cjk) cjk = checkCjk(LANG);
  let trad = 0;
  if (opt.all || opt.zh) trad = checkZh(LANG);

  console.log('\n=== i18n-check ===');
  console.log(`LANG keys: en=${Object.keys(LANG.en).length} zh=${Object.keys(LANG.zh).length}`);
  console.log(`key 參照: ${refs}`);
  console.log(`CJK 待處理（warning）: ${cjk}`);
  console.log(`LANG.zh 繁體字 key（warning）: ${trad}`);
  console.log(`errors: ${errors.length}  warnings: ${warnings.length}`);

  if (warnings.length) {
    const show = args.includes('--report') || process.env.I18N_CHECK_VERBOSE ? warnings.length : Math.min(warnings.length, 60);
    console.log('\n--- warnings' + (warnings.length > show ? `（顯示前 ${show} 條）` : '') + ' ---');
    warnings.slice(0, show).forEach((w) => console.log('  ⚠ ' + w));
  }
  if (errors.length) {
    console.log('\n--- errors ---');
    errors.forEach((e) => console.log('  ✖ ' + e));
  }

  const failed = errors.length > 0 || (opt.strict && warnings.length > 0);
  console.log(failed ? '\n❌ FAILED' : '\n✅ PASS');
  process.exit(failed ? 1 : 0);
})();

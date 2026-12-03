#!/usr/bin/env node
// tools/i18n-auto.js — Mizu Phone i18n 自動化腳本
//
// Phase A：唯讀掃描（預設）
// Phase B：key 產生 + js/config.js 字典寫入（--plan / --apply --dict-only）
//
// 用法：
//   node tools/i18n-auto.js --scan             全站掃描 + 輸出 tmp/i18n-scan-report.md
//   node tools/i18n-auto.js --scan --json      只輸出 JSON 到 stdout
//   node tools/i18n-auto.js --scan --file js/forum.js
//   node tools/i18n-auto.js --plan             預覽將新增的 key（不寫 config.js）
//   node tools/i18n-auto.js --apply --dict-only  寫入 LANG.en / LANG.zh（.bak + vm 驗證）
//
// 安全性：
//   --scan 只讀；--plan 只讀；--apply 只動 js/config.js（備份 + 原子寫入）。
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const lib = require('./i18n-lib');

/* 字典檔本身不是「候選來源」，掃描時排除 */
const SCAN_SKIP_FILES = new Set(['js/config.js']);

const args = process.argv.slice(2);
const opt = {
  json: args.includes('--json'),
  verbose: args.includes('--verbose'),
  plan: args.includes('--plan'),
  apply: args.includes('--apply'),
  dictOnly: args.includes('--dict-only'),
  applyCode: args.includes('--apply-code'),
  applyHtml: args.includes('--apply-html'),
  applyMarkup: args.includes('--apply-markup'),
  dryRun: args.includes('--dry-run'),
  enMap: (() => {
    const i = args.indexOf('--apply-en');
    return i >= 0 && args[i + 1] ? path.resolve(lib.ROOT, args[i + 1]) : null;
  })(),
  zhMap: (() => {
    const i = args.indexOf('--apply-zh');
    return i >= 0 && args[i + 1] ? path.resolve(lib.ROOT, args[i + 1]) : null;
  })(),
  includeMarkup: args.includes('--include-markup'),
  includeInterpolated: args.includes('--include-interpolated'),
  includeOther: args.includes('--include-other'),
  out: (() => {
    const i = args.indexOf('--out');
    return i >= 0 && args[i + 1] ? args[i + 1] : null;
  })(),
  file: (() => {
    const i = args.indexOf('--file');
    return i >= 0 && args[i + 1] ? path.resolve(lib.ROOT, args[i + 1]) : null;
  })(),
  limit: (() => {
    const i = args.indexOf('--limit');
    return i >= 0 && args[i + 1] ? Math.max(0, parseInt(args[i + 1], 10) || 0) : 0;
  })(),
};

function collectJsFiles() {
  const all = lib
    .walk(path.join(lib.ROOT, 'js'), ['.js'], [])
    .filter((p) => !p.endsWith('.bak'))
    .filter((p) => !SCAN_SKIP_FILES.has(lib.rel(p)));
  return opt.file ? all.filter((p) => p === opt.file) : all;
}

function collectHtmlFiles() {
  const all = lib
    .walk(path.join(lib.ROOT, 'screens'), ['.html'], [])
    .concat(
      lib.walk(path.join(lib.ROOT, 'games'), ['.html'], [])
        .filter((p) => p.indexOf(path.sep + '_template' + path.sep) < 0)
    )
    .concat([path.join(lib.ROOT, 'index.html')]);
  return opt.file ? all.filter((p) => p === opt.file) : all;
}

function scan() {
  const result = {
    generatedAt: new Date().toISOString(),
    js: {
      files: 0,
      tokens: 0,
      ui: 0,
      uiCjk: 0,
      plainEnglish: 0,
      byReason: {},
      byReasonCjk: {},
      skippedByReason: {},
      perFileCjk: {},
      samples: [],
    },
    html: {
      files: 0,
      units: 0,
      cjkUnits: 0,
      perFile: {},
      samples: [],
    },
  };

  for (const p of collectJsFiles()) {
    const file = lib.rel(p);
    const src = fs.readFileSync(p, 'utf8');
    const tokens = lib.scanJsStrings(src);
    const dataRanges = lib.findDataRanges(src);
    result.js.files++;
    result.js.tokens += tokens.length;

    for (const t of tokens) {
      const c = lib.classifyJsString(src, t, file, dataRanges);
      if (c.kind === 'skip') {
        result.js.skippedByReason[c.reason] = (result.js.skippedByReason[c.reason] || 0) + 1;
        continue;
      }
      result.js.ui++;
      result.js.byReason[c.reason] = (result.js.byReason[c.reason] || 0) + 1;
      if (c.hasCjk) {
        result.js.uiCjk++;
        result.js.byReasonCjk[c.reason] = (result.js.byReasonCjk[c.reason] || 0) + 1;
        result.js.perFileCjk[file] = (result.js.perFileCjk[file] || 0) + 1;
        result.js.samples.push({
          file,
          line: t.line,
          reason: c.reason,
          short: c.short,
          manual: c.manual,
          interpolated: c.interpolated,
          cjkCount: c.cjkCount,
          core: c.core,
          raw: t.text,
          text: c.core.replace(/\n/g, '\\n').slice(0, 120),
        });
      } else {
        result.js.plainEnglish++;
      }
    }
  }

  for (const p of collectHtmlFiles()) {
    const file = lib.rel(p);
    const src = fs.readFileSync(p, 'utf8');
    const units = lib.scanHtmlUnits(src);
    result.html.files++;
    result.html.units += units.length;

    for (const u of units) {
      if (!lib.CJK_RE.test(u.value)) continue;
      if (lib.ALLOW_STRINGS.has(u.value)) continue;
      result.html.cjkUnits++;
      if (!result.html.perFile[file]) result.html.perFile[file] = 0;
      result.html.perFile[file]++;
      result.html.samples.push({
        file,
        line: u.line,
        kind: u.kind,
        name: u.name,
        text: u.value.replace(/\n/g, '\\n').slice(0, 120),
      });
    }
  }

  return result;
}

function topEntries(map, n) {
  return Object.entries(map)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n);
}

function pct(part, total) {
  if (!total) return '0%';
  return ((part / total) * 100).toFixed(1) + '%';
}

function renderMarkdown(r) {
  const L = [];
  L.push('# Mizu Phone 全站 i18n 掃描報告（唯讀）');
  L.push('');
  L.push('> 由 `tools/i18n-auto.js --scan` 產生，僅供盤點，未修改任何原始碼。');
  L.push('> 產生時間：' + r.generatedAt);
  L.push('');
  L.push('## 1. 摘要');
  L.push('');
  L.push('| 項目 | 數量 |');
  L.push('|---|---:|');
  L.push(`| JS 檔案 | ${r.js.files} |`);
  L.push(`| JS 字串 token | ${r.js.tokens} |`);
  L.push(`| JS UI 候選（全部） | ${r.js.ui} |`);
  L.push(`| JS UI 候選（含中文） | ${r.js.uiCjk} |`);
  L.push(`| JS 純英文字串（參考，含資料/非 UI） | ${r.js.plainEnglish} |`);
  L.push(`| HTML 文字/屬性單元 | ${r.html.units} |`);
  L.push(`| HTML 含中文單元 | ${r.html.cjkUnits} |`);
  L.push('');
  L.push('> 字典檔 `js/config.js` 已排除（它是候選的「目的地」，不是來源）。');
  L.push('');
  L.push('## 2. JS 候選分類（含中文）');
  L.push('');
  L.push('| 類型 | 數量 | 佔比 | 說明 |');
  L.push('|---|---:|---:|---|');
  const reasonDesc = {
    showToast: 'showToast 訊息',
    'alert-confirm': 'alert / confirm',
    dom: 'DOM 賦值（textContent / innerHTML / placeholder / title）',
    attr: 'setAttribute(placeholder/title/...)',
    markup: '含 HTML tag 的 template',
    other: '其他短字串（需逐條分類）',
  };
  let total = 0;
  for (const k of Object.keys(reasonDesc)) total += r.js.byReasonCjk[k] || 0;
  for (const k of Object.keys(reasonDesc)) {
    const n = r.js.byReasonCjk[k] || 0;
    L.push(`| ${reasonDesc[k]} | ${n} | ${pct(n, total)} | \`${k}\` |`);
  }
  L.push(`| **合計** | **${total}** | **100%** | |`);
  L.push('');
  L.push('## 3. JS 被排除的字串（依原因）');
  L.push('');
  L.push('| 原因 | 數量 | 說明 |');
  L.push('|---|---:|---|');
  const skipDesc = {
    'i18n-ignore': '程式碼標記 i18n-ignore',
    'allowlist-file': 'AI Prompt / 資料 allowlist 檔',
    brand: '品牌 / 語言名',
    protocol: '協定標記（[語音:...] 等）',
    console: 'console.* 參數',
    prompt: 'Prompt / System / Schema 啟發',
    data: '資料型常數（詞彙表 / 種子 / 測試）',
    regex: 'RegExp pattern 字串',
    'no-cjk': '（未出現在含中文統計）',
  };
  for (const [k, v] of Object.entries(r.js.skippedByReason).sort((a, b) => b[1] - a[1])) {
    L.push(`| ${skipDesc[k] || k} | ${v} | \`${k}\` |`);
  }
  L.push('');
  L.push('## 4. JS 熱點檔案（含中文 UI 候選，Top 25）');
  L.push('');
  L.push('| 檔案 | 候選數 |');
  L.push('|---|---:|');
  for (const [f, n] of topEntries(r.js.perFileCjk, 25)) L.push(`| ${f} | ${n} |`);
  L.push('');
  L.push('## 5. HTML 熱點檔案（含中文單元，Top 25）');
  L.push('');
  L.push('| 檔案 | 單元數 |');
  L.push('|---|---:|');
  for (const [f, n] of topEntries(r.html.perFile, 25)) L.push(`| ${f} | ${n} |`);
  L.push('');
  L.push('## 6. JS 候選樣本（前 40 條）');
  L.push('');
  L.push('| 檔案:行 | 類型 | 文字 |');
  L.push('|---|---|---|');
  for (const s of r.js.samples.slice(0, 40)) {
    L.push(`| ${s.file}:${s.line} | ${s.reason}${s.manual ? ' (需人工)' : ''} | ${s.text} |`);
  }
  L.push('');
  L.push('## 7. HTML 候選樣本（前 40 條）');
  L.push('');
  L.push('| 檔案:行 | 類型 | 文字 |');
  L.push('|---|---|---|');
  for (const s of r.html.samples.slice(0, 40)) {
    const label = s.kind === 'attr' ? `attr:${s.name}` : 'text';
    L.push(`| ${s.file}:${s.line} | ${label} | ${s.text} |`);
  }
  L.push('');
  L.push('## 8. 備註');
  L.push('');
  L.push('- 本報告只統計「含中文」的 UI 候選；純英文但尚未建 key 的畫面屬於後續 Phase（需另外盤點）。');
  L.push('- 標記 `(需人工)` 者包含 HTML template、插值字串與 ≤2 字短字串，改寫時需人工確認。');
  L.push('- 被排除的字串代表腳本不會自動替換；若清單有誤，請在該行加 `// i18n-ignore` 或調整 allowlist。');
  return L.join('\n');
}

function printSummary(r) {
  console.log('\n=== i18n-auto --scan ===');
  console.log(`JS 檔案: ${r.js.files}  token: ${r.js.tokens}`);
  console.log(`JS UI 候選（含中文）: ${r.js.uiCjk}  （純英文字串參考: ${r.js.plainEnglish}）`);
  console.log(`HTML 含中文單元: ${r.html.cjkUnits}  （全部文字/屬性: ${r.html.units}）`);
  console.log('\nJS 候選分類（含中文）:');
  for (const [k, v] of Object.entries(r.js.byReasonCjk).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${String(v).padStart(5)}  ${k}`);
  }
  console.log('\n被排除（Top）:');
  for (const [k, v] of topEntries(r.js.skippedByReason, 8)) {
    console.log(`  ${String(v).padStart(5)}  ${k}`);
  }
}

/* ── Phase B：建立 key 計畫 ── */
function buildPlan(result, LANG) {
  const zhToKey = new Map();
  for (const [k, v] of Object.entries(LANG.zh)) {
    if (typeof v === 'string' && !zhToKey.has(v)) zhToKey.set(v, k);
  }
  const existingKeys = new Set(Object.keys(LANG.en));
  const coreToKey = new Map();
  const plan = [];
  let reused = 0;

  // 預設只收「呼叫端明確」的高信心類別；other / markup 需明示
  const allowedReasons = new Set(['showToast', 'alert-confirm', 'dom', 'attr']);
  if (opt.includeOther) allowedReasons.add('other');
  if (opt.includeMarkup) allowedReasons.add('markup');

  for (const s of result.js.samples) {
    const core = s.core;
    if (!core || !String(core).trim()) continue;
    if (!allowedReasons.has(s.reason)) continue;
    if (!opt.includeInterpolated && s.interpolated) continue;
    if (coreToKey.has(core)) continue;
    if (zhToKey.has(core)) {
      coreToKey.set(core, zhToKey.get(core));
      reused++;
      continue;
    }
    const key = lib.makeKey(s.file, s.reason, core);
    if (existingKeys.has(key)) {
      coreToKey.set(core, key);
      continue;
    }
    coreToKey.set(core, key);
    plan.push({
      key,
      core,
      raw: s.raw,
      app: lib.appPrefix(s.file),
      file: s.file,
      line: s.line,
      reason: s.reason,
    });
    if (opt.limit && plan.length >= opt.limit) break;
  }

  plan.sort((a, b) => (a.app === b.app ? a.key.localeCompare(b.key) : a.app.localeCompare(b.app)));
  return { plan, reused, existingKeys };
}

/* 把計畫格式化成要插入 config.js 的多行文字 */
function buildInsertText(byApp, valueOf) {
  const lines = [];
  for (const [app, arr] of byApp) {
    lines.push('    // ═══ i18n-auto: ' + app + ' ═══');
    for (const e of arr) {
      lines.push('    ' + e.key + ': ' + lib.jsStringLiteral(valueOf(e)) + ',');
    }
  }
  return lines.join('\n');
}

function groupByApp(plan) {
  const byApp = new Map();
  for (const e of plan) {
    if (!byApp.has(e.app)) byApp.set(e.app, []);
    byApp.get(e.app).push(e);
  }
  return byApp;
}

/* ── Phase B：實際寫入 config.js（.bak + 原子寫入 + vm 驗證） ── */
function applyDict(result, LANG) {
  const { plan, reused } = buildPlan(result, LANG);
  console.log('\n=== i18n-auto --apply --dict-only ===');
  console.log(`可重用既有 key: ${reused}`);
  console.log(`待新增 key: ${plan.length}`);

  if (!plan.length) {
    console.log('沒有需要新增的 key，結束。');
    return;
  }

  const byApp = groupByApp(plan);
  const zhText = buildInsertText(byApp, (e) => lib.evalStringLiteral(e.raw));
  const enText = buildInsertText(byApp, (e) => lib.evalStringLiteral(e.raw));

  let src = fs.readFileSync(lib.CONFIG, 'utf8');
  // 先插入 zh（檔案後段），再插入 en（前段），避免索引位移
  src = lib.insertDictText(src, 'zh', zhText);
  src = lib.insertDictText(src, 'en', enText);

  // 備份（.bak 已存在則加時間戳）
  const bak = lib.CONFIG + '.bak';
  const bakPath = fs.existsSync(bak) ? lib.CONFIG + '.bak.' + Date.now() : bak;
  fs.copyFileSync(lib.CONFIG, bakPath);
  console.log(`已備份: ${lib.rel(bakPath)}`);

  // 原子寫入
  const tmp = lib.CONFIG + '.tmp';
  fs.writeFileSync(tmp, src, 'utf8');
  fs.renameSync(tmp, lib.CONFIG);

  // vm 重新載入驗證
  const LANG2 = lib.loadLang();
  const errs = lib.verifyLang(LANG2);
  const newKeys = plan.map((e) => e.key);
  const missEn = newKeys.filter((k) => !(k in LANG2.en));
  const missZh = newKeys.filter((k) => !(k in LANG2.zh));
  if (missEn.length) errs.push('en 缺新 key：' + missEn.slice(0, 5).join(', '));
  if (missZh.length) errs.push('zh 缺新 key：' + missZh.slice(0, 5).join(', '));

  if (errs.length) {
    fs.copyFileSync(bakPath, lib.CONFIG);
    console.error('\n❌ 驗證失敗，已還原 config.js：');
    errs.slice(0, 30).forEach((e) => console.error('  - ' + e));
    process.exit(1);
  }

  // 待英譯清單（en 目前暫用原文，供後續翻譯）
  const todoPath = path.join(lib.ROOT, 'tmp', 'i18n-todo-en.json');
  fs.mkdirSync(path.dirname(todoPath), { recursive: true });
  fs.writeFileSync(
    todoPath,
    JSON.stringify(
      plan.map((e) => ({ key: e.key, zh: e.core, file: e.file, line: e.line, reason: e.reason })),
      null,
      2
    ),
    'utf8'
  );

  console.log(`已寫入 ${plan.length} 個 key（en / zh 同序）。`);
  console.log(`待英譯清單: ${lib.rel(todoPath)}`);
  console.log('驗證通過：key 數一致、無缺 key、無空值。');
}

function runPlan(result, LANG) {
  const { plan, reused } = buildPlan(result, LANG);
  const outPath = path.join(lib.ROOT, 'tmp', 'i18n-key-plan.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      { generatedAt: new Date().toISOString(), reused, count: plan.length, plan },
      null,
      2
    ),
    'utf8'
  );

  console.log('\n=== i18n-auto --plan ===');
  console.log(`可重用既有 key: ${reused}`);
  console.log(`待新增 key: ${plan.length}`);
  const byApp = {};
  for (const e of plan) byApp[e.app] = (byApp[e.app] || 0) + 1;
  for (const [app, n] of Object.entries(byApp).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${String(n).padStart(4)}  ${app}`);
  }
  console.log(`\n完整計畫: ${lib.rel(outPath)}`);
  console.log('（未寫入 config.js；確認後執行 --apply --dict-only）');
}

/* ── Phase B：套用 en / zh 值（JSON: { key: "value" }） ── */
function applyLangMap(langKey, mapPath) {
  const map = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
  let src = fs.readFileSync(lib.CONFIG, 'utf8');
  const block = lib.findBlock(src, langKey);
  if (!block) throw new Error('找不到 LANG.' + langKey + ' 區塊');

  let text = src.slice(block.start, block.end);
  let count = 0;
  const misses = [];

  for (const [key, value] of Object.entries(map)) {
    if (typeof value !== 'string') continue;
    const k = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(
      '(^[ \\t]*(?:"' +
        k +
        '"|\'' +
        k +
        '\'|' +
        k +
        ')[ \\t]*:[ \\t]*)(?:"(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\')',
      'm'
    );
    let hit = false;
    text = text.replace(re, (m, p1) => {
      hit = true;
      return p1 + lib.jsStringLiteral(value);
    });
    if (hit) count++;
    else misses.push(key);
  }

  if (misses.length) console.warn('找不到以下 key：' + misses.slice(0, 10).join(', '));
  if (!count) {
    console.log(`沒有更新任何 ${langKey} 值。`);
    return;
  }

  src = src.slice(0, block.start) + text + src.slice(block.end);

  const bak = lib.CONFIG + '.bak';
  const bakPath = fs.existsSync(bak) ? lib.CONFIG + '.bak.' + Date.now() : bak;
  fs.copyFileSync(lib.CONFIG, bakPath);
  const tmp = lib.CONFIG + '.tmp';
  fs.writeFileSync(tmp, src, 'utf8');
  fs.renameSync(tmp, lib.CONFIG);

  const LANG2 = lib.loadLang();
  const errs = lib.verifyLang(LANG2);
  if (errs.length) {
    fs.copyFileSync(bakPath, lib.CONFIG);
    console.error('❌ 驗證失敗，已還原：');
    errs.slice(0, 30).forEach((e) => console.error('  - ' + e));
    process.exit(1);
  }
  console.log(`已更新 ${count} 個 ${langKey} 值。`);
  console.log(`備份: ${lib.rel(bakPath)}`);
}

/* ── Phase C：JS 改寫（showToast / alert / confirm / DOM 賦值） ── */
const ALLOWED_REASONS = new Set(['showToast', 'alert-confirm', 'dom', 'attr']);

function resolveKey(file, reason, core, LANG) {
  const k = lib.makeKey(file, reason, core);
  return k in LANG.en ? k : null;
}

/* 字串是否為「完整參數/值」：後面不能再接 + ? : 等運算子 */
function isCompleteArg(reason, src, end) {
  const nextNonWs = src.slice(end).replace(/^\s+/, '')[0];
  if (reason === 'showToast' || reason === 'alert-confirm' || reason === 'attr') {
    return nextNonWs === ')' || nextNonWs === ',';
  }
  if (reason === 'dom') {
    const immediate = src[end];
    if (immediate === ';' || immediate === '\n' || immediate === '\r' || immediate === '}') return true;
    return nextNonWs === ';' || nextNonWs === ')' || nextNonWs === ',' || nextNonWs === '}';
  }
  return false;
}

function collectCodeReplacements(filePath, LANG) {
  const file = lib.rel(filePath);
  const src = fs.readFileSync(filePath, 'utf8');
  const tokens = lib.scanJsStrings(src);
  const dataRanges = lib.findDataRanges(src);
  const replacements = [];
  const skipped = {};

  for (const t of tokens) {
    const c = lib.classifyJsString(src, t, file, dataRanges);
    if (c.kind !== 'ui') continue;
    if (!ALLOWED_REASONS.has(c.reason)) {
      skipped[c.reason] = (skipped[c.reason] || 0) + 1;
      continue;
    }
    if (c.interpolated) { skipped.interpolated = (skipped.interpolated || 0) + 1; continue; }
    if (/[{}]/.test(c.core)) { skipped.placeholder = (skipped.placeholder || 0) + 1; continue; }
    if (/\s$/.test(c.core)) { skipped.fragment = (skipped.fragment || 0) + 1; continue; }

    if (!isCompleteArg(c.reason, src, t.start + t.text.length)) {
      skipped.concatenated = (skipped.concatenated || 0) + 1;
      continue;
    }

    const key = resolveKey(file, c.reason, c.core, LANG);
    if (!key) { skipped.noKey = (skipped.noKey || 0) + 1; continue; }

    replacements.push({
      start: t.start,
      end: t.start + t.text.length,
      key,
      core: c.core,
      line: t.line,
    });
  }

  return { file, src, replacements, skipped };
}

function applyCodeFile(filePath, LANG, dryRun) {
  const { file, src, replacements, skipped } = collectCodeReplacements(filePath, LANG);
  if (!replacements.length) return { file, count: 0, skipped };

  let out = src;
  const sorted = replacements.slice().sort((a, b) => b.start - a.start);
  for (const r of sorted) {
    out = out.slice(0, r.start) + "T('" + r.key + "')" + out.slice(r.end);
  }

  try {
    new vm.Script(out);
  } catch (e) {
    return { file, count: 0, error: '語法錯誤：' + e.message, replacements, skipped };
  }

  if (!dryRun) {
    const bak = filePath + '.bak';
    const bakPath = fs.existsSync(bak) ? filePath + '.bak.' + Date.now() : bak;
    fs.copyFileSync(filePath, bakPath);
    const tmp = filePath + '.tmp';
    fs.writeFileSync(tmp, out, 'utf8');
    fs.renameSync(tmp, filePath);
  }

  return { file, count: replacements.length, replacements, skipped };
}

function applyCode(filePath, LANG, dryRun) {
  const res = applyCodeFile(filePath, LANG, dryRun);
  console.log(`\n=== i18n-auto --apply-code ${res.file} ===`);
  if (res.error) {
    console.error('❌ ' + res.error);
    process.exit(1);
  }
  if (!res.count) {
    console.log('沒有可改寫的字串。');
    if (res.skipped && Object.keys(res.skipped).length) console.log('略過：', res.skipped);
    return;
  }
  console.log(`可改寫: ${res.count}`);
  for (const r of res.replacements.slice(0, 30)) {
    console.log(`  ${res.file}:${r.line}  ${JSON.stringify(r.core.slice(0, 50))} -> T('${r.key}')`);
  }
  if (res.skipped && Object.keys(res.skipped).length) console.log('略過：', res.skipped);
  if (dryRun) {
    console.log('（dry-run，未寫入）');
    return;
  }
  console.log(`已改寫 ${res.count} 處。`);
}

function applyCodeAll(LANG, dryRun) {
  const files = lib
    .walk(path.join(lib.ROOT, 'js'), ['.js'], [])
    .filter((p) => !p.endsWith('.bak') && !p.endsWith('.tmp'))
    .filter((p) => lib.rel(p) !== 'js/config.js')
    .filter((p) => !lib.ALLOW_FILES.has(lib.rel(p)));

  let total = 0;
  let changed = 0;
  const failed = [];
  const changedFiles = [];

  for (const p of files) {
    let res;
    try {
      res = applyCodeFile(p, LANG, dryRun);
    } catch (e) {
      failed.push(lib.rel(p) + ': ' + e.message);
      continue;
    }
    if (res.error) {
      failed.push(lib.rel(p) + ': ' + res.error);
      continue;
    }
    if (res.count > 0) {
      total += res.count;
      changed++;
      changedFiles.push(lib.rel(p) + ' (' + res.count + ')');
    }
  }

  console.log(`\n=== i18n-auto --apply-code --all${dryRun ? ' --dry-run' : ''} ===`);
  changedFiles.forEach((f) => console.log('  ' + f));
  console.log(`\n合計: ${changed} 個檔案、${total} 處改寫${dryRun ? '（dry-run，未寫入）' : ''}`);
  if (failed.length) {
    console.error('❌ 失敗檔案：');
    failed.forEach((f) => console.error('  - ' + f));
    process.exit(1);
  }
}

/* ── Phase D：HTML 改寫（葉節點 text + placeholder/title/aria-label/alt/value） ── */
const CJK_SRC = '[\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff]';

function screenPrefix(file) {
  const base = file
    .replace(/^screens\//, '')
    .replace(/^games\//, '')
    .replace(/^index\.html$/, 'home')
    .replace(/\.html$/, '');
  return base
    .split(/[-_/]/)
    .map((s, i) => (i === 0 ? s : s.charAt(0).toUpperCase() + s.slice(1)))
    .join('');
}

function makeHtmlKey(file, name, value) {
  const app = screenPrefix(file) || 'html';
  const area = name
    ? 'Attr' + name.charAt(0).toUpperCase() + name.slice(1).replace(/[^A-Za-z]/g, '')
    : 'Text';
  const h = crypto
    .createHash('sha1')
    .update(file + '|' + (name || '') + '|' + value)
    .digest('hex')
    .slice(0, 6);
  return app + area + h;
}

function applyHtmlFile(filePath, LANG, dryRun, quiet) {
  const file = lib.rel(filePath);
  const src = fs.readFileSync(filePath, 'utf8');
  const masked = lib.maskHtml(src); // 同長度遮罩，避免動到 script/style/註解
  const edits = [];
  const entries = [];
  const seen = new Set();
  const existing = new Set(Object.keys(LANG.en));
  let m;

  // 1) 葉節點文字：<tag attrs>TEXT</tag>（TEXT 內不得有 <）
  const reText = new RegExp(
    '(<([a-zA-Z][\\w:-]*)([^>]*)>)([^<]*' + CJK_SRC + '[^<]*)(</\\2>)',
    'g'
  );
  while ((m = reText.exec(masked))) {
    const attrs = m[3] || '';
    if (/data-i18n\s*=/.test(attrs)) continue;
    const value = m[4].trim();
    if (!value) continue;
    const key = makeHtmlKey(file, null, value);
    if (existing.has(key)) continue;
    if (!seen.has(key)) {
      seen.add(key);
      entries.push({ key, value, app: screenPrefix(file), kind: 'text', name: null });
    }
    edits.push({ pos: m.index + m[1].length - 1, text: ' data-i18n="' + key + '"' });
  }

  // 2) 屬性值
  const reAttr = new RegExp(
    '\\b(placeholder|title|aria-label|alt|value)="([^"]*' + CJK_SRC + '[^"]*)"',
    'g'
  );
  while ((m = reAttr.exec(masked))) {
    const name = m[1];
    const value = m[2];
    const key = makeHtmlKey(file, name, value);
    if (existing.has(key)) continue;
    if (!seen.has(key)) {
      seen.add(key);
      entries.push({ key, value, app: screenPrefix(file), kind: 'attr', name });
    }
    edits.push({ pos: m.index, text: 'data-i18n-' + name + '="' + key + '" ' });
  }

  if (!quiet) console.log(`\n=== i18n-auto --apply-html ${file} ===`);
  if (!entries.length) {
    if (!quiet) console.log('沒有可改寫的 HTML 單元。');
    return { count: 0 };
  }
  if (!quiet) {
    console.log(`可改寫: ${edits.length} 處（${entries.length} 個 key）`);
    for (const e of entries.slice(0, 30)) {
      const label = e.kind === 'attr' ? 'attr:' + e.name : 'text';
      console.log(`  ${label}  ${JSON.stringify(e.value.slice(0, 40))} -> ${e.key}`);
    }
  }
  if (dryRun) {
    if (!quiet) console.log('（dry-run，未寫入）');
    return { count: edits.length };
  }

  let out = src;
  const sorted = edits.slice().sort((a, b) => b.pos - a.pos);
  for (const ed of sorted) {
    out = out.slice(0, ed.pos) + ed.text + out.slice(ed.pos);
  }

  const byApp = new Map();
  for (const e of entries) {
    if (!byApp.has(e.app)) byApp.set(e.app, []);
    byApp.get(e.app).push(e);
  }
  const zhText = buildInsertText(byApp, (e) => e.value);
  const enText = buildInsertText(byApp, (e) => e.value);

  let cfg = fs.readFileSync(lib.CONFIG, 'utf8');
  cfg = lib.insertDictText(cfg, 'zh', zhText);
  cfg = lib.insertDictText(cfg, 'en', enText);

  const cfgBak = lib.CONFIG + '.bak.' + Date.now();
  fs.copyFileSync(lib.CONFIG, cfgBak);
  const htmlBak = filePath + '.bak';
  const htmlBakPath = fs.existsSync(htmlBak) ? filePath + '.bak.' + Date.now() : htmlBak;
  fs.copyFileSync(filePath, htmlBakPath);

  const cfgTmp = lib.CONFIG + '.tmp';
  fs.writeFileSync(cfgTmp, cfg, 'utf8');
  fs.renameSync(cfgTmp, lib.CONFIG);
  const htmlTmp = filePath + '.tmp';
  fs.writeFileSync(htmlTmp, out, 'utf8');
  fs.renameSync(htmlTmp, filePath);

  const LANG2 = lib.loadLang();
  const errs = lib.verifyLang(LANG2);
  const miss = entries
    .filter((e) => !(e.key in LANG2.en) || !(e.key in LANG2.zh))
    .map((e) => e.key);
  if (miss.length) errs.push('缺新 key：' + miss.slice(0, 5).join(', '));
  if (errs.length) {
    fs.copyFileSync(cfgBak, lib.CONFIG);
    fs.copyFileSync(htmlBakPath, filePath);
    console.error('❌ 驗證失敗，已還原：');
    errs.slice(0, 20).forEach((e) => console.error('  - ' + e));
    process.exit(1);
  }

  if (!quiet) {
    console.log(`已改寫 ${edits.length} 處、新增 ${entries.length} 個 key。`);
    console.log(`備份: ${lib.rel(cfgBak)}, ${lib.rel(htmlBakPath)}`);
  }
  return { count: edits.length };
}

function applyHtmlAll(LANG, dryRun) {
  const files = lib
    .walk(path.join(lib.ROOT, 'screens'), ['.html'], [])
    .concat([path.join(lib.ROOT, 'index.html')])
    .filter((p) => !p.endsWith('.bak') && !p.endsWith('.tmp'));

  let total = 0;
  let changed = 0;
  let cur = LANG;
  const rows = [];

  for (const p of files) {
    const res = applyHtmlFile(p, cur, dryRun, true);
    if (res.count > 0) {
      total += res.count;
      changed++;
      rows.push(lib.rel(p) + ' (' + res.count + ')');
    }
    if (!dryRun && res.count > 0) cur = lib.loadLang();
  }

  console.log(`\n=== i18n-auto --apply-html --all${dryRun ? ' --dry-run' : ''} ===`);
  rows.forEach((r) => console.log('  ' + r));
  console.log(`\n合計: ${changed} 個 HTML、${total} 處改寫${dryRun ? '（dry-run，未寫入）' : ''}`);
}

/* ── Phase F：JS 內 HTML template 的葉節點文字改寫 ── */
function rewriteMarkupLiteral(raw, file, entries, seen, existing) {
  const q = raw[0];
  if (q !== "'" && q !== '"' && q !== '`') return null;
  if (q === '`' && raw.indexOf('${') >= 0) return null;
  const inner = raw.slice(1, -1);
  const leafRe = /(<([a-zA-Z][\w:-]*)((?:\s+[^<>]*?)?)>)([^<>]*?[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff][^<>]*?)(<\/\2>)/g;
  let changed = false;
  const out = inner.replace(leafRe, (m, open, tag, attrs, text, close) => {
    const value = text.trim();
    if (!value) return m;
    if (value.indexOf('${') >= 0 || value.indexOf('\n') >= 0) return m;
    const key = lib.makeKey(file, 'markup', value);
    if (!existing.has(key) && !seen.has(key)) {
      seen.add(key);
      entries.push({ key, value, app: lib.appPrefix(file) });
    }
    changed = true;
    if (q === '`') return open + "${T('" + key + "')}" + close;
    return open + q + " + T('" + key + "') + " + q + close;
  });
  return changed ? q + out + q : null;
}

function applyMarkupFile(filePath, LANG, dryRun, quiet) {
  const file = lib.rel(filePath);
  const src = fs.readFileSync(filePath, 'utf8');
  const tokens = lib.scanJsStrings(src);
  const dataRanges = lib.findDataRanges(src);
  const existing = new Set(Object.keys(LANG.en));
  const entries = [];
  const seen = new Set();
  const replacements = [];

  for (const t of tokens) {
    const c = lib.classifyJsString(src, t, file, dataRanges);
    if (c.kind !== 'ui' || c.reason !== 'markup' || !c.hasCjk) continue;
    if (c.interpolated) continue;
    const newRaw = rewriteMarkupLiteral(t.text, file, entries, seen, existing);
    if (newRaw && newRaw !== t.text) {
      replacements.push({ start: t.start, end: t.start + t.text.length, text: newRaw });
    }
  }

  if (!quiet) console.log(`\n=== i18n-auto --apply-markup ${file} ===`);
  if (!replacements.length) {
    if (!quiet) console.log('沒有可改寫的 markup。');
    return { count: 0 };
  }
  if (!quiet) {
    console.log(`可改寫: ${replacements.length} 個字串、${entries.length} 個 key`);
    for (const e of entries.slice(0, 20)) console.log(`  ${JSON.stringify(e.value.slice(0, 50))} -> ${e.key}`);
  }
  if (dryRun) {
    if (!quiet) console.log('（dry-run，未寫入）');
    return { count: replacements.length };
  }

  let out = src;
  const sorted = replacements.slice().sort((a, b) => b.start - a.start);
  for (const r of sorted) out = out.slice(0, r.start) + r.text + out.slice(r.end);

  try {
    new vm.Script(out);
  } catch (e) {
    console.error('❌ 改寫後語法錯誤，未寫入：', e.message);
    process.exit(1);
  }

  if (entries.length) {
    const byApp = new Map();
    for (const e of entries) {
      if (!byApp.has(e.app)) byApp.set(e.app, []);
      byApp.get(e.app).push(e);
    }
    const zhText = buildInsertText(byApp, (e) => e.value);
    const enText = buildInsertText(byApp, (e) => e.value);
    let cfg = fs.readFileSync(lib.CONFIG, 'utf8');
    cfg = lib.insertDictText(cfg, 'zh', zhText);
    cfg = lib.insertDictText(cfg, 'en', enText);
    fs.copyFileSync(lib.CONFIG, lib.CONFIG + '.bak.' + Date.now());
    const cfgTmp = lib.CONFIG + '.tmp';
    fs.writeFileSync(cfgTmp, cfg, 'utf8');
    fs.renameSync(cfgTmp, lib.CONFIG);
  }

  const bak = filePath + '.bak';
  const bakPath = fs.existsSync(bak) ? filePath + '.bak.' + Date.now() : bak;
  fs.copyFileSync(filePath, bakPath);
  const tmp = filePath + '.tmp';
  fs.writeFileSync(tmp, out, 'utf8');
  fs.renameSync(tmp, filePath);

  const LANG2 = lib.loadLang();
  const errs = lib.verifyLang(LANG2);
  const miss = entries.filter((e) => !(e.key in LANG2.en) || !(e.key in LANG2.zh)).map((e) => e.key);
  if (miss.length) errs.push('缺新 key：' + miss.slice(0, 5).join(', '));
  if (errs.length) {
    console.error('❌ 驗證失敗：');
    errs.slice(0, 20).forEach((e) => console.error('  - ' + e));
    process.exit(1);
  }
  if (!quiet) console.log(`已改寫 ${replacements.length} 個字串、新增 ${entries.length} 個 key。`);
  return { count: replacements.length };
}

function applyMarkupAll(LANG, dryRun) {
  const files = lib
    .walk(path.join(lib.ROOT, 'js'), ['.js'], [])
    .filter((p) => !p.endsWith('.bak') && !p.endsWith('.tmp'))
    .filter((p) => lib.rel(p) !== 'js/config.js')
    .filter((p) => !lib.ALLOW_FILES.has(lib.rel(p)));
  let total = 0;
  let changed = 0;
  let cur = LANG;
  const rows = [];
  for (const p of files) {
    const res = applyMarkupFile(p, cur, dryRun, true);
    if (res.count > 0) {
      total += res.count;
      changed++;
      rows.push(lib.rel(p) + ' (' + res.count + ')');
    }
    if (!dryRun && res.count > 0) cur = lib.loadLang();
  }
  console.log(`\n=== i18n-auto --apply-markup --all${dryRun ? ' --dry-run' : ''} ===`);
  rows.forEach((r) => console.log('  ' + r));
  console.log(`\n合計: ${changed} 個檔案、${total} 個字串${dryRun ? '（dry-run，未寫入）' : ''}`);
}

function main() {
  if (opt.applyCode) {
    const LANG = lib.loadLang();
    if (opt.file) applyCode(opt.file, LANG, opt.dryRun);
    else applyCodeAll(LANG, opt.dryRun);
    return;
  }

  if (opt.applyHtml) {
    const LANG = lib.loadLang();
    if (opt.file) applyHtmlFile(opt.file, LANG, opt.dryRun);
    else applyHtmlAll(LANG, opt.dryRun);
    return;
  }

  if (opt.applyMarkup) {
    const LANG = lib.loadLang();
    if (opt.file) applyMarkupFile(opt.file, LANG, opt.dryRun);
    else applyMarkupAll(LANG, opt.dryRun);
    return;
  }

  if (opt.enMap) {
    applyLangMap('en', opt.enMap);
    return;
  }

  if (opt.zhMap) {
    applyLangMap('zh', opt.zhMap);
    return;
  }

  if (opt.apply) {
    if (!opt.dictOnly) {
      console.error('Phase B 目前只支援 --apply --dict-only（不支援改寫畫面）。');
      process.exit(2);
    }
    const result = scan();
    const LANG = lib.loadLang();
    applyDict(result, LANG);
    return;
  }

  if (opt.plan) {
    const result = scan();
    const LANG = lib.loadLang();
    runPlan(result, LANG);
    return;
  }

  const result = scan();

  if (opt.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  printSummary(result);

  const outPath = opt.out
    ? path.resolve(lib.ROOT, opt.out)
    : path.join(lib.ROOT, 'tmp', 'i18n-scan-report.md');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, renderMarkdown(result), 'utf8');
  console.log(`\n報告已寫入: ${lib.rel(outPath)}`);
  if (opt.verbose) {
    console.log('\n--- JS 候選（前 60）---');
    result.js.samples.slice(0, 60).forEach((s) =>
      console.log(`${s.file}:${s.line}  [${s.reason}]  ${s.text}`)
    );
    console.log('\n--- HTML 候選（前 60）---');
    result.html.samples.slice(0, 60).forEach((s) =>
      console.log(`${s.file}:${s.line}  [${s.kind}${s.name ? ':' + s.name : ''}]  ${s.text}`)
    );
  }
}

main();

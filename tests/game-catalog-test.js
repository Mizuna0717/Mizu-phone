// ========== tests/game-catalog-test.js ==========
// Game Hub 目錄 / i18n 完整性檢查（Node 18+，無瀏覽器）
//
//   node tests/game-catalog-test.js

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
let pass = 0;
let fail = 0;

function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; console.log('  ❌ ' + name + (detail ? ' → ' + detail : '')); }
}

function loadLang() {
  const code = fs.readFileSync(path.join(ROOT, 'js', 'config.js'), 'utf8');
  const ctx = { console: { log() {}, warn() {}, error() {} } };
  vm.createContext(ctx);
  vm.runInContext(code + '\n;globalThis.__LANG__ = LANG;', ctx);
  return ctx.__LANG__;
}

function loadCatalog() {
  const sandbox = { console, window: null, setTimeout, clearTimeout };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'game-catalog.js'), 'utf8'), ctx, { filename: 'js/game-catalog.js' });
  return ctx;
}

console.log('=== game-catalog-test ===');

const LANG = loadLang();
const ctx = loadCatalog();
const GAME_CATALOG = ctx.GAME_CATALOG;

ok('catalog 是陣列且有遊戲', Array.isArray(GAME_CATALOG) && GAME_CATALOG.length > 0, String(GAME_CATALOG && GAME_CATALOG.length));

const seen = new Set();
for (const g of GAME_CATALOG) {
  const tag = g && g.id ? g.id : '(missing id)';
  ok(tag + '：id 唯一', !!g.id && !seen.has(g.id));
  if (g.id) seen.add(g.id);

  ok(tag + '：檔案存在', !!g.file && fs.existsSync(path.join(ROOT, g.file)), g.file);
  ok(tag + '：titleKey 存在', !!(g.titleKey && LANG.en[g.titleKey] != null && LANG.zh[g.titleKey] != null), g.titleKey);
  ok(tag + '：descKey 存在', !!(g.descKey && LANG.en[g.descKey] != null && LANG.zh[g.descKey] != null), g.descKey);

  (g.tagKeys || []).forEach((k) => {
    ok(tag + '：tagKey ' + k, LANG.en[k] != null && LANG.zh[k] != null);
  });

  ok(tag + '：requiresApi 是 boolean', typeof g.requiresApi === 'boolean');
  ok(tag + '：permissions 是陣列', Array.isArray(g.permissions));

  const optKeys = new Set();
  (g.options || []).forEach((o) => {
    ok(tag + '：option ' + o.key + ' 有 labelKey', !!(o.labelKey && LANG.en[o.labelKey] != null && LANG.zh[o.labelKey] != null), o.labelKey);
    ok(tag + '：option ' + o.key + ' key 不重複', !optKeys.has(o.key));
    optKeys.add(o.key);

    if (o.type === 'select') {
      ok(tag + '：option ' + o.key + ' 有預設值', o.choices.some((c) => c.value === o.default), String(o.default));
      o.choices.forEach((c) => {
        ok(tag + '：choice ' + c.value + ' labelKey', LANG.en[c.labelKey] != null && LANG.zh[c.labelKey] != null, c.labelKey);
      });
    }
    if (o.type === 'number') {
      ok(tag + '：option ' + o.key + ' 預設在範圍內', o.default >= o.min && o.default <= o.max, String(o.default));
    }
  });

  (g.i18nKeys || []).forEach((k) => {
    ok(tag + '：i18nKey ' + k, LANG.en[k] != null && LANG.zh[k] != null);
  });
}

// sanitizeGameOptions 行為
const demo = GAME_CATALOG[0];
const def = ctx.getDefaultGameOptions(demo);
ok('預設 options 帶入 default', demo.options.every((o) => def[o.key] === o.default));

const clamped = ctx.sanitizeGameOptions(demo, { questionCount: 999, bank: 'nope' });
ok('數字被 clamp 到上限', clamped.questionCount === 50, String(clamped.questionCount));
ok('非法 select 回退 default', clamped.bank === 'preset1', String(clamped.bank));

const lowered = ctx.sanitizeGameOptions(demo, { questionCount: -5 });
ok('數字被 clamp 到下限', lowered.questionCount === 1, String(lowered.questionCount));

console.log('\n--- 結果 ---');
console.log('pass: ' + pass + ' / fail: ' + fail);
if (fail) process.exit(1);

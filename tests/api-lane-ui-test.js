// ========== tests/api-lane-ui-test.js ==========
// API 車道 UI 渲染冒煙測試（Node 18+，無瀏覽器）
//
//   node tests/api-lane-ui-test.js
//
// 用最小 DOM stub 載入 state/api/settings，驗證：
//   1. renderApiLaneBindings() 產生 Main/Memory/Vision/Custom 列與選單
//   2. renderApiListInline() 會顯示車道徽章
//   3. renderApiLaneAssignGroup() 依綁定狀態勾選
//   4. _applyApiLaneDraft() 會把草稿寫入 apiLanes

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

let pass = 0;
let fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; console.log('  ❌ ' + name + (detail ? ' → ' + detail : '')); }
}

/* ── 最小 DOM stub ── */
function makeEl(id) {
  var el = {
    id: id || '',
    innerHTML: '',
    _text: '',
    className: '',
    value: '',
    checked: false,
    disabled: false,
    style: {},
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute() {},
    getAttribute() { return null; },
    removeAttribute() {},
    appendChild() {},
    remove() {},
    addEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    focus() {},
    click() {}
  };
  Object.defineProperty(el, 'textContent', {
    get() { return this._text; },
    set(v) {
      this._text = String(v);
      this.innerHTML = String(v)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    }
  });
  return el;
}

const els = {};
function getEl(id) { if (!els[id]) els[id] = makeEl(id); return els[id]; }

const sandbox = {
  console,
  setTimeout() { return 0; },
  clearTimeout() {},
  setInterval() { return 0; },
  clearInterval() {},
  localStorage: {
    _d: {},
    getItem(k) { return this._d[k] || null; },
    setItem(k, v) { this._d[k] = String(v); },
    removeItem(k) { delete this._d[k]; },
    key() { return null; },
    get length() { return 0; }
  },
  document: {
    createElement() { return makeEl(); },
    getElementById(id) { return getEl(id); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    body: makeEl('body'),
    documentElement: makeEl('html')
  },
  LANG: { en: {}, zh: {} },
  applyLang() {}
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;

const ctx = vm.createContext(sandbox);
['js/state.js', 'js/utils.js', 'js/i18n.js', 'js/api.js', 'js/settings.js'].forEach(function (f) {
  vm.runInContext(read(f), ctx, { filename: f });
});

const S = sandbox.window.state;
const main = { id: 'main', name: 'MainAPI', url: 'https://main.test', key: 'k1', model: 'main-model' };
const cheap = { id: 'cheap', name: 'CheapAPI', url: 'https://cheap.test', key: 'k2', model: 'cheap-model' };

// 讓產生出來的 HTML 接近正式語系（T 缺 key 時會回 key 本身）
Object.assign(sandbox.LANG.en, {
  apiLaneAppAo3: 'AO3',
  apiLaneAppForum: 'Forum',
  apiLaneAppYume: 'Yume',
  apiLaneAppChannel: 'Channels',
  apiLaneSection: 'API Lanes',
  apiLaneHint: 'Unbound lanes use Main.',
  apiLaneMainDesc: 'iMessage / Group / Meeting / Call',
  apiLaneMemoryDesc: 'Background summaries',
  apiLaneVisionDesc: 'Image recognition',
  apiLaneCustom: 'Custom',
  apiLaneFollowMain: 'Follow Main (default)',
  apiLaneUsingMain: 'Using Main: {name}',
  apiLaneIncomplete: 'Incomplete',
  apiLaneSaved: 'Lane updated'
});
sandbox.LANG.zh = sandbox.LANG.en;

S.apis = [main, cheap];
S.activeApiId = 'main';
S.apiLanes = { version: 1, memory: 'cheap', vision: null, custom: { ao3: 'cheap' } };
S.lang = 'en';
sandbox._validateState();

console.log('\n=== 1. 設定頁車道卡 ===');
sandbox.renderApiLaneBindings();
const laneHtml = getEl('apiLaneInline').innerHTML;
ok('產生車道卡', laneHtml.indexOf('lane-card') >= 0);
ok('包含 Main 列', laneHtml.indexOf("applyApiLaneBinding('main'") >= 0);
ok('包含 Memory 列', laneHtml.indexOf("applyApiLaneBinding('memory'") >= 0);
ok('包含 Vision 列', laneHtml.indexOf("applyApiLaneBinding('vision'") >= 0);
ok('包含 Custom AO3 列', laneHtml.indexOf("applyApiLaneBinding('custom:ao3'") >= 0);
ok('Memory 選單選中 CheapAPI', /value="cheap"\s+selected/.test(laneHtml), laneHtml.slice(0, 200));
ok('Vision 未綁定顯示跟隨 Main', laneHtml.indexOf('Using Main') >= 0);
ok('Vision 選單有跟隨 Main 選項', laneHtml.indexOf('Follow Main (default)') >= 0);

console.log('\n=== 2. API 清單徽章 ===');
sandbox.renderApiListInline();
const listHtml = getEl('apiListInline').innerHTML;
ok('產生車道徽章', listHtml.indexOf('aci-lane-badges') >= 0);
ok('Main API 有 Main 徽章', listHtml.indexOf('>Main</span>') >= 0);
ok('CheapAPI 有 Memory 徽章', listHtml.indexOf('>Memory</span>') >= 0);
ok('CheapAPI 有 AO3 徽章', listHtml.indexOf('>AO3</span>') >= 0);

console.log('\n=== 3. API 編輯頁車道開關 ===');
S.editingApiId = 'cheap';
sandbox.tmp.apiLaneDraft = null;
sandbox.renderApiLaneAssignGroup();
const assignHtml = getEl('apiLaneAssignGroup').innerHTML;
ok('Memory 開關已勾選', /data-lane="memory"[^>]*checked/.test(assignHtml), assignHtml);
ok('AO3 開關已勾選', /data-lane="custom:ao3"[^>]*checked/.test(assignHtml));
ok('Vision 開關未勾選', !/data-lane="vision"[^>]*checked/.test(assignHtml));

console.log('\n=== 4. 儲存草稿會套用綁定 ===');
const cheap2 = { id: 'cheap2', name: 'Cheap2', url: 'https://cheap2.test', key: 'k3', model: 'm3' };
S.apis.push(cheap2);

sandbox.tmp.apiLaneDraft = { memory: true, vision: true, 'custom:ao3': true };
sandbox._applyApiLaneDraft('cheap2');
ok('開啟 Memory → 綁定 cheap2', S.apiLanes.memory === 'cheap2', String(S.apiLanes.memory));
ok('開啟 Vision → 綁定 cheap2', S.apiLanes.vision === 'cheap2', String(S.apiLanes.vision));
ok('開啟 AO3 → 改綁 cheap2', S.apiLanes.custom.ao3 === 'cheap2', String(S.apiLanes.custom.ao3));
ok('草稿用完即清空', sandbox.tmp.apiLaneDraft === null);

sandbox.tmp.apiLaneDraft = { memory: false, vision: false, 'custom:ao3': false };
sandbox._applyApiLaneDraft('cheap2');
ok('關閉 Memory → 解除綁定', S.apiLanes.memory === null, String(S.apiLanes.memory));
ok('關閉 Vision → 解除綁定', S.apiLanes.vision === null, String(S.apiLanes.vision));
ok('關閉 AO3 → 解除綁定', !S.apiLanes.custom.ao3, String(S.apiLanes.custom.ao3));

console.log('\n=== 結果：' + pass + ' 通過 / ' + fail + ' 失敗 ===\n');
process.exit(fail === 0 ? 0 : 1);

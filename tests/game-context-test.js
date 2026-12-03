// ========== tests/game-context-test.js ==========
// 驗證 boot context 組裝：世界書 / 角色 / 面具 / API、截斷、不洩漏 key、文件組裝
//
//   node tests/game-context-test.js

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

function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

/* ── vm sandbox ── */
let uidSeq = 0;
const els = {};
function makeEl(id) {
  return {
    id,
    innerHTML: '',
    textContent: '',
    hidden: false,
    disabled: false,
    scrollTop: 0,
    className: '',
    _attrs: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute(k, v) { this._attrs[k] = v; },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
    querySelectorAll() { return []; },
    appendChild() {},
    remove() {},
    focus() {}
  };
}
const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  document: {
    activeElement: null,
    createElement() {
      const el = { textContent: '', innerHTML: '' };
      Object.defineProperty(el, 'innerHTML', {
        get() {
          return String(el.textContent)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        },
        set(v) { el.textContent = v; }
      });
      return el;
    },
    getElementById(id) { return els[id] || (els[id] = makeEl(id)); },
    querySelectorAll() { return []; }
  },
  localStorage: {
    _d: {},
    getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
    setItem(k, v) { this._d[k] = String(v); },
    removeItem(k) { delete this._d[k]; }
  },
  uid() { return 'id_' + (++uidSeq); },
  esc(s) { return String(s == null ? '' : s); },
  escAttr(s) { return String(s == null ? '' : s); },
  saveState() {},
  showToast() {},
  locale() { return 'en-US'; },
  __laneApi: null,
  getApiForLane() { return sandbox.__laneApi; },
  getCurrentUserMask() {
    const st = sandbox.state || {};
    const id = st.userProfile && st.userProfile.currentMaskId;
    return (st.masks || []).find((m) => m.id === id) || null;
  },
  buildWorldbookBlock(ch, wbs) {
    return '[World Setting]\n' + (wbs || []).map((w) => w.name + ':' + ((w.entries || []).length)).join('\n');
  },
  buildCharacterPersonaBlock(ch) {
    return ch ? '[Character Profile]\nName: ' + ch.name : '';
  },
  buildUserPersonaBlock() {
    const p = (sandbox.state && sandbox.state.userProfile) || {};
    return '[User Identity]\nUser Name: ' + (p.name || 'User');
  },
  createGameBridge() { return {}; },
  GAME_BRIDGE_MAX_CHAT_CHARS: 60000
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;

const ctx = vm.createContext(sandbox);
['js/config.js', 'js/i18n.js', 'js/game-catalog.js'].forEach((f) => {
  vm.runInContext(read(f), ctx, { filename: f });
});
vm.runInContext(read('js/game.js'), ctx, { filename: 'js/game.js' });

const GH = ctx.GameHub;
const GAME = ctx.getGameById('couple-quiz');

/* ── 測試資料 ── */
function baseState() {
  return {
    lang: 'zh',
    apis: [{ id: 'api1', name: 'Main API', url: 'https://example.test/v1', model: 'gpt-4o-mini', key: 'sk-SECRET-123', temperature: 0.7 }],
    activeApiId: 'api1',
    apiLanes: { version: 1, memory: null, vision: null, custom: {} },
    currentCharId: null,
    characters: [{ id: 'c1', name: '小明', avatar: 'a.png', worldbookIds: ['wb1'], notes: 'quiet' }],
    worldbooks: [
      { id: 'wb1', name: '校園', isGlobal: false, entries: [{}, {}] },
      { id: 'wb2', name: '全域', isGlobal: true, entries: [] }
    ],
    masks: [
      { id: 'm1', name: '阿花', persona: 'quiet and warm', charIds: ['c1'] },
      { id: 'm2', name: '其他面具', persona: 'loud', charIds: [] }
    ],
    userProfile: { name: '使用者', avatar: null, currentMaskId: 'm1' },
    gameHub: { v: 1, lastGameId: null, presets: {}, games: {} }
  };
}

function setState(s) {
  sandbox.state = s;
  sandbox.__laneApi = null;
}

console.log('=== game-context-test ===');

/* 1. 角色 / 目前面具 / 世界書 / API */
setState(baseState());
let c = GH.buildGameContext({ characterId: 'c1', maskId: null, worldbookIds: ['wb1', 'wb2'] });
ok('角色帶入', c.character && c.character.name === '小明');
ok('面具跟隨目前面具', c.mask && c.mask.name === '阿花');
ok('使用者名字來自面具', c.user.name === '阿花');
ok('使用者人設來自面具', c.user.persona === 'quiet and warm');
ok('世界書名稱齊全', c.worldbook.names.join(',') === '校園,全域');
ok('API 模型帶入', c.api && c.api.model === 'gpt-4o-mini');
ok('API 不含 key', !('key' in c.api));

/* 2. 明確指定面具 */
c = GH.buildGameContext({ characterId: 'c1', maskId: 'm2', worldbookIds: [] });
ok('明確面具優先', c.mask && c.mask.name === '其他面具', c.mask && c.mask.name);
ok('明確面具改變使用者名字', c.user.name === '其他面具');

/* 3. 面具選「不指定」 */
c = GH.buildGameContext({ characterId: 'c1', maskId: '__none__', worldbookIds: [] });
ok('__none__ → 沒有面具', c.mask === null);
ok('__none__ → 使用者回落 profile', c.user.name === '使用者', c.user.name);

/* 4. 失效角色 / 世界書 */
c = GH.buildGameContext({ characterId: 'missing', worldbookIds: ['missing', 'wb2'] });
ok('失效角色 → null', c.character === null);
ok('失效世界書被剔除', c.worldbook.names.join(',') === '全域', c.worldbook.names.join(','));

/* 5. 世界書：手動勾選不受角色綁定限制；過長截斷 */
setState(baseState());
c = GH.buildGameContext({ characterId: null, worldbookIds: ['wb1'] });
ok('無角色仍可用手動勾選的本地世界書', c.worldbook.names.join(',') === '校園', c.worldbook.names.join(','));
ok('手動勾選世界書內容有進 context', c.worldbook.text.indexOf('校園') >= 0, c.worldbook.text.slice(0, 40));

const hugeState = baseState();
hugeState.worldbooks.push({ id: 'wbHuge', name: 'Huge', isGlobal: false, entries: [], content: 'x'.repeat(9000) });
setState(hugeState);
c = GH.buildGameContext({ characterId: 'c1', worldbookIds: ['wbHuge'] });
ok('世界書字數 ≤ 8000 + 截斷標記', c.worldbook.text.length <= 8000 + 40 && c.worldbook.text.indexOf('[truncated]') >= 0, String(c.worldbook.text.length));

/* 6. buildGameBoot：無 key、options、i18n */
setState(baseState());
sandbox.state.gameHub.games['couple-quiz'] = {
  kv: { quiz_style: 'quiet' },
  history: [],
  lastPlayedAt: 0, playCount: 0, legacyMigrated: true
};
GH._state().htmlByGame['couple-quiz'] = '<div data-i18n="gameQuizTitle"></div><input data-i18n-placeholder="gameQuizAnswerPh">';
const boot = GH.buildGameBoot(GAME, {
  characterId: 'c1', maskId: null, apiId: null,
  worldbookIds: ['wb1'], options: { questionCount: 999, bank: 'nope' }
}, 'sess', 'nonce');
const bootJson = JSON.stringify(boot);
ok('boot 不含 API key', bootJson.indexOf('sk-SECRET') < 0);
ok('boot 不含 api.url', bootJson.indexOf('example.test') < 0, 'url leaked');
ok('boot options 已 clamp', boot.options.questionCount === 50 && boot.options.bank === 'preset1');
ok('boot storage 帶入 kv', boot.storage && boot.storage.quiz_style === 'quiet');
ok('boot i18n 含 HTML key', Object.prototype.hasOwnProperty.call(boot.i18n, 'gameQuizTitle'));
ok('boot i18n 含 placeholder key', Object.prototype.hasOwnProperty.call(boot.i18n, 'gameQuizAnswerPh'));
ok('boot i18n 含 catalog 動態 key', Object.prototype.hasOwnProperty.call(boot.i18n, 'gameQuizSubmit'));
ok('boot lang 為 zh', boot.lang === 'zh');

/* 7. i18n key 抽取 */
const keys = GH.extractGameI18nKeys('<i data-i18n="a"></i><i data-i18n-title="b"></i>', ['c']);
ok('抽取 data-i18n / title / extra', keys.join(',') === 'a,b,c', keys.join(','));

/* 8. assembleGameDoc */
const theme = ':root{--mz-bg:#f2f2f7}';
const runtime = 'window.__MIZU_RUNTIME__=true;';
const doc1 = GH.assembleGameDoc('<!DOCTYPE html><html><head><title>x</title></head><body>hi</body></html>', runtime, theme, { v: 1, note: '</script><b>' });
ok('保留原 head', doc1.indexOf('<title>x</title>') >= 0);
ok('注入 theme', doc1.indexOf('--mz-bg') >= 0);
ok('注入 runtime', doc1.indexOf('__MIZU_RUNTIME__') >= 0);
ok('boot 的 < 被轉義', doc1.indexOf('\\u003c/script') >= 0);
ok('注入 viewport（原檔沒有）', doc1.indexOf('name="viewport"') >= 0);

const doc2 = GH.assembleGameDoc('just text', runtime, theme, { v: 1 });
ok('無 head 時包成完整文件', doc2.indexOf('<!DOCTYPE html>') === 0 && doc2.indexOf('just text') > 0);

const doc3 = GH.assembleGameDoc('<html><body><meta name="viewport" content="x"></body></html>', runtime, theme, {});
ok('已有 viewport 不重複注入', doc3.indexOf('name="viewport"') === 0 || (doc3.match(/name="viewport"/g) || []).length === 1);

/* 9. resolveGameApi / cleanGamePreset */
setState(baseState());
ok('指定 API 可用', (GH.resolveGameApi({ apiId: 'api1' }) || {}).id === 'api1');
ok('指定失效 API → 回 Main', (GH.resolveGameApi({ apiId: 'gone' }) || {}).id === 'api1');

const preset = { characterId: 'gone', maskId: 'gone', apiId: 'gone', worldbookIds: ['gone', 'wb1'] };
const changed = GH.cleanGamePreset(preset);
ok('cleanGamePreset 移除失效角色', preset.characterId === null);
ok('cleanGamePreset 移除失效面具', preset.maskId === null);
ok('cleanGamePreset 移除失效 API', preset.apiId === null);
ok('cleanGamePreset 保留有效世界書', preset.worldbookIds.join(',') === 'wb1');
ok('cleanGamePreset 回報有變更', changed === true);

/* 10. Hub / 設定面板 smoke（用 DOM stub） */
GH.renderGameHub();
ok('Hub 產生卡片', els.gameGrid && els.gameGrid.innerHTML.indexOf('couple-quiz') >= 0 || els.gameGrid.innerHTML.indexOf('情侣相性问答') >= 0, els.gameGrid && els.gameGrid.innerHTML.slice(0, 80));
ok('Hub 有分類 chips', els.gameFilterBar && els.gameFilterBar.innerHTML.indexOf('game-filter-chip') >= 0);
ok('Hub 初次沒有最近遊玩', !els.gameRecentRow || els.gameRecentRow.hidden === true);

setState(baseState());
GH.openGameSetup('couple-quiz');
const setupHtml = els.gameSetupBody.innerHTML;
ok('設定面板有角色', setupHtml.indexOf('小明') >= 0);
ok('設定面板有面具', setupHtml.indexOf('阿花') >= 0);
ok('設定面板有 API', setupHtml.indexOf('Main API') >= 0);
ok('設定面板有世界書', setupHtml.indexOf('校園') >= 0);
ok('有 API 時開始鈕可用', els.gameSetupStartBtn.disabled === false);
ok('警示隱藏', els.gameSetupWarn.hidden === true);

// 沒有 API 時應禁用開始
const noApi = baseState();
noApi.apis = [];
noApi.activeApiId = null;
setState(noApi);
sandbox.__laneApi = null;
GH.openGameSetup('couple-quiz');
ok('沒有 API 時開始鈕禁用', els.gameSetupStartBtn.disabled === true);
ok('沒有 API 時顯示警示', els.gameSetupWarn.hidden === false);
GH.closeGameSetup();
ok('關閉面板', els.gameSetupOverlay.classList && els.gameSetupOverlay._attrs['aria-hidden'] === 'true');

console.log('\n--- 結果 ---');
console.log('pass: ' + pass + ' / fail: ' + fail);
if (fail) process.exit(1);

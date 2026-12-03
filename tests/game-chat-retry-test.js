// ========== tests/game-chat-retry-test.js ==========
// 遊戲 AI 呼叫：重試階梯 / 只通知一次 / 結構化錯誤
//
//   node tests/game-chat-retry-test.js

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

/* ── sandbox ── */
const sandbox = {
  console: { log() {}, info() {}, warn() {}, error() {} },
  setTimeout(fn) { fn(); return 0; },       // rate 重試立即執行，測試不需要等 1.2s
  clearTimeout() {},
  window: null,
  document: {
    getElementById() { return null; },
    querySelectorAll() { return []; },
    createElement() {
      return { textContent: '', innerHTML: '', style: {}, classList: { add() {}, remove() {}, toggle() {} } };
    },
    addEventListener() {},
    body: { appendChild() {} }
  },
  localStorage: {
    _d: {},
    getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
    setItem(k, v) { this._d[k] = String(v); },
    removeItem(k) { delete this._d[k]; }
  },
  state: {
    apis: [],
    activeApiId: null,
    apiLanes: { version: 1, memory: null, vision: null, custom: {} },
    characters: [],
    worldbooks: [],
    masks: [],
    userProfile: { name: 'U' },
    gameHub: { v: 1, presets: {}, games: {} },
    lang: 'zh'
  },
  T(k) { return String(k); },
  friendlyError(e) { return 'friendly: ' + ((e && e.message) || ''); },
  getApiForLane() { return null; },
  getCurrentUserMask() { return null; },
  uid() { return 'id_' + Math.random().toString(36).slice(2, 8); },
  esc(s) { return String(s == null ? '' : s); },
  escAttr(s) { return String(s == null ? '' : s); },
  fmtRelative() { return ''; },
  locale() { return 'zh-CN'; },
  saveState() {},
  showToast() {},
  sendChat: null,
  ApiError: null,
  createGameBridge() { return {}; }
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;

const ctx = vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'game-catalog.js'), 'utf8'), ctx, { filename: 'js/game-catalog.js' });
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'game.js'), 'utf8'), ctx, { filename: 'js/game.js' });
const GH = ctx.GameHub;

GH._state().activeGame = { id: 'demo' };

const API = { id: 'a1', name: 'Main', url: 'https://example.test/v1', model: 'm1', key: 'sk-SECRET' };
let calls = [];
let notifyCount = 0;
let lastNotified = null;

sandbox.sendChat = function (api, messages, opts) {
  calls.push({ api: api, messages: messages, opts: opts || {} });
  return sandbox.__impl(calls.length, { api: api, messages: messages, opts: opts || {} });
};

sandbox.ApiError = {
  notify(e) { notifyCount++; lastNotified = e; },
  makeError(key, message) {
    const e = new Error(message || key);
    e.apiCode = key || '';
    return e;
  },
  view(e) {
    const status = e && e.status;
    return {
      key: status === 429 ? 'rate_limit' : (status === 400 ? 'bad_request' : 'unknown'),
      detail: (e && e.apiBody) || '',
      meta: ''
    };
  }
};

function reset(impl) {
  calls = [];
  notifyCount = 0;
  lastNotified = null;
  sandbox.__impl = impl;
}

function httpError(status, body, message) {
  const e = new Error(message || 'Request Error');
  e.status = status;
  e.apiBody = body || '';
  e.apiCode = '';
  e.apiType = '';
  e.endpoint = 'https://example.test/v1';
  e.apiLabel = 'Main';
  return e;
}

function totalChars(messages) {
  return (messages || []).reduce((n, m) => n + String((m && m.content) || '').length, 0);
}

(async function run() {
  console.log('=== game-chat-retry-test ===');

  /* 1. 第一次就成功：不重試、不通知 */
  reset(() => Promise.resolve('hello'));
  let out = await GH._gameChat(API, [{ role: 'user', content: 'hi' }], { maxTokens: 100 });
  ok('成功回傳內容', out === 'hello');
  ok('只呼叫一次', calls.length === 1, String(calls.length));
  ok('成功不通知', notifyCount === 0);
  ok('maxTokens 有送出', calls[0].opts.maxTokens === 100);

  /* 2. 400 且提到 max_tokens：去掉 maxTokens 重試，成功後不通知 */
  reset((i) => {
    if (i === 1) return Promise.reject(httpError(400, 'Unsupported parameter: max_tokens'));
    return Promise.resolve('ok2');
  });
  out = await GH._gameChat(API, [{ role: 'user', content: 'hi' }], { maxTokens: 4096 });
  ok('max_tokens 錯誤後重試成功', out === 'ok2');
  ok('重試第二次', calls.length === 2, String(calls.length));
  ok('第二次不再帶 maxTokens', calls[1].opts.maxTokens === undefined, String(calls[1].opts.maxTokens));
  ok('重試成功不通知', notifyCount === 0);

  /* 3. 429：等一次後重試成功，不通知 */
  reset((i) => {
    if (i === 1) return Promise.reject(httpError(429, 'rate limit'));
    return Promise.resolve('ok3');
  });
  out = await GH._gameChat(API, [{ role: 'user', content: 'hi' }], {});
  ok('429 重試成功', out === 'ok3');
  ok('429 重試一次', calls.length === 2, String(calls.length));
  ok('429 重試不通知', notifyCount === 0);

  /* 4. context 過長：截斷後重試，只通知一次 */
  const huge = 'x'.repeat(13000);
  reset(() => Promise.reject(httpError(400, 'maximum context length exceeded')));
  let thrown = null;
  try {
    await GH._gameChat(API, [{ role: 'system', content: huge }, { role: 'user', content: 'hi' }], { maxTokens: 200 });
  } catch (e) { thrown = e; }
  ok('context 失敗會拋錯', !!thrown);
  ok('context 失敗有重試', calls.length === 2, String(calls.length));
  ok('重試訊息被截斷', totalChars(calls[1].messages) <= 6200, String(totalChars(calls[1].messages)));
  ok('截斷有標記', /truncated/.test(calls[1].messages[0].content));
  ok('最終只通知一次', notifyCount === 1, String(notifyCount));
  ok('通知的是原始錯誤', lastNotified && lastNotified.status === 400);

  /* 5. 一般 400（無關鍵字）：不重試、通知一次 */
  reset(() => Promise.reject(httpError(400, '{"error":{"message":"Request Error"}}')));
  thrown = null;
  try {
    await GH._gameChat(API, [{ role: 'user', content: 'hi' }], { maxTokens: 60 });
  } catch (e) { thrown = e; }
  ok('一般 400 不重試', calls.length === 1, String(calls.length));
  ok('一般 400 通知一次', notifyCount === 1, String(notifyCount));
  ok('拋出的錯誤保留 status', thrown && thrown.status === 400);

  /* 6. 沒有 API：config_missing + 通知 */
  reset(() => Promise.resolve('never'));
  thrown = null;
  try {
    await GH._gameChat(null, [{ role: 'user', content: 'hi' }], {});
  } catch (e) { thrown = e; }
  ok('沒有 API 時拋錯', !!thrown && thrown.apiCode === 'config_missing', thrown && thrown.apiCode);
  ok('沒有 API 時通知', notifyCount === 1, String(notifyCount));
  ok('沒有 API 時不呼叫 sendChat', calls.length === 0);

  /* 7. 結構化錯誤（給 bridge / 卡片） */
  const info = GH.describeGameError(httpError(400, 'Request Error'));
  ok('describeGameError 有 status', info.status === 400);
  ok('describeGameError 有 detail', info.detail === 'Request Error', info.detail);
  ok('describeGameError 有 endpoint', info.endpoint === 'https://example.test/v1');
  ok('describeGameError 有 apiLabel', info.apiLabel === 'Main');
  ok('describeGameError 不包含 key', JSON.stringify(info).indexOf('sk-SECRET') < 0);

  console.log('\n--- 結果 ---');
  console.log('pass: ' + pass + ' / fail: ' + fail);
  if (fail) process.exit(1);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

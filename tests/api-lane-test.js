// ========== tests/api-lane-test.js ==========
// API 車道（Lane）無瀏覽器回歸測試（Node 18+）
//
//   node tests/api-lane-test.js
//
// 驗證：
//   1. api.js 的車道解析 / fallback / sendChat lane 覆寫
//   2. state.js 的 apiLanes 正規化與舊資料遷移
//
// 只載入純函式，不做任何真實網路請求。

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
function eq(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected),
    'actual=' + JSON.stringify(actual) + ' expected=' + JSON.stringify(expected));
}

/* ══════════════════════════════════════════════
   Context A：api.js 車道解析 + sendChat
   ══════════════════════════════════════════════ */
const fetchCalls = [];
const sandboxA = {
  console,
  setTimeout,
  clearTimeout,
  AbortController,
  tmp: {},
  T: function (k) { return String(k); },
  fetch: async function (url, init) {
    fetchCalls.push({ url: String(url), body: init && init.body ? JSON.parse(init.body) : null });
    return {
      ok: true,
      json: async function () {
        return { choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] };
      }
    };
  },
  state: { apis: [], activeApiId: null, apiLanes: null }
};
sandboxA.window = sandboxA;
sandboxA.globalThis = sandboxA;
const ctxA = vm.createContext(sandboxA);
vm.runInContext(read('js/api.js'), ctxA, { filename: 'js/api.js' });

const A = sandboxA;
const apiMain = { id: 'api_main', name: 'Main', url: 'https://main.test', key: 'k1', model: 'main-model' };
const apiCheap = { id: 'api_cheap', name: 'Cheap', url: 'https://cheap.test', key: 'k2', model: 'cheap-model' };
const apiAo3 = { id: 'api_ao3', name: 'AO3API', url: 'https://ao3.test', key: 'k3', model: 'ao3-model' };

function setState(apis, activeApiId, apiLanes) {
  A.state.apis = apis;
  A.state.activeApiId = activeApiId;
  A.state.apiLanes = apiLanes;
}

console.log('\n=== 1. 車道解析 ===');

setState([apiMain], 'api_main', undefined);
ok('無 apiLanes、單一 API：memory → Main', A.getApiForLane('memory') === apiMain);
ok('無 apiLanes、單一 API：main → activeApiId', A.getApiForLane('main') === apiMain);
ok('custom:ao3 未綁定 → Main', A.getApiForLane('custom:ao3') === apiMain);

setState([apiMain, apiCheap], 'api_main', { version: 1, memory: 'api_cheap', vision: null, custom: {} });
ok('Memory 已綁定 → 綁定 API', A.getApiForLane('memory') === apiCheap);
ok('Vision 未綁定 → Main', A.getApiForLane('vision') === apiMain);
ok('Main → activeApiId', A.getApiForLane('main') === apiMain);

setState([apiMain, apiCheap, apiAo3], 'api_main', {
  version: 1, memory: 'api_cheap', vision: null,
  custom: { ao3: 'api_ao3', forum: null }
});
ok('custom:ao3 已綁定 → 專屬 API', A.getApiForLane('custom:ao3') === apiAo3);
ok('custom:forum 未綁定 → Main', A.getApiForLane('custom:forum') === apiMain);

setState([apiMain], 'api_main', { version: 1, memory: 'api_missing', vision: null, custom: { ao3: 'nope' } });
ok('綁定 id 不存在 → Main', A.getApiForLane('memory') === apiMain);
ok('custom 綁定 id 不存在 → Main', A.getApiForLane('custom:ao3') === apiMain);

const apiBroken = { id: 'api_broken', name: 'Broken', url: '', key: '', model: '' };
setState([apiMain, apiBroken], 'api_main', { version: 1, memory: 'api_broken', vision: null, custom: {} });
ok('綁定 API 缺 url/model → 回落 Main', A.getApiForLane('memory') === apiMain);

setState([apiMain, apiCheap], null, { version: 1, memory: null, vision: null, custom: {} });
ok('activeApiId=null、多 API → 第一個可用', A.getApiForLane('main') === apiMain);

setState([apiMain, apiCheap], null, null);
const multiResolved = A.getApiForLane('memory');
ok('activeApiId=null、多 API → 第一個可用', multiResolved === apiMain);

setState([], null, { version: 1, memory: null, vision: null, custom: {} });
ok('沒有任何 API → null', A.getApiForLane('memory') === null);
ok('未知 lane → null', A.getApiForLane('bogus-lane') === null);

console.log('\n=== 2. explainApiLane / 徽章 ===');

setState([apiMain, apiCheap], 'api_main', { version: 1, memory: 'api_cheap', vision: null, custom: {} });
const explainMemory = A.explainApiLane('memory');
ok('explain(memory) via=lane', explainMemory.via === 'lane' && explainMemory.apiId === 'api_cheap');
const explainVision = A.explainApiLane('vision');
ok('explain(vision) via=main', explainVision.via === 'main' && explainVision.apiId === 'api_main');

eq('getApiLanesForApi(main)', A.getApiLanesForApi('api_main'), ['main']);
eq('getApiLanesForApi(cheap)', A.getApiLanesForApi('api_cheap'), ['memory']);

console.log('\n=== 3. sendChat 車道覆寫 ===');

async function testSendChat() {
  setState([apiMain, apiCheap], 'api_main', { version: 1, memory: 'api_cheap', vision: null, custom: {} });

  fetchCalls.length = 0;
  const r1 = await A.sendChat(apiMain, [{ role: 'user', content: 'hi' }], { lane: 'memory' });
  ok('lane=memory 回傳內容', r1 === 'ok');
  ok('lane=memory 走便宜 API 的 URL', fetchCalls[0].url.indexOf('cheap.test') >= 0, fetchCalls[0].url);
  ok('lane=memory 使用便宜 API 的 model', fetchCalls[0].body.model === 'cheap-model', fetchCalls[0].body.model);
  ok('sendChat.lastLane 記錄車道', A.sendChat.lastLane === 'memory');
  ok('sendChat.lastApiId 記錄 API', A.sendChat.lastApiId === 'api_cheap');

  fetchCalls.length = 0;
  await A.sendChat(apiMain, [{ role: 'user', content: 'hi' }]);
  ok('未指定 lane → 使用傳入 cfg', fetchCalls[0].body.model === 'main-model', fetchCalls[0].body.model);

  fetchCalls.length = 0;
  await A.sendChat(null, [{ role: 'user', content: 'hi' }], { lane: 'memory' });
  ok('sendChat(null, …, {lane}) 可用', fetchCalls[0].body.model === 'cheap-model', fetchCalls[0].body.model);

  fetchCalls.length = 0;
  setState([apiMain], 'api_main', { version: 1, memory: null, vision: null, custom: {} });
  await A.sendChat(apiMain, [{ role: 'user', content: 'hi' }], { lane: 'memory' });
  ok('lane 未綁定 → Main', fetchCalls[0].body.model === 'main-model', fetchCalls[0].body.model);

  fetchCalls.length = 0;
  await A.sendChat(apiMain, [{ role: 'user', content: 'hi' }], { lane: 'not-a-lane' });
  ok('未知 lane → 沿用傳入 cfg', fetchCalls[0].body.model === 'main-model', fetchCalls[0].body.model);

  fetchCalls.length = 0;
  setState([apiMain, apiCheap], 'api_main', { version: 1, memory: 'api_cheap', vision: null, custom: {} });
  const meta = {};
  await A.sendChat(apiCheap, [{ role: 'user', content: 'hi' }], { lane: 'memory', meta: meta });
  ok('meta 回填 lane/apiId', meta.lane === 'memory' && meta.apiId === 'api_cheap',
    JSON.stringify({ lane: meta.lane, apiId: meta.apiId }));
}

/* ══════════════════════════════════════════════
   Context B：state.js 正規化 / 遷移
   ══════════════════════════════════════════════ */
const sandboxB = {
  console,
  setTimeout,
  clearTimeout,
  localStorage: {
    _d: {},
    getItem(k) { return this._d[k] || null; },
    setItem(k, v) { this._d[k] = String(v); },
    removeItem(k) { delete this._d[k]; },
    key() { return null; },
    get length() { return 0; }
  }
};
sandboxB.window = sandboxB;
sandboxB.globalThis = sandboxB;

const ctxB = vm.createContext(sandboxB);
vm.runInContext(read('js/state.js'), ctxB, { filename: 'js/state.js' });
const B = sandboxB;
const stateB = B.window.state;

function resetState(data) {
  B._resetStateToDefaults();
  if (data) B._applyDataToState(data);
  // 模擬「舊資料完全沒有 apiLanes 欄位」
  if (!data || data.apiLanes === undefined) stateB.apiLanes = undefined;
  B._validateState();
}

const sApi1 = { id: 'a', name: 'A', url: 'https://a.test', key: 'ka', model: 'ma' };
const sApi2 = { id: 'b', name: 'B', url: 'https://b.test', key: 'kb', model: 'mb' };

console.log('\n=== 4. state.js 舊資料遷移 ===');

resetState({ apis: [sApi1], activeApiId: 'a' });
eq('舊資料自動補 apiLanes', stateB.apiLanes,
  { version: 1, memory: null, vision: null, custom: {} });
ok('SAVE_KEYS 包含 apiLanes', B.window.SAVE_KEYS.indexOf('apiLanes') >= 0);

resetState({
  apis: [sApi1, sApi2], activeApiId: 'b',
  apiLanes: { version: 1, memory: 'a', vision: 'missing', custom: { ao3: 'b', forum: 'missing' } }
});
eq('有效綁定保留、懸空綁定清除', stateB.apiLanes,
  { version: 1, memory: 'a', vision: null, custom: { ao3: 'b' } });

resetState({ apis: [sApi1, sApi2], activeApiId: 'deleted-id' });
ok('失效 activeApiId 被修復', stateB.activeApiId === 'a', String(stateB.activeApiId));

resetState({
  apis: [sApi1], activeApiId: 'a',
  settings: { retrieval: { embedding: { baseUrl: 'https://embed.test', apiKey: 'k' } } }
});
ok('舊 embedding 有 URL/Key → source=custom',
  stateB.settings.retrieval.embedding.source === 'custom',
  String(stateB.settings.retrieval.embedding.source));

resetState({
  apis: [sApi1], activeApiId: 'a',
  settings: { retrieval: { embedding: { enabled: false } } }
});
ok('舊 embedding 無 URL/Key → source=lane',
  stateB.settings.retrieval.embedding.source === 'lane',
  String(stateB.settings.retrieval.embedding.source));

resetState({
  apis: [sApi1], activeApiId: 'a',
  settings: { retrieval: { embedding: { source: 'custom', baseUrl: '', apiKey: '' } } }
});
ok('合法 source=custom 不被覆寫',
  stateB.settings.retrieval.embedding.source === 'custom',
  String(stateB.settings.retrieval.embedding.source));

/* ══════════════════════════════════════════════
   執行
   ══════════════════════════════════════════════ */
testSendChat().then(function () {
  console.log('\n=== 結果：' + pass + ' 通過 / ' + fail + ' 失敗 ===\n');
  process.exit(fail === 0 ? 0 : 1);
}).catch(function (e) {
  console.error('測試執行失敗:', e);
  process.exit(1);
});

// ========== tests/game-bridge-test.js ==========
// 父頁 <-> iframe 橋接路由測試（Node 18+，無瀏覽器）
//
//   node tests/game-bridge-test.js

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

const sandbox = { console, setTimeout, clearTimeout, window: null };
sandbox.window = sandbox;
const ctx = vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'game-bridge.js'), 'utf8'), ctx, { filename: 'js/game-bridge.js' });

function tick() { return new Promise((r) => setTimeout(r, 0)); }

function makeFrame() {
  const posted = [];
  return {
    posted,
    contentWindow: {
      postMessage(msg) { posted.push(msg); }
    }
  };
}

function makeBridge(opts) {
  const frame = makeFrame();
  const bridge = ctx.createGameBridge(Object.assign({
    nonce: 'n1',
    gameId: 'demo',
    frame
  }, opts || {}));
  function ev(type, id, payload, over) {
    return {
      source: (over && over.source) || frame.contentWindow,
      data: Object.assign({
        __mizu: 1,
        nonce: (over && over.nonce) || 'n1',
        type,
        id: id || null,
        payload: payload || {}
      }, (over && over.data) || {})
    };
  }
  function last(type) {
    for (let i = frame.posted.length - 1; i >= 0; i--) {
      if (frame.posted[i].type === type) return frame.posted[i];
    }
    return null;
  }
  return { bridge, frame, ev, last };
}

console.log('=== game-bridge-test ===');

/* 1. 訊息正規化 */
const norm = ctx._gbNormalizeMessages;
ok('字串 → 單則 user', norm('hi', 100).length === 1 && norm('hi', 100)[0].role === 'user');
ok('非法 role 降為 user', norm([{ role: 'tool', content: 'x' }], 100)[0].role === 'user');
ok('空內容被丟棄', norm([{ role: 'user', content: '' }, { role: 'user', content: 'x' }], 100).length === 1);
ok('超過 40 則只保留最後 40', norm(new Array(50).fill(0).map((_, i) => ({ role: 'user', content: 'm' + i })), 10000).length === 40);
let tooLong = false;
try { norm('x'.repeat(200), 100); } catch (e) { tooLong = true; }
ok('內容過長丟錯', tooLong);

/* 2. 來源 / nonce / 版本守門 */
const t1 = makeBridge({ onReady: () => { t1.ready = true; } });
ok('錯誤 source 被忽略', t1.bridge.handle(t1.ev('ready', null, {}, { source: {} })) === false);
ok('錯誤 nonce 被忽略', t1.bridge.handle(t1.ev('ready', null, {}, { nonce: 'bad' })) === false);
ok('handle 前尚未 ready', !t1.ready);
t1.bridge.handle(t1.ev('ready'));
ok('ready 回呼觸發', !!t1.ready);
ok('未知 type 回 false', t1.bridge.handle(t1.ev('nope')) === false);

/* 3. chat 成功 / 失敗 */
(async function run() {
  let seenMessages = null;
  const t2 = makeBridge({
    chat(messages) {
      seenMessages = messages;
      return Promise.resolve('hello from AI');
    }
  });
  t2.bridge.handle(t2.ev('chat', 'c1', { messages: [{ role: 'user', content: 'hi' }] }));
  await tick();
  const r1 = t2.last('chat.result');
  ok('chat 成功回內容', r1 && r1.payload.ok && r1.payload.content === 'hello from AI', JSON.stringify(r1 && r1.payload));
  ok('chat 訊息有傳給 callback', Array.isArray(seenMessages) && seenMessages[0].content === 'hi');

  const t3 = makeBridge({
    chat() { return Promise.reject(new Error('boom')); },
    friendlyError(e) { return 'friendly: ' + e.message; }
  });
  t3.bridge.handle(t3.ev('chat', 'c2', { messages: 'hi' }));
  await tick();
  const r2 = t3.last('chat.result');
  ok('chat 失敗回 friendlyError', r2 && r2.payload.ok === false && r2.payload.error === 'friendly: boom', JSON.stringify(r2 && r2.payload));

  const t4 = makeBridge({ chat() { return Promise.resolve('nope'); } });
  t4.bridge.handle(t4.ev('chat', 'c3', { messages: 'x'.repeat(70000) }));
  await tick();
  const r3 = t4.last('chat.result');
  ok('過長訊息直接拒絕', r3 && r3.payload.ok === false && r3.payload.code === 'bad_messages');

  /* 3b. 結構化 API 錯誤（給全域卡片 / 遊戲詳情用） */
  const t3b = makeBridge({
    chat() { return Promise.reject(new Error('bad')); },
    describeError() {
      return {
        message: '请求格式错误：送出的请求参数不被 API 接受。',
        apiError: {
          key: 'bad_request', status: 400, code: 'invalid_request', type: 'invalid_request_error',
          detail: 'Request Error', endpoint: 'https://example.test/v1', apiLabel: 'Main'
        },
        notified: true
      };
    }
  });
  t3b.bridge.handle(t3b.ev('chat', 'c4', { messages: 'hi' }));
  await tick();
  const r4 = t3b.last('chat.result');
  ok('錯誤帶結構化 apiError', !!(r4 && r4.payload.apiError && r4.payload.apiError.status === 400), JSON.stringify(r4 && r4.payload));
  ok('apiError 保留 raw detail', r4 && r4.payload.apiError.detail === 'Request Error');
  ok('錯誤帶 notified 旗標', r4 && r4.payload.notified === true);
  ok('error 仍是 friendly 文字', r4 && /请求格式错误/.test(r4.payload.error), r4 && r4.payload.error);

  /* 4. 並發上限 2 */
  let started = 0;
  const resolvers = [];
  const t5 = makeBridge({
    chat() {
      started++;
      return new Promise((resolve) => resolvers.push(resolve));
    }
  });
  for (let i = 0; i < 6; i++) t5.bridge.handle(t5.ev('chat', 'j' + i, { messages: 'q' + i }));
  await tick();
  ok('同時只啟動 2 個 AI 請求', started === 2, String(started));
  for (let i = 0; i < 4; i++) {
    resolvers.shift()('ok');
    await tick();
  }
  ok('完成後補上剩餘請求', started === 6, String(started));
  resolvers.forEach((r) => r('c'));
  await tick();
  ok('pending 清空', t5.bridge.pendingCount() === 0, String(t5.bridge.pendingCount()));
  ok('6 個結果都回傳', t5.frame.posted.filter((m) => m.type === 'chat.result').length === 6);

  /* 5. abort */
  const t6 = makeBridge({ chat() { return new Promise(() => {}); } });
  t6.bridge.handle(t6.ev('chat', 'a1', { messages: 'hi' }));
  await tick();
  t6.bridge.handle(t6.ev('chat.abort', 'x', { targetId: 'a1' }));
  const ab = t6.last('chat.result');
  ok('abort 立即回錯誤', ab && ab.payload.ok === false && ab.payload.error === 'ABORTED', JSON.stringify(ab && ab.payload));

  /* 6. storage / context / toast / busy / close */
  const store = {
    _d: {},
    get(k) { return this._d[k] == null ? null : this._d[k]; },
    set(k, v) { this._d[k] = v; },
    remove(k) { delete this._d[k]; },
    keys() { return Object.keys(this._d); }
  };
  let toasts = 0;
  let busy = null;
  let closed = false;
  let ctxCalls = 0;
  const t7 = makeBridge({
    storage: store,
    getContext() { ctxCalls++; return Promise.resolve({ character: { name: 'X' } }); },
    toast() { toasts++; },
    onBusy(v) { busy = v; },
    onClose() { closed = true; }
  });
  t7.bridge.handle(t7.ev('storage.set', 's1', { key: 'a', value: { n: 1 } }));
  t7.bridge.handle(t7.ev('storage.get', 's2', { key: 'a' }));
  const sg = t7.last('result');
  ok('storage 寫入', store._d.a && store._d.a.n === 1);
  ok('storage 讀取回傳值', sg && sg.payload.ok && sg.payload.value.n === 1);
  t7.bridge.handle(t7.ev('storage.keys', 's3'));
  ok('storage keys 回傳陣列', Array.isArray(t7.last('result').payload.keys));

  t7.bridge.handle(t7.ev('context.get', 'g1'));
  await tick();
  const cr = t7.last('result');
  ok('context.get 走回呼', ctxCalls === 1 && cr.payload.context.character.name === 'X');

  t7.bridge.handle(t7.ev('toast', null, { text: 'hi' }));
  ok('toast 有轉發', toasts === 1);
  t7.bridge.handle(t7.ev('busy', null, { busy: true }));
  ok('busy 有轉發', busy === true);
  t7.bridge.handle(t7.ev('close'));
  ok('close 有轉發', closed === true);

  /* 7. artifact 權限 */
  const t8 = makeBridge({ artifacts: { save() { return Promise.resolve({}); } }, canArtifacts: false });
  t8.bridge.handle(t8.ev('artifact.save', 'ar1', { name: 'x', html: 'y' }));
  const ar = t8.last('result');
  ok('未授權時 artifact 被拒', ar && ar.payload.ok === false && ar.payload.code === 'forbidden');

  /* 8. 語言廣播 / 封包上限 */
  const t9 = makeBridge({});
  t9.bridge.sendLang('zh', { a: 'b' });
  const lm = t9.last('lang');
  ok('語言廣播帶 dict', lm && lm.payload.lang === 'zh' && lm.payload.dict.a === 'b');

  const t10 = makeBridge({ chat() { return Promise.resolve('x'); } });
  t10.bridge.handle(t10.ev('chat', 'big', { messages: 'z'.repeat(250000) }));
  await tick();
  const big = t10.last('result') || t10.last('chat.result');
  ok('超大封包被拒', big && big.payload.ok === false && big.payload.code === 'too_large', JSON.stringify(big && big.payload && big.payload.code));

  console.log('\n--- 結果 ---');
  console.log('pass: ' + pass + ' / fail: ' + fail);
  if (fail) process.exit(1);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

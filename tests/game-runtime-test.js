// ========== tests/game-runtime-test.js ==========
// 遊戲 runtime：fetch shim（把直接打 /chat/completions 的請求導回宿主）
//
//   node tests/game-runtime-test.js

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

function tick() { return new Promise((r) => setTimeout(r, 0)); }

(async function run() {
  console.log('=== game-runtime-test ===');

  const posted = [];
  const listeners = {};

  const parent = {
    postMessage(msg) { posted.push(msg); }
  };

  const sandbox = {
    console: { log() {}, info() {}, warn() {}, error() {} },
    setTimeout,
    clearTimeout,
    Promise,
    Response,
    navigator: { language: 'zh-CN' },
    location: { href: 'https://app.test/index.html' },
    parent,
    __MIZU_BOOT__: {
      v: 1,
      gameId: 'runtime-test',
      sessionId: 's1',
      nonce: 'n1',
      lang: 'zh',
      locale: 'zh-CN',
      context: { character: { name: 'C' } },
      options: {},
      i18n: {},
      storage: {},
      limits: {}
    },
    document: {
      readyState: 'complete',
      documentElement: {},
      addEventListener() {},
      querySelectorAll() { return []; },
      createElement() { return { style: {}, textContent: '', innerHTML: '', appendChild() {}, setAttribute() {} }; },
      body: { appendChild() {} }
    },
    // 原始 fetch：非 chat/completions 的請求應該走這裡
    fetch(url) { return Promise.resolve('ORIGINAL:' + url); },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  const ctx = vm.createContext(sandbox);
  vm.runInContext(
    fs.readFileSync(path.join(ROOT, 'games', 'runtime', 'game-runtime.js'), 'utf8'),
    ctx,
    { filename: 'games/runtime/game-runtime.js' }
  );

  await tick(); // 等 start() 的 setTimeout

  function dispatchMessage(data) {
    (listeners.message || []).forEach((fn) => {
      try { fn({ data }); } catch (e) { console.error(e); }
    });
  }
  function lastPosted(type) {
    for (let i = posted.length - 1; i >= 0; i--) if (posted[i].type === type) return posted[i];
    return null;
  }

  ok('runtime 有 MizuHost', !!sandbox.MizuHost);
  ok('有 post ready', !!lastPosted('ready'), JSON.stringify(posted.map((p) => p.type)));
  ok('fetch shim 標記存在', sandbox.__MIZU_FETCH_SHIM__ === true);

  /* 1. 非 chat URL：走原始 fetch */
  const passthrough = await sandbox.fetch('https://example.test/other');
  ok('非 chat URL 不攔截', passthrough === 'ORIGINAL:https://example.test/other', String(passthrough));

  /* 2. chat/completions：導回 MizuHost.chat，並把 host 回覆包成 OpenAI 格式 */
  const fetchPromise = sandbox.fetch('https://api.example.test/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer sk-SHOULD-NOT-LEAK', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'test-model',
      temperature: 0.7,
      max_tokens: 128,
      messages: [{ role: 'user', content: 'hello' }]
    })
  });
  await tick();

  const chatReq = lastPosted('chat');
  ok('有攔截並轉發 chat', !!chatReq, JSON.stringify(posted.map((p) => p.type)));
  ok('轉發內容正確', chatReq && chatReq.payload.messages[0].content === 'hello');
  ok('max_tokens 轉成 maxTokens', chatReq && chatReq.payload.opts.maxTokens === 128);
  ok('沒有帶出 Authorization / key', JSON.stringify(chatReq).indexOf('sk-SHOULD-NOT-LEAK') < 0);

  dispatchMessage({
    __mizu: 1,
    nonce: 'n1',
    type: 'chat.result',
    id: chatReq.id,
    payload: { ok: true, content: 'AI reply' }
  });

  const resp = await fetchPromise;
  ok('回傳 Response', resp && typeof resp.json === 'function');
  const data = await resp.json();
  ok('回傳 OpenAI 格式', data.choices && data.choices[0].message.content === 'AI reply', JSON.stringify(data));
  ok('同時提供 choices[0].text', data.choices[0].text === 'AI reply');

  /* 3. 失敗：包成 502 JSON（遊戲可自行顯示） */
  const failPromise = sandbox.fetch('https://api.example.test/v1/chat/completions', {
    method: 'POST',
    body: JSON.stringify({ messages: [{ role: 'user', content: 'x' }] })
  });
  await tick();
  const chatReq2 = lastPosted('chat');
  dispatchMessage({
    __mizu: 1,
    nonce: 'n1',
    type: 'chat.result',
    id: chatReq2.id,
    payload: {
      ok: false,
      error: '请求格式错误：…',
      apiError: { key: 'bad_request', status: 400, detail: 'Request Error' },
      notified: true
    }
  });
  const failResp = await failPromise;
  ok('失敗回 502', failResp.status === 502, String(failResp.status));
  const failData = await failResp.json();
  ok('失敗帶 friendly 訊息', /请求格式错误/.test(failData.error.message), JSON.stringify(failData));

  /* 4. stream=true：直接回 400 提示 */
  const streamResp = await sandbox.fetch('https://api.example.test/v1/chat/completions', {
    method: 'POST',
    body: JSON.stringify({ stream: true, messages: [{ role: 'user', content: 'x' }] })
  });
  ok('stream 被拒', streamResp.status === 400, String(streamResp.status));
  const streamData = await streamResp.json();
  ok('stream 提示改用 MizuHost.chat', /MizuHost\.chat/.test(streamData.error.message), JSON.stringify(streamData));

  console.log('\n--- 結果 ---');
  console.log('pass: ' + pass + ' / fail: ' + fail);
  if (fail) process.exit(1);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

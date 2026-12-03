// ========== game-bridge.js ==========
// 父頁 <-> 遊戲 iframe 的 postMessage 路由（協定 v1）
//
// 設計原則：
//   1. 不直接碰 DOM：iframe 由外部以 frame() 提供，方便 node 測試用 mock。
//   2. 所有依賴（chat / storage / context / toast…）都由 createGameBridge 注入。
//   3. 只處理來源是本 iframe 且 nonce 相符的訊息。
//
// 用法（js/game.js）：
//   var bridge = createGameBridge({ nonce, gameId, frame: function(){...}, chat, storage, ... });
//   window.addEventListener('message', bridge.handle);

var GAME_BRIDGE_VERSION = 1;
var GAME_BRIDGE_MAX_PACKET = 200 * 1024;      // 單則訊息上限（字元）
var GAME_BRIDGE_MAX_CHAT_CHARS = 60000;       // 單次 chat 內容上限
var GAME_BRIDGE_MAX_MESSAGES = 40;            // 單次 chat 訊息數上限
var GAME_BRIDGE_MAX_CONCURRENT = 2;           // 同時進行的 AI 請求上限

function _gbCharCount(v) {
  if (v == null) return 0;
  return String(v).length;
}

function _gbNormalizeMessages(messages, maxChars) {
  var list = [];
  if (typeof messages === 'string') {
    list = [{ role: 'user', content: messages }];
  } else if (Array.isArray(messages)) {
    messages.forEach(function (m) {
      if (!m) return;
      if (typeof m === 'string') { list.push({ role: 'user', content: m }); return; }
      var role = (m.role === 'system' || m.role === 'assistant') ? m.role : 'user';
      var content = (m.content == null) ? '' : String(m.content);
      if (!content) return;
      list.push({ role: role, content: content });
    });
  }
  if (list.length > GAME_BRIDGE_MAX_MESSAGES) list = list.slice(list.length - GAME_BRIDGE_MAX_MESSAGES);
  var total = 0;
  for (var i = 0; i < list.length; i++) total += _gbCharCount(list[i].content);
  if (total > maxChars) throw new Error('CHAT_TOO_LONG');
  return list;
}

function createGameBridge(opts) {
  opts = opts || {};

  var nonce = opts.nonce || '';
  var gameId = opts.gameId || '';
  var getFrame = (typeof opts.frame === 'function') ? opts.frame : function () { return opts.frame; };

  var inflight = 0;
  var queue = [];
  var jobs = {};              // id -> { id, cancelled, settled }
  var disposed = false;
  var stats = { sent: 0, received: 0, chatOk: 0, chatFail: 0 };

  function frame() {
    try { return getFrame(); } catch (e) { return null; }
  }

  function post(type, payload, id) {
    if (disposed) return false;
    var f = frame();
    if (!f || !f.contentWindow) return false;
    try {
      f.contentWindow.postMessage({
        __mizu: GAME_BRIDGE_VERSION,
        nonce: nonce,
        type: type,
        id: id || null,
        payload: payload || {}
      }, '*');
      stats.sent++;
      return true;
    } catch (e) {
      console.warn('[game-bridge] postMessage 失敗:', e);
      return false;
    }
  }

  function sendLang(lang, dict) {
    return post('lang', { lang: lang, dict: dict || {} });
  }

  function sendContext(context) {
    return post('context', { context: context || {} });
  }

  function replyOk(id, extra) {
    post('result', Object.assign({ ok: true }, extra || {}), id);
  }

  function replyErr(id, message, code) {
    post('result', { ok: false, error: String(message || ''), code: code || '' }, id);
  }

  function replyChatErr(id, message, code) {
    post('chat.result', { ok: false, error: String(message || ''), code: code || '' }, id);
  }

  function settleJob(job, ok, payload) {
    if (job.settled) return;
    job.settled = true;
    delete jobs[job.id];
    if (ok) {
      stats.chatOk++;
      post('chat.result', { ok: true, content: String(payload == null ? '' : payload) }, job.id);
    } else {
      stats.chatFail++;
      var desc = (payload && typeof payload === 'object') ? payload : { message: String(payload || '') };
      post('chat.result', {
        ok: false,
        error: String(desc.message != null ? desc.message : (desc.error || '')),
        apiError: desc.apiError || null,
        notified: !!desc.notified
      }, job.id);
    }
  }

  function dequeue() {
    if (disposed) return;
    while (inflight < GAME_BRIDGE_MAX_CONCURRENT && queue.length) {
      var job = queue.shift();
      if (!job || job.cancelled) continue;
      inflight++;
      (function (job) {
        Promise.resolve()
          .then(function () { return opts.chat(job.messages, job.opts); })
          .then(function (content) {
            inflight--;
            settleJob(job, true, content);
            dequeue();
          })
          .catch(function (e) {
            inflight--;
            var desc;
            if (typeof opts.describeError === 'function') {
              desc = opts.describeError(e);
            } else if (typeof opts.friendlyError === 'function') {
              desc = { message: opts.friendlyError(e) };
            } else {
              desc = { message: (e && e.message) || 'Error' };
            }
            settleJob(job, false, desc);
            dequeue();
          });
      })(job);
    }
  }

  function handleChat(id, payload) {
    var messages;
    try {
      messages = _gbNormalizeMessages(payload && payload.messages, GAME_BRIDGE_MAX_CHAT_CHARS);
    } catch (e) {
      replyChatErr(id, (e && e.message) || 'BAD_MESSAGES', 'bad_messages');
      return true;
    }
    if (!messages.length) { replyChatErr(id, 'EMPTY_MESSAGES', 'bad_messages'); return true; }

    var chatOpts = (payload && payload.opts && typeof payload.opts === 'object') ? payload.opts : {};
    var job = {
      id: id,
      messages: messages,
      opts: {
        temperature: (typeof chatOpts.temperature === 'number') ? chatOpts.temperature : undefined,
        maxTokens: (typeof chatOpts.maxTokens === 'number') ? chatOpts.maxTokens : undefined,
        json: !!chatOpts.json
      },
      cancelled: false,
      settled: false
    };
    jobs[id] = job;
    queue.push(job);
    dequeue();
    return true;
  }

  function handleStorage(id, type, payload) {
    var storage = opts.storage;
    if (!storage) { replyErr(id, 'STORAGE_UNAVAILABLE', 'no_storage'); return true; }
    var key = payload && payload.key;
    try {
      if (type === 'storage.get') {
        replyOk(id, { value: storage.get(key) });
      } else if (type === 'storage.set') {
        storage.set(key, payload ? payload.value : null);
        replyOk(id, { saved: true });
      } else if (type === 'storage.remove') {
        storage.remove(key);
        replyOk(id, { removed: true });
      } else {
        replyOk(id, { keys: storage.keys() });
      }
    } catch (e) {
      replyErr(id, (e && e.message) || 'STORAGE_ERROR', 'storage_error');
    }
    return true;
  }

  function handleArtifact(id, type, payload) {
    var art = opts.artifacts;
    if (!art || !opts.canArtifacts) { replyErr(id, 'FORBIDDEN', 'forbidden'); return true; }
    Promise.resolve()
      .then(function () {
        if (type === 'artifact.save') return art.save(payload && payload.name, payload && payload.html);
        if (type === 'artifact.load') return art.load(payload && payload.key);
        if (type === 'artifact.remove') return art.remove(payload && payload.key);
        return art.list();
      })
      .then(function (v) {
        if (type === 'artifact.list') replyOk(id, { list: v || [] });
        else if (type === 'artifact.load') replyOk(id, { html: v == null ? '' : v });
        else replyOk(id, { value: v || null });
      })
      .catch(function (e) { replyErr(id, (e && e.message) || 'ARTIFACT_ERROR', 'artifact_error'); });
    return true;
  }

  function handle(event) {
    if (disposed || !event) return false;
    var f = frame();
    if (!f || !f.contentWindow || event.source !== f.contentWindow) return false;

    var d = event.data;
    if (!d || typeof d !== 'object') return false;
    if (d.__mizu !== GAME_BRIDGE_VERSION) return false;
    if (!nonce || d.nonce !== nonce) return false;

    var type = d.type;
    var id = d.id || null;
    var payload = (d.payload && typeof d.payload === 'object') ? d.payload : {};
    stats.received++;

    // 粗略封包上限（避免遊戲端一次塞爆）
    try {
      if (JSON.stringify(d).length > GAME_BRIDGE_MAX_PACKET) {
        replyErr(id, 'PACKET_TOO_LARGE', 'too_large');
        return true;
      }
    } catch (e) { /* ignore */ }

    switch (type) {
      case 'ready':
        if (typeof opts.onReady === 'function') { try { opts.onReady(payload); } catch (e) {} }
        return true;

      case 'chat':
        return handleChat(id, payload);

      case 'chat.abort':
        var target = payload.targetId || payload.id;
        if (target && jobs[target]) {
          jobs[target].cancelled = true;
          settleJob(jobs[target], false, 'ABORTED');
        }
        return true;

      case 'context.get':
        Promise.resolve()
          .then(function () { return opts.getContext ? opts.getContext() : null; })
          .then(function (ctx) { replyOk(id, { context: ctx || {} }); })
          .catch(function (e) { replyErr(id, (e && e.message) || 'CONTEXT_ERROR', 'context_error'); });
        return true;

      case 'storage.get':
      case 'storage.set':
      case 'storage.remove':
      case 'storage.keys':
        return handleStorage(id, type, payload);

      case 'artifact.save':
      case 'artifact.load':
      case 'artifact.list':
      case 'artifact.remove':
        return handleArtifact(id, type, payload);

      case 'toast':
        if (typeof opts.toast === 'function') {
          try { opts.toast(String(payload.text == null ? '' : payload.text).slice(0, 200)); } catch (e) {}
        }
        return true;

      case 'busy':
        if (typeof opts.onBusy === 'function') { try { opts.onBusy(!!payload.busy); } catch (e) {} }
        return true;

      case 'error':
        try { console.error('[game] ' + gameId + ' error:', payload.message || '', payload.stack || ''); } catch (e) {}
        if (typeof opts.onError === 'function') { try { opts.onError(payload); } catch (e) {} }
        return true;

      case 'close':
        if (typeof opts.onClose === 'function') { try { opts.onClose('child'); } catch (e) {} }
        return true;

      default:
        return false;
    }
  }

  function dispose() {
    disposed = true;
    queue = [];
    jobs = {};
    inflight = 0;
  }

  return {
    handle: handle,
    post: post,
    sendLang: sendLang,
    sendContext: sendContext,
    dispose: dispose,
    stats: function () { return Object.assign({}, stats); },
    pendingCount: function () { return queue.length + inflight; }
  };
}

window.GAME_BRIDGE_VERSION = GAME_BRIDGE_VERSION;
window.GAME_BRIDGE_MAX_CHAT_CHARS = GAME_BRIDGE_MAX_CHAT_CHARS;
window.GAME_BRIDGE_MAX_CONCURRENT = GAME_BRIDGE_MAX_CONCURRENT;
window.createGameBridge = createGameBridge;
window._gbNormalizeMessages = _gbNormalizeMessages;

console.log('[game-bridge.js] loaded');

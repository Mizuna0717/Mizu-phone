// ========== games/runtime/game-runtime.js ==========
// 注入到 sandbox iframe 的最前面（父頁以 inline script 方式塞入）。
// 提供：
//   MizuHost        —— 遊戲用的唯一 API（chat / storage / context / i18n / toast / close…）
//   localStorage    —— 以 boot.storage 為快照的寫穿 shim（sandbox 內真的 localStorage 不可用）
//   data-i18n 套用  —— 與 App 的 applyLang 相同語意
//
// 注意：本檔會被父頁以 <script> 內嵌，請勿包含任何 script 關閉標籤字面量。

(function () {
  'use strict';

  if (window.__MIZU_RUNTIME__) return;
  window.__MIZU_RUNTIME__ = true;

  var boot = window.__MIZU_BOOT__ || null;
  var embedded = !!boot;
  if (!boot) {
    // 直接開啟檔案（開發 / 預覽）：給一個最小 boot，避免整頁爆掉
    boot = {
      v: 0, gameId: 'standalone', sessionId: '', nonce: '',
      lang: (navigator.language || 'en').indexOf('zh') === 0 ? 'zh' : 'en',
      locale: navigator.language || 'en-US',
      context: null, options: {}, i18n: {}, storage: {}, limits: {},
      standalone: true
    };
  }

  var nonce = boot.nonce || '';
  var gameId = boot.gameId || 'game';
  var lang = boot.lang || 'en';
  var dict = boot.i18n || {};
  var parentWin = window.parent;
  var reqSeq = 0;
  var pending = {};
  var langHandlers = [];

  function post(type, payload, id) {
    try {
      parentWin.postMessage({
        __mizu: 1, nonce: nonce, type: type, id: id || null, payload: payload || {}
      }, '*');
    } catch (e) { /* ignore */ }
  }

  function request(type, payload, timeoutMs, kind) {
    var id = (kind === 'chat' ? 'c' : 'r') + (++reqSeq);
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        delete pending[id];
        reject(new Error('TIMEOUT'));
      }, timeoutMs || 120000);
      pending[id] = { resolve: resolve, reject: reject, timer: timer };
      post(type, payload, id);
    });
  }

  function settle(id, ok, payload) {
    var p = pending[id];
    if (!p) return false;
    clearTimeout(p.timer);
    delete pending[id];
    if (ok) {
      p.resolve(payload);
    } else {
      var err = new Error((payload && payload.error) || 'ERROR');
      if (payload && payload.apiError) err.apiError = payload.apiError;
      err.notified = !!(payload && payload.notified);
      p.reject(err);
    }
    return true;
  }

  window.addEventListener('message', function (ev) {
    var d = ev.data;
    if (!d || d.__mizu !== 1) return;
    if (nonce && d.nonce !== nonce) return;
    var payload = d.payload || {};

    if (d.type === 'result') {
      settle(d.id, !!payload.ok, payload);
      return;
    }
    if (d.type === 'chat.result') {
      settle(d.id, !!payload.ok, payload);
      return;
    }
    if (d.type === 'lang') {
      lang = payload.lang || lang;
      dict = payload.dict || dict;
      try { applyI18n(); } catch (e) {}
      langHandlers.forEach(function (fn) { try { fn(lang, dict); } catch (e) {} });
      return;
    }
    if (d.type === 'context') {
      // 舊格式（無 id）：只快取
      try { boot.context = payload.context || boot.context; } catch (e) {}
    }
    if (d.type === 'host.close') {
      try { window.dispatchEvent(new CustomEvent('mizu:close')); } catch (e) {}
    }
  });

  /* ── i18n ── */

  function tf(key, vars) {
    var s = (dict && dict[key] != null) ? dict[key] : (key == null ? '' : String(key));
    if (!vars) return String(s);
    return String(s).replace(/\{(\w+)\}/g, function (_, name) {
      return vars[name] != null ? String(vars[name]) : '{' + name + '}';
    });
  }

  function applyI18n(root) {
    var scope = root || document;
    if (!scope || !scope.querySelectorAll) return;
    try {
      scope.querySelectorAll('[data-i18n]').forEach(function (el) {
        el.textContent = tf(el.getAttribute('data-i18n'));
      });
      scope.querySelectorAll('[data-i18n-placeholder]').forEach(function (el) {
        el.setAttribute('placeholder', tf(el.getAttribute('data-i18n-placeholder')));
      });
      scope.querySelectorAll('[data-i18n-title]').forEach(function (el) {
        el.setAttribute('title', tf(el.getAttribute('data-i18n-title')));
      });
      scope.querySelectorAll('[data-i18n-aria-label]').forEach(function (el) {
        el.setAttribute('aria-label', tf(el.getAttribute('data-i18n-aria-label')));
      });
      scope.querySelectorAll('[data-i18n-value]').forEach(function (el) {
        el.setAttribute('value', tf(el.getAttribute('data-i18n-value')));
      });
    } catch (e) { /* ignore */ }
    try { document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'; } catch (e) {}
  }

  /* ── storage shim（sandbox 內沒有真的 localStorage） ── */

  var storageData = {};
  var dirty = {};
  var flushTimer = null;

  try {
    var seed = boot.storage || {};
    Object.keys(seed).forEach(function (k) { storageData[k] = seed[k]; });
  } catch (e) {}

  function flushNow() {
    clearTimeout(flushTimer);
    flushTimer = null;
    Object.keys(dirty).forEach(function (k) {
      var removed = dirty[k] === 'remove';
      if (removed) delete storageData[k];
      var p = request(removed ? 'storage.remove' : 'storage.set',
        { key: k, value: removed ? null : storageData[k] }, 15000, 'storage');
      p.catch(function () { /* 上限 / 離線：靜默，遊戲仍可用記憶體版 */ });
    });
    dirty = {};
  }

  function queueFlush(key, removed) {
    dirty[key] = removed ? 'remove' : 'set';
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flushNow, 300);
  }

  function makeStorage() {
    return {
      getItem: function (k) {
        k = String(k);
        return Object.prototype.hasOwnProperty.call(storageData, k) ? storageData[k] : null;
      },
      setItem: function (k, v) {
        k = String(k);
        storageData[k] = String(v);
        queueFlush(k, false);
      },
      removeItem: function (k) {
        k = String(k);
        delete storageData[k];
        queueFlush(k, true);
      },
      clear: function () {
        Object.keys(storageData).forEach(function (k) { queueFlush(k, true); });
        storageData = {};
      },
      key: function (i) {
        var keys = Object.keys(storageData);
        return keys[i] || null;
      },
      get length() { return Object.keys(storageData).length; }
    };
  }

  var storageShim = makeStorage();
  try {
    Object.defineProperty(window, 'localStorage', { configurable: true, get: function () { return storageShim; } });
  } catch (e) {
    try { window.localStorage = storageShim; } catch (e2) {}
  }
  window.__MIZU_STORAGE__ = storageShim;

  window.addEventListener('pagehide', function () { try { flushNow(); } catch (e) {} });
  window.addEventListener('beforeunload', function () { try { flushNow(); } catch (e) {} });

  /* ── 錯誤回報 ── */

  function reportError(err) {
    var message = (err && (err.message || err.reason && err.reason.message)) || String(err || '');
    var stack = (err && err.stack) ? String(err.stack).slice(0, 4000) : '';
    post('error', { message: String(message).slice(0, 1000), stack: stack });
  }

  window.addEventListener('error', function (ev) {
    reportError(ev && (ev.error || ev.message));
  });
  window.addEventListener('unhandledrejection', function (ev) {
    reportError(ev && ev.reason);
  });

  /* ── 自繪 confirm（sandbox 內的 alert/confirm 體驗很差） ── */

  function modalConfirm(options) {
    options = options || {};
    return new Promise(function (resolve) {
      var overlay = document.createElement('div');
      overlay.className = 'mz-modal-overlay';
      overlay.innerHTML =
        '<div class="mz-modal" role="dialog" aria-modal="true">' +
          '<div class="mz-modal-title">' + escapeText(options.title || tf('gameConfirm')) + '</div>' +
          '<div class="mz-modal-text">' + escapeText(options.text || '') + '</div>' +
          '<div class="mz-modal-actions">' +
            '<button type="button" class="mz-btn mz-btn-ghost" data-act="cancel">' + escapeText(options.cancel || tf('gameCancel')) + '</button>' +
            '<button type="button" class="mz-btn mz-btn-primary" data-act="ok">' + escapeText(options.ok || tf('gameConfirm')) + '</button>' +
          '</div>' +
        '</div>';
      function done(v) {
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
        resolve(v);
      }
      overlay.addEventListener('click', function (e) {
        var t = e.target;
        if (t === overlay) return done(false);
        var act = t && t.getAttribute ? t.getAttribute('data-act') : '';
        if (act) done(act === 'ok');
      });
      document.body.appendChild(overlay);
      setTimeout(function () {
        var ok = overlay.querySelector('[data-act="ok"]');
        if (ok) { try { ok.focus({ preventScroll: true }); } catch (e) {} }
      }, 10);
    });
  }

  function escapeText(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ── chat ── */

  function chat(messages, opts) {
    if (boot.standalone) {
      return Promise.reject(new Error('Standalone preview — AI is only available inside the app.'));
    }
    var o = opts && typeof opts === 'object' ? opts : {};
    var payload = {
      messages: messages,
      opts: {
        temperature: (typeof o.temperature === 'number') ? o.temperature : undefined,
        maxTokens: (typeof o.maxTokens === 'number') ? o.maxTokens : undefined,
        json: !!o.json
      }
    };
    return request('chat', payload, 150000, 'chat').then(function (res) {
      return String(res.content == null ? '' : res.content);
    });
  }

  function parseLooseJson(text) {
    var s = String(text == null ? '' : text).trim();
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
    try { return JSON.parse(s); } catch (e) {}
    var i = s.indexOf('{');
    var j = s.lastIndexOf('}');
    if (i >= 0 && j > i) {
      try { return JSON.parse(s.slice(i, j + 1)); } catch (e) {}
    }
    var a = s.indexOf('[');
    var b = s.lastIndexOf(']');
    if (a >= 0 && b > a) {
      try { return JSON.parse(s.slice(a, b + 1)); } catch (e) {}
    }
    return null;
  }

  function chatJSON(messages, opts) {
    var o = Object.assign({}, opts || {}, { json: true });
    return chat(messages, o).then(function (text) {
      var v = parseLooseJson(text);
      if (v != null) return v;
      var retry = Array.isArray(messages)
        ? messages.slice()
        : [{ role: 'user', content: String(messages == null ? '' : messages) }];
      retry.push({ role: 'user', content: 'Return ONLY valid JSON. No prose, no code fences.' });
      return chat(retry, o).then(function (text2) {
        var v2 = parseLooseJson(text2);
        if (v2 == null) throw new Error('BAD_JSON');
        return v2;
      });
    });
  }

  /* ── 對外 API ── */

  var MizuHost = {
    boot: boot,
    embedded: embedded,
    gameId: gameId,
    lang: function () { return lang; },
    dict: function () { return dict; },
    t: tf,
    applyI18n: applyI18n,
    onLangChange: function (fn) {
      if (typeof fn === 'function') langHandlers.push(fn);
    },
    chat: chat,
    chatJSON: chatJSON,
    getContext: function () {
      return request('context.get', {}, 20000, 'ctx').then(function (res) {
        return (res && res.context) || {};
      });
    },
    save: function (key, value) {
      storageData[String(key)] = value;
      queueFlush(String(key), false);
      return Promise.resolve(true);
    },
    load: function (key) {
      var k = String(key);
      return Promise.resolve(Object.prototype.hasOwnProperty.call(storageData, k) ? storageData[k] : null);
    },
    remove: function (key) {
      queueFlush(String(key), true);
      return Promise.resolve(true);
    },
    keys: function () { return Object.keys(storageData); },
    artifact: {
      save: function (name, html) {
        return request('artifact.save', { name: String(name || 'untitled'), html: String(html || '') }, 45000, 'art')
          .then(function (res) { return (res && res.value) || { key: '' }; });
      },
      load: function (key) {
        return request('artifact.load', { key: String(key || '') }, 45000, 'art')
          .then(function (res) { return String((res && res.html) || ''); });
      },
      list: function () {
        return request('artifact.list', {}, 30000, 'art')
          .then(function (res) { return (res && res.list) || []; });
      },
      remove: function (key) {
        return request('artifact.remove', { key: String(key || '') }, 30000, 'art')
          .then(function () { return true; });
      }
    },
    toast: function (text) { post('toast', { text: String(text == null ? '' : text) }); },
    busy: function (on) { post('busy', { busy: !!on }); },
    confirm: modalConfirm,
    close: function () { try { flushNow(); } catch (e) {} post('close', {}); },
    reportError: reportError,
    isStandalone: function () { return !!boot.standalone; }
  };

  try {
    Object.freeze(MizuHost);
  } catch (e) {}
  window.MizuHost = MizuHost;

  /* ── fetch shim：把遊戲內直接打 /chat/completions 的請求導回宿主 ──
     目的：舊式／生成頁面常常自己寫 fetch + 假 key，會繞過宿主、拿到上游原始錯誤，
     也永遠不會觸發 App 的 API 錯誤卡片。這裡把它們導回 MizuHost.chat。 */

  function _mizuJsonResponse(obj, status) {
    try {
      return new Response(JSON.stringify(obj), {
        status: status || 200,
        headers: { 'Content-Type': 'application/json' }
      });
    } catch (e) {
      return null;
    }
  }

  function _isChatCompletionsUrl(url) {
    var u = String(url || '');
    return /\/chat\/completions(\?|$)/i.test(u) || /\/completions(\?|$)/i.test(u);
  }

  function _installFetchShim() {
    if (typeof window.fetch !== 'function') return;
    var orig = window.fetch.bind(window);
    window.fetch = function (input, init) {
      var url = '';
      try {
        url = (typeof input === 'string') ? input : ((input && input.url) || '');
      } catch (e) { url = ''; }

      if (!_isChatCompletionsUrl(url)) return orig(input, init);

      var body = null;
      try {
        if (init && typeof init.body === 'string') body = JSON.parse(init.body);
      } catch (e) { body = null; }
      if (!body || !Array.isArray(body.messages)) return orig(input, init);

      if (body.stream) {
        var streamErr = _mizuJsonResponse({
          error: {
            message: 'Streaming is not supported here. Use window.MizuHost.chat().',
            type: 'stream_unsupported'
          }
        }, 400);
        if (streamErr) return Promise.resolve(streamErr);
        return Promise.reject(new Error('Streaming is not supported here. Use window.MizuHost.chat().'));
      }

      var maxTokens = (typeof body.max_tokens === 'number') ? body.max_tokens
        : ((typeof body.max_completion_tokens === 'number') ? body.max_completion_tokens : undefined);
      var opts = {
        temperature: (typeof body.temperature === 'number') ? body.temperature : undefined,
        maxTokens: maxTokens
      };

      try { console.info('[game-fetch] intercepted chat request → MizuHost.chat'); } catch (e) {}

      return chat(body.messages, opts).then(function (text) {
        var out = _mizuJsonResponse({
          id: 'mizu-' + Date.now(),
          object: 'chat.completion',
          created: Math.floor(Date.now() / 1000),
          model: body.model || 'mizu',
          choices: [{
            index: 0,
            message: { role: 'assistant', content: String(text == null ? '' : text) },
            text: String(text == null ? '' : text),
            finish_reason: 'stop'
          }],
          usage: {}
        }, 200);
        if (out) return out;
        return new Response(String(text == null ? '' : text), {
          status: 200,
          headers: { 'Content-Type': 'text/plain' }
        });
      }).catch(function (e) {
        var errOut = _mizuJsonResponse({
          error: {
            message: (e && e.message) || 'AI_ERROR',
            type: (e && e.apiError && e.apiError.key) || 'error'
          }
        }, 502);
        if (errOut) return errOut;
        throw e;
      });
    };
    window.__MIZU_FETCH_SHIM__ = true;
  }

  _installFetchShim();

  /* ── 開機 ── */

  function start() {
    try { applyI18n(); } catch (e) {}
    if (!embedded) {
      try {
        var bar = document.createElement('div');
        bar.className = 'mz-standalone-note';
        bar.textContent = 'Standalone preview — open this game inside the Game app to use AI and your data.';
        document.body.appendChild(bar);
      } catch (e) {}
      return;
    }
    post('ready', { gameId: gameId });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(start, 0); });
  } else {
    setTimeout(start, 0);
  }

  console.log('[game-runtime] ready |', gameId, '| lang:', lang, '| embedded:', embedded);
})();

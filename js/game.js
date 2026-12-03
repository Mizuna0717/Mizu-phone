// ========== game.js ==========
// Game Hub：目錄、設定面板、啟動器、context 組裝、iframe 橋接
// 依賴：config.js / state.js / utils.js / i18n.js / ui.js / prompt.js / api.js
//      game-catalog.js / game-bridge.js
//
// 遊戲本體放在 games/*.html（單檔自包含），以 sandbox iframe + srcdoc 執行；
// 遊戲需要的世界書／角色／面具／API 全部由這裡組裝成 boot payload 注入。

var GAME_CONTEXT_LIMITS = { worldbook: 8000, character: 4000, user: 4000 };
var GAME_MASK_NONE = '__none__';

var _gh = {
  listenerBound: false,
  observerBound: false,
  filter: 'all',
  setup: null,              // { gameId, game, preset, draft }
  activeGame: null,
  frame: null,
  bridge: null,
  nonce: '',
  apiVia: '',
  readyTimer: null,
  textCache: {},
  htmlByGame: {},
  saveTimer: null,
  confirmAction: null,
  lastFocused: null
};

/* ──────────────────────────────
   小工具
   ────────────────────────────── */

function _ghSafeParse(raw) {
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

function _ghClip(text, max) {
  var s = String(text == null ? '' : text);
  if (s.length <= max) return s;
  return s.slice(0, max) + '\n…[truncated]';
}

function _ghStamp() {
  try { return (window && window.__MIZU_BUILD) ? String(window.__MIZU_BUILD) : ''; }
  catch (e) { return ''; }
}

function _ghStampedUrl(url) {
  var b = _ghStamp();
  if (!b) return url;
  return url + (url.indexOf('?') >= 0 ? '&' : '?') + 'v=' + encodeURIComponent(b);
}

function fetchGameText(url) {
  var full = _ghStampedUrl(url);
  if (Object.prototype.hasOwnProperty.call(_gh.textCache, full)) {
    return Promise.resolve(_gh.textCache[full]);
  }
  return fetch(full, { cache: 'force-cache' }).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status + ' · ' + url);
    return r.text();
  }).then(function (txt) {
    _gh.textCache[full] = txt;
    return txt;
  });
}

/* ──────────────────────────────
   state.gameHub：偏好 / 存檔
   ────────────────────────────── */

function ensureGameHub() {
  if (!state.gameHub || typeof state.gameHub !== 'object' || Array.isArray(state.gameHub)) {
    state.gameHub = { v: 1, lastGameId: null, presets: {}, games: {} };
  }
  var hub = state.gameHub;
  if (hub.v == null) hub.v = 1;
  if (!hub.presets || typeof hub.presets !== 'object' || Array.isArray(hub.presets)) hub.presets = {};
  if (!hub.games || typeof hub.games !== 'object' || Array.isArray(hub.games)) hub.games = {};
  return hub;
}

function gameBucket(gameId) {
  var hub = ensureGameHub();
  if (!hub.games[gameId] || typeof hub.games[gameId] !== 'object' || Array.isArray(hub.games[gameId])) {
    hub.games[gameId] = { kv: {}, history: [], lastPlayedAt: 0, playCount: 0, legacyMigrated: false };
  }
  var b = hub.games[gameId];
  if (!b.kv || typeof b.kv !== 'object' || Array.isArray(b.kv)) b.kv = {};
  if (!Array.isArray(b.history)) b.history = [];
  return b;
}

function markGameHubDirty() {
  clearTimeout(_gh.saveTimer);
  _gh.saveTimer = setTimeout(function () {
    try { if (typeof saveState === 'function') saveState(); } catch (e) {}
  }, 800);
}

function getGamePreset(gameId) {
  var game = getGameById(gameId);
  if (!game) return null;
  var hub = ensureGameHub();
  var preset = hub.presets[gameId];
  var isNew = false;
  if (!preset || typeof preset !== 'object' || Array.isArray(preset)) {
    preset = { worldbookIds: [], characterId: null, maskId: null, apiId: null, options: {}, updatedAt: 0 };
    hub.presets[gameId] = preset;
    isNew = true;
  }
  if (isNew || !preset.updatedAt) {
    // 第一次開啟（或使用者從未動過）：跟隨「目前角色」與其世界書綁定
    if (!preset.characterId) {
      var cur = (state.currentCharId && (state.characters || []).some(function (c) { return c.id === state.currentCharId; }))
        ? state.currentCharId
        : ((state.characters || [])[0] && (state.characters || [])[0].id) || null;
      preset.characterId = cur;
    }
    if (!Array.isArray(preset.worldbookIds) || !preset.worldbookIds.length) {
      var ids = [];
      var ch = (state.characters || []).find(function (c) { return c.id === preset.characterId; }) || null;
      if (ch && Array.isArray(ch.worldbookIds)) ids = ch.worldbookIds.slice();
      (state.worldbooks || []).forEach(function (wb) {
        if (wb && wb.isGlobal && ids.indexOf(wb.id) < 0) ids.push(wb.id);
      });
      preset.worldbookIds = ids;
    }
  }
  preset.options = sanitizeGameOptions(game, preset.options);
  if (!Array.isArray(preset.worldbookIds)) preset.worldbookIds = [];
  if (typeof preset.characterId !== 'string') preset.characterId = null;
  if (typeof preset.maskId !== 'string' && preset.maskId !== null) preset.maskId = null;
  if (typeof preset.apiId !== 'string' && preset.apiId !== null) preset.apiId = null;
  return preset;
}

// 清掉 preset 內已不存在的 id；回傳是否有變更
function cleanGamePreset(preset) {
  if (!preset) return false;
  var changed = false;
  var charIds = {};
  (state.characters || []).forEach(function (c) { charIds[c.id] = true; });
  var wbIds = {};
  (state.worldbooks || []).forEach(function (w) { wbIds[w.id] = true; });
  var maskIds = {};
  (state.masks || []).forEach(function (m) { maskIds[m.id] = true; });
  var apiIds = {};
  (state.apis || []).forEach(function (a) { apiIds[a.id] = true; });

  if (preset.characterId && !charIds[preset.characterId]) { preset.characterId = null; changed = true; }
  if (preset.maskId && preset.maskId !== GAME_MASK_NONE && !maskIds[preset.maskId]) { preset.maskId = null; changed = true; }
  if (preset.apiId && !apiIds[preset.apiId]) { preset.apiId = null; changed = true; }
  var kept = [];
  (preset.worldbookIds || []).forEach(function (id) {
    if (wbIds[id]) kept.push(id); else changed = true;
  });
  preset.worldbookIds = kept;
  return changed;
}

// 遊戲端 storage（透過 bridge 呼叫）；每款遊戲、每個帳號獨立
function getGameStorage(gameId) {
  return {
    get: function (key) {
      if (!key) return null;
      var b = gameBucket(gameId);
      return Object.prototype.hasOwnProperty.call(b.kv, key) ? b.kv[key] : null;
    },
    set: function (key, value) {
      if (!key) throw new Error('BAD_KEY');
      var b = gameBucket(gameId);
      var next = {};
      Object.keys(b.kv).forEach(function (k) { next[k] = b.kv[k]; });
      next[key] = value;
      var size = 0;
      try { size = JSON.stringify(next).length; } catch (e) { throw new Error('BAD_VALUE'); }
      if (size > 32768) throw new Error('QUOTA_32KB');
      b.kv = next;
      markGameHubDirty();
      return true;
    },
    remove: function (key) {
      var b = gameBucket(gameId);
      delete b.kv[key];
      markGameHubDirty();
      return true;
    },
    keys: function () {
      return Object.keys(gameBucket(gameId).kv);
    }
  };
}

/* ──────────────────────────────
   API / 面具 / context
   ────────────────────────────── */

function _gameApiUsable(a) {
  return !!(a && a.url && a.model);
}

function resolveGameApiInfo(preset) {
  var apis = state.apis || [];
  if (preset && preset.apiId) {
    var picked = apis.find(function (a) { return a.id === preset.apiId; });
    if (_gameApiUsable(picked)) return { api: picked, via: 'preset' };
  }
  if (typeof getApiForLane === 'function') {
    try {
      var lane = getApiForLane('custom:game');
      if (_gameApiUsable(lane)) return { api: lane, via: 'lane' };
    } catch (e) {}
  }
  var active = apis.find(function (a) { return a.id === state.activeApiId; });
  if (_gameApiUsable(active)) return { api: active, via: 'main' };
  var any = apis.find(_gameApiUsable) || null;
  return { api: any, via: any ? 'fallback' : 'none' };
}

function resolveGameApi(preset) {
  return resolveGameApiInfo(preset).api;
}

function gameApiLooksNonChat(api) {
  if (!api) return false;
  var s = String(api.model || '') + ' ' + String(api.name || '');
  return /(embedding|embed-|whisper|tts|dall-?e|moderation|rerank|image|vision)/i.test(s);
}

function resolveGameMask(preset, ch) {
  var masks = state.masks || [];
  if (preset && preset.maskId === GAME_MASK_NONE) return null;
  if (preset && preset.maskId) {
    var picked = masks.find(function (m) { return m.id === preset.maskId; });
    if (picked) return picked;
  }
  if (typeof getCurrentUserMask === 'function') {
    try {
      var cur = getCurrentUserMask();
      if (cur) return cur;
    } catch (e) {}
  }
  if (ch) {
    var byChar = masks.find(function (m) { return (m.charIds || []).indexOf(ch.id) >= 0; });
    if (byChar) return byChar;
  }
  return null;
}

// 依「面板勾選清單」組裝世界書，不經過角色綁定過濾
// （buildWorldbookBlock 會用 ch.worldbookIds 過濾，手動勾選會失效）
function buildSelectedWorldbookText(wbs) {
  var lines = [];
  (wbs || []).forEach(function (raw) {
    if (!raw) return;
    var name = raw.name || '';
    var body = raw.content || raw.setting || raw.rules || raw.world_setting ||
               raw.world_rules || raw.desc || raw.description || '';
    var tag = raw.isGlobal ? '[Global]' : '[World]';
    lines.push('· ' + tag + ' ' + name + (body ? '：' + body : ''));
    var entries = Array.isArray(raw.entries) ? raw.entries : [];
    entries.forEach(function (e) {
      if (!e) return;
      var kw = e.keyword || e.key || e.name ||
               (Array.isArray(e.keywords) && e.keywords.length ? e.keywords[0] : '') || '';
      var ct = e.content || e.value || e.text || '';
      if (!kw && !ct) return;
      lines.push('  - ' + kw + (ct ? ': ' + ct : ''));
    });
  });
  if (!lines.length) return '';
  return '[World Setting]\n' + lines.join('\n');
}

function buildGameContext(preset) {
  preset = preset || {};
  var ch = null;
  if (preset.characterId) {
    ch = (state.characters || []).find(function (c) { return c.id === preset.characterId; }) || null;
  }
  var mask = resolveGameMask(preset, ch);

  var wbs = [];
  (preset.worldbookIds || []).forEach(function (id) {
    var wb = (state.worldbooks || []).find(function (w) { return w.id === id; });
    if (wb) wbs.push(wb);
  });
  var wbText = '';
  try {
    wbText = buildSelectedWorldbookText(wbs);
  } catch (e) { console.warn('[game] worldbook block failed:', e); }
  wbText = _ghClip(wbText, GAME_CONTEXT_LIMITS.worldbook);

  var charBlock = '';
  try {
    if (typeof buildCharacterPersonaBlock === 'function') charBlock = buildCharacterPersonaBlock(ch) || '';
  } catch (e) { console.warn('[game] character block failed:', e); }
  charBlock = _ghClip(charBlock, GAME_CONTEXT_LIMITS.character);

  var uName = (mask && mask.name) || (state.userProfile && state.userProfile.name) || 'User';
  var uPersona = (mask && (mask.persona || mask.description)) ||
                 (state.userProfile && (state.userProfile.persona || state.userProfile.personality)) || '';
  var uAvatar = (mask && mask.avatar) || (state.userProfile && state.userProfile.avatar) || null;

  var userBlock = '';
  if (mask) {
    userBlock = '[User Identity]\nUser Name: ' + uName + (uPersona ? '\n' + uPersona : '');
  } else {
    try {
      if (typeof buildUserPersonaBlock === 'function') userBlock = buildUserPersonaBlock(ch) || '';
    } catch (e) {}
    if (!userBlock) userBlock = '[User Identity]\nUser Name: ' + uName + (uPersona ? '\n' + uPersona : '');
  }
  userBlock = _ghClip(userBlock, GAME_CONTEXT_LIMITS.user);

  var api = resolveGameApi(preset);

  return {
    user: { name: uName, persona: uPersona, avatar: uAvatar, personaBlock: userBlock },
    character: ch ? {
      id: ch.id,
      name: ch.name || '',
      avatar: ch.avatar || null,
      personaBlock: charBlock
    } : null,
    mask: mask ? {
      id: mask.id,
      name: mask.name || '',
      persona: mask.persona || mask.description || '',
      avatar: mask.avatar || null
    } : null,
    worldbook: {
      ids: wbs.map(function (w) { return w.id; }),
      names: wbs.map(function (w) { return w.name || ''; }),
      text: wbText
    },
    api: api ? {
      id: api.id || '',
      name: api.name || '',
      model: api.model || '',
      temperature: (typeof api.temperature === 'number') ? api.temperature : undefined
    } : null
  };
}

function extractGameI18nKeys(html, extraKeys) {
  var set = {};
  var re = /data-i18n(?:-[a-z-]+)?\s*=\s*"([^"]+)"/gi;
  var m;
  while ((m = re.exec(String(html || '')))) {
    if (m[1]) set[m[1]] = true;
  }
  (extraKeys || []).forEach(function (k) { if (k) set[k] = true; });
  return Object.keys(set);
}

function buildGameI18nDict(game, html) {
  var keys = extractGameI18nKeys(html || '', (game && game.i18nKeys) || []);
  var dict = {};
  keys.forEach(function (k) {
    dict[k] = (typeof T === 'function') ? T(k) : k;
  });
  return dict;
}

function buildGameBoot(game, preset, sessionId, nonce) {
  var options = sanitizeGameOptions(game, preset && preset.options);
  var bucket = gameBucket(game.id);
  return {
    v: 1,
    gameId: game.id,
    sessionId: sessionId,
    nonce: nonce,
    lang: state.lang || 'en',
    locale: (typeof locale === 'function') ? locale() : 'en-US',
    context: buildGameContext(preset),
    options: options,
    i18n: buildGameI18nDict(game, _gh.htmlByGame[game.id] || ''),
    storage: JSON.parse(JSON.stringify(bucket.kv || {})),
    limits: {
      chatMaxChars: (typeof GAME_BRIDGE_MAX_CHAT_CHARS === 'number') ? GAME_BRIDGE_MAX_CHAT_CHARS : 60000,
      storageMaxBytes: 32768
    }
  };
}

function assembleGameDoc(html, runtime, theme, boot) {
  var safeBoot = JSON.stringify(boot || {})
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  var styleTag = '<style id="mizu-game-theme">' +
    String(theme || '').replace(/<\/style/gi, '<\\/style') + '</style>';
  var viewport = /<meta[^>]+name=["']viewport["']/i.test(String(html || ''))
    ? ''
    : '<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">';
  var prelude = viewport + styleTag +
    '<script>(function(){window.__MIZU_BOOT__=' + safeBoot + ';})();<\/script>' +
    '<script>' + String(runtime || '') + '<\/script>';
  var out = String(html || '');
  if (/<head[^>]*>/i.test(out)) {
    return out.replace(/<head[^>]*>/i, function (m) { return m + prelude; });
  }
  if (/<html[^>]*>/i.test(out)) {
    return out.replace(/<html[^>]*>/i, function (m) { return m + '<head>' + prelude + '</head>'; });
  }
  return '<!DOCTYPE html><html><head>' + prelude + '</head><body>' + out + '</body></html>';
}

/* ──────────────────────────────
   舊資料遷移（每款遊戲一次）
   ────────────────────────────── */

// 把舊生成器的頁面成品搬進 AI_DB（不含 API key），並回填 studio_history 清單
function _migrateStudioArtifacts(items, bucket) {
  if (!items || !items.length) return;
  if (!window.AI_DB || typeof window.AI_DB.saveMedia !== 'function') return;
  var acc = (typeof accountStore !== 'undefined' && accountStore && accountStore.currentAccountId) || 'anon';
  var meta = [];
  var chain = Promise.resolve();
  items.forEach(function (it, i) {
    var key = 'game-artifact::' + acc + '::html-studio::legacy-' + i + '-' + Date.now();
    chain = chain.then(function () {
      var blob = new Blob([it.html], { type: 'text/html' });
      return window.AI_DB.saveMedia(key, blob, { kind: 'game-artifact', name: it.name }).then(function () {
        meta.push({ key: key, name: it.name, ts: it.ts, chars: it.html.length });
      });
    }).catch(function (e) {
      console.warn('[game] legacy artifact migrate failed:', e);
    });
  });
  chain.then(function () {
    if (!meta.length) return;
    try {
      var prev = bucket.kv.studio_history;
      var list = Array.isArray(prev) ? prev : [];
      bucket.kv.studio_history = meta.concat(list).slice(0, 20);
      markGameHubDirty();
    } catch (e) {}
  });
}

function migrateLegacyForGame(game) {  var bucket = gameBucket(game.id);
  if (bucket.legacyMigrated) return bucket;
  var imported = false;
  try {
    if (game.id === 'couple-quiz') {
      var oldPreset = _ghSafeParse(localStorage.getItem('app_preset'));
      if (oldPreset && oldPreset.styleDesc) {
        bucket.kv.styleDesc = String(oldPreset.styleDesc).slice(0, 500);
        imported = true;
      }
      var custom = _ghSafeParse(localStorage.getItem('custom_question_bank'));
      if (Array.isArray(custom) && custom.length) {
        bucket.kv.customQuestions = custom.filter(function (q) { return typeof q === 'string' && q.trim(); }).slice(0, 200);
        imported = true;
      }
      var generated = _ghSafeParse(localStorage.getItem('preset3_questions'));
      if (Array.isArray(generated) && generated.length) {
        bucket.kv.generatedQuestions = generated.filter(function (q) { return typeof q === 'string' && q.trim(); }).slice(0, 200);
        imported = true;
      }
      var hist = _ghSafeParse(localStorage.getItem('quiz_history'));
      if (Array.isArray(hist) && hist.length) {
        hist.slice(-20).forEach(function (h) {
          if (!h) return;
          bucket.history.unshift({
            id: uid(),
            ts: h.timestamp || Date.now(),
            title: [h.partnerName, h.myName].filter(Boolean).join(' × '),
            summary: String(h.summary || '').slice(0, 2000)
            // 刻意不保留 apiKey / apiUrl / modelName
          });
        });
        bucket.history = bucket.history.slice(0, 20);
        imported = true;
      }
      ['app_preset', 'custom_question_bank', 'preset3_questions', 'quiz_history'].forEach(function (k) {
        try { localStorage.removeItem(k); } catch (e) {}
      });
    }
    if (game.id === 'html-studio') {
      // 舊版生成器：只遷移「頁面成品」，API 設定一律丟棄
      var hist = _ghSafeParse(localStorage.getItem('rp_history'));
      if (Array.isArray(hist) && hist.length) {
        var items = [];
        hist.slice(-5).reverse().forEach(function (h, i) {
          if (!h || !h.html) return;
          var html = String(h.html)
            // 移除舊版注入的 API 設定區塊（含 key）
            .replace(/<script>\s*\(function\(\)\s*\{[\s\S]*?__API_CONFIG__[\s\S]*?<\/script>/gi, '');
          if (!html) return;
          items.push({
            name: String(h.roleName || ('page-' + (i + 1))).slice(0, 40),
            html: html,
            ts: h.timestamp || Date.now()
          });
        });
        if (items.length) {
          imported = true;
          _migrateStudioArtifacts(items, bucket);
        }
      }
      try {
        localStorage.removeItem('rp_presets');
        localStorage.removeItem('rp_history');
      } catch (e) {}
    }
  } catch (e) {
    console.warn('[game] legacy migration failed:', e);
  }
  bucket.legacyMigrated = true;
  if (imported) showToast(T('gameLegacyMigrated'));
  markGameHubDirty();
  return bucket;
}

/* ──────────────────────────────
   Hub 畫面
   ────────────────────────────── */

function _gameTagKey(tag) {
  if (!tag) return 'gameHubAll';
  return 'gameTag' + String(tag).charAt(0).toUpperCase() + String(tag).slice(1);
}

function _gameIconHtml(game) {
  return '<div class="game-card-icon"><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">' +
    (game.icon || '') + '</svg></div>';
}

function _gameCardHtml(game) {
  var bucket = gameBucket(game.id);
  var tags = (game.tagKeys || []).map(function (k) {
    return '<span class="game-tag">' + esc(T(k)) + '</span>';
  }).join('');
  var meta = '';
  if (bucket.lastPlayedAt) {
    try { meta = fmtRelative(bucket.lastPlayedAt); } catch (e) { meta = ''; }
  }
  return '<button type="button" class="game-card" onclick="openGameSetup(\'' + escAttr(game.id) + '\')">' +
    _gameIconHtml(game) +
    '<span class="game-card-title">' + esc(T(game.titleKey)) + '</span>' +
    '<span class="game-card-desc">' + esc(T(game.descKey)) + '</span>' +
    '<span class="game-card-foot">' + tags + (meta ? '<span class="game-card-meta">' + esc(meta) + '</span>' : '') + '</span>' +
  '</button>';
}

function renderGameRecent() {
  var row = document.getElementById('gameRecentRow');
  if (!row) return;
  var games = getGameList().map(function (g) {
    return { game: g, bucket: gameBucket(g.id) };
  }).filter(function (x) { return x.bucket.lastPlayedAt > 0; })
    .sort(function (a, b) { return b.bucket.lastPlayedAt - a.bucket.lastPlayedAt; })
    .slice(0, 4);
  if (!games.length) { row.hidden = true; row.innerHTML = ''; return; }
  var h = '<span class="game-recent-label">' + esc(T('gameHubRecent')) + '</span>';
  games.forEach(function (x) {
    h += '<button type="button" class="game-recent-chip" onclick="openGameSetup(\'' + escAttr(x.game.id) + '\')">' +
      esc(T(x.game.titleKey)) + '</button>';
  });
  row.innerHTML = h;
  row.hidden = false;
}

function renderGameFilters() {
  var bar = document.getElementById('gameFilterBar');
  if (!bar) return;
  var tags = getGameTags();
  if (!tags.length) { bar.innerHTML = ''; bar.hidden = true; return; }
  var h = '<button type="button" class="game-filter-chip' + (_gh.filter === 'all' ? ' active' : '') + '" onclick="setGameFilter(\'all\')">' +
    esc(T('gameHubAll')) + '</button>';
  tags.forEach(function (tag) {
    h += '<button type="button" class="game-filter-chip' + (_gh.filter === tag ? ' active' : '') + '" onclick="setGameFilter(\'' + escAttr(tag) + '\')">' +
      esc(T(_gameTagKey(tag))) + '</button>';
  });
  bar.innerHTML = h;
  bar.hidden = false;
}

function setGameFilter(tag) {
  _gh.filter = tag || 'all';
  renderGameHub();
}

function renderGameHub() {
  var grid = document.getElementById('gameGrid');
  if (!grid) return;
  ensureGameHub();
  var all = getGameList();
  var empty = document.getElementById('gameEmpty');

  renderGameRecent();
  renderGameFilters();

  var games = all.filter(function (g) {
    return _gh.filter === 'all' || (g.tags || []).indexOf(_gh.filter) >= 0;
  });

  grid.innerHTML = games.map(_gameCardHtml).join('');
  grid.hidden = games.length === 0;

  if (empty) {
    var showEmpty = all.length === 0 || games.length === 0;
    empty.hidden = !showEmpty;
    var titleEl = document.getElementById('gameEmptyTitle');
    var descEl = document.getElementById('gameEmptyDesc');
    if (titleEl) titleEl.textContent = all.length === 0 ? T('gameHubEmptyTitle') : T('gameNoResults');
    if (descEl) descEl.textContent = all.length === 0 ? T('gameHubEmptyDesc') : '';
  }
}

/* ──────────────────────────────
   設定面板
   ────────────────────────────── */

function _avatarHtml(src, fallback) {
  if (src) {
    return '<span class="game-pick-avatar"><img src="' + escAttr(src) + '" alt="" loading="lazy"></span>';
  }
  return '<span class="game-pick-avatar game-pick-avatar-letter">' + esc((fallback || '?').charAt(0)) + '</span>';
}

function _checkHtml(on) {
  return '<span class="game-pick-check' + (on ? ' checked' : '') + '">' +
    '<svg viewBox="0 0 14 14"><path d="M2 7l4 4 6-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
  '</span>';
}

function _sectionHtml(title, hint, inner, emptyText) {
  var body = inner || ('<div class="game-pick-empty">' + esc(emptyText || '') + '</div>');
  return '<section class="game-setup-section">' +
    '<div class="game-setup-label">' + esc(title) +
      (hint ? '<span class="game-setup-hint">' + esc(hint) + '</span>' : '') +
    '</div>' + body +
  '</section>';
}

function _optionHtml(o, value) {
  var label = '<div class="game-option-label">' + esc(T(o.labelKey)) + '</div>';
  if (o.type === 'number') {
    return '<div class="game-option-row">' + label +
      '<input class="game-option-input" type="number" inputmode="numeric"' +
        ' min="' + (o.min != null ? o.min : '') + '" max="' + (o.max != null ? o.max : '') + '"' +
        ' step="' + (o.step || 1) + '" value="' + escAttr(value) + '"' +
        ' data-opt="' + escAttr(o.key) + '" onchange="onGameOptionChange(this)">' +
    '</div>';
  }
  if (o.type === 'select') {
    var opts = (o.choices || []).map(function (c) {
      return '<option value="' + escAttr(c.value) + '"' + (String(value) === String(c.value) ? ' selected' : '') + '>' +
        esc(T(c.labelKey)) + '</option>';
    }).join('');
    return '<div class="game-option-row">' + label +
      '<select class="game-option-select" data-opt="' + escAttr(o.key) + '" onchange="onGameOptionChange(this)">' + opts + '</select>' +
    '</div>';
  }
  return '<div class="game-option-row">' + label +
    '<input class="game-option-input" type="text" value="' + escAttr(value == null ? '' : value) + '"' +
      ' data-opt="' + escAttr(o.key) + '" onchange="onGameOptionChange(this)">' +
  '</div>';
}

function _renderSetupWorldbooks(draft) {
  var wbs = state.worldbooks || [];
  if (!wbs.length) return _sectionHtml(T('gameSetupWorldbook'), T('gameSetupWorldbookHint'), '', T('gameSetupNoWorldbooks'));
  var inner = wbs.map(function (wb) {
    var on = draft.worldbookIds.indexOf(wb.id) >= 0;
    var count = Array.isArray(wb.entries) ? wb.entries.length : 0;
    var meta = (wb.isGlobal ? T('global') : T('local')) + ' · ' + count + ' ' + T('entries');
    return '<button type="button" class="game-pick-row" data-id="' + escAttr(wb.id) + '" onclick="toggleGameSetupWorldbook(this)">' +
      '<span class="game-pick-avatar game-pick-avatar-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
        '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg></span>' +
      '<span class="game-pick-info"><span class="game-pick-name">' + esc(wb.name || '') + '</span>' +
        '<span class="game-pick-meta">' + esc(meta) + '</span></span>' +
      _checkHtml(on) +
    '</button>';
  }).join('');
  return _sectionHtml(T('gameSetupWorldbook'), T('gameSetupWorldbookHint'), '<div class="game-pick-list">' + inner + '</div>');
}

function _renderSetupCharacters(draft) {
  var chars = state.characters || [];
  if (!chars.length) return _sectionHtml(T('gameSetupCharacter'), '', '', T('gameSetupNoCharacters'));
  var noneOn = !draft.characterId;
  var inner = '<button type="button" class="game-pick-row' + (noneOn ? ' active' : '') + '" data-id="" onclick="pickGameSetupCharacter(this)">' +
    '<span class="game-pick-avatar game-pick-avatar-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6"/></svg></span>' +
    '<span class="game-pick-info"><span class="game-pick-name">' + esc(T('gameSetupNone')) + '</span></span>' +
    _checkHtml(noneOn) +
  '</button>';
  inner += chars.map(function (c) {
    var on = draft.characterId === c.id;
    var meta = c.notes ? String(c.notes).slice(0, 40) : '';
    return '<button type="button" class="game-pick-row' + (on ? ' active' : '') + '" data-id="' + escAttr(c.id) + '" onclick="pickGameSetupCharacter(this)">' +
      _avatarHtml(c.avatar, c.name) +
      '<span class="game-pick-info"><span class="game-pick-name">' + esc(c.name || '') + '</span>' +
        (meta ? '<span class="game-pick-meta">' + esc(meta) + '</span>' : '') + '</span>' +
      _checkHtml(on) +
    '</button>';
  }).join('');
  return _sectionHtml(T('gameSetupCharacter'), '', '<div class="game-pick-list">' + inner + '</div>');
}

function _renderSetupMasks(draft) {
  var masks = state.masks || [];
  var currentOn = !draft.maskId;
  var noneOn = draft.maskId === GAME_MASK_NONE;
  var inner = '<button type="button" class="game-pick-row' + (currentOn ? ' active' : '') + '" data-id="" onclick="pickGameSetupMask(this)">' +
    '<span class="game-pick-avatar game-pick-avatar-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8c0-2 1.5-4 8-4s8 2 8 4v5c0 4-3 7-8 7s-8-3-8-7z"/><path d="M8 11h2M14 11h2"/></svg></span>' +
    '<span class="game-pick-info"><span class="game-pick-name">' + esc(T('gameSetupCurrentMask')) + '</span>' +
      '<span class="game-pick-meta">' + esc(T('gameContextUsing')) + '</span></span>' +
    _checkHtml(currentOn) +
  '</button>';
  inner += '<button type="button" class="game-pick-row' + (noneOn ? ' active' : '') + '" data-id="' + GAME_MASK_NONE + '" onclick="pickGameSetupMask(this)">' +
    '<span class="game-pick-avatar game-pick-avatar-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="8"/><path d="M8 12h8"/></svg></span>' +
    '<span class="game-pick-info"><span class="game-pick-name">' + esc(T('gameSetupNone')) + '</span></span>' +
    _checkHtml(noneOn) +
  '</button>';
  inner += masks.map(function (m) {
    var on = draft.maskId === m.id;
    var meta = m.persona || m.description || '';
    return '<button type="button" class="game-pick-row' + (on ? ' active' : '') + '" data-id="' + escAttr(m.id) + '" onclick="pickGameSetupMask(this)">' +
      _avatarHtml(m.avatar, m.name) +
      '<span class="game-pick-info"><span class="game-pick-name">' + esc(m.name || '') + '</span>' +
        (meta ? '<span class="game-pick-meta">' + esc(String(meta).slice(0, 48)) + '</span>' : '') + '</span>' +
      _checkHtml(on) +
    '</button>';
  }).join('');
  return _sectionHtml(T('gameSetupMask'), '', '<div class="game-pick-list">' + inner + '</div>', T('gameSetupNoMasks'));
}

function _renderSetupApis(draft) {
  var apis = state.apis || [];
  if (!apis.length) return _sectionHtml(T('gameSetupAPI'), '', '', T('gameSetupNeedAPI'));
  var followOn = !draft.apiId;
  var followLabel = T('gameSetupFollowMain');
  var laneApi = resolveGameApi({ apiId: null });
  if (followOn && laneApi && laneApi.name) {
    followLabel += ' · ' + laneApi.name;
  }
  if (followOn && laneApi && gameApiLooksNonChat(laneApi)) {
    followLabel += ' · ' + T('gameSetupNonChatModel');
  }
  var inner = '<button type="button" class="game-pick-row' + (followOn ? ' active' : '') + '" data-id="" onclick="pickGameSetupAPI(this)">' +
    '<span class="game-pick-avatar game-pick-avatar-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 4v2M12 18v2M4 12h2M18 12h2"/></svg></span>' +
    '<span class="game-pick-info"><span class="game-pick-name">' + esc(followLabel) + '</span></span>' +
    _checkHtml(followOn) +
  '</button>';
  inner += apis.map(function (a) {
    var on = draft.apiId === a.id;
    var usable = _gameApiUsable(a);
    var meta = (a.model || '') + (usable ? '' : ' · ' + T('gameSetupNeedAPI'));
    if (gameApiLooksNonChat(a)) meta += ' · ' + T('gameSetupNonChatModel');
    return '<button type="button" class="game-pick-row' + (on ? ' active' : '') + (usable ? '' : ' is-dim') + '" data-id="' + escAttr(a.id) + '" onclick="pickGameSetupAPI(this)">' +
      '<span class="game-pick-avatar game-pick-avatar-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M4 7h16M4 12h10M4 17h7"/></svg></span>' +
      '<span class="game-pick-info"><span class="game-pick-name">' + esc(a.name || 'API') + '</span>' +
        '<span class="game-pick-meta">' + esc(meta) + '</span></span>' +
      _checkHtml(on) +
    '</button>';
  }).join('');
  return _sectionHtml(T('gameSetupAPI'), '', '<div class="game-pick-list">' + inner + '</div>');
}

function _renderSetupOptions(game, draft) {
  if (!Array.isArray(game.options) || !game.options.length) return '';
  var inner = game.options.map(function (o) {
    return _optionHtml(o, draft.options[o.key]);
  }).join('');
  return '<section class="game-setup-section">' +
    '<div class="game-setup-label">' + esc(T('gameOptions')) + '</div>' +
    '<div class="game-option-list">' + inner + '</div>' +
  '</section>';
}

function renderGameSetupSheet() {
  var s = _gh.setup;
  if (!s) return;
  var game = s.game;
  var draft = s.draft;

  var iconEl = document.getElementById('gameSetupIcon');
  if (iconEl) iconEl.innerHTML = '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">' + (game.icon || '') + '</svg>';
  var titleEl = document.getElementById('gameSetupTitle');
  if (titleEl) titleEl.textContent = T(game.titleKey);
  var descEl = document.getElementById('gameSetupDesc');
  if (descEl) descEl.textContent = T(game.descKey);

  var bodyEl = document.getElementById('gameSetupBody');
  if (bodyEl) {
    var source = buildGameContext(draft);
    var chips = [];
    chips.push(source.character ? source.character.name : T('gameSetupNone'));
    chips.push(source.mask ? source.mask.name : T('gameSetupNone'));
    chips.push((source.worldbook.names || []).length + ' · ' + T('gameSetupWorldbook'));
    chips.push(source.api ? (source.api.name || source.api.model || 'API') : T('gameSetupNeedAPI'));
    var sourceHtml = '<div class="game-setup-source">' + chips.map(function (c) {
      return '<span class="game-source-chip">' + esc(c) + '</span>';
    }).join('') + '</div>';
    bodyEl.innerHTML = sourceHtml +
      _renderSetupCharacters(draft) +
      _renderSetupMasks(draft) +
      _renderSetupWorldbooks(draft) +
      _renderSetupApis(draft) +
      _renderSetupOptions(game, draft);
  }

  var warnEl = document.getElementById('gameSetupWarn');
  var startBtn = document.getElementById('gameSetupStartBtn');
  var api = resolveGameApi(draft);
  var blocked = !!(game.requiresApi && !api);
  if (warnEl) {
    warnEl.textContent = blocked ? T('gameSetupNeedAPI') : '';
    warnEl.hidden = !blocked;
  }
  if (startBtn) startBtn.disabled = blocked;
}

function openGameSetup(gameId) {
  var game = getGameById(gameId);
  if (!game) return;
  migrateLegacyForGame(game);
  var preset = getGamePreset(gameId);
  var changed = cleanGamePreset(preset);
  var draft = JSON.parse(JSON.stringify({
    worldbookIds: preset.worldbookIds || [],
    characterId: preset.characterId,
    maskId: preset.maskId,
    apiId: preset.apiId,
    options: sanitizeGameOptions(game, preset.options)
  }));
  _gh.setup = { gameId: gameId, game: game, preset: preset, draft: draft };
  if (changed) showToast(T('gameSetupMissingSelection'));

  var overlay = document.getElementById('gameSetupOverlay');
  if (overlay) {
    _gh.lastFocused = document.activeElement;
    overlay.classList.add('show');
    overlay.setAttribute('aria-hidden', 'false');
  }
  renderGameSetupSheet();
  var body = document.getElementById('gameSetupBody');
  if (body) body.scrollTop = 0;
}

function closeGameSetup(skipRender) {
  var overlay = document.getElementById('gameSetupOverlay');
  if (overlay) {
    overlay.classList.remove('show');
    overlay.setAttribute('aria-hidden', 'true');
  }
  _gh.setup = null;
  if (_gh.lastFocused && document.contains(_gh.lastFocused)) {
    try { _gh.lastFocused.focus({ preventScroll: true }); } catch (e) {}
  }
  _gh.lastFocused = null;
}

function _markDraftDirty() {
  if (!_gh.setup) return;
  _gh.setup.draft.updatedAt = Date.now();
}

function toggleGameSetupWorldbook(el) {
  if (!_gh.setup || !el) return;
  var id = el.getAttribute('data-id');
  if (!id) return;
  var ids = _gh.setup.draft.worldbookIds;
  var i = ids.indexOf(id);
  if (i >= 0) ids.splice(i, 1); else ids.push(id);
  _markDraftDirty();
  renderGameSetupSheet();
}

function pickGameSetupCharacter(el) {
  if (!_gh.setup || !el) return;
  _gh.setup.draft.characterId = el.getAttribute('data-id') || null;
  _markDraftDirty();
  renderGameSetupSheet();
}

function pickGameSetupMask(el) {
  if (!_gh.setup || !el) return;
  var id = el.getAttribute('data-id');
  _gh.setup.draft.maskId = id ? id : null;
  _markDraftDirty();
  renderGameSetupSheet();
}

function pickGameSetupAPI(el) {
  if (!_gh.setup || !el) return;
  _gh.setup.draft.apiId = el.getAttribute('data-id') || null;
  _markDraftDirty();
  renderGameSetupSheet();
}

function onGameOptionChange(el) {
  if (!_gh.setup || !el) return;
  var key = el.getAttribute('data-opt');
  if (!key) return;
  _gh.setup.draft.options[key] = el.value;
  _gh.setup.draft.options = sanitizeGameOptions(_gh.setup.game, _gh.setup.draft.options);
  _markDraftDirty();
}

function launchGameFromSetup() {
  var s = _gh.setup;
  if (!s) return;
  var preset = s.preset;
  preset.worldbookIds = (s.draft.worldbookIds || []).slice();
  preset.characterId = s.draft.characterId || null;
  preset.maskId = s.draft.maskId || null;
  preset.apiId = s.draft.apiId || null;
  preset.options = sanitizeGameOptions(s.game, s.draft.options);
  preset.updatedAt = Date.now();

  var api = resolveGameApi(preset);
  if (s.game.requiresApi && !api) {
    showToast(T('gameSetupNeedAPI'));
    return;
  }
  ensureGameHub().lastGameId = s.gameId;
  markGameHubDirty();
  closeGameSetup(true);
  launchGame(s.gameId);
}

/* ──────────────────────────────
   啟動 / 關閉
   ────────────────────────────── */

function _setStageVisible(visible) {
  var stage = document.getElementById('gameStage');
  if (!stage) return;
  stage.hidden = !visible;
  stage.classList.toggle('show', !!visible);
}

function _setStageLoading(on) {
  var loading = document.getElementById('gameStageLoading');
  if (loading) loading.hidden = !on;
  var err = document.getElementById('gameStageError');
  if (on && err) err.hidden = true;
}

function _showGameStageError(err) {
  var box = document.getElementById('gameStageError');
  var text = document.getElementById('gameStageErrorText');
  if (text) {
    var msg = T('gameStageError');
    try { if (typeof friendlyError === 'function') msg = friendlyError(err); } catch (e) {}
    text.textContent = msg || T('gameStageError');
  }
  if (box) box.hidden = false;
  _setStageLoading(false);
}

function _onGameReady() {
  clearTimeout(_gh.readyTimer);
  _gh.readyTimer = null;
  var err = document.getElementById('gameStageError');
  if (err) err.hidden = true;
  _setStageLoading(false);
}

function _onGameReadyTimeout() {
  _gh.readyTimer = null;
  _showGameStageError(new Error('Game did not respond (timeout)'));
}

/* ──────────────────────────────
   遊戲 AI 呼叫：重試 / 錯誤結構化 / 全域卡片
   ────────────────────────────── */

var GAME_CHAT_TIMEOUT_MS = 90000;
var GAME_CHAT_RETRY_DELAY_MS = 1200;
var GAME_CHAT_TRIM_CHARS = 6000;
var GAME_CHAT_CONTEXT_WARN_CHARS = 12000;
var GAME_CHAT_MAX_ATTEMPTS = 3;

function _gameMessagesChars(messages) {
  var n = 0;
  (messages || []).forEach(function (m) {
    if (m && m.content != null) n += String(m.content).length;
  });
  return n;
}

function _gameErrorText(e) {
  if (!e) return '';
  var parts = [];
  try { if (e.apiBody) parts.push(String(e.apiBody)); } catch (err) {}
  try { if (e.message) parts.push(String(e.message)); } catch (err) {}
  try { if (e.apiCode) parts.push(String(e.apiCode)); } catch (err) {}
  try { if (e.apiType) parts.push(String(e.apiType)); } catch (err) {}
  return parts.join(' ').toLowerCase();
}

function _gameMergeSystemIntoUser(messages) {
  var sys = [];
  var rest = [];
  (messages || []).forEach(function (m) {
    if (!m) return;
    if (m.role === 'system') sys.push(String(m.content || ''));
    else rest.push({ role: m.role || 'user', content: String(m.content || '') });
  });
  if (!sys.length) return messages;
  var merged = sys.join('\n\n');
  if (!rest.length) return [{ role: 'user', content: merged }];
  var first = rest[0];
  rest[0] = {
    role: first.role === 'assistant' ? 'user' : first.role,
    content: merged + '\n\n' + first.content
  };
  return rest;
}

function _gameTrimMessages(messages, maxChars) {
  var list = (messages || []).map(function (m) {
    return {
      role: (m && m.role) ? m.role : 'user',
      content: String((m && m.content) == null ? '' : m.content)
    };
  });
  var total = _gameMessagesChars(list);
  if (total <= maxChars) return list;

  // 優先砍最長的 system，再砍最長的其他訊息
  var order = list.map(function (m, i) {
    return { i: i, len: m.content.length, system: m.role === 'system' ? 1 : 0 };
  }).sort(function (a, b) {
    return (b.system - a.system) || (b.len - a.len);
  });

  for (var k = 0; k < order.length && total > maxChars; k++) {
    var idx = order[k].i;
    var content = list[idx].content;
    var minKeep = 400;
    if (content.length <= minKeep) continue;
    var over = total - maxChars;
    var keep = Math.max(minKeep, content.length - over - 20);
    if (keep >= content.length) continue;
    total -= (content.length - keep);
    list[idx].content = content.slice(0, keep) + '\n…[truncated]';
  }
  return list;
}

function _gameRetrySpec(err, messages, used) {
  var status = (err && typeof err.status === 'number') ? err.status : 0;
  var text = _gameErrorText(err);
  var retryableStatus = (status === 400 || status === 413 || status === 422);

  if (!used.rate && (status === 429 || /rate.?limit|too many requests|请求.*频繁|限流/.test(text))) {
    return { kind: 'rate' };
  }
  if (!used.dropMax && retryableStatus &&
      /(max_tokens|max_completion_tokens|unsupported (parameter|value)|unknown (parameter|field)|invalid (parameter|value))/.test(text)) {
    return { kind: 'dropMax' };
  }
  if (!used.merge && retryableStatus &&
      /(role|system)/.test(text) &&
      /(unsupport|invalid|not (support|allowed)|unknown|illegal)/.test(text)) {
    return { kind: 'merge' };
  }
  if (!used.trim && retryableStatus) {
    var contextish = /(context|token.*(length|limit|exceed)|maximum.*length|too (long|many)|input.*(long|large))/.test(text);
    if (contextish || _gameMessagesChars(messages) > GAME_CHAT_CONTEXT_WARN_CHARS) {
      return { kind: 'trim' };
    }
  }
  return null;
}

function _gameLogChatError(err, apiRef, attempts, promptChars) {
  try {
    console.warn('[game-chat] failed', {
      gameId: _gh.activeGame ? _gh.activeGame.id : '',
      apiId: (apiRef && apiRef.id) || '',
      apiName: (apiRef && apiRef.name) || '',
      model: (apiRef && apiRef.model) || '',
      via: _gh.apiVia || '',
      attempts: attempts,
      promptChars: promptChars,
      status: (err && err.status) || 0,
      code: (err && (err.apiCode || err.apiType)) || '',
      endpoint: (err && err.endpoint) || '',
      message: String((err && err.message) || '').slice(0, 200),
      body: String((err && err.apiBody) || '').slice(0, 200)
    });
  } catch (e) {}
}

function _gameNotifyError(err) {
  if (!err) return;
  try {
    if (err.__gameNotified) return;
    err.__gameNotified = true;
  } catch (e) {}
  try {
    if (!_gh.activeGame) {
      console.warn('[game-chat] stage closed, card skipped:', String((err && err.message) || '').slice(0, 200));
      return;
    }
    if (typeof ApiError !== 'undefined' && ApiError.notify) ApiError.notify(err);
  } catch (e) {}
}

// 給 bridge 用：把錯誤整理成可跨 iframe 傳遞的結構
function describeGameError(e) {
  var msg = '';
  try {
    msg = (typeof friendlyError === 'function') ? friendlyError(e) : ((e && e.message) || 'Error');
  } catch (err) {
    msg = (e && e.message) || 'Error';
  }
  var out = {
    message: msg,
    key: 'unknown',
    status: 0,
    code: '',
    type: '',
    detail: '',
    endpoint: '',
    apiLabel: '',
    notified: false
  };
  try {
    if (typeof ApiError !== 'undefined' && ApiError.view) {
      var v = ApiError.view(e);
      out.key = v.key || 'unknown';
      out.detail = v.detail || '';
    }
  } catch (err) {}
  out.status = (e && typeof e.status === 'number') ? e.status : 0;
  out.code = (e && e.apiCode) || '';
  out.type = (e && e.apiType) || '';
  out.endpoint = (e && e.endpoint) || '';
  out.apiLabel = (e && e.apiLabel) || '';
  out.notified = !!(e && (e.__gameNotified || e.__apiErrorNotified));
  return out;
}

function _gameChat(apiRef, messages, opts) {
  opts = opts || {};
  if (!apiRef) {
    var missing;
    try {
      missing = (typeof ApiError !== 'undefined' && ApiError.makeError)
        ? ApiError.makeError('config_missing', T('gameRuntimeNoAPI'))
        : new Error(T('gameRuntimeNoAPI'));
    } catch (e) {
      missing = new Error(T('gameRuntimeNoAPI'));
    }
    _gameNotifyError(missing);
    return Promise.reject(missing);
  }

  var used = { rate: false, dropMax: false, merge: false, trim: false };
  var currentMessages = messages;
  var currentOpts = {
    temperature: opts.temperature,
    maxTokens: opts.maxTokens
  };
  var attempts = 0;
  var promptChars = _gameMessagesChars(messages);

  function attempt() {
    attempts++;
    return sendChat(apiRef, currentMessages, {
      temperature: currentOpts.temperature,
      maxTokens: currentOpts.maxTokens,
      timeout: GAME_CHAT_TIMEOUT_MS,
      suppressErrorModal: true
    }).catch(function (err) {
      var spec = (attempts < GAME_CHAT_MAX_ATTEMPTS)
        ? _gameRetrySpec(err, currentMessages, used)
        : null;
      if (!spec) {
        _gameLogChatError(err, apiRef, attempts, promptChars);
        _gameNotifyError(err);
        throw err;
      }
      used[spec.kind] = true;
      try { console.info('[game-chat] retry:', spec.kind, '| attempts:', attempts); } catch (e) {}

      if (spec.kind === 'rate') {
        return new Promise(function (resolve) {
          setTimeout(resolve, GAME_CHAT_RETRY_DELAY_MS);
        }).then(attempt);
      }
      if (spec.kind === 'dropMax') {
        currentOpts.maxTokens = undefined;
      } else if (spec.kind === 'merge') {
        currentMessages = _gameMergeSystemIntoUser(currentMessages);
      } else if (spec.kind === 'trim') {
        currentMessages = _gameTrimMessages(currentMessages, GAME_CHAT_TRIM_CHARS);
        promptChars = _gameMessagesChars(currentMessages);
      }
      return attempt();
    });
  }

  return attempt();
}

function launchGame(gameId) {
  var game = getGameById(gameId);
  if (!game) return Promise.resolve(false);

  var preset = getGamePreset(gameId);
  var apiInfo = resolveGameApiInfo(preset);
  var api = apiInfo.api;
  _gh.apiVia = apiInfo.via;
  if (game.requiresApi && !api) {
    showToast(T('gameSetupNeedAPI'));
    return Promise.resolve(false);
  }
  try {
    console.info('[game-launch]', {
      gameId: gameId,
      apiId: (api && api.id) || '',
      apiName: (api && api.name) || '',
      model: (api && api.model) || '',
      via: apiInfo.via,
      nonChatModel: gameApiLooksNonChat(api)
    });
  } catch (e) {}

  closeGameStage(true);

  var stage = document.getElementById('gameStage');
  var host = document.getElementById('gameStageFrameHost');
  var titleEl = document.getElementById('gameStageTitle');
  if (!stage || !host) return Promise.resolve(false);

  _gh.activeGame = game;
  _setStageVisible(true);
  stage.classList.remove('game-busy');
  _setStageLoading(true);
  if (titleEl) titleEl.textContent = T(game.titleKey);
  host.innerHTML = '';

  var nonce = uid();
  var sessionId = uid();
  _gh.nonce = nonce;

  return Promise.all([
    fetchGameText(game.file),
    fetchGameText('games/runtime/game-runtime.js'),
    fetchGameText('games/runtime/game-theme.css')
  ]).then(function (parts) {
    var html = parts[0];
    var runtime = parts[1];
    var theme = parts[2];
    _gh.htmlByGame[gameId] = html;

    var boot = buildGameBoot(game, preset, sessionId, nonce);
    var doc = assembleGameDoc(html, runtime, theme, boot);

    var frame = document.createElement('iframe');
    frame.className = 'game-frame';
    frame.id = 'gameStageFrame';
    frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-downloads allow-modals');
    frame.setAttribute('title', T(game.titleKey));
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.srcdoc = doc;

    host.appendChild(frame);
    _gh.frame = frame;

    _gh.bridge = createGameBridge({
      nonce: nonce,
      gameId: gameId,
      frame: function () { return _gh.frame; },
      chat: function (messages, opts) { return _gameChat(api, messages, opts); },
      describeError: function (e) {
        var info = describeGameError(e);
        return {
          message: info.message,
          apiError: {
            key: info.key,
            status: info.status,
            code: info.code,
            type: info.type,
            detail: info.detail,
            endpoint: info.endpoint,
            apiLabel: info.apiLabel
          },
          notified: info.notified
        };
      },
      getContext: function () {
        var fresh = getGamePreset(gameId);
        return buildGameContext(fresh);
      },
      storage: getGameStorage(gameId),
      artifacts: gameHasPermission(game, 'artifacts') ? _gameArtifactApi(gameId) : null,
      canArtifacts: gameHasPermission(game, 'artifacts'),
      toast: function (text) {
        try { showToast(String(text).slice(0, 200)); } catch (e) {}
      },
      onBusy: function (busy) {
        var el = document.getElementById('gameStage');
        if (el) el.classList.toggle('game-busy', !!busy);
      },
      onError: function (payload) {
        console.error('[game] runtime error:', gameId, payload);
      },
      onClose: function () { closeGameStage(); },
      onReady: _onGameReady
    });

    clearTimeout(_gh.readyTimer);
    _gh.readyTimer = setTimeout(_onGameReadyTimeout, 12000);

    var bucket = gameBucket(gameId);
    bucket.lastPlayedAt = Date.now();
    bucket.playCount = (bucket.playCount || 0) + 1;
    markGameHubDirty();
    return true;
  }).catch(function (e) {
    console.error('[game] launch failed:', e);
    _showGameStageError(e);
    return false;
  });
}

function _gameArtifactApi(gameId) {
  // 大型成品（生成的 HTML）走 AI_DB media，不進 state
  function keyOf(name) {
    var acc = (typeof accountStore !== 'undefined' && accountStore && accountStore.currentAccountId) || 'anon';
    return 'game-artifact::' + acc + '::' + gameId + '::' + String(name || 'untitled');
  }
  return {
    save: function (name, html) {
      if (!window.AI_DB || !window.AI_DB.saveMedia) return Promise.reject(new Error('IDB unavailable'));
      var text = String(html || '');
      if (text.length > 2 * 1024 * 1024) return Promise.reject(new Error('TOO_LARGE'));
      var key = keyOf(name);
      var blob = new Blob([text], { type: 'text/html' });
      return window.AI_DB.saveMedia(key, blob, { kind: 'game-artifact', name: String(name || '') }).then(function () {
        return { key: key, size: text.length };
      });
    },
    load: function (key) {
      if (!window.AI_DB || !window.AI_DB.loadMedia) return Promise.reject(new Error('IDB unavailable'));
      return window.AI_DB.loadMedia(key).then(function (blob) {
        if (!blob) return '';
        if (blob.text) return blob.text();
        return new Promise(function (resolve) {
          var reader = new FileReader();
          reader.onload = function () { resolve(String(reader.result || '')); };
          reader.onerror = function () { resolve(''); };
          reader.readAsText(blob);
        });
      });
    },
    list: function () {
      if (!window.AI_DB || !window.AI_DB.listMediaKeys) return Promise.resolve([]);
      var acc = (typeof accountStore !== 'undefined' && accountStore && accountStore.currentAccountId) || 'anon';
      var prefix = 'game-artifact::' + acc + '::' + gameId + '::';
      return window.AI_DB.listMediaKeys(acc).then(function (keys) {
        return (keys || []).filter(function (k) { return k.indexOf(prefix) === 0; })
          .map(function (k) { return { key: k, name: k.slice(prefix.length) }; });
      });
    },
    remove: function (key) {
      if (!window.AI_DB || !window.AI_DB.deleteMedia) return Promise.resolve(false);
      return window.AI_DB.deleteMedia(key).then(function () { return true; });
    }
  };
}

function closeGameStage(silent) {
  clearTimeout(_gh.readyTimer);
  _gh.readyTimer = null;

  if (_gh.bridge) {
    try { _gh.bridge.post('host.close', {}); } catch (e) {}
    try { _gh.bridge.dispose(); } catch (e) {}
    _gh.bridge = null;
  }
  if (_gh.frame) {
    try { _gh.frame.srcdoc = ''; } catch (e) {}
    if (_gh.frame.parentNode) _gh.frame.parentNode.removeChild(_gh.frame);
    _gh.frame = null;
  }
  var host = document.getElementById('gameStageFrameHost');
  if (host) host.innerHTML = '';
  _setStageVisible(false);
  _setStageLoading(false);
  var stage = document.getElementById('gameStage');
  if (stage) stage.classList.remove('game-busy');
  var err = document.getElementById('gameStageError');
  if (err) err.hidden = true;
  _gh.activeGame = null;

  closeGameConfirm();

  if (!silent) {
    markGameHubDirty();
    renderGameHub();
  }
}

function restartGame() {
  if (!_gh.activeGame) return;
  var id = _gh.activeGame.id;
  launchGame(id);
}

function reloadGameFrame() {
  if (!_gh.activeGame) return;
  launchGame(_gh.activeGame.id);
}

function openActiveGameSetup() {
  if (!_gh.activeGame) return;
  openGameSetup(_gh.activeGame.id);
}

function requestCloseGame() {
  if (!_gh.activeGame) { closeGameStage(); return; }
  _gh.confirmAction = function () { closeGameStage(); };
  var overlay = document.getElementById('gameConfirmOverlay');
  var titleEl = document.getElementById('gameConfirmTitle');
  var textEl = document.getElementById('gameConfirmText');
  var okEl = document.getElementById('gameConfirmOk');
  var cancelEl = document.getElementById('gameConfirmCancel');
  if (titleEl) titleEl.textContent = T('gameStageExitTitle');
  if (textEl) textEl.textContent = T('gameStageExitDesc');
  if (okEl) okEl.textContent = T('gameStageExitConfirm');
  if (cancelEl) cancelEl.textContent = T('gameCancel');
  if (overlay) {
    overlay.hidden = false;
    overlay.classList.add('show');
  }
}

function closeGameConfirm() {
  var overlay = document.getElementById('gameConfirmOverlay');
  if (overlay) {
    overlay.classList.remove('show');
    overlay.hidden = true;
  }
}

function resolveGameConfirm(ok) {
  closeGameConfirm();
  var fn = _gh.confirmAction;
  _gh.confirmAction = null;
  if (ok && typeof fn === 'function') fn();
}

/* ──────────────────────────────
   語言切換 / 初始化
   ────────────────────────────── */

function _gameOnLangChange() {
  try { renderGameHub(); } catch (e) {}
  if (_gh.setup) {
    try { renderGameSetupSheet(); } catch (e) {}
  }
  if (_gh.activeGame) {
    var titleEl = document.getElementById('gameStageTitle');
    if (titleEl) titleEl.textContent = T(_gh.activeGame.titleKey);
    if (_gh.frame) _gh.frame.setAttribute('title', T(_gh.activeGame.titleKey));
    if (_gh.bridge) {
      try {
        _gh.bridge.sendLang(state.lang || 'en', buildGameI18nDict(_gh.activeGame, _gh.htmlByGame[_gh.activeGame.id] || ''));
      } catch (e) {}
    }
  }
}

function _watchGameScreenActive() {
  var screen = document.getElementById('screen-game');
  if (!screen || typeof MutationObserver === 'undefined' || _gh.observerBound) return;
  _gh.observerBound = true;
  var obs = new MutationObserver(function () {
    if (!screen.classList.contains('active') && _gh.activeGame) {
      closeGameStage(true);
    }
  });
  obs.observe(screen, { attributes: true, attributeFilter: ['class'] });
}

function initGameHub() {
  ensureGameHub();
  if (!_gh.listenerBound) {
    window.addEventListener('message', function (ev) {
      if (_gh.bridge) {
        try { _gh.bridge.handle(ev); } catch (e) { console.warn('[game] bridge handle failed:', e); }
      }
    });
    _gh.listenerBound = true;
  }
  _watchGameScreenActive();
  if (typeof registerLangHook === 'function') registerLangHook(_gameOnLangChange);
  renderGameHub();
}

window.GameHub = {
  initGameHub: initGameHub,
  renderGameHub: renderGameHub,
  openGameSetup: openGameSetup,
  closeGameSetup: closeGameSetup,
  launchGame: launchGame,
  closeGameStage: closeGameStage,
  buildGameContext: buildGameContext,
  buildSelectedWorldbookText: buildSelectedWorldbookText,
  buildGameBoot: buildGameBoot,
  extractGameI18nKeys: extractGameI18nKeys,
  buildGameI18nDict: buildGameI18nDict,
  assembleGameDoc: assembleGameDoc,
  resolveGameApi: resolveGameApi,
  resolveGameApiInfo: resolveGameApiInfo,
  gameApiLooksNonChat: gameApiLooksNonChat,
  describeGameError: describeGameError,
  _gameChat: _gameChat,
  _gameTrimMessages: _gameTrimMessages,
  _gameMergeSystemIntoUser: _gameMergeSystemIntoUser,
  _gameRetrySpec: _gameRetrySpec,
  sanitizeGameOptions: sanitizeGameOptions,
  cleanGamePreset: cleanGamePreset,
  getGamePreset: getGamePreset,
  getGameStorage: getGameStorage,
  gameBucket: gameBucket,
  ensureGameHub: ensureGameHub,
  GAME_MASK_NONE: GAME_MASK_NONE,
  _state: function () { return _gh; }
};

// inline onclick / 其他模組用
window.initGameHub = initGameHub;
window.renderGameHub = renderGameHub;
window.openGameSetup = openGameSetup;
window.closeGameSetup = closeGameSetup;
window.toggleGameSetupWorldbook = toggleGameSetupWorldbook;
window.pickGameSetupCharacter = pickGameSetupCharacter;
window.pickGameSetupMask = pickGameSetupMask;
window.pickGameSetupAPI = pickGameSetupAPI;
window.onGameOptionChange = onGameOptionChange;
window.launchGameFromSetup = launchGameFromSetup;
window.launchGame = launchGame;
window.closeGameStage = closeGameStage;
window.restartGame = restartGame;
window.reloadGameFrame = reloadGameFrame;
window.openActiveGameSetup = openActiveGameSetup;
window.requestCloseGame = requestCloseGame;
window.closeGameConfirm = closeGameConfirm;
window.resolveGameConfirm = resolveGameConfirm;
window.setGameFilter = setGameFilter;

console.log('[game.js] loaded');

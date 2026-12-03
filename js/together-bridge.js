// ========== together-bridge.js ==========
// Phase 2 — iMessage（聊天室）↔ Together 橋接
//
// 場景 A：使用者在聊天室貼上網易雲 / B 站連結
//   → 程式自動匯入 state.together
//   → 建立 state.together.room
//   → 角色發出一張 together-invite 邀請卡片
//   → 點卡片「進入 Together」直接跳到該房間並播放
//
// 依賴（皆為 together.js 提供的全域函式）：
//   _ensureTogetherState / _nextTogetherId / _MUSIC_API_BASE
//   _fetchNeteasePlaylist / _fetchNeteaseAudioUrl / _fetchNeteaseLyric
//   _resolveNeteaseShortUrl / _tgLoadSong / tgSelectVideo / tgSelectNovel
//   switchTogetherTab / openTogether

var TOGETHER_BRIDGE_MAX_TRACKS = 10;    // 聊天室匯入時最多抓幾首（避免一次打太多 API）
var TOGETHER_BRIDGE_AI_TIMEOUT = 15000; // 邀請語生成逾時（毫秒）

// ── 場景 B：房間內即時回饋（歌詞 / 影片進度）──
var TOGETHER_BRIDGE_REACT_MIN_MS         = 20000;  // 兩則回饋最短間隔（毫秒）
var TOGETHER_BRIDGE_REACT_JITTER_MS      = 10000;  // 額外隨機 0–10 秒 → 實際間隔 20–30 秒
var TOGETHER_BRIDGE_REACT_AI_CHANCE      = 0.2;    // 20% 走 AI，其餘 80% 用模板
var TOGETHER_BRIDGE_REACT_MAX_PER_TRACK  = 6;      // 同一首歌最多幾則回饋
var TOGETHER_BRIDGE_REACT_LINE_MAX       = 40;     // 卡片引用歌詞的最長字數

// ── 場景 C：AI 主動發起 Together（邀請卡片）──
var TOGETHER_BRIDGE_INVITE_GAP_MS         = 6 * 3600 * 1000;   // 多久沒回覆才算「很久沒聊」
var TOGETHER_BRIDGE_INVITE_COOLDOWN_MS    = 8 * 3600 * 1000;   // 對同一個角色兩次主動邀請的最短間隔
var TOGETHER_BRIDGE_INVITE_MOOD_LOOKBACK  = 18 * 3600 * 1000;  // 心情記錄的有效期限
var TOGETHER_BRIDGE_INVITE_IMPORT_LIMIT   = 3;                 // 匯入預設連結時最多抓幾首
var TOGETHER_BRIDGE_INVITE_CHANCE_MOOD    = 0.75;              // 心情低落時的嘗試機率
var TOGETHER_BRIDGE_INVITE_CHANCE_GAP     = 0.45;              // 久沒回覆時的嘗試機率
var TOGETHER_BRIDGE_INVITE_RETRY_MS       = 60 * 60 * 1000;    // 失敗（沒媒體 / 出錯）後多久才再試

// 使用者完全沒有媒體時，拿來當「預設的輕鬆連結」（可在這裡換成自己喜歡的）
var TOGETHER_BRIDGE_RELAX_LINKS = [
  'https://music.163.com/#/playlist?id=3778678',   // 網易雲熱歌榜（好取得、多數情況可播）
  'https://www.bilibili.com/video/BV1GJ411x7h7'    // B 站影片（放鬆用，可自行替換 BV 號）
];

/* i18n keys moved to js/config.js (LANG.en / LANG.zh) */

// ══════════════════════════════════════════════
// 小工具
// ══════════════════════════════════════════════

function _tbLog() {
  try {
    console.log.apply(console, ['[TogetherBridge]'].concat([].slice.call(arguments)));
  } catch (e) {}
}

function _tbT(key, fallback) {
  try {
    if (typeof T === 'function') {
      var v = T(key);
      if (v && v !== key) return v;
    }
  } catch (e) {}
  return fallback || key;
}

function _tbToast(msg) {
  if (!msg) return;
  try { if (typeof showToast === 'function') showToast(msg); } catch (e) {}
}

function _tbFirstUrl(text) {
  var m = /https?:\/\/[^\s<>"']+/i.exec(String(text || ''));
  return m ? m[0].replace(/[),.;!]+$/, '') : '';
}

function _tbState() {
  return (typeof state !== 'undefined') ? state : null;
}

function _tbTogether() {
  var s = _tbState();
  if (!s) return null;
  if (typeof _ensureTogetherState === 'function') {
    try { _ensureTogetherState(); } catch (e) {}
  }
  return s.together || null;
}

function _tbNewId(fallbackIdx) {
  if (typeof _nextTogetherId === 'function') {
    try { return _nextTogetherId(); } catch (e) {}
  }
  return 'tg_' + Date.now() + '_' + (fallbackIdx || 0);
}

function _tbIsZh() {
  var s = _tbState();
  return !!(s && String(s.lang || '').toLowerCase().indexOf('zh') === 0);
}

function _tbTruncate(str, max) {
  var s = String(str == null ? '' : str);
  max = max || 0;
  if (!max || s.length <= max) return s;
  return s.slice(0, Math.max(0, max - 1)) + '…';
}

function _tbPick(list) {
  if (!list || !list.length) return '';
  return list[Math.floor(Math.random() * list.length)] || '';
}


// 讓 AI 呼叫不會卡死整個流程
function _tbWithTimeout(promise, ms) {
  return new Promise(function(resolve, reject) {
    var done = false;
    var timer = setTimeout(function() {
      if (done) return;
      done = true;
      reject(new Error('timeout'));
    }, ms || TOGETHER_BRIDGE_AI_TIMEOUT);
    Promise.resolve(promise).then(function(v) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(v);
    }, function(e) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reject(e);
    });
  });
}


// ══════════════════════════════════════════════
// 連結偵測
// ══════════════════════════════════════════════

/**
 * 從任意文字中找出第一個可匯入的音樂 / 影片連結。
 * @param {string} text
 * @returns {null|{platform:'netease'|'bilibili', kind:string, id:string|null,
 *                 url:string, isShort?:boolean, shortId?:string}}
 */
function detectLink(text) {
  var raw = String(text || '');
  if (!raw) return null;

  var m;

  // ── 網易雲：歌單 ──
  m = /music\.163\.com\/(?:#\/)?playlist[^\s]*?[?&]id=(\d+)/i.exec(raw);
  if (m) {
    return { platform: 'netease', kind: 'playlist', id: m[1], url: _tbFirstUrl(raw) };
  }

  // ── 網易雲：單曲 ──
  m = /music\.163\.com\/(?:#\/)?song[^\s]*?[?&]id=(\d+)/i.exec(raw);
  if (m) {
    return { platform: 'netease', kind: 'song', id: m[1], url: _tbFirstUrl(raw) };
  }

  // ── 網易雲：短連結（交給後端 API 還原）──
  m = /(?:https?:\/\/)?163cn\.tv\/([A-Za-z0-9]+)/i.exec(raw);
  if (m) {
    return {
      platform: 'netease', kind: 'playlist', id: null, isShort: true,
      shortId: m[1], url: 'https://163cn.tv/' + m[1]
    };
  }

  // ── B 站：短連結（無法解析，需提示貼完整網址）──
  m = /(?:https?:\/\/)?b23\.tv\/([A-Za-z0-9]+)/i.exec(raw);
  if (m) {
    return {
      platform: 'bilibili', kind: 'video', id: null, isShort: true,
      shortId: m[1], url: 'https://b23.tv/' + m[1]
    };
  }

  // ── B 站：番劇（ep / ss，無法內嵌）──
  m = /bilibili\.com\/bangumi\/(?:play|media|video)\/(ep|ss)?(\d+)/i.exec(raw);
  if (m) {
    var bangumiId = (m[1] ? m[1].toLowerCase() : 'ep') + m[2];
    return { platform: 'bilibili', kind: 'bangumi', id: bangumiId, url: _tbFirstUrl(raw) };
  }

  // ── B 站：BV 號（完整網址或純 BV 號都認）──
  m = /\b(BV[0-9A-Za-z]{10})\b/.exec(raw);
  if (m) {
    return {
      platform: 'bilibili', kind: 'video', id: m[1],
      url: _tbFirstUrl(raw) || ('https://www.bilibili.com/video/' + m[1])
    };
  }

  // ── B 站：av 號 ──
  m = /bilibili\.com\/video\/av(\d+)/i.exec(raw) || /\bav(\d+)\b/i.exec(raw);
  if (m) {
    return {
      platform: 'bilibili', kind: 'video', id: 'av' + m[1],
      url: _tbFirstUrl(raw) || ('https://www.bilibili.com/video/av' + m[1])
    };
  }

  return null;
}

// ══════════════════════════════════════════════
// 匯入
// ══════════════════════════════════════════════

/**
 * 把偵測到的連結匯入 state.together。
 * @param {object} link  detectLink() 的回傳值
 * @param {{limit?:number}} [options]
 * @returns {Promise<{ok:boolean, type?:string, mediaId?:string, title?:string,
 *                    artist?:string, cover?:string, subtitle?:string, count?:number,
 *                    url?:string, platform?:string, reason?:string, message?:string}>}
 */
async function importLink(link, options) {
  var opts = options || {};
  if (!link || !link.platform) return { ok: false, reason: 'nolink' };
  if (link.platform === 'netease')  return _tbImportNetease(link, opts);
  if (link.platform === 'bilibili') return _tbImportBilibili(link, opts);
  return { ok: false, reason: 'unsupported' };
}

// 單曲詳情（歌單直接走 together.js 的 _fetchNeteasePlaylist）
async function _tbFetchNeteaseTrack(songId) {
  if (!songId) return null;
  var base = (typeof _MUSIC_API_BASE !== 'undefined') ? _MUSIC_API_BASE : '';
  if (!base || typeof fetch !== 'function') return null;
  try {
    var resp = await fetch(base + '/song/detail?ids=' + encodeURIComponent(songId));
    if (!resp.ok) return null;
    var data = await resp.json();
    var t = (data && data.songs && data.songs[0]) || null;
    if (!t) return null;
    var artist = '';
    if (t.ar && t.ar.length)                artist = t.ar.map(function(a) { return a.name; }).join(' / ');
    else if (t.artists && t.artists.length) artist = t.artists.map(function(a) { return a.name; }).join(' / ');
    var cover = (t.al && t.al.picUrl) || (t.album && t.album.picUrl) || '';
    return { id: String(t.id), name: t.name || 'Unknown', artist: artist || 'Unknown', cover: cover };
  } catch (e) {
    _tbLog('song detail failed', e && e.message);
    return null;
  }
}

async function _tbImportNetease(link, opts) {
  var limit = Math.min(Math.max(1, (opts && opts.limit) || TOGETHER_BRIDGE_MAX_TRACKS), 50);
  var id = link.id;

  if (link.isShort) {
    if (typeof _resolveNeteaseShortUrl !== 'function') return { ok: false, reason: 'unsupported' };
    try { id = await _resolveNeteaseShortUrl(link.url); } catch (e) { id = null; }
    if (!id) {
      return {
        ok: false, reason: 'short',
        message: _tbT('together.shortLinkFailed',
          'Could not resolve that short link. Please use the full playlist URL.')
      };
    }
  }
  if (!id) return { ok: false, reason: 'noid' };

  var tracks = [];
  if (link.kind === 'song') {
    var one = await _tbFetchNeteaseTrack(id);
    if (one) tracks = [one];
  } else {
    if (typeof _fetchNeteasePlaylist !== 'function') return { ok: false, reason: 'notready' };
    try {
      tracks = (await _fetchNeteasePlaylist(id)) || [];
    } catch (e) {
      _tbLog('playlist fetch failed', e && e.message);
      // 短連結也可能指向單曲 → 退回單曲查詢
      if (link.isShort) {
        var shortSong = await _tbFetchNeteaseTrack(id);
        if (shortSong) tracks = [shortSong];
      }
      if (!tracks.length) {
        return { ok: false, reason: 'fetch', message: (e && e.message) || 'Playlist request failed' };
      }
    }
  }

  tracks = tracks.slice(0, limit);
  if (!tracks.length) {
    return {
      ok: false, reason: 'empty',
      message: _tbT('together.noTracksFound', 'No tracks found in this playlist.')
    };
  }

  // 並行抓音檔與歌詞（只抓 limit 首，聊天室流程要快）
  var fetched = await Promise.all(tracks.map(async function(tr, i) {
    var audioUrl = '';
    var lyrics = '';
    if (typeof _fetchNeteaseAudioUrl === 'function') {
      try { audioUrl = (await _fetchNeteaseAudioUrl(tr.id)) || ''; } catch (e) { audioUrl = ''; }
    }
    if (!audioUrl) return null;
    if (typeof _fetchNeteaseLyric === 'function') {
      try { lyrics = (await _fetchNeteaseLyric(tr.id)) || ''; } catch (e) { lyrics = ''; }
    }
    return {
      id:        _tbNewId(i),
      title:     tr.name || 'Unknown',
      artist:    tr.artist || 'Unknown',
      cover:     tr.cover || '',
      lyrics:    lyrics,
      audioUrl:  audioUrl,
      audioName: tr.name || '',
      source:    'chat',
      platform:  'netease',
      neteaseId: String(tr.id)
    };
  }));

  var songs = fetched.filter(Boolean);
  if (!songs.length) {
    return {
      ok: false, reason: 'noplayable',
      message: _tbT('together.noPlayableTracks',
        'No playable tracks found. The audio URLs may be unavailable due to regional restrictions.')
    };
  }

  var t = _tbTogether();
  if (!t) return { ok: false, reason: 'notready' };
  for (var j = songs.length - 1; j >= 0; j--) t.songs.unshift(songs[j]);
  t.songIndex = 0;
  t.currentIndex = 0;

  var first = songs[0];
  return {
    ok: true,
    type: 'listen',
    mediaId: first.id,
    title: first.title,
    artist: first.artist,
    cover: first.cover,
    subtitle: first.artist || '',
    count: songs.length,
    url: link.url || '',
    platform: 'netease'
  };
}

async function _tbImportBilibili(link) {
  if (link.isShort) {
    return {
      ok: false, reason: 'biliShort',
      message: _tbT('together.biliShort',
        'Short b23.tv links are not supported — please paste the full Bilibili URL.')
    };
  }
  if (link.kind === 'bangumi') {
    return {
      ok: false, reason: 'biliBangumi',
      message: _tbT('together.biliBangumi',
        'Season / episode links cannot be embedded. Copy the BV id from the address bar and paste again.')
    };
  }
  if (!link.id || !/^(BV[0-9A-Za-z]{10}|av\d+)$/.test(link.id)) {
    return { ok: false, reason: 'biliId', message: 'Could not identify Bilibili video ID.' };
  }

  var t = _tbTogether();
  if (!t) return { ok: false, reason: 'notready' };

  var video = {
    id:        _tbNewId(0),
    title:     link.id,
    source:    'bili',
    biliUrl:   link.url || ('https://www.bilibili.com/video/' + link.id),
    biliVid:   link.id,
    thumb:     '',
    localUrl:  '',
    localKey:  '',
    localName: ''
  };
  t.videos.unshift(video);
  t.videoIndex = 0;

  return {
    ok: true,
    type: 'watch',
    mediaId: video.id,
    title: video.title,
    subtitle: 'Bilibili · ' + link.id,
    cover: '',
    count: 1,
    url: video.biliUrl,
    platform: 'bilibili'
  };
}

// ══════════════════════════════════════════════
// 房間（state.together.room）
// ══════════════════════════════════════════════

function _tbKindKey(type) {
  if (type === 'watch') return 'together.inviteWatch';
  if (type === 'read')  return 'together.inviteRead';
  return 'together.inviteListen';
}

function _tbDefaultInviteLine(payload) {
  var fallback = payload && payload.type === 'watch'
    ? 'This one looks fun — watch it with me?'
    : (payload && payload.type === 'read'
      ? "Let's read this one together."
      : 'I found a song — want to listen together?');
  return _tbT(_tbKindKey(payload && payload.type), fallback);
}

/**
 * 建立 / 覆寫目前房間。
 * @param {object} payload 匯入摘要
 * @param {string} charId  邀請的角色（房間主人）
 * @param {string} [chatId] 房間所屬聊天室（群聊時是群組 id；省略時用 charId）
 * @returns {object|null} room
 */
function openRoom(payload, charId, chatId) {
  var t = _tbTogether();
  if (!t || !payload) return null;
  var room = {
    active:      true,
    type:        payload.type || 'listen',
    mediaId:     payload.mediaId || '',
    title:       payload.title || '',
    cover:       payload.cover || '',
    subtitle:    payload.subtitle || payload.artist || '',
    url:         payload.url || '',
    platform:    payload.platform || '',
    startedAt:   Date.now(),
    ownerCharId: charId || '',
    chatId:      chatId || charId || ''
  };
  t.room = room;
  if (typeof saveState === 'function') saveState();
  _tbLog('room opened:', room.type, room.title);
  return room;
}

function _tbRoomPayload() {
  var t = _tbTogether();
  if (!t || !t.room || !t.room.active) return null;
  var r = t.room;
  return {
    type: r.type, mediaId: r.mediaId, title: r.title, cover: r.cover,
    subtitle: r.subtitle, url: r.url, platform: r.platform,
    charId: r.ownerCharId, chatId: r.chatId || r.ownerCharId || '', count: 1
  };
}

// ══════════════════════════════════════════════
// 邀請卡片訊息
// ══════════════════════════════════════════════

/**
 * 在聊天室推入一張 together-invite 卡片（由角色發出）。
 * @param {string} charId   聊天室 id（群聊時是群組 id）
 * @param {object} payload  匯入摘要
 * @param {string} [text]   邀請語（省略時用模板）
 * @param {string} [senderId] 發話角色 id（群聊用來標記是誰邀請的）
 * @returns {object|null} 訊息物件
 */
function postInvite(charId, payload, text, senderId) {
  var s = _tbState();
  if (!s || !charId || !payload) return null;
  if (!s.chats) s.chats = {};
  if (!Array.isArray(s.chats[charId])) s.chats[charId] = [];

  var msg = {
    id:        (typeof uid === 'function') ? uid() : ('tg_invite_' + Date.now()),
    role:      'assistant',
    type:      'together-invite',
    content:   text || _tbDefaultInviteLine(payload),
    together: {
      type:     payload.type || 'listen',
      mediaId:  payload.mediaId || '',
      title:    payload.title || '',
      cover:    payload.cover || '',
      subtitle: payload.subtitle || payload.artist || '',
      url:      payload.url || '',
      platform: payload.platform || '',
      count:    payload.count || 1,
      charId:   senderId || charId,
      by:       'char'
    },
    timestamp: Date.now()
  };
  if (senderId) msg.senderId = senderId;
  s.chats[charId].push(msg);

  if (typeof saveState === 'function') saveState();
  if (s.currentCharId === charId && typeof renderChat === 'function') {
    try { renderChat(); } catch (e) {}
  }
  _tbLog('invite posted:', msg.together.title);
  return msg;
}

// 使用者主動邀請：預設邀請語（卡片上的那句）
function _tbUserInviteAsk(payload) {
  var type = (payload && payload.type) || 'listen';
  if (type === 'watch') return _tbT('together.userInviteWatch', 'Watch this with me?');
  if (type === 'read')  return _tbT('together.userInviteRead',  'Read this one with me?');
  return _tbT('together.userInviteListen', 'Want to listen to this together?');
}

/**
 * 在聊天室推入一張「使用者發出」的 together-invite 卡片。
 * @param {string} chatId  單聊 / 群聊 id
 * @param {object} payload 媒體摘要（type / mediaId / title / cover …）
 * @param {string} [text]  卡片上的邀請語（省略時用模板）
 * @returns {object|null} 訊息物件
 */
function postUserInvite(chatId, payload, text) {
  var s = _tbState();
  if (!s || !chatId || !payload) return null;
  if (!s.chats) s.chats = {};
  if (!Array.isArray(s.chats[chatId])) s.chats[chatId] = [];

  var msg = {
    id:        (typeof uid === 'function') ? uid() : ('tg_uinvite_' + Date.now()),
    role:      'user',
    type:      'together-invite',
    content:   text || _tbUserInviteAsk(payload),
    together: {
      type:     payload.type || 'listen',
      mediaId:  payload.mediaId || '',
      title:    payload.title || '',
      cover:    payload.cover || '',
      subtitle: payload.subtitle || payload.artist || '',
      url:      payload.url || '',
      platform: payload.platform || '',
      count:    payload.count || 1,
      charId:   payload.charId || '',
      by:       'user'
    },
    timestamp: Date.now()
  };
  s.chats[chatId].push(msg);

  if (typeof saveState === 'function') saveState();
  if (s.currentCharId === chatId && typeof renderChat === 'function') {
    try { renderChat(); } catch (e) {}
  }
  _tbLog('user invite posted:', msg.together.title);
  return msg;
}

// 把 AI 回覆整理成單句邀請語
function _tbCleanLine(raw) {
  var s = String(raw || '').trim();
  if (!s) return '';
  s = s.split('\n').map(function(x) { return x.trim(); }).filter(Boolean)[0] || ''; // i18n-ignore
  s = s.replace(/^(邀请语|邀請語|回复|回覆|台词|台詞)[:：]\s*/, '');
  s = s.replace(/^["'“”「『（(【\s]+/, '').replace(/["'“”」』）)】\s]+$/, '');
  if (s.length > 60) s = s.slice(0, 60);
  return s;
}

// 場景 C：主動邀請的模板句（AI 不可用 / 逾時時用）
function _tbInviteFallbackLine(payload, opts) {
  opts = opts || {};
  var type = (payload && payload.type) || 'listen';
  var trigger = opts.trigger || '';

  if (trigger === 'mood') {
    if (type === 'watch')  return _tbT('together.inviteMoodWatch',  'You seem a little down — I found something silly to watch. Come relax with me?');
    if (type === 'read')   return _tbT('together.inviteMoodRead',   "I found something I think you'd like. Read a bit with me?");
    return _tbT('together.inviteMoodListen', 'I picked a few soft songs. Listen with me for a bit?');
  }
  if (trigger === 'gap') {
    if (type === 'watch')  return _tbT('together.inviteGapWatch',  "It's been a while since we watched anything together — want to start something?");
    if (type === 'read')   return _tbT('together.inviteGapRead',   "We haven't read together in ages. Pick up a book with me?");
    return _tbT('together.inviteGapListen', "It's been a while. Want to listen to something together?");
  }
  return _tbDefaultInviteLine(payload);
}

/**
 * 讓角色用自己的人設說一句邀請語；AI 不可用 / 逾時時退回模板。
 * @param {string} charId
 * @param {object} payload 匯入摘要（type / title / artist / count …）
 * @param {{trigger?:string, mood?:object, gapH?:number}} [opts]
 *        trigger: 'mood'（察覺心情低落）｜'gap'（很久沒回覆）｜''（貼連結被動邀請）
 */
async function generateInviteLine(charId, payload, opts) {
  opts = opts || {};
  var fallback = _tbInviteFallbackLine(payload, opts);
  try {
    var s = _tbState();
    if (!s) return fallback;
    var api = (s.apis || []).find(function(a) { return a.id === s.activeApiId; });
    if (!api || !api.url || !api.model || typeof sendChat !== 'function') return fallback;
    var ch = (s.characters || []).find(function(c) { return c.id === charId; });
    if (!ch) return fallback;

    // ★ 非同步預取記憶檢索（Embedding 優先）→ buildSystemPrompt 內同步讀取
    if (typeof prefetchMemoryContext === 'function') {
      try { await prefetchMemoryContext(charId); } catch (e) {}
    }

    var persona = '';
    if (typeof buildSystemPrompt === 'function') {
      try { persona = String(buildSystemPrompt(ch, s.worldbooks, s.stickers) || ''); } catch (e) { persona = ''; }
      if (persona.length > 6000) persona = persona.slice(0, 6000);
    }

    var kind = payload.type === 'watch' ? 'Watch Together（一起看影片）'
      : (payload.type === 'read' ? 'Read Together（一起看小說）' : 'Listen Together（一起聽音樂）');
    var detail = '《' + (payload.title || '') + '》'
      + (payload.artist ? ' — ' + payload.artist : (payload.subtitle ? ' — ' + payload.subtitle : ''))
      + (payload.count > 1 ? '（共 ' + payload.count + ' 首）' : '');

    // 場景 C：把「為什麼現在想邀請」講給模型聽，邀請語才不會像隨機廣告
    var reason = '';
    if (opts.trigger === 'mood') {
      var m = opts.mood || {};
      reason = '你察覺到對方最近心情不太好' +
        (m.zh ? '（' + m.zh + (m.intensity ? '，強度 ' + m.intensity + '/5' : '') + '）' : '') + '。\n' +
        '你想用「一起做點輕鬆的事」陪他，而不是安慰或說教；不要提「心情記錄」「系統」「資料」。\n';
    } else if (opts.trigger === 'gap') {
      reason = '你們已經大約 ' + (opts.gapH || 0) + ' 小時沒有好好說話了，是你自己忽然想找他。\n';
    }

    var langHint = (s.lang === 'en')
      ? 'Reply in English only.'
      : '請用中文回覆。';

    var sys = (persona ? persona + '\n\n' : '') +
      '[Together 主動邀請]\n' +
      '你想邀請對方一起用 ' + kind + '，內容是：' + detail + '。\n' +
      reason +
      '現在要在聊天室主動發一張 Together 邀請卡片（你已經把內容放進去了）。\n' +
      '規則：維持角色人設與說話習慣；只輸出一句邀請語（像傳訊息，可以有點試探、有點不好意思）；' +
      '不要引號、不要旁白、不要動作描寫；30 字以內。' + langHint;

    var userHint = opts.trigger
      ? '（你決定主動傳訊息邀請他一起用 Together）'
      : '（對方剛在聊天室貼了連結，你已經把它加進 Together 了）';

    var reply = await _tbWithTimeout(sendChat(api, [
      { role: 'system', content: sys },
      { role: 'user', content: userHint }
    ], { suppressErrorModal: true }), TOGETHER_BRIDGE_AI_TIMEOUT);

    var line = _tbCleanLine(reply);
    if (line) return line;
  } catch (e) {
    _tbLog('invite line failed:', e && e.message);
  }
  return fallback;
}

// ══════════════════════════════════════════════
// 房間內即時回饋（場景 B — together-reaction）
// ══════════════════════════════════════════════

// 默念式短評模板（80% 走這裡，零 API 成本）
var _TG_REACT_TEMPLATES = {
  lyric: {
    en: [
      'This part is so good…',
      'Oh — I love this line.',
      'Mm, that melody.',
      'Listen to this bit.',
      'This line always gets me.',
      'Such a nice harmony here.'
    ],
    zh: [
      '這段好有感覺…',
      '好聽。',
      '嗯，就是這句。',
      '這旋律好舒服。',
      '這句歌詞有點東西。',
      '這個和聲好好聽。'
    ]
  },
  watch: {
    en: ['Oh, this scene.', 'I like this part.', 'Wait — watch this.'],
    zh: ['這場景不錯。', '我喜歡這段。', '等等，看這裡。']
  },
  read: {
    en: ['This paragraph…', 'I like this line.', 'Hm, interesting.'],
    zh: ['這段文字…', '我喜歡這句。', '嗯，有意思。']
  }
};

function _tbReactionTemplate(kind) {
  var bucket = _TG_REACT_TEMPLATES[kind] || _TG_REACT_TEMPLATES.lyric;
  return _tbPick(_tbIsZh() ? bucket.zh : bucket.en);
}

// 節流狀態：每個聊天室一份
var _tbReactState = {};

function _tbReactSlot(chatId) {
  if (!_tbReactState[chatId]) {
    _tbReactState[chatId] = { trackKey: '', count: 0, nextAt: 0, lastLine: '' };
  }
  return _tbReactState[chatId];
}

/** 清掉節流（測試 / 換房間時用；不傳 chatId 就全清） */
function resetReactionThrottle(chatId) {
  if (chatId) { delete _tbReactState[chatId]; return; }
  _tbReactState = {};
}

/**
 * 把一則回饋寫進聊天室（type: 'together-reaction'）。
 * @param {string} chatId
 * @param {{text:string, kind?:string, source?:string, line?:string,
 *          song?:string, mediaId?:string, charId?:string}} info
 * @returns {object|null} 訊息物件
 */
function postReaction(chatId, info) {
  var s = _tbState();
  if (!s || !chatId || !info) return null;
  var text = String(info.text || '').trim();
  if (!text) return null;
  if (!s.chats) s.chats = {};
  if (!Array.isArray(s.chats[chatId])) s.chats[chatId] = [];

  var ownerId = info.charId || '';
  var msg = {
    id:        (typeof uid === 'function') ? uid() : ('tg_react_' + Date.now()),
    role:      'assistant',
    type:      'together-reaction',
    content:   text,
    together: {
      kind:    info.kind || 'lyric',
      source:  info.source || 'template',
      line:    _tbTruncate(info.line || '', TOGETHER_BRIDGE_REACT_LINE_MAX),
      song:    info.song || '',
      mediaId: info.mediaId || '',
      charId:  ownerId
    },
    timestamp: Date.now()
  };
  if (ownerId && ownerId !== chatId) msg.senderId = ownerId;
  s.chats[chatId].push(msg);

  if (typeof saveState === 'function') saveState();
  if (s.currentCharId === chatId && typeof renderChat === 'function') {
    try { renderChat(); } catch (e) {}
  }
  _tbLog('reaction posted:', msg.together.source, text);
  return msg;
}

/**
 * 播放中偵測到新的歌詞行 / 影片段落時呼叫。
 * 混合策略：80% 模板、20% AI；節流 20–30 秒、單曲上限 6 則。
 * @param {{type?:string, line?:string, song?:string, artist?:string,
 *          songId?:string, mediaId?:string, playing?:boolean}} ctx
 * @returns {Promise<object|null>} 已寫入的訊息（沒發送則 null）
 */
async function maybeReact(ctx) {
  var s = _tbState();
  if (!s || !ctx) return null;
  if (ctx.playing === false) return null;          // 暫停中不發

  var t = _tbTogether();
  if (!t || !t.room || !t.room.active) return null;

  var chatId = t.room.chatId || s.currentCharId || '';
  if (!chatId) return null;

  var line = String(ctx.line || '').trim();
  if (!line) return null;

  // ── 節流 ──
  var slot = _tbReactSlot(chatId);
  var trackKey = String(ctx.songId || ctx.mediaId || t.room.mediaId || '') +
                 '|' + String(ctx.song || t.room.title || '');
  if (slot.trackKey !== trackKey) {
    slot.trackKey = trackKey;
    slot.count = 0;
  }
  var now = Date.now();
  if (now < slot.nextAt) return null;              // 距上一則太近
  if (line === slot.lastLine) return null;         // 同一句不重複
  if (slot.count >= TOGETHER_BRIDGE_REACT_MAX_PER_TRACK) return null;

  // 先佔用時段，避免 AI 回覆途中被下一行歌詞重入
  slot.count++;
  slot.lastLine = line;
  slot.nextAt = now + TOGETHER_BRIDGE_REACT_MIN_MS +
                Math.floor(Math.random() * TOGETHER_BRIDGE_REACT_JITTER_MS);

  var charId = t.room.ownerCharId || s.currentCharId || '';
  var kind   = ctx.type || 'lyric';
  var text   = '';
  var source = 'template';

  if (Math.random() < TOGETHER_BRIDGE_REACT_AI_CHANCE) {
    text = await generateReactionLine(charId, ctx, line);
    if (text) source = 'ai';
  }
  if (!text) {
    text = _tbReactionTemplate(kind);
    source = 'template';
  }
  if (!text) return null;

  return postReaction(chatId, {
    text:    text,
    source:  source,
    kind:    kind,
    line:    line,
    song:    ctx.song || t.room.title || '',
    mediaId: ctx.songId || ctx.mediaId || t.room.mediaId || '',
    charId:  charId
  });
}

async function generateReactionLine(charId, ctx, line) {
  var s = _tbState();
  if (!s) return '';
  var api = (s.apis || []).find(function(a) { return a.id === s.activeApiId; });
  if (!api || !api.url || !api.model || typeof sendChat !== 'function') return '';
  var ch = (s.characters || []).find(function(c) { return c.id === charId; });
  if (!ch) return '';

  // ★ 非同步預取記憶檢索（Embedding 優先）→ buildSystemPrompt 內同步讀取
  if (typeof prefetchMemoryContext === 'function') {
    try { await prefetchMemoryContext(charId); } catch (e) {}
  }

  var persona = '';
  if (typeof buildSystemPrompt === 'function') {
    try { persona = String(buildSystemPrompt(ch, s.worldbooks, s.stickers) || ''); } catch (e) { persona = ''; }
    if (persona.length > 6000) persona = persona.slice(0, 6000);
  }

  ctx = ctx || {};
  var kindLabel = ctx.type === 'watch' ? 'Watch Together（一起看影片）'
    : (ctx.type === 'read' ? 'Read Together（一起看小說）' : 'Listen Together（一起聽音樂）');
  var songLine = ctx.song ? ('《' + ctx.song + '》' + (ctx.artist ? ' — ' + ctx.artist : '')) : '';

  var sys = (persona ? persona + '\n\n' : '') +
    '[Together 即時回饋]\n' +
    '你和對方正一起用 ' + kindLabel + (songLine ? ' 聽 ' + songLine : '') + '。\n' +
    '目前這句歌詞：「' + _tbTruncate(line, 60) + '」。\n' +
    '用角色自己的口吻，低聲說一句感想（像對身邊的人輕聲說，不是在發表演說）。\n' +
    '規則：維持人設；只輸出一句；不要引號、不要旁白、不要動作描寫；20 字以內；不要重述整句歌詞。' +
    (_tbIsZh() ? '請用中文回覆。' : 'Reply in English only.');

  try {
    var reply = await _tbWithTimeout(sendChat(api, [
      { role: 'system', content: sys },
      { role: 'user', content: '（音樂正在播放，你輕聲說了句什麼）' }
    ], { suppressErrorModal: true }), TOGETHER_BRIDGE_AI_TIMEOUT);
    return _tbTruncate(_tbCleanLine(reply), 60);
  } catch (e) {
    _tbLog('reaction line failed:', e && e.message);
    return '';
  }
}

// ══════════════════════════════════════════════
// AI 主動發起 Together（場景 C — together-invite）
// ══════════════════════════════════════════════

// 同一個聊天室同時只跑一次邀請流程
var _tbInviteBusy = {};

/** 最後一則「使用者」訊息的時間（判斷「很久沒有回覆」用） */
function _tbLastUserMsgTs(charId) {
  var s = _tbState();
  var list = (s && s.chats && s.chats[charId]) || [];
  for (var i = list.length - 1; i >= 0; i--) {
    var m = list[i];
    if (m && m.role === 'user' && m.timestamp) return m.timestamp;
  }
  return 0;
}

/** state.together.inviteState 的正規化存取（每個角色一份冷卻記錄） */
function _tbInviteSlot(charId) {
  var t = _tbTogether();
  if (!t) return null;
  if (!t.inviteState || typeof t.inviteState !== 'object') t.inviteState = {};
  var slot = t.inviteState[charId];
  if (!slot || typeof slot !== 'object') {
    slot = { lastAt: 0, lastTrigger: '', count: 0, lastFailAt: 0 };
    t.inviteState[charId] = slot;
  }
  if (typeof slot.lastAt !== 'number') slot.lastAt = 0;
  if (typeof slot.count !== 'number') slot.count = 0;
  if (typeof slot.lastTrigger !== 'string') slot.lastTrigger = '';
  if (typeof slot.lastFailAt !== 'number') slot.lastFailAt = 0;
  return slot;
}

/**
 * 最近是否心情低落（mood.js 有載入才算）。
 * 先看最新一筆，再看近三天平均（多次輕度低落也算）。
 */
function _tbRecentLowMood(charId) {
  if (typeof moodGetLatest !== 'function' || typeof moodIsLow !== 'function') return null;
  var entry = null;
  try { entry = moodGetLatest(charId); } catch (e) { entry = null; }
  if (!entry || !entry.ts) return null;
  if (Date.now() - entry.ts > TOGETHER_BRIDGE_INVITE_MOOD_LOOKBACK) return null;

  var low = false;
  try { low = !!moodIsLow(entry); } catch (e) { low = false; }
  if (!low && typeof moodTrend === 'function') {
    try {
      var tr = moodTrend(3, charId);
      if (tr && tr.count >= 2 && tr.avg <= -0.6) low = true;
    } catch (e) {}
  }
  return low ? entry : null;
}

/** 把 state.together 的媒體整理成邀請卡片吃的 payload（不含房間） */
function _tbMediaPool() {
  var t = _tbTogether();
  if (!t) return [];
  var pool = [];

  (t.songs || []).forEach(function(sg) {
    if (!sg || !sg.id || !sg.title) return;
    pool.push({
      type: 'listen', mediaId: sg.id, title: sg.title,
      subtitle: sg.artist || '', cover: sg.cover || '',
      platform: sg.platform || (sg.neteaseId ? 'netease' : 'local'),
      url: sg.neteaseId ? ('https://music.163.com/#/song?id=' + sg.neteaseId) : '',
      count: 1
    });
  });

  (t.videos || []).forEach(function(v) {
    if (!v || !v.id) return;
    if (!v.title && !v.biliVid && !v.localName) return;
    pool.push({
      type: 'watch', mediaId: v.id,
      title: v.title || v.biliVid || v.localName || 'Video',
      subtitle: v.biliVid ? ('Bilibili · ' + v.biliVid) : (v.localName || ''),
      cover: v.thumb || '',
      platform: v.source === 'bili' ? 'bilibili' : 'local',
      url: v.biliUrl || '', count: 1
    });
  });

  (t.novels || []).forEach(function(n) {
    if (!n || !n.id || !n.title) return;
    pool.push({
      type: 'read', mediaId: n.id, title: n.title,
      subtitle: '', cover: '', platform: 'local', url: '', count: 1
    });
  });

  return pool;
}

/**
 * 回傳目前資料庫裡可邀請的媒體（給聊天室「一起聽 / 一起看 / 一起讀」選單用）。
 * @param {string} [type] 'listen' | 'watch' | 'read'（省略時回全部）
 * @returns {Array<object>} 邀請卡片用的 payload 陣列
 */
function listMedia(type) {
  var pool = _tbMediaPool();
  if (!type) return pool;
  return pool.filter(function(p) { return p.type === type; });
}

/**
 * 隨機挑一個現有媒體。
 * @param {string} [preferType] 'listen' | 'watch' | 'read'（該類別有東西才優先）
 */
function pickInviteMedia(preferType) {
  var pool = _tbMediaPool();
  if (!pool.length) return null;
  if (preferType) {
    var sub = pool.filter(function(p) { return p.type === preferType; });
    if (sub.length) pool = sub;
  }
  return pool[Math.floor(Math.random() * pool.length)] || null;
}

/** 使用者沒有任何媒體時，匯入一組預設的輕鬆連結（失敗回 null） */
async function _tbImportRelaxMedia() {
  if (!TOGETHER_BRIDGE_RELAX_LINKS.length) return null;
  var start = Math.floor(Math.random() * TOGETHER_BRIDGE_RELAX_LINKS.length);
  for (var i = 0; i < TOGETHER_BRIDGE_RELAX_LINKS.length; i++) {
    var url = TOGETHER_BRIDGE_RELAX_LINKS[(start + i) % TOGETHER_BRIDGE_RELAX_LINKS.length];
    var link = null;
    try { link = detectLink(url); } catch (e) { link = null; }
    if (!link) continue;
    var res = null;
    try {
      res = await importLink(link, { limit: TOGETHER_BRIDGE_INVITE_IMPORT_LIMIT });
    } catch (e) {
      _tbLog('relax import failed:', e && e.message);
      res = null;
    }
    if (res && res.ok) return res;
  }
  return null;
}

/**
 * 判斷「現在該不該主動邀請」——純同步、不發請求、不寫 state（除 inviteState 正規化）。
 * @param {string} [charId] 預設 state.currentCharId
 * @param {{force?:boolean, trigger?:string}} [opts]
 *        force：跳過開關 / 冷卻 / 觸發條件 / 機率（手動測試用）
 *        trigger：指定 'mood' 或 'gap'（省略時自動判斷，心情優先）
 * @returns {{ok:boolean, reason?:string, charId?:string, trigger?:string,
 *            gapH?:number, mood?:object|null}}
 */
function inviteOpportunity(charId, opts) {
  opts = opts || {};
  var s = _tbState();
  var cid = charId || (s && s.currentCharId) || '';
  if (!s || !cid) return { ok: false, reason: 'no-char' };

  var cfg = null;
  try {
    cfg = (typeof getCharConfig === 'function')
      ? getCharConfig(cid)
      : ((s.charConfig && s.charConfig[cid]) || null);
  } catch (e) { cfg = null; }
  if (!opts.force && !(cfg && cfg.aiTogetherInvite)) return { ok: false, reason: 'disabled' };

  var t = _tbTogether();
  if (!t) return { ok: false, reason: 'notready' };

  // 群聊先不主動邀請（邀請卡需要明確的 sender 歸屬）
  if (!opts.force) {
    try {
      if (typeof getGroupById === 'function' && getGroupById(cid)) return { ok: false, reason: 'group' };
    } catch (e) {}
  }

  // 已經在房間裡 → 不需要再邀請
  if (!opts.force && t.room && t.room.active) return { ok: false, reason: 'room-active' };

  // 才剛邀請過 → 冷卻中
  var slot = _tbInviteSlot(cid);
  var now = Date.now();
  if (!opts.force && slot && slot.lastAt && now - slot.lastAt < TOGETHER_BRIDGE_INVITE_COOLDOWN_MS) {
    return { ok: false, reason: 'cooldown' };
  }
  // 上次失敗（沒媒體 / 出錯）→ 一小時內先不再試，避免每輪都打外部 API
  if (!opts.force && slot && slot.lastFailAt && now - slot.lastFailAt < TOGETHER_BRIDGE_INVITE_RETRY_MS) {
    return { ok: false, reason: 'retry-wait' };
  }

  // 完全沒聊過天 → 先不主動（避免對陌生人發卡片）
  var chat = (s.chats && s.chats[cid]) || [];
  if (!opts.force && !chat.length) return { ok: false, reason: 'no-history' };

  var moodEntry = (opts.trigger === 'gap') ? null : _tbRecentLowMood(cid);
  var lastUser  = _tbLastUserMsgTs(cid);
  var gapH      = lastUser ? Math.max(0, Math.round((now - lastUser) / 3600000)) : 0;
  var gapLimit  = Math.round(TOGETHER_BRIDGE_INVITE_GAP_MS / 3600000);

  var trigger = opts.trigger || '';
  if (!trigger) {
    if (moodEntry) trigger = 'mood';
    else if (gapH >= gapLimit) trigger = 'gap';
  }
  if (!trigger && !opts.force) return { ok: false, reason: 'no-trigger', gapH: gapH };

  // 不是每次檢查都發，避免像鬧鐘
  if (!opts.force) {
    var chance = (trigger === 'mood') ? TOGETHER_BRIDGE_INVITE_CHANCE_MOOD
      : (trigger === 'gap' ? TOGETHER_BRIDGE_INVITE_CHANCE_GAP : 0);
    if (Math.random() > chance) return { ok: false, reason: 'skip-roll', trigger: trigger, gapH: gapH };
  }

  return {
    ok: true,
    charId: cid,
    trigger: trigger || 'manual',
    gapH: gapH,
    mood: moodEntry ? {
      key: moodEntry.mood,
      zh: moodEntry.moodZh || '',
      intensity: moodEntry.intensity || 3,
      note: moodEntry.note || ''
    } : null
  };
}

/**
 * 讓角色主動發起 Together：挑媒體（或匯入預設輕鬆連結）→ 開房間 → 生成邀請語 → 發卡片。
 * 卡片本身走既有的 together-invite（點「進入 Together」就能進房）。
 * @param {{charId?:string, chatId?:string, force?:boolean, trigger?:string,
 *          payload?:object}} [opts]
 * @returns {Promise<{ok:boolean, reason?:string, trigger?:string, payload?:object,
 *                    message?:object, line?:string}>}
 */
async function maybeInviteTogether(opts) {
  opts = opts || {};
  var gate = inviteOpportunity(opts.charId, opts);
  if (!gate.ok) return gate;

  var cid = gate.charId;
  if (_tbInviteBusy[cid]) return { ok: false, reason: 'busy' };
  _tbInviteBusy[cid] = true;

  try {
    var payload = opts.payload || null;
    if (!payload) {
      // 心情低落時偏好「一起看點輕鬆的」，其餘就從現有媒體隨機挑
      var prefer = (gate.trigger === 'mood' && Math.random() < 0.5) ? 'watch' : '';
      payload = pickInviteMedia(prefer);
    }
    if (!payload) {
      try {
        payload = await _tbWithTimeout(_tbImportRelaxMedia(), TOGETHER_BRIDGE_AI_TIMEOUT);
      } catch (e) {
        _tbLog('default media import timed out:', e && e.message);
        payload = null;
      }
    }
    if (!payload) {
      var failSlot = _tbInviteSlot(cid);
      if (failSlot) failSlot.lastFailAt = Date.now();
      if (typeof saveState === 'function') saveState();
      return { ok: false, reason: 'no-media', trigger: gate.trigger };
    }

    var chatId = opts.chatId || cid;
    openRoom(payload, cid, chatId);

    var line = await generateInviteLine(cid, payload, {
      trigger: gate.trigger, mood: gate.mood, gapH: gate.gapH
    });
    var msg = postInvite(chatId, payload, line, chatId === cid ? '' : cid);

    var slot = _tbInviteSlot(cid);
    if (slot) {
      slot.lastAt = Date.now();
      slot.lastTrigger = gate.trigger;
      slot.count = (slot.count || 0) + 1;
    }
    if (typeof saveState === 'function') saveState();

    _tbLog('invite posted:', gate.trigger, payload.title);
    return { ok: !!msg, trigger: gate.trigger, gapH: gate.gapH, payload: payload, message: msg, line: line };
  } catch (e) {
    _tbLog('invite failed:', e && e.message);
    var errSlot = _tbInviteSlot(cid);
    if (errSlot) {
      errSlot.lastFailAt = Date.now();
      if (typeof saveState === 'function') saveState();
    }
    return { ok: false, reason: 'error', error: String((e && e.message) || e) };
  } finally {
    _tbInviteBusy[cid] = false;
  }
}

// ══════════════════════════════════════════════
// 進入房間（卡片按鈕）
// ══════════════════════════════════════════════

function _tbFindMessage(msgId) {
  var s = _tbState();
  if (!s || !msgId || !s.chats) return null;
  var cid = s.currentCharId;
  var list = cid ? s.chats[cid] : null;
  if (Array.isArray(list)) {
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === msgId) return list[i];
    }
  }
  var keys = Object.keys(s.chats);
  for (var k = 0; k < keys.length; k++) {
    var arr = s.chats[keys[k]];
    if (!Array.isArray(arr)) continue;
    for (var j = 0; j < arr.length; j++) {
      if (arr[j] && arr[j].id === msgId) return arr[j];
    }
  }
  return null;
}

// 進入 Watch 房間後盡量讓影片直接開始（瀏覽器 autoplay 政策下屬 best-effort）
function _tbTryPlayVideo(attempt) {
  attempt = attempt || 0;
  var t = _tbTogether();
  if (!t) return;
  var v = (t.videos || [])[t.videoIndex | 0];
  if (!v) return;

  if (v.source === 'bili') {
    var fr = null;
    try {
      if (typeof document !== 'undefined' && document.querySelector) {
        fr = document.querySelector('#togetherWatch .tg-video-screen iframe');
      }
    } catch (e) { fr = null; }
    if (fr && fr.src && fr.src.indexOf('autoplay=0') > -1) {
      fr.src = fr.src.replace('autoplay=0', 'autoplay=1');
    }
    return;
  }

  // 本地影片：IDB object URL 是非同步的，等 <video> 出現後再播
  if (typeof _tgVideoEl !== 'undefined' && _tgVideoEl) {
    try {
      var p = _tgVideoEl.play();
      if (p && typeof p.catch === 'function') p.catch(function() {});
    } catch (e) {}
    return;
  }
  if (attempt < 12) {
    setTimeout(function() { _tbTryPlayVideo(attempt + 1); }, 250);
  }
}

// 對應媒體被刪掉時退回「目前選取的那個」
function _tbActivate(payload) {
  var t = _tbTogether();
  if (!t || !payload) return;

  try {
    if (payload.type === 'watch') {
      if (typeof switchTogetherTab === 'function') switchTogetherTab('watch');
      var videos = t.videos || [];
      var vi = -1;
      for (var a = 0; a < videos.length; a++) { if (videos[a].id === payload.mediaId) { vi = a; break; } }
      if (vi < 0) vi = (t.videoIndex | 0) || 0;
      if (typeof tgSelectVideo === 'function') tgSelectVideo(vi);
      else if (typeof _renderWatchContent === 'function') _renderWatchContent();
      _tbTryPlayVideo(0);
      return;
    }

    if (payload.type === 'read') {
      if (typeof switchTogetherTab === 'function') switchTogetherTab('read');
      var novels = t.novels || [];
      var ni = -1;
      for (var b = 0; b < novels.length; b++) { if (novels[b].id === payload.mediaId) { ni = b; break; } }
      if (ni < 0) ni = (t.novelIndex | 0) || 0;
      if (typeof tgSelectNovel === 'function') tgSelectNovel(ni);
      else if (typeof _renderReadContent === 'function') _renderReadContent();
      return;
    }

    // listen（預設）
    if (typeof switchTogetherTab === 'function') switchTogetherTab('listen');
    var songs = t.songs || [];
    var si = -1;
    for (var c = 0; c < songs.length; c++) { if (songs[c].id === payload.mediaId) { si = c; break; } }
    if (si < 0) si = (t.songIndex | 0) || 0;
    if (!songs.length) return;

    t.songIndex = si;
    t.currentIndex = si;
    if (typeof saveState === 'function') saveState();

    if (typeof _tgLoadSong === 'function')      _tgLoadSong(si, true);
    else if (typeof tgPlayAt === 'function')    tgPlayAt(si);
  } catch (e) {
    _tbLog('activate failed:', e && e.message);
  }
}

/**
 * 卡片按鈕：進入 Together 房間並開始播放。
 * @param {string} msgId  together-invite 訊息的 id
 */
function enterRoom(msgId) {
  var s = _tbState();
  if (!s) return;
  // 多選模式下點氣泡是「選取」，不要跳畫面
  try {
    if (typeof bubbleState !== 'undefined' && bubbleState && bubbleState.multiMode) return;
  } catch (e) {}

  var msg = _tbFindMessage(msgId);
  var payload = (msg && msg.together) || _tbRoomPayload();
  if (!payload) {
    if (typeof openTogether === 'function') { try { openTogether(); } catch (e) {} }
    return;
  }

  var charId = (payload.charId) || s.currentCharId || '';
  openRoom(payload, charId);

  if (typeof openTogether === 'function') {
    try { openTogether(); } catch (e) { _tbLog('openTogether failed:', e && e.message); }
  } else if (typeof nav === 'function') {
    try { nav('screen-together'); } catch (e) {}
  }

  // 等 initTogether() / 面板顯示後再切媒體（requestAnimationFrame 不一定存在於舊 WebView）
  setTimeout(function() { _tbActivate(payload); }, 80);
}

// ══════════════════════════════════════════════
// 聊天室入口
// ══════════════════════════════════════════════

var _tbBusy = {};   // charId -> true（避免同一個聊天室重複匯入）

// 群聊時由第一個成員代表發邀請
function _tbResolveInviter(charId) {
  var s = _tbState();
  if (!s) return charId;
  try {
    if (typeof getGroupById === 'function') {
      var grp = getGroupById(charId);
      if (grp && Array.isArray(grp.members) && grp.members.length) {
        var m = (s.characters || []).find(function(c) { return c.id === grp.members[0]; });
        if (m) return m.id;
      }
    }
  } catch (e) {}
  return charId;
}

/**
 * sendMessage() 的掛鉤：偵測連結 → 匯入 → 建房間 → 角色發邀請卡片。
 * @returns {Promise<object|null>} 匯入結果
 */
async function onUserMessage(charId, text) {
  var link = detectLink(text);
  if (!link || !charId) return null;
  if (_tbBusy[charId]) { _tbLog('busy, skip this link'); return null; }
  _tbBusy[charId] = true;

  try {
    _tbToast(_tbT('together.importing', 'Importing to Together…'));

    var res;
    try {
      res = await importLink(link);
    } catch (e) {
      _tbLog('import failed:', e && e.message);
      res = { ok: false, reason: 'error', message: (e && e.message) || 'Import failed' };
    }

    if (!res || !res.ok) {
      _tbToast((res && res.message) || _tbT('together.importEmpty', 'Nothing playable was found in that link.'));
      return res || null;
    }

    var inviter = _tbResolveInviter(charId);
    openRoom(res, inviter, charId);

    var line = await generateInviteLine(inviter, res);
    postInvite(charId, res, line, inviter);

    _tbToast(_tbT('together.imported', 'Added to Together'));
    return res;
  } finally {
    _tbBusy[charId] = false;
  }
}

// ══════════════════════════════════════════════
// 全域匯出
// ══════════════════════════════════════════════
var TogetherBridge = {
  detectLink:           detectLink,
  importLink:           importLink,
  openRoom:             openRoom,
  postInvite:           postInvite,
  postUserInvite:       postUserInvite,
  listMedia:            listMedia,
  generateInviteLine:   generateInviteLine,
  onUserMessage:        onUserMessage,
  enterRoom:            enterRoom,
  getRoom:              _tbRoomPayload,
  // 場景 B：房間內即時回饋
  maybeReact:           maybeReact,
  postReaction:         postReaction,
  generateReactionLine: generateReactionLine,
  resetReactionThrottle: resetReactionThrottle,
  // 場景 C：AI 主動發起 Together
  inviteOpportunity:    inviteOpportunity,
  maybeInviteTogether:  maybeInviteTogether,
  pickInviteMedia:      pickInviteMedia
};

window.TogetherBridge = TogetherBridge;
window.togetherBridge = TogetherBridge;


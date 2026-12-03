// ========== chat-together-invite.js ==========
// ★ 使用者主動邀請：一起聽 / 一起看 / 一起讀（Together）
//    + 號選單 → 選擇媒體 → 送出邀請卡片 → AI 回覆（附「進入 Together」按鈕）

var _tgiKind = 'listen';   // 目前選擇的類別
var _tgiPool = [];         // 目前列表對應的媒體 payload
var _tgiBusy = false;      // 送出邀請 → AI 回覆流程中

function _tgiT(key, fallback) {
  try {
    if (typeof T === 'function') {
      var v = T(key);
      if (v && v !== key) return v;
    }
  } catch (e) {}
  return fallback || key;
}

function _tgiKindLabel(type) {
  if (type === 'watch') return _tgiT('together.watch', 'Watch Together');
  if (type === 'read')  return _tgiT('together.read',  'Read Together');
  return _tgiT('together.listen', 'Listen Together');
}

function _tgiKindSub(type) {
  if (type === 'watch') return _tgiT('together.pickSubWatch', 'Pick a video to watch together');
  if (type === 'read')  return _tgiT('together.pickSubRead',  'Pick a novel to read together');
  return _tgiT('together.pickSubListen', 'Pick a song to listen together');
}

function _tgiPlatformLabel(platform) {
  var p = String(platform || '');
  if (p === 'netease')  return 'NetEase';
  if (p === 'bilibili') return 'Bilibili';
  if (p === 'local')    return 'Local';
  return p;
}

function _tgiMediaList(type) {
  try {
    if (window.TogetherBridge && typeof TogetherBridge.listMedia === 'function') {
      return TogetherBridge.listMedia(type) || [];
    }
  } catch (e) {}
  return [];
}

// ── 列表渲染 ──
function _tgiRenderList() {
  var list = document.getElementById('tgpList');
  var empty = document.getElementById('tgpEmpty');
  if (!list) return;

  if (!_tgiPool.length) {
    list.innerHTML = '';
    list.style.display = 'none';
    if (empty) {
      empty.style.display = 'block';
      var et = document.getElementById('tgpEmptyTitle');
      var es = document.getElementById('tgpEmptySub');
      var eb = document.getElementById('tgpOpenTogetherBtn');
      if (et) et.textContent = _tgiT('together.pickEmptyTitle', 'Nothing here yet');
      if (es) es.textContent = _tgiT('together.pickEmpty', 'Please add something in Together first');
      if (eb) eb.textContent = _tgiT('together.pickOpen', 'Open Together');
    }
    return;
  }

  list.style.display = '';
  if (empty) empty.style.display = 'none';

  list.innerHTML = _tgiPool.map(function(p, i) {
    var desc = [];
    if (p.subtitle) desc.push(p.subtitle);
    var pf = _tgiPlatformLabel(p.platform);
    if (pf) desc.push(pf);

    return '<div class="tgp-item" onclick="pickTogetherInviteMedia(' + i + ')">' +
      '<div class="tgp-thumb">' + _tgInviteCoverHtml(p) + '</div>' +
      '<div class="tgp-meta">' +
        '<div class="tgp-name">' + esc(p.title || '') + '</div>' +
        (desc.length ? '<div class="tgp-desc">' + esc(desc.join(' · ')) + '</div>' : '') +
      '</div>' +
      '<svg class="tgp-chevron" viewBox="0 0 12 12"><path d="M4 2l4 4-4 4"/></svg>' +
    '</div>';
  }).join('');
}

// ── 開啟 / 關閉選擇媒體面板 ──
function openTogetherInvitePicker(type) {
  try { if (typeof closePlusMenu === 'function') closePlusMenu(); } catch (e) {}

  var chatId = (typeof state !== 'undefined' && state) ? state.currentCharId : '';
  if (!chatId) return;

  if (typeof isGroupChat === 'function' && isGroupChat(chatId)) {
    showToast(_tgiT('together.groupUnsupported', 'Together invites are not available in group chats'));
    return;
  }

  _tgiKind = (type === 'watch' || type === 'read') ? type : 'listen';
  _tgiPool = _tgiMediaList(_tgiKind);

  var titleEl = document.getElementById('tgpTitle');
  var subEl   = document.getElementById('tgpSub');
  if (titleEl) titleEl.textContent = _tgiKindLabel(_tgiKind);
  if (subEl)   subEl.textContent   = _tgiKindSub(_tgiKind);

  _tgiRenderList();

  var ov = document.getElementById('tgpOverlay');
  var sh = document.getElementById('tgpSheet');
  if (ov) ov.classList.add('show');
  if (sh) sh.classList.add('show');
}

function closeTogetherInvitePicker() {
  var ov = document.getElementById('tgpOverlay');
  var sh = document.getElementById('tgpSheet');
  if (ov) ov.classList.remove('show');
  if (sh) sh.classList.remove('show');
}

// 選了某一項 → 送出邀請
function pickTogetherInviteMedia(index) {
  var payload = _tgiPool[index | 0];
  if (!payload) return;
  sendUserTogetherInvite(_tgiKind, payload);
}

/**
 * 送出「使用者發出」的 Together 邀請卡，並觸發一次 AI 回覆。
 * @param {string} type 'listen' | 'watch' | 'read'
 * @param {object} payload 媒體摘要（TogetherBridge.listMedia 的項目）
 * @returns {object|null} 已寫入的訊息
 */
function sendUserTogetherInvite(type, payload) {
  var chatId = (typeof state !== 'undefined' && state) ? state.currentCharId : '';
  if (!chatId || !payload) return null;

  if (_tgiBusy) {
    showToast(_tgiT('together.inviteBusy', 'Still replying — try again in a moment'));
    return null;
  }

  closeTogetherInvitePicker();

  if (typeof isGroupChat === 'function' && isGroupChat(chatId)) {
    showToast(_tgiT('together.groupUnsupported', 'Together invites are not available in group chats'));
    return null;
  }

  var bridge = window.TogetherBridge;
  if (!bridge || typeof bridge.postUserInvite !== 'function') return null;

  var msg = bridge.postUserInvite(chatId, payload);
  if (!msg) return null;

  // chat-ai.js 會讀這個指示：注入「接受 / 傲嬌拒絕」的系統提示，並在回覆掛上按鈕
  window.__togetherInviteDirective = {
    charId:  chatId,
    payload: payload,
    msgId:   msg.id,
    kind:    type || payload.type || 'listen',
    at:      Date.now()
  };

  _tgiBusy = true;
  setTimeout(function() {
    var p = null;
    try {
      if (typeof triggerResponse === 'function') p = triggerResponse();
    } catch (e) {
      console.warn('[TogetherInvite] triggerResponse failed:', e);
    }
    if (p && typeof p.finally === 'function') {
      p.finally(function() { _tgiBusy = false; });
    } else {
      setTimeout(function() { _tgiBusy = false; }, 3000);
    }
  }, 320);

  return msg;
}

/**
 * 給 chat-ai.js 注入的系統提示：使用者邀請角色一起聽 / 看 / 讀。
 * @param {{payload:object, kind?:string}} directive
 * @returns {string} 可直接接在 system prompt 後面的區塊
 */
function buildTogetherInviteReplyBlock(directive) {
  var payload = (directive && directive.payload) || null;
  if (!payload) return '';

  var type = payload.type || (directive && directive.kind) || 'listen';
  // i18n-ignore-start
  var kindZh = type === 'watch' ? '一起看影片（Watch Together）'
    : (type === 'read' ? '一起看小說（Read Together）' : '一起聽音樂（Listen Together）');
  var kindEn = type === 'watch' ? 'Watch Together'
    : (type === 'read' ? 'Read Together' : 'Listen Together');
  var detail = '《' + (payload.title || '') + '》' +
    (payload.subtitle ? ' — ' + payload.subtitle : '');

  var zh = true;
  try { zh = !(typeof state !== 'undefined' && state && state.lang === 'en'); } catch (e) { zh = true; }

  if (zh) {
    return '[Together 邀請回覆]\n' +
      '使用者邀請你一起' + kindZh + '，內容是：' + detail + '。\n' +
      '請根據你的角色人設，給出「同意」或「傲嬌地拒絕（其實心裡願意）」的回應：\n' +
      '- 可以爽快答應，也可以嘴硬、嫌麻煩、先假裝沒興趣，但不要冷漠地把對方推開。\n' +
      '- 用角色平常傳訊息的口吻與長度，只輸出你要說的話。\n' +
      '- 不要提到「邀請卡片」「按鈕」「系統」這些字眼；不要旁白或動作描寫。\n' +
      '請用中文回覆。';
    // i18n-ignore-end
  }

  return '[Together invitation reply]\n' +
    'The user invited you to ' + kindEn + ' — ' + detail + '.\n' +
    'Reply in character: either accept happily, or tsundere-style refuse while clearly still wanting to come.\n' +
    '- Keep it the length of a normal text message; only output what you say.\n' +
    '- Never mention the invite card, buttons, or any system/feature names; no narration or action lines.\n' +
    'Reply in English only.';
}

// ══════════════════════════════════════════════
// 全域匯出
// ══════════════════════════════════════════════
window.openTogetherInvitePicker      = openTogetherInvitePicker;
window.closeTogetherInvitePicker     = closeTogetherInvitePicker;
window.pickTogetherInviteMedia       = pickTogetherInviteMedia;
window.sendUserTogetherInvite        = sendUserTogetherInvite;
window.buildTogetherInviteReplyBlock = buildTogetherInviteReplyBlock;


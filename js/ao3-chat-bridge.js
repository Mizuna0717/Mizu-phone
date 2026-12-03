// ========== js/ao3-chat-bridge.js ==========
// AO3 ⇄ 聊天室：分享卡片（★ 不自動觸發 AI）、群聊預取 read_fanfic、世界書 / 記憶聯動
// 依賴（全域）：state / saveState / uid / esc / escAttr / showToast / nav / renderChat /
//   triggerResponse（僅卡片上的手動按鈕用）/ openFicDetail / mcpToolReadFanfic / saveMemoryEntry
// 重要：分享後「絕不」呼叫 triggerResponse()，一律由使用者手動點「生成回覆」。

function _ao3ChatCurrentFic() {
  var id = window.currentFicId || null;
  if (!id) return null;
  return (state.fanfics || []).find(function (f) { return f && f.id === id; }) || null;
}

// —— 寫入卡片訊息（不觸發 AI）——
function postAo3FanficCard(chatId, fic) {
  if (!chatId || !fic) return null;
  if (!state.chats) state.chats = {};
  if (!Array.isArray(state.chats[chatId])) state.chats[chatId] = [];

  var msg = {
    id: (typeof uid === 'function') ? uid() : ('ao3_card_' + Date.now()),
    role: 'user',
    type: 'ao3-fanfic-card',
    content: '',
    ao3: {
      ficId: fic.id,
      title: fic.title || '',
      author: fic.authorName || T('ao3DefaultAuthorName'),
      cpName: fic.cpName || '',
      summary: fic.summary || '',
      tags: Array.isArray(fic.tags) ? fic.tags.slice(0, 6) : [],
      coverKind: 'mono'
    },
    timestamp: Date.now()
  };
  state.chats[chatId].push(msg);

  try { saveState(); } catch (e) {}
  if (state.currentCharId === chatId && typeof renderChat === 'function') {
    try { renderChat(); } catch (e) {}
  }
  return msg;
}

// —— 分享選擇器（角色 + 群聊）——
function _ao3PickRow(id, name, sub) {
  var initial = String(name || '?').trim().charAt(0) || '?';
  return '<div class="ao3-share-pick-item" data-chatid="' + escAttr(id) + '" onclick="confirmAo3Share(this.dataset.chatid)">' +
    '<span class="ao3-share-pick-avatar">' + esc(initial) + '</span>' +
    '<span class="ao3-share-pick-name">' + esc(name || '') + '</span>' +
    (sub ? '<span class="ao3-share-pick-sub">' + esc(sub) + '</span>' : '') +
    '</div>';
}

function openAo3SharePicker(fic) {
  if (!fic) { if (typeof showToast === 'function') showToast(T('ao3ChatBridgeToastfd21a3')); return; }
  window.__ao3ShareFic = fic;

  var overlay = document.createElement('div'); overlay.className = 'bottom-sheet-overlay'; overlay.id = 'ao3ShareOverlay';
  var sheet = document.createElement('div'); sheet.className = 'bottom-sheet'; sheet.id = 'ao3ShareSheet';

  var groups = (state.groups || []).filter(function (g) { return g && g.isGroup === true; });
  var chars = (state.characters || []);
  var rows = '';
  if (groups.length) {
    rows += '<div class="ao3-share-pick-label">' + T('ao3ShareGroupLabel') + '</div>';
    rows += groups.map(function (g) {
      return _ao3PickRow(g.id, g.name || T('forumHtml1bd909'), Tf('forumMemberCount', { n: (g.members || []).length }));
    }).join('');
  }
  if (chars.length) {
    rows += '<div class="ao3-share-pick-label">' + T('character') + '</div>';
    rows += chars.map(function (c) { return _ao3PickRow(c.id, c.name || T('character'), ''); }).join('');
  }
  if (!rows) rows = '<div style="padding:24px;text-align:center;color:#8e8e93;font-size:14px;">' + T('ao3ShareEmpty') + '</div>';

  sheet.innerHTML =
    '<div class="bottom-sheet-header">' +
      '<div style="font-size:18px;font-weight:700;">' + T('ao3Textabf3e7') + '</div>' +
      '<button class="bottom-sheet-close" onclick="closeAo3SharePicker()">' +
        '<svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" fill="none" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>' +
      '</button>' +
    '</div>' +
    '<div class="bottom-sheet-content">' + rows + '</div>';

  document.body.appendChild(overlay); document.body.appendChild(sheet);
  requestAnimationFrame(function () { overlay.classList.add('active'); sheet.classList.add('active'); });
  overlay.onclick = closeAo3SharePicker;
}

function closeAo3SharePicker() {
  var overlay = document.getElementById('ao3ShareOverlay');
  var sheet = document.getElementById('ao3ShareSheet');
  if (overlay) overlay.classList.remove('active');
  if (sheet) sheet.classList.remove('active');
  setTimeout(function () {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    if (sheet && sheet.parentNode) sheet.parentNode.removeChild(sheet);
  }, 300);
}

function confirmAo3Share(chatId) {
  var fic = window.__ao3ShareFic;
  if (!fic || !chatId) return;
  closeAo3SharePicker();
  postAo3FanficCard(chatId, fic);

  // 切到該聊天室，讓使用者手動點「生成回覆」
  state.currentCharId = chatId;
  try { if (typeof nav === 'function') nav('screen-chat'); } catch (e) {}
  try { if (typeof renderChat === 'function') renderChat(); } catch (e) {}
  if (typeof showToast === 'function') showToast(T('ao3ChatBridgeToast423cac'));

  // ★ 絕不自動呼叫 triggerResponse()。
}

function shareAo3Fanfic() {
  openAo3SharePicker(_ao3ChatCurrentFic());
}

// —— 群聊：生成回覆前，讓每位在場角色各取得一次 read_fanfic（正文＋評論）——
async function _ao3ResolveGroupFicContext(chatId) {
  try {
    var fid = '';
    var msgs = (state.chats && state.chats[chatId]) || [];
    for (var i = msgs.length - 1; i >= 0; i--) {
      var m = msgs[i];
      if (!m || m.role !== 'user') continue;
      if (m.type === 'ao3-fanfic-card' && m.ao3 && m.ao3.ficId) fid = m.ao3.ficId;
      break;
    }

    var fetcher = (typeof mcpToolReadFanfic === 'function') ? mcpToolReadFanfic : window.mcpToolReadFanfic;
    if (!fetcher) return null;

    var grp = (typeof getGroupById === 'function') ? getGroupById(chatId) : null;
    var members = (grp && grp.members) ? grp.members : [];
    var canonical = null;
    var seen = {};

    // 每個在場角色各執行一次（本地、便宜），以 ficId 去重只留一份 canonical
    for (var k = 0; k < members.length; k++) {
      var res = await fetcher(fid ? { ficId: fid } : {}, members[k]);
      if (res && res.ok && res.text) {
        var key = res.ficId || 'latest';
        if (!seen[key]) { seen[key] = true; if (!canonical) canonical = res; }
      }
    }
    if (!canonical) {
      var r2 = await fetcher(fid ? { ficId: fid } : {}, null);
      if (r2 && r2.ok && r2.text) canonical = r2;
    }
    if (!canonical) return null;
    return { ficId: canonical.ficId, title: canonical.title, text: canonical.text };
  } catch (e) {
    console.warn('[AO3] group fic context failed:', e);
    return null;
  }
}

// —— 一鍵聯動：寫進記憶（stm）——
function _ao3FicCharId(fic) {
  if (fic && fic.charId) return fic.charId;
  var cp = String((fic && fic.cpName) || '');
  var name = cp.split('×').length > 1 ? cp.split('×')[1].trim() : '';
  var ch = (state.characters || []).find(function (c) { return c.name === name; });
  return ch ? ch.id : ((state.characters && state.characters[0]) ? state.characters[0].id : '');
}

function saveFicToMemory() {
  var fic = _ao3ChatCurrentFic();
  if (!fic) { if (typeof showToast === 'function') showToast(T('ao3ChatBridgeToastfd21a3')); return; }
  if (typeof saveMemoryEntry !== 'function') { if (typeof showToast === 'function') showToast(T('ao3ChatBridgeToastfd45d0')); return; }

  var charId = _ao3FicCharId(fic);
  if (!charId) { if (typeof showToast === 'function') showToast(T('ao3ChatBridgeToastd64d79')); return; }

  // i18n-ignore-start
  var body = '同人作品《' + (fic.title || '') + '》：' + (fic.summary || '');
  var chaps = fic.chapters || [];
  if (chaps.length) body += '\n' + String(chaps[0].content || '').slice(0, 800);

  saveMemoryEntry(charId, 'stm', '同人：' + (fic.title || '未命名'), body, { aiLogged: true });
  // i18n-ignore-end
  if (typeof showToast === 'function') showToast(T('ao3ChatBridgeToast43e5e3'));
}

// —— 一鍵聯動：收進世界書（預設全域「AO3 靈感庫」）——
function saveFicToWorldbook() {
  var fic = _ao3ChatCurrentFic();
  if (!fic) { if (typeof showToast === 'function') showToast(T('ao3ChatBridgeToastfd21a3')); return; }
  if (!Array.isArray(state.worldbooks)) state.worldbooks = [];

  // i18n-ignore-start
  var book = state.worldbooks.find(function (w) { return w && w.name === 'AO3 靈感庫'; });
  if (!book) {
    book = { id: 'wb_ao3_' + Date.now(), name: 'AO3 靈感庫', isGlobal: true, trigger: 'always', content: '', entries: [] };
    state.worldbooks.push(book);
  }
  if (!Array.isArray(book.entries)) book.entries = [];

  var kw = fic.title || '同人設定';
  var content = '世界觀/AU：' + (fic.summary || '');
  if (fic.tags && fic.tags.length) content += '\n標籤：' + fic.tags.join('、');
  book.entries.push({ keyword: kw, keywords: [kw], content: content, trigger: 'always' });
  // i18n-ignore-end

  try { saveState(); } catch (e) {}
  if (typeof showToast === 'function') showToast(T('ao3ChatBridgeToast16990b'));
}

// ══════════════════════════════════════════════
// 全域匯出
// ══════════════════════════════════════════════
window.postAo3FanficCard = postAo3FanficCard;
window.openAo3SharePicker = openAo3SharePicker;
window.closeAo3SharePicker = closeAo3SharePicker;
window.confirmAo3Share = confirmAo3Share;
window.shareAo3Fanfic = shareAo3Fanfic;
window._ao3ResolveGroupFicContext = _ao3ResolveGroupFicContext;
window.saveFicToMemory = saveFicToMemory;
window.saveFicToWorldbook = saveFicToWorldbook;

// ========== chat-bubbles.js ==========
// All bubble builder functions

function wrapBubble(side, avHtml, inner) {
  return '<div class="msg-row ' + side + '"><div class="msg-avatar">' + avHtml + '</div>' + inner + '</div>';
}

function buildVoiceBubble(content) {
  return '<div class="msg-bubble voice" onclick="toggleVoiceText(this)">' +
    '<div class="voice-row">' +
    '<svg viewBox="0 0 20 20"><polygon points="4,2 18,10 4,18" fill="currentColor" stroke="none"/></svg>' +
    '<div class="voice-wave">' + makeWaveBars() + '</div></div>' +
    '<div class="voice-text">' + esc(content) + '</div></div>';
}

function buildStickerBubble(url) {
  return '<div class="msg-bubble sticker-msg"><img src="' + url + '"></div>';
}

function buildTransferBubble(amount, note, msgId, isSent, status) {
  var h = '<div class="msg-bubble transfer-msg"><div class="transfer-card">';
  h += '<div class="tc-label">' + T('transfer') + '</div>';
  h += '<div class="tc-amount">\u00A5' + esc(String(amount)) + '</div>';
  if (note) h += '<div class="tc-note">' + esc(note) + '</div>';
  if (status) {
    var label = status === 'accepted' ? 'Accepted' : 'Declined';
    h += '<div class="transfer-status ' + status + '">' + label + '</div>';
  } else if (isSent) {
    h += '<div class="transfer-status pending">Pending</div>';
  } else {
    h += '<div class="transfer-actions">';
    h += '<button class="ta-accept" onclick="event.stopPropagation();acceptTransfer(\'' + msgId + '\')">Accept</button>';
    h += '<button class="ta-decline" onclick="event.stopPropagation();declineTransfer(\'' + msgId + '\')">Decline</button>';
    h += '</div>';
  }
  h += '</div></div>';
  return h;
}

function buildSimImageBubble(content) {
  return '<div class="msg-bubble sim-image-msg"><div class="sim-image-box">' +
    '<svg viewBox="0 0 28 28"><rect x="2" y="2" width="24" height="24" rx="4" stroke-dasharray="3 2" stroke="#c7c7cc" stroke-width="1.3" fill="none"/>' +
    '<path d="M8 14h12M14 8v12" stroke="#c7c7cc" stroke-width="1.3" fill="none"/></svg>' +
    '<div class="sim-desc">' + esc(content) + '</div></div></div>';
}

// ══════════════════════════════════════════════
//  Together 邀請卡片（Phase 2）
// ══════════════════════════════════════════════
function _tgInviteIconSvg(type) {
  if (type === 'watch') {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9l5 3-5 3z"/></svg>';
  }
  if (type === 'read') {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M3 5h6a3 3 0 013 3v11s-1.5-2-4-2H3z"/><path d="M21 5h-6a3 3 0 00-3 3v11s1.5-2 4-2h5z"/></svg>';
  }
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/><path d="M12 4v2M12 18v2M4 12h2M18 12h2"/></svg>';
}

function _tgInviteCoverHtml(info) {
  var url = String((info && info.cover) || '');
  if (/^https?:\/\//i.test(url) || /^data:image\//i.test(url)) {
    return '<img src="' + esc(url) + '" alt="">';
  }
  return _tgInviteIconSvg((info && info.type) || 'listen');
}

// ★ AO3 同人文分享卡片（黑白灰極簡）
function buildAo3FanficBubble(msg) {
  var a = (msg && msg.ao3) || {};
  var id = String((msg && msg.id) || '').replace(/[^A-Za-z0-9_-]/g, '');
  var ficId = escAttr(a.ficId || '');
  var title = String(a.title || 'Untitled');
  var author = String(a.author || a.authorName || T('ao3DefaultAuthorName'));
  var cp = String(a.cpName || '');
  var summary = String(a.summary || '');
  var tags = Array.isArray(a.tags) ? a.tags : [];
  var initial = (title.trim().charAt(0) || 'AO3').toUpperCase();

  var h = '<div class="msg-bubble ao3-share-msg" data-msgid="' + id + '">';
  h += '<div class="ao3-share-card" data-ficid="' + ficId + '" onclick="event.stopPropagation(); openFicDetail(this.dataset.ficid)">';
  h += '<div class="ao3-share-cover"><span class="ao3-share-cover-ini">' + esc(initial) + '</span>' +
       '<span class="ao3-share-cover-label">AO3</span></div>';
  h += '<div class="ao3-share-body">';
  h += '<div class="ao3-share-title">' + esc(title) + '</div>';
  h += '<div class="ao3-share-meta">' + esc(author) + (cp ? ' · ' + esc(cp) : '') + '</div>';
  if (summary) h += '<div class="ao3-share-summary">' + esc(summary) + '</div>';
  if (tags.length) {
    h += '<div class="ao3-share-tags">' +
      tags.slice(0, 4).map(function (t) { return '<span>' + esc(t) + '</span>'; }).join('') +
      '</div>';
  }
  h += '</div>';
  h += '<button type="button" class="ao3-share-reply-btn" onclick="event.stopPropagation(); triggerResponse()">' + T('chatBubblesHtmld23fc7') + '</button>';
  h += '</div></div>';
  return h;
}

// ★ 論壇帖子分享卡片（黑白灰極簡，可點開原帖）
function buildForumPostBubble(msg) {
  var f = (msg && msg.forum) || {};
  var id = String((msg && msg.id) || '').replace(/[^A-Za-z0-9_-]/g, '');
  var postId = String(f.postId || '');
  var title = String(f.title || T('chatBubblesNoTitle'));
  var author = String(f.author || T('forumAnonymousNetizen'));
  var cat = String(f.categoryName || T('forumCategoryGeneral'));
  var content = String(f.content || f.summary || '');
  var summary = content.length > 180 ? content.slice(0, 180) + '…' : content;
  var comments = Array.isArray(f.comments) ? f.comments : [];
  var top = comments.slice(0, 3);
  var total = f.commentCount || comments.length || 0;
  var initial = (title.trim().charAt(0) || T('chatBubblesForumInitial')).toUpperCase();
  var safePostId = postId.replace(/[^A-Za-z0-9_-]/g, '');

  var h = '<div class="msg-bubble forum-share-msg" data-msgid="' + id + '">';
  h += '<div class="forum-share-card"' + (safePostId ? ' onclick="event.stopPropagation(); if(typeof openForumPost===\'function\') openForumPost(\'' + safePostId + '\')"' : '') + '>';
  h += '<div class="forum-share-cover"><span class="forum-share-cover-ini">' + esc(initial) + '</span>' +
       '<span class="forum-share-cover-label">' + T('chatBubblesHtmldb35b4') + '</span></div>';
  h += '<div class="forum-share-body">';
  h += '<div class="forum-share-cat">' + esc(cat) + '</div>';
  h += '<div class="forum-share-title">' + esc(title) + '</div>';
  h += '<div class="forum-share-meta">' + esc(author) + ' · ' + Tf('chatBubblesCommentCount', { n: total }) + '</div>';
  if (summary) h += '<div class="forum-share-summary">' + esc(summary) + '</div>';
  if (top.length) {
    h += '<div class="forum-share-comments">' + top.map(function (c) {
      return '<div class="forum-share-comment"><b>' + esc(c.author || T('forumNetizen')) + '</b>: ' +
        esc(String(c.content || '').slice(0, 60)) + '</div>';
    }).join('') + '</div>';
  }
  h += '</div>';
  h += '<button type="button" class="forum-share-reply-btn" onclick="event.stopPropagation(); triggerResponse()">' + T('chatBubblesHtmld23fc7') + '</button>';
  h += '</div></div>';
  return h;
}

function buildTogetherInviteBubble(msg) {
  var info = (msg && msg.together) || {};
  var type = info.type || 'listen';
  // ★ 使用者主動邀請：改成「你邀請對方一起…」的視角
  var isUserInvite = (info.by === 'user') || (msg && msg.role === 'user');
  var typeSuffix = type === 'watch' ? 'Watch' : (type === 'read' ? 'Read' : 'Listen');
  var labelKey = (isUserInvite ? 'together.youInvite' : 'together.') + typeSuffix;

  var label = '';
  try { label = T(labelKey) || ''; } catch (e) { label = ''; }
  if (!label || label === labelKey) {
    label = isUserInvite
      ? ('You invited them to ' + typeSuffix.toLowerCase())
      : (type === 'watch' ? 'Watch Together' : (type === 'read' ? 'Read Together' : 'Listen Together'));
  }

  var enterLabel = '';
  try { enterLabel = T('together.enterRoom') || ''; } catch (e) { enterLabel = ''; }
  if (!enterLabel || enterLabel === 'together.enterRoom') enterLabel = 'Enter Together';

  var platform = String(info.platform || '');
  if (platform === 'netease')      platform = 'NetEase';
  else if (platform === 'bilibili') platform = 'Bilibili';
  else if (platform === 'local')    platform = 'Local';

  var title = String(info.title || 'Together');
  var sub   = String(info.subtitle || '');
  if (info.count > 1) {
    var countLabel = info.count + ' tracks';
    sub = sub ? (sub + ' · ' + countLabel) : countLabel;
  }
  var line  = (msg && msg.content) ? String(msg.content) : '';
  // id 只留安全字元（會進 HTML 屬性裡的 onclick）
  var id    = String((msg && msg.id) || '').replace(/[^A-Za-z0-9_-]/g, '');

  var h = '<div class="msg-bubble together-invite-msg" data-msgid="' + id + '" data-bubbleid="' + id + '">';
  h += '<div class="tgi-card">';
  h += '<div class="tgi-head"><span class="tgi-label">' + esc(label) + '</span>' +
       (platform ? '<span class="tgi-badge">' + esc(platform) + '</span>' : '') + '</div>';
  h += '<div class="tgi-body">';
  h += '<div class="tgi-cover">' + _tgInviteCoverHtml(info) + '</div>';
  h += '<div class="tgi-info"><div class="tgi-title">' + esc(title) + '</div>' +
       (sub ? '<div class="tgi-sub">' + esc(sub) + '</div>' : '') + '</div>';
  h += '</div>';
  if (line) h += '<div class="tgi-line">' + esc(line) + '</div>';
  h += '<button type="button" class="tgi-enter" onclick="event.stopPropagation();togetherBridge.enterRoom(\'' + id + '\')">' +
       esc(enterLabel) + '</button>';
  h += '</div></div>';
  return h;
}

// ★ 使用者邀請 → AI 回覆：文字氣泡 + 下方「進入 Together」按鈕
function buildTogetherReplyBubble(msg) {
  var info = (msg && msg.together) || {};
  var type = info.type || 'listen';
  var labelKey = type === 'watch' ? 'together.watch' : (type === 'read' ? 'together.read' : 'together.listen');

  var label = '';
  try { label = T(labelKey) || ''; } catch (e) { label = ''; }
  if (!label || label === labelKey) {
    label = type === 'watch' ? 'Watch Together' : (type === 'read' ? 'Read Together' : 'Listen Together');
  }

  var enterLabel = '';
  try { enterLabel = T('together.enterRoom') || ''; } catch (e) { enterLabel = ''; }
  if (!enterLabel || enterLabel === 'together.enterRoom') enterLabel = 'Enter Together';

  var title = String(info.title || '');
  var capText = label + (title ? ' · 《' + title + '》' : '');
  // id 只留安全字元（會進 HTML 屬性裡的 onclick）
  var id = String((msg && msg.id) || '').replace(/[^A-Za-z0-9_-]/g, '');
  var trans = (msg && msg.translation)
    ? '<div class="msg-translation show">' + esc(msg.translation) + '</div>'
    : '';

  var h = '<div class="msg-bubble together-reply-msg" data-msgid="' + id + '" data-bubbleid="' + id + '">';
  h += '<div class="tgi-reply-cap">' + _tgInviteIconSvg(type) +
       '<span class="tgi-reply-cap-text">' + esc(capText) + '</span></div>';
  h += fmtMsg((msg && msg.content) || '') + trans;
  h += '<button type="button" class="tgi-reply-btn" onclick="event.stopPropagation();togetherBridge.enterRoom(\'' + id + '\')">' +
       _tgInviteIconSvg(type) + '<span>' + esc(enterLabel) + '</span></button>';
  h += '</div>';
  return h;
}

function buildTogetherReactionBubble(msg) {
  var info = (msg && msg.together) || {};
  var text = (msg && msg.content) ? String(msg.content) : '';
  var ref  = String(info.line || '');
  var REF_MAX = 40;   // 卡片引用歌詞的最長字數（與 together-bridge 的 TOGETHER_BRIDGE_REACT_LINE_MAX 一致）
  if (ref.length > REF_MAX) ref = ref.slice(0, REF_MAX - 1) + '…';
  // id 只留安全字元（會進 HTML 屬性）
  var id   = String((msg && msg.id) || '').replace(/[^A-Za-z0-9_-]/g, '');

  var h = '<div class="msg-bubble together-reaction-msg" data-msgid="' + id + '" data-bubbleid="' + id + '">';
  h += '<span class="tgr-icon">' + _tgReactionIconSvg(info.kind) + '</span>';
  h += '<div class="tgr-body">';
  if (ref) h += '<div class="tgr-ref">\u300C' + esc(ref) + '\u300D</div>';
  h += '<div class="tgr-text">' + esc(text) + '</div>';
  h += '</div></div>';
  return h;
}

function _tgReactionIconSvg(kind) {
  if (kind === 'watch') {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M10 10l4 2-4 2z"/></svg>';
  }
  if (kind === 'read') {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 5h6a2 2 0 012 2v12s-1-2-3-2H4z"/><path d="M20 5h-6a2 2 0 00-2 2v12s1-2 3-2h5z"/></svg>';
  }
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/></svg>';
}

function buildImageBubble(msg) {
  // 兼容旧调用（传字符串）
  if (typeof msg === 'string') {
    return '<div class="msg-bubble image-msg"><img src="' + msg + '"></div>';
  }

  var src = msg.dataUrl || msg.content;
  var desc = _getImageDesc(msg);
  var msgId = msg.id;

  // ★ 有描述且处于"文字模式"→ 显示文字卡片
  if (msg._showText && desc) {
    return '<div class="msg-bubble image-msg image-msg-text" data-msgid="' + msgId + '"' +
      ' onclick="toggleImageText(event,\'' + msgId + '\')">' +
      '<div class="image-text-content">' + esc(desc) + '</div>' +
    '</div>';
  }

  return '<div class="msg-bubble image-msg" data-msgid="' + msgId + '"' +
    ' onclick="toggleImageText(event,\'' + msgId + '\')">' +
    '<img src="' + src + '">' +
  '</div>';
}

function buildTextBubble(content, msgId) {
  return '<div class="msg-bubble" data-msgid="' + msgId + '" onclick="showMsgPopover(event,\'' + msgId + '\')">' + fmtMsg(content) + '</div>';
}

function buildCallBubble(callType, msgId, isSent, callStatus, callDuration, extraAttr) {
  var isVideo = callType === 'video';
  var label = isVideo ? 'Video Call' : 'Voice Call';
  var icon = isVideo
    ? '<svg viewBox="0 0 20 20" class="call-type-icon"><rect x="2" y="5" width="11" height="10" rx="1.5" stroke="currentColor" stroke-width="1.5" fill="none"/><path d="M13 7.5l5-2.5v10l-5-2.5z" stroke="currentColor" stroke-width="1.5" fill="none"/></svg>'
    : '<svg viewBox="0 0 20 20" class="call-type-icon"><path d="M6.6 3H5A2 2 0 003 5c0 7.2 5.8 13 13 13a2 2 0 002-2v-1.6a1.5 1.5 0 00-1-1.4l-2.7-.8a1.5 1.5 0 00-1.5.4l-1 1A9.4 9.4 0 017.4 9l1-1a1.5 1.5 0 00.4-1.5l-.8-2.7A1.5 1.5 0 006.6 3z" stroke="currentColor" stroke-width="1.5" fill="none"/></svg>';
  var statusHtml = '';
  if (callStatus === 'ended') {
    statusHtml = '<div class="call-status ended">Duration ' + (callDuration || '00:00') + '</div>';
  } else if (callStatus === 'accepted') {
    statusHtml = '<div class="call-status accepted">Connected</div>';
  } else if (callStatus === 'declined') {
    statusHtml = '<div class="call-status declined">Declined</div>';
  } else if (callStatus === 'requesting') {
    statusHtml = '<div class="call-status requesting">Requesting</div>';
  } else if (!isSent && !callStatus) {
    statusHtml = '<div class="call-actions">' +
      '<button class="call-accept-btn" onclick="event.stopPropagation();acceptCall(\'' + msgId + '\')">Accept</button>' +
      '<button class="call-decline-btn" onclick="event.stopPropagation();declineCall(\'' + msgId + '\')">Decline</button>' +
      '</div>';
  }
  var labelText;
  if (isSent) {
    labelText = label;
  } else if (!callStatus) {
    var ch = state.characters.find(function(c) { return c.id === state.currentCharId; });
    labelText = (ch ? ch.name : 'Character') + ' invites ' + label;
  } else {
    labelText = label;
  }
  return '<div class="msg-bubble call-msg"' + (extraAttr || '') + '>' +
    '<div class="call-card"><div class="call-icon-wrap">' + icon + '</div>' +
    '<div class="call-info"><div class="call-label">' + labelText + '</div>' +
    statusHtml + '</div></div></div>';
}

function buildMsgExtraActions(msgId, isReceived, isRecalled) {
  return '';
}

// ═══════════════════════════════════════
//  ★ 图片消息：描述读取 / 点击切换 / 长按保护
// ═══════════════════════════════════════

// 从消息里提取纯文本描述（兼容新旧格式）
function _getImageDesc(msg) {
  if (!msg) return '';
  if (typeof msg.desc === 'string' && msg.desc.trim()) return msg.desc.trim();
  var c = (msg.content || '').trim();
  if (!c) return '';
  var m = c.match(/^\[图片[:：]\s*([\s\S]*?)\]$/);
  if (m) return m[1].trim();
  if (c === '[图片]' || /^\[图片（识别失败）\]$/.test(c) || /^\[图片识别中\.\.\.\]$/.test(c)) { // i18n-ignore
    return '';
  }
  return c;
}

// ★ 点击图片 ↔ 文字切换
function toggleImageText(event, msgId) {
  // 多选模式下不切换
  if (typeof bubbleState !== 'undefined' && bubbleState.multiMode) return;
  // 长按刚触发过，忽略这次 click（避免长按后误触）
  if (Date.now() - (window._lastLongPressTs || 0) < 800) return;
  if (event) event.stopPropagation();

  var msg = (state.chats[state.currentCharId] || []).find(function(m) { return m.id === msgId; });
  if (!msg) return;
  if (msg.type !== 'image') return;

  var desc = _getImageDesc(msg);
  if (!desc) {
    showToast(T('chatBubblesToast1393c8'));
    return;
  }
  msg._showText = !msg._showText;
  saveState();
  renderChat();
}

// ★ 记录长按时间（供 toggleImageText 检测）
window._lastLongPressTs = 0;

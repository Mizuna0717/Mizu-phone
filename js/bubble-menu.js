// ========== 12-bubble-menu.js ==========
// 依賴：02-state.js, 03-utils.js, 04-i18n.js, 05-ui.js, 07-prompt.js

let longPressTimer = null;
let longPressTarget = null;

function initBubbleLongPress(el, msgId) {
  if (el._bubbleBound) return;
  el._bubbleBound = true;

  el.addEventListener('touchstart', e => {
    longPressTarget = { el, msgId };

    // ★ 长按期间禁用选择 / callout（iOS 必需）
    //   注意：这里不能 preventDefault，否则会阻止滚动
    //   依赖 CSS 层 -webkit-touch-callout: none 来禁用系统菜单

    longPressTimer = setTimeout(() => {
      if (bubbleState.multiMode) return;
      // ★ 长按触发标志，供 touchend 使用
      window._bubbleLongPressTriggered = true;
      setTimeout(() => { window._bubbleLongPressTriggered = false; }, 300);
      showBubbleMenu(el, msgId);
    }, 500);
  }, { passive: false });

  el.addEventListener('touchend', e => {
    clearTimeout(longPressTimer);
    // ★ 如果长按刚触发过，阻止这次合成的 click
    if (window._bubbleLongPressTriggered) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, { passive: false });

  el.addEventListener('touchmove', () => {
    clearTimeout(longPressTimer);
  });

  el.addEventListener('contextmenu', e => {
    e.preventDefault();
    if (bubbleState.multiMode) return;
    showBubbleMenu(el, msgId);
  });

  el.addEventListener('click', e => {
    if (window._bubbleLongPressTriggered) {
      e.stopPropagation();
      e.preventDefault();
      return;
    }
    if (bubbleState.multiMode) {
      e.stopPropagation();
      const realId = getRealMsgId(msgId);
      toggleBubbleSelect(realId);
    }
  });
}

function getRealMsgId(msgId) {
  const m = msgId.match(/^(.+)__seg\d+$/);
  return m ? m[1] : msgId;
}

function showBubbleMenu(el, msgId) {
    window._lastLongPressTs = Date.now(); 
  const realId = getRealMsgId(msgId);
  const msg = (state.chats[state.currentCharId] || []).find(m => m.id === realId);
  if (!msg) return;

  const isSent = msg.role === 'user';
  const isReceived = msg.role === 'assistant';
  const sc = document.getElementById('screen-chat'), sr = sc.getBoundingClientRect();
  const br = el.getBoundingClientRect();
  const menu = document.getElementById('bubbleMenu');

  let items = '';

  // 引用
  items += `<div class="bm-item" onclick="quoteMsg('${realId}')"><svg viewBox="0 0 16 16"><path d="M4 8V5a4 4 0 018 0v1"/><path d="M2 8h5v6H2zM9 8h5v6H9z"/></svg>${T('quote')}</div>`;

  // 复制
  items += `<div class="bm-item" onclick="copyBubbleMsg('${msgId}')"><svg viewBox="0 0 16 16"><rect x="5" y="5" width="9" height="9" rx="1.5"/><path d="M5 11H3.5A1.5 1.5 0 012 9.5v-6A1.5 1.5 0 013.5 2h6A1.5 1.5 0 0111 3.5V5"/></svg>${T('copy')}</div>`;

  // 编辑
  items += `<div class="bm-item" onclick="startEditMsg('${msgId}')"><svg viewBox="0 0 16 16"><path d="M11 2l3 3M2 11v3h3L13 6l-3-3L2 11z"/></svg>${T('edit')}</div>`;

  // 收藏
  items += `<div class="bm-item" onclick="toggleBookmarkMsg('${realId}')"><svg viewBox="0 0 16 16"><path d="M3 1h10a1 1 0 011 1v13l-6-3-6 3V2a1 1 0 011-1z"/></svg>${T('bookmark')}</div>`;

  // 多选
  items += `<div class="bm-item" onclick="enterMultiSelect('${realId}')"><svg viewBox="0 0 16 16"><rect x="1" y="1" width="6" height="6" rx="1"/><rect x="9" y="1" width="6" height="6" rx="1"/><rect x="1" y="9" width="6" height="6" rx="1"/><rect x="9" y="9" width="6" height="6" rx="1"/></svg>${T('multiSelect')}</div>`;

  // 撤回（仅用户消息）
  if (isSent) {
    items += `<div class="bm-item danger" onclick="recallMsg('${realId}')"><svg viewBox="0 0 16 16"><path d="M3 8l3-3M3 8l3 3M3 8h10"/></svg>${T('recall')}</div>`;
  }

  // ★★★ 重回 / 重新生成（仅角色消息）★★★
  if (isReceived) {
    items += `<div class="bm-item" onclick="regenerateMsg('${realId}')"><svg viewBox="0 0 16 16"><path d="M2 8a6 6 0 0110.3-4.2"/><path d="M14 2v4h-4"/><path d="M14 8a6 6 0 01-10.3 4.2"/><path d="M2 14v-4h4"/></svg>重回</div>`;
  }

  // 删除
  items += `<div class="bm-item danger" onclick="deleteBubbleMsg('${msgId}')"><svg viewBox="0 0 16 16"><path d="M3 4h10M6 4V3a1 1 0 011-1h2a1 1 0 011 1v1M5 4v9a1 1 0 001 1h4a1 1 0 001-1V4"/></svg>${T('delete')}</div>`;

  menu.innerHTML = items;

  // 定位 — 兼容 sent / received
  let top = br.top - sr.top - menu.offsetHeight - 8;
  let left = isSent ? br.right - sr.left - 170 : br.left - sr.left;
  if (top < 60) top = br.bottom - sr.top + 8;
  if (left < 8) left = 8;
  if (left > sr.width - 170) left = sr.width - 170;
  menu.style.top = top + 'px';
  menu.style.left = left + 'px';
  menu.classList.add('open');
  document.getElementById('bubbleMenuOverlay').classList.add('show');
  window._bubbleMenuShownAt = Date.now();   // ★ 记录显示时间
}

function closeBubbleMenu() {
  document.getElementById('bubbleMenu').classList.remove('open');
  document.getElementById('bubbleMenuOverlay').classList.remove('show');
}

// ★ 安全关闭：菜单刚显示的 500ms 内忽略 click（防合成 click 误关）
function closeBubbleMenuSafe() {
  var shownAt = window._bubbleMenuShownAt || 0;
  if (Date.now() - shownAt < 500) {
    console.log('[bubbleMenu] 忽略最近 500ms 内的关闭请求（防误关）');
    return;
  }
  closeBubbleMenu();
}
window.closeBubbleMenuSafe = closeBubbleMenuSafe;

// ===== 引用 =====
function quoteMsg(msgId) {
  closeBubbleMenu();
  const msg = (state.chats[state.currentCharId] || []).find(m => m.id === msgId);
  if (!msg) return;
  const ch = state.characters.find(c => c.id === state.currentCharId);
  const name = msg.role === 'user' ? (typeof getCurrentUserMaskName === 'function' ? getCurrentUserMaskName() : (state.userProfile.name || 'User')) : (ch?.name || '');
  const text = (msg.content || '').slice(0, 60);
  bubbleState.quoteMsg = { id: msgId, name, text };
  document.getElementById('cqbText').innerHTML = `<span class="cqb-name">${esc(name)}</span> ${esc(text)}`;
  document.getElementById('chatQuoteBar').classList.add('show');
  document.getElementById('chatInput').focus();
}

function clearQuote() {
  bubbleState.quoteMsg = null;
  document.getElementById('chatQuoteBar').classList.remove('show');
}

// ===== 複製 =====
function copyBubbleMsg(msgId) {
  closeBubbleMenu();
  const segMatch = msgId.match(/^(.+)__seg(\d+)$/);
  if (segMatch) {
    const realId = segMatch[1];
    const segIdx = parseInt(segMatch[2]);
    const msg = (state.chats[state.currentCharId] || []).find(m => m.id === realId);
    if (!msg) return;
    const segs = parseReplySegments(msg.content, state.stickers || []);
    const seg = segs[segIdx];
    if (seg && seg.content) {
      navigator.clipboard?.writeText(seg.content).catch(() => {});
    }
  } else {
    const msg = (state.chats[state.currentCharId] || []).find(m => m.id === msgId);
    if (msg?.content) navigator.clipboard?.writeText(msg.content).catch(() => {});
  }
  showToast(T('copied'));
}

// ===== 編輯 =====
function startEditMsg(msgId) {
  closeBubbleMenu();
  const input = document.getElementById('editMsgInput');

  const segMatch = msgId.match(/^(.+)__seg(\d+)$/);
  if (segMatch) {
    const realId = segMatch[1];
    const segIdx = parseInt(segMatch[2]);
    const msg = (state.chats[state.currentCharId] || []).find(m => m.id === realId);
    if (!msg) return;
    const segs = parseReplySegments(msg.content, state.stickers || []);
    const targetSeg = segs[segIdx];
    if (!targetSeg || targetSeg.type !== 'text') { showToast(T('bubbleMenuToast89ef91')); return; }
    bubbleState.editingMsgId = msgId;
    input.value = targetSeg.content || '';
    input.placeholder = '';
    document.getElementById('editMsgModal').classList.add('show');
    setTimeout(() => input.focus(), 100);
    } else {
    const msg = (state.chats[state.currentCharId] || []).find(m => m.id === msgId);
    if (!msg) return;

    // ★ 真实图片：编辑描述
    if (msg.type === 'image') {
      bubbleState.editingMsgId = msgId;
      input.value = _getImageDesc(msg);
      input.placeholder = '';
      document.getElementById('editMsgModal').classList.add('show');
      setTimeout(() => input.focus(), 100);
      return;
    }

    // ★ 虚拟图片：编辑文字内容
    if (msg.type === 'simImage') {
      bubbleState.editingMsgId = msgId;
      input.value = msg.content || '';
      input.placeholder = '';
      document.getElementById('editMsgModal').classList.add('show');
      setTimeout(() => input.focus(), 100);
      return;
    }

    // 其他类型：原有的检查
    if (msg.type && msg.type !== 'text') { showToast(T('bubbleMenuToast89ef91')); return; }
    bubbleState.editingMsgId = msgId;
    input.value = msg.content || '';
    input.placeholder = '';
    document.getElementById('editMsgModal').classList.add('show');
    setTimeout(() => input.focus(), 100);
  }
}

// ===== 確認編輯 =====
function confirmEditMsg() {
  const newVal = document.getElementById('editMsgInput').value;
  const editId = bubbleState.editingMsgId;
  if (!editId) {
    closeModal('editMsgModal');
    return;
  }

  const segMatch = editId.match(/^(.+)__seg(\d+)$/);

  if (segMatch) {
    const realId = segMatch[1];
    const segIdx = parseInt(segMatch[2]);
    const msg = (state.chats[state.currentCharId] || []).find(m => m.id === realId);
    if (msg) {
      const segs = parseReplySegments(msg.content, state.stickers || []);
      if (segIdx >= 0 && segIdx < segs.length) {
        segs[segIdx].content = newVal;
        msg.content = segs.map(seg => {
          switch (seg.type) {
            case 'sticker':  return `[表情:${seg.name}]`;
            case 'voice':    return `[语音:${seg.content}]`;
            case 'transfer': return `[转账:${seg.amount}${seg.note ? ':' + seg.note : ''}]`;
            case 'simImage': return `[图片:${seg.content}]`;
            case 'call':     return `[通话:${seg.callType === 'video' ? '视频' : '语音'}]`;
            default:         return seg.content;
          }
        }).join('\n');
      }
    }
  } else {
    const msg = (state.chats[state.currentCharId] || []).find(m => m.id === editId);
    if (msg) {
      if (msg.type === 'image') {
        msg.desc = newVal;
        msg.content = newVal ? '[图片: ' + newVal + ']' : '[图片]';
        msg.edited = true;
      } else if (msg.type === 'simImage') {
        msg.content = newVal;
        msg.edited = true;
      } else {
        msg.content = newVal;
      }
    }
  }

  // ★ 关键：4 个步骤缺一不可
  bubbleState.editingMsgId = null;   // 1. 清编辑状态
  saveState();                       // 2. 落盘
  renderChat();                      // 3. 刷新聊天界面（即时看到改动）
  closeModal('editMsgModal');        // 4. 关闭弹窗
}

// ===== 撤回 =====
function recallMsg(msgId) {
  closeBubbleMenu();
  const msgs = state.chats[state.currentCharId] || [];
  const msg = msgs.find(m => m.id === msgId);
  if (msg) {
    msg.recalled = true;
    msg.originalContent = msg.content;
    msg.content = T('recalledMsg');
    msg.type = 'recalled';
    saveState();
    renderChat();
    showToast(T('recalled'));
  }
}

// ===== 刪除 =====
function deleteBubbleMsg(msgId) {
  closeBubbleMenu();
  const msgs = state.chats[state.currentCharId] || [];

  // ★ 检查是否带分段后缀
  const segMatch = msgId.match(/^(.+)__seg(\d+)$/);

  if (segMatch) {
    const realId = segMatch[1];
    const segIdx = parseInt(segMatch[2]);
    const msg = msgs.find(m => m.id === realId);
    if (!msg) return;

    const segs = parseReplySegments(msg.content, state.stickers || []);

    // 只有 1 段 → 走"删整条"逻辑
    if (segs.length <= 1) {
      _deleteWholeMsg(msgs, realId);
      return;
    }

    // ★ 多段：只删指定 seg
    const removedSeg = segs.splice(segIdx, 1)[0];
    const oldContent = msg.content;
    const oldTranslation = msg.translation;

    msg.content = _serializeSegs(segs);
    delete msg.translation;   // 翻译可能错位，清空

    saveState();
    renderChat();
    showSnackbar(T('msgDeleted'), () => {
      segs.splice(segIdx, 0, removedSeg);
      msg.content = oldContent;
      if (oldTranslation) msg.translation = oldTranslation;
      saveState();
      renderChat();
    });
    return;
  }

  // 无分段后缀 → 删整条
  _deleteWholeMsg(msgs, msgId);
}

// ★ 辅助：删整条（原逻辑）
function _deleteWholeMsg(msgs, msgId) {
  const idx = msgs.findIndex(m => m.id === msgId);
  if (idx === -1) return;
  const del = msgs.splice(idx, 1)[0];
  saveState();
  renderChat();
  showSnackbar(T('msgDeleted'), () => {
    msgs.splice(idx, 0, del);
    saveState();
    renderChat();
  });
}

// ★ 辅助：把 segs 序列化回 content
function _serializeSegs(segs) {
  return segs.map(seg => {
    switch (seg.type) {
      case 'sticker':  return `[表情:${seg.name}]`;
      case 'voice':    return `[语音:${seg.content}]`;
      case 'transfer': return `[转账:${seg.amount}${seg.note ? ':' + seg.note : ''}]`;
      case 'simImage': return `[图片:${seg.content}]`;
      case 'call':     return `[通话:${seg.callType === 'video' ? '视频' : '语音'}]`;
      default:         return seg.content;
    }
  }).join('\n');
}

// ★★★ 重回 / 重新生成 ★★★
function regenerateMsg(msgId) {
  closeBubbleMenu();
  const msgs = state.chats[state.currentCharId] || [];
  const idx = msgs.findIndex(m => m.id === msgId);
  if (idx === -1) return;
  const msg = msgs[idx];
  if (msg.role !== 'assistant') return;

  // 删除该条及之后所有消息，保持上下文干净
  msgs.splice(idx);
  saveState();
  renderChat();
  showToast(T('bubbleMenuToast515cb7'));

  // 重新触发 AI 回复
  triggerResponse();
}

// ===== 收藏 =====
function toggleBookmarkMsg(msgId) {
  closeBubbleMenu();
  if (!state.bookmarks) state.bookmarks = [];
  const ch = state.characters.find(c => c.id === state.currentCharId);
  const msg = (state.chats[state.currentCharId] || []).find(m => m.id === msgId);
  if (!msg) return;
  const existing = state.bookmarks.findIndex(b => b.msgId === msgId && b.charId === state.currentCharId);
  if (existing >= 0) {
    state.bookmarks.splice(existing, 1);
    saveState();
    showToast(T('unbookmarked'));
  } else {
    state.bookmarks.push({
      id: uid(), msgId, charId: state.currentCharId,
      charName: ch?.name || '', charAvatar: ch?.avatar || null,
      role: msg.role, content: msg.content, type: msg.type,
      timestamp: msg.timestamp, bookmarkedAt: Date.now()
    });
    saveState();
    showToast(T('bookmarked'));
  }
}

// ===== 多選模式 =====
function enterMultiSelect(firstMsgId) {
  closeBubbleMenu();
  bubbleState.multiMode = true;
  bubbleState.selectedIds = new Set([firstMsgId]);
  document.getElementById('chatHeaderNormal').style.display = 'none';
  document.getElementById('bubbleActionBar').classList.add('show');
  renderChat();
  updateMultiCount();
}

function exitMultiSelect() {
  bubbleState.multiMode = false;
  bubbleState.selectedIds.clear();
  document.getElementById('chatHeaderNormal').style.display = '';
  document.getElementById('bubbleActionBar').classList.remove('show');
  renderChat();
}

function toggleBubbleSelect(msgId) {
  if (bubbleState.selectedIds.has(msgId)) bubbleState.selectedIds.delete(msgId);
  else bubbleState.selectedIds.add(msgId);
  updateMultiCount();
  document.querySelectorAll('.msg-row').forEach(row => {
    const mid = row.dataset.msgid;
    if (mid) {
      const realMid = getRealMsgId(mid);
      row.classList.toggle('selected', bubbleState.selectedIds.has(realMid));
      const ck = row.querySelector('.msg-check');
      if (ck) ck.classList.toggle('checked', bubbleState.selectedIds.has(realMid));
    }
  });
}

function updateMultiCount() {
  document.getElementById('babCount').textContent = bubbleState.selectedIds.size + ' ' + T('selectedCount');
}

function deleteSelected() {
  const msgs = state.chats[state.currentCharId] || [];
  const ids = [...bubbleState.selectedIds];
  const deleted = [];
  ids.forEach(id => {
    const idx = msgs.findIndex(m => m.id === id);
    if (idx >= 0) deleted.push({ idx, msg: msgs.splice(idx, 1)[0] });
  });
  saveState();
  exitMultiSelect();
  renderChat();
  showSnackbar(deleted.length + ' ' + T('msgDeleted'), () => {
    deleted.sort((a, b) => a.idx - b.idx).forEach(d => msgs.splice(d.idx, 0, d.msg));
    saveState();
    renderChat();
  });
}

function bookmarkSelected() {
  if (!state.bookmarks) state.bookmarks = [];
  const ch = state.characters.find(c => c.id === state.currentCharId);
  const msgs = state.chats[state.currentCharId] || [];
  let count = 0;
  bubbleState.selectedIds.forEach(id => {
    if (state.bookmarks.some(b => b.msgId === id && b.charId === state.currentCharId)) return;
    const msg = msgs.find(m => m.id === id);
    if (!msg) return;
    state.bookmarks.push({
      id: uid(), msgId: id, charId: state.currentCharId,
      charName: ch?.name || '', charAvatar: ch?.avatar || null,
      role: msg.role, content: msg.content, type: msg.type,
      timestamp: msg.timestamp, bookmarkedAt: Date.now()
    });
    count++;
  });
  saveState();
  exitMultiSelect();
  showToast(count + ' ' + T('bookmarked'));
}

// ===== 收藏列表 =====
function renderBookmarkList() {
  const el = document.getElementById('bookmarkListBody');
  const bks = (state.bookmarks || []).filter(b => b.charId === state.currentCharId).sort((a, b) => b.bookmarkedAt - a.bookmarkedAt);
  if (!bks.length) {
    el.innerHTML = `<div class="empty-state"><svg viewBox="0 0 48 48"><path d="M12 4h24a2 2 0 012 2v36l-14-7-14 7V6a2 2 0 012-2z"/></svg><p>${T('noBookmarks')}</p></div>`;
    return;
  }
  el.innerHTML = '<div class="list-group">' + bks.map(b =>
    `<div class="bookmark-list-item">
      <div class="bli-avatar">${b.charAvatar ? `<img src="${b.charAvatar}">` : PERSON_SVG}</div>
      <div class="bli-info">
        <div class="bli-name">${esc(b.role === 'user' ? (state.userProfile.name || 'User') : b.charName)}</div>
        <div class="bli-text">${esc((b.content || '').slice(0, 100))}</div>
        <div class="bli-time">${fmtTime(b.timestamp)}</div>
      </div>
      <button class="bli-del" onclick="removeBookmark('${b.id}')"><svg viewBox="0 0 14 14"><path d="M3 3l8 8M11 3l-8 8" stroke-linecap="round"/></svg></button>
    </div>`
  ).join('') + '</div>';
}

function removeBookmark(bid) {
  state.bookmarks = (state.bookmarks || []).filter(b => b.id !== bid);
  saveState();
  renderBookmarkList();
  showToast(T('unbookmarked'));
}

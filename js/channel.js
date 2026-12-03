// ========== channel.js ==========
// Channel — 房間式多使用者
//   Phase 1：真實建立 / 加入房間 + 邀請碼 + 成員名單
//   Phase 2：即時聊天室（Realtime 訂閱 room_messages / room_members / rooms）
//   Phase 3：@ 提及（成員選單 → mention_char_ids 標記）
//   Phase 4：手動「生成回覆」按鈕 / 人類暱稱&頭像 / 名字顯示修正
//   Phase 5：頭像本地上傳（壓縮成 Base64）
//   Phase 6：History（已結束 / 已離開的房間）唯讀瀏覽
// 資料存取全部交給 window.ChannelData（js/channel-data.js）
// AI 回覆 → js/channel-ai.js（owner client 觸發，見該檔開頭說明）

var _channelRooms = [];                   // 由雲端載入（listMyRooms）
var _channelTab = 'ongoing';              // 'ongoing' | 'history'
var _channelCreateSelectedCharId = null;
var _channelJoinSelectedCharId = null;
var _channelLoading = false;              // 載入中
var _channelLoaded = false;               // 是否至少載入過一次
var _channelLoadError = null;             // 載入錯誤代碼（給 UI 提示）
var _channelBusy = false;                 // 建立/加入進行中（防連點）
var _channelCurrentRoom = null;           // 目前檢視的房間
var _channelMembers = null;               // 目前房間成員（null = 尚未載入）
var _channelMe = null;                    // 我在這個房間的成員列（角色快照）
var _channelMessages = [];                // 已載入的訊息
var _channelSeen = {};                    // 已渲染訊息 id（去重）
var _channelSysSeen = {};                 // 已顯示的系統提示 key（去重）
var _channelLastTs = 0;                   // 上一則訊息時間（時間分隔線用）
var _channelSending = false;              // 發送中（防連點）
var _channelChannel = null;               // Supabase Realtime channel
var _channelRealtimeRoomId = null;        // 目前訂閱的 room id
var _channelLastAuthorKey = null;         // Phase 4：上一則訊息的發言者（連續發言只顯示一次名字）
var _channelReadOnly = false;             // Phase 6：History 唯讀（已結束 / 已離開）
var _channelReadOnlyReason = '';          // 'ended' | 'left' | ''
var _channelInputPlaceholder = 'Message'; // 輸入框原始 placeholder（唯讀解除時要還原）

/* ---------- 工具 ---------- */
function _channelEsc(s){
  s = (s == null) ? '' : String(s);
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function _channelChars(){
  return (window.state && Array.isArray(state.characters)) ? state.characters : [];
}
function _channelFindChar(id){
  var cs = _channelChars();
  for (var i=0;i<cs.length;i++){ if (cs[i].id === id) return cs[i]; }
  return null;
}
function _channelCharName(ch){
  if (typeof getCharDisplayName === 'function') return getCharDisplayName(ch) || '';
  return (ch && ((ch.notes && String(ch.notes).trim()) ? String(ch.notes).trim() : ch.name)) || '';
}
function _channelCharAvatar(ch){
  if (ch && ch.avatar) return '<img src="'+_channelEsc(ch.avatar)+'" alt="">';
  return '<svg viewBox="0 0 32 32"><circle cx="16" cy="12" r="5" stroke="#8e8e93" fill="none" stroke-width="1.5"/>'
       + '<path d="M6 28c0-6 4-10 10-10s10 4 10 10" stroke="#8e8e93" fill="none" stroke-width="1.5"/></svg>';
}
function _channelRoomIconSvg(){
  return '<svg viewBox="0 0 24 24" fill="none" stroke="#8e8e93" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">'
       + '<circle cx="9" cy="9.5" r="3"/>'
       + '<path d="M3.5 19c0-3.3 2.5-5.5 5.5-5.5s5.5 2.2 5.5 5.5"/>'
       + '<circle cx="17.5" cy="8.5" r="2.3"/>'
       + '<path d="M16 13.2c2.6 0 4.5 1.9 4.5 4.8"/></svg>';
}
function _channelRadioCheck(){
  return '<svg viewBox="0 0 14 14"><path d="M2 7l4 4 6-7" stroke="#fff" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}

/* ---------- 雲端載入房間列表 ---------- */
async function loadChannelRooms(opts){
  opts = opts || {};
  if (_channelLoading) return;
  _channelLoading = true;
  if (!opts.silent) renderChannel();
  try {
    if (!window.ChannelData || !ChannelData.isReady()){
      _channelRooms = [];
      _channelLoadError = 'NOT_LOGGED_IN';
    } else {
      _channelRooms = await ChannelData.listMyRooms();
      _channelLoadError = null;
    }
  } catch (err){
    console.error('[channel] 載入房間失敗:', err);
    _channelRooms = [];
    _channelLoadError = (window.ChannelData && ChannelData.friendlyError)
      ? ChannelData.friendlyError(err)
      : String(err);
  } finally {
    _channelLoading = false;
    _channelLoaded = true;
    renderChannel();
  }
}

/* ---------- 入口 ---------- */
function openChannel(){
  nav('screen-channel');
  renderChannel();
  loadChannelRooms();
}

/* ---------- 主渲染：State A / State B ---------- */
function renderChannel(){
  var body = document.getElementById('channelBody');
  var tabbar = document.getElementById('channelTabbar');
  if (!body) return;

  // 首次載入中（尚無資料）
  if (_channelLoading && (!_channelRooms || _channelRooms.length === 0)){
    body.innerHTML = '<div class="channel-empty">Loading rooms…</div>';
    if (tabbar) tabbar.style.display = 'none';
    return;
  }

  if (!_channelRooms || _channelRooms.length === 0){
    body.innerHTML = _channelHeroHtml();           // State A（含房间码输入框）
    if (tabbar) tabbar.style.display = 'none';
    // 載入失敗時在 hero 下方補一行提示（不擋操作）
    if (_channelLoadError && _channelLoadError !== 'NOT_LOGGED_IN'){
      body.insertAdjacentHTML('beforeend', _channelErrorHintHtml(_channelLoadError));
    }
    return;
  }

  // State B：顶部紧凑 join 条 + 房间列表
  body.innerHTML =
    '<div class="channel-joinbar">'
    +   '<input type="text" class="channel-joinbar-input" id="channelJoinInput" placeholder="Enter room code to join" autocomplete="off">'
    +   '<button class="channel-joinbar-btn" onclick="channelJoinFromInput()">Join</button>'
    + '</div>'
    + '<div class="channel-list" id="channelList"></div>';
  if (tabbar) tabbar.style.display = 'flex';
  _channelSyncTabUI();
  renderChannelRoomList();
}

function _channelErrorHintHtml(code){
  var msg = 'Could not load rooms.';
  if (code === 'SCHEMA_MISSING') msg = 'Channel tables not found — run supabase/channel-schema.sql in Supabase SQL Editor.';
  else if (code === 'RLS_DENIED') msg = 'Permission denied by RLS — check the room policies.';
  else if (code === 'AUTH_EXPIRED') msg = 'Session expired — please sign in again.';
  else if (code && code !== 'UNKNOWN') msg = String(code);
  return '<div class="channel-hint">' + _channelEsc(msg) + '</div>';
}

function _channelHeroHtml(){
  return ''
  + '<div class="channel-hero">'
  +   '<div class="channel-hero-icon">'
  +     '<svg viewBox="0 0 48 48" fill="none" stroke="#c7c7cc" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">'
  +       '<path d="M26 10H14a3 3 0 00-3 3v22a3 3 0 003 3h12"/>'
  +       '<path d="M26 7l10 4v26l-10 4z"/>'
  +       '<circle cx="28.5" cy="24" r="1.5" fill="#c7c7cc" stroke="none"/>'
  +     '</svg>'
  +   '</div>'
  +   '<div class="channel-hero-title">Join a room</div>'
  +   '<div class="channel-hero-sub">Enter a room code to join an existing room, or tap the + above to create your own.</div>'
  +   '<div class="channel-join-box">'
  +     '<input type="text" class="channel-join-input" id="channelJoinInput" placeholder="Enter room code" autocomplete="off">'
  +     '<button class="channel-join-btn" onclick="channelJoinFromInput()">Join</button>'
  +   '</div>'
  + '</div>';
}

/* ---------- 房间列表（按 Tab 过滤） ----------
   Phase 6：History = 已結束（status='ended'）或 我已離開（my_status='left'）
            進行中 = status='ongoing' 且我還在這間房間（my_status !== 'left'） */
function _channelIsHistoryRoom(r){
  if (!r) return false;
  return r.status === 'ended' || r.my_status === 'left';
}

function renderChannelRoomList(){
  var list = document.getElementById('channelList');
  if (!list) return;
  var history = (_channelTab === 'history');
  var rooms = (_channelRooms || []).filter(function(r){
    return history ? _channelIsHistoryRoom(r) : (r.status === 'ongoing' && r.my_status !== 'left');
  });

  if (!rooms.length){
    list.innerHTML = '<div class="channel-empty">'
      + (history ? 'No past rooms.' : 'No ongoing rooms.') + '</div>';
    return;
  }
  var h = '';
  rooms.forEach(function(r){ h += _channelRoomCardHtml(r); });
  list.innerHTML = h;
}

function _channelRoomCardHtml(r){
  var uid = (window.__user && window.__user.id) ? window.__user.id : null;
  var isHost = !!r.host_user_id && !!uid && r.host_user_id === uid;
  var left = (r.my_status === 'left' && r.status !== 'ended');
  var badge = (r.status === 'ended')
    ? '<span class="channel-status-badge ended">Ended</span>'
    : (left
        ? '<span class="channel-status-badge left">Left</span>'
        : '<span class="channel-status-badge ongoing">Ongoing</span>');
  var charBadge = r.my_char_avatar
    ? '<div class="channel-room-charbadge"><img src="'+_channelEsc(r.my_char_avatar)+'" alt=""></div>'
    : '';
  var who = isHost ? 'You (Host)' : (left ? 'You left' : 'Member');
  var cls = _channelIsHistoryRoom(r) ? ' channel-room-card-history' : '';
  return '<div class="channel-room-card'+cls+'" onclick="openChannelRoom(\''+_channelEsc(r.id)+'\')">'
    +   '<div class="channel-room-avatar">'+_channelRoomIconSvg()+charBadge+'</div>'
    +   '<div class="channel-room-info">'
    +     '<div class="channel-room-name">'+_channelEsc(r.name)+'</div>'
    +     '<div class="channel-room-meta">'+who+' &middot; '+(r.member_count|0)+'/'+(r.max_members|0)+'</div>'
    +   '</div>'
    +   '<div class="channel-room-right">'+badge+'</div>'
    + '</div>';
}

/* ---------- Tab 切换 ---------- */
function switchChannelTab(tab){
  _channelTab = (tab === 'history') ? 'history' : 'ongoing';
  _channelSyncTabUI();
  renderChannelRoomList();
}
function _channelSyncTabUI(){
  var t1 = document.getElementById('channelTabOngoing');
  var t2 = document.getElementById('channelTabHistory');
  if (t1) t1.classList.toggle('active', _channelTab === 'ongoing');
  if (t2) t2.classList.toggle('active', _channelTab === 'history');
}

/* ---------- 进入房间 ---------- */
function _channelFindRoom(id){
  var rs = _channelRooms || [];
  for (var i=0;i<rs.length;i++){ if (rs[i].id === id) return rs[i]; }
  return null;
}
function _channelSetTitle(name){
  var t = document.getElementById('channelRoomTitle');
  if (t) t.textContent = name || 'Room';
}
function openChannelRoom(id, roomObj){
  if (_channelRealtimeRoomId && _channelRealtimeRoomId !== id) unsubscribeChannelRealtime();
  var r = roomObj || _channelFindRoom(id);
  _channelCurrentRoom = r || { id: id, name: 'Room' };
  _channelSetTitle(_channelCurrentRoom.name);
  _channelResetChat();
  // Phase 6：從 History 點進已結束的房間 → 先立刻鎖住輸入（成員列載入後再確認 left 狀態）
  if (_channelCurrentRoom.status === 'ended') _channelApplyReadOnly('ended');
  closeChannelRoomInfo();
  nav('screen-channel-room');
  loadChannelRoom(id);                      // 背景抓最新房間 + 成員 + 訊息
}
function exitChannelRoom(){
  unsubscribeChannelRealtime();
  closeChannelRoomInfo();
  _channelCurrentRoom = null;
  _channelMembers = null;
  _channelMe = null;
  nav('screen-channel');
  loadChannelRooms({ silent: true });     // Phase 6：回列表時同步房間狀態（例如 Host 已結束）
}

function refreshChannelRoom(){
  var id = _channelCurrentRoom && _channelCurrentRoom.id;
  if (id) loadChannelRoom(id);
}

async function loadChannelRoom(id){
  id = id || (_channelCurrentRoom && _channelCurrentRoom.id);
  if (!id) return;
  if (!window.ChannelData || !ChannelData.isReady()){
    _channelChatEmpty('Sign in to view this room.');
    return;
  }
  try {
    var room = await ChannelData.getRoom(id);
    if (!room) throw new Error('ROOM_NOT_FOUND');
    var pair = await Promise.all([
      ChannelData.listMembers(id),
      ChannelData.listMessages(id, 100)
    ]);
    _channelCurrentRoom = room;
    _channelMembers = pair[0] || [];
    _channelMe = _channelFindMyMember(_channelMembers);
    _channelSetTitle(room.name);
    renderChannelRoom(room, _channelMembers);
    renderChannelMessages(pair[1] || []);
    // Phase 6：唯讀（已結束 / 已離開）就不訂閱即時更新 —— 反正不能再發話
    if (_channelReadOnly){
      unsubscribeChannelRealtime();
    } else {
      subscribeChannelRealtime(id);           // ★ 即時訂閱（訊息 + 成員 + 房間狀態）
    }
  } catch (err){
    console.error('[channel] 載入房間失敗:', err);
    var code = (window.ChannelData && ChannelData.friendlyError)
      ? ChannelData.friendlyError(err)
      : String((err && err.message) || err);
    _channelChatEmpty('Failed to load room (' + code + ')');
  }
}

/* ================================================================
   Phase 6：History 唯讀（已結束 / 已離開的房間）
   ================================================================ */

/* 判斷目前房間的瀏覽模式：'' = 可發言、'ended' = 房間已結束、'left' = 我已離開 */
function _channelRoomMode(room, members, me){
  var r = room || _channelCurrentRoom || {};
  if (r.status === 'ended') return 'ended';                 // 房間結束 → 所有人唯讀
  var list = members;
  if (list === undefined) list = _channelMembers;
  var mine = me;
  if (mine === undefined) mine = _channelFindMyMember(list) || _channelMe;
  if (!mine) {
    // 成員名單還沒載入（null）→ 先當成可以發言，載入後再判定
    return (list === null || list === undefined) ? '' : 'left';
  }
  if (mine.status && mine.status !== 'active') return 'left';
  return '';
}

function _channelReadOnlyText(reason){
  if (reason === 'ended') return 'This room has ended. You can read the history, but you can’t send messages.';
  if (reason === 'left')  return 'You left this room. You can read the history, but you can’t send messages.';
  return '';
}

function channelIsReadOnly(){ return !!_channelReadOnly; }

/* 套用唯讀狀態：鎖輸入框 / 送出鍵 / 生成回覆鍵，並顯示提示條 */
function _channelApplyReadOnly(reason){
  _channelReadOnly = !!reason;
  _channelReadOnlyReason = reason || '';

  var inp = document.getElementById('channelInput');
  if (inp){
    inp.disabled = !!reason;
    inp.placeholder = reason
      ? (reason === 'ended' ? 'Room ended' : 'You left this room')
      : _channelInputPlaceholder;
    if (reason) inp.value = '';
  }
  var btn = document.getElementById('channelSendBtn');
  if (btn) btn.disabled = !!reason;

  var banner = document.getElementById('channelReadOnlyBanner');
  if (banner){
    if (reason){
      banner.textContent = _channelReadOnlyText(reason);
      banner.style.display = 'block';
    } else {
      banner.textContent = '';
      banner.style.display = 'none';
    }
  }
  if (reason) _channelCloseMention();

  // Phase 6：唯讀時把整條輸入列（輸入框 / 生成回覆 / 送出）收起來
  var screenEl = document.getElementById('screen-channel-room');
  if (screenEl && screenEl.classList) screenEl.classList.toggle('channel-readonly', !!reason);

  _channelSyncAiButton();
  return _channelReadOnly;
}

function renderChannelRoom(room, members){
  if (room && room.id) _channelCurrentRoom = room;
  room = _channelCurrentRoom || {};
  if (members){
    _channelMembers = members;
    // Phase 6：以最新成員列為準 —— 我的成員列不是 active 就是唯讀
    _channelMe = _channelFindMyMember(_channelMembers);
  }
  _channelSetTitle(room.name);

  _channelApplyReadOnly(_channelRoomMode(room, _channelMembers, _channelMe));
  renderChannelRoomInfo();
}

/* ---------- 房間資訊（邀請碼 + 成員 + 離開 / 結束） ---------- */
function openChannelRoomInfo(){
  var modal = document.getElementById('channelRoomInfoModal');
  renderChannelRoomInfo();
  if (modal) modal.classList.add('show');
}
function closeChannelRoomInfo(){
  var modal = document.getElementById('channelRoomInfoModal');
  if (modal) modal.classList.remove('show');
}

function _channelMemberAvatarHtml(url){
  if (url) return '<img src="'+_channelEsc(url)+'" alt="">';
  return '<svg viewBox="0 0 32 32"><circle cx="16" cy="12" r="5" stroke="#8e8e93" fill="none" stroke-width="1.5"/>'
       + '<path d="M6 28c0-6 4-10 10-10s10 4 10 10" stroke="#8e8e93" fill="none" stroke-width="1.5"/></svg>';
}

function _channelMembersListHtml(room, active){
  if (!active.length) return '<div class="channel-empty" style="padding:16px">No members yet.</div>';
  var uid = _channelUid();
  var h = '';
  active.forEach(function(m){
    var name = m.character_name || m.display_name || 'Member';
    var youTag = (uid && m.user_id === uid) ? '<span class="channel-member-tag you">You</span>' : '';
    var hostTag = (room.host_user_id && m.user_id === room.host_user_id) ? '<span class="channel-member-tag host">Host</span>' : '';
    var sub = m.display_name ? _channelEsc(m.display_name) : '';
    h += '<div class="channel-member-item">'
      +    '<div class="channel-member-avatar">'+_channelMemberAvatarHtml(m.character_avatar)+'</div>'
      +    '<div class="channel-member-info">'
      +      '<div class="channel-member-name">'+_channelEsc(name)+youTag+hostTag+'</div>'
      +      (sub ? '<div class="channel-member-sub">'+sub+'</div>' : '')
      +    '</div>'
      +  '</div>';
  });
  return h;
}

function renderChannelRoomInfo(){
  var body = document.getElementById('channelRoomInfoBody');
  if (!body) return;
  var room = _channelCurrentRoom;
  if (!room || !room.id){
    body.innerHTML = '<div class="channel-empty">Loading room…</div>';
    return;
  }
  var uid = _channelUid();
  var isHost = !!room.host_user_id && !!uid && room.host_user_id === uid;
  var code = room.invite_code || '';
  var codeEsc = _channelEsc(code);
  var pending = !_channelMembers;
  var active = (_channelMembers || []).filter(function(m){ return m.status === 'active'; });
  var total = pending ? '' : ' (' + active.length + (room.max_members ? '/' + room.max_members : '') + ')';
  // Phase 6：已結束 / 已離開 → 面板也只剩「看」
  var mode = _channelRoomMode(room, _channelMembers, _channelMe);
  var readonly = !!mode;

  var h = '<div class="channel-room-detail">'
    +   (readonly ? '' :
        '<div class="channel-invite-card">'
    +     '<div class="channel-invite-label">Invite code</div>'
    +     '<div class="channel-invite-code" onclick="copyChannelInviteCode(\''+codeEsc+'\')">'+codeEsc+'</div>'
    +     '<div class="channel-invite-sub">Share this code so others can join with their own character.</div>'
    +     '<div class="channel-invite-actions">'
    +       '<button class="channel-pill-btn" onclick="copyChannelInviteCode(\''+codeEsc+'\')">Copy code</button>'
    +     '</div>'
    +   '</div>')
    +   '<div class="channel-section-label">Members' + total + '</div>'
    +   '<div class="channel-member-list">'
    +     (pending
            ? '<div class="channel-empty" style="padding:16px">Loading members…</div>'
            : _channelMembersListHtml(room, active))
    +   '</div>'
    +   (mode === 'ended' ? '<div class="channel-room-note">This room has ended.</div>' : '')
    +   (mode === 'left'  ? '<div class="channel-room-note">You left this room.</div>' : '')
    +   ((!readonly && isHost) ? '<button class="form-btn secondary" onclick="endChannelRoom()">End room</button>' : '')
    +   (readonly ? '' : '<button class="form-btn secondary" style="color:#ff3b30" onclick="leaveChannelRoom()">Leave room</button>')
    + '</div>';
  body.innerHTML = h;
}

function copyChannelInviteCode(code){
  if (!code) return;
  var done = function(){ if (typeof showToast === 'function') showToast('Invite code copied'); };
  if (navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(code).then(done).catch(function(){
      _channelFallbackCopy(code); done();
    });
  } else {
    _channelFallbackCopy(code); done();
  }
}

/* ================================================================
   Phase 2：即時聊天室（複用 iMessage 的 .msg-row / .msg-bubble 樣式）
   ================================================================ */

function _channelUid(){
  if (window.ChannelData && ChannelData.currentUserId){
    var id = ChannelData.currentUserId();
    if (id) return id;
  }
  return (window.__user && window.__user.id) ? window.__user.id : null;
}

function _channelFindMyMember(members){
  var uid = _channelUid();
  if (!uid) return null;
  for (var i = 0; i < (members || []).length; i++){
    if (members[i].user_id === uid) return members[i];
  }
  return null;
}

function _channelChatEmpty(msg){
  var box = document.getElementById('channelMessages');
  if (box) box.innerHTML = '<div class="channel-empty">' + _channelEsc(msg) + '</div>';
}

function _channelResetChat(){
  _channelMembers = null;
  _channelMe = null;
  _channelMessages = [];
  _channelSeen = {};
  _channelSysSeen = {};
  _channelLastTs = 0;
  _channelLastAuthorKey = null;
  _channelSending = false;
  _channelCloseMention();
  // Phase 3：AI 觸發狀態歸零（進房時間戳 = 現在，避免舊訊息被重跑）
  if (typeof channelAiResetSession === 'function') channelAiResetSession();
  _channelChatEmpty('Loading messages…');
  // Phase 6：換房間時先解除唯讀（真正的狀態等成員 / 房間資料載入後再套用）
  _channelApplyReadOnly('');
  var inp = document.getElementById('channelInput');
  if (inp){ inp.value = ''; channelAutoGrow(inp); }
}

function _channelFmtTime(iso){
  var d = iso ? new Date(iso) : new Date();
  if (isNaN(d.getTime())) d = new Date();
  var hh = d.getHours(), mm = d.getMinutes();
  return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
}

function _channelTimeLabel(iso){
  return '<div class="msg-time">' + _channelEsc(_channelFmtTime(iso)) + '</div>';
}

function _channelIsMine(m){
  var uid = _channelUid();
  // AI / system 訊息即使是我這個瀏覽器寫入的，也要以「角色」身分顯示（靠右會藏掉角色名）
  if (!m || (m.sender_type || 'human') !== 'human') return false;
  return !!(uid && m.sender_user_id && m.sender_user_id === uid);
}

/* ---------- Phase 4：發言者名稱 / 頭像（修正名字顯示） ----------
   human → display_name（暱稱，沒有才退回角色名）
   ai    → character_name（角色名）
   system→ 置中提示，不顯示名字 */
function _channelMemberByUser(uid){
  if (!uid) return null;
  var list = _channelMembers || [];
  for (var i = 0; i < list.length; i++){
    if (list[i] && list[i].user_id === uid) return list[i];
  }
  return null;
}

function _channelIsAi(m){
  return !!(m && (m.sender_type || 'human') === 'ai');
}

function _channelAuthorName(m){
  if (!m) return 'Member';
  if (_channelIsAi(m)){
    if (m.character_name) return m.character_name;
    var am = _channelMemberByUser(m.sender_user_id);
    return (am && am.character_name) || 'AI';
  }
  // 人類：優先用訊息快照的暱稱 → 成員表的 display_name → 角色名
  if (m.sender_name) return m.sender_name;
  var mem = _channelMemberByUser(m.sender_user_id);
  if (mem && mem.display_name) return mem.display_name;
  return m.character_name || 'Member';
}

function _channelAuthorAvatar(m){
  if (!m) return null;
  var mem = _channelMemberByUser(m.sender_user_id);
  if (_channelIsAi(m)){
    return m.character_avatar || (mem && mem.character_avatar) || null;
  }
  return m.sender_avatar
    || (mem && (mem.user_avatar || mem.character_avatar))
    || m.character_avatar || null;
}

/* 連續發言的判定 key（同一人、同一角色才算同一組） */
function _channelAuthorKey(m){
  if (!m) return '';
  var t = m.sender_type || 'human';
  if (t === 'system') return '';
  if (t === 'ai') return 'ai:' + (m.character_id || m.character_name || m.id || '');
  return 'human:' + (m.sender_user_id || m.sender_name || m.id || '');
}

/* 單則訊息的 HTML（system → 置中提示；human / ai → iMessage 氣泡）
   showHeader = false 時不顯示名字與頭像（連續發言） */
function _channelBubbleHtml(m, id, showHeader){
  if ((m.sender_type || 'human') === 'system'){
    return '<div class="msg-system-center" data-msgid="'+_channelEsc(id)+'">'
         +   _channelEsc(m.content)
         + '</div>';
  }
  if (showHeader === undefined) showHeader = true;
  var mine = _channelIsMine(m);
  var nameHtml = showHeader
    ? '<div class="channel-msg-name">' + _channelEsc(_channelAuthorName(m)) + '</div>'
    : '';
  var avatarHtml = showHeader
    ? '<div class="msg-avatar">'+_channelMemberAvatarHtml(_channelAuthorAvatar(m))+'</div>'
    : '<div class="msg-avatar"></div>';
  return '<div class="msg-row ' + (mine ? 'sent' : 'received') + ' ' + (showHeader ? 'group-solo' : 'group-middle') + '" data-msgid="'+_channelEsc(id)+'">'
    +   avatarHtml
    +   '<div class="channel-msg-main">' + nameHtml
    +     '<div class="msg-bubble">'+_channelMentionHtml(m.content)+'</div>'
    +   '</div>'
    + '</div>';
}

function channelScrollToBottom(smooth){
  var box = document.getElementById('channelMessages');
  if (!box) return;
  var run = function(){
    try {
      if (smooth && box.scrollTo) box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
      else box.scrollTop = box.scrollHeight;
    } catch (e) { box.scrollTop = box.scrollHeight; }
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
  else run();
}

/* 整批重畫（進入房間 / 手動刷新） */
function renderChannelMessages(list){
  var box = document.getElementById('channelMessages');
  if (!box) return;
  _channelSeen = {};
  _channelLastTs = 0;
  _channelMessages = (list || []).slice().sort(function(a, b){
    return new Date(a.created_at || 0) - new Date(b.created_at || 0);
  });
  // Phase 3：把已載入的歷史訊息標記為「已處理過」，避免重新整理後重跑 AI
  if (typeof channelAiMarkHistory === 'function') channelAiMarkHistory(_channelMessages);
  if (!_channelMessages.length){
    box.innerHTML = '<div class="channel-empty">No messages yet. Say hi.</div>';
    _channelSyncAiButton();
    return;
  }
  var h = '';
  _channelLastAuthorKey = null;
  _channelMessages.forEach(function(m){
    if (!m || !m.id || _channelSeen[m.id]) return;
    _channelSeen[m.id] = true;
    var ts = m.created_at ? new Date(m.created_at).getTime() : Date.now();
    if (!_channelLastTs || (ts - _channelLastTs) > 5 * 60 * 1000){
      h += _channelTimeLabel(m.created_at);
      _channelLastAuthorKey = null;                 // 時間分隔線後重新顯示名字
    }
    _channelLastTs = ts;
    var key = _channelAuthorKey(m);
    var showHeader = !!key && key !== _channelLastAuthorKey;
    h += _channelBubbleHtml(m, String(m.id), showHeader);
    _channelLastAuthorKey = key || null;
  });
  box.innerHTML = h;
  channelScrollToBottom();
  _channelSyncAiButton();
}

/* 追加一則（Realtime 收到 / 自己送出） */
function appendChannelMessage(m){
  var box = document.getElementById('channelMessages');
  if (!box || !m || !m.id) return;
  var id = String(m.id);
  if (_channelSeen[id]) return;                 // 去重（自己送的會同時被 realtime 回音）
  _channelSeen[id] = true;
  if (box.querySelector('.channel-empty')) box.innerHTML = '';

  var ts = m.created_at ? new Date(m.created_at).getTime() : Date.now();
  var h = '';
  if (!_channelLastTs || (ts - _channelLastTs) > 5 * 60 * 1000){
    h += _channelTimeLabel(m.created_at);
    _channelLastAuthorKey = null;
  }
  _channelLastTs = ts;
  var key = _channelAuthorKey(m);
  var showHeader = !!key && key !== _channelLastAuthorKey;
  h += _channelBubbleHtml(m, id, showHeader);
  _channelLastAuthorKey = key || null;
  box.insertAdjacentHTML('beforeend', h);
  _channelMessages.push(m);
  channelScrollToBottom(true);
  _channelSyncAiButton();
}

/* Phase 4：同步「生成回覆」按鈕狀態（有沒有待回覆的 @） */
function _channelSyncAiButton(){
  if (typeof channelAiSyncButton === 'function'){
    try { channelAiSyncButton(); } catch (e) {}
  }
}

/* 系統提示（有人在房間進出 / 房間結束）→ 置中灰字 */
function _channelSystemNotice(text){
  var box = document.getElementById('channelMessages');
  if (!box || !text) return;
  if (box.querySelector('.channel-empty')) box.innerHTML = '';
  box.insertAdjacentHTML('beforeend',
    '<div class="msg-system-center channel-sys-notice">' + _channelEsc(text) + '</div>');
  channelScrollToBottom(true);
}

/* ---------------- Supabase Realtime ---------------- */

function unsubscribeChannelRealtime(){
  var client = (window.ChannelData && ChannelData.getClient) ? ChannelData.getClient() : null;
  if (client && _channelChannel && client.removeChannel){
    try { client.removeChannel(_channelChannel); }
    catch (e) { console.warn('[channel] removeChannel failed:', e); }
  }
  _channelChannel = null;
  _channelRealtimeRoomId = null;
  if (typeof channelAiOnRoomClosed === 'function') channelAiOnRoomClosed();
}

function subscribeChannelRealtime(roomId){
  if (!roomId) return;
  if (!window.ChannelData || !ChannelData.isReady()) return;
  var client = ChannelData.getClient();
  if (!client || !client.channel) return;
  if (_channelChannel && _channelRealtimeRoomId === roomId) return;   // 已訂閱同一個房間
  unsubscribeChannelRealtime();

  var filterRoom = 'room_id=eq.' + roomId;
  var ch = client.channel('mizu-room-' + roomId);

  // ① 新訊息
  ch.on('postgres_changes',
    { event: 'INSERT', schema: 'public', table: 'room_messages', filter: filterRoom },
    function (payload){ _channelOnMessageInsert(payload && payload.new); });

  // ② 有人加入房間
  ch.on('postgres_changes',
    { event: 'INSERT', schema: 'public', table: 'room_members', filter: filterRoom },
    function (payload){ _channelOnMemberChange(payload && payload.new, false); });

  // ③ 成員狀態變化（離開 / 重新加入）
  ch.on('postgres_changes',
    { event: 'UPDATE', schema: 'public', table: 'room_members', filter: filterRoom },
    function (payload){ _channelOnMemberChange(payload && payload.new, true); });

  // ④ 房間被主持人結束
  ch.on('postgres_changes',
    { event: 'UPDATE', schema: 'public', table: 'rooms', filter: 'id=eq.' + roomId },
    function (payload){ _channelOnRoomUpdate(payload && payload.new); });

  // ⑤ Phase 3：其他成員的 AI 正在輸入（Broadcast，不寫資料庫）
  ch.on('broadcast', { event: 'channel-typing' },
    function (msg){ if (typeof channelAiOnRemoteTyping === 'function') channelAiOnRemoteTyping(msg && msg.payload); });

  ch.subscribe(function (status){
    if (status === 'SUBSCRIBED'){
      console.log('[channel] realtime subscribed → room', roomId);
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT'){
      console.warn('[channel] realtime ' + status +
        ' — 請確認 room_messages / room_members / rooms 已加入 realtime publication 並有 SELECT 權限');
    }
  });

  _channelChannel = ch;
  _channelRealtimeRoomId = roomId;
}

function _channelOnMessageInsert(row){
  if (!row || !_channelCurrentRoom || row.room_id !== _channelCurrentRoom.id) return;
  appendChannelMessage(row);
  // Phase 3：若這則訊息 @ 了我帶入的角色 → 由我（owner client）呼叫自己的 AI 回覆
  if (typeof channelAiOnIncomingMessage === 'function') channelAiOnIncomingMessage(row);
}

function _channelOnMemberChange(row, isUpdate){
  if (!row || !_channelCurrentRoom || row.room_id !== _channelCurrentRoom.id) return;

  var uid = _channelUid();
  var isMe = !!(uid && row.user_id === uid);
  var label = isMe ? 'You' : (row.character_name || row.display_name || 'Someone');

  // 同步本地成員清單
  if (!_channelMembers) _channelMembers = [];
  var found = false;
  for (var i = 0; i < _channelMembers.length; i++){
    if (_channelMembers[i].user_id === row.user_id){ _channelMembers[i] = row; found = true; break; }
  }
  if (!found && row.status === 'active') _channelMembers.push(row);
  if (isMe) _channelMe = row;
  if (isMe && row.status && row.status !== 'active'){
    // Phase 6：我離開了 → 立刻切成唯讀（例如在別台裝置按了 Leave）
    _channelApplyReadOnly(_channelRoomMode(_channelCurrentRoom, _channelMembers, row));
  }
  renderChannelRoomInfo();

  // 系統提示（去重，避免重複訂閱時重複顯示）
  if (row.status === 'active'){
    var kJoin = 'join:' + row.room_id + ':' + row.user_id + ':' + (row.joined_at || '');
    if (!_channelSysSeen[kJoin]){
      _channelSysSeen[kJoin] = true;
      _channelSystemNotice(label + ' joined the room');
    }
  } else if (isUpdate && row.status === 'left'){
    var kLeft = 'left:' + row.room_id + ':' + row.user_id + ':' + (row.last_seen_at || '');
    if (!_channelSysSeen[kLeft]){
      _channelSysSeen[kLeft] = true;
      _channelSystemNotice(label + ' left the room');
    }
  }
}

function _channelOnRoomUpdate(row){
  if (!row || !_channelCurrentRoom || row.id !== _channelCurrentRoom.id) return;
  var wasEnded = (_channelCurrentRoom.status === 'ended');
  _channelCurrentRoom.status = row.status;
  if (row.status === 'ended'){
    // Phase 6：房間結束 → 唯讀 + 停掉即時訂閱
    _channelApplyReadOnly('ended');
    renderChannelRoomInfo();
    if (!wasEnded) _channelSystemNotice('The host ended this room');
    unsubscribeChannelRealtime();
  } else {
    _channelApplyReadOnly(_channelRoomMode(_channelCurrentRoom, _channelMembers, _channelMe));
    renderChannelRoomInfo();
  }
}

/* ================================================================
   Phase 3：@ 提及 — 成員選單（UI）
   ================================================================ */

var _channelMentionOpen       = false;   // 選單是否展開
var _channelMentionIndex      = 0;       // 目前選取項
var _channelMentionTokenStart = -1;      // textarea 裡 '@' 的位置
var _channelMentionList       = [];      // 目前顯示的候選

/* 可 @ 的對象 = 房間內「有帶入角色」的 active 成員（含自己的角色，排最後） */
function _channelMentionCandidates(){
  var uid = _channelUid();
  var out = [];
  var seen = {};
  (_channelMembers || []).forEach(function(m){
    if (!m || m.status !== 'active') return;
    if (!m.character_id) return;                 // 沒帶角色的人類成員不能 @
    if (seen[m.character_id]) return;
    seen[m.character_id] = true;
    out.push({
      charId: m.character_id,
      name: m.character_name || m.display_name || 'Character',
      owner: m.display_name || '',
      avatar: m.character_avatar || null,
      isMe: !!(uid && m.user_id === uid)
    });
  });
  out.sort(function(a, b){
    if (a.isMe !== b.isMe) return a.isMe ? 1 : -1;   // 叫別人的角色優先
    return String(a.name).localeCompare(String(b.name));
  });
  return out;
}

/* 取 caret 前面那段「@關鍵字」
   邊界規則：'@' 前面不能是英數字（擋 email），中文/標點/空白都可以，
   這樣「嗨@Aria」「。@Aria」都能正常觸發選單。 */
function _channelMentionToken(el){
  if (!el) return null;
  var pos = (typeof el.selectionStart === 'number') ? el.selectionStart : el.value.length;
  var before = el.value.slice(0, pos);
  var m = before.match(/(^|[^A-Za-z0-9_])@([^\s@]{0,24})$/);
  if (!m) return null;
  return { query: m[2], start: pos - m[2].length - 1 };
}

function _channelCloseMention(){
  _channelMentionOpen = false;
  _channelMentionTokenStart = -1;
  _channelMentionList = [];
  var menu = document.getElementById('channelMentionMenu');
  if (menu){ menu.style.display = 'none'; menu.innerHTML = ''; }
}

function _channelRenderMentionMenu(){
  var menu = document.getElementById('channelMentionMenu');
  if (!menu) return;
  if (!_channelMentionOpen || !_channelMentionList.length){
    _channelCloseMention();
    return;
  }
  if (_channelMentionIndex < 0) _channelMentionIndex = 0;
  if (_channelMentionIndex > _channelMentionList.length - 1){
    _channelMentionIndex = _channelMentionList.length - 1;
  }

  var h = '';
  _channelMentionList.forEach(function(c, i){
    h += '<div class="channel-mention-item' + (i === _channelMentionIndex ? ' active' : '') + '"'
      +    ' onmousedown="event.preventDefault()" onclick="channelSelectMention(' + i + ')">'
      +    '<div class="channel-mention-avatar">' + _channelMemberAvatarHtml(c.avatar) + '</div>'
      +    '<div class="channel-mention-info">'
      +      '<div class="channel-mention-name">' + _channelEsc(c.name)
      +        (c.isMe ? '<span class="channel-mention-you">You</span>' : '')
      +      '</div>'
      +      (c.owner ? '<div class="channel-mention-sub">' + _channelEsc(c.owner) + '</div>' : '')
      +    '</div>'
      +  '</div>';
  });
  menu.innerHTML = h;
  menu.style.display = 'block';
}

/* textarea 每次輸入：自動長高 + 同步 @ 選單 */
function channelOnInput(el){
  channelAutoGrow(el);
  _channelSyncMention(el);
}

function _channelSyncMention(el){
  var tok = _channelMentionToken(el);
  if (!tok){ _channelCloseMention(); return; }
  var q = tok.query.toLowerCase();
  var list = _channelMentionCandidates().filter(function(c){
    return !q || String(c.name).toLowerCase().indexOf(q) > -1;
  });
  if (!list.length){ _channelCloseMention(); return; }
  if (!_channelMentionOpen) _channelMentionIndex = 0;
  _channelMentionOpen = true;
  _channelMentionTokenStart = tok.start;
  _channelMentionList = list;
  _channelRenderMentionMenu();
}

function _channelMentionMove(delta){
  if (!_channelMentionOpen || !_channelMentionList.length) return;
  var n = _channelMentionList.length;
  _channelMentionIndex = (_channelMentionIndex + delta + n) % n;
  _channelRenderMentionMenu();
}

/* 選取某個角色 → 把 '@關鍵字' 換成 '@名字 ' */
function channelSelectMention(idx){
  var el = document.getElementById('channelInput');
  if (!el || !_channelMentionList.length) return;
  var c = _channelMentionList[idx];
  if (!c) return;
  var start = _channelMentionTokenStart;
  if (start < 0) return;
  var pos = (typeof el.selectionStart === 'number') ? el.selectionStart : el.value.length;
  var insert = '@' + c.name + ' ';
  el.value = el.value.slice(0, start) + insert + el.value.slice(pos);
  var caret = start + insert.length;
  try { el.setSelectionRange(caret, caret); } catch (e) {}
  _channelCloseMention();
  channelAutoGrow(el);
  try { el.focus(); } catch (e) {}
}


/* 失焦 → 延遲收起選單（點選單項目時 mousedown 已 preventDefault，不會被誤關） */
function channelMentionBlur(){
  setTimeout(_channelCloseMention, 150);
}

/* 送出前解析：文字裡出現 '@名字' 就記下該角色（長名字優先，避免 @A 命中 @Aria） */
function _channelParseMentions(text){
  var s = String(text || '');
  var cands = _channelMentionCandidates().slice().sort(function(a, b){
    return String(b.name).length - String(a.name).length;
  });
  var ids = [];
  var found = [];
  cands.forEach(function(c){
    var token = '@' + c.name;
    var from = 0;
    var at0 = -1;
    while (true){
      var at = s.indexOf(token, from);
      if (at === -1) break;
      var prev = at === 0 ? '' : s.charAt(at - 1);
      var after = s.charAt(at + token.length);
      // 前面不能是英數字（擋 email）；後面不能接名字字元（避免 @Aria2 誤判）
      if (!/[A-Za-z0-9_]/.test(prev) && (!after || !/[A-Za-z0-9_\u4e00-\u9fff]/.test(after))){ at0 = at; break; }
      from = at + 1;
    }
    if (at0 > -1) found.push({ charId: c.charId, at: at0 });
  });
  // 依在文字中出現的順序回傳（同一角色只記一次）
  found.sort(function(a, b){ return a.at - b.at; });
  found.forEach(function(f){
    if (ids.indexOf(f.charId) === -1) ids.push(f.charId);
  });
  return ids;
}

/* 氣泡內容：把 '@名字' 上色（逐字掃描，避免 regex 轉義與重複包覆問題） */
function _channelMentionHtml(text){
  var s = String(text == null ? '' : text);
  var cands = _channelMentionCandidates().slice().sort(function(a, b){
    return String(b.name).length - String(a.name).length;
  });
  var out = '';
  var i = 0;
  while (i < s.length){
    if (s.charAt(i) === '@'){
      var prev = i === 0 ? '' : s.charAt(i - 1);
      var hit = null;
      // 前面不能是英數字（避免 email 被上色）
      if (!/[A-Za-z0-9_]/.test(prev)){
        for (var k = 0; k < cands.length; k++){
          var nm = cands[k].name;
          if (!nm) continue;
          if (s.substr(i + 1, nm.length) === nm){
            var after = s.charAt(i + 1 + nm.length);
            if (!after || !/[A-Za-z0-9_\u4e00-\u9fff]/.test(after)){ hit = nm; break; }
          }
        }
      }
      if (hit){
        out += '<span class="channel-mention">@' + _channelEsc(hit) + '</span>';
        i += 1 + hit.length;
        continue;
      }
    }
    out += _channelEsc(s.charAt(i));
    i++;
  }
  return out;
}

/* ---------------- 送出訊息 ---------------- */

async function sendChannelMessage(){
  if (_channelSending) return;
  if (!_channelCurrentRoom || !_channelCurrentRoom.id) return;

  var inp = document.getElementById('channelInput');
  var text = inp ? String(inp.value || '').trim() : '';
  if (!text) return;

  if (_channelCurrentRoom.status === 'ended'){
    if (typeof showToast === 'function') showToast('This room has ended');
    return;
  }
  // Phase 6：已離開的房間（History 唯讀）也不能發話
  //   （用最新成員列再確認一次，避免房間 / 成員狀態更新後旗標過期）
  if (_channelReadOnly){
    var mode = _channelRoomMode(_channelCurrentRoom, _channelMembers, _channelMe);
    if (mode){
      if (mode !== _channelReadOnlyReason) _channelApplyReadOnly(mode);
      if (typeof showToast === 'function') showToast(mode === 'ended' ? 'This room has ended' : 'You left this room');
      return;
    }
    _channelApplyReadOnly('');              // 狀態已恢復（例如重新加入）→ 解除唯讀
  }
  if (!window.ChannelData || !ChannelData.isReady()){
    if (typeof showToast === 'function') showToast('Please sign in first');
    return;
  }

  _channelSending = true;
  var btn = document.getElementById('channelSendBtn');
  if (btn) btn.disabled = true;
  // Phase 3：先收起 @ 選單，再解析這則訊息 @ 了哪些角色
  _channelCloseMention();
  var mentionIds = _channelParseMentions(text);
  try {
    var me = _channelMe || {};
    var row = await ChannelData.sendMessage(_channelCurrentRoom.id, {
      content: text,
      characterId: me.character_id || null,
      characterName: me.character_name || me.display_name || null,
      characterAvatar: me.character_avatar || null,
      // Phase 4：人類暱稱 / 頭像（顯示在訊息上是暱稱，不是角色名）
      senderName: me.display_name || _channelDefaultNickname() || null,
      senderAvatar: me.user_avatar || _channelDefaultAvatarUrl() || null,
      mentionCharIds: mentionIds
    });
    if (inp){ inp.value = ''; channelAutoGrow(inp); }
    if (row) appendChannelMessage(row);      // 立即顯示（realtime 回音會被去重）
  } catch (err){
    console.error('[channel] 發送訊息失敗:', err);
    var code = (window.ChannelData && ChannelData.friendlyError)
      ? ChannelData.friendlyError(err)
      : String((err && err.message) || err);
    if (typeof showToast === 'function') showToast('Send failed: ' + code);
  } finally {
    _channelSending = false;
    if (btn && _channelCurrentRoom && _channelCurrentRoom.status !== 'ended') btn.disabled = false;
  }
}

function channelAutoGrow(el){
  if (!el) return;
  el.style.height = 'auto';
  var max = 100;
  el.style.height = Math.min(el.scrollHeight || 0, max) + 'px';
}

function channelInputKeydown(e){
  if (!e) return;
  // Phase 3：@ 選單展開時，上下鍵選取、Enter/Tab 確認、Esc 關閉
  if (_channelMentionOpen && _channelMentionList.length){
    if (e.key === 'ArrowDown'){ e.preventDefault(); _channelMentionMove(1); return; }
    if (e.key === 'ArrowUp'){ e.preventDefault(); _channelMentionMove(-1); return; }
    if (e.key === 'Escape'){ e.preventDefault(); _channelCloseMention(); return; }
    if ((e.key === 'Enter' || e.key === 'Tab') && !e.isComposing){
      e.preventDefault();
      channelSelectMention(_channelMentionIndex);
      return;
    }
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing){
    e.preventDefault();
    sendChannelMessage();
  }
}

function _channelFallbackCopy(text){
  try {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  } catch (e) { /* ignore */ }
}

async function leaveChannelRoom(){
  if (!_channelCurrentRoom || !_channelCurrentRoom.id){ exitChannelRoom(); return; }
  if (!window.ChannelData || !ChannelData.isReady()){ exitChannelRoom(); return; }
  try {
    await ChannelData.leaveRoom(_channelCurrentRoom.id);
    unsubscribeChannelRealtime();
    closeChannelRoomInfo();
    _channelCurrentRoom = null;
    _channelMembers = null;
    _channelMe = null;
    if (typeof showToast === 'function') showToast('Left room — moved to History');
    _channelTab = 'history';                // Phase 6：直接跳到 History 讓使用者看到剛才的房間
    nav('screen-channel');
    renderChannel();
    loadChannelRooms();
  } catch (err){
    console.error('[channel] 離開房間失敗:', err);
    if (typeof showToast === 'function') showToast('Could not leave room');
  }
}

async function endChannelRoom(){
  if (!_channelCurrentRoom || !_channelCurrentRoom.id) return;
  if (!window.ChannelData || !ChannelData.isReady()) return;
  try {
    await ChannelData.endRoom(_channelCurrentRoom.id);
    unsubscribeChannelRealtime();
    closeChannelRoomInfo();
    _channelCurrentRoom = null;
    _channelMembers = null;
    _channelMe = null;
    if (typeof showToast === 'function') showToast('Room ended — moved to History');
    _channelTab = 'history';                // Phase 6：直接跳到 History 讓使用者看到剛才的房間
    nav('screen-channel');
    renderChannel();
    loadChannelRooms();
  } catch (err){
    console.error('[channel] 結束房間失敗:', err);
    if (typeof showToast === 'function') showToast('Could not end room');
  }
}

/* ---------- Phase 5：頭像本地上傳（壓成 Base64 填進頭像欄位） ---------- */

var CHANNEL_AVATAR_MAX_DIM   = 256;          // 壓縮後最長邊（px）
var CHANNEL_AVATAR_MAX_CHARS = 500 * 1024;   // data URL 字元上限（≈500KB，與 channel-data.js 一致）

/* http(s) 或「未超過上限的 data:image Base64」都算可攜頭像 */
function _channelIsPortableAvatar(v){
  var s = (v == null) ? '' : String(v).trim();
  if (/^https?:\/\//i.test(s)) return true;
  return /^data:image\//i.test(s) && s.length <= CHANNEL_AVATAR_MAX_CHARS;
}

/* data URL → 實際位元組數（base64 每 4 字元 3 bytes，只是給提示用） */
function _channelDataUrlBytes(v){
  var s = String(v || '');
  var i = s.indexOf('base64,');
  if (i === -1) return s.length;
  return Math.round((s.length - i - 7) * 3 / 4);
}

/* 取得頭像欄位，並記住它原本的 placeholder（清空時要還原） */
function _channelAvatarEl(textId){
  var el = document.getElementById(textId);
  if (!el) return null;
  if (!el.dataset) return el;
  if (el.dataset.ph0 === undefined){
    el.dataset.ph0 = (el.getAttribute ? (el.getAttribute('placeholder') || '') : '');
  }
  return el;
}

/* 把值放進頭像欄位：
   上傳的 Base64 不放進 <input> 的 value（避免一大串字），改存 dataset.avatarData + 小預覽
   手打的 URL 則照舊放在 value 裡 */
function _channelSetAvatar(textId, value){
  var el = _channelAvatarEl(textId);
  var v = (value == null) ? '' : String(value).trim();
  if (el){
    if (/^data:image\//i.test(v)){
      el.value = '';
      if (el.dataset) el.dataset.avatarData = v;
      if (el.classList) el.classList.add('has-upload');
      el.placeholder = 'Uploaded image ✓';
    } else {
      el.value = v;
      if (el.dataset) delete el.dataset.avatarData;
      if (el.classList) el.classList.remove('has-upload');
      el.placeholder = (el.dataset && el.dataset.ph0) || '';
    }
  }
  _channelSyncAvatarPreview(textId);
}

/* 同步小預覽圖（value 或上傳的 Base64） */
function _channelSyncAvatarPreview(textId){
  var el = document.getElementById(textId);
  var img = document.getElementById(textId + 'Preview');
  if (!img) return;
  var v = el ? String(el.value || '').trim() : '';
  if (!v && el && el.dataset) v = String(el.dataset.avatarData || '').trim();
  if (_channelIsPortableAvatar(v)){
    img.src = v;
    img.style.display = 'block';
  } else {
    if (img.removeAttribute) img.removeAttribute('src');
    img.style.display = 'none';
  }
}

/* 使用者手動改欄位 → 上傳的圖就不再是有效值（以打的 URL 為準） */
function channelAvatarTyping(el){
  if (!el) return;
  if (String(el.value || '').trim() && el.dataset && el.dataset.avatarData){
    delete el.dataset.avatarData;
    if (el.classList) el.classList.remove('has-upload');
    el.placeholder = el.dataset.ph0 || '';
  }
  _channelSyncAvatarPreview(el.id);
}

function channelClearAvatar(textId){
  _channelSetAvatar(textId, '');
}

/* 畫布：等比縮到 size 以內；JPEG 沒有透明 → 先鋪白底（否則透明區變黑） */
function _channelCanvasFor(img, size, type){
  var w = (img && (img.naturalWidth || img.width)) || size;
  var h = (img && (img.naturalHeight || img.height)) || size;
  var scale = Math.min(1, size / Math.max(w, h));
  var tw = Math.max(1, Math.round(w * scale));
  var th = Math.max(1, Math.round(h * scale));
  var c = document.createElement('canvas');
  c.width = tw;
  c.height = th;
  var ctx = c.getContext ? c.getContext('2d') : null;
  if (!ctx) return null;
  if (type === 'image/jpeg'){
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, tw, th);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, tw, th);
  return c;
}

/* 逐步降解析度 / 品質，直到長度 ≤ CHANNEL_AVATAR_MAX_CHARS */
function _channelEncodeAvatar(img, allowPng){
  var dims  = [CHANNEL_AVATAR_MAX_DIM, 192, 128];
  var types = allowPng ? ['image/png', 'image/jpeg'] : ['image/jpeg'];
  var quals = [0.9, 0.8, 0.7, 0.6, 0.5];
  var smallest = '';
  for (var d = 0; d < dims.length; d++){
    for (var t = 0; t < types.length; t++){
      var type = types[t];
      var canv = _channelCanvasFor(img, dims[d], type);
      if (!canv) continue;
      var qs = (type === 'image/jpeg') ? quals : [undefined];
      for (var q = 0; q < qs.length; q++){
        var url = '';
        try { url = canv.toDataURL(type, qs[q]); } catch (e) { url = ''; }
        if (!url || url.length < 64) continue;
        if (!smallest || url.length < smallest.length) smallest = url;
        if (url.length <= CHANNEL_AVATAR_MAX_CHARS){
          canv.width = 0;
          canv.height = 0;
          return url;
        }
      }
      canv.width = 0;
      canv.height = 0;
    }
  }
  return (smallest && smallest.length <= CHANNEL_AVATAR_MAX_CHARS) ? smallest : '';
}

/* 檔案 → 壓縮後的 data URL（256px 內、500KB 內） */
function _channelCompressImage(file, onOk, onErr){
  onOk  = (typeof onOk  === 'function') ? onOk  : function(){};
  onErr = (typeof onErr === 'function') ? onErr : function(){};
  if (!file) { onErr(new Error('NO_FILE')); return; }
  if (!/^image\//i.test(file.type || '')) { onErr(new Error('NOT_IMAGE')); return; }
  if (typeof FileReader !== 'function' || typeof document === 'undefined' || !document.createElement){
    onErr(new Error('UNSUPPORTED'));
    return;
  }

  var done = false;
  var reader = new FileReader();
  var timer = setTimeout(function(){
    if (done) return;
    done = true;
    try { reader.abort(); } catch (e) {}
    onErr(new Error('TIMEOUT'));
  }, 20000);

  reader.onerror = function(){
    if (done) return;
    done = true;
    clearTimeout(timer);
    onErr(new Error('READ_FAILED'));
  };
  reader.onload = function(e){
    if (done) return;
    var src = (e && e.target && e.target.result) || reader.result || '';
    if (!src){
      done = true;
      clearTimeout(timer);
      onErr(new Error('READ_FAILED'));
      return;
    }
    var img = new Image();
    img.onerror = function(){
      if (done) return;
      done = true;
      clearTimeout(timer);
      onErr(new Error('DECODE_FAILED'));
    };
    img.onload = function(){
      if (done) return;
      done = true;
      clearTimeout(timer);
      var out = '';
      try { out = _channelEncodeAvatar(img, /png/i.test(file.type || '')); } catch (err) { out = ''; }
      if (!out) { onErr(new Error('ENCODE_FAILED')); return; }
      onOk(out);
    };
    img.src = src;
  };
  reader.readAsDataURL(file);
}

/* `<input type="file">` 的 onchange：壓縮 → 填回頭像欄位 */
function channelAvatarFileChange(inputEl, textId){
  var file = (inputEl && inputEl.files) ? inputEl.files[0] : null;
  if (!file) return;

  var host = null;
  try { host = (inputEl.closest && inputEl.closest('.channel-upload-btn')) || null; } catch (e) { host = null; }
  if (host && host.classList) host.classList.add('busy');

  var reset = function(){
    if (host && host.classList) host.classList.remove('busy');
    try { inputEl.value = ''; } catch (e) {}    // 清掉才能重選同一張
  };

  if (!/^image\//i.test(file.type || '')){
    reset();
    if (typeof showToast === 'function') showToast('Please choose an image file');
    return;
  }

  if (typeof showToast === 'function') showToast('Compressing image…');
  _channelCompressImage(file, function(dataUrl){
    reset();
    _channelSetAvatar(textId, dataUrl);
    if (typeof showToast === 'function'){
      var kb = Math.max(1, Math.round(_channelDataUrlBytes(dataUrl) / 1024));
      showToast('Avatar ready · ' + kb + ' KB');
    }
  }, function(err){
    reset();
    console.error('[channel] 頭像壓縮失敗:', err);
    if (typeof showToast === 'function') showToast('Could not read that image');
  });
}

/* ---------- Phase 4：人類暱稱 / 頭像 ---------- */

function _channelDefaultNickname(){
  var up = (window.state && state.userProfile) ? state.userProfile : {};
  var u = window.__user || {};
  return String(up.name || u.name || '').trim();
}

function _channelDefaultAvatarUrl(){
  var up = (window.state && state.userProfile) ? state.userProfile : {};
  var a = String(up.avatar || '').trim();
  return _channelIsPortableAvatar(a) ? a : '';      // Phase 5：http(s) 或已壓縮的 Base64 都可預填
}

/* 從表單讀出 profile（暱稱 / 頭像），空字串一律視為未填
   頭像：手打 URL 在 value，上傳的 Base64 在 dataset.avatarData */
function _channelReadProfile(nicknameId, avatarId){
  var nEl = document.getElementById(nicknameId);
  var aEl = document.getElementById(avatarId);
  var avatar = '';
  if (aEl){
    avatar = String(aEl.value || '').trim();
    if (!avatar && aEl.dataset) avatar = String(aEl.dataset.avatarData || '').trim();
  }
  return {
    displayName: nEl ? String(nEl.value || '').trim() : '',
    userAvatar: avatar
  };
}

function _channelPrefillProfile(nicknameId, avatarId){
  var nEl = document.getElementById(nicknameId);
  if (nEl) nEl.value = _channelDefaultNickname();
  _channelSetAvatar(avatarId, _channelDefaultAvatarUrl());
}

/* ---------- 创建房间界面 ---------- */
function openChannelCreate(){
  _channelCreateSelectedCharId = null;
  var nameInp = document.getElementById('channelCreateName');
  if (nameInp) nameInp.value = '';
  _channelPrefillProfile('channelCreateNickname', 'channelCreateAvatar');
  renderChannelCreateChars();
  nav('screen-channel-create');
}
function closeChannelCreate(){ nav('screen-channel'); }
async function confirmChannelCreate(){
  if (_channelBusy) return;
  var nameInp = document.getElementById('channelCreateName');
  var name = nameInp ? nameInp.value.trim() : '';
  if (!name){
    if (typeof showToast === 'function') showToast('Please enter a room name');
    return;
  }
  var ch = _channelCreateSelectedCharId ? _channelFindChar(_channelCreateSelectedCharId) : null;
  if (!ch){
    if (typeof showToast === 'function') showToast('Please choose a character to bring');
    return;
  }
  if (!window.ChannelData || !ChannelData.isReady()){
    if (typeof showToast === 'function') showToast('Please sign in first');
    return;
  }

  _channelBusy = true;
  var btn = document.querySelector('#screen-channel-create .form-btn.primary');
  if (btn) btn.disabled = true;
  try {
    var profile = _channelReadProfile('channelCreateNickname', 'channelCreateAvatar');
    var room = await ChannelData.createRoom({ name: name, character: ch, profile: profile });
    if (typeof showToast === 'function') showToast('Room created · code ' + room.invite_code);
    nav('screen-channel');
    openChannelRoom(room.id, room);
    loadChannelRooms({ silent: true });
  } catch (err){
    console.error('[channel] 建立房間失敗:', err);
    var code = (window.ChannelData && ChannelData.friendlyError) ? ChannelData.friendlyError(err) : String(err);
    if (typeof showToast === 'function') showToast('Create failed: ' + code);
  } finally {
    _channelBusy = false;
    if (btn) btn.disabled = false;
  }
}
function renderChannelCreateChars(){
  _channelRenderCharPicker('channelCreateCharList', _channelCreateSelectedCharId, 'selectChannelCreateChar');
}
function selectChannelCreateChar(id){
  _channelCreateSelectedCharId = (_channelCreateSelectedCharId === id) ? null : id;
  renderChannelCreateChars();
}

/* ---------- 加入房间弹窗 ---------- */
function channelJoinFromInput(){
  var inp = document.getElementById('channelJoinInput');
  openChannelJoin(inp ? inp.value.trim() : '');    // 房间码预填
}
function openChannelJoin(prefill){
  var modal = document.getElementById('channelJoinModal');
  var codeInp = document.getElementById('channelJoinCode');
  if (codeInp) codeInp.value = prefill || '';
  _channelJoinSelectedCharId = null;
  _channelPrefillProfile('channelJoinNickname', 'channelJoinAvatar');
  renderChannelJoinChars();
  if (modal) modal.classList.add('show');
}
function closeChannelJoin(){
  var modal = document.getElementById('channelJoinModal');
  if (modal) modal.classList.remove('show');
}
async function confirmChannelJoin(){
  if (_channelBusy) return;
  var codeInp = document.getElementById('channelJoinCode');
  var code = codeInp ? codeInp.value.trim().toUpperCase() : '';
  if (!code){
    if (typeof showToast === 'function') showToast('Please enter a room code');
    return;
  }
  var ch = _channelJoinSelectedCharId ? _channelFindChar(_channelJoinSelectedCharId) : null;
  if (!ch){
    if (typeof showToast === 'function') showToast('Please choose a character to bring');
    return;
  }
  if (!window.ChannelData || !ChannelData.isReady()){
    if (typeof showToast === 'function') showToast('Please sign in first');
    return;
  }

  _channelBusy = true;
  try {
    var profile = _channelReadProfile('channelJoinNickname', 'channelJoinAvatar');
    var room = await ChannelData.joinRoomByCode(code, ch, profile);
    closeChannelJoin();
    if (typeof showToast === 'function') showToast('Joined room');
    nav('screen-channel');
    openChannelRoom(room.id, room);
    loadChannelRooms({ silent: true });
  } catch (err){
    console.error('[channel] 加入房間失敗:', err);
    var msgMap = {
      ROOM_NOT_FOUND: 'No room with that code',
      ROOM_ENDED: 'This room has ended',
      ROOM_FULL: 'This room is full'
    };
    var msg = msgMap[err && err.message]
      || ('Join failed: ' + ((window.ChannelData && ChannelData.friendlyError) ? ChannelData.friendlyError(err) : String(err)));
    if (typeof showToast === 'function') showToast(msg);
  } finally {
    _channelBusy = false;
  }
}
function renderChannelJoinChars(){
  _channelRenderCharPicker('channelJoinCharList', _channelJoinSelectedCharId, 'selectChannelJoinChar');
}
function selectChannelJoinChar(id){
  _channelJoinSelectedCharId = (_channelJoinSelectedCharId === id) ? null : id;
  renderChannelJoinChars();
}

/* ---------- 通用角色选择器（单选） ---------- */
function _channelRenderCharPicker(containerId, selectedId, onSelectFn){
  var c = document.getElementById(containerId);
  if (!c) return;
  var cs = _channelChars();
  if (!cs.length){
    c.innerHTML = '<div class="channel-char-empty">No characters yet.<br>Create a character first to bring one along.</div>';
    return;
  }
  var h = '';
  cs.forEach(function(ch){
    var sel = (ch.id === selectedId);
    h += '<div class="channel-char-item'+(sel?' selected':'')+'" onclick="'+onSelectFn+'(\''+ch.id+'\')">'
      +    '<div class="channel-char-avatar">'+_channelCharAvatar(ch)+'</div>'
      +    '<div class="channel-char-name">'+_channelEsc(_channelCharName(ch))+'</div>'
      +    '<div class="channel-char-radio">'+(sel?_channelRadioCheck():'')+'</div>'
      +  '</div>';
  });
  c.innerHTML = h;
}

/* ---------- 全局导出 ---------- */
window.openChannel             = openChannel;
window.renderChannel           = renderChannel;
window.renderChannelRoomList   = renderChannelRoomList;
window.switchChannelTab        = switchChannelTab;
window.openChannelRoom         = openChannelRoom;
window.exitChannelRoom         = exitChannelRoom;
window.openChannelCreate       = openChannelCreate;
window.closeChannelCreate      = closeChannelCreate;
window.confirmChannelCreate    = confirmChannelCreate;
window.selectChannelCreateChar = selectChannelCreateChar;
window.channelJoinFromInput    = channelJoinFromInput;
window.openChannelJoin         = openChannelJoin;
window.closeChannelJoin        = closeChannelJoin;
window.confirmChannelJoin      = confirmChannelJoin;
window.selectChannelJoinChar   = selectChannelJoinChar;
window.loadChannelRooms        = loadChannelRooms;
window.loadChannelRoom         = loadChannelRoom;
window.refreshChannelRoom      = refreshChannelRoom;
window.channelIsReadOnly       = channelIsReadOnly;   // Phase 6
window.renderChannelRoom       = renderChannelRoom;
window.renderChannelRoomInfo   = renderChannelRoomInfo;
window.openChannelRoomInfo     = openChannelRoomInfo;
window.closeChannelRoomInfo    = closeChannelRoomInfo;
window.copyChannelInviteCode   = copyChannelInviteCode;
window.leaveChannelRoom        = leaveChannelRoom;
window.endChannelRoom          = endChannelRoom;
// Phase 2：即時聊天
window.renderChannelMessages   = renderChannelMessages;
window.appendChannelMessage    = appendChannelMessage;
window.sendChannelMessage      = sendChannelMessage;
// Phase 3：@ 提及
window.channelOnInput          = channelOnInput;
window.channelSelectMention    = channelSelectMention;
window.channelParseMentions    = _channelParseMentions;
window.channelMentionHtml      = _channelMentionHtml;
window.channelMentionBlur      = channelMentionBlur;
window.channelAutoGrow         = channelAutoGrow;
window.channelInputKeydown     = channelInputKeydown;
window.channelScrollToBottom   = channelScrollToBottom;
window.subscribeChannelRealtime   = subscribeChannelRealtime;
window.unsubscribeChannelRealtime = unsubscribeChannelRealtime;

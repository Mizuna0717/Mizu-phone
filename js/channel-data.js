// ========== js/channel-data.js ==========
// Channel 雲端資料層（Supabase）— Phase 0 / 1 / 4
// 只負責資料存取，不碰 DOM。UI 請呼叫 window.ChannelData.*
//
// 依賴：window.__supabase（由 auth.js 建立）、window.__user（登入者）、
//       getCharDisplayName（characters.js，選用）
//
// 重要設計（對應規劃決策）：
//   • 每位使用者的 AI 由「自己的瀏覽器 + 自己的 API key」產生（方案 A）
//   • MVP 只做 @ 提及回覆，隨機插話留到 Phase 4
//   • 頭像只把 http(s) URL 或「壓縮後的 Base64 data:image（≤500KB）」寫入雲端
//     （Phase 5：建立 / 加入房間可本地上傳圖片，前端壓到 256px 內）
//   • Phase 4：room_members.user_avatar（人類頭像）、
//              room_messages.sender_name / sender_avatar（人類發言快照）
//   • Phase 6：History（已結束 / 已離開的房間）仍會列出來，但只能唯讀瀏覽
//              → listMyRooms 連 status='left' 的成員列一起回傳（多帶 my_status）
(function () {
  'use strict';

  var T_ROOMS    = 'rooms';
  var T_MEMBERS  = 'room_members';
  var T_MESSAGES = 'room_messages';

  // 排除易混淆字元 0/O/1/I
  var CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var CODE_LEN = 6;

  /* ---------------- 設備級隔離（Phase 3） ----------------
     房間列表只顯示「本裝置加入過」的房間：
       即使同一個帳號在另一台電腦 / 另一個瀏覽器登入，
       只要該裝置沒有輸入過邀請碼（或建過房），就看不到這些房間。
     儲存格式：{ "<user_id>": ["<room_id>", ...] }
     （用物件包一層，避免同裝置切換帳號時互相看到對方的房間） */
  var LS_JOINED_ROOMS = 'mizu_joined_rooms';
  var LS_JOINED_MAX   = 200;      // 每帳號最多記住 200 筆，避免無限成長
  // ★ 想回到「同帳號所有裝置都看得到房間」→ 把這裡改成 false 即可
  var DEVICE_ISOLATION = true;

  function _lsGet(key) {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return null;
      return localStorage.getItem(key);
    } catch (e) { return null; }
  }

  function _lsSet(key, val) {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return false;
      localStorage.setItem(key, val);
      return true;
    } catch (e) { return false; }
  }

  function _readJoinedMap() {
    var raw = _lsGet(LS_JOINED_ROOMS);
    if (!raw) return {};
    try {
      var obj = JSON.parse(raw);
      return (obj && typeof obj === 'object') ? obj : {};
    } catch (e) { return {}; }
  }

  // 本裝置、目前帳號加入過的 room id
  function deviceRoomIds() {
    var uid = currentUserId();
    if (!uid) return [];
    var arr = _readJoinedMap()[uid];
    return Array.isArray(arr) ? arr.slice() : [];
  }

  // 建房 / 輸入邀請碼成功後呼叫
  function rememberDeviceRoom(roomId) {
    var uid = currentUserId();
    if (!uid || !roomId) return false;
    var map = _readJoinedMap();
    var arr = Array.isArray(map[uid]) ? map[uid].slice() : [];
    if (arr.indexOf(roomId) === -1) arr.push(roomId);
    if (arr.length > LS_JOINED_MAX) arr = arr.slice(arr.length - LS_JOINED_MAX);
    map[uid] = arr;
    return _lsSet(LS_JOINED_ROOMS, JSON.stringify(map));
  }

  // 離開 / 結束房間後呼叫
  function forgetDeviceRoom(roomId) {
    var uid = currentUserId();
    if (!uid || !roomId) return false;
    var map = _readJoinedMap();
    if (!Array.isArray(map[uid])) return false;
    var arr = map[uid].filter(function (id) { return id !== roomId; });
    if (arr.length) map[uid] = arr;
    else delete map[uid];
    return _lsSet(LS_JOINED_ROOMS, JSON.stringify(map));
  }

  /* ---------------- 基礎 ---------------- */

  function getClient() {
    if (window.__supabase && window.__supabase.from) return window.__supabase;
    if (window.mizuAuth && window.mizuAuth.client && window.mizuAuth.client.from) {
      return window.mizuAuth.client;
    }
    return null;
  }

  function currentUserId() {
    var u = window.__user;
    return (u && u.id) ? u.id : null;
  }

  function isReady() {
    return !!getClient() && !!currentUserId();
  }

  function assertReady() {
    if (!getClient()) throw new Error('SUPABASE_NOT_READY');
    if (!currentUserId()) throw new Error('NOT_LOGGED_IN');
  }

  function genCode() {
    var out = '';
    var i;
    if (window.crypto && window.crypto.getRandomValues) {
      var arr = new Uint32Array(CODE_LEN);
      window.crypto.getRandomValues(arr);
      for (i = 0; i < CODE_LEN; i++) out += CODE_ALPHABET[arr[i] % CODE_ALPHABET.length];
    } else {
      for (i = 0; i < CODE_LEN; i++) {
        out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
      }
    }
    return out;
  }

  function friendlyError(e) {
    if (!e) return 'UNKNOWN';
    if (e.code === 'SUPABASE_NOT_READY') return 'SUPABASE_NOT_READY';
    if (e.code === 'NOT_LOGGED_IN') return 'NOT_LOGGED_IN';
    var m = e.message || String(e);
    if (e.code === '42P01' || /relation .* does not exist|does not exist/i.test(m)) return 'SCHEMA_MISSING';
    // PostgREST 欄位不存在（例如還沒跑 channel-phase3-mentions.sql）
    if (e.code === '42703' || /could not find the '.*' column|column .* does not exist/i.test(m)) return 'SCHEMA_MISSING';
    if (/row-level security|violates row-level|permission denied/i.test(m)) return 'RLS_DENIED';
    if (/duplicate key/i.test(m)) return 'DUPLICATE';
    if (/JWT expired|invalid JWT/i.test(m)) return 'AUTH_EXPIRED';
    return m;
  }

  /* ---------------- 角色快照 ---------------- */

  function charDisplayName(ch) {
    if (typeof getCharDisplayName === 'function') {
      try { var n = getCharDisplayName(ch); if (n) return n; } catch (e) {}
    }
    if (!ch) return '';
    if (ch.notes && String(ch.notes).trim()) return String(ch.notes).trim();
    return ch.name || '';
  }

  // 只有跨裝置可用的 URL 才寫入雲端；本機 data:/blob: 先略過
  function portableAvatar(ch) {
    var a = (ch && ch.avatar) ? String(ch.avatar) : '';
    return /^https?:\/\//i.test(a) ? a : null;
  }

  // 人類頭像 / 任意 URL 欄位（Phase 4 / 5）
  // ★ Phase 5：允許本地上傳的 Base64（前端已壓到 256px 內），但字元數上限 500KB
  //   → 太大的一律視為不可攜（回 null），避免 room_members / room_messages 被塞爆
  var AVATAR_MAX_CHARS = 500 * 1024;

  function portableUrl(url) {
    var a = (url == null) ? '' : String(url).trim();
    if (/^https?:\/\//i.test(a)) return a;
    if (/^data:image\//i.test(a) && a.length <= AVATAR_MAX_CHARS) return a;
    return null;
  }

  // 訊息上的頭像快照：只存跨裝置可用的 http(s) URL。
  // Base64 頭像只存在 room_members.user_avatar 一份，訊息端由 channel.js 回查成員表，
  // 避免每則訊息都複製幾十 KB 的 Base64（50 則訊息就多 2MB）。
  function portableAvatarSnapshot(url) {
    var a = (url == null) ? '' : String(url).trim();
    return /^https?:\/\//i.test(a) ? a : null;
  }

  function buildCharacterSnapshot(ch) {
    if (!ch) return { id: null, name: '', avatar: null, persona: '' };
    var persona = ch.systemPrompt || ch.personality || '';
    if (!persona && ch.notes) persona = ch.notes;
    return {
      id: ch.id || null,
      name: charDisplayName(ch) || ch.name || 'Character',
      avatar: portableAvatar(ch),
      persona: String(persona || '').slice(0, 2000)
    };
  }

  /* ---------------- 房間 ---------------- */

  async function createRoom(opts) {
    assertReady();
    opts = opts || {};
    var name = String(opts.name || '').trim();
    if (!name) throw new Error('NAME_REQUIRED');

    var client = getClient();
    var uid = currentUserId();
    var lastErr = null;
    var attempt;

    for (attempt = 0; attempt < 5; attempt++) {
      var res = await client.from(T_ROOMS).insert({
        invite_code: genCode(),
        name: name,
        topic: opts.topic || null,
        host_user_id: uid,
        status: 'ongoing'
      }).select().single();

      if (!res.error) {
        await joinRoom(res.data.id, opts.character, opts.profile);
        return res.data;
      }
      lastErr = res.error;
      // 只有邀請碼撞號才重試
      if (!/duplicate key/i.test(res.error.message || '')) break;
    }
    throw lastErr || new Error('CREATE_FAILED');
  }

  async function findRoomByCode(code) {
    var client = getClient();
    if (!client) throw new Error('SUPABASE_NOT_READY');
    code = String(code || '').trim().toUpperCase();
    if (!code) return null;
    var res = await client.from(T_ROOMS).select('*').eq('invite_code', code).maybeSingle();
    if (res.error) throw res.error;
    return res.data || null;
  }

  async function joinRoom(roomId, character, profile) {
    assertReady();
    var client = getClient();
    var uid = currentUserId();
    var user = window.__user || {};
    var snap = buildCharacterSnapshot(character);
    profile = profile || {};

    // Phase 4：人類暱稱 / 頭像（可留空 → 退回帳號資料）
    var displayName = String(profile.displayName || '').trim() || String(user.name || '').trim() || 'User';
    var userAvatar = portableUrl(profile.userAvatar);

    var res = await client.from(T_MEMBERS).upsert({
      room_id: roomId,
      user_id: uid,
      display_name: displayName,
      user_avatar: userAvatar,
      character_id: snap.id,
      character_name: snap.name,
      character_avatar: snap.avatar,
      character_persona: snap.persona,
      status: 'active',
      last_seen_at: new Date().toISOString()
    }, { onConflict: 'room_id,user_id' });

    if (res.error) throw res.error;
    rememberDeviceRoom(roomId);                 // ★ 設備級隔離：記住「這台裝置」加入過
    return true;
  }

  async function joinRoomByCode(code, character, profile) {
    assertReady();
    var room = await findRoomByCode(code);
    if (!room) throw new Error('ROOM_NOT_FOUND');
    if (room.status === 'ended') throw new Error('ROOM_ENDED');

    var members = await listMembers(room.id);
    var uid = currentUserId();
    var activeCount = 0;
    var alreadyIn = false;
    for (var i = 0; i < members.length; i++) {
      if (members[i].status === 'active') {
        activeCount++;
        if (members[i].user_id === uid) alreadyIn = true;
      }
    }
    if (!alreadyIn && room.max_members && activeCount >= room.max_members) {
      throw new Error('ROOM_FULL');
    }
    await joinRoom(room.id, character, profile);
    return room;
  }

  async function listMyRooms() {
    if (!isReady()) return [];
    var client = getClient();
    var uid = currentUserId();

    // Phase 6：不再只抓 status='active' ——
    //   已離開（left）的房間要能出現在 History 分頁裡（唯讀）
    var res = await client.from(T_MEMBERS)
      .select('room_id, status, character_name, character_avatar, rooms(id,name,topic,invite_code,host_user_id,status,max_members,created_at,updated_at)')
      .eq('user_id', uid);
    if (res.error) throw res.error;

    var rows = (res.data || []).filter(function (r) { return !!r.rooms; });
    if (!rows.length) return [];

    var roomIds = rows.map(function (r) { return r.room_id; });

    // 一次抓出所有房間的成員，前端計數（避免 N+1）
    var memRes = await client.from(T_MEMBERS)
      .select('room_id')
      .in('room_id', roomIds)
      .eq('status', 'active');

    var counts = {};
    if (!memRes.error) {
      (memRes.data || []).forEach(function (m) {
        counts[m.room_id] = (counts[m.room_id] || 0) + 1;
      });
    }

    var out = rows.map(function (r) {
      var room = r.rooms || {};
      return {
        id: room.id,
        name: room.name || 'Room',
        topic: room.topic || '',
        invite_code: room.invite_code || '',
        host_user_id: room.host_user_id || null,
        status: room.status || 'ongoing',
        max_members: room.max_members || 8,
        created_at: room.created_at,
        member_count: counts[r.room_id] || 0,
        // Phase 6：我在這間房間的狀態（'active' | 'left'）→ 決定 History 是否唯讀
        my_status: r.status || 'active',
        my_char_name: r.character_name || '',
        my_char_avatar: r.character_avatar || null
      };
    });

    // ongoing 在前、active 在 left 前、新到舊
    out.sort(function (a, b) {
      if (a.status !== b.status) return a.status === 'ongoing' ? -1 : 1;
      if (a.my_status !== b.my_status) return a.my_status === 'active' ? -1 : 1;
      return new Date(b.created_at || 0) - new Date(a.created_at || 0);
    });

    // ★ 設備級隔離：只回傳「本裝置」加入過的房間
    //   （雲端仍是同一帳號的資料，但沒在這台裝置輸入過邀請碼就不顯示）
    //   忘了跑過 → DEVICE_ISOLATION=false 就恢復舊行為
    if (DEVICE_ISOLATION) {
      var deviceIds = deviceRoomIds();
      var allowed = {};
      deviceIds.forEach(function (id) { allowed[id] = true; });
      out = out.filter(function (r) { return !!allowed[r.id]; });
    }

    return out;
  }

  async function getRoom(roomId) {
    if (!isReady()) return null;
    var res = await getClient().from(T_ROOMS).select('*').eq('id', roomId).maybeSingle();
    if (res.error) throw res.error;
    return res.data || null;
  }

  async function listMembers(roomId) {
    if (!isReady()) return [];
    var res = await getClient().from(T_MEMBERS)
      .select('room_id,user_id,display_name,user_avatar,character_id,character_name,character_avatar,status,joined_at,last_seen_at')
      .eq('room_id', roomId)
      .order('joined_at', { ascending: true });
    if (res.error) throw res.error;
    return res.data || [];
  }

  async function leaveRoom(roomId) {
    if (!isReady()) return false;
    var res = await getClient().from(T_MEMBERS)
      .update({ status: 'left', last_seen_at: new Date().toISOString() })
      .eq('room_id', roomId)
      .eq('user_id', currentUserId());
    if (res.error) throw res.error;
    // Phase 6：保留本裝置記錄 → 這間房間會移到 History（唯讀），不會憑空消失
    rememberDeviceRoom(roomId);
    return true;
  }

  async function endRoom(roomId) {
    if (!isReady()) return false;
    var res = await getClient().from(T_ROOMS)
      .update({ status: 'ended' })
      .eq('id', roomId)
      .eq('host_user_id', currentUserId());
    if (res.error) throw res.error;
    // Phase 6：保留本裝置記錄 → 結束後在 History 仍看得到（唯讀）
    rememberDeviceRoom(roomId);
    return true;
  }

  /* ---------------- 訊息（Phase 2/3 預留） ---------------- */

  async function sendMessage(roomId, opts) {
    if (!isReady()) throw new Error('NOT_READY');
    opts = opts || {};
    // Phase 3：@ 提及（可多個角色）
    var mentionIds = Array.isArray(opts.mentionCharIds)
      ? opts.mentionCharIds.filter(function (id) { return !!id; })
      : [];
    var res = await getClient().from(T_MESSAGES).insert({
      room_id: roomId,
      sender_user_id: opts.asSystem ? null : currentUserId(),
      sender_type: opts.senderType || 'human',
      // Phase 4：人類發言的暱稱 / 頭像快照（AI 訊息仍以 character_* 為準）
      // Phase 5：頭像只快照 http(s)；Base64 頭像留在 room_members.user_avatar（避免每則訊息重複幾十 KB）
      sender_name: opts.senderName || null,
      sender_avatar: portableAvatarSnapshot(opts.senderAvatar),
      character_id: opts.characterId || null,
      character_name: opts.characterName || null,
      character_avatar: opts.characterAvatar || null,
      content: String(opts.content || ''),
      type: opts.type || 'text',
      reply_to: opts.replyTo || null,
      client_msg_id: opts.clientMsgId || null,
      mention_char_ids: mentionIds.length ? mentionIds : null
    }).select().single();
    if (res.error) throw res.error;
    return res.data;
  }

  async function listMessages(roomId, limit) {
    if (!isReady()) return [];
    var res = await getClient().from(T_MESSAGES)
      .select('*')
      .eq('room_id', roomId)
      .order('created_at', { ascending: true })
      .limit(limit || 100);
    if (res.error) throw res.error;
    return res.data || [];
  }

  /* ---------------- 匯出 ---------------- */

  window.ChannelData = {
    // 基礎
    getClient: getClient,
    isReady: isReady,
    currentUserId: currentUserId,
    friendlyError: friendlyError,
    // 設備級隔離（Phase 3）：本裝置加入過的房間清單
    deviceRoomIds: deviceRoomIds,
    rememberDeviceRoom: rememberDeviceRoom,
    forgetDeviceRoom: forgetDeviceRoom,
    // 角色快照
    buildCharacterSnapshot: buildCharacterSnapshot,
    portableUrl: portableUrl,
    avatarMaxChars: AVATAR_MAX_CHARS,
    // 房間
    genCode: genCode,
    createRoom: createRoom,
    findRoomByCode: findRoomByCode,
    joinRoom: joinRoom,
    joinRoomByCode: joinRoomByCode,
    listMyRooms: listMyRooms,
    getRoom: getRoom,
    listMembers: listMembers,
    leaveRoom: leaveRoom,
    endRoom: endRoom,
    // 訊息
    sendMessage: sendMessage,
    listMessages: listMessages
  };

  console.log('[channel-data] ✅ loaded（Phase 4：暱稱 / 頭像 / 手動生成回覆）');
})();

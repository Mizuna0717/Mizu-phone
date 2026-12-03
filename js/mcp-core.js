// ========== mcp-core.js ==========
// MCP-compatible 本機工具核心（陪伴工具）
// Depends: state.js, utils.js, memory.js, api.js
// ★ 純前端、零依賴：工具以 JSON 風格描述，handler 直接操作 state / DOM

var MCP_VERSION = 5;         // v5：mcp-social 接上同源解析代理（/parse）
var MCP_MAX_LOG = 50;        // tool log 最多保留筆數
var MCP_TOOL_ROUNDS = 1;     // 工具執行後最多再追問幾次
var MCP_MAX_CALLS = 2;       // 單次回覆最多執行幾個工具

// 小紅書／抖音連結解析代理（Cloudflare Pages Function / Worker）
// 解析核心在 functions/_lib/social-link.js，部署後同源 /parse 即可用。
// 空字串 = 同源（跟著網站一起部署）；若改用獨立 Worker，填完整網址，
// 例如 'https://mizuphone-social-link.<your-subdomain>.workers.dev'
var MCP_SOCIAL_LINK_BASE = '';
var MCP_SOCIAL_LINK_PATH = '/parse';
var MCP_SOCIAL_LINK_TIMEOUT = 20000;   // 單次解析逾時（毫秒，需大於 Worker 端 12 秒預算）

/* ══════════════════════════════════════════
   1. 預設 Server（可於 MCP Manager 開關）
   ══════════════════════════════════════════ */
var MCP_DEFAULT_SERVERS = [
  {
    id: 'mcp-imessage',
    name: 'iMessage Bridge',
    desc: '讀取聊天記錄，並主動／延後向你推送陪伴訊息。',
    enabled: true,
    transport: 'local',
    tools: ['send_imessage', 'read_imessage']
  },
  {
    id: 'mcp-memory',
    name: 'Companion Memory',
    desc: '記住你的情緒與日常，需要時回憶相關片段。',
    enabled: true,
    transport: 'local',
    tools: ['log_memory', 'recall_memory']
  },
  {
    id: 'mcp-mood',
    name: 'Mood Journal',
    desc: '記住你的心情起伏（memory.log），在你低落時主動關心你。',
    enabled: true,
    transport: 'local',
    tools: ['log_mood', 'mood_history']
  },
  {
    id: 'mcp-schedule',
    name: 'Schedule & Reminder',
    desc: '安排定時問候與提醒，到點自動在 iMessage 發送。',
    enabled: true,
    transport: 'local',
    tools: ['schedule_greeting']
  },
  {
    id: 'mcp-social',
    name: 'Social Link Reader',
    desc: '讀取小紅書／抖音分享連結的內容，讓角色能針對貼文回應。',
    enabled: true,
    transport: 'http',
    tools: ['read_social_link']
  },
  {
    id: 'mcp-ao3',
    name: 'AO3 Fanfic Reader',
    desc: '讀取同人文的完整正文與評論，讓角色了解故事與讀者反應。',
    enabled: true,
    transport: 'local',
    tools: ['read_fanfic']
  },
  {
    id: 'mcp-external',
    name: 'External Servers (HTTP)',
    desc: '遠端 MCP Server（Streamable HTTP）橋接，預留接口。',
    enabled: false,
    transport: 'http',
    tools: []
  }
];

/* ══════════════════════════════════════════
   2. 工具定義（name / serverId / description / params / handler）
   ══════════════════════════════════════════ */
var MCP_TOOLS = [
  {
    name: 'send_imessage',
    serverId: 'mcp-imessage',
    description: '稍後主動傳訊息給使用者（或指定角色），用於不想立刻回覆、想延後關心時。',
    params: { content: '訊息內容', delaySeconds: '延後秒數，預設 0', charId: '目標角色 id，預設目前角色' },
    handler: mcpToolSendImessage
  },
  {
    name: 'read_imessage',
    serverId: 'mcp-imessage',
    description: '讀取最近的聊天記錄，用來回顧你們聊過什麼。',
    params: { charId: '目標角色 id，預設目前角色', limit: '筆數，預設 10' },
    handler: mcpToolReadImessage
  },
  {
    name: 'log_memory',
    serverId: 'mcp-memory',
    description: '把重要的事情或情緒記進記憶庫，之後可以想起。',
    params: { content: '要記住的內容', title: '標題（可選）', memType: 'ftm / stm / ltm，預設 ftm', mood: '情緒（可選）' },
    handler: mcpToolLogMemory
  },
  {
    name: 'recall_memory',
    serverId: 'mcp-memory',
    description: '依關鍵字回憶相關的記憶片段。',
    params: { query: '關鍵字', limit: '筆數，預設 5' },
    handler: mcpToolRecallMemory
  },
  {
    name: 'log_mood',
    serverId: 'mcp-mood',
    description: '把使用者此刻的心情記進 memory.log（之後你會記得他的情緒起伏）。',
    params: { mood: '心情：happy/excited/grateful/calm/nostalgic/tired/anxious/sad/angry/lonely', intensity: '強度 1-5，預設 3', note: '心情的原因，簡短（可選）', tags: '標籤，逗號分隔（可選）' },
    handler: mcpToolLogMood
  },
  {
    name: 'mood_history',
    serverId: 'mcp-mood',
    description: '回顧最近的心情記錄與趨勢，用來理解使用者這段時間的狀態。',
    params: { days: '天數，預設 7', limit: '筆數，預設 5' },
    handler: mcpToolMoodHistory
  },
  {
    name: 'schedule_greeting',
    serverId: 'mcp-schedule',
    description: '安排一段定時問候／提醒，N 分鐘後自動在 iMessage 發送。',
    params: { content: '訊息內容', delayMinutes: '幾分鐘後發送，預設 30', charId: '目標角色 id，預設目前角色' },
    handler: mcpToolScheduleGreeting
  },
  {
    name: 'read_social_link',
    serverId: 'mcp-social',
    description: '讀取小紅書或抖音分享連結的內容（標題、作者、簡介、正文），用來理解使用者貼的貼文並據此回覆。',
    params: { url: '小紅書／抖音連結（短連結會自動展開）', needFullText: '是否要完整正文，預設 false', maxChars: '文字截斷上限，預設 1500' },
    handler: mcpToolReadSocialLink
  },
  {
    name: 'read_fanfic',
    serverId: 'mcp-ao3',
    description: '讀取一篇同人文的完整正文與評論。不確定哪一篇時可傳 title 模糊搜尋，或完全不傳參數讀最新一篇。',
    params: { ficId: '文章 id（可選）', title: '標題關鍵字（可選）' },
    handler: mcpToolReadFanfic
  }
];

/* ══════════════════════════════════════════
   3. 內部共用函式
   ══════════════════════════════════════════ */
function mcpFindChar(charId) {
  if (!charId) return null;
  var arr = state.characters || [];
  for (var i = 0; i < arr.length; i++) {
    if (arr[i].id === charId) return arr[i];
  }
  return null;
}

function mcpCharLabel(charId) {
  var ch = mcpFindChar(charId);
  if (ch) {
    if (typeof getCharDisplayName === 'function') return getCharDisplayName(ch);
    return ch.name || '角色';
  }
  if (typeof getGroupById === 'function') {
    var g = getGroupById(charId);
    if (g) return g.name || '群聊';
  }
  return '角色';
}

function mcpIsChatOpen(charId) {
  if (state.currentCharId !== charId) return false;
  var scr = document.getElementById('screen-chat');
  return !!(scr && scr.classList.contains('active'));
}

function mcpNotify(title, body) {
  try {
    if (typeof Notification === 'undefined') return;
    if (Notification.permission !== 'granted') return;
    if (!document.hidden) return;   // 使用者看得到畫面時改用 toast
    var n = new Notification(title || 'Mizu', { body: String(body || '').slice(0, 140), tag: 'mizu-mcp' });
    setTimeout(function () { try { n.close(); } catch (e) {} }, 8000);
  } catch (e) {}
}

// 把一則角色訊息寫進模擬 iMessage（state.chats）
function mcpDeliverMessage(charId, content, meta) {
  charId = charId || state.currentCharId;
  var text = String(content == null ? '' : content).trim();
  if (!charId) return { ok: false, error: '缺少 charId' };
  if (!text) return { ok: false, error: '訊息內容為空' };
  if (!state.chats) state.chats = {};
  if (!state.chats[charId]) state.chats[charId] = [];

  var msg = { id: uid(), role: 'assistant', content: text, type: 'text', timestamp: Date.now() };
  if (meta && meta.via) msg.viaMcp = meta.via;
  state.chats[charId].push(msg);
  if (window.__dirtyChats) window.__dirtyChats.add(charId);

  var open = mcpIsChatOpen(charId);
  if (!open) {
    if (!state.unread) state.unread = {};
    state.unread[charId] = (state.unread[charId] || 0) + 1;
  }

  try { saveState(); } catch (e) {}
  try { if (typeof updateHomeBadge === 'function') updateHomeBadge(); } catch (e) {}
  try {
    // 正在生成回覆時不要重繪，避免清掉 typing indicator
    if (open && !document.getElementById('typingInd') && typeof renderChat === 'function') renderChat();
  } catch (e) {}
  try {
    if (!open && typeof renderCharList === 'function') renderCharList();
  } catch (e) {}

  if (!open) {
    var label = mcpCharLabel(charId);
    try {
      if (!document.hidden && typeof showToast === 'function') showToast(label + '：' + text.slice(0, 40));
    } catch (e) {}
    mcpNotify(label, text);
  }

  return { ok: true, msgId: msg.id, charId: charId, when: msg.timestamp };
}

// 排入延後發送佇列（持久化在 state.mcp.reminders）
function mcpSchedulePush(charId, content, delayMs, via) {
  if (!state.mcp || typeof state.mcp !== 'object') state.mcp = {};
  if (!Array.isArray(state.mcp.reminders)) state.mcp.reminders = [];
  var rem = {
    id: uid(),
    charId: charId || state.currentCharId,
    content: String(content || '').trim(),
    at: Date.now() + Math.max(0, delayMs || 0),
    createdAt: Date.now(),
    fired: false,
    via: via || 'delay'
  };
  state.mcp.reminders.push(rem);
  if (state.mcp.reminders.length > 100) state.mcp.reminders = state.mcp.reminders.slice(-100);
  try { saveState(); } catch (e) {}
  mcpStartReminderTicker();
  return rem;
}

/* ══════════════════════════════════════════
   4. 工具 handler
   ══════════════════════════════════════════ */

async function mcpToolSendImessage(args, charId) {
  var target = args.charId || charId || state.currentCharId;
  var content = String(args.content == null ? '' : args.content).trim();
  if (!content) return { ok: false, error: 'content 不可為空' };

  var delay = parseInt(args.delaySeconds, 10);
  if (isNaN(delay) || delay < 0) delay = 0;
  delay = Math.min(delay, 7 * 24 * 3600);

  if (delay > 0) {
    var rem = mcpSchedulePush(target, content, delay * 1000, 'imessage-delay');
    return { ok: true, scheduled: true, at: rem.at, delaySeconds: delay };
  }
  return mcpDeliverMessage(target, content, { via: 'imessage' });
}

async function mcpToolReadImessage(args, charId) {
  var target = args.charId || charId || state.currentCharId;
  var limit = parseInt(args.limit, 10);
  if (isNaN(limit) || limit <= 0) limit = 10;
  limit = Math.min(limit, 50);

  var msgs = (state.chats && state.chats[target]) ? state.chats[target] : [];
  if (!msgs.length) return { ok: true, count: 0, text: '（還沒有聊天記錄）' };

  var userName = (state.userProfile && state.userProfile.name) ? state.userProfile.name : 'User';
  var lines = msgs.slice(-limit).map(function (m) {
    var who;
    if (m.role === 'user') who = userName;
    else if (m.senderId) who = mcpCharLabel(m.senderId);
    else who = mcpCharLabel(target);
    var body = String(m.content == null ? '' : m.content).replace(/\s+/g, ' ').slice(0, 200);
    if (m.recalled) body = '[已撤回]';
    return who + '：' + body;
  });
  return { ok: true, count: lines.length, text: lines.join('\n') };
}

async function mcpToolLogMemory(args, charId) {
  var content = String(args.content == null ? '' : args.content).trim();
  if (!content) return { ok: false, error: 'content 不可為空' };
  if (typeof saveMemoryEntry !== 'function') return { ok: false, error: '記憶模組未載入' };

  var type = (args.memType === 'stm' || args.memType === 'ltm' || args.memType === 'ftm') ? args.memType : 'ftm';
  var title = String(args.title || 'AI 备忘').trim().slice(0, 40);
  var mood = String(args.mood || '').trim().slice(0, 20);

  saveMemoryEntry(charId || state.currentCharId, type, title, content, { aiLogged: true, mood: mood });
  return { ok: true, memType: type, saved: content.slice(0, 60) };
}

async function mcpToolRecallMemory(args, charId) {
  var query = String(args.query == null ? '' : args.query).trim();
  var limit = parseInt(args.limit, 10);
  if (isNaN(limit) || limit <= 0) limit = 5;
  limit = Math.min(limit, 20);

  var cid = charId || state.currentCharId;
  var list = (state.memories || []).filter(function (m) { return m.charId === cid; });
  if (!list.length) return { ok: true, count: 0, text: '（沒有相關記憶）' };

  var hits = [];
  if (query && window._tfidfRetriever && typeof window._tfidfRetriever.retrieve === 'function') {
    hits = window._tfidfRetriever.retrieve(query, list, limit).map(function (r) { return r.memory; });
  } else if (query) {
    var q = query.toLowerCase();
    hits = list.filter(function (m) {
      return ((m.content || '') + ' ' + (m.title || '')).toLowerCase().indexOf(q) >= 0;
    }).slice(-limit);
  } else {
    hits = list.slice(-limit);
  }

  if (!hits.length) return { ok: true, count: 0, text: '（沒有相關記憶）' };
  var text = hits.map(function (m) {
    var d = m.date ? '(' + m.date + ') ' : '';
    var t = m.title ? m.title + '：' : '';
    return '- ' + d + t + String(m.content || '');
  }).join('\n');
  return { ok: true, count: hits.length, text: text };
}

/* ── Phase 2：memory.log 情緒感知 ── */
async function mcpToolLogMood(args, charId) {
  if (typeof moodLogAdd !== 'function') return { ok: false, error: '心情模組未載入' };
  var entry = moodLogAdd({
    mood: args.mood,
    intensity: args.intensity,
    note: args.note,
    tags: args.tags,
    charId: args.charId || charId || state.currentCharId,
    source: 'ai'
  });
  if (!entry) {
    return { ok: false, error: '無法識別心情，請用 happy / excited / grateful / calm / nostalgic / tired / anxious / sad / angry / lonely' };
  }
  return {
    ok: true,
    mood: entry.mood,
    label: entry.moodZh,
    valence: entry.valence,
    intensity: entry.intensity,
    text: '已記住：' + entry.moodZh + '（' + entry.intensity + '/5）' + (entry.note ? '：' + entry.note : '')
  };
}

async function mcpToolMoodHistory(args, charId) {
  if (typeof moodGetList !== 'function' || typeof moodTrend !== 'function') {
    return { ok: false, error: '心情模組未載入' };
  }
  var days = parseInt(args.days, 10);
  if (isNaN(days) || days <= 0) days = 7;
  days = Math.min(days, 90);
  var limit = parseInt(args.limit, 10);
  if (isNaN(limit) || limit <= 0) limit = 5;
  limit = Math.min(limit, 20);

  var cid = args.charId || charId || state.currentCharId;
  var list = moodGetList(cid, limit);
  if (!list.length) return { ok: true, count: 0, text: '（還沒有心情記錄）' };

  var tr = moodTrend(days, cid);
  var lines = list.map(function (e) {
    return '- ' + moodRelTime(e.ts) + '｜' + e.moodZh + '（' + e.intensity + '/5）' + (e.note ? '：' + e.note : '');
  });
  return {
    ok: true,
    count: list.length,
    avg: tr.avg,
    text: lines.join('\n') + '\n近 ' + days + ' 天：' + tr.summary
  };
}

async function mcpToolScheduleGreeting(args, charId) {
  var content = String(args.content == null ? '' : args.content).trim();
  if (!content) return { ok: false, error: 'content 不可為空' };

  var minutes = parseInt(args.delayMinutes, 10);
  if (isNaN(minutes) || minutes <= 0) minutes = 30;
  minutes = Math.min(minutes, 7 * 24 * 60);

  var rem = mcpSchedulePush(args.charId || charId || state.currentCharId, content, minutes * 60000, 'greeting');
  return { ok: true, scheduled: true, at: rem.at, delayMinutes: minutes };
}

/* ── 社群連結讀取（小紅書／抖音）── */
function mcpDetectSocialPlatform(url) {
  var u = String(url || '');
  if (/xiaohongshu\.com|xhslink\.com|(^|[.\/])xhs\.com/i.test(u)) return 'xiaohongshu';
  if (/douyin\.com|iesdouyin\.com/i.test(u)) return 'douyin';
  return 'unknown';
}

// 解析服務位址：預設同源 /parse；可用 localStorage 或 window 覆寫成獨立 Worker
function mcpSocialLinkBase() {
  try {
    var override = window.MCP_SOCIAL_LINK_BASE_OVERRIDE || localStorage.getItem('mizu.socialLinkBase');
    if (override) return String(override).trim().replace(/\/+$/, '');
  } catch (e) {}
  return String(MCP_SOCIAL_LINK_BASE || '').trim().replace(/\/+$/, '');
}

function mcpSocialLinkEndpoint(url, needFullText, maxChars) {
  return mcpSocialLinkBase() + MCP_SOCIAL_LINK_PATH +
    '?url=' + encodeURIComponent(url) +
    '&full=' + (needFullText ? '1' : '0') +
    '&max=' + maxChars;
}

async function mcpToolReadSocialLink(args, charId) {
  var url = String(args.url == null ? '' : args.url).trim();
  if (!/^https?:\/\//i.test(url)) return { ok: false, error: '請提供 http(s) 連結' };

  var platform = mcpDetectSocialPlatform(url);
  if (platform === 'unknown') {
    return { ok: false, error: '目前只支援小紅書與抖音連結' };
  }

  var needFullText = (args.needFullText === true || args.needFullText === 'true');
  var maxChars = parseInt(args.maxChars, 10);
  if (isNaN(maxChars) || maxChars < 200) maxChars = 1500;
  maxChars = Math.min(maxChars, 8000);

  var endpoint = mcpSocialLinkEndpoint(url, needFullText, maxChars);

  var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, MCP_SOCIAL_LINK_TIMEOUT) : null;

  try {
    var resp = await fetch(endpoint, ctrl ? { signal: ctrl.signal } : {});

    // 失敗時 Worker 一樣回傳 JSON（{ok:false,error,code}），先試著取出可讀訊息
    var data = null;
    try { data = await resp.json(); } catch (e) {}

    if (!resp.ok) {
      if (data && data.error) return { ok: false, error: data.error };
      if (resp.status === 404) {
        return { ok: false, error: '找不到解析端點 /parse（請確認已部署 functions/parse.js）' };
      }
      return { ok: false, error: '解析失敗（HTTP ' + resp.status + '）' };
    }
    if (!data) return { ok: false, error: '解析服務回傳非 JSON' };
    if (data.ok === false) return { ok: false, error: data.error || '解析失敗' };

    var title  = String(data.title || '').trim();
    var author = String(data.author || '').trim();
    var desc   = String(data.desc || '').trim();
    var body   = String(data.textContent || '').trim();
    var plat   = data.platform || platform;
    var type   = data.type || 'unknown';
    var platZh = plat === 'xiaohongshu' ? '小紅書' : (plat === 'douyin' ? '抖音' : plat);

    var parts = ['平台：' + platZh + '｜類型：' + type];
    if (author) parts.push('作者：' + author);
    if (title) parts.push('標題：' + title);
    // 有完整正文（textContent）時就不再重複輸出簡介
    if (desc && !body) parts.push('簡介：' + desc.slice(0, 500));
    if (body) parts.push('正文：' + body.slice(0, maxChars));

    return {
      ok: true,
      platform: plat,
      type: type,
      title: title,
      author: author,
      desc: desc,
      textContent: body,
      text: parts.join('\n'),                 // mcpResultToText 會直接採用這段給 AI
      images: Array.isArray(data.images) ? data.images : [],
      videoUrl: data.videoUrl || '',
      resolvedUrl: data.resolvedUrl || url
    };
  } catch (e) {
    var msg = (e && e.name === 'AbortError') ? '解析逾時' : String((e && e.message) || e);
    return { ok: false, error: '無法讀取連結：' + msg };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/* ── AO3 同人文讀取（完整正文＋評論區）── */
var AO3_FIC_CHAPTER_MAX = 2000;   // 每章最多字數
var AO3_FIC_TOTAL_MAX   = 6000;   // 全文最多字數
var AO3_FIC_COMMENT_MAX = 10;     // 最多評論則數
var AO3_FIC_COMMENT_LEN = 120;    // 每則評論最多字數

function _ao3FicMatchTitle(fic, q) {
  var low = String(q || '').toLowerCase();
  if (!low) return false;
  var hay = [fic.title || '', fic.cpName || '', (fic.tags || []).join(' ')].join(' ').toLowerCase();
  return hay.indexOf(low) >= 0;
}

function _ao3FicToText(fic) {
  var parts = [];
  parts.push('【同人文】《' + (fic.title || '未命名') + '》 by ' + (fic.authorName || '匿名太太') +
    (fic.cpName ? '（CP: ' + fic.cpName + '）' : ''));
  if (fic.tags && fic.tags.length) parts.push('標籤：' + fic.tags.join(', '));
  if (fic.summary) parts.push('簡介：' + fic.summary);

  var chapters = Array.isArray(fic.chapters) ? fic.chapters : [];
  var total = 0;
  if (chapters.length) {
    parts.push('');
    parts.push('── 正文 ──');
    for (var i = 0; i < chapters.length; i++) {
      var c = chapters[i] || {};
      var body = String(c.content || '');
      if (body.length > AO3_FIC_CHAPTER_MAX) body = body.slice(0, AO3_FIC_CHAPTER_MAX) + '…（後略）';
      if (total + body.length > AO3_FIC_TOTAL_MAX) {
        var remain = Math.max(0, AO3_FIC_TOTAL_MAX - total);
        if (remain > 0) {
          parts.push('第' + (i + 1) + '章 ' + (c.title || '') + '：');
          parts.push(body.slice(0, remain) + '…（後略）');
        }
        parts.push('…（其餘章節省略）');
        break;
      }
      total += body.length;
      parts.push('第' + (i + 1) + '章 ' + (c.title || '') + '：');
      parts.push(body);
    }
  }

  var comments = Array.isArray(fic.commentsData) ? fic.commentsData : [];
  if (comments.length) {
    parts.push('');
    parts.push('── 評論區（' + comments.length + ' 則）──');
    comments.slice(0, AO3_FIC_COMMENT_MAX).forEach(function (cm) {
      var txt = String((cm && cm.content) || '').replace(/\s+/g, ' ');
      if (txt.length > AO3_FIC_COMMENT_LEN) txt = txt.slice(0, AO3_FIC_COMMENT_LEN) + '…';
      parts.push('- ' + ((cm && cm.user) || '讀者') + '：' + txt);
    });
    if (comments.length > AO3_FIC_COMMENT_MAX) {
      parts.push('…（其餘 ' + (comments.length - AO3_FIC_COMMENT_MAX) + ' 則省略）');
    }
  }

  return parts.join('\n');
}

async function mcpToolReadFanfic(args, charId) {
  args = args || {};
  var fics = Array.isArray(state.fanfics) ? state.fanfics : [];
  if (!fics.length) return { ok: false, error: '尚無任何同人文' };

  var fic = null;
  var ficId = String(args.ficId == null ? '' : args.ficId).trim();
  var title = String(args.title == null ? '' : args.title).trim();

  if (ficId) {
    for (var i = 0; i < fics.length; i++) {
      if (fics[i] && fics[i].id === ficId) { fic = fics[i]; break; }
    }
    if (!fic) return { ok: false, error: '找不到這篇同人文（ficId=' + ficId + '）' };
  } else if (title) {
    var hits = fics.filter(function (f) { return f && _ao3FicMatchTitle(f, title); });
    if (!hits.length) return { ok: false, error: '找不到標題含「' + title + '」的同人文' };
    if (hits.length > 1) {
      var lines = hits.slice(0, 8).map(function (f, idx) {
        return (idx + 1) + ') 《' + (f.title || '未命名') + '》 by ' + (f.authorName || '匿名太太') + '（ficId=' + f.id + '）';
      });
      return {
        ok: true,
        count: hits.length,
        candidates: hits.slice(0, 8).map(function (f) { return { ficId: f.id, title: f.title, author: f.authorName }; }),
        text: '找到 ' + hits.length + ' 篇相符的同人文，請用 ficId 指定其中一篇再讀：\n' + lines.join('\n')
      };
    }
    fic = hits[0];
  } else {
    fic = fics[0] || null;   // unshift 新增，[0] 即最新一篇
    if (!fic) return { ok: false, error: '尚無任何同人文' };
  }

  return {
    ok: true,
    ficId: fic.id,
    title: fic.title,
    author: fic.authorName,
    cpName: fic.cpName,
    tags: fic.tags || [],
    summary: fic.summary || '',
    chapters: fic.chapters || [],
    comments: (fic.commentsData || []).map(function (c) { return { user: c.user, content: c.content }; }),
    text: _ao3FicToText(fic)
  };
}

/* ══════════════════════════════════════════
   5. Server / 工具啟用狀態
   ══════════════════════════════════════════ */

function mcpGetServers() {
  if (!state.mcp || typeof state.mcp !== 'object') state.mcp = {};
  if (!Array.isArray(state.mcp.servers)) state.mcp.servers = [];

  var needSeed = state.mcp.servers.length === 0 || state.mcp.version !== MCP_VERSION;
  if (needSeed) {
    var prev = {};
    state.mcp.servers.forEach(function (s) { if (s && s.id) prev[s.id] = s; });
    state.mcp.servers = JSON.parse(JSON.stringify(MCP_DEFAULT_SERVERS));
    state.mcp.servers.forEach(function (s) {
      if (prev[s.id] && typeof prev[s.id].enabled === 'boolean') s.enabled = prev[s.id].enabled;
    });
    state.mcp.version = MCP_VERSION;
    try { saveState(); } catch (e) {}
  }

  // 版本沒變也要補上缺少的預設 server（例如新增的 mcp-mood）
  var added = false;
  MCP_DEFAULT_SERVERS.forEach(function (def) {
    var exists = state.mcp.servers.some(function (s) { return s && s.id === def.id; });
    if (!exists) {
      state.mcp.servers.push(JSON.parse(JSON.stringify(def)));
      added = true;
    }
  });
  if (added) {
    state.mcp.version = MCP_VERSION;
    try { saveState(); } catch (e) {}
  }

  return state.mcp.servers;
}

function mcpIsServerEnabled(serverId) {
  var servers = mcpGetServers();
  for (var i = 0; i < servers.length; i++) {
    if (servers[i].id === serverId) return !!servers[i].enabled;
  }
  return false;
}

function mcpIsToolEnabled(name) {
  if (!state.mcp || !state.mcp.toolsEnabled) return true;
  return state.mcp.toolsEnabled[name] !== false;
}

function mcpGetEnabledToolDefs() {
  return MCP_TOOLS.filter(function (t) {
    return mcpIsServerEnabled(t.serverId) && mcpIsToolEnabled(t.name);
  });
}

function mcpCharPermEnabled(charId) {
  if (!charId) return false;
  if (typeof getCharConfig !== 'function') return true;
  var cfg = getCharConfig(charId);
  return !(cfg && cfg.mcpEnabled === false);
}

function mcpIsActiveForChar(charId) {
  if (!state.mcp || state.mcp.enabled === false) return false;
  if (!charId) return false;
  if (!mcpCharPermEnabled(charId)) return false;
  return mcpGetEnabledToolDefs().length > 0;
}

function mcpGetActiveTools(charId) {
  return mcpIsActiveForChar(charId) ? mcpGetEnabledToolDefs() : [];
}

/* ══════════════════════════════════════════
   6. tool_call 解析 / 剝除
   格式：<tool_call>{"name":"...","arguments":{...}}</tool_call>
   ══════════════════════════════════════════ */
var MCP_TOOL_CALL_SRC = '<tool_call>\\s*([\\s\\S]*?)\\s*<\\/tool_call>';

function mcpParseToolCalls(text) {
  var calls = [];
  if (!text) return calls;
  var re = new RegExp(MCP_TOOL_CALL_SRC, 'gi');
  var m;

  while ((m = re.exec(text)) !== null) {
    var raw = (m[1] || '').trim();
    if (!raw) continue;

    var obj = null;
    try { obj = JSON.parse(raw); } catch (e) {}

    if (!obj) {
      var fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (fence) { try { obj = JSON.parse(fence[1]); } catch (e) {} }
    }

    if (!obj) {
      try {
        var fixed = raw
          .replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":')
          .replace(/'/g, '"');
        obj = JSON.parse(fixed);
      } catch (e) {}
    }

    if (!obj) continue;

    var name = obj.name || obj.tool || obj.tool_name;
    var args = obj.arguments || obj.args || obj.input || obj.parameters || {};
    if (typeof args === 'string') { try { args = JSON.parse(args); } catch (e) { args = {}; } }
    if (!name) continue;

    calls.push({
      name: String(name).trim(),
      arguments: (args && typeof args === 'object') ? args : {},
      raw: m[0]
    });
    if (calls.length >= MCP_MAX_CALLS) break;
  }
  return calls;
}

function mcpStripToolCalls(text) {
  if (!text) return '';
  return String(text)
    .replace(new RegExp(MCP_TOOL_CALL_SRC, 'gi'), '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/* ══════════════════════════════════════════
   7. 注入 system prompt 的工具說明
   ══════════════════════════════════════════ */
function mcpBuildToolPromptBlock(charId) {
  var tools = mcpGetActiveTools(charId);
  if (!tools.length) return '';

  var lines = tools.map(function (t) {
    var ps = '';
    if (t.params) {
      ps = Object.keys(t.params).map(function (k) { return k + '(' + t.params[k] + ')'; }).join('，');
    }
    return '- ' + t.name + '：' + t.description + (ps ? '｜參數：' + ps : '');
  }).join('\n');

  var hasSocial = tools.some(function (t) { return t.name === 'read_social_link'; });
  var socialRule = hasSocial
    ? '8. 當使用者分享小紅書／抖音連結時，先用 read_social_link 讀取內容，再根據內容自然回覆，不要臆測貼文內容。\n'
    : '';
  var hasAo3 = tools.some(function (t) { return t.name === 'read_fanfic'; });
  var ao3Rule = hasAo3
    ? '9. 當使用者分享同人文卡片或提到「同人 / 同人文」時，先呼叫 read_fanfic 讀取該篇正文與評論再回覆，不要臆測故事內容。\n'
    : '';

  return '[MCP 陪伴工具]\n' +
    '你可以在需要時調用以下工具。調用格式（必須單獨成行、內容為嚴格 JSON）：\n' +
    '<tool_call>{"name":"工具名","arguments":{...}}</tool_call>\n' +
    '規則：\n' +
    '1. 只有確實需要時才調用；日常對話直接回覆即可，不要為了用工具而用。\n' +
    '2. 一次最多調用 2 個工具；調用後系統會自動執行並把結果回傳，你再輸出給使用者的正式回覆。\n' +
    '3. 不要在正式回覆中展示 <tool_call> 標籤或工具細節。\n' +
    '4. send_imessage 用於「稍後主動傳訊」或「傳給其他角色」；當前對話的即時回覆請直接用【回覆】。\n' +
    '5. 工具只是輔助，請維持角色人設與語氣。\n' +
    '6. log_mood 只在真的從對話感受到使用者的情緒時才記錄（一次對話最多記 1 次），不要為了記錄而記錄。\n' +
    '7. mood_history 是你自己回顧用的，不要把記錄或「系統資料」念給使用者聽，而是化成你自己的記憶與關心。\n' +
    socialRule +
    ao3Rule +
    '可用工具：\n' + lines;
}

/* ══════════════════════════════════════════
   8. Dispatcher / Log
   ══════════════════════════════════════════ */
function mcpResultToText(res) {
  if (!res) return 'ok';
  if (res.ok === false) return 'error: ' + (res.error || 'unknown');
  if (res.text) return String(res.text);

  var keys = Object.keys(res).filter(function (k) {
    return k !== 'ok' && res[k] !== undefined && res[k] !== null;
  });
  if (!keys.length) return 'ok';
  return keys.map(function (k) {
    var v = res[k];
    return k + '=' + (typeof v === 'object' ? JSON.stringify(v) : v);
  }).join(', ');
}

function mcpShortResult(res) {
  if (!res) return '';
  if (res.ok === false) return String(res.error || 'error').slice(0, 80);
  if (res.text) return String(res.text).slice(0, 80);
  return mcpResultToText(res).slice(0, 80);
}

function mcpSafeArgs(args) {
  var out = {};
  if (!args || typeof args !== 'object') return out;
  Object.keys(args).forEach(function (k) {
    var v = args[k];
    if (typeof v === 'string') out[k] = v.length > 120 ? v.slice(0, 120) + '…' : v;
    else if (typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    else out[k] = '[obj]';
  });
  return out;
}

function mcpRecordLog(name, args, result, charId) {
  if (!state.mcp || typeof state.mcp !== 'object') state.mcp = {};
  if (!Array.isArray(state.mcp.toolLog)) state.mcp.toolLog = [];

  state.mcp.toolLog.push({
    ts: Date.now(),
    name: name,
    args: mcpSafeArgs(args),
    ok: !(result && result.ok === false),
    charId: charId || null,
    result: mcpShortResult(result)
  });
  if (state.mcp.toolLog.length > MCP_MAX_LOG) {
    state.mcp.toolLog = state.mcp.toolLog.slice(-MCP_MAX_LOG);
  }

  try { saveState(); } catch (e) {}
  try { if (typeof window.mcpRenderLog === 'function') window.mcpRenderLog(); } catch (e) {}
  try {
    window.dispatchEvent(new CustomEvent('mcp:tool', { detail: { name: name, result: result } }));
  } catch (e) {}
}

// 唯一的工具執行入口：權限檢查 → 執行 → 記帳（任何呼叫端都會留下紀錄）
async function mcpExecuteTool(name, args, charId) {
  var def = null;
  for (var i = 0; i < MCP_TOOLS.length; i++) {
    if (MCP_TOOLS[i].name === name) { def = MCP_TOOLS[i]; break; }
  }

  var res;
  if (!def) {
    res = { ok: false, error: '未知工具：' + name };
  } else if (!mcpIsServerEnabled(def.serverId)) {
    res = { ok: false, error: 'Server 未啟用：' + def.serverId };
  } else if (!mcpIsToolEnabled(name)) {
    res = { ok: false, error: '工具未啟用：' + name };
  } else {
    try {
      var out = await def.handler(args || {}, charId);
      res = (out && typeof out === 'object') ? out : { ok: true, value: out };
    } catch (e) {
      console.error('[MCP] tool error:', name, e);
      res = { ok: false, error: String((e && e.message) || e) };
    }
  }

  mcpRecordLog(name, args || {}, res, charId);
  return res;
}

/* ══════════════════════════════════════════
   9. Agentic tool loop（包住 sendChat）
   ══════════════════════════════════════════ */
async function mcpRunToolLoop(api, sysPrompt, chatMsgs, charId, maxRounds, opts) {
  var send = (typeof sendChat === 'function') ? sendChat : window.sendChat;
  if (typeof send !== 'function') throw new Error('sendChat unavailable');

  // ★ opts.meta 由呼叫端持有：這裡每輪用同一個 meta 物件（sendChat 每次會重置），
  //   最後把「產出正式回覆那一輪」的思考內容寫回呼叫端，避免 tool loop 吃掉 CoT。
  var baseOpts = Object.assign({ suppressErrorModal: true }, opts || {});
  var callerMeta = baseOpts.meta || null;
  delete baseOpts.meta;
  var lastMeta = {};

  var limit = (typeof maxRounds === 'number') ? maxRounds : MCP_TOOL_ROUNDS;
  var messages = [{ role: 'system', content: sysPrompt }].concat(chatMsgs || []);
  var reply = await send(api, messages, Object.assign({}, baseOpts, { meta: lastMeta }));
  var round = 0;

  while (round < limit) {
    var calls = mcpParseToolCalls(reply);
    if (!calls.length) break;

    var resultLines = [];
    for (var i = 0; i < calls.length; i++) {
      var call = calls[i];
      var res = await mcpExecuteTool(call.name, call.arguments, charId);   // 內部已記帳
      resultLines.push('- ' + call.name + ' → ' + mcpResultToText(res));
    }

    messages = messages.concat([
      { role: 'assistant', content: reply },
      {
        role: 'user',
        content: '[tool_result]\n' + resultLines.join('\n') + '\n[/tool_result]\n' +
          '請根據以上工具執行結果，輸出給使用者的正式回覆（不要再包含 <tool_call> 標籤）。'
      }
    ]);

    try {
      reply = await send(api, messages, Object.assign({}, baseOpts, { meta: lastMeta }));
    } catch (e) {
      // 追問失敗時，退回模型原本的文字內容（工具已執行）
      console.warn('[MCP] follow-up sendChat failed:', e);
      break;
    }
    round++;
  }

  if (callerMeta) {
    callerMeta.content      = reply;
    callerMeta.reasoning    = lastMeta.reasoning || '';
    callerMeta.finishReason = lastMeta.finishReason || '';
    callerMeta.usage        = lastMeta.usage || null;
    callerMeta.truncated    = !!lastMeta.truncated;
  }

  return mcpStripToolCalls(reply);
}

/* ══════════════════════════════════════════
   10. 延後訊息排程器（每分鐘檢查一次）
   ══════════════════════════════════════════ */
var _mcpReminderTimer = null;

function mcpStartReminderTicker() {
  if (_mcpReminderTimer) return;
  _mcpReminderTimer = setInterval(function () {
    try { mcpTickReminders(); } catch (e) {}
  }, 60000);
}

function mcpTickReminders() {
  if (!state.mcp || !Array.isArray(state.mcp.reminders) || !state.mcp.reminders.length) return 0;
  var now = Date.now();
  var fired = 0;
  var list = state.mcp.reminders;

  for (var i = 0; i < list.length; i++) {
    var r = list[i];
    if (r && !r.fired && r.at <= now) {
      r.fired = true;
      r.firedAt = now;
      fired++;
      mcpRecordLog('reminder_due', { content: r.content, at: r.at }, { ok: true, text: 'delivered' }, r.charId);
      mcpDeliverMessage(r.charId, r.content, { via: 'reminder' });
    }
  }

  if (fired > 0) {
    // 已發送的提醒只保留 24 小時，避免無限累積
    state.mcp.reminders = list.filter(function (x) {
      return !x.fired || (now - (x.firedAt || now)) < 24 * 3600 * 1000;
    });
    try { saveState(); } catch (e) {}
  }
  return fired;
}

function mcpCancelReminder(id) {
  if (!state.mcp || !Array.isArray(state.mcp.reminders)) return false;
  var before = state.mcp.reminders.length;
  state.mcp.reminders = state.mcp.reminders.filter(function (r) { return r.id !== id; });
  var changed = state.mcp.reminders.length !== before;
  if (changed) { try { saveState(); } catch (e) {} }
  return changed;
}

/* ══════════════════════════════════════════
   11. 開機啟動（等 state 載入後再跑排程器）
   ══════════════════════════════════════════ */
(function _mcpBoot() {
  function start() {
    try { mcpGetServers(); } catch (e) {}
    try { mcpStartReminderTicker(); } catch (e) {}
    try { mcpTickReminders(); } catch (e) {}
  }
  if (window.__bootComplete) {
    start();
  } else {
    window.addEventListener('appReady', start, { once: true });
    setTimeout(start, 15000);   // 兜底
  }
})();

/* ══════════════════════════════════════════
   12. Exports
   ══════════════════════════════════════════ */
window.MCP_VERSION = MCP_VERSION;
window.MCP_DEFAULT_SERVERS = MCP_DEFAULT_SERVERS;
window.MCP_TOOLS = MCP_TOOLS;
window.MCP_SOCIAL_LINK_BASE = MCP_SOCIAL_LINK_BASE;
window.MCP_SOCIAL_LINK_PATH = MCP_SOCIAL_LINK_PATH;

window.mcpGetServers = mcpGetServers;
window.mcpIsServerEnabled = mcpIsServerEnabled;
window.mcpIsToolEnabled = mcpIsToolEnabled;
window.mcpIsActiveForChar = mcpIsActiveForChar;
window.mcpGetActiveTools = mcpGetActiveTools;
window.mcpGetEnabledToolDefs = mcpGetEnabledToolDefs;
window.mcpBuildToolPromptBlock = mcpBuildToolPromptBlock;
window.mcpParseToolCalls = mcpParseToolCalls;
window.mcpStripToolCalls = mcpStripToolCalls;
window.mcpExecuteTool = mcpExecuteTool;
window.mcpRunToolLoop = mcpRunToolLoop;
window.mcpDeliverMessage = mcpDeliverMessage;
window.mcpSchedulePush = mcpSchedulePush;
window.mcpTickReminders = mcpTickReminders;
window.mcpCancelReminder = mcpCancelReminder;
window.mcpStartReminderTicker = mcpStartReminderTicker;
window.mcpCharLabel = mcpCharLabel;
window.mcpToolReadFanfic = mcpToolReadFanfic;


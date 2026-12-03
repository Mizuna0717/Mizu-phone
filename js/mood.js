// ========== mood.js ==========
// Phase 2 · memory.log — 情緒感知記錄
// 依賴：state.js（state / saveState）、utils.js（uid / esc）、config.js（T）
// 選用：mcp-core.js（mcpIsActiveForChar / mcpDeliverMessage / mcpRecordLog / mcpStripToolCalls）、
//       prompt.js（buildSystemPrompt）、chat-parse.js（parseThreePartReply）、api.js（sendChat）
//
// 功能：
//   1. 心情寫入 / 刪除 / 查詢 / 趨勢（state.moodLog）
//   2. 注入 system prompt（buildMoodContext）→ AI 記得你的心情
//   3. 主動關心引擎（moodCareTick）→ 察覺低落時角色自己傳訊息
//   4. Memory 頁的 MOOD LOG 介面（renderMoodSection / 心情記錄 sheet）

var MOOD_LOG_MAX = 200;
var MOOD_CARE_TICK_MS = 20 * 60 * 1000;   // 每 20 分鐘檢查一次

/* ══════════════════════════════════════════
   1. 心情分類（valence：-2 很差 ~ +2 很好）
   ══════════════════════════════════════════ */
// i18n-ignore-start
var MOOD_KINDS = [
  { key: 'happy',     valence:  2, color: '#1d1d1f', zh: '開心', en: 'Happy' },
  { key: 'excited',   valence:  2, color: '#1d1d1f', zh: '興奮', en: 'Excited' },
  { key: 'grateful',  valence:  1, color: '#1d1d1f', zh: '感恩', en: 'Grateful' },
  { key: 'calm',      valence:  0, color: '#8e8e93', zh: '平靜', en: 'Calm' },
  { key: 'nostalgic', valence:  0, color: '#8e8e93', zh: '懷念', en: 'Nostalgic' },
  { key: 'tired',     valence: -1, color: '#ff9f0a', zh: '疲倦', en: 'Tired' },
  { key: 'anxious',   valence: -1, color: '#ff9f0a', zh: '焦慮', en: 'Anxious' },
  { key: 'sad',       valence: -2, color: '#0a84ff', zh: '難過', en: 'Sad' },
  { key: 'angry',     valence: -2, color: '#ff3b30', zh: '生氣', en: 'Angry' },
  { key: 'lonely',    valence: -2, color: '#636366', zh: '孤單', en: 'Lonely' }
  // i18n-ignore-end
];

/* ── 手繪風圖示（純 stroke，不用 emoji） ──
   共用一個稍微歪斜的臉框，讓四個以上的表情像同一支筆畫出來的。 */
var MOOD_FACE_PATH = '<path d="M32 8.2C38.6 7.4 46.3 10.3 50.8 16.3C55.3 22.3 56.8 30.8 53.8 38.4C50.9 45.7 44.7 52 36.6 54.8C28.9 57.5 19.8 55.4 14.8 50.2C9.9 45.1 7.6 36.9 9.4 28.6C11.1 20.6 17.2 13.4 25.2 10.4C27.5 9.6 29.8 8.9 32 8.2Z"/>';

var MOOD_ICON_PATHS = {
  // 開心：彎彎的笑眼 + 大大的微笑
  happy:
    '<path d="M20 27Q23.5 22.5 27 27"/>' +
    '<path d="M37 27Q40.5 22.5 44 27"/>' +
    '<path d="M20 38Q32 50 44 38"/>',

  // 興奮：圓圓大眼 + 張開的嘴
  excited:
    '<circle cx="22.5" cy="26" r="3.6"/>' +
    '<circle cx="41.5" cy="26" r="3.6"/>' +
    '<ellipse cx="32" cy="42" rx="7.4" ry="5.8"/>',

  // 感恩：瞇眼笑 + 小微笑 + 臉頰紅暈
  grateful:
    '<path d="M20.5 27Q24 23.5 27.5 27"/>' +
    '<path d="M36.5 27Q40 23.5 43.5 27"/>' +
    '<path d="M26 38Q32 42 38 38"/>' +
    '<path d="M15.5 34h4"/>' +
    '<path d="M44.5 34h4"/>',

  // 平靜：放鬆的閉眼 + 小小微笑
  calm:
    '<path d="M18.5 27Q22.5 25.5 26.5 27"/>' +
    '<path d="M37.5 27Q41.5 25.5 45.5 27"/>' +
    '<path d="M26 39Q32 42.5 38 39"/>',

  // 懷念：閉眼 + 微笑 + 角落的月牙
  nostalgic:
    '<path d="M18.5 27Q22.5 25.5 26.5 27"/>' +
    '<path d="M37.5 27Q41.5 25.5 45.5 27"/>' +
    '<path d="M27 39Q32 41.5 37 39"/>' +
    '<path d="M55 43.5C52.4 45.2 51 47.9 51 50.8C51 53.6 52.4 56.2 55 57.9"/>' +
    '<path d="M55.6 46.4C53.9 47.5 53 49 53 50.8C53 52.5 53.9 54.1 55.6 55.2"/>',

  // 疲倦：瞇成一條線的眼睛 + 打呵欠的嘴 + 右上角的 z
  tired:
    '<path d="M18 27h7"/>' +
    '<path d="M39 27h7"/>' +
    '<ellipse cx="32" cy="41" rx="3.4" ry="3.8"/>' +
    '<path d="M52 7h5l-5 5h5"/>',

  // 焦慮：擔心的眉毛 + 點點眼 + 波浪嘴 + 汗滴
  anxious:
    '<path d="M18 21.5L24 19.5"/>' +
    '<path d="M46 21.5L40 19.5"/>' +
    '<circle cx="22.5" cy="27.5" r="2.3"/>' +
    '<circle cx="41.5" cy="27.5" r="2.3"/>' +
    '<path d="M23 41q4.5-2.5 9 0t9 0"/>' +
    '<path d="M49 33c0 2.4-2.2 3.9-2.2 3.9S44.6 35.4 44.6 33c0-2.1 2.2-3.5 2.2-3.5S49 30.9 49 33z"/>',

  // 難過：皺起的擔心眉 + 點點眼 + 下彎的嘴
  sad:
    '<path d="M17.5 21L23.5 19.5"/>' +
    '<path d="M46.5 21L40.5 19.5"/>' +
    '<circle cx="22.5" cy="27.5" r="2.4"/>' +
    '<circle cx="41.5" cy="27.5" r="2.4"/>' +
    '<path d="M21.5 43Q32 35.5 42.5 43"/>',

  // 生氣：V 字怒眉 + 點點眼 + 抿嘴
  angry:
    '<path d="M16 20.5L26 25.5"/>' +
    '<path d="M48 20.5L38 25.5"/>' +
    '<circle cx="22.5" cy="29.5" r="2.4"/>' +
    '<circle cx="41.5" cy="29.5" r="2.4"/>' +
    '<path d="M21.5 43Q32 37.5 42.5 43"/>',

  // 孤單：垂下來的眼 + 抿平的小嘴 + 角落的點點
  lonely:
    '<circle cx="22.5" cy="29" r="2.4"/>' +
    '<circle cx="41.5" cy="29" r="2.4"/>' +
    '<path d="M28.5 41.5h7"/>' +
    '<circle cx="50" cy="10" r="1.5"/>' +
    '<circle cx="54" cy="12.5" r="1.5"/>' +
    '<circle cx="58" cy="15" r="1.5"/>'
};

// 空狀態的小嫩芽
var MOOD_SPROUT_SVG =
  '<svg class="mood-ic" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M16 27C16 22 15.5 18 16 14"/>' +
    '<path d="M15.8 18.5C11 18.8 7.6 15.8 7.2 11.6C11.6 11.2 15.4 14 15.8 18.5Z"/>' +
    '<path d="M16.2 15.5C16.4 11.6 19.6 8.8 23.8 8.6C24 12.6 20.8 15.6 16.2 15.5Z"/>' +
    '<path d="M10 27.5h12"/>' +
  '</svg>';

/**
 * 產生某個心情的手繪 SVG
 * @param {string} key 心情 key（happy / sad / …）
 * @param {string} [cls] 額外的 class
 */
function moodIconHtml(key, cls) {
  var feats = MOOD_ICON_PATHS[key] || MOOD_ICON_PATHS.calm;
  return '<svg class="mood-ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 64 64" ' +
    'fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" ' +
    'aria-hidden="true">' + MOOD_FACE_PATH + feats + '</svg>';
}

// i18n-ignore-start
var MOOD_ALIAS = {
  '开心': 'happy', '快乐': 'happy', '高興': 'happy', '爽': 'happy', 'good': 'happy', 'great': 'happy',
  '兴奋': 'excited', 'excite': 'excited',
  '感激': 'grateful', '謝謝': 'grateful', '感谢': 'grateful', 'thankful': 'grateful',
  '平静': 'calm', '还行': 'calm', '还好': 'calm', 'ok': 'calm', 'fine': 'calm', 'normal': 'calm', 'neutral': 'calm',
  '怀念': 'nostalgic', '想念': 'nostalgic', 'miss': 'nostalgic',
  '累': 'tired', '疲惫': 'tired', '想睡': 'tired', 'sleepy': 'tired', 'exhausted': 'tired',
  '焦虑': 'anxious', '紧张': 'anxious', '担心': 'anxious', 'anxiety': 'anxious', 'nervous': 'anxious', 'worried': 'anxious',
  '难过': 'sad', '伤心': 'sad', '低落': 'sad', '不开心': 'sad', 'depressed': 'sad', 'down': 'sad', 'unhappy': 'sad',
  '生气': 'angry', '愤怒': 'angry', '烦': 'angry', 'annoyed': 'angry', 'mad': 'angry',
  '孤单': 'lonely', '寂寞': 'lonely', 'alone': 'lonely', 'lonely': 'lonely'
  // i18n-ignore-end
};

function moodKind(key) {
  for (var i = 0; i < MOOD_KINDS.length; i++) {
    if (MOOD_KINDS[i].key === key) return MOOD_KINDS[i];
  }
  return MOOD_KINDS[3]; // calm
}

// UI 顯示用的心情名稱（依 state.lang 切換；存檔仍保留 moodZh）
function moodLabel(key) {
  var k = moodKind(key);
  var n = String((k && k.key) || 'calm');
  return T('mood' + n.charAt(0).toUpperCase() + n.slice(1));
}

function moodNormalizeKey(raw) {
  var s = String(raw == null ? '' : raw).trim().toLowerCase();
  if (!s) return null;
  for (var i = 0; i < MOOD_KINDS.length; i++) {
    if (MOOD_KINDS[i].key === s) return MOOD_KINDS[i].key;
  }
  if (MOOD_ALIAS[s]) return MOOD_ALIAS[s];
  // 模糊比對（含中英文標籤）
  for (var j = 0; j < MOOD_KINDS.length; j++) {
    var k = MOOD_KINDS[j];
    if (s.indexOf(k.key) >= 0) return k.key;
    if (k.zh && s.indexOf(k.zh) >= 0) return k.key;
  }
  var keys = Object.keys(MOOD_ALIAS);
  for (var n = 0; n < keys.length; n++) {
    if (s.indexOf(keys[n]) >= 0) return MOOD_ALIAS[keys[n]];
  }
  return null;
}

/* ══════════════════════════════════════════
   2. 狀態 / 記錄 API
   ══════════════════════════════════════════ */
function moodEnsureState() {
  if (typeof state === 'undefined' || !state) return null;
  if (!Array.isArray(state.moodLog)) state.moodLog = [];
  if (!state.moodCare || typeof state.moodCare !== 'object') {
    state.moodCare = { enabled: true, cooldownHours: 10, minGapHours: 3, minIntensity: 3, lastCare: {} };
  }
  var c = state.moodCare;
  if (typeof c.enabled !== 'boolean') c.enabled = true;
  if (!(c.cooldownHours > 0)) c.cooldownHours = 10;
  if (!(c.minGapHours >= 0)) c.minGapHours = 3;
  if (!(c.minIntensity > 0)) c.minIntensity = 3;
  if (!c.lastCare || typeof c.lastCare !== 'object') c.lastCare = {};
  return c;
}

function moodLogAdd(opts) {
  opts = opts || {};
  moodEnsureState();
  var key = moodNormalizeKey(opts.mood);
  if (!key) return null;
  var kind = moodKind(key);

  var intensity = parseInt(opts.intensity, 10);
  if (isNaN(intensity) || intensity < 1) intensity = 3;
  intensity = Math.max(1, Math.min(5, intensity));

  var note = String(opts.note == null ? '' : opts.note).trim().slice(0, 120);
  var tags = [];
  if (Array.isArray(opts.tags)) {
    tags = opts.tags.map(function (t) { return String(t).trim(); }).filter(Boolean).slice(0, 5);
  } else if (opts.tags) {
    tags = String(opts.tags).split(/[,，、\s]+/).filter(Boolean).slice(0, 5);
  }

  var entry = {
    id: (typeof uid === 'function') ? uid() : ('mood_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7)),
    ts: Date.now(),
    mood: key,
    moodZh: kind.zh,
    valence: kind.valence,
    intensity: intensity,
    note: note,
    tags: tags,
    charId: opts.charId || null,
    source: opts.source || 'manual'
  };

  state.moodLog.unshift(entry);
  if (state.moodLog.length > MOOD_LOG_MAX) state.moodLog.length = MOOD_LOG_MAX;

  try { saveState(); } catch (e) {}

  if (opts.source === 'ai' && typeof showToast === 'function') {
    showToast(Tf(note ? 'moodRememberedNote' : 'moodRemembered', { mood: moodLabel(key), note: note }));
  }

  try { window.dispatchEvent(new CustomEvent('mood:log', { detail: entry })); } catch (e) {}
  try { renderMoodSection(); } catch (e) {}
  // 手動記下低落心情 → 10 分鐘後讓角色有機會主動關心（不會打斷正在聊天的情況）
  if (opts.source !== 'ai' && moodIsLow(entry)) _moodCareSoon();
  return entry;
}

function moodLogRemove(id) {
  moodEnsureState();
  var before = state.moodLog.length;
  state.moodLog = state.moodLog.filter(function (e) { return e.id !== id; });
  if (state.moodLog.length === before) return false;
  try { saveState(); } catch (e) {}
  if (typeof showToast === 'function') showToast(T('moodLogDeleted'));
  try { renderMoodSection(); } catch (e) {}
  return true;
}

function moodLogAll() {
  moodEnsureState();
  return state.moodLog.slice().sort(function (a, b) { return b.ts - a.ts; });
}

// charId 為 null 時回傳全部
function moodGetList(charId, limit) {
  var all = moodLogAll();
  var list = charId ? all.filter(function (e) { return e.charId === charId || !e.charId; }) : all;
  if (limit > 0) list = list.slice(0, limit);
  return list;
}

function moodGetLatest(charId) {
  var list = moodGetList(charId, 1);
  return list.length ? list[0] : null;
}

function moodRelTime(ts) {
  return fmtRelative(ts);
}

function moodSigned(v) {
  var n = Math.round(v * 10) / 10;
  return (n > 0 ? '+' : '') + n.toFixed(1);
}

function moodDayStart(ts) {
  var d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * 近 N 天的心情趨勢
 * @returns {{days:number,count:number,avg:number,dominant:object|null,trend:number,summary:string}}
 */
function moodTrend(days, charId) {
  days = parseInt(days, 10);
  if (isNaN(days) || days <= 0) days = 7;
  var since = Date.now() - days * 86400000;
  var list = moodGetList(charId, 0).filter(function (e) { return e.ts >= since; });

  var count = list.length;
  var avg = 0;
  var dominant = null;
  var trend = 0;
  var summary = T('moodNoRecords');

  if (count) {
    var sum = 0, counts = {};
    list.forEach(function (e) {
      sum += e.valence;
      counts[e.mood] = (counts[e.mood] || 0) + 1;
    });
    avg = sum / count;

    var bestKey = null, bestN = -1;
    Object.keys(counts).forEach(function (k) {
      if (counts[k] > bestN) { bestN = counts[k]; bestKey = k; }
    });
    dominant = moodKind(bestKey);

    // 趨勢：前後兩段平均值比較
    if (count >= 3) {
      var asc = list.slice().sort(function (a, b) { return a.ts - b.ts; });
      var half = Math.floor(asc.length / 2);
      var avgOf = function (arr) {
        var s = 0;
        arr.forEach(function (e) { s += e.valence; });
        return arr.length ? s / arr.length : 0;
      };
      trend = avgOf(asc.slice(half)) - avgOf(asc.slice(0, half));
    }

    if (avg >= 1) summary = Tf('moodSummaryPositive', { score: moodSigned(avg) });
    else if (avg > -0.6) summary = Tf('moodSummaryStable', { score: moodSigned(avg) });
    else if (avg > -1.6) summary = Tf('moodSummaryLow', { score: moodSigned(avg) });
    else summary = Tf('moodSummaryVeryLow', { score: moodSigned(avg) });

    if (trend >= 0.5) summary += T('moodTrendRecovering');
    else if (trend <= -0.5) summary += T('moodTrendDeclining');
    summary += Tf('moodSummaryCount', { n: count });
  }

  return {
    days: days,
    count: count,
    avg: Math.round(avg * 100) / 100,
    dominant: dominant,
    trend: Math.round(trend * 100) / 100,
    summary: summary
  };
}

/* ══════════════════════════════════════════
   3. 注入 system prompt
   ══════════════════════════════════════════ */
/**
 * 這筆記錄算不算「低落」？
 * 難過 / 生氣 / 孤單（-2）→ 算；疲倦 / 焦慮（-1）→ 強度 3 以上才算。
 */
function moodIsLow(entry) {
  if (!entry) return false;
  var v = (typeof entry.valence === 'number') ? entry.valence : moodKind(entry.mood).valence;
  var inten = parseInt(entry.intensity, 10);
  if (isNaN(inten)) inten = 3;
  if (v <= -2) return true;
  if (v === -1) return inten >= 3;
  return false;
}

function moodUserName() {
  if (typeof getCurrentUserMaskName === 'function') {
    try { var n = getCurrentUserMaskName(); if (n) return n; } catch (e) {}
  }
  return (state.userProfile && state.userProfile.name) ? state.userProfile.name : T('moodUserFallback');
}

/**
 * 產生要注入 system prompt 的心情區塊。
 * charId 有值時只取「與此角色相關」與「未綁定角色」的記錄。
 */
function buildMoodContext(charId) {
  moodEnsureState();
  var list = moodGetList(charId, 5);
  if (!list.length) return '';

  var tr = moodTrend(7, charId);
  var userName = moodUserName();

  // i18n-ignore-start
  var lines = list.map(function (e) {
    var tag = e.tags && e.tags.length ? '（' + e.tags.join('、') + '）' : '';
    return '- ' + moodRelTime(e.ts) + '｜' + (e.moodZh || moodKind(e.mood).zh) +
      '（強度 ' + e.intensity + '/5）' + tag + (e.note ? '：' + e.note : '');
  });

  var p = '[memory.log — 你記得 ' + userName + ' 最近的心情]\n' + lines.join('\n');
  p += '\n近 ' + tr.days + ' 天：' + tr.summary;

  var latest = list[0];
  if (Date.now() - latest.ts < 6 * 3600 * 1000) {
    p += '\n他最近一次的心情是「' + (latest.moodZh || '') + '」，就在 ' + moodRelTime(latest.ts) + '。';
  }

  p += '\n[怎麼使用這些記憶]\n' +
    '1. 你已經知道他的心情，不要再問「你怎麼了」或「發生什麼事了」，那只會讓他重新講一次。\n' +
    '2. 他低落時：先陪著、少說教，不要急著給建議、不要灌正能量；可以只是待在他旁邊。\n' +
    '3. 他心情好時：可以一起開心，但別過度追問為什麼。\n' +
    '4. 不要提到「心情記錄」「記憶庫」這些詞，就當作是你自己察覺到的。\n' +
    '5. 若你從對話中感受到新的情緒轉變，可以用 log_mood 記下來（一次對話最多一次）。';

  return p;
  // i18n-ignore-end
}

/* ══════════════════════════════════════════
   4. 主動關心引擎
   ══════════════════════════════════════════ */
var _moodCareBusy = false;
var _moodCareTimer = null;
var _moodCareSoonTimer = null;

// 心情剛記下低落 → 10 分鐘後再評估一次（只排一次）
function _moodCareSoon() {
  if (_moodCareSoonTimer) return;
  _moodCareSoonTimer = setTimeout(function () {
    _moodCareSoonTimer = null;
    try { moodCareTick(false); } catch (e) {}
  }, 10 * 60 * 1000);
}

function moodCharName(charId) {
  var ch = (state.characters || []).find(function (c) { return c.id === charId; });
  if (!ch) return T('character');
  if (typeof getCharDisplayName === 'function') {
    try { return getCharDisplayName(ch) || ch.name || T('character'); } catch (e) {}
  }
  return ch.name || T('character');
}

function _moodLowCount(charId, days) {
  var since = Date.now() - (days || 3) * 86400000;
  return moodGetList(charId, 0).filter(function (e) { return e.ts >= since && e.valence <= -1; }).length;
}

function _moodChatMsgs(charId) {
  return ((state.chats && state.chats[charId]) || []).map(function (m) {
    if (!m) return null;
    if (m.role !== 'user' && m.role !== 'assistant') return null;
    var c = m.content;
    if (typeof c !== 'string') c = String(c == null ? '' : c);
    // i18n-ignore-start
    if (m.type === 'sticker') c = '[貼圖]';
    if (m.type === 'voice') c = '[語音] ' + c;
    if (m.type === 'image') c = '[圖片] ' + c;
    if (m.type === 'transfer') c = '[轉帳]';
    if (m.type === 'call') c = '[通話]';
    // i18n-ignore-end
    return { role: m.role, content: c };
  }).filter(Boolean);
}

function _moodLastMsgTs(charId) {
  var chat = (state.chats && state.chats[charId]) || [];
  for (var i = chat.length - 1; i >= 0; i--) {
    if (chat[i] && chat[i].timestamp) return chat[i].timestamp;
  }
  return 0;
}

// 從模型輸出抽出「真正要傳出去的訊息」
function moodExtractContent(raw) {
  var s = String(raw == null ? '' : raw);
  s = s.replace(/<thinking>[\s\S]*?<\/thinking>/gi, '');
  s = s.replace(/<(thought|reasoning)>[\s\S]*?<\/\1>/gi, '');

  var m = s.match(/【(?:回复|回覆)】\s*([\s\S]*?)(?=【(?:动作|動作|心声|心聲|好感|想要|翻译|翻譯|状态|狀態)】|$)/);
  if (m && m[1]) s = m[1];

  s = s.replace(/【[^】]{1,8}】/g, '');
  if (typeof mcpStripToolCalls === 'function') s = mcpStripToolCalls(s);
  s = s.split('---SPLIT---')[0];
  s = s.replace(/\n{3,}/g, '\n\n').trim();
  if (s.length > 400) s = s.slice(0, 400);
  return s;
}

function _moodCarePromptBlock(charId, latest) {
  var userName = moodUserName();
  var charName = moodCharName(charId);
  var lastTs = _moodLastMsgTs(charId);
  var gapH = lastTs ? Math.max(1, Math.round((Date.now() - lastTs) / 3600000)) : 0;

  // i18n-ignore-start
  var p = '[主動關心 — 你自己察覺到的]\n';
  p += '你是' + charName + '，現在你主動想找' + userName + '。\n';

  if (latest) {
    p += '你注意到他最近的心情：' + (latest.moodZh || moodKind(latest.mood).zh) +
      '（強度 ' + latest.intensity + '/5，' + moodRelTime(latest.ts) + '）';
    p += latest.note ? '，他那時提到：「' + latest.note + '」。\n' : '。\n';
  } else {
    p += '你只是突然想起他，想聽聽他的聲音。\n';
  }

  if (gapH) p += '你們上次說話大約是 ' + gapH + ' 小時前。\n';

  p += '請寫一條你要主動傳給他的訊息：\n' +
    '- 不要提「記錄」「系統」「心情資料」這些詞，用你自己的方式關心。\n' +
    '- 先陪伴，不要說教、不要給建議、不要問「你怎麼了」。\n' +
    '- 可以自然提起你們之前聊過的事，但別硬拉。\n' +
    '- 語氣符合你的人設，可以有點笨拙、有點緊張、有點不擅長表達。\n' +
    '- 只輸出【回复】的內容，1-3 句，不要【動作】【心聲】等任何標記。';

  return p;
  // i18n-ignore-end
}

/**
 * 主動關心：找出「最近心情低落 + 有段時間沒聊」的角色，讓他自己傳訊息。
 * @param {boolean} force 手動觸發：跳過冷卻與間隔檢查
 */
async function moodCareTick(force) {
  var cfg = moodEnsureState();
  if (!cfg) return { ok: false, reason: 'no-state' };
  if (cfg.enabled === false) return { ok: false, reason: 'disabled' };
  if (state.mcp && state.mcp.enabled === false) return { ok: false, reason: 'mcp-off' };
  if (_moodCareBusy) return { ok: false, reason: 'busy' };

  var now = Date.now();
  var chars = state.characters || [];
  var target = null;
  var latest = null;

  for (var i = 0; i < chars.length; i++) {
    var ch = chars[i];
    if (!ch || !ch.id) continue;
    if (typeof mcpIsActiveForChar === 'function' && !mcpIsActiveForChar(ch.id)) continue;

    var entry = moodGetLatest(ch.id);
    if (!entry) continue;
    if (now - entry.ts > 18 * 3600 * 1000) continue;              // 太久以前的心情不追

    var lowCnt = _moodLowCount(ch.id, 3);
    var isLow = moodIsLow(entry) || lowCnt >= 2;                  // 明顯低落，或三天內多次低落
    if (!isLow && !force) continue;

    if (!force) {
      if (entry.intensity < cfg.minIntensity && lowCnt < 2) continue;
      var lastTs = _moodLastMsgTs(ch.id);
      if (lastTs && now - lastTs < cfg.minGapHours * 3600 * 1000) continue;   // 剛聊過就不用主動
      var lastCare = cfg.lastCare[ch.id] || 0;
      if (now - lastCare < cfg.cooldownHours * 3600 * 1000) continue;         // 冷卻中
    }

    target = ch;
    latest = entry;
    break;
  }

  // 手動觸發的備援：目前角色或第一個可用角色
  if (!target && force) {
    var pool = chars.filter(function (c) {
      return c && c.id && (typeof mcpIsActiveForChar !== 'function' || mcpIsActiveForChar(c.id));
    });
    var pick = pool.find(function (c) { return c.id === state.currentCharId; }) || pool[0];
    if (pick) {
      target = pick;
      latest = moodGetLatest(pick.id);
    }
  }

  if (!target) return { ok: false, reason: 'no-eligible' };

  var api = (state.apis || []).find(function (a) { return a.id === state.activeApiId; }) ||
            (state.apis || [])[0];
  if (!api || !api.url) return { ok: false, reason: 'no-api' };

  _moodCareBusy = true;
  try {
    var msgs = _moodChatMsgs(target.id).slice(-6);
    var userName = moodUserName();
    msgs.push({
      role: 'user',
      // i18n-ignore-start
      content: '[' + userName + ' 現在沒有在說話。你決定主動傳一條訊息給他。]'
      // i18n-ignore-end
    });

    // ★ 世界書：關鍵詞觸發 + 位置/深度（以實際送出的訊息為掃描範圍）
    var _moodWbInj = (typeof buildWorldbookInjectionFromMessages === 'function')
      ? buildWorldbookInjectionFromMessages(target, state.worldbooks, msgs) : null;

    // ★ 非同步預取記憶檢索（Embedding 優先）→ buildSystemPrompt 內同步讀取
    if (target && target.id && typeof prefetchMemoryContext === 'function') {
      try { await prefetchMemoryContext(target.id); } catch (e) {}
    }

    var sys = '';
    try {
      if (typeof buildSystemPrompt === 'function') {
        sys = buildSystemPrompt(target, state.worldbooks, state.stickers,
          _moodWbInj ? { wbInjection: _moodWbInj } : null) || '';
      }
    } catch (e) { sys = ''; }
    sys += '\n\n' + _moodCarePromptBlock(target.id, latest);

    if (_moodWbInj && _moodWbInj.history && _moodWbInj.history.length &&
        typeof applyWorldbookHistory === 'function') {
      applyWorldbookHistory(msgs, _moodWbInj.history);
    }

    var send = (typeof sendChat === 'function') ? sendChat : window.sendChat;
    if (typeof send !== 'function') return { ok: false, reason: 'no-api' };

    var raw = await send(api, [{ role: 'system', content: sys }].concat(msgs));
    var text = moodExtractContent(raw);
    if (!text) return { ok: false, reason: 'empty' };

    var delivered = null;
    if (typeof mcpDeliverMessage === 'function') {
      delivered = mcpDeliverMessage(target.id, text, { via: 'mood-care' });
    } else {
      // 退路：MCP 核心未載入時直接寫進 state.chats
      if (!state.chats || typeof state.chats !== 'object') state.chats = {};
      if (!Array.isArray(state.chats[target.id])) state.chats[target.id] = [];
      state.chats[target.id].push({
        id: (typeof uid === 'function') ? uid() : ('mood_' + Date.now()),
        role: 'assistant', content: text, type: 'text', timestamp: Date.now(), viaMcp: 'mood-care'
      });
      if (state.currentCharId !== target.id) {
        if (!state.unread) state.unread = {};
        state.unread[target.id] = (state.unread[target.id] || 0) + 1;
      }
      try { saveState(); } catch (e) {}
      try { if (typeof renderCharList === 'function') renderCharList(); } catch (e) {}
      try { if (state.currentCharId === target.id && typeof renderChat === 'function') renderChat(); } catch (e) {}
      try { if (typeof showToast === 'function') showToast(text.slice(0, 40)); } catch (e) {}
      delivered = { ok: true };
    }
    if (delivered && delivered.ok === false) {
      return { ok: false, reason: 'deliver-failed', error: delivered.error };
    }

    cfg.lastCare[target.id] = Date.now();
    if (latest) latest.caredAt = Date.now();
    try { saveState(); } catch (e) {}

    if (typeof mcpRecordLog === 'function') {
      mcpRecordLog('mood_care', { mood: latest ? latest.mood : null, charId: target.id },
        { ok: true, text: text.slice(0, 90) }, target.id);
    }

    try { window.dispatchEvent(new CustomEvent('mood:care', { detail: { charId: target.id, text: text } })); } catch (e) {}
    return { ok: true, charId: target.id, text: text };
  } catch (e) {
    return { ok: false, reason: 'error', error: String((e && e.message) || e) };
  } finally {
    _moodCareBusy = false;
  }
}

function moodStartCareTicker() {
  if (_moodCareTimer) return;
  _moodCareTimer = setInterval(function () {
    try { moodCareTick(false); } catch (e) {}
  }, MOOD_CARE_TICK_MS);
  // 開機後 90 秒先檢查一次（不急著在載入時打 API）
  setTimeout(function () { try { moodCareTick(false); } catch (e) {} }, 90000);
}

if (window.__bootComplete) {
  moodStartCareTicker();
} else {
  window.addEventListener('appReady', moodStartCareTicker, { once: true });
  setTimeout(moodStartCareTicker, 25000);   // 保險：萬一 appReady 沒觸發
}

/* ══════════════════════════════════════════
   5. Memory 頁 UI — MOOD LOG
   ══════════════════════════════════════════ */
// 'all' 篩選 → 心情記錄不綁定角色（所有角色都記得）；選了角色 → 綁定該角色
function moodCurrentCharId() {
  var f = 'all';
  try { if (typeof memFilterCharId !== 'undefined') f = memFilterCharId; } catch (e) {}
  return (f && f !== 'all') ? f : null;
}

function _moodBarsHtml(charId) {
  var today = moodDayStart(Date.now());
  var bars = [];
  for (var i = 6; i >= 0; i--) {
    var start = today - i * 86400000;
    var end = start + 86400000;
    var list = moodGetList(charId, 0).filter(function (e) { return e.ts >= start && e.ts < end; });
    var avg = null;
    if (list.length) {
      var s = 0;
      list.forEach(function (e) { s += e.valence; });
      avg = s / list.length;
    }
    var h = (avg === null) ? 5 : Math.round(10 + ((avg + 2) / 4) * 26);
    var color = (avg === null) ? '#ececec' : (avg >= 0.5 ? '#1d1d1f' : (avg > -1 ? '#8e8e93' : '#ff9f0a'));
    var dayLabel = fmtDate(start, { weekday: 'narrow' });
    bars.push('<div class="mood-bar-col">' +
      '<div class="mood-bar" style="height:' + h + 'px;background:' + color + '"></div>' +
      '<span class="mood-bar-day">' + dayLabel + '</span></div>');
  }
  return '<div class="mood-bars">' + bars.join('') + '</div>';
}

function _moodEntryRowHtml(e, showChar) {
  var kind = moodKind(e.mood);
  var ch = showChar && e.charId ? (state.characters || []).find(function (c) { return c.id === e.charId; }) : null;
  var meta = [moodRelTime(e.ts), Tf('moodIntensityValue', { n: e.intensity })];
  if (ch) meta.push(esc(ch.name));

  var h = '<div class="mood-row">';
  h += '<div class="mood-row-ic">' + moodIconHtml(moodNormalizeKey(e.mood) || e.mood) + '</div>';
  h += '<div class="mood-row-body">';
  h += '<div class="mood-row-head"><span class="mood-row-label" style="color:' + kind.color + '">' +
        esc(moodLabel(e.mood)) + '</span><span class="mood-row-time">' + meta.join(' · ') + '</span></div>';
  if (e.note) h += '<div class="mood-row-note">' + esc(e.note) + '</div>';
  if (e.tags && e.tags.length) {
    h += '<div class="mood-row-tags">' + e.tags.map(function (t) { return '<span>#' + esc(t) + '</span>'; }).join('') + '</div>';
  }
  h += '</div>';
  h += '<button class="mood-row-del" onclick="event.stopPropagation();moodLogRemove(\'' + e.id + '\')" aria-label="delete">' +
       '<svg viewBox="0 0 14 14" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 3l8 8M11 3l-8 8" stroke-linecap="round"/></svg></button>';
  h += '</div>';
  return h;
}

function renderMoodSection() {
  var host = document.getElementById('moodSection');
  if (!host) return;
  moodEnsureState();

  var charId = moodCurrentCharId();
  var recent = moodGetList(charId, 5);
  var latest = recent[0] || null;
  var tr = moodTrend(7, charId);

  var chip = document.getElementById('moodTrendChip');
  if (chip) {
    chip.textContent = tr.count
      ? Tf('moodTrendChip', { label: T('moodTrendLabel'), avg: moodSigned(tr.avg), n: tr.count })
      : '';
  }

  // ── Hero 卡 ──
  var hero = document.getElementById('moodHeroCard');
  if (hero) {
    if (latest) {
      var kind = moodKind(latest.mood);
      hero.innerHTML =
        '<div class="mood-hero">' +
          '<div class="mood-hero-top">' +
            '<div class="mood-hero-ic">' + moodIconHtml(moodNormalizeKey(latest.mood) || latest.mood) + '</div>' +
            '<div class="mood-hero-info">' +
              '<div class="mood-hero-label" style="color:' + kind.color + '">' + esc(moodLabel(latest.mood)) + '</div>' +
              '<div class="mood-hero-meta">' + moodRelTime(latest.ts) + ' · ' + Tf('moodIntensityValue', { n: latest.intensity }) +
                (latest.note ? ' · ' + esc(latest.note) : '') + '</div>' +
            '</div>' +
            '<button class="mood-hero-add" onclick="moodOpenSheet()" aria-label="add">' +
              '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M8 3v10M3 8h10" stroke-linecap="round"/></svg>' +
            '</button>' +
          '</div>' +
          _moodBarsHtml(charId) +
          '<div class="mood-hero-foot">' + esc(tr.summary) + '</div>' +
        '</div>';
    } else {
      hero.innerHTML =
        '<div class="mood-hero mood-hero--empty">' +
          '<div class="mood-hero-empty-ic">' + MOOD_SPROUT_SVG + '</div>' +
          '<div class="mood-hero-empty-txt">' + esc(T('moodLogEmpty')) + '<br>' +
            '<span>' + esc(T('moodLogHint')) + '</span></div>' +
        '</div>';
    }
  }

  // ── 快速記錄 chip ──
  var quick = document.getElementById('moodQuickRow');
  if (quick) {
    quick.innerHTML = MOOD_KINDS.map(function (k) {
      return '<button class="mood-chip" data-mood="' + k.key + '" onclick="moodOpenSheet(\'' + k.key + '\')">' +
        '<span class="mood-ic-wrap">' + moodIconHtml(k.key) + '</span>' + esc(moodLabel(k.key)) + '</button>';
    }).join('');
  }

  // ── 最近記錄 ──
  var listEl = document.getElementById('moodRecentList');
  if (listEl) {
    listEl.innerHTML = recent.map(function (e) { return _moodEntryRowHtml(e, charId === null); }).join('');
  }

  // ── 主動關心列 ──
  var careRow = document.getElementById('moodCareRow');
  if (careRow) {
    var on = state.moodCare.enabled !== false;
    careRow.innerHTML =
      '<div class="mood-care">' +
        '<div class="mood-care-info">' +
          '<div class="mood-care-title">' + esc(T('moodCareTitle')) + '</div>' +
          '<div class="mood-care-sub">' + esc(T('moodCareSub')) + '</div>' +
        '</div>' +
        '<button class="mood-care-now" onclick="moodCareNow()">' + esc(T('moodCareNow')) + '</button>' +
        '<div class="mood-switch' + (on ? ' on' : '') + '" onclick="moodToggleCare()" role="switch" aria-checked="' + on + '"><span></span></div>' +
      '</div>';
  }
}

/* ── 記錄心情 bottom sheet ── */
var _moodSheetState = { mood: 'calm', intensity: 3 };

function moodEnsureSheet() {
  var ov = document.getElementById('moodSheetOverlay');
  if (ov) return ov;

  ov = document.createElement('div');
  ov.className = 'mood-sheet-overlay';
  ov.id = 'moodSheetOverlay';
  ov.innerHTML =
    '<div class="mood-sheet" onclick="event.stopPropagation()">' +
      '<div class="mood-sheet-grab"></div>' +
      '<div class="mood-sheet-title">' + esc(T('moodLogAdd')) + '</div>' +
      '<div class="mood-sheet-sub" id="moodSheetSub"></div>' +
      '<div class="mood-sheet-moods" id="moodSheetMoods"></div>' +
      '<div class="mood-sheet-label">' + esc(T('moodIntensity')) + '</div>' +
      '<div class="mood-sheet-int" id="moodSheetInt"></div>' +
      '<textarea class="mood-sheet-input" id="moodSheetNote" rows="2" placeholder="' +
        esc(T('moodNotePlaceholder')) + '"></textarea>' +
      '<button class="mood-sheet-save" onclick="moodSaveFromSheet()">' + esc(T('memorySaved')) + '</button>' +
    '</div>';
  ov.addEventListener('click', function (e) { if (e.target === ov) moodCloseSheet(); });
  document.body.appendChild(ov);
  return ov;
}

function _moodSheetPaint() {
  var moods = document.getElementById('moodSheetMoods');
  if (moods) {
    moods.innerHTML = MOOD_KINDS.map(function (k) {
      var sel = (k.key === _moodSheetState.mood) ? ' selected' : '';
      return '<button class="mood-sheet-chip' + sel + '" data-mood="' + k.key + '" onclick="moodSheetSelect(\'' + k.key + '\')">' +
        '<span class="mood-ic-wrap">' + moodIconHtml(k.key) + '</span>' + esc(moodLabel(k.key)) + '</button>';
    }).join('');
  }

  var intEl = document.getElementById('moodSheetInt');
  if (intEl) {
    var dots = '';
    for (var i = 1; i <= 5; i++) {
      dots += '<button class="mood-dot' + (i <= _moodSheetState.intensity ? ' on' : '') + '" onclick="moodSheetIntensity(' + i + ')">' + i + '</button>';
    }
    intEl.innerHTML = dots;
  }

  var sub = document.getElementById('moodSheetSub');
  if (sub) {
    var cid = moodCurrentCharId();
    var name = cid ? moodCharName(cid) : '';
    sub.textContent = name ? Tf('moodSheetSubWithName', { name: name }) : T('moodSheetSub');
  }
}

function moodOpenSheet(moodKey) {
  var key = moodNormalizeKey(moodKey);
  if (key) _moodSheetState.mood = key;
  _moodSheetState.intensity = 3;

  var ov = moodEnsureSheet();
  var note = document.getElementById('moodSheetNote');
  if (note) note.value = '';
  _moodSheetPaint();

  ov.style.display = 'flex';
  // 下一帧加 .show 觸發動畫
  requestAnimationFrame(function () { ov.classList.add('show'); });
}

function moodCloseSheet() {
  var ov = document.getElementById('moodSheetOverlay');
  if (!ov) return;
  ov.classList.remove('show');
  setTimeout(function () { ov.style.display = 'none'; }, 220);
}

function moodSheetSelect(key) {
  var k = moodNormalizeKey(key);
  if (!k) return;
  _moodSheetState.mood = k;
  _moodSheetPaint();
}

function moodSheetIntensity(n) {
  var v = parseInt(n, 10);
  if (isNaN(v)) v = 3;
  _moodSheetState.intensity = Math.max(1, Math.min(5, v));
  _moodSheetPaint();
}

function moodSaveFromSheet() {
  var noteEl = document.getElementById('moodSheetNote');
  var note = noteEl ? noteEl.value : '';
  var entry = moodLogAdd({
    mood: _moodSheetState.mood,
    intensity: _moodSheetState.intensity,
    note: note,
    charId: moodCurrentCharId(),
    source: 'manual'
  });
  moodCloseSheet();
  if (!entry) return null;
  if (typeof showToast === 'function') showToast(Tf('moodLogSavedWith', { mood: moodLabel(entry.mood) }));
  return entry;
}

/* ── 主動關心開關 / 手動觸發 ── */
function moodToggleCare() {
  var cfg = moodEnsureState();
  if (!cfg) return false;
  cfg.enabled = (cfg.enabled === false);
  try { saveState(); } catch (e) {}
  if (typeof showToast === 'function') {
    showToast(cfg.enabled ? T('moodCareEnabled') : T('moodCareDisabled'));
  }
  try { renderMoodSection(); } catch (e) {}
  return cfg.enabled;
}

async function moodCareNow() {
  if (typeof showToast === 'function') showToast(T('moodCareSending'));
  var res = null;
  try {
    res = await moodCareTick(true);
  } catch (e) {
    res = { ok: false, reason: 'error', error: String((e && e.message) || e) };
  }

  if (res && res.ok) {
    if (typeof showToast === 'function') showToast(T('moodCareSent'));
    try { renderMoodSection(); } catch (e) {}
    return res;
  }

  var msgMap = {
    disabled: T('moodCareDisabled'),
    'mcp-off': T('moodMcpOff'),
    'no-eligible': T('moodCareNothing'),
    'no-api': T('moodCareNoApi'),
    busy: T('moodCareSending'),
    empty: T('moodEmptyReply')
  };
  var reason = (res && res.reason) || 'unknown';
  var msg = msgMap[reason] || Tf('moodFailed', { error: (res && (res.error || res.reason)) || 'unknown' });
  if (typeof showToast === 'function') showToast(msg);
  return res;
}

/* ══════════════════════════════════════════
   6. Exports
   ══════════════════════════════════════════ */
window.MOOD_KINDS = MOOD_KINDS;
window.moodIconHtml = moodIconHtml;
window.moodKind = moodKind;
window.moodNormalizeKey = moodNormalizeKey;
window.moodLogAdd = moodLogAdd;
window.moodLogRemove = moodLogRemove;
window.moodGetList = moodGetList;
window.moodGetLatest = moodGetLatest;
window.moodIsLow = moodIsLow;
window.moodTrend = moodTrend;
window.moodRelTime = moodRelTime;
window.buildMoodContext = buildMoodContext;
window.moodCareTick = moodCareTick;
window.moodCareNow = moodCareNow;
window.moodToggleCare = moodToggleCare;
window.moodOpenSheet = moodOpenSheet;
window.moodCloseSheet = moodCloseSheet;
window.moodSheetSelect = moodSheetSelect;
window.moodSheetIntensity = moodSheetIntensity;
window.moodSaveFromSheet = moodSaveFromSheet;
window.renderMoodSection = renderMoodSection;

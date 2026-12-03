// ========== 06-api.js ==========

function normalizeUrl(r) {
  return (r || '').trim().replace(/\/+$/, '');
}

function getCandidates(raw) {
  const b = normalizeUrl(raw);
  return b.endsWith('/v1') ? [b] : [b + '/v1', b];
}

function friendlyError(e) {
  if (typeof ApiError !== 'undefined') {
    try {
      var v = ApiError.view(e);
      if (v.key === 'unknown') {
        var raw = (e && e.message) ? String(e.message) : '';
        return v.title + (raw ? ': ' + raw.slice(0, 100) : '');
      }
      return v.reason ? (v.title + '：' + v.reason) : v.title;
    } catch (err) {}
  }
  const m = e?.message || '';
  if (m.includes('Failed to fetch')) return T('errNetwork');
  if (m.includes('401') || m.includes('403')) return T('errAuth');
  if (m.includes('429')) return T('errRateLimit');
  return T('errUnknown') + ': ' + m.slice(0, 100);
}

/* ══════════════════════════════════════════
   API 車道（Lane）：用途 → API 綁定
   Main 車道 = state.activeApiId（不重複儲存）
   未綁定 / 綁定失效 → 一律回落 Main
   ══════════════════════════════════════════ */

// 可綁定專屬 API 的 App（新增 App 只要在這裡加一筆）
var API_LANE_APP_REGISTRY = [
  { key: 'ao3',     i18n: 'apiLaneAppAo3' },
  { key: 'forum',   i18n: 'apiLaneAppForum' },
  { key: 'yume',    i18n: 'apiLaneAppYume' },
  { key: 'channel', i18n: 'apiLaneAppChannel' },
  { key: 'game',    i18n: 'apiLaneAppGame' }
];

function ensureApiLanesState() {
  if (!state.apiLanes || typeof state.apiLanes !== 'object' || Array.isArray(state.apiLanes)) {
    state.apiLanes = { version: 1, memory: null, vision: null, custom: {} };
  }
  var lanes = state.apiLanes;
  if (lanes.version == null) lanes.version = 1;
  if (lanes.memory === undefined) lanes.memory = null;
  if (lanes.vision === undefined) lanes.vision = null;
  if (!lanes.custom || typeof lanes.custom !== 'object' || Array.isArray(lanes.custom)) lanes.custom = {};
  return lanes;
}

// lane: 'main' | 'memory' | 'vision' | 'custom:<appKey>'
function parseApiLane(lane) {
  if (typeof lane !== 'string' || !lane) return null;
  if (lane === 'main' || lane === 'memory' || lane === 'vision') {
    return { type: 'core', key: lane };
  }
  if (lane.indexOf('custom:') === 0) {
    var appKey = lane.slice(7).trim();
    if (!appKey) return null;
    return { type: 'custom', key: appKey };
  }
  return null;
}

function _findApiById(id) {
  if (!id || !Array.isArray(state.apis)) return null;
  for (var i = 0; i < state.apis.length; i++) {
    var a = state.apis[i];
    if (a && a.id === id) return a;
  }
  return null;
}

function _isApiUsable(api) {
  return !!(api && api.url && api.model);
}

function _getMainApi() {
  var active = _findApiById(state.activeApiId);
  if (_isApiUsable(active)) return active;
  if (Array.isArray(state.apis) && state.apis.length === 1 && _isApiUsable(state.apis[0])) {
    return state.apis[0];
  }
  return null;
}

function getApiLaneBinding(lane) {
  var parsed = parseApiLane(lane);
  if (!parsed) return null;
  var lanes = ensureApiLanesState();
  if (parsed.type === 'custom') return (lanes.custom[parsed.key] || null);
  if (parsed.key === 'main') return state.activeApiId || null;
  return (lanes[parsed.key] || null);
}

// 解析車道的實際 API：綁定有效 → 綁定 API；否則回落 Main；都沒有 → null
function getApiForLane(lane) {
  var parsed = parseApiLane(lane);
  if (!parsed) {
    if (lane) console.warn('[api-lane] 未知的 lane:', lane);
    return null;
  }
  var bound = _findApiById(getApiLaneBinding(lane));
  if (_isApiUsable(bound)) return bound;

  var main = _getMainApi();
  if (main) return main;

  if (Array.isArray(state.apis)) {
    for (var i = 0; i < state.apis.length; i++) {
      if (_isApiUsable(state.apis[i])) return state.apis[i];
    }
  }
  return null;
}

// 供 UI 顯示：綁定的是誰、實際用誰、是否跟隨 Main
function explainApiLane(lane) {
  var boundId = getApiLaneBinding(lane);
  var boundApi = _findApiById(boundId);
  var api = getApiForLane(lane);
  var via = 'none';
  if (api) via = (_isApiUsable(boundApi) && api === boundApi) ? 'lane' : 'main';
  return {
    lane: lane,
    boundId: boundId,
    apiId: api ? (api.id || null) : null,
    api: api,
    apiName: api ? (api.name || api.model || 'API') : '',
    via: via
  };
}

// 這顆 API 目前被哪些車道使用（供 API 清單徽章）
function getApiLanesForApi(apiId) {
  if (!apiId) return [];
  var lanes = ensureApiLanesState();
  var out = [];
  if (state.activeApiId === apiId) out.push('main');
  if (lanes.memory === apiId) out.push('memory');
  if (lanes.vision === apiId) out.push('vision');
  var custom = lanes.custom || {};
  Object.keys(custom).forEach(function (k) { if (custom[k] === apiId) out.push('custom:' + k); });
  return out;
}

function getApiLaneLabel(lane) {
  var parsed = parseApiLane(lane);
  if (!parsed) return String(lane || '');
  if (parsed.type === 'custom') {
    for (var i = 0; i < API_LANE_APP_REGISTRY.length; i++) {
      if (API_LANE_APP_REGISTRY[i].key === parsed.key) {
        return (typeof T === 'function') ? T(API_LANE_APP_REGISTRY[i].i18n) : parsed.key;
      }
    }
    return parsed.key;
  }
  var map = { main: 'apiLaneMain', memory: 'apiLaneMemory', vision: 'apiLaneVision' };
  return (typeof T === 'function') ? T(map[parsed.key]) : parsed.key;
}

// 設定車道綁定；apiId 為空 → 解除綁定（Main 例外：只能切換，不能解除）
function setApiLaneBinding(lane, apiId) {
  var parsed = parseApiLane(lane);
  if (!parsed) return false;
  var lanes = ensureApiLanesState();
  var id = apiId || null;
  if (id && !_findApiById(id)) return false;

  if (parsed.key === 'main') {
    if (!id) return false;
    if (typeof setActiveApi === 'function') { setActiveApi(id); return true; }
    state.activeApiId = id;
    return true;
  }

  if (parsed.type === 'custom') {
    if (id) lanes.custom[parsed.key] = id;
    else delete lanes.custom[parsed.key];
  } else {
    lanes[parsed.key] = id;
  }
  if (typeof saveState === 'function') saveState();
  return true;
}

window.API_LANE_APP_REGISTRY = API_LANE_APP_REGISTRY;
window.ensureApiLanesState    = ensureApiLanesState;
window.parseApiLane          = parseApiLane;
window.getApiLaneBinding     = getApiLaneBinding;
window.getApiForLane         = getApiForLane;
window.explainApiLane        = explainApiLane;
window.getApiLanesForApi     = getApiLanesForApi;
window.getApiLaneLabel       = getApiLaneLabel;
window.setApiLaneBinding     = setApiLaneBinding;

var _FETCH_MODELS_TIMEOUT_MS = 30000;

async function fetchModelList(u, k) {
  const c = getCandidates(u);
  let l = null;
  for (const b of c) {
    var ctrl = null;
    var timer = null;
    var timedOut = false;
    try {
      if (typeof AbortController !== 'undefined') {
        ctrl = new AbortController();
        timer = setTimeout(function () { timedOut = true; ctrl.abort(); }, _FETCH_MODELS_TIMEOUT_MS);
      }
      const r = await fetch(b + '/models', {
        headers: { 'Authorization': 'Bearer ' + k },
        signal: ctrl ? ctrl.signal : undefined
      });
      if (timer) { clearTimeout(timer); timer = null; }
      if (!r.ok) {
        var body = await r.text().catch(function () { return ''; });
        l = (typeof ApiError !== 'undefined')
          ? ApiError.fromHttp(r.status, body, b)
          : new Error('HTTP ' + r.status);
        continue;
      }
      const d = await r.json();
      if (d && d.error) {
        l = (typeof ApiError !== 'undefined')
          ? ApiError.fromPayload(d.error, r.status, b)
          : new Error((d.error && d.error.message) || T('errUnknown'));
        continue;
      }
      const m = d.data || d.models || [];
      if (m.length > 0) { tmp.resolvedBase = b; return m; }
      if (typeof ApiError !== 'undefined') {
        l = ApiError.makeError('empty_models', T('errEmptyList'));
        l.endpoint = b;
      } else {
        l = new Error(T('errEmptyList'));
      }
    } catch (e) {
      if (timer) { clearTimeout(timer); timer = null; }
      if (timedOut) {
        l = (typeof ApiError !== 'undefined') ? ApiError.markTimeout(b) : new Error('Request timed out');
        break;
      }
      l = (typeof ApiError !== 'undefined') ? ApiError.enrichNetworkError(e, b) : e;
    }
  }
  l = l || new Error(T('errUnknown'));
  if (typeof ApiError !== 'undefined') ApiError.notify(l);
  throw l;
}

function _flattenMsgs(msgs) {
  var result = [];
  for (var i = 0; i < msgs.length; i++) {
    if (Array.isArray(msgs[i])) {
      for (var j = 0; j < msgs[i].length; j++) {
        result.push(msgs[i][j]);
      }
    } else {
      result.push(msgs[i]);
    }
  }

  // ★ 安全網：content 為空字串的訊息（例如「只有思考、沒有正文」的歷史）
  //   有些中轉站會直接 400。這裡把它們濾掉；若全被濾光就退回原樣。
  var cleaned = result.filter(function (m) {
    if (!m) return false;
    var c = m.content;
    if (typeof c === 'string') return c.trim().length > 0;
    return c != null;
  });
  return cleaned.length ? cleaned : result;
}

var API_REQUEST_TIMEOUT_MS = 300000;

// CoT 開啟時建議的輸出上限。推理 token 與正文共用同一份額度，
// 太多中轉站的預設值只有 1024，會導致「思考寫完就沒額度寫正文」。
var COT_MIN_MAX_TOKENS = 4096;

/* ── 回應萃取：正文 ──
   少數中轉站 / 新版 SDK 會回 [{type:'text', text:'...'}] 陣列 */
function _msgContentText(msg) {
  var c = msg && msg.content;
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) {
    return c.map(function (p) {
      if (typeof p === 'string') return p;
      if (!p) return '';
      return String(p.text != null ? p.text : (p.content || ''));
    }).filter(Boolean).join('');
  }
  return c == null ? '' : String(c);
}

/* ── 回應萃取：思維鏈（涵蓋各家變體） ──
   1. message.reasoning_content …… DeepSeek-R1 / 多數中轉站
   2. message.reasoning          …… OpenRouter 等
   3. message.reasoning_details[] … OpenRouter 標準化格式
   4. message.content 內的 { type:'thinking' | 'reasoning' } 區塊 */
function _msgReasoningText(msg) {
  if (!msg) return '';
  var out = [];

  var rc = msg.reasoning_content;
  if (typeof rc === 'string') {
    if (rc.trim()) out.push(rc);
  } else if (Array.isArray(rc)) {
    rc.forEach(function (p) {
      if (!p) return;
      if (typeof p === 'string') { if (p.trim()) out.push(p); return; }
      var t = p.text != null ? p.text : p.content;
      if (t) out.push(String(t));
    });
  }

  if (!out.length && typeof msg.reasoning === 'string' && msg.reasoning.trim()) {
    out.push(msg.reasoning);
  }

  if (Array.isArray(msg.reasoning_details)) {
    msg.reasoning_details.forEach(function (d) {
      if (!d) return;
      if (typeof d === 'string') { if (d.trim()) out.push(d); return; }
      var t = d.text != null ? d.text : (d.content != null ? d.content : d.thinking);
      if (t) out.push(String(t));
    });
  }

  if (!out.length && Array.isArray(msg.content)) {
    msg.content.forEach(function (p) {
      if (!p || typeof p !== 'object') return;
      if (p.type !== 'thinking' && p.type !== 'reasoning') return;
      var t = p.text != null ? p.text : p.thinking;
      if (t) out.push(String(t));
    });
  }

  return out.join('\n\n').trim();
}

// opts: { temperature, maxTokens, timeout(ms), suppressErrorModal, meta, lane }
// lane（可選）：'main' | 'memory' | 'vision' | 'custom:<appKey>'，指定後自動改用該車道的 API
// meta（可選）：呼叫端自備的物件，回填 { content, reasoning, finishReason, usage, truncated, model, lane, apiId, apiName }
//   → 取代全域 sendChat.lastReasoning，避免並發 / tool loop 互相覆寫。
// 失敗時會自動呼叫 ApiError.notify 顯示友好彈窗；呼叫端用 apiErrorWasShown(e) 避免重複提示。
async function sendChat(cfg, msgs, opts) {
  var _opts = opts || {};

  // ★ 車道解析：指定 lane 時以車道 API 為準，傳入的 cfg 淪為 fallback
  if (_opts.lane) {
    var _laneApi = getApiForLane(_opts.lane);
    if (_laneApi) cfg = _laneApi;
    else console.warn('[api-lane] 無法解析車道，沿用傳入 API:', _opts.lane);
  }
  if (!cfg) {
    throw (typeof ApiError !== 'undefined')
      ? ApiError.makeError('config_missing', 'No API configured for lane: ' + (_opts.lane || 'default'))
      : new Error('No API configured');
  }

  var flatMsgs = _flattenMsgs(msgs);
  var _meta = _opts.meta || null;

  sendChat.lastReasoning = '';
  sendChat.lastLane = _opts.lane || '';
  sendChat.lastApiId = cfg.id || '';
  if (_meta) {
    _meta.content = '';
    _meta.reasoning = '';
    _meta.finishReason = '';
    _meta.usage = null;
    _meta.truncated = false;
    _meta.model = cfg.model || '';
    _meta.lane = _opts.lane || '';
    _meta.apiId = cfg.id || '';
    _meta.apiName = cfg.name || '';
  }

  // ★ 调试探针（通过 window.__ctxDebug 开关，不影响逻辑）
  if (window.__ctxDebug) {
    try {
      var _sys = flatMsgs.filter(function (m) { return m && m.role === 'system'; })
                         .map(function (m) { return m.content; }).join('\n');
      console.log('[sendChat/ctx] 世界书:', /World Setting/i.test(_sys),
        '| 角色人设:', /Character Profile|Personality/i.test(_sys),
        '| 用户人设:', /User Identity|User Name/i.test(_sys),
        '| undefined污染:', /undefined/i.test(_sys));
    } catch (e) {}
  }

  const c = cfg._resolvedBase ? [cfg._resolvedBase] : getCandidates(cfg.url);
  var timeoutMs = (_opts.timeout != null) ? _opts.timeout : API_REQUEST_TIMEOUT_MS;
  let l = null;
  for (const b of c) {
    var ctrl = null;
    var timer = null;
    var timedOut = false;
    try {
      if (typeof AbortController !== 'undefined' && timeoutMs > 0) {
        ctrl = new AbortController();
        timer = setTimeout(function () { timedOut = true; ctrl.abort(); }, timeoutMs);
      }
      const r = await fetch(b + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.key },
        body: JSON.stringify(Object.assign({
          model: cfg.model || 'gpt-3.5-turbo',
          messages: flatMsgs,
          temperature: (_opts.temperature != null) ? _opts.temperature : (cfg.temperature ?? 0.8),
          stream: false
        }, (_opts.maxTokens ? { max_tokens: _opts.maxTokens } : {}))),
        signal: ctrl ? ctrl.signal : undefined
      });
      if (timer) { clearTimeout(timer); timer = null; }
      if (!r.ok) {
        var body = await r.text().catch(function () { return ''; });
        l = (typeof ApiError !== 'undefined')
          ? ApiError.fromHttp(r.status, body, b)
          : new Error(r.status + ': ' + String(body || '').slice(0, 200));
        continue;
      }
      const d = await r.json();
      if (d && d.error) {
        l = (typeof ApiError !== 'undefined')
          ? ApiError.fromPayload(d.error, r.status, b)
          : new Error((d.error && d.error.message) || T('errUnknown'));
        continue;
      }
      var _choice = (d.choices && d.choices[0]) || null;
      var _msg = (_choice && _choice.message) || null;

      var _content = _msg ? _msgContentText(_msg)
                          : (_choice && typeof _choice.text === 'string' ? _choice.text : '');
      var _reasoning = _msg ? _msgReasoningText(_msg) : '';
      var _finish = (_choice && _choice.finish_reason) || '';

      if (_meta) {
        _meta.content      = _content;
        _meta.reasoning    = _reasoning;
        _meta.finishReason = _finish;
        _meta.usage        = d.usage || null;
        // 思考吃光輸出額度：正文被截斷（多半是 content 為空或超短）
        _meta.truncated    = (_finish === 'length');
      }
      sendChat.lastReasoning = _reasoning;
      return _content;
    } catch (e) {
      if (timer) { clearTimeout(timer); timer = null; }
      if (timedOut) {
        l = (typeof ApiError !== 'undefined') ? ApiError.markTimeout(b) : new Error('Request timed out');
        break;
      }
      l = (typeof ApiError !== 'undefined') ? ApiError.enrichNetworkError(e, b) : e;
    }
  }
  l = l || new Error(T('errUnknown'));
  if (l && typeof l === 'object' && !l.apiLabel) l.apiLabel = cfg.name || '';
  if (!_opts.suppressErrorModal && typeof ApiError !== 'undefined') {
    ApiError.notify(l);
  }
  throw l;
}

/* ── 新程式碼請優先用這個：一次回傳正文 + 原生思考 ──
   const r = await sendChatEx(api, messages, opts);
   r.content / r.reasoning / r.finishReason / r.truncated */
async function sendChatEx(cfg, msgs, opts) {
  var meta = {};
  var content = await sendChat(cfg, msgs, Object.assign({}, opts || {}, { meta: meta }));
  return {
    content: content,
    reasoning: meta.reasoning || '',
    finishReason: meta.finishReason || '',
    truncated: !!meta.truncated,
    usage: meta.usage || null
  };
}

async function sendGroupChats(cfg, charPrompts, opts) {
  var baseOpts = opts || {};
  var settled = await Promise.allSettled(
    charPrompts.map(function(cp) {
      var meta = {};
      return sendChat(cfg, cp.messages, Object.assign({}, baseOpts, { meta: meta })).then(function(reply) {
        return { charId: cp.charId, reply: reply, reasoning: meta.reasoning || '' };
      });
    })
  );
  return settled
    .filter(function(r) { return r.status === 'fulfilled'; })
    .map(function(r) { return r.value; });
}

async function summarizeMeeting(textEntries, instruction) {
  var api = getApiForLane('memory');
  if (!api || !api.url || !api.model) throw new Error('No active API configured');
  return await sendChat(api, [
    { role: 'system', content: instruction || 'Summarize the following content concisely.' },
    { role: 'user',   content: textEntries }
  ], { lane: 'memory' });
}

async function generateNPCs(count, context) {
  var api = getApiForLane('main');
  if (!api || !api.url || !api.model) {
    throw new Error('No active API configured. Please set up an API first.');
  }

  var num = Math.max(1, Math.min(10, parseInt(count) || 1));

  var worldContext = '';
  if (context.worldbookIds && context.worldbookIds.length > 0) {
    context.worldbookIds.forEach(function(wbId) {
      var wb = (state.worldbooks || []).find(function(w) { return w.id === wbId; });
      if (wb) {
        worldContext += (wb.name || 'Worldbook') + ': ';
        if (wb.entries && Array.isArray(wb.entries)) {
          wb.entries.forEach(function(e) {
            worldContext += (e.keyword || '') + ' - ' + (e.content || '') + '; ';
          });
        } else if (wb.content) {
          worldContext += wb.content;
        }
        worldContext += '\n';
      }
    });
  }

  (state.worldbooks || []).forEach(function(wb) {
    if (wb.isGlobal && worldContext.indexOf(wb.name || '') === -1) {
      worldContext += (wb.name || 'Global Worldbook') + ': ';
      if (wb.entries && Array.isArray(wb.entries)) {
        wb.entries.forEach(function(e) {
          worldContext += (e.keyword || '') + ' - ' + (e.content || '') + '; ';
        });
      } else if (wb.content) {
        worldContext += wb.content;
      }
      worldContext += '\n';
    }
  });

  var existingNpcs = '';
  if (context.characterId && Array.isArray(state.npcs)) {
    var existing = state.npcs.filter(function(n) { return n.characterId === context.characterId; });
    if (existing.length > 0) {
      existingNpcs = '\n\nExisting NPCs (do NOT duplicate these):\n';
      existing.forEach(function(n) {
        existingNpcs += '- ' + n.name + ' (' + (n.relationship || '') + ')\n';
      });
    }
  }

  // ★ 新增：用户人设块（统一构建器）
  var _userBlk = (typeof buildUserPersonaBlock === 'function') ? buildUserPersonaBlock(null) : '';

  var systemPrompt =
    'You are a creative NPC generator for a role-playing setting. ' +
    'Generate exactly ' + num + ' unique NPC(s) that would exist in the same world as the main character described below. ' +
    'Each NPC must have a distinct personality and a meaningful relationship to the main character.\n\n' +
    'IMPORTANT: Return ONLY a valid JSON array. No markdown fences, no explanation, no extra text.\n' +
    'Format:\n' +
    '[{"name":"NPC Name","personality":"Brief personality and traits","relationship":"Relationship to the main character"}]\n\n' +
    'Main Character Information:\n' +
    '- Name: ' + (context.name || 'Unknown') + '\n' +
    (context.personality ? '- Personality: ' + context.personality + '\n' : '') +
    (context.background ? '- Background: ' + context.background + '\n' : '') +
    (context.systemPrompt ? '- Setting Context: ' + context.systemPrompt.substring(0, 500) + '\n' : '') +
    (worldContext ? '\nWorld Setting:\n' + worldContext.substring(0, 800) + '\n' : '') +
    (_userBlk ? '\n' + _userBlk + '\n' : '') +     // ★ 用户人设注入
    existingNpcs +
    '\nGenerate ' + num + ' NPC(s) now:';

  var userMsg = 'Generate ' + num + ' NPC(s) for the character "' + (context.name || 'Unknown') + '". Return JSON only.';

  var raw = await sendChat(api, [
    { role: 'system', content: systemPrompt },
    { role: 'user',   content: userMsg }
  ], { lane: 'main' });

  var jsonStr = raw.trim();

  var fenceMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenceMatch) {
    jsonStr = fenceMatch[1].trim();
  }

  var arrMatch = jsonStr.match(/\[[\s\S]*\]/);
  if (arrMatch) {
    jsonStr = arrMatch[0];
  }

  var npcs;
  try {
    npcs = JSON.parse(jsonStr);
  } catch (e) {
    console.error('[generateNPCs] JSON parse failed:', e, '\nRaw:', raw);
    throw new Error('Failed to parse AI response as JSON. Please try again.');
  }

  if (!Array.isArray(npcs)) {
    throw new Error('AI response is not an array. Please try again.');
  }

  return npcs.map(function(npc) {
    return {
      name: String(npc.name || 'Unnamed NPC').trim(),
      personality: String(npc.personality || npc.description || '').trim(),
      relationship: String(npc.relationship || npc.relation || '').trim()
    };
  }).filter(function(npc) {
    return npc.name && npc.name !== 'Unnamed NPC';
  });
}

window.sendChat           = sendChat;
window.sendChatEx         = sendChatEx;
window.sendGroupChats     = sendGroupChats;
window.fetchModelList     = fetchModelList;
window.summarizeMeeting   = summarizeMeeting;
window.generateNPCs       = generateNPCs;
window.normalizeUrl       = normalizeUrl;
window.friendlyError      = friendlyError;
window.COT_MIN_MAX_TOKENS = COT_MIN_MAX_TOKENS;
window._msgContentText    = _msgContentText;
window._msgReasoningText  = _msgReasoningText;

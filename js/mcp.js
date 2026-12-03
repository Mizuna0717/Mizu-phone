// ========== mcp.js ==========
// MCP Manager UI — Depends: state.js, utils.js, mcp-core.js

var _MCP_ICONS = {
  'mcp-imessage': '<svg viewBox="0 0 24 24"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9.6 9.6 0 0 1-3.4-.6L3 21l1.7-4.4A8.2 8.2 0 0 1 3 11.5 8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5z"/></svg>',
  'mcp-memory': '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v7c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12v7c0 1.7 3.6 3 8 3s8-1.3 8-3v-7"/></svg>',
  'mcp-schedule': '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  'mcp-mood': '<svg viewBox="0 0 24 24"><path d="M12 21s-7-4.6-7-10a4.4 4.4 0 0 1 7-3.5A4.4 4.4 0 0 1 19 11c0 5.4-7 10-7 10z"/><path d="M7.5 12h2.5l1.5-2.5 2 5 1.5-2.5h2"/></svg>',
  'mcp-social': '<svg viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1-1"/></svg>',
  'mcp-external': '<svg viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/><line x1="6" y1="6" x2="6.01" y2="6"/><line x1="6" y1="18" x2="6.01" y2="18"/></svg>',
  'person': '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/></svg>',
  'clock': '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2.5"/></svg>',
  'pulse': '<svg viewBox="0 0 24 24"><path d="M3 12h4l3-7 4 14 3-7h4"/></svg>'
};

/* ── Helpers ─────────────────────────────────────────────────── */
function _mcpCoreReady() {
  return (typeof mcpGetServers === 'function') && (typeof MCP_TOOLS !== 'undefined');
}

function _mcpEmpty(icon, text) {
  var ic = _MCP_ICONS[icon] || _MCP_ICONS['mcp-external'];
  return '<div class="mcp-empty">' + ic + _mcpEscape(text) + '</div>';
}

function _mcpRelTime(ts) {
  var diff = Date.now() - (ts || 0);
  if (diff < 0) diff = 0;
  var s = Math.floor(diff / 1000);
  if (s < 45) return 'just now';
  var m = Math.floor(s / 60);
  if (m < 60) return m + 'm ago';
  var h = Math.floor(m / 60);
  if (h < 24) return h + 'h ago';
  var d = Math.floor(h / 24);
  if (d < 7) return d + 'd ago';
  var dt = new Date(ts);
  return (dt.getMonth() + 1) + '/' + dt.getDate();
}

function _mcpInTime(at) {
  var diff = Math.max(0, (at || 0) - Date.now());
  var m = Math.round(diff / 60000);
  if (m < 1) return 'now';
  if (m < 60) return 'in ' + m + 'm';
  var h = Math.floor(m / 60);
  if (h < 24) return 'in ' + h + 'h ' + (m % 60) + 'm';
  return 'in ' + Math.floor(h / 24) + 'd';
}

function _mcpAvatarHtml(ch) {
  if (ch && ch.avatar) return '<img src="' + _mcpEscape(ch.avatar) + '" alt="">';
  return '<svg viewBox="0 0 32 32"><circle cx="16" cy="12" r="5"/><path d="M6 28c0-6 4-10 10-10s10 4 10 10"/></svg>';
}

function _mcpSafe(fn) {
  try { fn(); } catch (e) { console.warn('[mcp] render failed:', e && e.message); }
}

/* ── Init ────────────────────────────────────────────────────── */
function initMcp() {
  _mcpSafe(function () { mcpGetServers(); });
  _mcpSafe(function () { mcpStartReminderTicker(); });
  _mcpSafe(function () { mcpTickReminders(); });
  mcpRenderAll();
  _mcpSafe(_renderMcpNotifyState);
}

function mcpRenderAll() {
  _mcpSafe(_renderMcpStatus);
  _mcpSafe(_renderMcpList);
  _mcpSafe(_renderMcpTools);
  _mcpSafe(_renderMcpReminders);
  _mcpSafe(_renderMcpCharPerms);
  _mcpSafe(mcpRenderLog);
}

/* ── Status / stats ──────────────────────────────────────────── */
function _renderMcpStatus() {
  if (!state.mcp || typeof state.mcp !== 'object') state.mcp = {};
  var on = state.mcp.enabled !== false;

  var dot = document.getElementById('mcpStatusDot');
  var label = document.getElementById('mcpStatusLabel');
  var toggle = document.getElementById('mcpMasterToggle');
  var ver = document.getElementById('mcpStatusVersion');

  if (dot) dot.classList.toggle('active', on);
  if (label) label.textContent = on ? 'Runtime active' : 'Runtime paused';
  if (toggle) toggle.classList.toggle('on', on);

  var servers = [];
  var tools = [];
  try { servers = (typeof mcpGetServers === 'function') ? mcpGetServers() : []; } catch (e) {}
  try { tools = (typeof mcpGetEnabledToolDefs === 'function') ? mcpGetEnabledToolDefs() : []; } catch (e) {}

  var onServers = servers.filter(function (s) { return !!s.enabled; }).length;
  var upcoming = (state.mcp.reminders || []).filter(function (r) { return !r.fired; }).length;
  var nTools = on ? tools.length : 0;

  _mcpSetNum('mcpStatServers', on ? onServers : 0);
  _mcpSetNum('mcpStatTools', nTools);
  _mcpSetNum('mcpStatScheduled', upcoming);

  if (ver) {
    ver.textContent = 'v' + (window.MCP_VERSION || 2) + ' · ' + nTools +
      ' tools · ' + upcoming + ' scheduled';
  }
}

function _mcpSetNum(id, n) {
  var el = document.getElementById(id);
  if (el) el.textContent = String(n);
}

function _renderMcpNotifyState() {
  var el = document.getElementById('mcpNotifyDesc');
  if (!el) return;
  var perm = '';
  try { perm = (typeof Notification !== 'undefined') ? Notification.permission : ''; } catch (e) {}
  if (perm === 'granted') el.textContent = T('mcpDom3c93ce');
  else if (perm === 'denied') el.textContent = T('mcpDomd87c1a');
  else if (!perm) el.textContent = T('mcpDom4a8d9a');
  else el.textContent = T('mcpDomb28c7e');
}

function mcpToggleMaster() {
  if (!state.mcp || typeof state.mcp !== 'object') state.mcp = {};
  state.mcp.enabled = (state.mcp.enabled === false);
  try { saveState(); } catch (e) {}
  mcpRenderAll();
  mcpToast(state.mcp.enabled ? T('mcpEnabled') : T('mcpPaused'));
}

/* ── Server list ─────────────────────────────────────────────── */
function _mcpServerIcon(srv) {
  return _MCP_ICONS[srv && srv.id] || _MCP_ICONS['mcp-external'];
}

function _renderMcpList() {
  var list = document.getElementById('mcpList');
  if (!list) return;
  if (!_mcpCoreReady()) {
    list.innerHTML = _mcpEmpty('mcp-external', T('mcpCoreNotLoaded'));
    return;
  }
  var servers = mcpGetServers();
  if (!servers.length) {
    list.innerHTML = _mcpEmpty('mcp-external', 'No MCP servers configured.');
    return;
  }
  list.innerHTML = servers.map(function (srv, idx) {
    var names = (srv.tools && srv.tools.length) ? srv.tools : [];
    var toolsTxt = names.length
      ? (names.length + ' tool' + (names.length > 1 ? 's' : '') + ' · ' + names.join(', '))
      : 'no tools attached';
    return '<div class="mcp-item" id="mcpItem-' + idx + '">' +
      '<div class="mcp-item-left">' +
        '<div class="mcp-item-icon">' + _mcpServerIcon(srv) + '</div>' +
        '<div class="mcp-item-info">' +
          '<div class="mcp-item-name">' + _mcpEscape(srv.name) + '</div>' +
          '<div class="mcp-item-desc">' + _mcpEscape(srv.desc || '') + '</div>' +
          '<div class="mcp-item-tools">' + _mcpEscape(toolsTxt) +
            '<span class="mcp-chip">' + _mcpEscape(srv.transport || 'local') + '</span>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="mcp-item-right">' +
        '<div class="mcp-toggle ' + (srv.enabled ? 'on' : '') + '" onclick="mcpToggle(' + idx + ')">' +
          '<div class="mcp-toggle-thumb"></div>' +
        '</div>' +
        '<div class="mcp-item-status ' + (srv.enabled ? 'enabled' : 'disabled') + '">' +
          (srv.enabled ? 'On' : 'Off') +
        '</div>' +
      '</div>' +
    '</div>';
  }).join('');
}

/* ── Toggle server ───────────────────────────────────────────── */
function mcpToggle(idx) {
  var servers = mcpGetServers();
  if (!servers[idx]) return;
  servers[idx].enabled = !servers[idx].enabled;
  try { saveState(); } catch (e) {}

  var toggleEl = document.querySelector('#mcpItem-' + idx + ' .mcp-toggle');
  var statusEl = document.querySelector('#mcpItem-' + idx + ' .mcp-item-status');
  var on = servers[idx].enabled;
  if (toggleEl) toggleEl.classList.toggle('on', on);
  if (statusEl) {
    statusEl.textContent = on ? 'On' : 'Off';
    statusEl.className = 'mcp-item-status ' + (on ? 'enabled' : 'disabled');
  }

  _renderMcpTools();
  _renderMcpStatus();
  mcpToast(servers[idx].name + (on ? ' enabled' : ' disabled'));
}

/* ── Tools ───────────────────────────────────────────────────── */
function _renderMcpTools() {
  var box = document.getElementById('mcpToolList');
  if (!box) return;
  if (!_mcpCoreReady()) {
    box.innerHTML = _mcpEmpty('mcp-external', T('mcpCoreNotLoaded'));
    var h0 = document.getElementById('mcpToolHint');
    if (h0) h0.textContent = '';
    return;
  }

  var servers = mcpGetServers();
  var order = [];
  var byServer = {};
  servers.forEach(function (s) {
    byServer[s.id] = { server: s, tools: [] };
    order.push(s.id);
  });

  MCP_TOOLS.forEach(function (t) {
    if (!byServer[t.serverId]) {
      byServer[t.serverId] = {
        server: { id: t.serverId, name: t.serverId, enabled: false },
        tools: []
      };
      order.push(t.serverId);
    }
    byServer[t.serverId].tools.push(t);
  });

  var enabledCount = 0;
  var html = '';

  order.forEach(function (sid) {
    var grp = byServer[sid];
    if (!grp || !grp.tools.length) return;
    var sOn = !!grp.server.enabled;
    html += '<div class="mcp-group-head">' + _mcpEscape(grp.server.name || sid) + '</div>';

    grp.tools.forEach(function (t) {
      var own = mcpIsToolEnabled(t.name);
      var active = own && sOn;
      if (active) enabledCount++;
      var params = Object.keys(t.params || {});
      var chip = sOn ? '' : '<span class="mcp-chip muted">server off</span>';

      html += '<div class="mcp-tool-item' + (active ? '' : ' is-off') + '">' +
        '<div class="mcp-tool-main">' +
          '<div class="mcp-tool-name">' + _mcpEscape(t.name) + chip + '</div>' +
          '<div class="mcp-tool-desc">' + _mcpEscape(t.description || '') + '</div>' +
          (params.length
            ? '<div class="mcp-tool-params">' + params.map(function (p) {
                return '<span class="mcp-param">' + _mcpEscape(p) + '</span>';
              }).join('') + '</div>'
            : '') +
        '</div>' +
        '<div class="mcp-toggle small ' + (own ? 'on' : '') + '" onclick="mcpToggleTool(\'' + t.name + '\')">' +
          '<div class="mcp-toggle-thumb"></div>' +
        '</div>' +
      '</div>';
    });
  });

  box.innerHTML = html || _mcpEmpty('mcp-external', 'No tools registered.');

  var hint = document.getElementById('mcpToolHint');
  if (hint) hint.textContent = enabledCount + ' / ' + MCP_TOOLS.length + ' active';
}

function mcpToggleTool(name) {
  if (!state.mcp || typeof state.mcp !== 'object') state.mcp = {};
  if (!state.mcp.toolsEnabled || typeof state.mcp.toolsEnabled !== 'object') state.mcp.toolsEnabled = {};
  var cur = mcpIsToolEnabled(name);
  state.mcp.toolsEnabled[name] = !cur;
  try { saveState(); } catch (e) {}
  _renderMcpTools();
  _renderMcpStatus();
  mcpToast(name + (!cur ? ' enabled' : ' disabled'));
}

/* ── Per-character permission ────────────────────────────────── */
function _renderMcpCharPerms() {
  var box = document.getElementById('mcpCharPermList');
  if (!box) return;
  var chars = (state.characters || []).slice();
  if (!chars.length) {
    box.innerHTML = _mcpEmpty('person', T('mcpNoCharacters'));
    var hEmpty = document.getElementById('mcpPermHint');
    if (hEmpty) hEmpty.textContent = '';
    return;
  }

  var allowed = 0;
  var html = chars.map(function (ch) {
    var cfg = (typeof getCharConfig === 'function') ? getCharConfig(ch.id) : null;
    var on = !(cfg && cfg.mcpEnabled === false);
    if (on) allowed++;
    var nm = (typeof getCharDisplayName === 'function')
      ? getCharDisplayName(ch)
      : (ch.name || 'Character');
    return '<div class="mcp-perm-row">' +
      '<div class="mcp-perm-avatar">' + _mcpAvatarHtml(ch) + '</div>' +
      '<div class="mcp-perm-main">' +
        '<div class="mcp-perm-name">' + _mcpEscape(nm) + '</div>' +
        '<div class="mcp-perm-sub">' + (on ? T('mcpCompanionToolsOn') : T('mcpChatOnly')) + '</div>' +
      '</div>' +
      '<div class="mcp-toggle small ' + (on ? 'on' : '') + '" onclick="mcpToggleCharPerm(\'' + ch.id + '\')">' +
        '<div class="mcp-toggle-thumb"></div>' +
      '</div>' +
    '</div>';
  }).join('');

  box.innerHTML = html;

  var hint = document.getElementById('mcpPermHint');
  if (hint) hint.textContent = allowed + ' / ' + chars.length + ' allowed';
}

function mcpToggleCharPerm(charId) {
  if (typeof getCharConfig !== 'function') return;
  var cfg = getCharConfig(charId);
  cfg.mcpEnabled = (cfg.mcpEnabled === false);
  try {
    if (typeof saveCharConfig === 'function') saveCharConfig();
    else saveState();
  } catch (e) {}
  _renderMcpCharPerms();
  _renderMcpStatus();
  mcpToast(cfg.mcpEnabled ? T('mcpCharToolsAllowed') : T('mcpCharToolsDenied'));
}

/* ── Scheduled greetings ─────────────────────────────────────── */
function _renderMcpReminders() {
  var box = document.getElementById('mcpReminderList');
  if (!box) return;
  var list = (state.mcp && state.mcp.reminders) ? state.mcp.reminders : [];
  var pending = list.filter(function (r) { return !r.fired; })
    .sort(function (a, b) { return a.at - b.at; });

  var hint = document.getElementById('mcpReminderHint');
  if (hint) hint.textContent = pending.length ? (pending.length + ' pending') : '';

  if (!pending.length) {
    box.innerHTML = _mcpEmpty('clock', T('mcpNoScheduledGreetings'));
    return;
  }

  box.innerHTML = pending.map(function (r) {
    var nm = (typeof mcpCharLabel === 'function') ? mcpCharLabel(r.charId) : T('character');
    var when = new Date(r.at);
    var hh = String(when.getHours()).padStart(2, '0');
    var mm = String(when.getMinutes()).padStart(2, '0');
    var md = (when.getMonth() + 1) + '/' + when.getDate();
    var soon = (r.at - Date.now()) < 60 * 60 * 1000;
    return '<div class="mcp-reminder-item">' +
      '<div class="mcp-reminder-main">' +
        '<div class="mcp-reminder-time">' +
          '<span class="mcp-reminder-badge' + (soon ? ' soon' : '') + '">' + _mcpInTime(r.at) + '</span>' +
          md + ' ' + hh + ':' + mm + ' · ' + _mcpEscape(nm) +
        '</div>' +
        '<div class="mcp-reminder-text">' + _mcpEscape(String(r.content || '').slice(0, 60)) + '</div>' +
      '</div>' +
      '<button class="mcp-mini-btn" onclick="mcpRemoveReminder(\'' + r.id + '\')">Cancel</button>' +
    '</div>';
  }).join('');
}

function mcpRemoveReminder(id) {
  try { mcpCancelReminder(id); } catch (e) {}
  _renderMcpReminders();
  _renderMcpStatus();
  mcpToast(T('mcpReminderCancelled'));
}

/* ── Tool call log ───────────────────────────────────────────── */
function _mcpArgSummary(args) {
  if (!args || typeof args !== 'object') return '';
  return Object.keys(args).map(function (k) {
    var v = args[k];
    if (v == null || v === '') return '';
    var s = String(v);
    if (s.length > 24) s = s.slice(0, 24) + '…';
    return k + ': ' + s;
  }).filter(Boolean).slice(0, 3).join(' · ');
}

function mcpRenderLog() {
  var box = document.getElementById('mcpToolLogList');
  if (!box) return;
  var log = (state.mcp && state.mcp.toolLog) ? state.mcp.toolLog : [];
  if (!log.length) {
    box.innerHTML = _mcpEmpty('pulse', T('mcpNoToolCalls'));
    return;
  }

  var recent = log.slice(-15).reverse();
  box.innerHTML = recent.map(function (e) {
    var charName = '';
    if (e.charId) {
      try {
        charName = (typeof mcpCharLabel === 'function') ? mcpCharLabel(e.charId) : '';
      } catch (err) {}
    }
    var argsTxt = _mcpArgSummary(e.args);
    var resTxt = String(e.result || '');
    var sub = argsTxt;
    if (resTxt) sub = (sub ? sub + ' → ' : '') + resTxt;

    return '<div class="mcp-log-item' + (e.ok ? '' : ' err') + '">' +
      '<span class="mcp-log-dot ' + (e.ok ? 'ok' : 'err') + '"></span>' +
      '<div class="mcp-log-main">' +
        '<div class="mcp-log-line">' +
          '<span class="mcp-log-name">' + _mcpEscape(e.name || '') + '</span>' +
          (charName ? '<span class="mcp-log-char">' + _mcpEscape(charName) + '</span>' : '') +
          '<span class="mcp-log-time">' + _mcpRelTime(e.ts) + '</span>' +
        '</div>' +
        (sub ? '<div class="mcp-log-sub">' + _mcpEscape(sub) + '</div>' : '') +
      '</div>' +
    '</div>';
  }).join('');
}

function mcpClearLog() {
  if (!state.mcp || typeof state.mcp !== 'object') state.mcp = {};
  state.mcp.toolLog = [];
  try { saveState(); } catch (e) {}
  mcpRenderLog();
  mcpToast(T('mcpToolLogCleared'));
}

/* ── Notifications ───────────────────────────────────────────── */
function mcpRequestNotify() {
  try {
    if (typeof Notification === 'undefined') { mcpToast(T('mcpDom4a8d9a')); return; }
    if (Notification.permission === 'granted') { mcpToast(T('mcpNotificationsEnabled')); _renderMcpNotifyState(); return; }
    if (Notification.permission === 'denied') { mcpToast(T('mcpNotificationsBlocked')); _renderMcpNotifyState(); return; }
    Notification.requestPermission().then(function (p) {
      mcpToast(p === 'granted' ? T('mcpNotificationsEnabled') : T('mcpNotificationsOff'));
      _renderMcpNotifyState();
    }).catch(function () { mcpToast(T('mcpNotificationFailed')); });
  } catch (e) {
    mcpToast(T('mcpNotificationFailed'));
  }
}

/* ── Add Server（Phase 4 才會真的連線） ──────────────────────── */
function mcpAddServer() {
  mcpToast(T('mcpRemoteBridgeSoon'));
}

/* ── Toast ───────────────────────────────────────────────────── */
function mcpToast(msg) {
  var toast = document.getElementById('mcpToast');
  if (!toast) {
    try { if (typeof showToast === 'function') showToast(msg); } catch (e) {}
    return;
  }
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(mcpToast._t);
  mcpToast._t = setTimeout(function () { toast.classList.remove('show'); }, 2000);
}

/* ── Helper ──────────────────────────────────────────────────── */
function _mcpEscape(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

window.initMcp = initMcp;
window.mcpRenderAll = mcpRenderAll;
window.mcpRenderLog = mcpRenderLog;
window.mcpToggle = mcpToggle;
window.mcpToggleMaster = mcpToggleMaster;
window.mcpToggleTool = mcpToggleTool;
window.mcpToggleCharPerm = mcpToggleCharPerm;
window.mcpRemoveReminder = mcpRemoveReminder;
window.mcpRequestNotify = mcpRequestNotify;
window.mcpAddServer = mcpAddServer;
window.mcpClearLog = mcpClearLog;
window.mcpToast = mcpToast;



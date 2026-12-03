// ========== 18-chat-config.js ==========
// 依賴：02-state.js, 04-i18n.js, 17-memory.js

let cfgMemTypeFilter = 'all';

function getCharConfig(cid) {
  if (!state.charConfig) state.charConfig = {};
  if (!state.charConfig[cid]) state.charConfig[cid] = {
    autoMemory: false,
    memoryInterval: 20,
    contextCount: 50,
    consolidateInterval: 5,
    lastSummaryMsgCount: 0,
    lastConsolidateCount: 0
  };
  const cfg = state.charConfig[cid];
  // 已有字段兼容
  if (cfg.consolidateInterval === undefined) cfg.consolidateInterval = 5;
  if (cfg.lastConsolidateCount === undefined) cfg.lastConsolidateCount = 0;

  // ★ 聊天设置新增字段默认值 ★
  if (cfg.replyMin === undefined) cfg.replyMin = 1;
  if (cfg.replyMax === undefined) cfg.replyMax = 3;
  if (cfg.timeAwareness === undefined) cfg.timeAwareness = false;
  if (cfg.charRecall === undefined) cfg.charRecall = false;
  if (cfg.autoMoments === undefined) cfg.autoMoments = false;
  if (cfg.momentsInterval === undefined) cfg.momentsInterval = 6;
  if (cfg.translation === undefined) cfg.translation = false;
  if (cfg.autoMessage === undefined) cfg.autoMessage = false;
  if (cfg.autoMessageInterval === undefined) cfg.autoMessageInterval = 10;
  // ★ 場景 C：AI 主動發起 Together（察覺低落 / 久沒回覆時發邀請卡片）
  if (cfg.aiTogetherInvite === undefined) cfg.aiTogetherInvite = false;
  if (cfg.useStickers === undefined) cfg.useStickers = false;
  if (cfg.forceControl === undefined) cfg.forceControl = false;
    if (cfg.topPriority === undefined) cfg.topPriority = false;
    // ★★★ CoT 思维链 ★★★
  if (cfg.enableCoT === undefined) cfg.enableCoT = false;
  if (cfg.cotLang === undefined) cfg.cotLang = 'zh';
  if (cfg.cotPrompt === undefined) cfg.cotPrompt = '';


    // ★★★ 新增：回复语言 ★★★
  if (cfg.chatLang === undefined) cfg.chatLang = 'zh-CN';

  // ★★★ 新增：日程感知 ★★★
  if (cfg.scheduleAware === undefined) cfg.scheduleAware = false;
    // ★★★ 新增：记忆挂载条数 ★★★
  if (cfg.stmLoadCount === undefined) cfg.stmLoadCount = 5;   // 0 / 数字 / 'all'
  if (cfg.ltmLoadCount === undefined) cfg.ltmLoadCount = 3;

  // ★ MCP 陪伴工具：此角色是否允許 AI 調用工具
  if (cfg.mcpEnabled === undefined) cfg.mcpEnabled = true;

  return cfg;
}

function saveCharConfig() { saveState(); }

// ========== 群聊專屬設定 ==========
// 每條群聊（state.groups 中 isGroup === true）各自一份；與逐角色的 charConfig 分開，
// 避免以 groupId 當 charId 去污染 state.charConfig。
function getGroupConfig(groupId) {
  if (!groupId) return {
    mountMemories: false, memoryCount: 50, replyMode: 'all', contextCount: 50
  };
  if (!state.groupConfig || typeof state.groupConfig !== 'object') state.groupConfig = {};
  if (!state.groupConfig[groupId] || typeof state.groupConfig[groupId] !== 'object') {
    state.groupConfig[groupId] = {};
  }
  var g = state.groupConfig[groupId];
  if (g.mountMemories === undefined) g.mountMemories = false;
  if (g.memoryCount === undefined) g.memoryCount = 50;
  if (g.replyMode === undefined) g.replyMode = 'all';
  if (g.contextCount === undefined) g.contextCount = 50;
  return g;
}

function openChatConfig() {
  if (!state.currentCharId) return;
  const cfg = getCharConfig(state.currentCharId);
  document.getElementById('cfgAutoMemToggle').classList.toggle('on', !!cfg.autoMemory);
  document.getElementById('cfgMemInterval').value = cfg.memoryInterval || 20;
  document.getElementById('cfgMemIntervalVal').textContent = cfg.memoryInterval || 20;
  document.getElementById('cfgContextCount').value = cfg.contextCount || 50;
  document.getElementById('cfgContextCountVal').textContent = cfg.contextCount || 50;
  document.getElementById('cfgConsolidateInterval').value = cfg.consolidateInterval || 5;
  document.getElementById('cfgConsolidateIntervalVal').textContent = cfg.consolidateInterval || 5;
    // ★ 记忆挂载条数
  var stmEl = document.getElementById('cfgStmLoadCount');
  if (stmEl) stmEl.value = String(cfg.stmLoadCount);
  var ltmEl = document.getElementById('cfgLtmLoadCount');
  if (ltmEl) ltmEl.value = String(cfg.ltmLoadCount);
  cfgMemTypeFilter = 'all';
  document.querySelectorAll('#cfgMemTypeTabs .cfg-mem-type-tab').forEach(t =>
    t.classList.toggle('active', t.dataset.memtype === 'all')
  );
  renderCfgCharMemories();
}

function toggleCfgAutoMem() {
  const cfg = getCharConfig(state.currentCharId);
  cfg.autoMemory = !cfg.autoMemory;
  document.getElementById('cfgAutoMemToggle').classList.toggle('on', cfg.autoMemory);
  saveCharConfig();
}

function updateCfgMemInterval(v) {
  const cfg = getCharConfig(state.currentCharId);
  cfg.memoryInterval = parseInt(v) || 20;
  document.getElementById('cfgMemIntervalVal').textContent = v;
  saveCharConfig();
}

function updateCfgContextCount(v) {
  const cfg = getCharConfig(state.currentCharId);
  cfg.contextCount = parseInt(v) || 50;
  document.getElementById('cfgContextCountVal').textContent = v;
  saveCharConfig();
}

function updateCfgConsolidateInterval(v) {
  const cfg = getCharConfig(state.currentCharId);
  cfg.consolidateInterval = parseInt(v) || 5;
  document.getElementById('cfgConsolidateIntervalVal').textContent = v;
  saveCharConfig();
}

function setCfgMemTypeFilter(type, el) {
  cfgMemTypeFilter = type;
  document.querySelectorAll('#cfgMemTypeTabs .cfg-mem-type-tab').forEach(t => t.classList.remove('active'));
  el.classList.add('active');
  renderCfgCharMemories();
}

// ★★★ 记忆挂载条数保存 ★★★
function updateCfgStmLoad(v) {
  if (!state.currentCharId) return;
  var cfg = getCharConfig(state.currentCharId);
  cfg.stmLoadCount = (v === 'all') ? 'all' : parseInt(v, 10);
  saveCharConfig();
  console.log('[Memory Load] STM →', cfg.stmLoadCount);
}

function updateCfgLtmLoad(v) {
  if (!state.currentCharId) return;
  var cfg = getCharConfig(state.currentCharId);
  cfg.ltmLoadCount = (v === 'all') ? 'all' : parseInt(v, 10);
  saveCharConfig();
  console.log('[Memory Load] LTM →', cfg.ltmLoadCount);
}
window.updateCfgStmLoad = updateCfgStmLoad;
window.updateCfgLtmLoad = updateCfgLtmLoad;

function renderCfgCharMemories() {
  const el = document.getElementById('cfgCharMemList');
  const mems = getCharMemoriesByType(state.currentCharId, cfgMemTypeFilter);
  if (!mems.length) {
    el.innerHTML = `<div style="text-align:center;padding:24px;color:#8e8e93;font-size:14px">${T('noCharMemories')}</div>`;
    return;
  }
  el.innerHTML = '<div class="config-mem-list">' + mems.map(m => {
    const typeClass = m.memType === 'ltm' ? 'mem-type-ltm' : (m.memType === 'stm' ? 'mem-type-stm' : 'mem-type-manual');
    const typeLabel = m.memType === 'ltm' ? T('ltmLabel') : (m.memType === 'stm' ? T('stmLabel') : 'Manual');
    return `<div class="config-mem-item" onclick="editMemory('${m.id}')">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
        <div class="cmi-title" style="flex:1">${esc(m.title || 'Untitled')}</div>
        <span class="${typeClass}">${typeLabel}</span>
      </div>
      <div class="cmi-text">${esc(m.content || '')}</div>
      <div class="cmi-date">${fmtMemDate(m.date)}</div>
    </div>`;
  }).join('') + '</div>';
}

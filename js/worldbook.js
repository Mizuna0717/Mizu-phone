// ========== 14-worldbook.js ==========
// 依賴：02-state.js, 03-utils.js, 04-i18n.js, 05-ui.js

// ── 批次選取狀態（列表多選/批次刪除）──
var _wbSel = { mode: false, ids: new Set() };

// ── 條目位置下拉選項 ──
var _WB_POS_OPTS = [
  { v: '',        k: 'wbFollowBook' },
  { v: 'inline',  k: 'wbInline' },
  { v: 'top',     k: 'wbTop' },
  { v: 'bottom',  k: 'wbBottom' },
  { v: 'history', k: 'wbHistory' }
];

// ── 小工具 ──
function _wbSetSelect(id, val) { var el = document.getElementById(id); if (el) el.value = val; }
function _wbGetSelect(id) { var el = document.getElementById(id); return el ? el.value : ''; }
function _wbSetInput(id, val) { var el = document.getElementById(id); if (el) el.value = val; }
function _wbGetInput(id) { var el = document.getElementById(id); return el ? el.value : ''; }

// ── 世界書列表（一般 / 多選模式）──
function renderWbList() {
  const body = document.getElementById('wbListBody');
  if (!body) return;
  var _selBtn = document.getElementById('wbSelectBtn');
  if (_selBtn) _selBtn.textContent = _wbSel.mode ? T('done') : T('wbSelect');
  if (!state.worldbooks.length) {
    _wbSel.mode = false;
    _wbSel.ids.clear();
    body.innerHTML = `<div class="empty-state"><svg viewBox="0 0 48 48"><path d="M8 6h12a4 4 0 014 4v28s-3-4-10-4H8V6z"/><path d="M40 6H28a4 4 0 00-4 4v28s3-4 10-4h6V6z"/></svg><p>${T('noWorldbooks')}<br>${T('tapCreateWb')}</p></div>`;
    return;
  }
  const g = {};
  state.worldbooks.forEach(wb => { const k = wb.group || '—'; if (!g[k]) g[k] = []; g[k].push(wb); });
  let h = '';
  Object.keys(g).sort().forEach(k => {
    h += `<div class="section-header">${esc(k)}</div><div class="list-group">`;
    g[k].forEach(wb => {
      const entryCount = (wb.entries || []).length;
      const sub = (wb.content || '').slice(0, 40) || (entryCount ? `${T('entries')} ${entryCount}` : '');
      const checked = _wbSel.ids.has(wb.id);
      if (_wbSel.mode) {
        h += `<div class="list-item wb-select-item" onclick="toggleWbSelect('${wb.id}')">`
          + `<span class="wb-check${checked ? ' checked' : ''}"><svg viewBox="0 0 14 14"><path d="M2 7l4 4 6-7" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`
          + `<div class="li-info"><div class="li-title">${esc(wb.name)}</div><div class="li-sub">${esc(sub)}</div></div>`
          + `<span class="tag ${wb.isGlobal ? 'global' : 'local'}">${wb.isGlobal ? T('global') : T('local')}</span></div>`;
      } else {
        h += `<div class="list-item" onclick="editWb('${wb.id}')"><div class="li-info"><div class="li-title">${esc(wb.name)}</div><div class="li-sub">${esc(sub)}</div></div><span class="tag ${wb.isGlobal ? 'global' : 'local'}">${wb.isGlobal ? T('global') : T('local')}</span><span class="li-arrow">›</span></div>`;
      }
    });
    h += '</div>';
  });
  if (_wbSel.mode) {
    h += '<div class="wb-batch-bar">'
      + `<button class="wb-batch-cancel" onclick="exitWbSelect()">${T('cancel')}</button>`
      + `<button class="wb-batch-move" onclick="moveSelectedToGroup()">${T('wbMoveToGroup')}</button>`
      + `<button class="wb-batch-del" onclick="deleteSelectedWbs()">${T('wbDeleteSelected')} (${_wbSel.ids.size})</button>`
      + '</div>';
    h += '<div style="height:80px"></div>';
  } else {
    h += '<div style="height:60px"></div>';
  }
  body.innerHTML = h;
}

// ── 多選模式 ──
function toggleWbSelectMode() {
  _wbSel.mode = !_wbSel.mode;
  _wbSel.ids.clear();
  var btn = document.getElementById('wbSelectBtn');
  if (btn) btn.textContent = _wbSel.mode ? T('done') : T('wbSelect');
  renderWbList();
}

function toggleWbSelect(id) {
  if (_wbSel.ids.has(id)) _wbSel.ids.delete(id);
  else _wbSel.ids.add(id);
  renderWbList();
}

function exitWbSelect() {
  _wbSel.mode = false;
  _wbSel.ids.clear();
  var btn = document.getElementById('wbSelectBtn');
  if (btn) btn.textContent = T('wbSelect');
  renderWbList();
}

// ── 批次搬分組 ──
function moveSelectedToGroup() {
  if (!_wbSel.ids.size) return;
  var grp = (typeof prompt === 'function') ? prompt(T('wbMoveToGroupPh')) : null;
  if (grp == null) return;
  grp = String(grp).trim();
  state.worldbooks.forEach(function(wb) {
    if (_wbSel.ids.has(wb.id)) wb.group = grp;
  });
  saveState();
  exitWbSelect();
  showToast(T('wbSaved'));
}

function deleteSelectedWbs() {
  if (!_wbSel.ids.size) return;
  if (typeof confirm === 'function' && !confirm(T('wbDeleteSelectedConfirm'))) return;
  var widSet = new Set(_wbSel.ids);
  var bindingBackup = {};
  state.characters.forEach(function(ch) {
    if (ch.worldbookIds) bindingBackup[ch.id] = ch.worldbookIds.slice();
  });
  var removed = [];
  state.worldbooks = state.worldbooks.filter(function(wb) {
    if (widSet.has(wb.id)) { removed.push(JSON.parse(JSON.stringify(wb))); return false; }
    return true;
  });
  state.characters.forEach(function(ch) {
    if (ch.worldbookIds) ch.worldbookIds = ch.worldbookIds.filter(function(id) { return !widSet.has(id); });
  });
  saveState();
  exitWbSelect();
  showSnackbar(T('deleted'), function() {
    removed.forEach(function(wb) { state.worldbooks.push(wb); });
    state.characters.forEach(function(ch) {
      if (bindingBackup[ch.id]) ch.worldbookIds = bindingBackup[ch.id];
    });
    saveState();
    renderWbList();
  });
}

// ── 編輯世界書 ──
function editWb(id) {
  state.editingWbId = id;
  const wb = id ? state.worldbooks.find(w => w.id === id) : null;
  document.getElementById('wbEditTitle').textContent = wb ? T('editWb') : T('newWb');
  document.getElementById('wbName').value = wb ? wb.name : '';
  document.getElementById('wbGroup').value = wb ? (wb.group || '') : '';
  document.getElementById('wbContentArea').value = wb ? (wb.content || '') : '';
  document.getElementById('deleteWbBtn').style.display = wb ? 'block' : 'none';
  tmp.wbGlobal = wb ? wb.isGlobal : false;
  tmp.wbEntries = wb ? JSON.parse(JSON.stringify(wb.entries || [])) : [];
  tmp.wbPosition = wb ? (wb.injectPosition || 'inline') : 'inline';
  tmp.wbDepth = wb ? (wb.depth || 0) : 0;
  tmp.wbTriggerScope = wb ? (wb.triggerScope || 'context') : 'context';
  tmp.wbTrigger = wb ? (wb.trigger || 'always') : 'always';
  tmp.wbKeywords = wb && Array.isArray(wb.keywords) ? wb.keywords.join(', ') : '';
  document.getElementById('wbGlobalToggle').classList.toggle('on', tmp.wbGlobal);
  _wbSetSelect('wbInjectPosition', tmp.wbPosition);
  _wbSetInput('wbDepth', tmp.wbDepth);
  _wbSetSelect('wbTriggerScope', tmp.wbTriggerScope);
  _wbSetSelect('wbTrigger', tmp.wbTrigger);
  _wbSetInput('wbKeywords', tmp.wbKeywords);
  toggleWbTrigger(true);
  // ★ 說明文字位置：新建放在保存下方；編輯放在刪除下方
  var _helpNew = document.getElementById('wbHelpNew');
  var _helpEdit = document.getElementById('wbHelpEdit');
  if (_helpNew) _helpNew.style.display = wb ? 'none' : 'block';
  if (_helpEdit) _helpEdit.style.display = wb ? 'block' : 'none';
  renderWbEntries();
  nav('screen-wb-edit');
}

// ★ 整本書觸發模式聯動：常駐 → 隱藏整本關鍵詞輸入框
function toggleWbTrigger(noFocus) {
  var sel = document.getElementById('wbTrigger');
  var row = document.getElementById('wbBookKwRow');
  var isKw = !!sel && sel.value === 'keyword';
  tmp.wbTrigger = isKw ? 'keyword' : 'always';
  if (row) row.style.display = isKw ? 'flex' : 'none';
  if (isKw && !noFocus) {
    var inp = document.getElementById('wbKeywords');
    if (inp && typeof inp.focus === 'function') inp.focus();
  }
}

function toggleWbGlobal() {
  tmp.wbGlobal = !tmp.wbGlobal;
  document.getElementById('wbGlobalToggle').classList.toggle('on', tmp.wbGlobal);
}

// ── 條目編輯器（input / textarea，保留換行；不整批重繪）──
function renderWbEntries() {
  const b = document.getElementById('wbEntriesBody');
  if (!b) return;
  if (!tmp.wbEntries.length) {
    b.innerHTML = `<div style="text-align:center;color:#8e8e93;padding:16px;font-size:14px">${T('noEntries')}</div>`;
    return;
  }
  let h = '<div class="wb-entry-list">';
  tmp.wbEntries.forEach((e, i) => {
    const kwStr = ((Array.isArray(e.keywords) && e.keywords.length) ? e.keywords : (e.keyword ? [e.keyword] : [])).join(', ');
    const trigger = e.trigger === 'keyword' ? 'keyword' : 'always';
    const pos = (e.position || '');
    const depth = (typeof e.depth === 'number' ? e.depth : '');
    h += '<div class="wb-entry-card">';
    h += '<div class="wb-entry-head">'
      + `<span class="wb-entry-idx">${i + 1}</span>`
      + `<button class="wb-entry-mini" onclick="moveWbEntry(${i},-1)" title="${escAttr(T('wbMoveUp'))}">↑</button>`
      + `<button class="wb-entry-mini" onclick="moveWbEntry(${i},1)" title="${escAttr(T('wbMoveDown'))}">↓</button>`
      + `<button class="wb-entry-mini" onclick="dupWbEntry(${i})" title="${escAttr(T('wbDuplicate'))}">⧉</button>`
      + `<button class="wb-entry-mini danger" onclick="rmWbEntry(${i})" title="${escAttr(T('delete'))}">✕</button>`
      + '</div>';
    // 觸發模式（常駐 / 關鍵詞觸發）
    h += `<div class="wb-entry-trigger-row">
      <select class="wb-entry-sel wb-entry-trigger" onchange="wbEntryField(${i},'trigger',this.value)">
        <option value="always"${trigger === 'always' ? ' selected' : ''}>${T('wbTriggerAlways')}</option>
        <option value="keyword"${trigger === 'keyword' ? ' selected' : ''}>${T('wbTriggerKeyword')}</option>
      </select>
    </div>`;
    // 關鍵詞（僅「關鍵詞觸發」時顯示）
    h += `<div class="wb-entry-kw-wrap" id="wbKwWrap_${i}"${trigger === 'keyword' ? '' : ' style="display:none"'}>`;
    h += `<input class="wb-entry-kw" placeholder="${escAttr(T('wbKeywordsPh'))}" value="${escAttr(kwStr)}" oninput="wbEntryField(${i},'keywords',this.value)">`;
    h += '</div>';
    // 內容
    h += `<textarea class="wb-entry-content" placeholder="${escAttr(T('wbContentPh'))}" oninput="wbEntryField(${i},'content',this.value)">${esc(e.content || '')}</textarea>`;
    // 位置 / 深度
    h += '<div class="wb-entry-opts">';
    h += `<select class="wb-entry-sel" onchange="wbEntryField(${i},'position',this.value)">`;
    _WB_POS_OPTS.forEach(o => {
      h += `<option value="${o.v}"${pos === o.v ? ' selected' : ''}>${T(o.k)}</option>`;
    });
    h += '</select>';
    h += `<input class="wb-entry-depth" type="number" min="0" placeholder="${escAttr(T('wbDepthPh'))}" value="${depth === '' ? '' : depth}" oninput="wbEntryField(${i},'depth',this.value)">`;
    h += '</div></div>';
  });
  b.innerHTML = h + '</div>';
}

// 就地更新單一條目（不重繪，保留焦點）
function wbEntryField(i, field, value) {
  const e = tmp.wbEntries[i];
  if (!e) return;
  if (field === 'keywords') {
    e.keywords = String(value || '').split(/[,，、;；]+/).map(function(s) { return s.trim(); }).filter(Boolean);
    e.keyword = e.keywords[0] || '';   // 兼容舊欄位 / 顯示
  } else if (field === 'depth') {
    const n = parseInt(value, 10);
    e.depth = isNaN(n) ? null : Math.max(0, n);
  } else if (field === 'position') {
    if (value) e.position = value;
    else delete e.position;
  } else if (field === 'trigger') {
    e.trigger = (value === 'keyword') ? 'keyword' : 'always';
    // ★ 常駐 → 隱藏關鍵詞框；關鍵詞觸發 → 顯示並聚焦
    var _wrap = document.getElementById('wbKwWrap_' + i);
    if (_wrap) {
      _wrap.style.display = (e.trigger === 'keyword') ? '' : 'none';
      if (e.trigger === 'keyword') {
        var _kwInput = _wrap.querySelector('.wb-entry-kw');
        if (_kwInput && typeof _kwInput.focus === 'function') _kwInput.focus();
      }
    }
  } else {
    e[field] = value || '';
  }
}

function addWbEntry() {
  tmp.wbEntries.push({ id: uid(), keyword: '', keywords: [], content: '', trigger: 'always' });
  renderWbEntries();
  showToast(T('entryAdded'));
  const b = document.getElementById('wbEntriesBody');
  if (b) {
    const last = b.querySelector('.wb-entry-card:last-child .wb-entry-content');
    if (last && typeof last.focus === 'function') last.focus();
  }
}

function moveWbEntry(i, dir) {
  const j = i + dir;
  if (j < 0 || j >= tmp.wbEntries.length) return;
  const t = tmp.wbEntries[i];
  tmp.wbEntries[i] = tmp.wbEntries[j];
  tmp.wbEntries[j] = t;
  renderWbEntries();
}

function dupWbEntry(i) {
  const src = tmp.wbEntries[i];
  if (!src) return;
  const copy = JSON.parse(JSON.stringify(src));
  copy.id = uid();
  tmp.wbEntries.splice(i + 1, 0, copy);
  renderWbEntries();
}

function rmWbEntry(i) {
  tmp.wbEntries.splice(i, 1);
  renderWbEntries();
}

// ── 儲存 ──
function saveWb() {
  const name = document.getElementById('wbName').value.trim();
  if (!name) { showToast(T('enterName')); return; }
  const group = document.getElementById('wbGroup').value.trim();
  const content = document.getElementById('wbContentArea').value;
  const injectPosition = _wbGetSelect('wbInjectPosition') || 'inline';
  let depth = parseInt(_wbGetInput('wbDepth'), 10);
  if (isNaN(depth) || depth < 0) depth = 0;
  const triggerScope = _wbGetSelect('wbTriggerScope') || 'context';
  const trigger = _wbGetSelect('wbTrigger') || 'always';
  const keywords = String(_wbGetInput('wbKeywords') || '')
    .split(/[,，、;；]+/).map(function(s) { return s.trim(); }).filter(Boolean);
  const entries = tmp.wbEntries;

  if (state.editingWbId) {
    const wb = state.worldbooks.find(w => w.id === state.editingWbId);
    if (wb) Object.assign(wb, { name, group, content, isGlobal: tmp.wbGlobal, entries, injectPosition, depth, triggerScope, trigger, keywords });
  } else {
    state.worldbooks.push({ id: uid(), name, group, content, isGlobal: tmp.wbGlobal, entries, injectPosition, depth, triggerScope, trigger, keywords });
  }
  saveState();
  showToast(T('wbSaved'));
  nav('screen-worldbook');
}

// ── 刪除（復原時一併還原角色綁定）──
function deleteWb() {
  if (!state.editingWbId) return;
  const wid = state.editingWbId;
  const bk = JSON.parse(JSON.stringify(state.worldbooks.find(w => w.id === wid)));
  const bindingBackup = {};
  state.characters.forEach(function(ch) {
    if (ch.worldbookIds && ch.worldbookIds.indexOf(wid) >= 0) bindingBackup[ch.id] = ch.worldbookIds.slice();
  });
  state.worldbooks = state.worldbooks.filter(w => w.id !== wid);
  state.characters.forEach(ch => {
    if (ch.worldbookIds) ch.worldbookIds = ch.worldbookIds.filter(id => id !== wid);
  });
  saveState();
  nav('screen-worldbook');
  showSnackbar(T('deleted'), () => {
    state.worldbooks.push(bk);
    state.characters.forEach(function(ch) {
      if (bindingBackup[ch.id]) ch.worldbookIds = bindingBackup[ch.id];
    });
    saveState();
    renderWbList();
  });
}

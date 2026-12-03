// ========== js/ao3.js ==========

// ========== AO3 公共上下文提取 ==========
// ★ Phase A：改為薄包裝，實際走 js/ao3-prompt.js 的統一上下文引擎
//   （角色人設 / 用戶面具 / 世界書 trigger·position·depth / 完整記憶）
function _buildAO3Context(charObj) {
    if (typeof ao3BuildContext === 'function') return ao3BuildContext(charObj);
    if (!charObj) return { persona: '', mask: '', maskName: T('moodUserFallback'), world: '', memory: '' };
    return {
        persona: charObj.systemPrompt || charObj.notes || '',
        mask: '',
        maskName: (state.userProfile && state.userProfile.name) || T('moodUserFallback'),
        world: '',
        memory: ''
    };
}

// 随机笔名和读者名池
// i18n-ignore-start
var AO3_RANDOM_AUTHORS = ['匿名太太', '深夜码字的鸽子', '不填坑的修勾', '嗑学家本家', '退堂鼓表演艺术家', '没有感情的打字机', '键盘起火'];
var AO3_RANDOM_READERS = ['吃粮大户', '半夜发疯', '催更机器', '匿名读者', '路过嗑一口', '尖叫鸡', '理智磕糖', '发疯中', '深夜看文'];
// i18n-ignore-end

// ---------- 1. Tab 切换与渲染 ----------
function switchAO3Tab(tabName) {
  var contents = document.querySelectorAll('.ao3-tab-content');
  contents.forEach(function(el) { el.classList.remove('active'); });
  var navItems = document.querySelectorAll('.ao3-tab-item');
  navItems.forEach(function(el) { el.classList.remove('active'); });
  
  var targetContent = document.getElementById('ao3-tab-' + tabName);
  if (targetContent) targetContent.classList.add('active');
  var targetNav = document.getElementById('ao3-nav-' + tabName);
  if (targetNav) targetNav.classList.add('active');
  
  if (tabName === 'explore') renderAO3Explore(); 
  if (tabName === 'library') renderAO3Library();
  if (tabName === 'zones') renderAO3Zones();
  if (tabName === 'profile') renderAO3Profile();
}
window.switchAO3Tab = switchAO3Tab;

// ---------- 2. 首页渲染 ----------
function renderAO3Explore() {
    var container = document.getElementById('ao3-tab-explore');
    if (!container) return;
    
    var listHtml = '';
    if (!state.fanfics || state.fanfics.length === 0) {
        listHtml = `<div class="ao3-empty-state">
            <svg viewBox="0 0 24 24"><path d="M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" stroke-linejoin="round"/></svg>
            <div class="ao3-empty-state-title">No stories yet</div>
            <div class="ao3-empty-state-sub">Tap + to generate your first fanfic</div>
        </div>`;
    } else {
        var recentFics = state.fanfics.slice(); 
        recentFics.forEach(function(fic) {
            var tagsHtml = (fic.tags || []).map(function(t) { return `<span>${esc(t)}</span>`; }).join('');
            var authorName = fic.authorName || T('ao3DefaultAuthorName');
            listHtml += `
                <div class="ao3-fic-card" onclick='openFicDetail(${JSON.stringify(fic.id)})'>
                    <div class="ao3-fic-title">${esc(fic.title)}</div>
                    <div class="ao3-fic-tags">${tagsHtml}</div>
                    <div class="ao3-fic-desc">${esc(fic.summary || T('ao3TapToView'))}</div>
                    <div class="ao3-fic-meta">
                        <span>${T('ao3AuthorLabel')}: ${esc(authorName)} | CP: ${esc(fic.cpName)}</span>
                        <div class="ao3-fic-stats">
                            <span><svg viewBox="0 0 24 24"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>${fic.likes || 0}</span>
                            <span><svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>${fic.comments || 0}</span>
                        </div>
                    </div>
                </div>
            `;
        });
    }
    
    container.innerHTML = `
        <div style="margin:0 16px 20px;padding:2px 2px 14px;border-bottom:1px solid #ececec">
            <div style="font-size:13px;color:#8e8e93;line-height:1.5">${T('ao3ExploreSubtitle')}</div>
        </div>
        <div style="display:flex;gap:8px;padding:0 16px 16px;overflow-x:auto">
            <div style="padding:6px 14px;background:#1d1d1f;color:#fff;border-radius:20px;font-size:13px;font-weight:500;white-space:nowrap;flex-shrink:0">${T('ao3All')}</div>
        </div>
        ${listHtml}
    `;
}
window.renderAO3Explore = renderAO3Explore;

// ---------- 3. 书架渲染 ----------
function renderAO3Library() {
  var container = document.getElementById('ao3-tab-library');
  if (!container) return;
  // ★ 書架＝我的作品（生成時勾選「發布為我」）
  var myFics = (state.fanfics || []).filter(function(f) { return f.isMine === true; });
  if (myFics.length === 0) {
    container.innerHTML = `
      <div class="ao3-empty-state">
        <svg viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" stroke-linejoin="round"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" stroke-linejoin="round"/></svg>
        <div class="ao3-empty-state-title">${T('ao3NoWorks')}</div>
        <div class="ao3-empty-state-sub">${T('ao3NoWorksHint')}</div>
      </div>
    `;
    return;
  }
  var html = '';
  myFics.forEach(function(fic) {
    var tagsHtml = (fic.tags || []).map(function(t) { return `<span>${esc(t)}</span>`; }).join('');
    var continueBtn = fic.status === 'ongoing' 
      ? `<div class="ao3-fic-continue-btn" onclick="event.stopPropagation(); openContinueModal('${fic.id}');"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></div>` 
      : '';
    var authorName = fic.authorName || T('ao3DefaultAuthorName');
    html += `
      <div class="ao3-fic-card" onclick='openFicDetail(${JSON.stringify(fic.id)})'>
        ${continueBtn}
        <div class="ao3-fic-title">${esc(fic.title)}</div>
        <div class="ao3-fic-tags">${tagsHtml}</div>
        <div class="ao3-fic-desc">${esc(fic.summary || T('ao3TapToView'))}</div>
        <div class="ao3-fic-meta">
          <span>${T('ao3AuthorLabel')}: ${esc(authorName)} | CP: ${esc(fic.cpName)}</span>
          <div class="ao3-fic-stats">
            <span><svg viewBox="0 0 24 24"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>${fic.likes || 0}</span>
            <span><svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>${fic.comments || 0}</span>
          </div>
        </div>
      </div>
    `;
  });
  container.innerHTML = html;
}
window.renderAO3Library = renderAO3Library;

// ---------- 4. 专区渲染 ----------
function renderAO3Zones() {
    var container = document.getElementById('ao3-tab-zones');
    if (!container) return;
    if (!state.fanfics || state.fanfics.length === 0) {
        container.innerHTML = `<div class="ao3-empty-state"><svg viewBox="0 0 24 24"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" stroke-linejoin="round"/><line x1="7" y1="7" x2="7.01" y2="7" stroke-width="3" stroke-linecap="round"/></svg><div class="ao3-empty-state-title">No Zones available</div><div class="ao3-empty-state-sub">Character and CP zones will be here</div></div>`;
        return;
    }
    var cpMap = {};
    state.fanfics.forEach(function(fic) {
        if (!cpMap[fic.cpName]) cpMap[fic.cpName] = { name: fic.cpName, count: 0, likes: 0 };
        cpMap[fic.cpName].count++;
        cpMap[fic.cpName].likes += (fic.likes || 0);
    });
    var html = '<div style="padding: 16px 16px 8px;"><div class="detail-section-title">' + T('ao3Html172af7') + '</div></div>';
    Object.values(cpMap).forEach(function(cp) {
        html += `
            <div class="ao3-zone-card" data-cpname="${escAttr(cp.name)}" onclick="openZoneDetail(this.dataset.cpname)">
                <div class="ao3-zone-icon">
                    <svg viewBox="0 0 24 24"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7" stroke-width="3" stroke-linecap="round"></line></svg>
                </div>
                <div class="ao3-zone-info">
                    <div class="ao3-zone-title">${esc(cp.name)}</div>
                    <div class="ao3-zone-sub">${Tf('ao3ZoneSub', { count: cp.count, likes: cp.likes })}</div>
                </div>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#c7c7cc" stroke-width="2" stroke-linecap="round"><path d="M9 18l6-6-6-6"/></svg>
            </div>
        `;
    });
    container.innerHTML = html;
}
window.renderAO3Zones = renderAO3Zones;

// ---------- 5. 个人主页渲染 ----------
function renderAO3Profile() {
    var userName = (state.userProfile && state.userProfile.name) ? state.userProfile.name : T('ao3DefaultCreator');
    var userAvatar = (state.userProfile && state.userProfile.avatar) ? state.userProfile.avatar : null;
    var userBio = (state.userProfile && state.userProfile.bio) ? state.userProfile.bio : T('ao3EditBioHint');

    document.getElementById('profileName').textContent = userName;
    document.getElementById('profileBio').textContent = userBio;
    
    if (userAvatar) {
        var img = document.getElementById('profileAvatarImg');
        img.src = userAvatar;
        img.style.display = 'block';
        document.getElementById('profileAvatarSvg').style.display = 'none';
    } else {
        document.getElementById('profileAvatarImg').style.display = 'none';
        document.getElementById('profileAvatarSvg').style.display = 'block';
    }

    var totalLikes = 0, totalWords = 0;
    // ★ 仅展示 isMine 为 true 的作品
    var fics = (state.fanfics || []).filter(function(f) { return f.isMine === true; });

    fics.forEach(function(fic) {
        totalLikes += (fic.likes || 0);
        (fic.chapters || []).forEach(function(c) { totalWords += (c.content || '').length; });
    });

    document.getElementById('profileStatLikes').textContent = totalLikes;
    document.getElementById('profileStatWorks').textContent = fics.length;
    document.getElementById('profileStatWords').textContent = totalWords;

    var listContainer = document.getElementById('profileFicList');
    if (fics.length === 0) {
        listContainer.innerHTML = `<div style="text-align:center;padding:40px 20px;color:#8e8e93;font-size:14px;">${T('ao3Htmlcdb507')}</div>`;
    } else {
        var html = '';
        fics.forEach(function(fic) {
            var tagsHtml = (fic.tags || []).map(function(t) { return `<span>${esc(t)}</span>`; }).join('');
            html += `
                <div class="ao3-fic-card" onclick='openFicDetail(${JSON.stringify(fic.id)})'>
                    <div class="ao3-fic-title">${esc(fic.title)}</div>
                    <div class="ao3-fic-tags">${tagsHtml}</div>
                    <div class="ao3-fic-desc">${esc(fic.summary || '')}</div>
                    <div class="ao3-fic-meta">
                        <span>${esc(fic.cpName)}</span>
                        <div class="ao3-fic-stats">
                            <span><svg viewBox="0 0 24 24"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>${fic.likes || 0}</span>
                        </div>
                    </div>
                </div>
            `;
        });
        listContainer.innerHTML = html;
    }
}
window.renderAO3Profile = renderAO3Profile;

// ---------- 6. 详情与阅读 ----------
var currentFicId = null;
var currentChapIndex = 0;

function openFicDetail(ficId) {
    var fic = state.fanfics.find(function(f) { return f.id === ficId; });
    if (!fic) { console.error('找不到文章', ficId); return; }
    
    currentFicId = ficId;
    window.currentFicId = ficId;

    var area = document.getElementById('ficDetailContent');
    var chaptersHtml = (fic.chapters || []).map(function(c, i) {
        return `<div class="chapter-item" onclick="openReader('${fic.id}', ${i})">
                    <div class="chapter-item-num">CH ${i + 1}</div>
                    <div class="chapter-item-title">${esc(c.title || 'Untitled')}</div>
                    <svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg>
                </div>`;
    }).join('');
    
    var tagsHtml = (fic.tags || []).map(function(t) { return `<span>${esc(t)}</span>`; }).join('');
    var authorName = fic.authorName || T('ao3DefaultAuthorName');

    var html = `
        <div class="detail-header-area">
            <div class="detail-title-new">${esc(fic.title)}</div>
            <div class="detail-author-new">by ${esc(authorName)} · CP: ${esc(fic.cpName)}</div>
            <div class="detail-tags-new">${tagsHtml}</div>
        </div>

        <div class="detail-section" style="margin-top: 0; padding-bottom: 40px;">
            <div class="detail-section-title">${T('ao3ChapterList')}</div>
            <div class="chapter-list">${chaptersHtml || '<div style="padding:20px;text-align:center;color:#8e8e93;">No chapters</div>'}</div>
        </div>
    `;
    area.innerHTML = html;
    nav('screen-fanfic-detail');
}
window.openFicDetail = openFicDetail;

function openReader(ficId, chapIndex) {
    var fic = state.fanfics.find(function(f) { return f.id === ficId; });
    if (!fic) return;
    currentFicId = ficId;
    currentChapIndex = chapIndex;
    fic.lastChap = chapIndex;   // ★ 記住上次讀到哪一章
    saveState();
    if (!fic.commentsData) fic.commentsData = [];
    if (!fic.paraCommentsData) fic.paraCommentsData = {};
    renderReader();
    nav('screen-fanfic-reader');
}
window.openReader = openReader;

function readerGoChapter(delta) {
    var fic = state.fanfics.find(function(f) { return f.id === currentFicId; });
    if (!fic || !fic.chapters) return;
    var next = currentChapIndex + delta;
    if (next < 0 || next >= fic.chapters.length) return;
    openReader(fic.id, next);
}
window.readerGoChapter = readerGoChapter;

function renderReader() {
    var fic = state.fanfics.find(function(f) { return f.id === currentFicId; });
    if (!fic) return;
    var chap = fic.chapters[currentChapIndex];
    if (!chap) return;

    // ★ 閱讀偏好：夜間模式 + 字體大小（尊重全域 theme.fontSize）
    var readerScreen = document.getElementById('screen-fanfic-reader');
    var prefs = state.ao3ReaderPrefs || {};
    if (readerScreen) readerScreen.classList.toggle('dark-mode', !!prefs.dark);
    var _fsKey = prefs.fontSize || (state.theme && state.theme.general && state.theme.general.fontSize) || 'medium';
    var _fsMap = { small: 15, medium: 16, large: 18, xlarge: 20 };
    var _fsPx = _fsMap[_fsKey] || 16;

    document.getElementById('readerTopSub').textContent = chap.title || ('Chapter ' + (currentChapIndex + 1));
    var authorName = fic.authorName || T('ao3DefaultAuthorName');
    var tagsHtml = (fic.tags || []).map(function(t) { return `<span>#${esc(t)}</span>`; }).join('');
    var area = document.getElementById('readerContentArea');
    
    var paragraphs = (chap.content || '').split(/\n+/).filter(function(p) { return p.trim() !== ''; });
    var textHtml = paragraphs.map(function(p, i) {
        return `<span class="reader-text">${esc(p)}<span class="reader-para-comment-btn" onclick="openParaComments(${i})"><svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg></span></span>\n\n`;
    }).join('');

    var userAvatar = (state.userProfile && state.userProfile.avatar) ? state.userProfile.avatar : null;
    var inputAvatarHtml = userAvatar ? `<img src="${escAttr(userAvatar)}">` : `<svg viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`;
    var inputRowHtml = `
        <div class="comment-input-row">
            <div class="comment-avatar">${inputAvatarHtml}</div>
            <input type="text" id="userCommentInput" placeholder="${T('ao3CommentPlaceholder')}" onkeydown="if(event.key==='Enter') submitUserComment()">
        </div>
    `;

    var commentsHtml = '';
    if (!fic.commentsData || fic.commentsData.length === 0) {
        commentsHtml = `<div style="text-align:center;padding:20px;color:#8e8e93;font-size:13px;">${T('ao3Html39324a')}</div>`;
    } else {
        commentsHtml = fic.commentsData.map(function(c) {
            var repliesHtml = '';
            if (c.replies && c.replies.length > 0) {
                repliesHtml = `<div class="comment-replies">` + c.replies.map(function(r) {
                    return `
                        <div class="comment-item reply-item">
                            <div class="comment-avatar" style="width:24px;height:24px;"><svg viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></div>
                            <div class="comment-content-wrap">
                                <div class="comment-header"><span class="comment-name">${esc(r.user)}</span></div>
                                <div class="comment-text">${esc(r.content)}</div>
                            </div>
                        </div>
                    `;
                }).join('') + `</div>`;
            }
            return `
                <div class="comment-item">
                    <div class="comment-avatar"><svg viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></div>
                    <div class="comment-content-wrap">
                        <div class="comment-header"><span class="comment-name">${esc(c.user)}</span><span class="comment-time">${esc(c.time)}</span></div>
                        <div class="comment-text">${esc(c.content)}</div>
                        ${repliesHtml}
                    </div>
                    <div class="comment-like-right ${c.liked ? 'liked' : ''}" onclick="toggleCommentLike('${c.id}')">
                        <svg viewBox="0 0 24 24"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>
                        <span>${c.likes || 0}</span>
                    </div>
                </div>
            `;
        }).join('');
    }
    
    var html = `
        <div class="reader-card">
            <div class="reader-header">
                <div class="reader-avatar"><svg viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></div>
                <div class="reader-author-info">
                    <div class="reader-author-name">${esc(authorName)}</div>
                    <div class="reader-author-handle">@${esc(fic.cpName)} · ${T('ao3JustNow')}</div>
                </div>
            </div>
            <div class="reader-post-content">
                <div class="reader-title">${esc(fic.title)}</div>
                <div class="reader-tags">${tagsHtml}</div>
            </div>
            <div class="reader-body">
                <div class="reader-chapter-title">${chap.title || (T('ao3Chapter') + ' ' + (currentChapIndex + 1))}</div>
                <div class="reader-text-container" style="font-size:${_fsPx}px">${textHtml}</div>
            </div>
        </div>
        <div class="reader-chapter-nav">
            <button class="reader-chap-btn" onclick="readerGoChapter(-1)" ${currentChapIndex <= 0 ? 'disabled' : ''}>${T('ao3PrevChapter')}</button>
            <span class="reader-chap-ind">${currentChapIndex + 1} / ${(fic.chapters || []).length}</span>
            <button class="reader-chap-btn" onclick="readerGoChapter(1)" ${currentChapIndex >= (fic.chapters || []).length - 1 ? 'disabled' : ''}>${T('ao3NextChapter')}</button>
        </div>
        <div class="reader-action-bar">
            <div class="reader-action-item"><svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg><span>${fic.comments || 0}</span></div>
            <div class="reader-action-item"><svg viewBox="0 0 24 24"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"></path><polyline points="16 6 12 2 8 6"></polyline><line x1="12" y1="2" x2="12" y2="15"></line></svg><span>${fic.shares || 0}</span></div>
            <div class="reader-action-item ${fic.liked ? 'liked' : ''}" onclick="toggleFicLike()">
                <svg viewBox="0 0 24 24"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>
                <span>${fic.likes || 0}</span>
            </div>
        </div>
        <div class="comment-section">
            <div class="detail-section-title">
                ${T('ao3Comments')} (${fic.comments || 0})
                <button onclick="generateAIComments()" style="background:none;border:none;cursor:pointer;padding:4px;display:flex;align-items:center;justify-content:center;color:#1d1d1f;">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2.1l4 4-4 4"></path><path d="M3 12.2v-2a4 4 0 0 1 4-4h14"></path><path d="M7 21.9l-4-4 4-4"></path><path d="M21 11.8v2a4 4 0 0 1-4 4H3"></path></svg>
                </button>
            </div>
            ${inputRowHtml}
            <div class="comment-list">${commentsHtml}</div>
        </div>
    `;
    area.innerHTML = html;
    area.scrollTop = 0;
}

function toggleFicLike() {
    var fic = state.fanfics.find(function(f) { return f.id === currentFicId; });
    if (!fic) return;
    if (fic.liked) {
        fic.liked = false; fic.likes = Math.max(0, (fic.likes || 1) - 1);
    } else {
        fic.liked = true; fic.likes = (fic.likes || 0) + 1;
    }
    saveState(); renderReader();
    if (document.getElementById('ao3-tab-library').classList.contains('active')) renderAO3Library();
    if (document.getElementById('ao3-tab-zones').classList.contains('active')) renderAO3Zones();
    if (document.getElementById('ao3-tab-profile').classList.contains('active')) renderAO3Profile();
}
window.toggleFicLike = toggleFicLike;

function toggleCommentLike(commentId) {
    var fic = state.fanfics.find(function(f) { return f.id === currentFicId; });
    if (!fic || !fic.commentsData) return;
    var c = fic.commentsData.find(function(x) { return x.id === commentId; });
    if (c) {
        c.liked = !c.liked;
        c.likes = c.liked ? (c.likes || 0) + 1 : Math.max(0, (c.likes || 1) - 1);
        saveState(); renderReader();
    }
}
window.toggleCommentLike = toggleCommentLike;

async function submitUserComment() {
    var input = document.getElementById('userCommentInput');
    var text = input.value.trim();
    if (!text) return;
    var fic = state.fanfics.find(function(f) { return f.id === currentFicId; });
    if (!fic) return;
    
    if (!fic.commentsData) fic.commentsData = [];
    var userName = (state.userProfile && state.userProfile.name) ? state.userProfile.name : T('ao3Me');
    var newCommentId = 'c_' + Date.now();
    
    fic.commentsData.push({ id: newCommentId, user: userName, content: text, time: fmtRelative(Date.now()), likes: 0, liked: false, replies: [] });
    fic.comments = fic.commentsData.length;
    input.value = '';
    saveState(); renderReader();
    setTimeout(function() { document.getElementById('readerContentArea').scrollTop = 9999; }, 100);

    var api = (typeof getApiForLane === 'function') ? getApiForLane('custom:ao3') : state.apis.find(function(a) { return a.id === state.activeApiId; });
    if (!api) return;

    try {
        var sysPrompt = (typeof ao3BuildCommentReplyPrompt === 'function')
            ? ao3BuildCommentReplyPrompt(fic, text)
            : ('用户刚刚在文章《' + fic.title + '》下发了一条评论：“' + text + '”。请模拟 10 条回复，返回 JSON 数组。'); // i18n-ignore

        // ★ 已修改为 user 角色
        var raw = await sendChat(api, [{ role: 'user', content: sysPrompt }], { lane: 'custom:ao3' });
        var cleanRaw = raw.trim();
        var arrMatch = cleanRaw.match(/\[[\s\S]*\]/);
        if (arrMatch) cleanRaw = arrMatch[0];

        var repliesData = JSON.parse(cleanRaw);
        var targetComment = fic.commentsData.find(function(c) { return c.id === newCommentId; });
        if (targetComment && Array.isArray(repliesData)) {
            repliesData.forEach(function(r) {
                targetComment.replies.push({ user: r.user, content: r.content });
            });
            saveState();
            if (document.getElementById('screen-fanfic-reader').classList.contains('active') && currentFicId === fic.id) {
                renderReader();
                setTimeout(function() { document.getElementById('readerContentArea').scrollTop = 9999; }, 100);
            }
        }
    } catch(e) { console.log('生成 AI 回复失败:', e); }
}
window.submitUserComment = submitUserComment;

async function generateAIComments() {
    var fic = state.fanfics.find(function(f) { return f.id === currentFicId; });
    if (!fic) return;
    var api = (typeof getApiForLane === 'function') ? getApiForLane('custom:ao3') : state.apis.find(function(a) { return a.id === state.activeApiId; });
    if (!api) { alert(T('chatActionsToasta4e336')); return; }

    var btn = document.querySelector('.comment-section button');
    if(btn) { btn.style.opacity = '0.5'; btn.disabled = true; }

    try {
        var chap = fic.chapters[currentChapIndex];
        var sysPrompt = (typeof ao3BuildCommentPrompt === 'function')
            ? ao3BuildCommentPrompt(fic, chap)
            : ('请根据以下同人文片段生成 10 到 20 条读者评论，返回 JSON 数组：\n' + ((chap && chap.content) ? chap.content.slice(0, 1500) : '')); // i18n-ignore

        // ★ 已修改为 user 角色
        var raw = await sendChat(api, [{ role: 'user', content: sysPrompt }], { lane: 'custom:ao3' });
        var cleanRaw = raw.trim();
        var arrMatch = cleanRaw.match(/\[[\s\S]*\]/);
        if (arrMatch) cleanRaw = arrMatch[0];
        
        var comments = JSON.parse(cleanRaw);
        if (!Array.isArray(comments)) throw new Error(T('ao3FormatError'));

        if (!fic.commentsData) fic.commentsData = [];
        
        comments.forEach(function(cText) {
            fic.commentsData.push({
                id: 'c_ai_' + Date.now() + '_' + Math.floor(Math.random()*10000),
                user: AO3_RANDOM_READERS[Math.floor(Math.random() * AO3_RANDOM_READERS.length)],
                content: cText,
                time: fmtRelative(Date.now() - Math.floor(Math.random()*59 + 1) * 60000),
                likes: Math.floor(Math.random() * 100) + 1,
                liked: false
            });
        });
        
        fic.comments = fic.commentsData.length;
        saveState(); renderReader();
        setTimeout(function() { document.getElementById('readerContentArea').scrollTop = document.getElementById('readerContentArea').scrollHeight; }, 100);

    } catch(e) { console.error(e); if (!apiErrorWasShown(e)) alert(Tf('ao3SummonFailed', { error: e.message })); } finally {
        if(btn) { btn.style.opacity = '1'; btn.disabled = false; }
    }
}
window.generateAIComments = generateAIComments;

async function openParaComments(paraIndex) {
    var fic = state.fanfics.find(function(f) { return f.id === currentFicId; });
    if (!fic) return;
    var chap = fic.chapters[currentChapIndex];
    var paragraphs = (chap.content || '').split(/\n+/).filter(function(p) { return p.trim() !== ''; });
    var targetText = paragraphs[paraIndex];

    var overlay = document.createElement('div'); overlay.className = 'bottom-sheet-overlay';
    var sheet = document.createElement('div'); sheet.className = 'bottom-sheet';
    
    sheet.innerHTML = `
        <div class="bottom-sheet-header">
            <div style="font-size: 18px; font-weight: 700;">${T('ao3ParaComments')}</div>
            <button class="bottom-sheet-close" onclick="document.querySelector('.bottom-sheet-overlay').click()">
                <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" fill="none" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
            </button>
        </div>
        <div class="bottom-sheet-content"><div class="para-loading-spinner"></div></div>
    `;
    document.body.appendChild(overlay); document.body.appendChild(sheet);
    requestAnimationFrame(() => { overlay.classList.add('active'); sheet.classList.add('active'); });
    
    var close = function() { overlay.classList.remove('active'); sheet.classList.remove('active'); setTimeout(() => { overlay.remove(); sheet.remove(); }, 300); };
    overlay.onclick = close;

    if (!fic.paraCommentsData) fic.paraCommentsData = {};
    if (fic.paraCommentsData[paraIndex]) { renderParaCommentsUI(sheet, fic.paraCommentsData[paraIndex]); return; }

    var api = (typeof getApiForLane === 'function') ? getApiForLane('custom:ao3') : state.apis.find(function(a) { return a.id === state.activeApiId; });
    if (!api) { sheet.querySelector('.bottom-sheet-content').innerHTML = `<div style="padding:20px; text-align:center; color:#8e8e93;">${T('ao3Html124a46')}</div>`; return; }

    try {
        var sysPrompt = (typeof ao3BuildParaCommentPrompt === 'function')
            ? ao3BuildParaCommentPrompt(targetText)
            : ('请针对以下原文生成 10 到 20 条短评，返回 JSON 数组：\n"' + targetText + '"'); // i18n-ignore

        // ★ 已修改为 user 角色
        var raw = await sendChat(api, [{ role: 'user', content: sysPrompt }], { lane: 'custom:ao3' });
        var cleanRaw = raw.trim();
        var arrMatch = cleanRaw.match(/\[[\s\S]*\]/);
        if (arrMatch) cleanRaw = arrMatch[0];
        
        var comments = JSON.parse(cleanRaw);
        var data = comments.map(function(cText) {
            return { user: AO3_RANDOM_READERS[Math.floor(Math.random() * AO3_RANDOM_READERS.length)], content: cText };
        });
        fic.paraCommentsData[paraIndex] = data;
        saveState();
        renderParaCommentsUI(sheet, data);
    } catch(e) {
        console.error(e);
        if (!apiErrorWasShown(e)) {
            sheet.querySelector('.bottom-sheet-content').innerHTML = `<div style="padding:20px; text-align:center; color:#8e8e93;">` + Tf('ao3GenerateFailedDetail', { error: esc(String(e.message || e)) }) + `</div>`;
        }
    }
}

function renderParaCommentsUI(sheet, commentsArray) {
    var html = commentsArray.map(function(c) {
        return `
            <div class="comment-item" style="margin-bottom:12px;">
                <div class="comment-avatar"><svg viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></div>
                <div class="comment-content-wrap">
                    <div class="comment-header"><span class="comment-name">${esc(c.user)}</span></div>
                    <div class="comment-text">${esc(c.content)}</div>
                </div>
            </div>
        `;
    }).join('');
    sheet.querySelector('.bottom-sheet-content').innerHTML = `<div class="comment-list">${html}</div>`;
}

function toggleReaderTheme() {
    var readerScreen = document.getElementById('screen-fanfic-reader');
    if (!readerScreen) return;
    if (!state.ao3ReaderPrefs) state.ao3ReaderPrefs = { dark: false, fontSize: '' };
    var next = !readerScreen.classList.contains('dark-mode');
    readerScreen.classList.toggle('dark-mode', next);
    state.ao3ReaderPrefs.dark = next;
    saveState();
}
window.toggleReaderTheme = toggleReaderTheme;

// ---------- 8. 生成器与上传 ----------
var selectedGenChars = new Set();
var currentWorldTag = T('ao3Textd13851');
var currentTropeTag = T('ao3NoGenre');
var currentGenMode = 'original';

function switchGenMode(mode) {
    currentGenMode = mode;
    document.getElementById('gen-tab-original').classList.toggle('active', mode === 'original');
    document.getElementById('gen-tab-chat').classList.toggle('active', mode === 'chat');
    document.getElementById('genOriginalPanel').style.display = mode === 'original' ? 'block' : 'none';
    document.getElementById('genChatPanel').style.display = mode === 'chat' ? 'block' : 'none';
    document.getElementById('genSubmitBtn').textContent = mode === 'original' ? T('ao3GenBtn') : T('ao3Dom4e6469');
}
window.switchGenMode = switchGenMode;

function openGeneratorModal() {
    selectedGenChars.clear();
    currentWorldTag = T('ao3Textd13851');
    currentTropeTag = T('ao3NoGenre');
    switchGenMode('original');
    
    var chars = state.characters || [];
    var charContainer = document.getElementById('genCharList');
    if (chars.length === 0) {
        charContainer.innerHTML = '<div style="font-size:13px;color:#8e8e93;">' + T('ao3Html608505') + '</div>';
    } else {
        charContainer.innerHTML = chars.map(function(c) {
            return `<div class="ao3-char-btn" data-id="${c.id}" onclick="toggleGenChar(this, '${c.id}')">${esc(c.name)}</div>`;
        }).join('');
    }
    
    var select = document.getElementById('chatToFicChar');
    select.innerHTML = chars.map(function(c) { return `<option value="${c.id}">${esc(c.name)}</option>`; }).join('');
    
    document.getElementById('genWorldCustom').value = '';
    document.getElementById('genTropeCustom').value = '';
    document.getElementById('genPrompt').value = '';
    document.getElementById('genCount').value = '1';
    document.getElementById('genWordMin').value = '800';
    document.getElementById('genWordMax').value = '2000';
    document.getElementById('chatWordMin').value = '800';
    document.getElementById('chatWordMax').value = '2000';
    var _publishEl = document.getElementById('genPublishMine');
    if (_publishEl) _publishEl.checked = false;   // ★ 預設匿名投稿
    
    document.querySelectorAll('#genWorldTags .ao3-tag-btn').forEach(function(t, i) { if(i === 0) t.classList.add('active'); else t.classList.remove('active'); });
    document.querySelectorAll('#genTropeTags .ao3-tag-btn').forEach(function(t, i) { if(i === 0) t.classList.add('active'); else t.classList.remove('active'); });

    var modal = document.getElementById('ao3GeneratorModal');
    modal.style.display = 'flex';
    requestAnimationFrame(() => modal.classList.add('active'));
}
window.openGeneratorModal = openGeneratorModal;

function closeGeneratorModal() {
    var modal = document.getElementById('ao3GeneratorModal');
    modal.classList.remove('active');
    modal.style.display = 'none';
}
window.closeGeneratorModal = closeGeneratorModal;

function toggleGenChar(el, charId) {
    if (selectedGenChars.has(charId)) { selectedGenChars.delete(charId); el.classList.remove('active'); }
    else { selectedGenChars.add(charId); el.classList.add('active'); }
}
window.toggleGenChar = toggleGenChar;

function selectWorldTag(el, tag) {
    document.querySelectorAll('#genWorldTags .ao3-tag-btn').forEach(function(t) { t.classList.remove('active'); });
    el.classList.add('active'); currentWorldTag = tag;
}
window.selectWorldTag = selectWorldTag;

function selectTropeTag(el, tag) {
    document.querySelectorAll('#genTropeTags .ao3-tag-btn').forEach(function(t) { t.classList.remove('active'); });
    el.classList.add('active'); currentTropeTag = tag;
}
window.selectTropeTag = selectTropeTag;

async function submitGeneration() {
    if (currentGenMode === 'original') await startOriginalGeneration();
    else await startChatGeneration();
}
window.submitGeneration = submitGeneration;

// 原创生成
async function startOriginalGeneration() {
    if (selectedGenChars.size === 0) { alert(T('ao3Alerte23a15')); return; }
    var api = (typeof getApiForLane === 'function') ? getApiForLane('custom:ao3') : state.apis.find(function(a) { return a.id === state.activeApiId; });
    if (!api || !api.url) { alert(T('ao3Alertf5828e')); return; }

    var finalWorld = document.getElementById('genWorldCustom').value.trim() || currentWorldTag;
    var finalTrope = document.getElementById('genTropeCustom').value.trim() || currentTropeTag;
    var prompt = document.getElementById('genPrompt').value.trim() || '无特定要求，请自由发挥。'; // i18n-ignore
    var count = parseInt(document.getElementById('genCount').value) || 1;
    var wordMin = parseInt(document.getElementById('genWordMin').value) || 800;
    var wordMax = parseInt(document.getElementById('genWordMax').value) || 2000;
    var publishMine = !!(document.getElementById('genPublishMine') && document.getElementById('genPublishMine').checked);
    
    var btn = document.getElementById('genSubmitBtn');
    btn.disabled = true; btn.textContent = T('ao3GenWait');
    
    try {
        var promises = [];
        var charIds = Array.from(selectedGenChars);
        charIds.forEach(function(cid) {
            var charObj = state.characters.find(function(c) { return c.id === cid; });
            var charName = charObj ? charObj.name : T('character');
            // 这里一次性请求 count 篇
            promises.push(generateMultipleFics(api, charName, finalWorld, finalTrope, prompt, count, wordMin, wordMax, charObj));
        });

        var results = await Promise.allSettled(promises);
        var successCount = 0;
        var lastErrorMsg = '';
        var lastError = null;

        results.forEach(function(r) {
            if (r.status === 'fulfilled' && r.value && r.value.length > 0) {
                r.value.forEach(function(newFic) {
                    newFic.id = 'fic_' + Date.now() + '_' + Math.floor(Math.random()*1000);
                    newFic.likes = Math.floor(Math.random() * 20) + 1;
                    newFic.comments = 0; newFic.shares = Math.floor(Math.random() * 3);
                    newFic.status = 'ongoing'; newFic.commentsData = []; newFic.liked = false;
                    newFic.isMine = publishMine;
                    newFic.createdAt = newFic.createdAt || Date.now();
                    newFic.updatedAt = newFic.createdAt;
                    newFic.charId = newFic.charId || '';
                    state.fanfics.unshift(newFic); successCount++;
                });
            } else {
                console.error('❌ 文章生成失败，原因:', r.reason);
                lastError = r.reason || null;
                lastErrorMsg = r.reason ? r.reason.message : String(r.reason);
            }
        });

        if (successCount > 0) {
            saveState(); closeGeneratorModal(); switchAO3Tab(publishMine ? 'library' : 'explore');
            if(typeof showToast === 'function') showToast(Tf('ao3GeneratedWorks', { n: successCount }));
        } else { 
            if (!lastError || !apiErrorWasShown(lastError)) {
                if (typeof showToast === 'function') showToast(lastErrorMsg ? Tf('ao3GenerateFailedDetail', { error: lastErrorMsg }) : T('ao3GenerateFailed'));
            }
        }
    } catch (e) { console.error(e); if (!apiErrorWasShown(e)) alert(Tf('ao3GenerateError', { error: e.message })); } finally {
        btn.disabled = false; btn.textContent = T('ao3GenBtn');
    }
}

// 核心：一次 API 生成多篇
async function generateMultipleFics(api, charName, world, trope, prompt, count, wordMin, wordMax, charObj) {
    // ★ 統一上下文引擎（人設 / 面具 / 世界書 / 記憶）
    var sysPrompt = (typeof ao3BuildGenPrompt === 'function')
        ? ao3BuildGenPrompt(charObj, { count: count, world: world, trope: trope, prompt: prompt, wordMin: wordMin, wordMax: wordMax })
        : ('请创作 ' + count + ' 篇关于 ' + charName + ' 的同人文，世界观：' + world + '，题材：' + trope + '，梗概：' + prompt + '。'); // i18n-ignore

    // 随机指定一个笔名
    var authorName = AO3_RANDOM_AUTHORS[Math.floor(Math.random() * AO3_RANDOM_AUTHORS.length)];

    // ★ 走共用 sendChat（含候選 URL 回退與統一錯誤處理）
    var raw = await sendChat(api, [{ role: 'user', content: sysPrompt }], { temperature: 0.85, maxTokens: 10000, timeout: 600000, lane: 'custom:ao3' });

    // 解析多篇
    var articleBlocks = raw.split('===ARTICLE_START===').filter(function(b) { return b.trim().length > 0; });
    var resultFics = [];

    articleBlocks.forEach(function(block) {
        var title = (block.split('===TITLE===')[1] || '').split('===SUMMARY===')[0].trim();
        var summary = (block.split('===SUMMARY===')[1] || '').split('===TAGS===')[0].trim();
        var tagsStr = (block.split('===TAGS===')[1] || '').split('===CHAPTERTITLE===')[0].trim();
        
        var chaptTitle = '';
        if (block.includes('===CHAPTERTITLE===')) {
            chaptTitle = (block.split('===CHAPTERTITLE===')[1] || '').split('===CONTENT===')[0].trim();
        }
        if (!chaptTitle) chaptTitle = T('ao3ChapterOne');
        
        var content = (block.split('===CONTENT===')[1] || '').split('===END===')[0].trim();
        
        if (title && content) {
            var tags = tagsStr.split(/[,，]/).map(function(t) { return t.trim(); }).filter(Boolean);
            if (tags.length === 0) tags = ['Romance'];

            resultFics.push({
                title: title, summary: summary, tags: tags,
                cpName: `${(typeof getCurrentUserMaskName === 'function' ? getCurrentUserMaskName() : ((state.userProfile && state.userProfile.name) || '我'))} × ${charName}`, // i18n-ignore
                authorName: authorName, // ★ 设置随机笔名
                charId: (charObj && charObj.id) ? charObj.id : '',
                isMine: false,          // ★ 預設匿名，外層依勾選覆寫
                chapters: [{ title: chaptTitle, content: content }]
            });
        }
    });

    if (resultFics.length === 0) throw new Error(T('ao3ParseFailedNoArticle'));
    return resultFics;
}

// 聊天改编生成
async function startChatGeneration() {
    var charId = document.getElementById('chatToFicChar').value;
    var msgCount = parseInt(document.getElementById('chatToFicCount').value) || 20;
    var trope = document.getElementById('chatToFicTrope').value.trim() || T('ao3GenreDaily');
    var wordMin = parseInt(document.getElementById('chatWordMin').value) || 800;
    var wordMax = parseInt(document.getElementById('chatWordMax').value) || 2000;
    var publishMine = !!(document.getElementById('genPublishMine') && document.getElementById('genPublishMine').checked);
    
    var charObj = state.characters.find(function(c) { return c.id === charId; });
    if (!charObj) { alert(T('ao3Alert71fddf')); return; }

    var chatMsgs = state.chats[charId] || [];
    if (chatMsgs.length === 0) { alert(T('ao3Alertf5e7e0')); return; }

    var api = (typeof getApiForLane === 'function') ? getApiForLane('custom:ao3') : state.apis.find(function(a) { return a.id === state.activeApiId; });
    if (!api || !api.url) { alert(T('ao3Alertf5828e')); return; }

    var btn = document.getElementById('genSubmitBtn');
    btn.disabled = true; btn.textContent = T('ao3Dom248931');

    try {
        var recentMsgs = chatMsgs.slice(-msgCount).filter(function(m) { return m.role === 'user' || m.role === 'assistant'; });
        var chatText = recentMsgs.map(function(m) { return (m.role === 'user' ? '我' : charObj.name) + ': ' + m.content; }).join('\n'); // i18n-ignore
        
        // ★ 統一上下文引擎
        var authorName = AO3_RANDOM_AUTHORS[Math.floor(Math.random() * AO3_RANDOM_AUTHORS.length)];

        var sysPrompt = (typeof ao3BuildChatAdaptPrompt === 'function')
            ? ao3BuildChatAdaptPrompt(charObj, { trope: trope, wordMin: wordMin, wordMax: wordMax, chatText: chatText })
            : ('请把以下聊天记录改编为一篇同人文。\n' + chatText); // i18n-ignore

        // ★ 走共用 sendChat（含候選 URL 回退與統一錯誤處理）
        var raw = await sendChat(api, [{ role: 'user', content: sysPrompt }], { temperature: 0.85, maxTokens: 10000, timeout: 600000, lane: 'custom:ao3' });

        var title = (raw.split('===TITLE===')[1] || '').split('===SUMMARY===')[0].trim();
        var summary = (raw.split('===SUMMARY===')[1] || '').split('===TAGS===')[0].trim();
        var tagsStr = (raw.split('===TAGS===')[1] || '').split('===CHAPTERTITLE===')[0].split('===CONTENT===')[0].trim();
        
        var chaptTitle = '';
        if (raw.includes('===CHAPTERTITLE===')) {
            chaptTitle = (raw.split('===CHAPTERTITLE===')[1] || '').split('===CONTENT===')[0].trim();
        }
        if (!chaptTitle) chaptTitle = T('ao3ChapterOne'); 
        
        var content = (raw.split('===CONTENT===')[1] || '').split('===END===')[0].trim();
        if (!content) throw new Error(T('ao3EmptyContent'));

        var tags = tagsStr.split(/[,，]/).map(function(t) { return t.trim(); }).filter(Boolean);
        if (tags.length === 0) tags = ['Romance'];

        var data = {
            id: 'fic_chat_' + Date.now() + '_' + Math.floor(Math.random()*1000),
            title: title || T('ao3UntitledAdaptation'), 
            summary: summary || '', 
            tags: tags,
            cpName: `${(typeof getCurrentUserMaskName === 'function' ? getCurrentUserMaskName() : ((state.userProfile && state.userProfile.name) || '我'))} × ${charObj.name}`,  // i18n-ignore
            authorName: authorName, // ★ 随机笔名
            charId: charId,
            isMine: publishMine,    // ★ 勾选「发布为我」才计入我的作品
            chapters: [{ title: chaptTitle, content: content }],
            likes: Math.floor(Math.random() * 15) + 1,
            comments: 0, shares: Math.floor(Math.random() * 2),
            status: 'ongoing', commentsData: [], liked: false
        };

        state.fanfics.unshift(data);
        saveState(); closeGeneratorModal(); switchAO3Tab(publishMine ? 'library' : 'explore');
        if(typeof showToast === 'function') showToast(T('ao3Toast3dfa5a'));
    } catch (e) {
        console.error(e); if (!apiErrorWasShown(e)) alert(Tf('ao3AdaptFailed', { error: e.message }));
    } finally {
        btn.disabled = false; btn.textContent = T('ao3Dom4e6469');
    }
}

// 编辑资料与上传头像
var tempAvatarBase64 = null;

function openEditProfileModal() {
    document.getElementById('editProfileAvatar').value = state.userProfile.avatar || '';
    document.getElementById('editProfileName').value = state.userProfile.name || '';
    document.getElementById('editProfileBio').value = state.userProfile.bio || '';
    tempAvatarBase64 = null;
    var modal = document.getElementById('ao3EditProfileModal');
    modal.style.display = 'flex';
    requestAnimationFrame(() => modal.classList.add('active'));
}
window.openEditProfileModal = openEditProfileModal;

function closeEditProfileModal() {
    var modal = document.getElementById('ao3EditProfileModal');
    modal.classList.remove('active');
    modal.style.display = 'none';
}
window.closeEditProfileModal = closeEditProfileModal;

function handleAvatarUpload(event) {
    var file = event.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function(e) {
        tempAvatarBase64 = e.target.result;
        document.getElementById('editProfileAvatar').value = '';
        if (typeof showToast === 'function') showToast(T('ao3Toastebce2c'));
    };
    reader.readAsDataURL(file);
}
window.handleAvatarUpload = handleAvatarUpload;

function saveProfileInfo() {
    var urlAvatar = document.getElementById('editProfileAvatar').value.trim();
    var name = document.getElementById('editProfileName').value.trim() || T('ao3AnonymousAuthor');
    var bio = document.getElementById('editProfileBio').value.trim();
    var finalAvatar = tempAvatarBase64 || urlAvatar || null;

    if (!state.userProfile) state.userProfile = {};
    state.userProfile.avatar = finalAvatar;
    state.userProfile.name = name;
    state.userProfile.bio = bio;
    
    saveState(); closeEditProfileModal(); renderAO3Profile();
    if(typeof showToast === 'function') showToast(T('ao3Toast2b9bc1'));
}
window.saveProfileInfo = saveProfileInfo;

// ---------- 续写系统 ----------
var currentContinueFicId = null;

function openContinueModal(ficId) {
    currentContinueFicId = ficId;
    document.getElementById('continueCount').value = '1';
    document.getElementById('continuePrompt').value = ''; 
    document.getElementById('continueWordMin').value = '800';
    document.getElementById('continueWordMax').value = '2000';
    var modal = document.getElementById('ao3ContinueModal');
    modal.style.display = 'flex';
    requestAnimationFrame(() => modal.classList.add('active'));
}
window.openContinueModal = openContinueModal;

function closeContinueModal() {
    var modal = document.getElementById('ao3ContinueModal');
    modal.classList.remove('active');
    modal.style.display = 'none';
}
window.closeContinueModal = closeContinueModal;

async function startContinueGeneration() {
    if (!currentContinueFicId) return;
    var fic = state.fanfics.find(function(f) { return f.id === currentContinueFicId; });
    if (!fic) return;
    
    var api = (typeof getApiForLane === 'function') ? getApiForLane('custom:ao3') : state.apis.find(function(a) { return a.id === state.activeApiId; });
    if (!api || !api.url) { alert(T('ao3Alertf5828e')); return; }
    
    var count = parseInt(document.getElementById('continueCount').value) || 1;
    var wordMin = parseInt(document.getElementById('continueWordMin').value) || 800;
    var wordMax = parseInt(document.getElementById('continueWordMax').value) || 2000;
    var userPrompt = document.getElementById('continuePrompt').value.trim() || '无特定限制，请顺其自然地发展剧情。'; // i18n-ignore
    
    var btn = document.getElementById('continueSubmitBtn');
    btn.disabled = true; btn.textContent = T('ao3AuthorWriting');

    try {
        var recentChaps = fic.chapters.slice(-3); 
        var contextText = recentChaps.map(function(c, idx) {
            var isLast = (idx === recentChaps.length - 1);
            var content = isLast ? c.content : c.content.slice(0, 800) + '...（后略）'; // i18n-ignore
            return `【第 ${fic.chapters.length - recentChaps.length + idx + 1} 章：${c.title}】\n${content}`; // i18n-ignore
        }).join('\n\n');

        // ★ 以 fic.charId 找回角色（改名也不怕），退化為名稱反查
        var charObj = null;
        if (fic.charId && state.characters) {
            charObj = state.characters.find(function(c) { return c.id === fic.charId; }) || null;
        }
        if (!charObj) {
            var charName = fic.cpName.split('×')[1] ? fic.cpName.split('×')[1].trim() : '';
            charObj = state.characters.find(function(c) { return c.name === charName; }) || null;
        }
        if (!charObj) charObj = {};

        var sysPrompt = (typeof ao3BuildContinuePrompt === 'function')
            ? ao3BuildContinuePrompt(fic, charObj, { count: count, wordMin: wordMin, wordMax: wordMax, userPrompt: userPrompt, contextText: contextText })
            : ('请续写作品《' + fic.title + '》，近三章：\n' + contextText); // i18n-ignore

        // ★ 走共用 sendChat（含候選 URL 回退與統一錯誤處理）
        var raw = await sendChat(api, [{ role: 'user', content: sysPrompt }], { temperature: 0.85, maxTokens: 4000, lane: 'custom:ao3' });

        var parts = raw.split('===TITLE===').filter(function(p) { return p.trim().length > 0; });
        var newChapters = [];
        
        parts.forEach(function(part) {
            var title = part.split('===CONTENT===')[0].trim();
            var content = part.split('===CONTENT===')[1] ? part.split('===CONTENT===')[1].split('===END===')[0].trim() : '';
            if (title && content) {
                newChapters.push({ title: title, content: content });
            }
        });

        if (newChapters.length === 0) throw new Error(T('ao3InvalidChapterFormat'));

        newChapters.forEach(function(chap) { fic.chapters.push(chap); });
        fic.likes = (fic.likes || 0) + Math.floor(Math.random() * 10) + 1;
        
        saveState(); 
        closeContinueModal();
        
        if (document.getElementById('screen-fanfic-detail').classList.contains('active')) openFicDetail(fic.id);
        else if (document.getElementById('screen-fanfic-reader').classList.contains('active') && currentFicId === fic.id) renderReader();
        else renderAO3Library();
        
        if(typeof showToast === 'function') showToast(Tf('ao3ContinuedChapters', { n: newChapters.length }));
    } catch (e) {
        console.error(e); if (!apiErrorWasShown(e)) alert(Tf('ao3ContinueError', { error: e.message }));
    } finally {
        btn.disabled = false; btn.textContent = T('ao3Dom6ef499');
    }
}
window.startContinueGeneration = startContinueGeneration;

// 打开专区详情
function openZoneDetail(cpName) {
    document.getElementById('zoneDetailTitle').textContent = Tf('ao3ZoneTitle', { name: cpName });
    var container = document.getElementById('zoneDetailContent');
    var fics = state.fanfics.filter(function(f) { return f.cpName === cpName; });
    var html = '';
    fics.forEach(function(fic) {
        var tagsHtml = (fic.tags || []).map(function(t) { return `<span>${esc(t)}</span>`; }).join('');
        var authorName = fic.authorName || T('ao3DefaultAuthorName');
        html += `
            <div class="ao3-fic-card" onclick='openFicDetail(${JSON.stringify(fic.id)})'>
                <div class="ao3-fic-title">${esc(fic.title)}</div>
                <div class="ao3-fic-tags">${tagsHtml}</div>
                <div class="ao3-fic-desc">${esc(fic.summary || '')}</div>
                <div class="ao3-fic-meta">
                    <span>${T('ao3AuthorLabel')}: ${esc(authorName)} | CP: ${esc(fic.cpName)}</span>
                    <div class="ao3-fic-stats">
                        <span><svg viewBox="0 0 24 24"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>${fic.likes || 0}</span>
                    </div>
                </div>
            </div>
        `;
    });
    container.innerHTML = html;
    nav('screen-ao3-zone-detail');
}
window.openZoneDetail = openZoneDetail;
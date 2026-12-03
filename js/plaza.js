// ========== plaza.js ==========
// Plaza — public share feed (UI scaffolding; 数据层待接)

function openPlaza() {
  nav('screen-plaza');
  renderPlazaFeed();
}

function renderPlazaFeed() {
  var feed = document.getElementById('plazaFeed');
  if (!feed) return;
  // TODO: 从 state / Supabase 拉取帖子列表
  // 目前先渲染空状态，确认 UI 没问题
  feed.innerHTML =
    '<div class="plaza-empty">' +
      '<svg viewBox="0 0 48 48">' +
        '<circle cx="16" cy="16" r="6"/>' +
        '<path d="M4 38c0-8 6-14 12-14s12 6 12 14"/>' +
        '<circle cx="32" cy="18" r="5"/>' +
        '<path d="M26 38c0-6 4-10 10-10"/>' +
      '</svg>' +
      '<div class="plaza-empty-title">No posts yet</div>' +
      '<div class="plaza-empty-sub">Be the first to share something</div>' +
    '</div>';
}

function openPlazaCompose() {
  nav('screen-plaza-compose');
  var ta = document.getElementById('plazaComposeText');
  if (ta) setTimeout(function () { ta.focus(); }, 200);
}

function exitPlazaCompose() {
  var ta = document.getElementById('plazaComposeText');
  if (ta) ta.value = '';
  nav('screen-plaza');
}

function submitPlazaPost() {
  var ta = document.getElementById('plazaComposeText');
  if (!ta || !ta.value.trim()) {
    if (typeof showToast === 'function') showToast('Write something first');
    return;
  }
  // TODO: 调后端写入，成功后 renderPlazaFeed
  if (typeof showToast === 'function') showToast('Posted');
  ta.value = '';
  nav('screen-plaza');
}

function plazaPickImage() {
  if (typeof showToast === 'function') showToast('Image upload coming soon');
}

window.openPlaza = openPlaza;
window.renderPlazaFeed = renderPlazaFeed;
window.openPlazaCompose = openPlazaCompose;
window.exitPlazaCompose = exitPlazaCompose;
window.submitPlazaPost = submitPlazaPost;
window.plazaPickImage = plazaPickImage;
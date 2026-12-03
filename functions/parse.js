// ========== functions/parse.js ==========
// Cloudflare Pages Function：GET /parse?url=<分享連結>&full=0|1&max=1500
//
// 與網站同源部署，前端 MCP_SOCIAL_LINK_BASE 留空即可直接呼叫 /parse，
// 不需要額外的 Worker 網址，也不會遇到瀏覽器 CORS 問題。
//
// 解析核心在 _lib/social-link.js（_ 開頭的目錄不會被 Pages 路由匹配）。

import { handleSocialLinkRequest, CORS_HEADERS } from './_lib/social-link.js';

export async function onRequest(context) {
  return handleSocialLinkRequest(context.request, context.env || {});
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

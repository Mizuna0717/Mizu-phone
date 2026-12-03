// ========== worker/social-link-worker.js ==========
// 獨立部署版（wrangler deploy）：
//   cd worker && wrangler deploy
// 之後把前端 MCP_SOCIAL_LINK_BASE 設成 https://<worker-name>.<subdomain>.workers.dev
//
// 解析邏輯與 Pages Function 共用同一份 functions/_lib/social-link.js，
// 避免兩邊行為不一致。

import { handleSocialLinkRequest } from '../functions/_lib/social-link.js';

export default {
  async fetch(request, env) {
    return handleSocialLinkRequest(request, env || {});
  }
};

/* =====================================================================
   투두 플래너 — Cloudflare Worker 시작 파일 (wrangler.jsonc의 "main")
   - fetch: /api/* 요청이 오면 실행된다 (화면 파일은 Cloudflare가 바로 내보낸다)
   - scheduled: 매일 밤 정리 작업 (wrangler.jsonc의 triggers.crons)
   실제 처리는 src/server.js에 있다.
   주의: 이 파일에서는 default 말고 다른 값을 export 하면 안 된다 (Workers가 시작하지 못한다).
   ===================================================================== */
import { handle, cleanup } from './server.js';

export default {
  fetch(req, env, ctx){
    return handle(req, env);
  },
  scheduled(controller, env, ctx){
    ctx.waitUntil(cleanup(env, controller.scheduledTime || Date.now())
      .then(r => console.log('cleanup', JSON.stringify(r)), e => console.error('cleanup failed:', String(e && e.message || e))));
  },
};

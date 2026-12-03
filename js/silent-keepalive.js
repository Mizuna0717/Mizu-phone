// ========== js/silent-keepalive.js ==========
// 静音后台保活（受控模式）：默认不启动，由 settings 里的开关调用 enable() / disable()
// 作用：延缓标签页被冻结/节流，为 SSE 重连争取时间
// 边界：不能阻止 iOS Safari 在后台杀掉 AudioContext，也不能阻止网络连接被切断

(function () {
  'use strict';
  if (window.__silentKeepAliveBooted) return;
  window.__silentKeepAliveBooted = true;

  var audioCtx = null;
  var osc = null;
  var gain = null;
  var started = false;
  var enabled = false;
  var gestureBound = false;

  function createAudioContext() {
    if (audioCtx) return;
    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    } catch (e) {
      console.warn('[keepalive] create context failed:', e);
    }
  }

  function createAndStart() {
    if (!enabled) return;
    try {
      createAudioContext();
      if (!audioCtx) return;
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(function () {});
      }
      if (osc) return; // 已经在跑

      osc = audioCtx.createOscillator();
      gain = audioCtx.createGain();
      // 1Hz 正弦波：低于人耳听觉下限，样本非零
      osc.type = 'sine';
      osc.frequency.value = 1;
      gain.gain.value = 0.0001;
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      started = true;
      console.log('[keepalive] started | ctx.state =', audioCtx.state);
    } catch (e) {
      console.warn('[keepalive] start failed:', e);
    }
  }

  function stopAndCleanup() {
    try {
      if (osc) { try { osc.stop(); } catch (e) {} try { osc.disconnect(); } catch (e) {} osc = null; }
      if (gain) { try { gain.disconnect(); } catch (e) {} gain = null; }
    } catch (e) {}
    started = false;
  }

  function rebuild() {
    stopAndCleanup();
    try {
      if (audioCtx) { try { audioCtx.close(); } catch (e) {} audioCtx = null; }
    } catch (e) {}
    createAndStart();
  }

  function resumeIfNeeded() {
    if (!enabled) return;
    if (!audioCtx) { createAndStart(); return; }
    if (audioCtx.state === 'suspended' || audioCtx.state === 'interrupted') {
      audioCtx.resume().then(function () {
        console.log('[keepalive] resumed | ctx.state =', audioCtx.state);
      }).catch(function (e) {
        console.log('[keepalive] resume failed, rebuilding:', e && e.message);
        rebuild();
      });
    }
  }

  function onGesture() {
    if (!enabled) { unbindGesture(); return; }
    createAndStart();
    setTimeout(function () {
      if (enabled && audioCtx && audioCtx.state === 'running' && osc) {
        unbindGesture();
      }
    }, 100);
  }

  function bindGesture() {
    if (gestureBound) return;
    gestureBound = true;
    window.addEventListener('pointerdown', onGesture, true);
    window.addEventListener('touchstart', onGesture, true);
    window.addEventListener('keydown', onGesture, true);
  }

  function unbindGesture() {
    if (!gestureBound) return;
    gestureBound = false;
    window.removeEventListener('pointerdown', onGesture, true);
    window.removeEventListener('touchstart', onGesture, true);
    window.removeEventListener('keydown', onGesture, true);
  }

  function setupMediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: T('silentAiReplying'),
        artist: T('silentChatAssistant')
      });
      navigator.mediaSession.setActionHandler('pause', function () {});
    } catch (e) {
      console.warn('[keepalive] mediaSession setup failed:', e);
    }
  }

  function teardownMediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = null;
    } catch (e) {}
  }

  function enable() {
    if (enabled) return;
    enabled = true;
    console.log('[keepalive] enabled');
    createAndStart();
    if (!(audioCtx && audioCtx.state === 'running' && osc)) {
      bindGesture();
    }
    setupMediaSession();
  }

  function disable() {
    if (!enabled) return;
    enabled = false;
    console.log('[keepalive] disabled');
    unbindGesture();
    stopAndCleanup();
    try {
      if (audioCtx) { try { audioCtx.close(); } catch (e) {} audioCtx = null; }
    } catch (e) {}
    teardownMediaSession();
  }

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) {
      resumeIfNeeded();
    } else {
      console.log('[keepalive] hidden | enabled=' + enabled + ' ctx.state =', audioCtx ? audioCtx.state : 'none');
    }
  });

  window.SilentKeepAlive = {
    get state() { return audioCtx ? audioCtx.state : 'none'; },
    get currentTime() { return audioCtx ? audioCtx.currentTime : 0; },
    get started() { return started; },
    get enabled() { return enabled; },
    enable: enable,
    disable: disable,
    rebuild: rebuild
  };

  console.log('[keepalive] module loaded (controlled mode)');
})();
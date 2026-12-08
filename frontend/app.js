/**
 * Markov-Mochi v4.1 — 主应用控制器
 * 支持：静止双屏玻璃鱼缸、2D 水流场、系统内录三频段音浪联动、
 *       右键菜单（移至另一块屏幕、玻璃缸/纯透明切换、双视图、召回）及模拟实验按钮。
 */
(function (global) {
  'use strict';

  const { PrimordialSoupEngine, DualViewRenderer } = global.MarkovSymbiont;

  document.addEventListener('DOMContentLoaded', () => {
    const params = new URLSearchParams(window.location.search);
    const isDesktopFloating = params.get('desktop') === '1';

    if (isDesktopFloating) {
      document.documentElement.classList.add('desktop-transparent');
      document.body.classList.add('desktop-floating');
    }

    const simCanvas = document.getElementById('sim-canvas');
    const tankDragBar = document.getElementById('tank-drag-bar');
    const sparkCanvas = document.getElementById('sparkline-canvas');
    const sparkCtx = sparkCanvas.getContext('2d');

    const btnToggle = document.getElementById('btn-toggle-view');
    const viewLabel = document.getElementById('view-label');
    const btnSleep = document.getElementById('btn-sleep');
    const btnReset = document.getElementById('btn-reset');

    const statusDot = document.getElementById('status-dot');
    const stateBadge = document.getElementById('state-badge');
    const sleepBanner = document.getElementById('sleep-banner');
    const sleepCountdown = document.getElementById('sleep-countdown');

    const surpriseVal = document.getElementById('surprise-val');
    const colonyVal = document.getElementById('colony-val');
    const fatigueBar = document.getElementById('fatigue-bar');
    const netLabel = document.getElementById('net-label');
    const diskLabel = document.getElementById('disk-label');
    const cpuLabel = document.getElementById('cpu-label');
    const audioLabel = document.getElementById('audio-label');

    const simNetBtn = document.getElementById('sim-net');
    const simDiskBtn = document.getElementById('sim-disk');
    const simCpuBtn = document.getElementById('sim-cpu');
    const simAudioBtn = document.getElementById('sim-audio');

    const sliderNoise = document.getElementById('slider-noise');
    const noiseVal = document.getElementById('noise-val');

    const ctxMenu = document.getElementById('ctx-menu');
    const ctxToggleView = document.getElementById('ctx-toggle-view');
    const ctxToggleGlass = document.getElementById('ctx-toggle-glass');
    const ctxGlassMark = document.getElementById('ctx-glass-mark');
    const ctxNextScreen = document.getElementById('ctx-next-screen');
    const ctxRecall = document.getElementById('ctx-recall');
    const ctxInduceSleep = document.getElementById('ctx-induce-sleep');

    const engine = new PrimordialSoupEngine();
    const renderer = new DualViewRenderer(simCanvas, engine, { isDesktopFloating });

    let glassTankMode = true;
    let simStormTimer = 0;
    let simAudioTimer = 0;

    function syncViewUI() {
      const isPixel = renderer.mode === 'pixel';
      document.body.classList.toggle('mode-pixel', isPixel);
      document.body.classList.toggle('mode-observatory', !isPixel);
      document.body.classList.toggle('pure-transparent', !glassTankMode);
      viewLabel.textContent = isPixel ? '🔬 科研观测台' : '🐟 像素鱼缸';
      ctxToggleView.textContent = isPixel ? '🔬 切换科研观测台 (Tab)' : '🐟 切回像素鱼缸 (Tab)';

      if (isDesktopFloating && window.pywebview && window.pywebview.api && window.pywebview.api.set_observatory_mode) {
        window.pywebview.api.set_observatory_mode(!isPixel);
      }
      requestAnimationFrame(() => renderer.resize());
    }

    function toggleView() {
      renderer.toggleMode();
      syncViewUI();
    }

    btnToggle.addEventListener('click', toggleView);
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        toggleView();
      } else if ((e.key === 'r' || e.key === 'R') && isDesktopFloating) {
        if (window.pywebview && window.pywebview.api && window.pywebview.api.reset_position) {
          window.pywebview.api.reset_position();
        }
      } else if (e.key === 'Escape') {
        ctxMenu.classList.add('hidden');
      }
    });

    // 右键菜单
    window.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      ctxToggleGlass.style.display = isDesktopFloating ? 'flex' : 'none';
      ctxNextScreen.style.display = isDesktopFloating ? 'flex' : 'none';
      ctxRecall.style.display = isDesktopFloating ? 'flex' : 'none';
      ctxGlassMark.textContent = glassTankMode ? '✓' : '';
      const mx = Math.min(e.clientX, window.innerWidth - 205);
      const my = Math.min(e.clientY, window.innerHeight - 175);
      ctxMenu.style.left = `${Math.max(8, mx)}px`;
      ctxMenu.style.top = `${Math.max(8, my)}px`;
      ctxMenu.classList.remove('hidden');
    });

    window.addEventListener('pointerdown', (e) => {
      if (!ctxMenu.contains(e.target)) ctxMenu.classList.add('hidden');
    });

    ctxToggleView.addEventListener('click', () => {
      ctxMenu.classList.add('hidden');
      toggleView();
    });

    ctxToggleGlass.addEventListener('click', () => {
      glassTankMode = !glassTankMode;
      renderer.setGlassTankMode(glassTankMode);
      ctxMenu.classList.add('hidden');
      syncViewUI();
    });

    ctxNextScreen.addEventListener('click', () => {
      ctxMenu.classList.add('hidden');
      if (window.pywebview && window.pywebview.api && window.pywebview.api.move_to_next_screen) {
        window.pywebview.api.move_to_next_screen();
      }
    });

    ctxRecall.addEventListener('click', () => {
      ctxMenu.classList.add('hidden');
      if (window.pywebview && window.pywebview.api && window.pywebview.api.reset_position) {
        window.pywebview.api.reset_position();
      }
    });

    ctxInduceSleep.addEventListener('click', () => {
      ctxMenu.classList.add('hidden');
      engine.induceSleep();
    });

    btnSleep.addEventListener('click', () => engine.induceSleep());
    btnReset.addEventListener('click', () => engine.init());

    sliderNoise.addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      engine.noiseSigma = v;
      noiseVal.textContent = v.toFixed(2);
    });

    // 科研观测台模拟按钮
    simNetBtn.addEventListener('click', () => {
      engine.spawnFood('plankton', 4);
      netLabel.textContent = '网卡: 模拟流量';
    });

    simDiskBtn.addEventListener('click', () => {
      engine.spawnFood('crumb', 4);
      diskLabel.textContent = '硬盘: 模拟保存';
    });

    simCpuBtn.addEventListener('click', () => {
      simStormTimer = 6.0;
      engine.cpuStorm = true;
      engine.cpuLoad = 0.85;
      engine.spawnFood('heat_bubble', 5);
      cpuLabel.textContent = 'CPU: 85% (模拟)';
    });

    simAudioBtn.addEventListener('click', () => {
      simAudioTimer = 5.0;
    });

    // 顶部拖条移动玻璃缸位置（无边界限制，可自由拖往双屏）
    let isBarDragging = false;
    let lastBarX = 0;
    let lastBarY = 0;

    tankDragBar.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      isBarDragging = true;
      lastBarX = e.screenX;
      lastBarY = e.screenY;
    });

    window.addEventListener('pointermove', (e) => {
      if (!isBarDragging) return;
      const dx = e.screenX - lastBarX;
      const dy = e.screenY - lastBarY;
      lastBarX = e.screenX;
      lastBarY = e.screenY;
      if ((Math.abs(dx) > 0 || Math.abs(dy) > 0) && window.pywebview && window.pywebview.api && window.pywebview.api.move_by) {
        window.pywebview.api.move_by(dx, dy);
      }
    });

    window.addEventListener('pointerup', () => {
      isBarDragging = false;
    });

    // 鱼缸内左键轻点 -> 敲玻璃互动
    simCanvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const w = renderer.screenToWorld(e.clientX, e.clientY);
      renderer.setPointerWorld(w.x, w.y);
      engine.tapGlass(w.x, w.y);
    });

    window.addEventListener('resize', () => renderer.resize());

    function updateStatusBadge() {
      statusDot.classList.remove('sleeping', 'storm');
      stateBadge.classList.remove('sleeping', 'storm');

      const count = engine.organisms.length;
      colonyVal.textContent = `${count} 只`;

      if (engine.isSleeping) {
        stateBadge.textContent = '夜间深海休眠中';
        stateBadge.classList.add('sleeping');
        statusDot.classList.add('sleeping');
      } else if (engine.isMergedStorm) {
        stateBadge.textContent = '巨灵合体 · 吞噬热潮';
        stateBadge.classList.add('storm');
        statusDot.classList.add('storm');
      } else {
        stateBadge.textContent = `群落巡游 · ${count} 只`;
      }
    }

    engine.onSleepStart = () => {
      sleepBanner.classList.remove('hidden');
      updateStatusBadge();
    };

    engine.onSleepEnd = () => {
      sleepBanner.classList.add('hidden');
      updateStatusBadge();
    };

    if (window.location.protocol.startsWith('http')) {
      try {
        const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${wsProto}//${window.location.host}/ws`);
        ws.onmessage = (evt) => {
          try {
            const msg = JSON.parse(evt.data);
            if (simStormTimer > 0) msg.cpu_storm = true;
            if (simAudioTimer > 0) {
              delete msg.audio_low;
              delete msg.audio_mid;
              delete msg.audio_high;
            }
            engine.ingestTelemetry(msg);
            if (msg.theme) renderer.setTheme(msg.theme);
            if (typeof msg.net_kb === 'number') netLabel.textContent = `网卡: ${msg.net_kb.toFixed(0)} KB/s`;
            if (typeof msg.disk_write_kb === 'number') diskLabel.textContent = `硬盘: ${msg.disk_write_kb.toFixed(0)} KB/s`;
            if (typeof msg.cpu === 'number' && simStormTimer <= 0) cpuLabel.textContent = `CPU: ${msg.cpu.toFixed(0)}%`;
            if (typeof msg.audio_low === 'number' && simAudioTimer <= 0) {
              const pct = Math.round(Math.max(msg.audio_low, msg.audio_mid || 0, msg.audio_high || 0) * 100);
              const src = msg.audio_source === 'system' ? '内录' : msg.audio_source === 'mic' ? '麦' : '静音';
              audioLabel.textContent = `音浪(${src}): ${pct}%`;
            }
          } catch (_) {}
        };
      } catch (_) {}
    }

    function drawSparkline() {
      const w = sparkCanvas.width;
      const h = sparkCanvas.height;
      const hist = engine.surpriseHistory;

      sparkCtx.clearRect(0, 0, w, h);
      sparkCtx.beginPath();
      for (let i = 0; i < hist.length; i++) {
        const x = (i / (hist.length - 1)) * w;
        const norm = Math.min(1, hist[i] / 1.0);
        const y = h - 4 - norm * (h - 10);
        if (i === 0) sparkCtx.moveTo(x, y);
        else sparkCtx.lineTo(x, y);
      }
      sparkCtx.strokeStyle = engine.isMergedStorm ? '#fb7185' : '#38bdf8';
      sparkCtx.lineWidth = 2;
      sparkCtx.stroke();
    }

    let lastTime = performance.now();
    function loop(now) {
      const dtReal = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (simStormTimer > 0) {
        simStormTimer = Math.max(0, simStormTimer - dtReal);
        if (simStormTimer === 0) {
          engine.cpuStorm = false;
          engine.cpuLoad = 0.15;
        }
      }

      if (simAudioTimer > 0) {
        simAudioTimer = Math.max(0, simAudioTimer - dtReal);
        const beat = Math.pow(Math.max(0, Math.sin(now * 0.008)), 4);
        const mid = 0.4 + 0.5 * Math.sin(now * 0.004);
        const high = Math.pow(Math.max(0, Math.cos(now * 0.012)), 6);
        engine.ingestTelemetry({ audio_low: beat, audio_mid: mid, audio_high: high });
        audioLabel.textContent = `音浪(模拟): ${Math.round(beat * 100)}%`;
        if (simAudioTimer === 0) {
          engine.ingestTelemetry({ audio_low: 0, audio_mid: 0, audio_high: 0 });
          audioLabel.textContent = '音浪: 0%';
        }
      }

      engine.stepFrame(dtReal);
      renderer.render();
      updateStatusBadge();

      surpriseVal.textContent = engine.surprise.toFixed(2);
      fatigueBar.style.width = `${Math.round(engine.fatigue)}%`;

      if (engine.isSleeping) {
        const rem = Math.max(0, engine.sleepDuration - engine.sleepTimer);
        sleepCountdown.textContent = `${rem.toFixed(1)}s`;
      }

      if (renderer.mode === 'observatory' && engine.frameCount % 2 === 0) {
        drawSparkline();
      }

      requestAnimationFrame(loop);
    }

    syncViewUI();
    requestAnimationFrame(loop);
  });
})(window);

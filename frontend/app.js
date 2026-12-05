/**
 * Markov-Symbiont — 主应用控制器 (v3)
 * 支持：右键菜单（双视图/自动跟随窗口/诱导睡眠）、文件拖拽香农信息熵投喂、
 *       全局鼠标锁相与游走、心流 0.1Hz 安抚、以及克拉尼神经化石标本馆。
 */
(function (global) {
  'use strict';

  const { PrimordialSoupEngine, DualViewRenderer, generateChladniFossil } = global.MarkovSymbiont;

  function computeShannonEntropy(uint8Bytes) {
    const len = uint8Bytes.length;
    if (len === 0) return 0;
    const counts = new Uint32Array(256);
    for (let i = 0; i < len; i++) counts[uint8Bytes[i]]++;
    let entropy = 0;
    for (let b = 0; b < 256; b++) {
      if (counts[b] === 0) continue;
      const p = counts[b] / len;
      entropy -= p * Math.log2(p);
    }
    return entropy;
  }

  document.addEventListener('DOMContentLoaded', () => {
    const params = new URLSearchParams(window.location.search);
    const isDesktopFloating = params.get('desktop') === '1';

    if (isDesktopFloating) {
      document.documentElement.classList.add('desktop-transparent');
      document.body.classList.add('desktop-floating');
    }

    const simCanvas = document.getElementById('sim-canvas');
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
    const fatigueVal = document.getElementById('fatigue-val');
    const fatigueBar = document.getElementById('fatigue-bar');
    const closedLabel = document.getElementById('closed-label');
    const lockLabel = document.getElementById('lock-label');
    const hwLabel = document.getElementById('hw-label');

    const sliderNoise = document.getElementById('slider-noise');
    const noiseVal = document.getElementById('noise-val');
    const sliderPerturb = document.getElementById('slider-perturb');
    const perturbVal = document.getElementById('perturb-val');

    const fossilGrid = document.getElementById('fossil-grid');
    const fossilCount = document.getElementById('fossil-count');

    const ctxMenu = document.getElementById('ctx-menu');
    const ctxToggleView = document.getElementById('ctx-toggle-view');
    const ctxAutoFollow = document.getElementById('ctx-auto-follow');
    const ctxFollowMark = document.getElementById('ctx-follow-mark');
    const ctxRecall = document.getElementById('ctx-recall');
    const ctxInduceSleep = document.getElementById('ctx-induce-sleep');

    const engine = new PrimordialSoupEngine();
    const renderer = new DualViewRenderer(simCanvas, engine, { isDesktopFloating });

    let autoFollowWindow = false;
    let fossils = [];

    function renderFossils() {
      fossilCount.textContent = `${fossils.length} 枚`;
      if (fossils.length === 0) {
        fossilGrid.innerHTML = '<p class="fossil-empty">完成一次 REM 睡眠即可凝结当日克拉尼晶体</p>';
        return;
      }
      fossilGrid.innerHTML = '';
      for (const f of fossils) {
        const item = document.createElement('div');
        item.className = 'fossil-item';
        item.title = `${f.timestamp} · 模态 (${f.n},${f.m}) · 熵 ${f.entropy_avg} · CPU ${f.cpu_avg}%`;
        item.innerHTML = `<img src="${f.data_url}" alt="fossil" /><span>${f.timestamp}</span>`;
        fossilGrid.appendChild(item);
      }
    }

    async function loadFossils() {
      if (window.location.protocol.startsWith('http')) {
        try {
          const resp = await fetch('/api/fossils');
          if (resp.ok) {
            const data = await resp.json();
            fossils = data.fossils || [];
            renderFossils();
            return;
          }
        } catch (_) {}
      }
      try {
        fossils = JSON.parse(localStorage.getItem('markov_fossils') || '[]');
      } catch (_) {
        fossils = [];
      }
      renderFossils();
    }

    async function saveFossil(fossil) {
      fossils.unshift(fossil);
      fossils = fossils.slice(0, 36);
      renderFossils();

      if (window.location.protocol.startsWith('http')) {
        try {
          await fetch('/api/fossils', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(fossil)
          });
          return;
        } catch (_) {}
      }
      try {
        localStorage.setItem('markov_fossils', JSON.stringify(fossils));
      } catch (_) {}
    }

    function notifyDesktopViewChange(isObservatory) {
      if (!isDesktopFloating) return;
      if (window.pywebview && window.pywebview.api && window.pywebview.api.set_observatory_mode) {
        window.pywebview.api.set_observatory_mode(isObservatory);
      }
    }

    function syncViewUI() {
      const isPixel = renderer.mode === 'pixel';
      document.body.classList.toggle('mode-pixel', isPixel);
      document.body.classList.toggle('mode-observatory', !isPixel);
      viewLabel.textContent = isPixel ? '🔬 科研观测台' : '👾 像素灵模式';
      ctxToggleView.textContent = isPixel ? '🔬 切换科研观测台 (Tab)' : '👾 切回像素灵模式 (Tab)';
      notifyDesktopViewChange(!isPixel);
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

    // 右键菜单逻辑
    simCanvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      ctxAutoFollow.style.display = isDesktopFloating ? 'flex' : 'none';
      ctxRecall.style.display = isDesktopFloating ? 'flex' : 'none';
      ctxFollowMark.textContent = autoFollowWindow ? '✓' : '';
      const mx = Math.min(e.clientX, window.innerWidth - 200);
      const my = Math.min(e.clientY, window.innerHeight - 140);
      ctxMenu.style.left = `${Math.max(8, mx)}px`;
      ctxMenu.style.top = `${Math.max(8, my)}px`;
      ctxMenu.classList.remove('hidden');
    });

    window.addEventListener('pointerdown', (e) => {
      if (!ctxMenu.contains(e.target)) {
        ctxMenu.classList.add('hidden');
      }
    });

    ctxToggleView.addEventListener('click', () => {
      ctxMenu.classList.add('hidden');
      toggleView();
    });

    ctxAutoFollow.addEventListener('click', () => {
      autoFollowWindow = !autoFollowWindow;
      ctxFollowMark.textContent = autoFollowWindow ? '✓' : '';
      ctxMenu.classList.add('hidden');
      if (window.pywebview && window.pywebview.api && window.pywebview.api.set_auto_follow) {
        window.pywebview.api.set_auto_follow(autoFollowWindow);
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
    btnReset.addEventListener('click', () => {
      engine.init();
      engine.fatigue = 0;
    });

    sliderNoise.addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      engine.noiseSigma = v;
      noiseVal.textContent = v.toFixed(2);
    });

    sliderPerturb.addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      engine.perturbationStrength = v;
      perturbVal.textContent = v.toFixed(2);
    });

    // 文件拖拽投喂：计算香农信息熵并喂给小灵体
    simCanvas.addEventListener('dragover', (e) => {
      e.preventDefault();
      renderer.setDragOver(true);
    });

    simCanvas.addEventListener('dragleave', () => {
      renderer.setDragOver(false);
    });

    simCanvas.addEventListener('drop', async (e) => {
      e.preventDefault();
      renderer.setDragOver(false);
      const files = e.dataTransfer && e.dataTransfer.files;
      if (!files || files.length === 0) return;

      const file = files[0];
      const slice = file.slice(0, 262144); // 读取前 256KB 计算信息熵，不修改原文件
      const buf = await slice.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const H = computeShannonEntropy(bytes);
      engine.ingestFileEntropy(H, file.size);
    });

    // 鼠标交互：普通模式点击/拖拽扰动；桌面悬浮像素模式按住拖动窗口，短点戳击
    let isPointerDown = false;
    let dragStartScreenX = 0;
    let dragStartScreenY = 0;
    let didWindowDrag = false;

    simCanvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      isPointerDown = true;
      didWindowDrag = false;
      dragStartScreenX = e.screenX;
      dragStartScreenY = e.screenY;

      if (isDesktopFloating && window.pywebview && window.pywebview.api && window.pywebview.api.set_dragging) {
        window.pywebview.api.set_dragging(true);
      }

      const w = renderer.screenToWorld(e.clientX, e.clientY);
      renderer.setPointerWorld(w.x, w.y);

      if (!(isDesktopFloating && renderer.mode === 'pixel')) {
        engine.applyPerturbation(w.x, w.y, 1.2);
      }
    });

    window.addEventListener('pointermove', (e) => {
      const w = renderer.screenToWorld(e.clientX, e.clientY);
      renderer.setPointerWorld(w.x, w.y);
      engine.trackPointerRhythm(w.x, w.y);

      if (!isPointerDown) return;

      if (isDesktopFloating && renderer.mode === 'pixel') {
        const dx = e.screenX - dragStartScreenX;
        const dy = e.screenY - dragStartScreenY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
          didWindowDrag = true;
        }
      } else {
        engine.applyPerturbation(w.x, w.y, 0.45);
      }
    });

    window.addEventListener('pointerup', (e) => {
      if (isPointerDown && isDesktopFloating && window.pywebview && window.pywebview.api && window.pywebview.api.set_dragging) {
        window.pywebview.api.set_dragging(false);
      }
      if (isPointerDown && isDesktopFloating && renderer.mode === 'pixel' && !didWindowDrag) {
        const w = renderer.screenToWorld(e.clientX, e.clientY);
        engine.applyPerturbation(w.x, w.y, 1.2);
      }
      isPointerDown = false;
    });

    window.addEventListener('resize', () => renderer.resize());

    function updateStatusBadge() {
      statusDot.classList.remove('sleeping', 'surprised', 'crystal');
      stateBadge.classList.remove('sleeping', 'crystal');

      if (engine.isSleeping) {
        stateBadge.textContent = 'REM 睡眠中';
        stateBadge.classList.add('sleeping');
        statusDot.classList.add('sleeping');
      } else if (engine.phase === 'crystal') {
        stateBadge.textContent = '死晶体闭锁';
        stateBadge.classList.add('crystal');
        statusDot.classList.add('crystal');
      } else if (engine.phase === 'dissolve') {
        stateBadge.textContent = '边界溶解 · 探测中';
      } else if (engine.isCursorCaptured) {
        stateBadge.textContent = '节律锁相 · 已捕获';
      } else if (engine.isFlowAnxious) {
        stateBadge.textContent = '心流锚点 · 0.1Hz安抚';
      } else {
        stateBadge.textContent = '弹性稳态';
        statusDot.classList.toggle('surprised', engine.surprise > 0.38);
      }
    }

    engine.onSleepStart = () => {
      sleepBanner.classList.remove('hidden');
      updateStatusBadge();
    };

    engine.onSleepEnd = () => {
      sleepBanner.classList.add('hidden');
      updateStatusBadge();
      const fossil = generateChladniFossil(engine);
      saveFossil(fossil);
    };

    // 桌面端硬件脉搏、全局鼠标、应用切换频率与窗口挤压 WebSocket
    if (window.location.protocol.startsWith('http')) {
      try {
        const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${wsProto}//${window.location.host}/ws`);
        ws.onmessage = (evt) => {
          try {
            const msg = JSON.parse(evt.data);
            if (typeof msg.cpu === 'number') {
              engine.applyHardwarePulse(msg.cpu, msg.net || 0);
              hwLabel.textContent = `系统脉搏: CPU ${msg.cpu.toFixed(0)}% · 切窗 ${msg.app_switches_30s || 0}/30s`;
            }
            if (typeof msg.app_switches_30s === 'number') {
              engine.setFlowState(msg.app_switches_30s);
            }
            if (typeof msg.squeeze_x === 'number') {
              engine.setExternalSqueeze(msg.squeeze_x, msg.squeeze_y);
            }
            if (msg.mouse_rel && isDesktopFloating) {
              renderer.setPointerWorld(msg.mouse_rel.x, msg.mouse_rel.y);
              engine.trackPointerRhythm(msg.mouse_rel.x, msg.mouse_rel.y);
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
      sparkCtx.strokeStyle = engine.phase === 'crystal'
        ? '#93c5fd'
        : engine.surprise > 0.38 ? '#fb7185' : '#38bdf8';
      sparkCtx.lineWidth = 2;
      sparkCtx.stroke();
    }

    let lastTime = performance.now();
    let evasionCooldown = 0;
    let stateSyncCooldown = 0;

    function loop(now) {
      const dtReal = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      engine.stepFrame(dtReal);
      renderer.render();
      updateStatusBadge();

      surpriseVal.textContent = engine.surprise.toFixed(2);
      const fatPct = Math.round(engine.fatigue);
      fatigueVal.textContent = `${fatPct}%`;
      fatigueBar.style.width = `${fatPct}%`;

      const closedPct = Math.round((engine.activeClosedCount / engine.N) * 100);
      closedLabel.innerHTML = `闭合外膜: <strong>${engine.activeClosedCount}/128 (${closedPct}%)</strong>`;
      lockLabel.textContent = `锁相度: ${Math.round(engine.phaseLockScore * 100)}%`;

      if (engine.isSleeping) {
        const rem = Math.max(0, engine.sleepDuration - engine.sleepTimer);
        sleepCountdown.textContent = `${rem.toFixed(1)}s`;
      }

      if (renderer.mode === 'observatory' && engine.frameCount % 2 === 0) {
        drawSparkline();
      }

      // 同步状态给 Python 桌面端（用于探测游走、死晶体锁定）
      if (isDesktopFloating) {
        stateSyncCooldown -= dtReal;
        if (stateSyncCooldown <= 0) {
          stateSyncCooldown = 0.25;
          if (window.pywebview && window.pywebview.api && window.pywebview.api.set_engine_state) {
            window.pywebview.api.set_engine_state(engine.phase, engine.isSleeping);
          }
        }

        if (renderer.mode === 'pixel' && !isPointerDown) {
          evasionCooldown -= dtReal;
          if (evasionCooldown <= 0) {
            evasionCooldown = 0.08;
            const ai = engine.getActiveInferenceVector();
            if (Math.hypot(ai.evadeX, ai.evadeY) > 0.15) {
              if (window.pywebview && window.pywebview.api && window.pywebview.api.nudge_window) {
                window.pywebview.api.nudge_window(ai.evadeX * 4.5, ai.evadeY * 4.5);
              }
            }
          }
        }
      }

      requestAnimationFrame(loop);
    }

    loadFossils();
    syncViewUI();
    requestAnimationFrame(loop);
  });
})(window);

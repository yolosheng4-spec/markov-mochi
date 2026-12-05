/**
 * Markov-Symbiont — Dual-View Renderer (v2)
 * 1. 128x128 Procedural 2D SDF Antigravity Arch Spirit:
 *    - Transparent background support for macOS Desktop Floating Mode (?desktop=1)
 *    - Boundary Phase Transitions: Elastic | Crystal Lock (jagged shell) | Dissolve (scan ripples)
 *    - Rhythm Phase-Locking & Cursor Capture halo
 *    - REM Sleep Load-Spectrum Geometric Totem
 * 2. Research Observatory Mode (High-DPI vector topology + Markov Blanket hull)
 */
(function (global) {
  'use strict';

  const PIXEL_SIZE = 128;
  const PIXEL_WORLD_RANGE = 2.6;
  const OBS_WORLD_RANGE = 2.6;

  const PALETTE = {
    charcoal: '#0a0c10',
    void: '#0b0f19',
    membraneCyan: '#38bdf8',
    coreGlow: '#f8fafc',
    surpriseCoral: '#fb7185',
    activeViolet: '#818cf8'
  };

  const JELLY_ICE = {
    highlight: [224, 242, 254], // #E0F2FE
    body: [56, 189, 248],       // #38BDF8
    shadow: [30, 64, 175],      // #1E40AF
    outline: [11, 17, 32]       // #0B1120
  };

  const JELLY_CORAL = {
    highlight: [255, 228, 230],
    body: [251, 113, 133],      // #FB7185
    shadow: [190, 18, 60]       // #BE123C
  };

  const JELLY_CRYSTAL = {
    highlight: [147, 197, 253], // #93C5FD
    body: [30, 58, 138],        // #1E3A8A
    shadow: [15, 23, 42],       // #0F172A
    outline: [2, 6, 23]
  };

  const JELLY_SLEEP = {
    highlight: [165, 180, 252],
    body: [99, 102, 241],       // #6366F1
    shadow: [55, 48, 163],      // #3730A3
    outline: [11, 17, 32]
  };

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function lerpRGB(c1, c2, t) {
    return [
      Math.round(lerp(c1[0], c2[0], t)),
      Math.round(lerp(c1[1], c2[1], t)),
      Math.round(lerp(c1[2], c2[2], t))
    ];
  }

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function sdCircle(px, py, cx, cy, r) {
    return Math.hypot(px - cx, py - cy) - r;
  }

  function sdCapsule(px, py, ax, ay, bx, by, r) {
    const pax = px - ax, pay = py - ay;
    const bax = bx - ax, bay = by - ay;
    const baSq = bax * bax + bay * bay || 1e-6;
    const h = clamp((pax * bax + pay * bay) / baSq, 0, 1);
    return Math.hypot(pax - bax * h, pay - bay * h) - r;
  }

  function smin(a, b, k) {
    const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1);
    return lerp(b, a, h) - k * h * (1 - h);
  }

  function smax(a, b, k) {
    return -smin(-a, -b, k);
  }

  function sdArchSpirit(lx, ly, finOffset, isCrystal) {
    const dome = sdCircle(lx, ly, 0, -4.5, 15.0);
    const leftFoot = sdCapsule(lx, ly, -9.2, -2.0, -10.5, 15.5, 5.8);
    const rightFoot = sdCapsule(lx, ly, 9.2, -2.0, 10.5, 15.5, 5.8);
    let body = smin(dome, smin(leftFoot, rightFoot, 4.5), 4.0);

    const leftFin = sdCapsule(lx, ly, -13.5, 1.5, -18.8, 4.5 + finOffset, 2.8);
    const rightFin = sdCapsule(lx, ly, 13.5, 1.5, 18.8, 4.5 + finOffset, 2.8);
    body = smin(body, smin(leftFin, rightFin, 1.5), 2.2);

    const archCutout = sdCircle(lx, ly, 0, 21.8, 9.4);
    body = smax(body, -archCutout, 2.2);

    if (isCrystal) {
      // Jagged crystalline shell facets around perimeter
      const ang = Math.atan2(ly, lx);
      const spikes = Math.abs(Math.sin(ang * 7.0)) * 2.1;
      body -= spikes;
    }

    return body;
  }

  function convexHull(points) {
    if (points.length < 3) return points;
    const pts = points.slice().sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

    const lower = [];
    for (let i = 0; i < pts.length; i++) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], pts[i]) <= 0) {
        lower.pop();
      }
      lower.push(pts[i]);
    }

    const upper = [];
    for (let i = pts.length - 1; i >= 0; i--) {
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], pts[i]) <= 0) {
        upper.pop();
      }
      upper.push(pts[i]);
    }

    lower.pop();
    upper.pop();
    return lower.concat(upper);
  }

  class DualViewRenderer {
    constructor(canvas, engine, options = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.engine = engine;
      this.mode = 'pixel';
      this.isDesktopFloating = Boolean(options.isDesktopFloating);

      this.pixelCanvas = document.createElement('canvas');
      this.pixelCanvas.width = PIXEL_SIZE;
      this.pixelCanvas.height = PIXEL_SIZE;
      this.pixelCtx = this.pixelCanvas.getContext('2d');
      this.pixelImage = this.pixelCtx.createImageData(PIXEL_SIZE, PIXEL_SIZE);
      this.sdfField = new Float32Array(PIXEL_SIZE * PIXEL_SIZE);

      // Jelly spring rig
      this.jellyX = 0;
      this.jellyY = 0;
      this.jellyVx = 0;
      this.jellyVy = 0;
      this.squashX = 1.0;
      this.squashVel = 0;
      this.tilt = 0;
      this._seenShockwaves = new WeakSet();

      this.smoothSurpriseTint = 0;
      this.pointerWorldX = 0;
      this.pointerWorldY = 0;
      this.hasPointer = false;
      this.isDragOver = false;

      this.width = 600;
      this.height = 600;
      this.dpr = 1;
      this.resize();
    }

    setMode(mode) {
      this.mode = mode === 'observatory' ? 'observatory' : 'pixel';
    }

    toggleMode() {
      this.mode = this.mode === 'pixel' ? 'observatory' : 'pixel';
      return this.mode;
    }

    setPointerWorld(wx, wy) {
      this.pointerWorldX = wx;
      this.pointerWorldY = wy;
      this.hasPointer = true;
    }

    setDragOver(flag) {
      this.isDragOver = Boolean(flag);
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = Math.max(120, Math.floor(rect.width));
      this.height = Math.max(120, Math.floor(rect.height));
      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
    }

    screenToWorld(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((clientY - rect.top) / rect.height) * 2 - 1;
      const aspect = rect.width / rect.height;
      const range = this.mode === 'pixel' ? PIXEL_WORLD_RANGE : OBS_WORLD_RANGE;
      return {
        x: nx * range * (aspect > 1 ? aspect : 1),
        y: ny * range * (aspect < 1 ? 1 / aspect : 1)
      };
    }

    _worldToCanvas(wx, wy, w, h, range) {
      const minDim = Math.min(w, h);
      const scale = minDim / (range * 2);
      return {
        x: w * 0.5 + wx * scale,
        y: h * 0.5 + wy * scale
      };
    }

    _updateJellyPhysics() {
      const eng = this.engine;
      const isCrystal = eng.phase === 'crystal';

      if (isCrystal) {
        // Immovable crystal lock
        this.jellyX = lerp(this.jellyX, 0, 0.2);
        this.jellyY = lerp(this.jellyY, 0, 0.2);
        this.jellyVx = 0;
        this.jellyVy = 0;
        this.squashX = lerp(this.squashX, 1.0, 0.25);
        this.squashVel = 0;
        this.tilt = lerp(this.tilt, 0, 0.2);
        return;
      }

      for (const sw of eng.shockwaves) {
        if (!this._seenShockwaves.has(sw)) {
          this._seenShockwaves.add(sw);
          const anchor = eng.getBodyAnchor();
          const dx = anchor.x - sw.x;
          const dy = anchor.y - sw.y;
          const dist = Math.max(0.2, Math.hypot(dx, dy));
          const impulse = 1.8 * eng.perturbationStrength;
          this.jellyVx += (dx / dist) * impulse;
          this.jellyVy += (dy / dist) * impulse;
          this.squashVel += (Math.abs(dx) > Math.abs(dy) ? -2.4 : 2.4);
        }
      }

      const anchor = eng.getBodyAnchor();
      const targetX = clamp(anchor.x * 4.0, -10, 10);
      const targetY = clamp(anchor.y * 4.0, -10, 10);

      this.jellyVx = (this.jellyVx + (targetX - this.jellyX) * 0.09) * 0.84;
      this.jellyVy = (this.jellyVy + (targetY - this.jellyY) * 0.09) * 0.84;
      this.jellyX = clamp(this.jellyX + this.jellyVx, -18, 18);
      this.jellyY = clamp(this.jellyY + this.jellyVy, -16, 16);

      this.squashVel = (this.squashVel + (1.0 - this.squashX) * 0.14) * 0.80;
      const targetSqueeze = eng.externalSqueezeX || 1.0;
      this.squashX = clamp((this.squashX + this.squashVel) * 0.85 + targetSqueeze * 0.15, 0.74, 1.28);

      let targetTilt = 0;
      if (this.hasPointer && !eng.isSleeping) {
        targetTilt = clamp((this.pointerWorldX - anchor.x) * 0.06, -0.14, 0.14);
      }
      this.tilt = lerp(this.tilt, targetTilt, 0.08);
    }

    render() {
      if (this.mode === 'pixel') {
        this._renderPixelPet();
      } else {
        this._renderObservatory();
      }
    }

    _renderPixelPet() {
      const pctx = this.pixelCtx;
      const eng = this.engine;
      const isCrystal = eng.phase === 'crystal';
      const isDissolve = eng.phase === 'dissolve';
      const highSurprise = !isCrystal && eng.surprise > 0.38;

      this._updateJellyPhysics();

      const breathSpeed = eng.isSleeping
        ? 0.022
        : isCrystal
          ? 0.0
          : eng.isFlowAnxious
            ? 0.0105 // 0.1 Hz deep calming breath
            : 0.045;
      const breathPhase = eng.isCursorCaptured ? eng.corePhase : eng.frameCount * breathSpeed;
      const bobY = isCrystal ? 0 : Math.sin(breathPhase) * (eng.isSleeping ? 1.4 : eng.isFlowAnxious ? 2.8 : 2.2);
      const finOffset = isCrystal ? 0 : Math.sin(breathPhase - 0.8) * 1.4;

      const targetTint = (!eng.isSleeping && !isCrystal && eng.surprise > 0.30)
        ? Math.min(1, (eng.surprise - 0.30) / 0.40)
        : 0;
      this.smoothSurpriseTint = this.smoothSurpriseTint * 0.86 + targetTint * 0.14;

      // 1. Background: completely transparent in desktop floating mode, charcoal + grid in web mode
      const data = this.pixelImage.data;
      if (this.isDesktopFloating) {
        data.fill(0);
      } else {
        for (let y = 0; y < PIXEL_SIZE; y++) {
          const yGrid = (y & 7) === 0;
          for (let x = 0; x < PIXEL_SIZE; x++) {
            const idx = (y * PIXEL_SIZE + x) * 4;
            const isGrid = yGrid || (x & 7) === 0;
            data[idx] = isGrid ? 14 : 10;
            data[idx + 1] = isGrid ? 17 : 12;
            data[idx + 2] = isGrid ? 24 : 16;
            data[idx + 3] = 255;
          }
        }
      }

      // 2. Transform
      let shakeX = 0, shakeY = 0;
      if (highSurprise && !eng.isSleeping) {
        shakeX = (Math.random() - 0.5) * 2.2;
        shakeY = (Math.random() - 0.5) * 2.2;
      }

      const cx = PIXEL_SIZE * 0.5 + this.jellyX + shakeX;
      const cy = PIXEL_SIZE * 0.5 + this.jellyY + bobY + shakeY;
      const invSx = 1.0 / this.squashX;
      const invSy = this.squashX;
      const cosT = Math.cos(-this.tilt);
      const sinT = Math.sin(-this.tilt);

      // 3. Evaluate 2D SDF
      const sdf = this.sdfField;
      sdf.fill(99);
      const bx0 = Math.max(1, Math.floor(cx - 30));
      const bx1 = Math.min(PIXEL_SIZE - 2, Math.ceil(cx + 30));
      const by0 = Math.max(1, Math.floor(cy - 30));
      const by1 = Math.min(PIXEL_SIZE - 2, Math.ceil(cy + 32));

      for (let y = by0; y <= by1; y++) {
        const dy = y - cy;
        const rowOff = y * PIXEL_SIZE;
        for (let x = bx0; x <= bx1; x++) {
          const dx = x - cx;
          const lx = (dx * cosT - dy * sinT) * invSx;
          const ly = (dx * sinT + dy * cosT) * invSy;
          sdf[rowOff + x] = sdArchSpirit(lx, ly, finOffset, isCrystal);
        }
      }

      // 4. Shade Body
      const tTint = this.smoothSurpriseTint;
      let cHighlight, cBody, cShadow, cOutline;
      if (isCrystal) {
        cHighlight = JELLY_CRYSTAL.highlight;
        cBody = JELLY_CRYSTAL.body;
        cShadow = JELLY_CRYSTAL.shadow;
        cOutline = JELLY_CRYSTAL.outline;
      } else if (eng.isSleeping) {
        cHighlight = JELLY_SLEEP.highlight;
        cBody = JELLY_SLEEP.body;
        cShadow = JELLY_SLEEP.shadow;
        cOutline = JELLY_SLEEP.outline;
      } else {
        cHighlight = lerpRGB(JELLY_ICE.highlight, JELLY_CORAL.highlight, tTint);
        cBody = lerpRGB(JELLY_ICE.body, JELLY_CORAL.body, tTint);
        cShadow = lerpRGB(JELLY_ICE.shadow, JELLY_CORAL.shadow, tTint);
        cOutline = JELLY_ICE.outline;
      }

      const bodyAlpha = isDissolve ? 205 : 255;

      for (let y = by0; y <= by1; y++) {
        const dy = y - cy;
        const rowOff = y * PIXEL_SIZE;
        for (let x = bx0; x <= bx1; x++) {
          const d = sdf[rowOff + x];
          const idx = (rowOff + x) * 4;

          if (d < 0) {
            const dx = x - cx;
            const lx = (dx * cosT - dy * sinT) * invSx;
            const ly = (dx * sinT + dy * cosT) * invSy;

            const dSpec = sdCapsule(lx, ly, -10.5, -8.5, -5.5, -13.5, 1.55);
            const dSpecDot = sdCircle(lx, ly, -11.5, -4.5, 0.95);
            const dShadow = sdArchSpirit(lx + 2.6, ly + 3.0, finOffset, isCrystal);

            let rgb;
            if (dSpec < 0 || dSpecDot < 0) rgb = cHighlight;
            else if (dShadow > -0.2) rgb = cShadow;
            else rgb = cBody;

            data[idx] = rgb[0];
            data[idx + 1] = rgb[1];
            data[idx + 2] = rgb[2];
            data[idx + 3] = bodyAlpha;
          } else {
            const hasBodyNeighbor =
              sdf[rowOff + (x - 1)] < 0 ||
              sdf[rowOff + (x + 1)] < 0 ||
              sdf[(y - 1) * PIXEL_SIZE + x] < 0 ||
              sdf[(y + 1) * PIXEL_SIZE + x] < 0;
            if (hasBodyNeighbor) {
              data[idx] = cOutline[0];
              data[idx + 1] = cOutline[1];
              data[idx + 2] = cOutline[2];
              data[idx + 3] = 255;
            }
          }
        }
      }

      pctx.putImageData(this.pixelImage, 0, 0);

      const localToPixel = (lx, ly) => {
        const sx = lx * this.squashX;
        const sy = ly / this.squashX;
        const cosF = Math.cos(this.tilt);
        const sinF = Math.sin(this.tilt);
        return {
          x: Math.round(cx + sx * cosF - sy * sinF),
          y: Math.round(cy + sx * sinF + sy * cosF)
        };
      };

      // 5. Boundary Dissolution: expanding 1px probing scan ripples
      if (isDissolve && !eng.isSleeping) {
        const ringR = 16 + ((eng.scanWavePhase * 14) % 36);
        const ringAlpha = Math.max(0, 1 - (ringR - 16) / 36) * 0.55;
        pctx.strokeStyle = `rgba(56, 189, 248, ${ringAlpha.toFixed(2)})`;
        pctx.lineWidth = 1;
        pctx.beginPath();
        pctx.arc(Math.round(cx), Math.round(cy), Math.round(ringR), 0, Math.PI * 2);
        pctx.stroke();
      }

      // 6. Sparse dim stardust (hidden in desktop floating mode to keep desktop clean)
      if (!this.isDesktopFloating) {
        for (let i = 0; i < eng.N; i += 2) {
          if (eng.role[i] !== 'external') continue;
          const pt = this._worldToCanvas(eng.px[i], eng.py[i], PIXEL_SIZE, PIXEL_SIZE, PIXEL_WORLD_RANGE);
          const sx = Math.round(pt.x);
          const sy = Math.round(pt.y);
          if (sx >= 0 && sx < PIXEL_SIZE && sy >= 0 && sy < PIXEL_SIZE && sdf[sy * PIXEL_SIZE + sx] > 2.5) {
            pctx.fillStyle = 'rgba(148, 163, 184, 0.28)';
            pctx.fillRect(sx, sy, 1, 1);
          }
        }
      }

      // 7. Two delicate 1px swaying pixel tendrils (stiffened in crystal mode)
      if (!isCrystal) {
        pctx.fillStyle = eng.isSleeping ? 'rgba(165, 180, 252, 0.55)' : 'rgba(186, 230, 253, 0.55)';
        for (const footX of [-10.5, 10.5]) {
          for (let step = 0; step < 5; step++) {
            const sway = Math.sin(breathPhase * 1.4 + step * 0.65 + (footX > 0 ? 1.0 : 0)) * 1.1;
            const tp = localToPixel(footX + sway, 21.5 + step * 1.5);
            pctx.fillRect(tp.x, tp.y, 1, 1);
          }
        }
      }

      // 8. Pulsing 3x3 internal core light in chest (synced to corePhase / hardware pulse)
      const corePulse = isCrystal
        ? 0.2
        : 0.45 + 0.35 * Math.sin(eng.corePhase + eng.cpuLoad * 4.0);
      const corePt = localToPixel(0, 7.5);
      pctx.fillStyle = `rgba(224, 242, 254, ${corePulse.toFixed(2)})`;
      pctx.fillRect(corePt.x - 1, corePt.y - 1, 3, 3);
      pctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, corePulse + 0.25).toFixed(2)})`;
      pctx.fillRect(corePt.x, corePt.y, 1, 1);

      // 9. REM Sleep: Geometric Standing-Wave Totem from hardware load spectrum
      if (eng.isSleeping && eng.loadSpectrumHistory.length > 0) {
        const bins = eng.loadSpectrumHistory;
        const step = Math.max(1, Math.floor(bins.length / 8));
        pctx.fillStyle = 'rgba(199, 210, 254, 0.45)';
        for (let k = 0; k < 4; k++) {
          const amp = bins[(bins.length - 1 - k * step + bins.length) % bins.length] || 0.2;
          const barW = Math.max(1, Math.round(amp * 5));
          const tpL = localToPixel(-4 - barW, 4 + k * 3);
          const tpR = localToPixel(4, 4 + k * 3);
          pctx.fillRect(tpL.x, tpL.y, barW, 1);
          pctx.fillRect(tpR.x, tpR.y, barW, 1);
        }
      }

      // 10. Expressive Facial Features
      const faceCenter = localToPixel(0, -5);
      const ex = faceCenter.x;
      const ey = faceCenter.y;
      const leftEyeX = ex - 8;
      const rightEyeX = ex + 3;

      if (isCrystal) {
        // Cold slit eyes for immovable Crystal Lock
        pctx.fillStyle = '#93C5FD';
        pctx.fillRect(leftEyeX, ey, 5, 1);
        pctx.fillRect(rightEyeX, ey, 5, 1);
      } else if (eng.isSleeping) {
        pctx.fillStyle = '#0B1120';
        const drawSleepU = (ox, oy) => {
          pctx.fillRect(ox, oy, 1, 1);
          pctx.fillRect(ox + 1, oy + 1, 3, 1);
          pctx.fillRect(ox + 4, oy, 1, 1);
        };
        drawSleepU(leftEyeX, ey);
        drawSleepU(rightEyeX, ey);
        pctx.fillRect(ex - 1, ey + 4, 2, 1);

        const zPhase = Math.floor((eng.frameCount / 26) % 10);
        const zBase = localToPixel(14, -22 - zPhase);
        pctx.fillStyle = 'rgba(224, 242, 254, 0.85)';
        pctx.fillRect(zBase.x, zBase.y, 3, 1);
        pctx.fillRect(zBase.x + 1, zBase.y + 1, 1, 1);
        pctx.fillRect(zBase.x, zBase.y + 2, 3, 1);

        pctx.fillStyle = 'rgba(224, 242, 254, 0.5)';
        pctx.fillRect(zBase.x + 5, zBase.y - 5, 3, 1);
        pctx.fillRect(zBase.x + 6, zBase.y - 4, 1, 1);
        pctx.fillRect(zBase.x + 5, zBase.y - 3, 3, 1);
      } else if (highSurprise) {
        pctx.fillStyle = '#0B1120';
        pctx.fillRect(leftEyeX, ey - 2, 2, 1);
        pctx.fillRect(leftEyeX + 2, ey - 1, 2, 2);
        pctx.fillRect(leftEyeX, ey + 1, 2, 1);

        pctx.fillRect(rightEyeX + 3, ey - 2, 2, 1);
        pctx.fillRect(rightEyeX + 1, ey - 1, 2, 2);
        pctx.fillRect(rightEyeX + 3, ey + 1, 2, 1);

        pctx.fillRect(ex - 1, ey + 3, 2, 2);
      } else {
        pctx.fillStyle = 'rgba(253, 164, 175, 0.72)';
        pctx.fillRect(leftEyeX - 2, ey + 4, 3, 2);
        pctx.fillRect(rightEyeX + 4, ey + 4, 3, 2);

        const isBlinking = (eng.frameCount % 220) > 213;
        pctx.fillStyle = '#0B1120';

        if (isBlinking) {
          pctx.fillRect(leftEyeX, ey, 5, 1);
          pctx.fillRect(rightEyeX, ey, 5, 1);
        } else {
          const drawRoundEye = (ox, oy) => {
            pctx.fillRect(ox + 1, oy - 3, 3, 1);
            pctx.fillRect(ox, oy - 2, 5, 4);
            pctx.fillRect(ox + 1, oy + 2, 3, 1);
          };
          drawRoundEye(leftEyeX, ey);
          drawRoundEye(rightEyeX, ey);

          const anchor = eng.getBodyAnchor();
          let gazeX = 1;
          let gazeY = -2;
          if (this.hasPointer) {
            const dx = this.pointerWorldX - anchor.x;
            const dy = this.pointerWorldY - anchor.y;
            gazeX = dx > 0.35 ? 2 : dx < -0.35 ? 1 : 1;
            gazeY = dy > 0.4 ? -1 : -2;
          }

          pctx.fillStyle = '#FFFFFF';
          pctx.fillRect(leftEyeX + gazeX, ey + gazeY, 2, 2);
          pctx.fillRect(rightEyeX + gazeX, ey + gazeY, 2, 2);
        }

        pctx.fillStyle = '#0B1120';
        pctx.fillRect(ex - 1, ey + 4, 2, 1);
      }

      // 11. Rhythm Phase-Locking & Cursor Capture Halo (enabled in both Web & Desktop modes)
      if (eng.isCursorCaptured && this.hasPointer) {
        const ptrPx = this._worldToCanvas(this.pointerWorldX, this.pointerWorldY, PIXEL_SIZE, PIXEL_SIZE, PIXEL_WORLD_RANGE);
        const px = Math.round(clamp(ptrPx.x, 8, PIXEL_SIZE - 8));
        const py = Math.round(clamp(ptrPx.y, 8, PIXEL_SIZE - 8));

        pctx.strokeStyle = 'rgba(224, 242, 254, 0.55)';
        pctx.lineWidth = 1;
        pctx.beginPath();
        pctx.moveTo(corePt.x, corePt.y);
        pctx.lineTo(px, py);
        pctx.stroke();

        pctx.strokeStyle = 'rgba(56, 189, 248, 0.90)';
        pctx.beginPath();
        pctx.arc(px, py, 6, 0, Math.PI * 2);
        pctx.stroke();
      }

      // 11b. Drag-Over Guiding Halo & Entropy Digestion / Flow-Anchor Aura
      if (this.isDragOver) {
        const pulse = 0.55 + 0.35 * Math.sin(eng.frameCount * 0.22);
        pctx.strokeStyle = `rgba(56, 189, 248, ${pulse.toFixed(2)})`;
        pctx.lineWidth = 1;
        pctx.setLineDash([3, 3]);
        pctx.beginPath();
        pctx.arc(Math.round(cx), Math.round(cy), 28, 0, Math.PI * 2);
        pctx.stroke();
        pctx.setLineDash([]);
      } else if (eng.entropyFlashTimer > 0) {
        const a = Math.min(1, eng.entropyFlashTimer / 1.5) * 0.8;
        const r = 18 + (1 - a) * 14;
        pctx.strokeStyle = eng.entropyType === 'high'
          ? `rgba(251, 113, 133, ${a.toFixed(2)})`
          : `rgba(224, 242, 254, ${a.toFixed(2)})`;
        pctx.lineWidth = 1.5;
        pctx.beginPath();
        pctx.arc(Math.round(cx), Math.round(cy), Math.round(r), 0, Math.PI * 2);
        pctx.stroke();
      } else if (eng.isFlowAnxious && !eng.isSleeping && !isCrystal) {
        const flowGlow = 0.25 + 0.25 * Math.sin(breathPhase);
        pctx.strokeStyle = `rgba(186, 230, 253, ${flowGlow.toFixed(2)})`;
        pctx.lineWidth = 1;
        pctx.beginPath();
        pctx.arc(Math.round(cx), Math.round(cy), 26, 0, Math.PI * 2);
        pctx.stroke();
      }

      // 12. Shockwaves
      for (const sw of eng.shockwaves) {
        const t = sw.age / sw.maxAge;
        const pt = this._worldToCanvas(sw.x, sw.y, PIXEL_SIZE, PIXEL_SIZE, PIXEL_WORLD_RANGE);
        const rad = Math.round(t * (sw.crystal ? 8 : 16));
        pctx.strokeStyle = sw.crystal
          ? `rgba(147, 197, 253, ${1 - t})`
          : `rgba(251, 113, 133, ${1 - t})`;
        pctx.lineWidth = 1;
        pctx.strokeRect(Math.round(pt.x - rad), Math.round(pt.y - rad), rad * 2, rad * 2);
      }

      // Blit 128x128 buffer to main canvas
      const ctx = this.ctx;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (this.isDesktopFloating) {
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      } else {
        ctx.fillStyle = PALETTE.charcoal;
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      }

      ctx.imageSmoothingEnabled = false;
      const size = Math.min(this.canvas.width, this.canvas.height);
      const ox = (this.canvas.width - size) * 0.5;
      const oy = (this.canvas.height - size) * 0.5;
      ctx.drawImage(this.pixelCanvas, ox, oy, size, size);
      ctx.restore();
    }

    _renderObservatory() {
      const ctx = this.ctx;
      const eng = this.engine;
      const w = this.width;
      const h = this.height;

      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      ctx.fillStyle = PALETTE.void;
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.05)';
      ctx.lineWidth = 1;
      const step = 40;
      for (let gx = (w * 0.5) % step; gx < w; gx += step) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = (h * 0.5) % step; gy < h; gy += step) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      const pts = new Array(eng.N);
      const blanketPts = [];
      for (let i = 0; i < eng.N; i++) {
        pts[i] = this._worldToCanvas(eng.px[i], eng.py[i], w, h, OBS_WORLD_RANGE);
        if (eng.role[i] === 'sensory' || eng.role[i] === 'active' || eng.role[i] === 'internal') {
          blanketPts.push(pts[i]);
        }
      }

      if (blanketPts.length >= 3) {
        const hull = convexHull(blanketPts);
        ctx.beginPath();
        ctx.moveTo(hull[0].x, hull[0].y);
        for (let i = 1; i < hull.length; i++) {
          ctx.lineTo(hull[i].x, hull[i].y);
        }
        ctx.closePath();
        ctx.fillStyle = eng.phase === 'crystal'
          ? 'rgba(30, 58, 138, 0.16)'
          : eng.isSleeping
            ? 'rgba(99, 102, 241, 0.08)'
            : eng.surprise > 0.38
              ? 'rgba(251, 113, 133, 0.08)'
              : 'rgba(56, 189, 248, 0.07)';
        ctx.fill();
        ctx.strokeStyle = eng.phase === 'crystal'
          ? 'rgba(147, 197, 253, 0.65)'
          : eng.isSleeping
            ? 'rgba(99, 102, 241, 0.45)'
            : eng.surprise > 0.38
              ? 'rgba(251, 113, 133, 0.55)'
              : 'rgba(56, 189, 248, 0.35)';
        ctx.lineWidth = eng.phase === 'crystal' ? 2.2 : 1.5;
        ctx.setLineDash((eng.isSleeping || eng.phase === 'crystal') ? [] : [5, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (eng.isSleeping && eng.wakeTrajectoryBuffer.length > 0) {
        const len = eng.wakeTrajectoryBuffer.length;
        const playIdx = Math.floor((eng.sleepTimer / eng.sleepDuration) * len * 2.5) % len;
        const snap = eng.wakeTrajectoryBuffer[playIdx];
        if (snap) {
          ctx.fillStyle = 'rgba(129, 140, 248, 0.22)';
          for (let i = 0; i < eng.N; i++) {
            const gpt = this._worldToCanvas(snap.positions[i * 2], snap.positions[i * 2 + 1], w, h, OBS_WORLD_RANGE);
            ctx.beginPath();
            ctx.arc(gpt.x, gpt.y, 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (let i = 0; i < eng.N; i++) {
        if (eng.role[i] === 'external') continue;
        const p1 = pts[i];
        const rowOffset = i * eng.N;
        for (let j = i + 1; j < eng.N; j++) {
          if (eng.A[rowOffset + j] || eng.A[j * eng.N + i]) {
            const p2 = pts[j];
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
          }
        }
      }
      ctx.stroke();

      for (let i = 0; i < eng.N; i++) {
        const role = eng.role[i];
        const pt = pts[i];
        let color = '#475569';
        let radius = 3;

        if (role === 'internal') {
          color = PALETTE.coreGlow;
          radius = 5.2;
        } else if (role === 'sensory') {
          color = PALETTE.membraneCyan;
          radius = 4.0;
        } else if (role === 'active') {
          color = eng.surprise > 0.38 ? PALETTE.surpriseCoral : PALETTE.activeViolet;
          radius = 4.0;
        }

        if (role === 'internal') {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 10, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(248, 250, 252, 0.16)';
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();

        if (eng.isClosed[i]) {
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      }

      for (const sw of eng.shockwaves) {
        const t = sw.age / sw.maxAge;
        const pt = this._worldToCanvas(sw.x, sw.y, w, h, OBS_WORLD_RANGE);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, t * 90, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(251, 113, 133, ${(1 - t) * 0.8})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  /**
   * Generate a symmetrical 64x64 Chladni Neural Fossil pixel crystal from today's cycle telemetry.
   */
  function generateChladniFossil(engine) {
    const size = 64;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(size, size);
    const d = img.data;

    const spec = engine.loadSpectrumHistory;
    const cpuAvg = spec.length > 0 ? spec.reduce((a, b) => a + b, 0) / spec.length : engine.cpuLoad;
    const entAvg = engine.entropyMemory.length > 0
      ? engine.entropyMemory.reduce((a, b) => a + b, 0) / engine.entropyMemory.length
      : engine.lastDigestedEntropy;

    // Map telemetry to Chladni mode numbers (n != m)
    const n = 2 + (Math.round(cpuAvg * 10 + engine.q3[0] * 0.2) % 5);
    let m = 3 + (Math.round(entAvg * 2.5 + engine.q3[1] * 0.2) % 6);
    if (m === n) m = n + 1;

    const isWarm = entAvg >= 5.2 || cpuAvg > 0.55;
    const rgbCore = isWarm ? [251, 113, 133] : [56, 189, 248];
    const rgbEdge = isWarm ? [254, 205, 211] : [224, 242, 254];

    for (let y = 0; y < size; y++) {
      const ny = (y / (size - 1)) * 2 - 1;
      for (let x = 0; x < size; x++) {
        const nx = (x / (size - 1)) * 2 - 1;
        const r = Math.hypot(nx, ny);
        const idx = (y * size + x) * 4;

        d[idx] = 10;
        d[idx + 1] = 12;
        d[idx + 2] = 16;
        d[idx + 3] = 255;

        if (r > 0.92) continue;

        const val = Math.abs(
          Math.cos(n * Math.PI * nx * 0.5) * Math.cos(m * Math.PI * ny * 0.5) -
          Math.cos(m * Math.PI * nx * 0.5) * Math.cos(n * Math.PI * ny * 0.5)
        );

        if (val < 0.14) {
          const col = val < 0.05 ? rgbEdge : rgbCore;
          d[idx] = col[0];
          d[idx + 1] = col[1];
          d[idx + 2] = col[2];
        }
      }
    }

    ctx.putImageData(img, 0, 0);
    return {
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      n,
      m,
      hue: isWarm ? '#fb7185' : '#38bdf8',
      entropy_avg: Number(entAvg.toFixed(2)),
      cpu_avg: Number((cpuAvg * 100).toFixed(1)),
      pixels: [],
      data_url: c.toDataURL('image/png')
    };
  }

  global.MarkovSymbiont = global.MarkovSymbiont || {};
  global.MarkovSymbiont.DualViewRenderer = DualViewRenderer;
  global.MarkovSymbiont.generateChladniFossil = generateChladniFossil;
})(window);

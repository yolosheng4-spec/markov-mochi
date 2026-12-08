/**
 * Markov-Mochi v4 — Dual-View Fish Tank & Observatory Renderer
 * 1. 192x120 Widescreen Pixel Glass Aquascape:
 *    - Semi-transparent deep-sea glass tank (dark/light adaptive) or pure transparent overlay
 *    - Undulating surface caustics, reef rocks, swaying kelp (hiding spot), CPU air stone
 *    - 1..4 2D SDF Arch Mochis with pulse-glide squash, cel-shading & expressive eyes
 *    - 3 Hardware Food Particles: Cyan Plankton, Warm Yellow Crumbs, Red Heat Bubbles
 * 2. Research Observatory Mode:
 *    - Multi-organism Markov Blanket convex hulls + A_ij edges + food telemetry
 */
(function (global) {
  'use strict';

  const PIXEL_W = 192;
  const PIXEL_H = 120;
  const TANK_HALF_W = 2.6;
  const TANK_HALF_H = 1.6;

  const JELLY_MATRIARCH = {
    highlight: [125, 211, 252], // #7DD3FC
    body: [2, 132, 199],        // #0284C7 (deep sapphire matriarch)
    shadow: [30, 58, 138],      // #1E3A8A
    outline: [11, 17, 32]
  };

  const JELLY_JUVENILE = {
    highlight: [224, 242, 254], // #E0F2FE
    body: [56, 189, 248],       // #38BDF8 (bright translucent aqua juvenile)
    shadow: [3, 105, 161],      // #0369A1
    outline: [11, 17, 32]
  };

  const JELLY_STORM = {
    highlight: [255, 228, 230],
    body: [251, 113, 133],      // #FB7185
    shadow: [190, 18, 60]       // #BE123C
  };

  const JELLY_SLEEP = {
    highlight: [165, 180, 252],
    body: [99, 102, 241],       // #6366F1
    shadow: [55, 48, 163],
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

  function sdArchSpirit(lx, ly, finOffset) {
    const dome = sdCircle(lx, ly, 0, -3.5, 11.5);
    const leftFoot = sdCapsule(lx, ly, -7.0, -1.5, -8.0, 11.8, 4.4);
    const rightFoot = sdCapsule(lx, ly, 7.0, -1.5, 8.0, 11.8, 4.4);
    let body = smin(dome, smin(leftFoot, rightFoot, 3.5), 3.0);

    const leftFin = sdCapsule(lx, ly, -10.5, 1.0, -14.2, 3.5 + finOffset, 2.1);
    const rightFin = sdCapsule(lx, ly, 10.5, 1.0, 14.2, 3.5 + finOffset, 2.1);
    body = smin(body, smin(leftFin, rightFin, 1.2), 1.8);

    const archCutout = sdCircle(lx, ly, 0, 16.8, 7.2);
    return smax(body, -archCutout, 1.8);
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
      this.glassTankMode = true; // Default semi-transparent glass aquascape
      this.theme = 'dark';

      this.pixelCanvas = document.createElement('canvas');
      this.pixelCanvas.width = PIXEL_W;
      this.pixelCanvas.height = PIXEL_H;
      this.pixelCtx = this.pixelCanvas.getContext('2d');
      this.pixelImage = this.pixelCtx.createImageData(PIXEL_W, PIXEL_H);
      this.sdfField = new Float32Array(PIXEL_W * PIXEL_H);

      this.pointerWorldX = 0;
      this.pointerWorldY = 0;
      this.hasPointer = false;

      this.width = 420;
      this.height = 260;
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

    setGlassTankMode(enabled) {
      this.glassTankMode = Boolean(enabled);
    }

    setTheme(theme) {
      this.theme = theme === 'light' ? 'light' : 'dark';
    }

    setPointerWorld(wx, wy) {
      this.pointerWorldX = wx;
      this.pointerWorldY = wy;
      this.hasPointer = true;
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = Math.max(160, Math.floor(rect.width));
      this.height = Math.max(120, Math.floor(rect.height));
      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
    }

    screenToWorld(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((clientY - rect.top) / rect.height) * 2 - 1;
      return {
        x: nx * TANK_HALF_W,
        y: ny * TANK_HALF_H
      };
    }

    _worldToPixel(wx, wy, w, h) {
      return {
        x: ((wx / TANK_HALF_W) * 0.5 + 0.5) * w,
        y: ((wy / TANK_HALF_H) * 0.5 + 0.5) * h
      };
    }

    render() {
      if (this.mode === 'pixel') {
        this._renderPixelTank();
      } else {
        this._renderObservatory();
      }
    }

    _renderPixelTank() {
      const pctx = this.pixelCtx;
      const eng = this.engine;
      const data = this.pixelImage.data;
      const t = eng.frameCount * 0.04;

      // 1. Aquascape Water Backdrop (or transparent if user toggled pure overlay)
      if (!this.glassTankMode && this.isDesktopFloating) {
        data.fill(0);
      } else {
        const isDark = this.theme === 'dark';
        const topR = isDark ? 8 : 14, topG = isDark ? 24 : 48, topB = isDark ? 46 : 78;
        const botR = isDark ? 5 : 9, botG = isDark ? 12 : 24, botB = isDark ? 26 : 44;
        const waterAlpha = this.isDesktopFloating ? (isDark ? 216 : 202) : 255;

        for (let y = 0; y < PIXEL_H; y++) {
          const v = y / (PIXEL_H - 1);
          const baseR = Math.round(lerp(topR, botR, v));
          const baseG = Math.round(lerp(topG, botG, v));
          const baseB = Math.round(lerp(topB, botB, v));

          const bassAmp = 1.0 + eng.audioLow * 2.3;
          for (let x = 0; x < PIXEL_W; x++) {
            const idx = (y * PIXEL_W + x) * 4;
            let waveY = 12 + (Math.sin(x * 0.09 + t) * 1.2 + Math.cos(x * 0.04 - t * 0.7) * 0.6) * bassAmp;

            // Add disk_write crumb entry ripples
            if (y < 24 && eng.surfaceRipples.length > 0) {
              const wx = ((x / PIXEL_W) - 0.5) * 2 * TANK_HALF_W;
              for (const r of eng.surfaceRipples) {
                const dist = Math.abs(wx - r.x);
                const ring = r.age * 2.2;
                const env = Math.exp(-Math.abs(dist - ring) * 3.5) * (1 - r.age / r.maxAge);
                waveY += Math.sin((dist - ring) * 12.0) * env * 2.2;
              }
            }

            if (y < waveY) {
              // Above waterline: dim air gap inside top of glass
              data[idx] = isDark ? 6 : 12;
              data[idx + 1] = isDark ? 14 : 28;
              data[idx + 2] = isDark ? 28 : 48;
              data[idx + 3] = this.isDesktopFloating ? 150 : 255;
            } else if (Math.abs(y - waveY) < 1.1) {
              // Undulating water surface highlight
              data[idx] = 145;
              data[idx + 1] = 220;
              data[idx + 2] = 250;
              data[idx + 3] = 225;
            } else {
              // Subtle pixel underwater grid
              const grid = ((x & 15) === 0 || (y & 15) === 0) ? 3 : 0;
              data[idx] = baseR + grid;
              data[idx + 1] = baseG + grid;
              data[idx + 2] = baseB + grid + 1;
              data[idx + 3] = waterAlpha;
            }
          }
        }
      }

      // 2. Render each organism (1..4) via 2D SDF into Pixel ImageData
      const sdf = this.sdfField;
      for (let oi = 0; oi < eng.organisms.length; oi++) {
        const org = eng.organisms[oi];
        const center = this._worldToPixel(org.cx, org.cy, PIXEL_W, PIXEL_H);
        const cx = center.x;
        const cy = center.y;
        const scale = (org.baseScale || 1.0) * org.scale * (eng.isMergedStorm ? 1.05 : (0.90 + org.energy * 0.0018));
        const invSx = 1.0 / (org.squash * scale);
        const invSy = org.squash / scale;
        const cosT = Math.cos(-org.tilt);
        const sinT = Math.sin(-org.tilt);
        const finOff = Math.sin(org.swimPhase - 0.8) * 1.2;

        const rad = Math.ceil(22 * scale);
        const bx0 = Math.max(1, Math.floor(cx - rad));
        const bx1 = Math.min(PIXEL_W - 2, Math.ceil(cx + rad));
        const by0 = Math.max(1, Math.floor(cy - rad));
        const by1 = Math.min(PIXEL_H - 2, Math.ceil(cy + rad));

        for (let y = by0; y <= by1; y++) {
          const dy = y - cy;
          const rowOff = y * PIXEL_W;
          for (let x = bx0; x <= bx1; x++) {
            const dx = x - cx;
            const lx = (dx * cosT - dy * sinT) * invSx;
            const ly = (dx * sinT + dy * cosT) * invSy;
            sdf[rowOff + x] = sdArchSpirit(lx, ly, finOff);
          }
        }

        const isFlee = org.fleeTimer > 0;
        const stormTint = eng.isMergedStorm ? 0.85 : isFlee ? 0.7 : 0.0;
        const basePal = org.isMatriarch ? JELLY_MATRIARCH : JELLY_JUVENILE;
        const cHighlight = eng.isSleeping ? JELLY_SLEEP.highlight : lerpRGB(basePal.highlight, JELLY_STORM.highlight, stormTint);
        const cBody = eng.isSleeping ? JELLY_SLEEP.body : lerpRGB(basePal.body, JELLY_STORM.body, stormTint);
        const cShadow = eng.isSleeping ? JELLY_SLEEP.shadow : lerpRGB(basePal.shadow, JELLY_STORM.shadow, stormTint);
        const cOutline = basePal.outline;

        for (let y = by0; y <= by1; y++) {
          const dy = y - cy;
          const rowOff = y * PIXEL_W;
          for (let x = bx0; x <= bx1; x++) {
            const d = sdf[rowOff + x];
            const idx = (rowOff + x) * 4;

            if (d < 0) {
              const dx = x - cx;
              const lx = (dx * cosT - dy * sinT) * invSx;
              const ly = (dx * sinT + dy * cosT) * invSy;

              const dSpec = sdCapsule(lx, ly, -8.0, -6.5, -4.2, -10.5, 1.25);
              const dShadow = sdArchSpirit(lx + 2.0, ly + 2.4, finOff);

              let rgb = cBody;
              if (dSpec < 0) rgb = cHighlight;
              else if (dShadow > -0.2) rgb = cShadow;

              data[idx] = rgb[0];
              data[idx + 1] = rgb[1];
              data[idx + 2] = rgb[2];
              data[idx + 3] = 255;
            } else if (
              (x > bx0 && sdf[rowOff + (x - 1)] < 0) ||
              (x < bx1 && sdf[rowOff + (x + 1)] < 0) ||
              (y > by0 && sdf[(y - 1) * PIXEL_W + x] < 0) ||
              (y < by1 && sdf[(y + 1) * PIXEL_W + x] < 0)
            ) {
              data[idx] = cOutline[0];
              data[idx + 1] = cOutline[1];
              data[idx + 2] = cOutline[2];
              data[idx + 3] = 255;
            }
          }
        }
      }

      pctx.putImageData(this.pixelImage, 0, 0);

      // 2b. Subtle Semi-Transparent 2D Flow Streamlines & Floor Bass Rings
      for (const sp of eng.streamParticles) {
        const pt = this._worldToPixel(sp.x, sp.y, PIXEL_W, PIXEL_H);
        const cur = eng.sampleCurrentField(sp.x, sp.y);
        const lifeFrac = sp.life / sp.maxLife;
        const alpha = Math.sin(lifeFrac * Math.PI) * 0.18;
        if (alpha > 0.02) {
          pctx.strokeStyle = `rgba(145, 220, 250, ${alpha.toFixed(2)})`;
          pctx.lineWidth = 1;
          pctx.beginPath();
          pctx.moveTo(Math.round(pt.x), Math.round(pt.y));
          pctx.lineTo(Math.round(pt.x + cur.ux * 4.5 + 1), Math.round(pt.y + cur.uy * 4.5));
          pctx.stroke();
        }
      }

      for (const br of eng.bassRings) {
        const pt = this._worldToPixel(br.x, br.y, PIXEL_W, PIXEL_H);
        const prog = br.age / br.maxAge;
        const alpha = (1 - prog) * 0.28 * br.strength;
        const rx = Math.round(6 + prog * 28);
        const ry = Math.round(2 + prog * 6);
        pctx.strokeStyle = `rgba(56, 189, 248, ${alpha.toFixed(2)})`;
        pctx.lineWidth = 1;
        pctx.beginPath();
        pctx.ellipse(Math.round(pt.x), Math.round(pt.y), rx, ry, 0, 0, Math.PI * 2);
        pctx.stroke();
      }

      // 3. Aquascape Foreground: Reef Rocks & Air Stone (bottom)
      if (this.glassTankMode || !this.isDesktopFloating) {
        // Dark seabed strip & reef silhouettes
        pctx.fillStyle = '#0c1629';
        pctx.fillRect(0, PIXEL_H - 9, PIXEL_W, 9);
        pctx.fillStyle = '#162544';
        pctx.fillRect(10, PIXEL_H - 13, 36, 4);
        pctx.fillRect(18, PIXEL_H - 16, 18, 3);
        pctx.fillRect(142, PIXEL_H - 12, 40, 3);
        // Air stone at bottom-right
        pctx.fillStyle = '#334155';
        pctx.fillRect(166, PIXEL_H - 14, 10, 4);
        pctx.fillStyle = '#475569';
        pctx.fillRect(167, PIXEL_H - 15, 8, 1);
      }

      // 4. Organism Eyes & Bioluminescent Chest Core (drawn after body)
      for (let oi = 0; oi < eng.organisms.length; oi++) {
        const org = eng.organisms[oi];
        const center = this._worldToPixel(org.cx, org.cy, PIXEL_W, PIXEL_H);
        const scale = (org.baseScale || 1.0) * org.scale * (eng.isMergedStorm ? 1.05 : (0.90 + org.energy * 0.0018));
        const maxEyeShift = org.isMatriarch ? 2 : 1;
        const eyeOffsetX = clamp(Math.round(org.vx * 1.6), -maxEyeShift, maxEyeShift);
        const eyeOffsetY = clamp(Math.round(org.vy * 1.1), -1, 1);
        const ex = Math.round(center.x) + eyeOffsetX;
        const ey = Math.round(center.y - 3 * scale) + eyeOffsetY;

        // Enlarged Bioluminescent Chest Core Aura (MID vocal/melody reactive)
        const coreX = Math.round(center.x);
        const coreY = Math.round(center.y + 4.5 * scale);
        const midBoost = eng.audioMid * 0.65;
        const pulse = clamp(0.45 + 0.30 * Math.sin(org.swimPhase) + midBoost, 0.25, 1.0);
        const auraR = Math.round((4.5 + eng.audioMid * 5.0) * scale);
        pctx.fillStyle = `rgba(125, 211, 252, ${(0.14 + eng.audioMid * 0.26).toFixed(2)})`;
        pctx.beginPath();
        pctx.arc(coreX, coreY, auraR, 0, Math.PI * 2);
        pctx.fill();
        pctx.fillStyle = `rgba(224, 242, 254, ${pulse.toFixed(2)})`;
        pctx.fillRect(coreX - 1, coreY - 1, 3, 3);
        pctx.fillStyle = '#FFFFFF';
        pctx.fillRect(coreX, coreY, 1, 1);

        const lx = ex - 5;
        const rx = ex + 2;
        pctx.fillStyle = '#0B1120';

        if (eng.isSleeping) {
          pctx.fillRect(lx, ey, 3, 1);
          pctx.fillRect(rx, ey, 3, 1);
        } else if (org.fleeTimer > 0) {
          // > < shocked eyes
          pctx.fillRect(lx, ey - 1, 1, 1);
          pctx.fillRect(lx + 1, ey, 2, 1);
          pctx.fillRect(lx, ey + 1, 1, 1);

          pctx.fillRect(rx + 2, ey - 1, 1, 1);
          pctx.fillRect(rx, ey, 2, 1);
          pctx.fillRect(rx + 2, ey + 1, 1, 1);
        } else {
          const isBlink = ((eng.frameCount + oi * 47) % 210) > 204;
          if (isBlink) {
            pctx.fillRect(lx, ey, 3, 1);
            pctx.fillRect(rx, ey, 3, 1);
          } else {
            pctx.fillRect(lx, ey - 2, 3, 4);
            pctx.fillRect(rx, ey - 2, 3, 4);
            pctx.fillStyle = '#FFFFFF';
            const gx = org.vx > 0.12 ? 2 : org.vx < -0.12 ? 0 : 1;
            pctx.fillRect(lx + gx, ey - 1, 1, 1);
            pctx.fillRect(rx + gx, ey - 1, 1, 1);
          }
        }
      }

      // 5. Swaying Kelp Cluster at bottom-left (leans with 2D water current field)
      if (this.glassTankMode || !this.isDesktopFloating) {
        const kelpCur = eng.sampleCurrentField(-1.85, 0.72);
        const lean = clamp(kelpCur.ux * 5.5, -5.0, 5.0);
        const kelpBases = [16, 22, 29, 35];
        const kelpHeights = [26, 34, 29, 21];
        for (let k = 0; k < kelpBases.length; k++) {
          const bx = kelpBases[k];
          const kh = kelpHeights[k];
          for (let h = 0; h < kh; h++) {
            const frac = h / kh;
            const sway = Math.round((Math.sin(t * 0.9 + h * 0.16 + k) * (2.6 + eng.audioLow * 2.0) + lean) * frac);
            const ky = PIXEL_H - 10 - h;
            pctx.fillStyle = h % 5 === 0 ? '#34d399' : '#059669';
            pctx.fillRect(bx + sway, ky, 2, 1);
          }
        }
      }

      // 6. Air Stone & High-Frequency Audio Fluorescent Micro-Bubbles
      pctx.fillStyle = 'rgba(186, 230, 253, 0.55)';
      for (const ab of eng.airBubbles) {
        const pt = this._worldToPixel(ab.x, ab.y, PIXEL_W, PIXEL_H);
        pctx.fillRect(Math.round(pt.x), Math.round(pt.y), 1, 1);
      }

      for (const sb of eng.shimmerBubbles) {
        const pt = this._worldToPixel(sb.x, sb.y, PIXEL_W, PIXEL_H);
        const alpha = (1 - sb.age / sb.maxAge) * 0.85;
        pctx.fillStyle = `rgba(196, 181, 253, ${alpha.toFixed(2)})`;
        pctx.fillRect(Math.round(pt.x), Math.round(pt.y), 1, 1);
      }

      // 7. Three Hardware Food Particle Types
      for (const f of eng.foods) {
        const pt = this._worldToPixel(f.x, f.y, PIXEL_W, PIXEL_H);
        const fx = Math.round(pt.x);
        const fy = Math.round(pt.y);

        if (f.type === 'plankton') {
          pctx.fillStyle = '#22d3ee';
          pctx.fillRect(fx, fy, 2, 2);
          pctx.fillStyle = 'rgba(34, 211, 238, 0.45)';
          pctx.fillRect(fx - Math.sign(f.vx || 1) * 2, fy, 1, 1);
        } else if (f.type === 'crumb') {
          pctx.fillStyle = '#fbbf24';
          pctx.fillRect(fx, fy, 2, 2);
          pctx.fillStyle = '#fef3c7';
          pctx.fillRect(fx, fy, 1, 1);
        } else if (f.type === 'heat_bubble') {
          pctx.fillStyle = '#fb7185';
          pctx.fillRect(fx - 1, fy - 1, 3, 3);
          pctx.fillStyle = '#fecdd3';
          pctx.fillRect(fx, fy, 1, 1);
        }
      }

      // 8. Tap-the-Glass Ripples
      for (const sw of eng.shockwaves) {
        const prog = sw.age / sw.maxAge;
        const pt = this._worldToPixel(sw.x, sw.y, PIXEL_W, PIXEL_H);
        const rad = Math.round(prog * 22);
        pctx.strokeStyle = `rgba(186, 230, 253, ${(1 - prog) * 0.85})`;
        pctx.lineWidth = 1;
        pctx.beginPath();
        pctx.arc(Math.round(pt.x), Math.round(pt.y), rad, 0, Math.PI * 2);
        pctx.stroke();
      }

      // Upscale 192x120 buffer onto main canvas (crisp nearest-neighbor)
      const ctx = this.ctx;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this.pixelCanvas, 0, 0, this.canvas.width, this.canvas.height);
      ctx.restore();
    }

    _renderObservatory() {
      const ctx = this.ctx;
      const eng = this.engine;
      const w = this.width;
      const h = this.height;

      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      ctx.fillStyle = '#0b0f19';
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

      // Precompute particle coords grouped by organism
      const pts = new Array(eng.N);
      const orgBlankets = Array.from({ length: eng.organisms.length }, () => []);
      for (let i = 0; i < eng.N; i++) {
        pts[i] = this._worldToPixel(eng.px[i], eng.py[i], w, h);
        const oi = eng.ownerOrg[i];
        if (orgBlankets[oi] && eng.role[i] !== 'external') {
          orgBlankets[oi].push(pts[i]);
        }
      }

      // Draw independent Markov Blanket hulls (1..4 hulls!)
      for (let oi = 0; oi < orgBlankets.length; oi++) {
        const bPts = orgBlankets[oi];
        if (bPts.length < 3) continue;
        const hull = convexHull(bPts);
        ctx.beginPath();
        ctx.moveTo(hull[0].x, hull[0].y);
        for (let i = 1; i < hull.length; i++) ctx.lineTo(hull[i].x, hull[i].y);
        ctx.closePath();
        ctx.fillStyle = eng.isMergedStorm
          ? 'rgba(251, 113, 133, 0.10)'
          : 'rgba(56, 189, 248, 0.08)';
        ctx.fill();
        ctx.strokeStyle = eng.isMergedStorm
          ? 'rgba(251, 113, 133, 0.65)'
          : 'rgba(56, 189, 248, 0.45)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Topological A_ij edges
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (let i = 0; i < eng.N; i++) {
        const p1 = pts[i];
        const rowOff = i * eng.N;
        for (let j = i + 1; j < eng.N; j++) {
          if (eng.A[rowOff + j] || eng.A[j * eng.N + i]) {
            const p2 = pts[j];
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
          }
        }
      }
      ctx.stroke();

      // Micro-particles
      for (let i = 0; i < eng.N; i++) {
        const role = eng.role[i];
        const pt = pts[i];
        let color = '#475569';
        let r = 2.8;
        if (role === 'internal') {
          color = '#f8fafc';
          r = 4.6;
        } else if (role === 'sensory') {
          color = '#38bdf8';
          r = 3.5;
        } else if (role === 'active') {
          color = eng.isMergedStorm ? '#fb7185' : '#818cf8';
          r = 3.5;
        }
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      }

      // Food particles in Observatory
      for (const f of eng.foods) {
        const pt = this._worldToPixel(f.x, f.y, w, h);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, f.type === 'heat_bubble' ? 5 : 3.5, 0, Math.PI * 2);
        ctx.fillStyle = f.type === 'plankton' ? '#22d3ee' : f.type === 'crumb' ? '#fbbf24' : '#fb7185';
        ctx.fill();
      }

      // Tap ripples
      for (const sw of eng.shockwaves) {
        const prog = sw.age / sw.maxAge;
        const pt = this._worldToPixel(sw.x, sw.y, w, h);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, prog * 70, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(186, 230, 253, ${(1 - prog) * 0.8})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  global.MarkovSymbiont = global.MarkovSymbiont || {};
  global.MarkovSymbiont.DualViewRenderer = DualViewRenderer;
})(window);

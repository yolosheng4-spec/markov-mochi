/**
 * Markov-Mochi v4 — Multi-Organism Friston (2013) Fish Tank Physics Engine
 * - 128 coupled Lorenz particles dynamically partitioned across 1..4 organisms
 * - Pulse-glide underwater swimming, wall-avoidance steering, & tap-the-glass kelp hiding
 * - Hardware food chain: Cyan Plankton (Net), Warm Yellow Crumbs (Disk), Red Heat Bubbles (CPU)
 * - Mitosis (split up to 4 mochis) & Collective Merge (1 giant armored mochi during CPU storm)
 */
(function (global) {
  'use strict';

  const N = 128;
  const CORE_K_TOTAL = 8;
  const DT = 1 / 512;
  const SQRT_DT = Math.sqrt(DT);
  const R_CUTOFF = 1.05;
  const R_CUTOFF_SQ = R_CUTOFF * R_CUTOFF;
  const R_SAFE_MIN = 0.15;
  const DAMPING = 0.36;
  const SLEEP_DURATION_SEC = 12.0;

  // Tank world bounds (16:10 aspect matching 420x260)
  const TANK_HALF_W = 2.6;
  const TANK_HALF_H = 1.6;
  const WATER_TOP_Y = -1.25;
  const FLOOR_Y = 1.32;
  const KELP_POS = { x: -1.85, y: 0.72 };
  const AIRSTONE_POS = { x: 2.05, y: 1.24 };

  function randn() {
    let u = 0, v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  }

  function clamp(val, min, max) {
    return val < min ? min : val > max ? max : val;
  }

  class PrimordialSoupEngine {
    constructor() {
      this.N = N;
      this.substepsPerFrame = 8;
      this.noiseSigma = 1.0;
      this.perturbationStrength = 1.0;

      // 128 micro-particles
      this.px = new Float64Array(N);
      this.py = new Float64Array(N);
      this.vx = new Float64Array(N);
      this.vy = new Float64Array(N);
      this.q1 = new Float64Array(N);
      this.q2 = new Float64Array(N);
      this.q3 = new Float64Array(N);
      this.kappa = new Float64Array(N);
      this.isClosed = new Uint8Array(N);
      this.role = new Array(N).fill('external');
      this.ownerOrg = new Uint8Array(N);

      this._nextPx = new Float64Array(N);
      this._nextPy = new Float64Array(N);
      this._nextVx = new Float64Array(N);
      this._nextVy = new Float64Array(N);
      this._nextQ1 = new Float64Array(N);
      this._nextQ2 = new Float64Array(N);
      this._nextQ3 = new Float64Array(N);

      this.A = new Uint8Array(N * N);
      this.A_accum = new Float64Array(N * N);
      this.A_bar = new Float64Array(N * N);
      this.B = new Float64Array(N * N);
      this.u1 = new Float64Array(N);
      this.accumSteps = 0;
      this.frameCount = 0;

      // Ecosystem entities
      this.organisms = [];
      this.foods = [];
      this.shockwaves = [];
      this.airBubbles = [];
      this.shimmerBubbles = [];
      this.surfaceRipples = [];
      this.streamParticles = [];
      this.bassRings = [];
      this._lastBassRingTime = 0;
      this._nextOrgId = 1;

      // 2D Water Current Field & Audio 3-Band State
      this.netCurrentX = 0;
      this.audioLow = 0;
      this.audioMid = 0;
      this.audioHigh = 0;
      this.audioSource = 'none';

      // Hardware telemetry state
      this.cpuLoad = 0.15;
      this.cpuStorm = false;
      this.netKb = 0;
      this.diskWriteKb = 0;
      this.isMergedStorm = false;
      this._preMergeCount = 2;

      // Homeostasis & Sleep
      this.surprise = 0.08;
      this._baselineErr = null;
      this.surpriseHistory = new Array(120).fill(0.08);
      this.fatigue = 0;
      this.isSleeping = false;
      this.sleepTimer = 0;
      this.sleepDuration = SLEEP_DURATION_SEC;

      this.loadSpectrumHistory = [];
      this.onSleepStart = null;
      this.onSleepEnd = null;

      this.init();
    }

    _createOrganism(x, y, energy = 45, isMatriarch = false) {
      return {
        id: this._nextOrgId++,
        isMatriarch: Boolean(isMatriarch),
        baseScale: isMatriarch ? 1.12 : 0.70,
        cx: clamp(x, -TANK_HALF_W + 0.5, TANK_HALF_W - 0.5),
        cy: clamp(y, WATER_TOP_Y + 0.4, FLOOR_Y - 0.35),
        vx: (Math.random() - 0.5) * 0.3,
        vy: (Math.random() - 0.5) * 0.18,
        swimPhase: Math.random() * Math.PI * 2,
        squash: 1.0,
        tilt: 0,
        energy: energy,
        fleeTimer: 0,
        wanderTargetX: -1.8 + Math.random() * 3.6,
        wanderTargetY: isMatriarch ? 0.35 : (-0.7 + Math.random() * 1.4),
        wanderTimer: 0,
        scale: 1.0
      };
    }

    init() {
      this.organisms = [
        this._createOrganism(-0.45, 0.35, 50, true),
        this._createOrganism(0.85, -0.25, 45, false)
      ];
      this.foods = [];
      this.shockwaves = [];
      this.airBubbles = [];
      this.bassRings = [];
      this.streamParticles = Array.from({ length: 18 }, () => ({
        x: -TANK_HALF_W + 0.2 + Math.random() * (TANK_HALF_W * 2 - 0.4),
        y: WATER_TOP_Y + 0.2 + Math.random() * (FLOOR_Y - WATER_TOP_Y - 0.4),
        life: Math.random() * 3.0,
        maxLife: 2.2 + Math.random() * 1.8
      }));
      this.isMergedStorm = false;
      this.cpuStorm = false;
      this.fatigue = 0;
      this.surprise = 0.08;
      this._baselineErr = null;

      for (let i = 0; i < N; i++) {
        this.isClosed[i] = i % 3 === 0 ? 1 : 0; // ~33% closed
        const orgIdx = i % this.organisms.length;
        this.ownerOrg[i] = orgIdx;
        const org = this.organisms[orgIdx];
        const a = (i / N) * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * 0.35;
        this.px[i] = org.cx + Math.cos(a) * r;
        this.py[i] = org.cy + Math.sin(a) * r;
        this.vx[i] = 0;
        this.vy[i] = 0;

        this.q1[i] = 1.0 + randn() * 0.6;
        this.q2[i] = 1.0 + randn() * 0.6;
        this.q3[i] = 18.0 + randn() * 1.2;

        const u = Math.random();
        this.kappa[i] = (1 / 32) * (1 - Math.exp(-4 * u));
        this.role[i] = 'sensory';
      }

      this.A_accum.fill(0);
      this.accumSteps = 0;
      this.u1.fill(1 / Math.sqrt(N));
      this._reassignParticleOwners();
      this.identifyMarkovBlanket();
    }

    _reassignParticleOwners() {
      const count = Math.max(1, this.organisms.length);
      for (let i = 0; i < N; i++) {
        this.ownerOrg[i] = i % count;
      }
    }

    /**
     * Spawn hardware-driven food particles
     */
    spawnFood(type, count = 1) {
      for (let k = 0; k < count; k++) {
        if (this.foods.length >= 48) break;
        if (type === 'plankton') {
          const fromLeft = Math.random() < 0.5;
          this.netCurrentX = clamp(this.netCurrentX + (fromLeft ? 0.32 : -0.32), -0.95, 0.95);
          this.foods.push({
            type: 'plankton',
            x: fromLeft ? -TANK_HALF_W + 0.1 : TANK_HALF_W - 0.1,
            y: -0.95 + Math.random() * 1.9,
            vx: (fromLeft ? 1 : -1) * (0.28 + Math.random() * 0.22),
            vy: (Math.random() - 0.5) * 0.08,
            phase: Math.random() * Math.PI * 2,
            age: 0,
            maxAge: 16.0
          });
        } else if (type === 'crumb') {
          const cx = -TANK_HALF_W + 0.4 + Math.random() * (TANK_HALF_W * 2 - 0.8);
          this.surfaceRipples.push({ x: cx, age: 0, maxAge: 1.8, amp: 1.0 });
          this.foods.push({
            type: 'crumb',
            x: cx,
            y: WATER_TOP_Y + 0.05,
            vx: (Math.random() - 0.5) * 0.06,
            vy: 0.24 + Math.random() * 0.12,
            phase: Math.random() * Math.PI * 2,
            age: 0,
            maxAge: 14.0
          });
        } else if (type === 'heat_bubble') {
          this.foods.push({
            type: 'heat_bubble',
            x: AIRSTONE_POS.x + (Math.random() - 0.5) * 0.45,
            y: FLOOR_Y - 0.05,
            vx: -0.18 - Math.random() * 0.25,
            vy: -0.35 - Math.random() * 0.22,
            phase: Math.random() * Math.PI * 2,
            age: 0,
            maxAge: 11.0
          });
        }
      }
    }

    /**
     * Ingest filtered macOS hardware telemetry from backend /ws
     */
    ingestTelemetry(msg) {
      if (typeof msg.cpu === 'number') {
        this.cpuLoad = clamp(msg.cpu / 100.0, 0, 1);
        this.loadSpectrumHistory.push(this.cpuLoad);
        if (this.loadSpectrumHistory.length > 64) this.loadSpectrumHistory.shift();
      }
      if (typeof msg.net_kb === 'number') this.netKb = msg.net_kb;
      if (typeof msg.disk_write_kb === 'number') this.diskWriteKb = msg.disk_write_kb;
      if (typeof msg.cpu_storm === 'boolean') this.cpuStorm = msg.cpu_storm;

      if (typeof msg.audio_low === 'number') this.audioLow = clamp(msg.audio_low, 0, 1);
      if (typeof msg.audio_mid === 'number') this.audioMid = clamp(msg.audio_mid, 0, 1);
      if (typeof msg.audio_high === 'number') this.audioHigh = clamp(msg.audio_high, 0, 1);
      if (typeof msg.audio_source === 'string') this.audioSource = msg.audio_source;

      if (this.audioHigh > 0.22 && this.shimmerBubbles.length < 36) {
        const count = this.audioHigh > 0.55 ? 2 : 1;
        for (let k = 0; k < count; k++) {
          this.shimmerBubbles.push({
            x: -TANK_HALF_W + 0.3 + Math.random() * (TANK_HALF_W * 2 - 0.6),
            y: FLOOR_Y - 0.15 - Math.random() * 1.1,
            vy: -0.45 - Math.random() * 0.4,
            phase: Math.random() * Math.PI * 2,
            age: 0,
            maxAge: 2.2
          });
        }
      }

      if (this.isSleeping) return;

      if (msg.spawn_plankton) {
        const cnt = this.netKb > 300 ? 3 : this.netKb > 80 ? 2 : 1;
        this.spawnFood('plankton', cnt);
      }
      if (msg.spawn_crumb) {
        const cnt = this.diskWriteKb > 1000 ? 3 : 2;
        this.spawnFood('crumb', cnt);
      }
      if (this.cpuStorm && Math.random() < 0.45) {
        this.spawnFood('heat_bubble', 1);
      }
    }

    /**
     * Tap the glass interaction -> ripples + nearby mochis flee to kelp
     */
    tapGlass(worldX, worldY) {
      if (this.isSleeping) return;
      this.shockwaves.push({ x: worldX, y: worldY, age: 0, maxAge: 0.55 });

      let scaredAny = false;
      for (const org of this.organisms) {
        const dx = org.cx - worldX;
        const dy = org.cy - worldY;
        const dist = Math.hypot(dx, dy);
        if (dist < 2.2) {
          org.fleeTimer = 3.0;
          const safeD = Math.max(0.15, dist);
          org.vx += (dx / safeD) * 0.95 * this.perturbationStrength;
          org.vy += (dy / safeD) * 0.75 * this.perturbationStrength;
          scaredAny = true;
        }
      }

      if (scaredAny) {
        this.surprise = Math.min(1.2, this.surprise + 0.35);
        for (let i = 0; i < N; i++) {
          this.q1[i] = clamp(this.q1[i] + randn() * 3.5, -50, 50);
          this.q2[i] = clamp(this.q2[i] + randn() * 3.5, -50, 50);
        }
      }
    }

    // Alias for backward compatibility with observatory clicks
    applyPerturbation(worldX, worldY) {
      this.tapGlass(worldX, worldY);
    }

    induceSleep() {
      if (this.isSleeping) return;
      this.isSleeping = true;
      this.sleepTimer = 0;
      this.fatigue = 100;
      if (typeof this.onSleepStart === 'function') this.onSleepStart();
    }

    /**
     * 2D Water Current Field (net horizontal flow + CPU thermal updraft circulation + audio low-band wave)
     */
    sampleCurrentField(x, y) {
      let ux = this.netCurrentX;
      let uy = 0;

      // CPU thermal updraft plume above bottom-right air stone (2.05, 1.24)
      const dxAir = x - AIRSTONE_POS.x;
      const dyAir = AIRSTONE_POS.y - y; // > 0 above air stone
      if (dyAir > -0.1) {
        const plumeWidth = 0.75 + Math.max(0, dyAir) * 0.25;
        const gauss = Math.exp(-(dxAir * dxAir) / (plumeWidth * plumeWidth));
        const strength = (0.18 + this.cpuLoad * 1.15) * gauss;
        uy -= strength;
        // Deflect leftward near top waterline and return rightward near floor
        if (y < -0.45) {
          ux -= strength * 0.65 * ((-0.45 - y) / 0.8);
        } else if (y > 0.35) {
          ux += strength * 0.45 * ((y - 0.35) / 0.9);
        }
      }

      // Low-frequency audio pressure wave
      if (this.audioLow > 0.02) {
        ux += Math.sin(this.frameCount * 0.22 + y * 1.8) * this.audioLow * 0.42;
        uy += Math.cos(this.frameCount * 0.18 + x * 1.5) * this.audioLow * 0.18;
      }

      return { ux, uy };
    }

    stepFrame(dtReal = 1 / 60) {
      this.frameCount++;
      this.netCurrentX *= Math.exp(-0.45 * dtReal);

      // Update surface ripples (from disk_write crumbs)
      for (let r = this.surfaceRipples.length - 1; r >= 0; r--) {
        this.surfaceRipples[r].age += dtReal;
        if (this.surfaceRipples[r].age >= this.surfaceRipples[r].maxAge) {
          this.surfaceRipples.splice(r, 1);
        }
      }

      // Update high-frequency audio fluorescent micro-bubbles
      for (let sb = this.shimmerBubbles.length - 1; sb >= 0; sb--) {
        const b = this.shimmerBubbles[sb];
        b.age += dtReal;
        const cur = this.sampleCurrentField(b.x, b.y);
        b.x += (cur.ux * 0.35 + Math.sin(this.frameCount * 0.18 + b.phase) * 0.12) * dtReal;
        b.y += (b.vy + cur.uy * 0.25) * dtReal;
        if (b.age >= b.maxAge || b.y < WATER_TOP_Y + 0.05) {
          this.shimmerBubbles.splice(sb, 1);
        }
      }

      // Update 2D streamline particles
      for (const sp of this.streamParticles) {
        sp.life += dtReal;
        const cur = this.sampleCurrentField(sp.x, sp.y);
        sp.x += (cur.ux * 0.75 + 0.08) * dtReal;
        sp.y += cur.uy * 0.65 * dtReal;
        if (
          sp.life >= sp.maxLife ||
          sp.x < -TANK_HALF_W + 0.1 || sp.x > TANK_HALF_W - 0.1 ||
          sp.y < WATER_TOP_Y + 0.1 || sp.y > FLOOR_Y - 0.1
        ) {
          sp.x = -TANK_HALF_W + 0.2 + Math.random() * (TANK_HALF_W * 2 - 0.4);
          sp.y = WATER_TOP_Y + 0.2 + Math.random() * (FLOOR_Y - WATER_TOP_Y - 0.4);
          sp.life = 0;
        }
      }

      // Emit deep-sea bass rings from tank floor on LOW audio beats
      const nowSec = this.frameCount / 60.0;
      if (this.audioLow > 0.32 && (nowSec - this._lastBassRingTime) > 0.24 && this.bassRings.length < 6) {
        this._lastBassRingTime = nowSec;
        this.bassRings.push({ x: (Math.random() - 0.5) * 2.2, y: FLOOR_Y - 0.05, age: 0, maxAge: 1.4, strength: this.audioLow });
      }
      for (let br = this.bassRings.length - 1; br >= 0; br--) {
        const ring = this.bassRings[br];
        ring.age += dtReal;
        ring.y -= 0.75 * dtReal;
        if (ring.age >= ring.maxAge) this.bassRings.splice(br, 1);
      }

      // Update shockwaves
      for (let s = this.shockwaves.length - 1; s >= 0; s--) {
        this.shockwaves[s].age += dtReal;
        if (this.shockwaves[s].age >= this.shockwaves[s].maxAge) {
          this.shockwaves.splice(s, 1);
        }
      }

      // Update ambient air stone micro-bubbles (always gentle, faster with CPU)
      if (Math.random() < 0.08 + this.cpuLoad * 0.45) {
        this.airBubbles.push({
          x: AIRSTONE_POS.x + (Math.random() - 0.5) * 0.2,
          y: AIRSTONE_POS.y,
          vy: -0.55 - Math.random() * 0.35,
          phase: Math.random() * Math.PI * 2
        });
      }
      for (let b = this.airBubbles.length - 1; b >= 0; b--) {
        const ab = this.airBubbles[b];
        ab.y += ab.vy * dtReal;
        ab.x += Math.sin(this.frameCount * 0.12 + ab.phase) * 0.004;
        if (ab.y < WATER_TOP_Y) this.airBubbles.splice(b, 1);
      }

      // Check CPU Storm Merge / Split transitions
      this._updateMergeAndSplit(dtReal);

      // Update foods & organism swimming + foraging
      this._updateFoods(dtReal);
      this._updateOrganisms(dtReal);

      // Step 128 micro-particles (Friston 2013 coupled Lorenz + forces)
      if (this.isSleeping) {
        this.sleepTimer += dtReal;
        for (let sub = 0; sub < this.substepsPerFrame; sub++) {
          this._stepParticles(true);
        }
        this.surprise *= 0.92;
        this.fatigue = Math.max(0, 100 * (1 - this.sleepTimer / this.sleepDuration));
        if (this.sleepTimer >= this.sleepDuration) {
          this.isSleeping = false;
          this.sleepTimer = 0;
          this.fatigue = 0;
          if (typeof this.onSleepEnd === 'function') this.onSleepEnd();
        }
      } else {
        for (let sub = 0; sub < this.substepsPerFrame; sub++) {
          this._stepParticles(false);
        }
        this._updateHomeostasis(dtReal);
      }

      if (this.frameCount % 60 === 0) {
        this.identifyMarkovBlanket();
      }
    }

    _updateMergeAndSplit(dtReal) {
      if (this.isSleeping) return;

      let heatCount = 0;
      for (const f of this.foods) {
        if (f.type === 'heat_bubble') heatCount++;
      }

      const wantMerge = this.cpuStorm || heatCount >= 4;
      if (wantMerge && !this.isMergedStorm) {
        this._preMergeCount = Math.max(2, this.organisms.length);
        this.isMergedStorm = true;
        // Merge all organisms into 1 giant armored mochi at colony centroid
        let gx = 0, gy = 0, totalE = 0;
        for (const o of this.organisms) {
          gx += o.cx;
          gy += o.cy;
          totalE += o.energy;
        }
        gx /= this.organisms.length;
        gy /= this.organisms.length;
        const giant = this._createOrganism(gx, gy, Math.min(100, totalE / this.organisms.length + 20), true);
        giant.scale = 1.42;
        this.organisms = [giant];
        this._reassignParticleOwners();
      } else if (!wantMerge && this.isMergedStorm && heatCount === 0) {
        // Cool down: split giant mochi back into 1 Matriarch + nimble Juveniles
        this.isMergedStorm = false;
        const giant = this.organisms[0];
        const targetCount = clamp(this._preMergeCount, 2, 4);
        const nextOrgs = [];
        for (let k = 0; k < targetCount; k++) {
          const a = (k / targetCount) * Math.PI * 2;
          const child = this._createOrganism(
            giant.cx + Math.cos(a) * 0.65,
            giant.cy + Math.sin(a) * 0.45,
            45,
            k === 0
          );
          child.vx = Math.cos(a) * 0.45;
          child.vy = Math.sin(a) * 0.30;
          nextOrgs.push(child);
        }
        this.organisms = nextOrgs;
        this._reassignParticleOwners();
      }

      // Mitosis: well-fed normal mochi splits into a nimble juvenile (up to 4)
      if (!this.isMergedStorm && this.organisms.length < 4) {
        for (let i = 0; i < this.organisms.length; i++) {
          const org = this.organisms[i];
          if (org.energy >= 100 && this.organisms.length < 4) {
            org.energy = 48;
            const child = this._createOrganism(org.cx + 0.45, org.cy - 0.15, 48, false);
            child.vx = 0.45;
            child.vy = -0.25;
            org.vx -= 0.25;
            this.organisms.push(child);
            this._reassignParticleOwners();
            break;
          }
        }
      }
    }

    _updateFoods(dtReal) {
      for (let i = this.foods.length - 1; i >= 0; i--) {
        const f = this.foods[i];
        f.age += dtReal;
        if (f.age >= f.maxAge) {
          this.foods.splice(i, 1);
          continue;
        }

        if (f.type === 'plankton') {
          f.x += f.vx * dtReal;
          f.y += Math.sin(this.frameCount * 0.06 + f.phase) * 0.14 * dtReal;
          if (f.x < -TANK_HALF_W + 0.1 || f.x > TANK_HALF_W - 0.1) f.vx *= -1;
        } else if (f.type === 'crumb') {
          f.x += Math.sin(this.frameCount * 0.05 + f.phase) * 0.08 * dtReal;
          f.y += f.vy * dtReal;
          if (f.y >= FLOOR_Y - 0.08) {
            f.y = FLOOR_Y - 0.08;
            f.vy = 0;
          }
        } else if (f.type === 'heat_bubble') {
          f.x += f.vx * dtReal + Math.sin(this.frameCount * 0.15 + f.phase) * 0.22 * dtReal;
          f.y += f.vy * dtReal;
          if (f.y <= WATER_TOP_Y + 0.12) {
            this.foods.splice(i, 1);
            continue;
          }
        }
      }
    }

    _updateOrganisms(dtReal) {
      const count = this.organisms.length;
      const eatRadius = this.isMergedStorm ? 0.55 : 0.38;

      for (let idx = 0; idx < count; idx++) {
        const org = this.organisms[idx];

        if (this.isSleeping) {
          // Gently settle near bottom center while sleeping
          org.vx = (org.vx + (0 - org.cx) * 0.3 * dtReal) * 0.92;
          org.vy = (org.vy + (0.45 - org.cy) * 0.3 * dtReal) * 0.92;
          org.cx += org.vx * dtReal;
          org.cy += org.vy * dtReal;
          org.swimPhase += dtReal * 1.4;
          org.squash = 1.0 + Math.sin(org.swimPhase) * 0.04;
          continue;
        }

        if (org.fleeTimer > 0) {
          org.fleeTimer = Math.max(0, org.fleeTimer - dtReal);
        }

        // 1. Target selection: Flee to kelp > Chase food > Loose wander
        let targetX = null;
        let targetY = null;
        let urgency = 0.55;

        if (org.fleeTimer > 0) {
          targetX = KELP_POS.x + (idx % 2 === 0 ? -0.15 : 0.18);
          targetY = KELP_POS.y;
          urgency = 1.6;
        } else {
          let bestFoodIdx = -1;
          let bestDist = Infinity;
          for (let fi = 0; fi < this.foods.length; fi++) {
            const f = this.foods[fi];
            // Only giant merged mochi chases heat_bubbles; normal mochis chase plankton & crumbs
            if (f.type === 'heat_bubble' && !this.isMergedStorm) continue;
            const d = Math.hypot(f.x - org.cx, f.y - org.cy);
            if (d < bestDist) {
              bestDist = d;
              bestFoodIdx = fi;
            }
          }

          if (bestFoodIdx !== -1) {
            const food = this.foods[bestFoodIdx];
            if (bestDist < eatRadius) {
              // Consume food!
              if (food.type === 'plankton') {
                org.energy = Math.min(105, org.energy + 22);
                this.surprise = Math.max(0.04, this.surprise * 0.85);
              } else if (food.type === 'crumb') {
                org.energy = Math.min(105, org.energy + 14);
                this.surprise = Math.max(0.03, this.surprise * 0.72);
              } else if (food.type === 'heat_bubble') {
                org.energy = Math.min(105, org.energy + 10);
                this.surprise = Math.min(0.85, this.surprise + 0.08);
              }
              this.foods.splice(bestFoodIdx, 1);
            } else {
              targetX = food.x;
              targetY = food.y;
              urgency = this.isMergedStorm ? 1.35 : org.isMatriarch ? 0.85 : 1.45;
            }
          }
        }

        if (targetX === null) {
          org.wanderTimer -= dtReal;
          const distToTarget = Math.hypot(org.wanderTargetX - org.cx, org.wanderTargetY - org.cy);
          if (org.wanderTimer <= 0 || distToTarget < 0.35) {
            org.wanderTimer = 2.2 + Math.random() * 2.5;
            org.wanderTargetX = -2.05 + Math.random() * 4.1;
            org.wanderTargetY = org.isMatriarch
              ? (0.10 + Math.random() * 0.78)
              : (-0.88 + Math.random() * 1.55);
          }
          targetX = org.wanderTargetX;
          targetY = org.wanderTargetY;
        }

        // 2. Pulse-Glide Underwater Biomechanics (Matriarch calm vs Juvenile nimble)
        const pulseRate = org.fleeTimer > 0 ? 7.5 : this.isMergedStorm ? 3.8 : org.isMatriarch ? 2.1 : 3.6;
        const prevSin = Math.sin(org.swimPhase);
        org.swimPhase += dtReal * pulseRate;
        const curSin = Math.sin(org.swimPhase);
        const thrustPulse = Math.max(0, curSin) * 0.85 + (prevSin < 0 && curSin >= 0 ? 0.5 : 0);

        const dx = targetX - org.cx;
        const dy = targetY - org.cy;
        const dMag = Math.max(0.1, Math.hypot(dx, dy));

        const cur = this.sampleCurrentField(org.cx, org.cy);
        const driveGain = org.isMatriarch ? 1.85 : 2.85;
        org.vx += ((dx / dMag) * thrustPulse * urgency * driveGain + cur.ux * 0.16) * dtReal;
        org.vy += ((dy / dMag) * thrustPulse * urgency * (driveGain * 0.85) + cur.uy * 0.16) * dtReal;

        // Soft wall-avoidance arc steering
        const marginX = TANK_HALF_W - 0.52;
        const topLim = WATER_TOP_Y + 0.35;
        const botLim = FLOOR_Y - 0.35;
        if (org.cx < -marginX) org.vx += (-marginX - org.cx) * 4.2 * dtReal;
        if (org.cx > marginX) org.vx += (marginX - org.cx) * 4.2 * dtReal;
        if (org.cy < topLim) org.vy += (topLim - org.cy) * 4.2 * dtReal;
        if (org.cy > botLim) org.vy += (botLim - org.cy) * 4.2 * dtReal;

        // Inter-organism anti-overlap repulsion (no clumping pull!)
        for (let j = 0; j < count; j++) {
          if (idx === j) continue;
          const other = this.organisms[j];
          const ox = org.cx - other.cx;
          const oy = org.cy - other.cy;
          const od = Math.max(0.08, Math.hypot(ox, oy));
          if (od < 0.78) {
            const push = (0.78 - od) * 3.0 * dtReal;
            org.vx += (ox / od) * push;
            org.vy += (oy / od) * push;
          }
        }

        // Water drag glide
        const drag = Math.exp(-2.0 * dtReal);
        org.vx *= drag;
        org.vy *= drag;

        const maxSpd = org.isMatriarch ? 1.35 : 2.15;
        const speed = Math.hypot(org.vx, org.vy);
        if (speed > maxSpd) {
          org.vx = (org.vx / speed) * maxSpd;
          org.vy = (org.vy / speed) * maxSpd;
        }

        org.cx = clamp(org.cx + org.vx * dtReal, -TANK_HALF_W + 0.32, TANK_HALF_W - 0.32);
        org.cy = clamp(org.cy + org.vy * dtReal, WATER_TOP_Y + 0.28, FLOOR_Y - 0.28);

        // Squash & velocity-aligned lean
        org.squash = clamp(1.0 - curSin * 0.10, 0.84, 1.16);
        org.tilt = clamp(org.vx * 0.28, -0.34, 0.34);

        // Slow metabolic decay
        org.energy = Math.max(15, org.energy - 0.45 * dtReal);
      }
    }

    _stepParticles(sleepSeal) {
      const n = N;
      const effectiveNoise = sleepSeal ? this.noiseSigma * 0.2 : this.noiseSigma;

      for (let i = 0; i < n; i++) {
        const pxi = this.px[i];
        const pyi = this.py[i];
        const q1i = this.q1[i];
        const q2i = this.q2[i];
        const q3i = this.q3[i];

        let qBar1 = 0, qBar2 = 0, qBar3 = 0, activeNeighbors = 0;
        let fPairX = 0, fPairY = 0;

        for (let j = 0; j < n; j++) {
          if (i === j) {
            this.A[i * n + j] = 0;
            continue;
          }
          const dx = this.px[j] - pxi;
          const dy = this.py[j] - pyi;
          const rSq = dx * dx + dy * dy;

          if (rSq <= R_CUTOFF_SQ) {
            const r = Math.sqrt(rSq);
            if (this.isClosed[j] === 0) {
              this.A[i * n + j] = 1;
              this.A_accum[i * n + j] += 1;
              qBar1 += this.q1[j];
              qBar2 += this.q2[j];
              qBar3 += this.q3[j];
              activeNeighbors++;
            } else {
              this.A[i * n + j] = 0;
            }

            const dq3 = Math.abs(this.q3[j] - q3i) / 10.0;
            const wf = 8.0 * Math.exp(-2.0 * dq3) - 2.0;
            const rSafe = r < R_SAFE_MIN ? R_SAFE_MIN : r;
            const invR = 1.0 / rSafe;
            const coeff = (wf * invR - 2.2 * invR * invR) * invR;
            fPairX += dx * coeff;
            fPairY += dy * coeff;
          } else {
            this.A[i * n + j] = 0;
          }
        }

        if (activeNeighbors > 0) {
          qBar1 = clamp(qBar1 / activeNeighbors, -24, 24);
          qBar2 = clamp(qBar2 / activeNeighbors, -24, 24);
          qBar3 = clamp(qBar3 / activeNeighbors, -24, 24);
        } else {
          qBar1 = q1i;
          qBar2 = q2i;
          qBar3 = q3i;
        }

        const k = this.kappa[i];
        const sync = 0.35;
        const dq1 = k * (10.0 * (q2i - q1i)) + sync * (qBar1 - q1i);
        const dq2 = k * (32.0 * q1i - q2i - q1i * q3i) + sync * (qBar2 - q2i);
        const dq3 = k * (q1i * q2i - (8.0 / 3.0) * q3i) + sync * (qBar3 - q3i);

        const nq = SQRT_DT * effectiveNoise * 0.45;
        this._nextQ1[i] = clamp(q1i + DT * dq1 + nq * randn(), -60, 60);
        this._nextQ2[i] = clamp(q2i + DT * dq2 + nq * randn(), -60, 60);
        this._nextQ3[i] = clamp(q3i + DT * dq3 + nq * randn(), -60, 60);

        // Anchor each particle softly to its assigned organism's moving body
        const org = this.organisms[this.ownerOrg[i]] || this.organisms[0];
        const anchorK = this.isMergedStorm ? 0.95 : 1.35;
        const fxOrg = anchorK * (org.cx - pxi);
        const fyOrg = anchorK * (org.cy - pyi);

        let ax = (1 / 36) * fPairX - DAMPING * this.vx[i] + fxOrg;
        let ay = (1 / 36) * fPairY - DAMPING * this.vy[i] + fyOrg;

        const aMag = Math.hypot(ax, ay);
        if (aMag > 35.0) {
          const s = 35.0 / aMag;
          ax *= s;
          ay *= s;
        }

        const nv = SQRT_DT * effectiveNoise * 0.22;
        let vxNext = this.vx[i] + DT * ax + nv * randn();
        let vyNext = this.vy[i] + DT * ay + nv * randn();
        const vMag = Math.hypot(vxNext, vyNext);
        if (vMag > 3.0) {
          const s = 3.0 / vMag;
          vxNext *= s;
          vyNext *= s;
        }

        this._nextVx[i] = vxNext;
        this._nextVy[i] = vyNext;
        this._nextPx[i] = clamp(pxi + DT * vxNext, -TANK_HALF_W + 0.1, TANK_HALF_W - 0.1);
        this._nextPy[i] = clamp(pyi + DT * vyNext, WATER_TOP_Y + 0.1, FLOOR_Y - 0.1);
      }

      this.px.set(this._nextPx);
      this.py.set(this._nextPy);
      this.vx.set(this._nextVx);
      this.vy.set(this._nextVy);
      this.q1.set(this._nextQ1);
      this.q2.set(this._nextQ2);
      this.q3.set(this._nextQ3);
      this.accumSteps++;
    }

    identifyMarkovBlanket() {
      const n = N;
      const invSteps = this.accumSteps > 0 ? 1 / this.accumSteps : 1;

      for (let idx = 0; idx < n * n; idx++) {
        this.A_bar[idx] = this.A_accum[idx] * invSteps;
        this.A_accum[idx] = 0;
      }
      this.accumSteps = 0;

      for (let i = 0; i < n; i++) {
        for (let j = i; j < n; j++) {
          let ata = 0;
          for (let k = 0; k < n; k++) {
            ata += this.A_bar[k * n + i] * this.A_bar[k * n + j];
          }
          const val = this.A_bar[i * n + j] + this.A_bar[j * n + i] + ata;
          this.B[i * n + j] = val;
          this.B[j * n + i] = val;
        }
      }

      const nextU = new Float64Array(n);
      for (let iter = 0; iter < 18; iter++) {
        let normSq = 0;
        for (let i = 0; i < n; i++) {
          let sum = 0;
          const rowOffset = i * n;
          for (let j = 0; j < n; j++) sum += this.B[rowOffset + j] * this.u1[j];
          nextU[i] = Math.abs(sum);
          normSq += nextU[i] * nextU[i];
        }
        const norm = Math.sqrt(normSq) || 1;
        for (let i = 0; i < n; i++) this.u1[i] = nextU[i] / norm;
      }

      const indices = Array.from({ length: n }, (_, i) => i);
      indices.sort((a, b) => this.u1[b] - this.u1[a]);

      const isInternal = new Uint8Array(n);
      for (let r = 0; r < CORE_K_TOTAL; r++) {
        isInternal[indices[r]] = 1;
        this.role[indices[r]] = 'internal';
      }

      for (let i = 0; i < n; i++) {
        if (isInternal[i]) continue;
        let maxLink = 0;
        for (let c = 0; c < CORE_K_TOTAL; c++) {
          const bVal = this.B[i * n + indices[c]];
          if (bVal > maxLink) maxLink = bVal;
        }
        if (maxLink > 0.12) {
          this.role[i] = this.isClosed[i] ? 'active' : 'sensory';
        } else {
          this.role[i] = 'external';
        }
      }
    }

    _updateHomeostasis(dtReal) {
      let intQ1 = 0, intQ2 = 0, intQ3 = 0, intCount = 0;
      for (let i = 0; i < N; i++) {
        if (this.role[i] === 'internal') {
          intQ1 += this.q1[i];
          intQ2 += this.q2[i];
          intQ3 += this.q3[i];
          intCount++;
        }
      }
      if (intCount > 0) {
        intQ1 /= intCount;
        intQ2 /= intCount;
        intQ3 /= intCount;
      }

      let predErr = 0, blanketCount = 0;
      for (let i = 0; i < N; i++) {
        if (this.role[i] === 'sensory' || this.role[i] === 'active') {
          predErr += Math.hypot(this.q1[i] - intQ1, this.q2[i] - intQ2, this.q3[i] - intQ3);
          blanketCount++;
        }
      }

      const avgErr = blanketCount > 0 ? predErr / blanketCount : 0;
      if (this._baselineErr === null) this._baselineErr = avgErr;
      else this._baselineErr = this._baselineErr * 0.992 + avgErr * 0.008;

      const excessErr = Math.max(0, avgErr - this._baselineErr);
      const rawSurprise = clamp(0.06 + (excessErr / 12.0) * 0.55 + (this.cpuStorm ? 0.25 : 0), 0, 1.2);
      this.surprise = this.surprise * 0.88 + rawSurprise * 0.12;
      this.surpriseHistory.push(this.surprise);
      if (this.surpriseHistory.length > 120) this.surpriseHistory.shift();

      const fatigueRate = 0.22 + Math.max(0, this.surprise - 0.18) * 5.0;
      this.fatigue = Math.min(100, this.fatigue + fatigueRate * dtReal);
      if (this.fatigue >= 100) this.induceSleep();
    }
  }

  global.MarkovSymbiont = global.MarkovSymbiont || {};
  global.MarkovSymbiont.PrimordialSoupEngine = PrimordialSoupEngine;
})(window);

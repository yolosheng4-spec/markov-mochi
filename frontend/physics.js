/**
 * Markov-Symbiont — Friston (2013) Primordial Soup & Markov Blanket Physics Engine (v2)
 * Features:
 * 1. Boundary Phase Transitions: 'elastic' (33% closed) | 'crystal' (75% closed) | 'dissolve'
 * 2. Rhythm Phase-Locking & Cursor Capture
 * 3. Hardware Pulse Ingestion (CPU/Net) & REM Standing-Wave Spectrum History
 * 4. Active Inference Evasion Vector
 */
(function (global) {
  'use strict';

  const N = 128;
  const BASE_CLOSED = 42;    // ~33% closed in elastic state
  const CRYSTAL_CLOSED = 96; // 75% closed in Crystal Lock state
  const CORE_K = 8;
  const DT = 1 / 512;
  const SQRT_DT = Math.sqrt(DT);
  const R_CUTOFF = 1.15;
  const R_CUTOFF_SQ = R_CUTOFF * R_CUTOFF;
  const R_SAFE_MIN = 0.16;
  const DAMPING = 0.35;
  const WELL_K = 0.08;
  const SLEEP_DURATION_SEC = 12.0;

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
      this.dt = DT;
      this.substepsPerFrame = 10;

      this.noiseSigma = 1.0;
      this.perturbationStrength = 1.0;

      // Particle arrays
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

      // Double buffers for synchronous integration
      this._nextPx = new Float64Array(N);
      this._nextPy = new Float64Array(N);
      this._nextVx = new Float64Array(N);
      this._nextVy = new Float64Array(N);
      this._nextQ1 = new Float64Array(N);
      this._nextQ2 = new Float64Array(N);
      this._nextQ3 = new Float64Array(N);

      this.extFx = new Float64Array(N);
      this.extFy = new Float64Array(N);

      // Adjacency & Markov Blanket matrices
      this.A = new Uint8Array(N * N);
      this.A_accum = new Float64Array(N * N);
      this.A_bar = new Float64Array(N * N);
      this.B = new Float64Array(N * N);
      this.u1 = new Float64Array(N);
      this.accumSteps = 0;
      this.frameCount = 0;

      // Homeostasis, Surprise & Sleep
      this.surprise = 0.08;
      this._baselineErr = null;
      this._baselineKin = null;
      this.surpriseHistory = new Array(120).fill(0.08);
      this.fatigue = 0;
      this.isSleeping = false;
      this.sleepTimer = 0;
      this.sleepDuration = SLEEP_DURATION_SEC;

      // Direction 1: Boundary Phase Transitions
      this.phase = 'elastic'; // 'elastic' | 'crystal' | 'dissolve'
      this.activeClosedCount = BASE_CLOSED;
      this.chaosLoad = 0;
      this.boredomTimer = 0;
      this.crystalImpactTimer = 0;
      this.scanWavePhase = 0;

      // Direction 2: Rhythm Phase-Locking & Cursor Capture
      this._lastPtrX = 0;
      this._lastPtrY = 0;
      this._lastPtrTime = 0;
      this._lastPtrAngle = null;
      this._angVelSamples = [];
      this.externalRhythmHz = 1.0;
      this.phaseLockScore = 0;
      this.isCursorCaptured = false;
      this.corePhase = 0;

      // Direction 3: Hardware Pulse & Load Spectrum
      this.cpuLoad = 0;
      this.netBurst = 0;
      this.loadSpectrumHistory = [];

      // Direction 2/3/5 v3: Entropy Digestion, Flow-Anchor & Collision Squeeze
      this.entropyFlashTimer = 0;
      this.entropyType = 'none'; // 'low' | 'high' | 'none'
      this.lastDigestedEntropy = 4.0;
      this.entropyMemory = [];
      this.isFlowAnxious = false;
      this.appSwitches30s = 0;
      this.externalSqueezeX = 1.0;
      this.externalSqueezeY = 1.0;

      // Direction 4: Active Inference evasion
      this._lastShockX = 0;
      this._lastShockY = 0;

      this._anchorX = 0;
      this._anchorY = -0.1;
      this.wakeTrajectoryBuffer = [];
      this.shockwaves = [];
      this.typingCadence = 0;

      this.archTargetX = new Float64Array(N);
      this.archTargetY = new Float64Array(N);

      this.onSleepStart = null;
      this.onSleepEnd = null;
      this.onPhaseChange = null;

      this.init();
    }

    _setPhase(newPhase) {
      if (this.phase === newPhase) return;
      this.phase = newPhase;
      if (typeof this.onPhaseChange === 'function') {
        this.onPhaseChange(newPhase);
      }
    }

    _updateClosedMask(targetCount) {
      this.activeClosedCount = Math.round(targetCount);
      for (let i = 0; i < N; i++) {
        this.isClosed[i] = i < this.activeClosedCount ? 1 : 0;
      }
    }

    _assignArchTargetsByRole() {
      const internals = [];
      const blanket = [];
      for (let i = 0; i < N; i++) {
        if (this.role[i] === 'internal') internals.push(i);
        else if (this.role[i] === 'sensory' || this.role[i] === 'active') blanket.push(i);
      }

      for (let k = 0; k < internals.length; k++) {
        const idx = internals[k];
        const a = (k / Math.max(1, internals.length)) * Math.PI * 2;
        this.archTargetX[idx] = Math.cos(a) * 0.22;
        this.archTargetY[idx] = Math.sin(a) * 0.16 - 0.12;
      }

      const bLen = blanket.length;
      for (let k = 0; k < bLen; k++) {
        const idx = blanket[k];
        const t = k / Math.max(1, bLen);
        if (t < 0.65) {
          const u = t / 0.65;
          const angle = Math.PI + u * Math.PI;
          const r = 0.52 + (k % 3) * 0.08;
          this.archTargetX[idx] = Math.cos(angle) * r * 1.05;
          this.archTargetY[idx] = Math.sin(angle) * r * 0.92 + 0.05;
        } else {
          const side = k % 2 === 0 ? -1 : 1;
          const leg = (t - 0.65) / 0.35;
          this.archTargetX[idx] = side * (0.36 + leg * 0.14);
          this.archTargetY[idx] = 0.12 + leg * 0.34;
        }
      }
    }

    init() {
      this.phase = 'elastic';
      this.activeClosedCount = BASE_CLOSED;
      this.chaosLoad = 0;
      this.boredomTimer = 0;
      this.phaseLockScore = 0;
      this.isCursorCaptured = false;

      for (let i = 0; i < N; i++) {
        this.isClosed[i] = i < BASE_CLOSED ? 1 : 0;
        const angle = (i / N) * Math.PI * 2 + randn() * 0.2;
        const radius = this.isClosed[i]
          ? 0.55 + Math.random() * 0.45
          : Math.sqrt(Math.random()) * 0.55;

        this.px[i] = Math.cos(angle) * radius;
        this.py[i] = Math.sin(angle) * radius;
        this.vx[i] = 0;
        this.vy[i] = 0;

        this.q1[i] = 1.0 + randn() * 0.6;
        this.q2[i] = 1.0 + randn() * 0.6;
        this.q3[i] = 18.0 + randn() * 1.2;

        const u = Math.random();
        this.kappa[i] = (1 / 32) * (1 - Math.exp(-4 * u));
        this.role[i] = 'external';
      }

      this.A_accum.fill(0);
      this.accumSteps = 0;
      this.u1.fill(1 / Math.sqrt(N));
      this._baselineErr = null;
      this._baselineKin = null;
      this.surprise = 0.08;
      this._anchorX = 0;
      this._anchorY = -0.1;

      this._computeAdjacencyAndStep(false);
      this.identifyMarkovBlanket();
    }

    /**
     * Track pointer movement for Rhythm Phase-Locking & Cursor Capture.
     */
    trackPointerRhythm(worldX, worldY) {
      if (this.isSleeping || this.phase === 'crystal') return;

      const now = Date.now() / 1000;
      const dt = now - this._lastPtrTime;
      const moveDist = Math.hypot(worldX - this._lastPtrX, worldY - this._lastPtrY);

      if (moveDist > 0.02) {
        this.boredomTimer = Math.max(0, this.boredomTimer - 1.5);
        if (this.phase === 'dissolve') {
          this._setPhase('elastic');
        }
      }

      if (dt > 0.012 && dt < 0.35 && moveDist > 0.025) {
        const anchor = this.getBodyAnchor();
        const angle = Math.atan2(worldY - anchor.y, worldX - anchor.x);
        if (this._lastPtrAngle !== null) {
          let dAngle = angle - this._lastPtrAngle;
          while (dAngle > Math.PI) dAngle -= Math.PI * 2;
          while (dAngle < -Math.PI) dAngle += Math.PI * 2;
          const omega = Math.abs(dAngle) / dt; // rad/s
          if (omega > 0.8 && omega < 18.0) {
            this._angVelSamples.push(omega);
            if (this._angVelSamples.length > 24) this._angVelSamples.shift();
          }
        }
        this._lastPtrAngle = angle;
      }

      this._lastPtrX = worldX;
      this._lastPtrY = worldY;
      this._lastPtrTime = now;
    }

    applyPerturbation(worldX, worldY, strengthScale = 1.0) {
      if (this.isSleeping) return;

      this.boredomTimer = 0;
      if (this.phase === 'dissolve') {
        this._setPhase('elastic');
      }

      // Accumulate chaosLoad from forceful pokes -> can trigger Crystal Lock!
      this.chaosLoad = Math.min(1.2, this.chaosLoad + 0.075 * strengthScale);
      this._lastShockX = worldX;
      this._lastShockY = worldY;

      if (this.phase === 'crystal') {
        // Dead Crystal ignores physical & electrochemical perturbations!
        this.crystalImpactTimer = 0.22;
        this.shockwaves.push({ x: worldX, y: worldY, age: 0, maxAge: 0.25, crystal: true });
        return;
      }

      const radius = 1.45;
      const forceMag = 26.0 * this.perturbationStrength * strengthScale;
      let hitAny = false;

      for (let i = 0; i < N; i++) {
        const dx = this.px[i] - worldX;
        const dy = this.py[i] - worldY;
        const dist = Math.hypot(dx, dy);
        if (dist < radius) {
          const falloff = 1 - dist / radius;
          const safeDist = Math.max(dist, 0.08);
          this.extFx[i] += (dx / safeDist) * forceMag * falloff;
          this.extFy[i] += (dy / safeDist) * forceMag * falloff;

          this.q1[i] = clamp(this.q1[i] + randn() * 4.5 * falloff, -50, 50);
          this.q2[i] = clamp(this.q2[i] + randn() * 4.5 * falloff, -50, 50);
          this.q3[i] = clamp(this.q3[i] + randn() * 3.5 * falloff, -50, 50);
          hitAny = true;
        }
      }

      if (hitAny) {
        this.surprise = Math.min(1.2, this.surprise + 0.20 * strengthScale);
        this.phaseLockScore = Math.max(0, this.phaseLockScore - 0.15);
        this.isCursorCaptured = false;
        this.shockwaves.push({ x: worldX, y: worldY, age: 0, maxAge: 0.45, crystal: false });
      }
    }

    /**
     * Direction 3: Ingest macOS hardware pulse (CPU % and Network burst)
     */
    applyHardwarePulse(cpuPct, netBurst) {
      this.cpuLoad = clamp(cpuPct / 100, 0, 1);
      this.netBurst = clamp(netBurst, 0, 1);

      this.loadSpectrumHistory.push(clamp(this.cpuLoad * 0.7 + this.netBurst * 0.3, 0, 1));
      if (this.loadSpectrumHistory.length > 64) {
        this.loadSpectrumHistory.shift();
      }

      if (this.isSleeping || this.phase === 'crystal') return;

      const pulseMag = (this.cpuLoad * 1.4 + this.netBurst * 2.2) * this.perturbationStrength;
      if (pulseMag > 0.15) {
        this.boredomTimer = Math.max(0, this.boredomTimer - 0.15);
        for (let i = 0; i < N; i++) {
          if (this.role[i] === 'external' || this.role[i] === 'sensory') {
            const r = Math.max(Math.hypot(this.px[i], this.py[i]), 0.1);
            const wave = Math.sin(this.frameCount * 0.18 + i * 0.4) * pulseMag;
            this.extFx[i] += (this.px[i] / r) * wave;
            this.extFy[i] += (this.py[i] / r) * wave;
          }
        }
      }
    }

    applyTypingRipple(cps) {
      this.typingCadence = cps;
      if (this.isSleeping || this.phase === 'crystal' || cps <= 0.1) return;
      this.boredomTimer = Math.max(0, this.boredomTimer - 0.2);

      const rippleMag = Math.min(cps, 12) * 0.45 * this.perturbationStrength;
      for (let i = 0; i < N; i++) {
        if (this.role[i] === 'external' || this.role[i] === 'sensory') {
          const r = Math.max(Math.hypot(this.px[i], this.py[i]), 0.1);
          const radial = Math.sin(this.frameCount * 0.25 + i * 0.3) * rippleMag;
          this.extFx[i] += (this.px[i] / r) * radial;
          this.extFy[i] += (this.py[i] / r) * radial;
        }
      }
    }

    /**
     * Direction 4: Active Inference evasion / soothing output for desktop window
     */
    getActiveInferenceVector() {
      if (this.isSleeping || this.phase === 'crystal' || this.surprise < 0.36) {
        return { evadeX: 0, evadeY: 0, sootheHz: 1.0 };
      }
      const anchor = this.getBodyAnchor();
      const dx = anchor.x - this._lastShockX;
      const dy = anchor.y - this._lastShockY;
      const dist = Math.max(0.2, Math.hypot(dx, dy));
      const mag = Math.min(1.0, (this.surprise - 0.36) * 1.8);
      return {
        evadeX: (dx / dist) * mag,
        evadeY: (dy / dist) * mag,
        sootheHz: 1.0
      };
    }

    /**
     * Direction 2 (v3): Digest a dropped file's Shannon entropy (0..8 bits/byte)
     */
    ingestFileEntropy(shannonEntropy, sizeBytes) {
      if (this.isSleeping) return;
      this.boredomTimer = 0;
      if (this.phase === 'dissolve') this._setPhase('elastic');

      this.lastDigestedEntropy = clamp(shannonEntropy, 0, 8);
      this.entropyMemory.push(this.lastDigestedEntropy);
      if (this.entropyMemory.length > 16) this.entropyMemory.shift();

      if (shannonEntropy < 4.6) {
        // Low-entropy ordered data -> resonance glow & surprise drops
        this.entropyType = 'low';
        this.entropyFlashTimer = 1.8;
        this.surprise = Math.max(0.02, this.surprise * 0.25);
        this.chaosLoad = Math.max(0, this.chaosLoad - 0.35);
      } else if (shannonEntropy >= 5.6) {
        // High-entropy chaotic data -> indigestion surprise spike & red oscillation
        this.entropyType = 'high';
        this.entropyFlashTimer = 2.4;
        this.surprise = Math.min(1.25, this.surprise + 0.55);
        this.fatigue = Math.min(98, this.fatigue + 24);
        for (let i = 0; i < N; i++) {
          this.q1[i] = clamp(this.q1[i] + randn() * 5.0, -50, 50);
          this.q2[i] = clamp(this.q2[i] + randn() * 5.0, -50, 50);
        }
      } else {
        this.entropyType = 'low';
        this.entropyFlashTimer = 1.0;
        this.surprise = Math.max(0.05, this.surprise * 0.65);
      }
      this.loadSpectrumHistory.push(clamp(shannonEntropy / 8.0, 0, 1));
      if (this.loadSpectrumHistory.length > 64) this.loadSpectrumHistory.shift();
    }

    /**
     * Direction 5 (v3): Flow-Anchor 0.1 Hz soothing biofeedback on rapid app switching
     */
    setFlowState(appSwitches30s) {
      this.appSwitches30s = appSwitches30s;
      this.isFlowAnxious = appSwitches30s >= 6;
    }

    setExternalSqueeze(sx, sy) {
      this.externalSqueezeX = clamp(sx || 1.0, 0.72, 1.32);
      this.externalSqueezeY = clamp(sy || 1.0, 0.72, 1.32);
    }

    induceSleep() {
      if (this.isSleeping) return;
      this.isSleeping = true;
      this.sleepTimer = 0;
      this.fatigue = 100;
      this.isCursorCaptured = false;
      this.extFx.fill(0);
      this.extFy.fill(0);

      if (typeof this.onSleepStart === 'function') {
        this.onSleepStart();
      }
    }

    stepFrame(dtReal = 1 / 60) {
      this.frameCount++;

      for (let s = this.shockwaves.length - 1; s >= 0; s--) {
        this.shockwaves[s].age += dtReal;
        if (this.shockwaves[s].age >= this.shockwaves[s].maxAge) {
          this.shockwaves.splice(s, 1);
        }
      }

      if (this.crystalImpactTimer > 0) {
        this.crystalImpactTimer = Math.max(0, this.crystalImpactTimer - dtReal);
      }
      if (this.entropyFlashTimer > 0) {
        this.entropyFlashTimer = Math.max(0, this.entropyFlashTimer - dtReal);
        if (this.entropyFlashTimer === 0) this.entropyType = 'none';
      }

      // Update Phase Transitions & Rhythm Phase-Locking
      this._updatePhaseTransitions(dtReal);
      this._updateRhythmLock(dtReal);

      if (this.isSleeping) {
        this.sleepTimer += dtReal;
        for (let sub = 0; sub < this.substepsPerFrame; sub++) {
          this._computeAdjacencyAndStep(true);
        }
        this.surprise = this.surprise * 0.9;
        this.fatigue = Math.max(0, 100 * (1 - this.sleepTimer / this.sleepDuration));

        if (this.sleepTimer >= this.sleepDuration) {
          this.isSleeping = false;
          this.sleepTimer = 0;
          this.fatigue = 0;
          this.wakeTrajectoryBuffer = [];
          if (typeof this.onSleepEnd === 'function') {
            this.onSleepEnd();
          }
        }
      } else {
        for (let sub = 0; sub < this.substepsPerFrame; sub++) {
          this._computeAdjacencyAndStep(false);
        }
        this.extFx.fill(0);
        this.extFy.fill(0);
        this._updateHomeostasis(dtReal);
      }

      this._updateBodyAnchor();

      if (this.frameCount % 60 === 0) {
        this.identifyMarkovBlanket();
      }
    }

    _updatePhaseTransitions(dtReal) {
      if (this.isSleeping) return;

      // Decay chaosLoad slowly when undisturbed
      this.chaosLoad = Math.max(0, this.chaosLoad - 0.085 * dtReal);

      if (this.phase === 'elastic') {
        if (this.chaosLoad >= 0.72) {
          this._setPhase('crystal');
        } else if (this.chaosLoad < 0.12 && this.surprise < 0.32 && this.phaseLockScore < 0.25) {
          this.boredomTimer += dtReal;
          if (this.boredomTimer >= 16.0) {
            this._setPhase('dissolve');
          }
        }
      } else if (this.phase === 'crystal') {
        // Crystal Lock: ramp closed particles up to 75% (96/128), force surprise -> 0
        if (this.activeClosedCount < CRYSTAL_CLOSED) {
          this._updateClosedMask(Math.min(CRYSTAL_CLOSED, this.activeClosedCount + 2));
        }
        this.surprise = this.surprise * 0.92;
        if (this.chaosLoad <= 0.22) {
          this._setPhase('elastic');
        }
      } else if (this.phase === 'dissolve') {
        this.scanWavePhase += dtReal * 2.2;
      }

      if (this.phase !== 'crystal' && this.activeClosedCount > BASE_CLOSED) {
        this._updateClosedMask(Math.max(BASE_CLOSED, this.activeClosedCount - 1));
      }
    }

    _updateRhythmLock(dtReal) {
      if (this.isSleeping || this.phase === 'crystal') {
        this.phaseLockScore = 0;
        this.isCursorCaptured = false;
        return;
      }

      const now = Date.now() / 1000;
      const idleSec = now - this._lastPtrTime;

      if (idleSec < 0.45 && this._angVelSamples.length >= 8) {
        const mean = this._angVelSamples.reduce((a, b) => a + b, 0) / this._angVelSamples.length;
        let variance = 0;
        for (const v of this._angVelSamples) variance += (v - mean) * (v - mean);
        variance /= this._angVelSamples.length;
        const cv = Math.sqrt(variance) / Math.max(0.5, mean);

        if (cv < 0.45) {
          // Steady periodic motion detected -> phase-lock!
          this.externalRhythmHz = clamp(mean / (Math.PI * 2), 0.4, 3.2);
          this.phaseLockScore = Math.min(1.0, this.phaseLockScore + dtReal * 0.42);
        } else {
          this.phaseLockScore = Math.max(0, this.phaseLockScore - dtReal * 0.25);
        }
      } else {
        this.phaseLockScore = Math.max(0, this.phaseLockScore - dtReal * 0.35);
        if (idleSec > 0.8) this._angVelSamples.length = 0;
      }

      this.isCursorCaptured = this.phaseLockScore > 0.80;
      const targetHz = this.isCursorCaptured ? this.externalRhythmHz : 1.0;
      this.corePhase += dtReal * targetHz * Math.PI * 2;
    }

    _computeAdjacencyAndStep(sleepSeal) {
      const n = N;
      const isCrystal = this.phase === 'crystal';
      const effectiveNoise = (sleepSeal || isCrystal) ? this.noiseSigma * 0.15 : this.noiseSigma;

      let comX = 0, comY = 0, comCount = 0;
      for (let i = 0; i < n; i++) {
        if (this.role[i] !== 'external') {
          comX += this.px[i];
          comY += this.py[i];
          comCount++;
        }
      }
      if (comCount > 0) {
        comX /= comCount;
        comY /= comCount;
      }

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

        const damp = (sleepSeal || isCrystal) ? 0.8 : DAMPING;
        const well = (sleepSeal || isCrystal) ? 0.28 : WELL_K;

        let archFx = 0;
        let archFy = 0;
        if (this.role[i] !== 'external') {
          const phaseScale = isCrystal ? 1.6 : this.phase === 'dissolve' ? 0.35 : 1.0;
          const calmFactor = sleepSeal ? 1.5 : Math.max(0.15, 1.0 - this.surprise * 1.1);
          const archK = 0.55 * calmFactor * phaseScale;
          archFx = archK * (this.archTargetX[i] - pxi);
          archFy = archK * (this.archTargetY[i] - pyi);
        }

        const centerPullX = -0.35 * comX;
        const centerPullY = -0.35 * comY;

        let ax = (1 / 32) * fPairX - damp * this.vx[i] - well * pxi + archFx + centerPullX + this.extFx[i];
        let ay = (1 / 32) * fPairY - damp * this.vy[i] - well * pyi + archFy + centerPullY + this.extFy[i];

        const aMag = Math.hypot(ax, ay);
        if (aMag > 40.0) {
          const s = 40.0 / aMag;
          ax *= s;
          ay *= s;
        }

        const nv = SQRT_DT * effectiveNoise * 0.25;
        let vxNext = this.vx[i] + DT * ax + nv * randn();
        let vyNext = this.vy[i] + DT * ay + nv * randn();

        const vMag = Math.hypot(vxNext, vyNext);
        if (vMag > 3.2) {
          const s = 3.2 / vMag;
          vxNext *= s;
          vyNext *= s;
        }

        let pxNext = pxi + DT * vxNext;
        let pyNext = pyi + DT * vyNext;

        const pRad = Math.hypot(pxNext, pyNext);
        if (pRad > 2.8) {
          const pull = 2.8 / pRad;
          pxNext *= pull;
          pyNext *= pull;
          vxNext *= -0.35;
          vyNext *= -0.35;
        }

        this._nextVx[i] = vxNext;
        this._nextVy[i] = vyNext;
        this._nextPx[i] = pxNext;
        this._nextPy[i] = pyNext;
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
      for (let iter = 0; iter < 24; iter++) {
        let normSq = 0;
        for (let i = 0; i < n; i++) {
          let sum = 0;
          const rowOffset = i * n;
          for (let j = 0; j < n; j++) {
            sum += this.B[rowOffset + j] * this.u1[j];
          }
          nextU[i] = Math.abs(sum);
          normSq += nextU[i] * nextU[i];
        }
        const norm = Math.sqrt(normSq) || 1;
        for (let i = 0; i < n; i++) {
          this.u1[i] = nextU[i] / norm;
        }
      }

      const indices = Array.from({ length: n }, (_, i) => i);
      indices.sort((a, b) => this.u1[b] - this.u1[a]);

      const isInternal = new Uint8Array(n);
      for (let r = 0; r < CORE_K; r++) {
        const idx = indices[r];
        isInternal[idx] = 1;
        this.role[idx] = 'internal';
      }

      for (let i = 0; i < n; i++) {
        if (isInternal[i]) continue;

        let maxLink = 0;
        let inInfluence = 0;
        let outInfluence = 0;

        for (let c = 0; c < CORE_K; c++) {
          const coreIdx = indices[c];
          const bVal = this.B[i * n + coreIdx];
          if (bVal > maxLink) maxLink = bVal;
          inInfluence += this.A_bar[coreIdx * n + i];
          outInfluence += this.A_bar[i * n + coreIdx];
        }

        if (maxLink > 0.15) {
          if (this.isClosed[i] || outInfluence > inInfluence) {
            this.role[i] = 'active';
          } else {
            this.role[i] = 'sensory';
          }
        } else {
          this.role[i] = 'external';
        }
      }

      this._assignArchTargetsByRole();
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

      let predErr = 0;
      let blanketKinetic = 0;
      let blanketCount = 0;

      for (let i = 0; i < N; i++) {
        if (this.role[i] === 'sensory' || this.role[i] === 'active') {
          const dq1 = this.q1[i] - intQ1;
          const dq2 = this.q2[i] - intQ2;
          const dq3 = this.q3[i] - intQ3;
          predErr += Math.sqrt(dq1 * dq1 + dq2 * dq2 + dq3 * dq3);
          blanketKinetic += this.vx[i] * this.vx[i] + this.vy[i] * this.vy[i];
          blanketCount++;
        }
      }

      const avgErr = blanketCount > 0 ? predErr / blanketCount : 0;
      const avgKin = blanketCount > 0 ? blanketKinetic / blanketCount : 0;

      if (this._baselineErr === null) {
        this._baselineErr = avgErr;
        this._baselineKin = avgKin;
      } else {
        this._baselineErr = this._baselineErr * 0.992 + avgErr * 0.008;
        this._baselineKin = this._baselineKin * 0.992 + avgKin * 0.008;
      }

      const excessErr = Math.max(0, avgErr - this._baselineErr);
      const excessKin = Math.max(0, avgKin - this._baselineKin);

      let rawSurprise = clamp(0.07 + (excessErr / 12.0) * 0.65 + excessKin * 0.85, 0, 1.3);
      if (this.isCursorCaptured) {
        rawSurprise *= 0.25; // Prediction error drops when cursor rhythm is phase-locked
      }
      if (this.phase === 'crystal') {
        rawSurprise = 0.02;
      }

      this.surprise = this.surprise * 0.88 + rawSurprise * 0.12;
      this.surpriseHistory.push(this.surprise);
      if (this.surpriseHistory.length > 120) {
        this.surpriseHistory.shift();
      }

      if (this.frameCount % 3 === 0) {
        const snap = new Float32Array(N * 2);
        for (let i = 0; i < N; i++) {
          snap[i * 2] = this.px[i];
          snap[i * 2 + 1] = this.py[i];
        }
        this.wakeTrajectoryBuffer.push({ positions: snap, surprise: this.surprise });
        if (this.wakeTrajectoryBuffer.length > 140) {
          this.wakeTrajectoryBuffer.shift();
        }
      }

      const fatigueRate = 0.25 + Math.max(0, this.surprise - 0.18) * 5.5;
      this.fatigue = Math.min(100, this.fatigue + fatigueRate * dtReal);

      if (this.fatigue >= 100) {
        this.induceSleep();
      }
    }

    _updateBodyAnchor() {
      let cx = 0, cy = 0, count = 0;
      for (let i = 0; i < N; i++) {
        if (this.role[i] !== 'external') {
          cx += this.px[i];
          cy += this.py[i];
          count++;
        }
      }
      if (count > 0) {
        cx /= count;
        cy /= count;
      }
      this._anchorX = this._anchorX * 0.9 + cx * 0.1;
      this._anchorY = this._anchorY * 0.9 + (cy - 0.08) * 0.1;
    }

    getBodyAnchor() {
      return { x: this._anchorX, y: this._anchorY };
    }

    getCoreCentroid() {
      return this.getBodyAnchor();
    }
  }

  global.MarkovSymbiont = global.MarkovSymbiont || {};
  global.MarkovSymbiont.PrimordialSoupEngine = PrimordialSoupEngine;
})(window);

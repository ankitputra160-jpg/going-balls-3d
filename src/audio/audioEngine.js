// audioEngine.js — Continuous Speed-Reactive Web Audio Engine with Master Limiter
export class GameAudioEngine {
  constructor(basePath = './assets/06_custom_sfx_wav/') {
    this.basePath = basePath;
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.buffers = new Map();
    this.rollSource = null;
    this.rollGain = null;
    this.airSource = null;
    this.airGain = null;
    this.unlocked = false;
    this.loopsStarted = false;
    this.muted = false;
    this.wasGrounded = true;
    this.airTime = 0;
    this.coinStreak = 0;
    this.lastCoinTime = 0;
    this.lastBumpTime = 0;
    this._initPromise = null;
    this.loadStats = { total: 13, loaded: 0, failed: [], httpStatuses: {} };
    this.recentPlays = [];
    this.lastRollState = { speed: 0, isGrounded: true, targetGain: 0, targetPitch: 1, airGain: 0 };
  }

  async init() {
    if (this._initPromise) return this._initPromise;
    this._initPromise = (async () => {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.setValueAtTime(-6, this.ctx.currentTime);
        this.compressor.knee.setValueAtTime(12, this.ctx.currentTime);
        this.compressor.ratio.setValueAtTime(8, this.ctx.currentTime);
        this.compressor.attack.setValueAtTime(0.003, this.ctx.currentTime);
        this.compressor.release.setValueAtTime(0.15, this.ctx.currentTime);
        this.compressor.connect(this.ctx.destination);

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 1.0;
        this.masterGain.connect(this.compressor);
      }

      const files = [
        'wood_roll_loop',
        'air_whoosh_loop',
        'wood_land_thud_heavy',
        'wood_land_thud_light',
        'portal_chime',
        'box_smash_crunch',
        'side_wall_bump',
        'ball_jump',
        'coin_collect',
        'coin_combo',
        'speed_boost',
        'checkpoint_win',
        'game_over_fall',
      ];
      this.loadStats = { total: files.length, loaded: 0, failed: [], httpStatuses: {} };

      await Promise.all(
        files.map(async (name) => {
          try {
            const res = await fetch(`${this.basePath}${name}.wav`);
            this.loadStats.httpStatuses[name] = res.status;
            if (!res.ok) {
              this.loadStats.failed.push(`${name}:HTTP_${res.status}`);
              return;
            }
            const arr = await res.arrayBuffer();
            const decoded = await this.ctx.decodeAudioData(arr);
            this.buffers.set(name, decoded);
            this.loadStats.loaded += 1;
          } catch (err) {
            this.loadStats.failed.push(`${name}:${err?.message || 'decode_error'}`);
          }
        })
      );

      if (this.unlocked && !this.loopsStarted) {
        this._startLoopsIfReady();
      }
    })();
    return this._initPromise;
  }

  unlockAndStartLoops() {
    if (!this.ctx) {
      this.init();
    }
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.unlocked = true;
    this._startLoopsIfReady();
  }

  _startLoopsIfReady() {
    if (this.loopsStarted || !this.ctx || !this.masterGain) return;
    const rollBuf = this.buffers.get('wood_roll_loop');
    const airBuf = this.buffers.get('air_whoosh_loop');
    if (!rollBuf || !airBuf) return;

    this.loopsStarted = true;

    this.rollGain = this.ctx.createGain();
    this.rollGain.gain.value = 0.0;
    this.rollGain.connect(this.masterGain);
    this.rollSource = this.ctx.createBufferSource();
    this.rollSource.buffer = rollBuf;
    this.rollSource.loop = true;
    this.rollSource.connect(this.rollGain);
    this.rollSource.start(0);

    this.airGain = this.ctx.createGain();
    this.airGain.gain.value = 0.0;
    this.airGain.connect(this.masterGain);
    this.airSource = this.ctx.createBufferSource();
    this.airSource.buffer = airBuf;
    this.airSource.loop = true;
    this.airSource.connect(this.airGain);
    this.airSource.start(0);
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : 1.0,
        this.ctx.currentTime,
        0.03
      );
    }
  }

  resetFlightState() {
    this.wasGrounded = false;
    this.airTime = 0;
    this.lastRollState = { speed: 0, isGrounded: false, targetGain: 0, targetPitch: 0.78, airGain: 0 };
    if (this.ctx && this.loopsStarted) {
      const now = this.ctx.currentTime;
      this.rollGain.gain.setTargetAtTime(0, now, 0.02);
      this.airGain.gain.setTargetAtTime(0, now, 0.02);
    }
  }

  updateRollingState(speed, isGrounded, dt, verticalImpactSpeed = 0) {
    const norm = Math.min(1.0, speed / 24.0);
    const targetPitch = 0.78 + norm * 0.68; // 0.78x to 1.46x
    // Rich, full wood rolling rumble (0.80 to 1.00) whenever moving on wood
    const targetGain = isGrounded && !this.muted && speed > 0.35 ? 0.80 + norm * 0.20 : 0.0;
    const airNorm = Math.min(1.0, speed / 26.0);
    const airVol = !isGrounded && !this.muted && this.airTime > 0.06 ? 0.48 + airNorm * 0.42 : 0.0;

    this.lastRollState = {
      speed,
      isGrounded,
      targetGain,
      targetPitch,
      airGain: airVol,
    };

    if (!this.unlocked || !this.ctx) return;
    if (!this.loopsStarted) {
      this._startLoopsIfReady();
      if (!this.loopsStarted) return;
    }

    const now = this.ctx.currentTime;

    if (isGrounded) {
      if (!this.wasGrounded && this.airTime > 0.11) {
        if (this.airTime > 0.42 || Math.abs(verticalImpactSpeed) > 7.5) {
          this.playOneShot('wood_land_thud_heavy', 1.0);
        } else {
          this.playOneShot('wood_land_thud_light', 0.95);
        }
      }
      this.airTime = 0;

      this.rollGain.gain.setTargetAtTime(targetGain, now, 0.035);
      this.rollSource.playbackRate.setTargetAtTime(targetPitch, now, 0.045);
      this.airGain.gain.setTargetAtTime(0.0, now, 0.04);
    } else {
      this.airTime += dt;
      // Cut wood roll immediately when airborne; crossfade to air whoosh
      this.rollGain.gain.setTargetAtTime(0.0, now, 0.025);
      const nextAirVol = !this.muted && this.airTime > 0.06 ? 0.48 + airNorm * 0.42 : 0.0;
      this.lastRollState.airGain = nextAirVol;
      this.airGain.gain.setTargetAtTime(nextAirVol, now, 0.07);
    }

    this.wasGrounded = isGrounded;
  }

  playCoin() {
    const nowSec = performance.now() / 1000;
    if (nowSec - this.lastCoinTime < 0.85) {
      this.coinStreak = Math.min(8, this.coinStreak + 1);
    } else {
      this.coinStreak = 1;
    }
    this.lastCoinTime = nowSec;

    if (this.coinStreak >= 3) {
      const pitch = 1.0 + Math.min(0.28, (this.coinStreak - 3) * 0.05);
      this.playOneShot('coin_combo', 1.0, pitch);
    } else {
      this.playOneShot('coin_collect', 0.96, 0.98 + this.coinStreak * 0.04);
    }
  }

  playBump(impactStrength = 1.0) {
    const nowSec = performance.now() / 1000;
    if (nowSec - this.lastBumpTime < 0.14) return;
    this.lastBumpTime = nowSec;
    const vol = Math.max(0.95, Math.min(1.0, 0.95 + impactStrength * 0.05));
    this.playOneShot('side_wall_bump', vol, 0.94 + Math.random() * 0.12);
  }

  playOneShot(name, volume = 0.98, pitch = 1.0) {
    const normalizedVol = Math.max(0.95, Math.min(1.0, volume));
    this.recentPlays.push({ name, volume: normalizedVol, pitch, time: performance.now() });
    if (this.recentPlays.length > 40) this.recentPlays.shift();

    if (!this.unlocked || this.muted || !this.ctx || !this.masterGain) return;
    const buf = this.buffers.get(name);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    src.buffer = buf;
    src.playbackRate.value = pitch;
    gain.gain.value = normalizedVol;
    src.connect(gain);
    gain.connect(this.masterGain);
    src.start(0);
  }
}

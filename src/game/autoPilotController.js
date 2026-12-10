// autoPilotController.js — Realistic Thrilling Auto-Pilot + Zero-Popup Silent Instant Respawn

function sampleCenterlineAtZ(segments, z, fallbackPos) {
  let bestSeg = segments[segments.length - 1];
  for (const seg of segments) {
    if (z >= seg.startZ && z <= seg.endZ) {
      bestSeg = seg;
      break;
    }
  }
  let x = bestSeg.startX;
  let y = bestSeg.startY;
  let width = 4.6;
  let sharpTurnAhead = false;
  let rampAhead = false;

  const pts = bestSeg.waypoints;
  if (pts && pts.length > 0) {
    if (z <= pts[0].z) {
      x = pts[0].x;
      y = pts[0].y;
      width = pts[0].width;
      sharpTurnAhead = Boolean(pts[0].sharpTurnAhead);
      rampAhead = Boolean(pts[0].rampAhead);
    } else if (z >= pts[pts.length - 1].z) {
      const last = pts[pts.length - 1];
      x = last.x;
      y = last.y;
      width = last.width;
      sharpTurnAhead = Boolean(last.sharpTurnAhead);
      rampAhead = Boolean(last.rampAhead);
    } else {
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        if (z >= a.z && z <= b.z) {
          const span = Math.max(0.001, b.z - a.z);
          const t = (z - a.z) / span;
          x = a.x + (b.x - a.x) * t;
          y = a.y + (b.y - a.y) * t;
          width = Math.min(a.width, b.width);
          sharpTurnAhead = Boolean(a.sharpTurnAhead || b.sharpTurnAhead);
          rampAhead = Boolean(a.rampAhead || b.rampAhead);
          break;
        }
      }
    }
  } else {
    x = fallbackPos.x;
    y = fallbackPos.y;
  }
  return { x, y, width, sharpTurnAhead, rampAhead };
}

export class TrackScanner {
  constructor(getSegmentsFn) {
    this.getSegmentsFn = getSegmentsFn;
  }

  getSafeTargetPoint(targetZ, ballPos, ballVel = { x: 0, z: 12 }, elapsed = 0) {
    const segments = this.getSegmentsFn();
    if (!segments || segments.length === 0) {
      return {
        x: ballPos.x,
        y: ballPos.y,
        trackWidth: 4.5,
        sharpTurnAhead: false,
        rampAhead: false,
        rampApproach: false,
        rampCenterX: ballPos.x,
        movingObstacleBlocking: false,
      };
    }

    const fwdSpeed = Math.max(6, ballVel.z || 10);
    const nearDist = Math.min(4.5, Math.max(2.6, fwdSpeed * 0.22));
    const near = sampleCenterlineAtZ(segments, ballPos.z + nearDist, ballPos);
    const mid = sampleCenterlineAtZ(segments, ballPos.z + Math.min(10, targetZ - ballPos.z), ballPos);
    const far = sampleCenterlineAtZ(segments, targetZ, ballPos);

    let trackWidth = Math.min(near.width, mid.width);
    let sharpTurnAhead = near.sharpTurnAhead || mid.sharpTurnAhead || far.sharpTurnAhead;
    let rampAhead = near.rampAhead || mid.rampAhead || far.rampAhead;

    // Prioritize near centerline on narrow bridges / sharp curves so the ball tracks the deck cleanly
    const nearWeight = near.width < 2.5 ? 0.84 : near.sharpTurnAhead ? 0.72 : 0.52;
    let x = near.x * nearWeight + mid.x * (1 - nearWeight);
    const y = near.y;

    let movingObstacleBlocking = false;
    let evadeOffsetX = 0;
    let rampApproach = false;
    let rampCenterX = x;
    const scanMinZ = ballPos.z + 0.8;
    const scanMaxZ = ballPos.z + 22.0;

    for (const seg of segments) {
      if (seg.rampLaunch) {
        const rl = seg.rampLaunch;
        if (rl.rampStartZ - ballPos.z <= 22.0 && ballPos.z <= rl.lipZ + 1.5) {
          rampApproach = true;
          rampAhead = true;
          rampCenterX = rl.centerX;
        }
      }
      if (seg.endZ < scanMinZ || seg.startZ > scanMaxZ) continue;

      for (const wp of seg.waypoints || []) {
        if (wp.z >= scanMinZ && wp.z <= scanMaxZ) {
          if (wp.width < trackWidth) trackWidth = wp.width;
          if (wp.sharpTurnAhead) sharpTurnAhead = true;
          if (wp.rampAhead) rampAhead = true;
        }
      }

      // Predictive lookahead for swinging pendulums
      for (const p of seg.pendulums || []) {
        const dz = p.z - ballPos.z;
        if (dz >= 0.8 && dz <= 18.0) {
          const tArrival = dz / fwdSpeed;
          const futureAngle = Math.sin((elapsed + tArrival) * p.speed + p.phase) * p.maxAngle;
          const futureX = p.cx + Math.sin(futureAngle) * p.armLen;
          const distToLane = Math.abs(futureX - x);
          if (distToLane < 1.6) {
            const clearDir = futureX >= p.cx ? -1 : 1;
            evadeOffsetX += clearDir * 1.55;
            if (dz < 7.5 && Math.abs(futureX - ballPos.x) < 1.35) {
              movingObstacleBlocking = true;
            }
          }
        }
      }

      // Predictive lookahead for sliding barriers
      for (const b of seg.barriers || []) {
        const dz = b.z - ballPos.z;
        if (dz >= 0.8 && dz <= 18.0) {
          const tArrival = dz / fwdSpeed;
          const futureX = b.cx + Math.sin((elapsed + tArrival) * b.speed + b.phase) * b.amp;
          const distToLane = Math.abs(futureX - x);
          if (distToLane < 1.75) {
            const clearDir = futureX >= b.cx ? -1 : 1;
            evadeOffsetX += clearDir * 1.55;
            if (dz < 7.5 && Math.abs(futureX - ballPos.x) < 1.5) {
              movingObstacleBlocking = true;
            }
          }
        }
      }

      // Predictive lookahead for incoming rival balls
      for (const rb of seg.rivalBalls || []) {
        const rPos = rb.body.position;
        const rVel = rb.body.velocity;
        const dz = rPos.z - ballPos.z;
        if (dz >= 1.0 && dz <= 18.0) {
          const relSpeed = Math.max(4, fwdSpeed - rVel.z);
          const tArrival = dz / relSpeed;
          const futureX = rPos.x + rVel.x * tArrival;
          if (Math.abs(futureX - x) < 1.5) {
            evadeOffsetX += futureX >= x ? -1.45 : 1.45;
          }
        }
      }

      // Gently bias toward nearby uncollected coins when track is wide and clear
      if (!rampApproach && trackWidth >= 3.2 && Math.abs(evadeOffsetX) < 0.1 && !sharpTurnAhead) {
        let bestCoin = null;
        let bestCoinDist = 999;
        for (const coin of seg.coins || []) {
          if (!coin.collected && coin.z >= ballPos.z + 3 && coin.z <= ballPos.z + 15) {
            const dz = coin.z - ballPos.z;
            if (dz < bestCoinDist) {
              bestCoinDist = dz;
              bestCoin = coin;
            }
          }
        }
        if (bestCoin && Math.abs(bestCoin.x - x) < trackWidth * 0.34) {
          x = x * 0.65 + bestCoin.x * 0.35;
        }
      }
    }

    if (rampApproach) {
      x = rampCenterX;
    } else if (trackWidth >= 3.2 && evadeOffsetX !== 0) {
      const maxShift = Math.max(0.5, trackWidth * 0.35);
      x += Math.max(-maxShift, Math.min(maxShift, evadeOffsetX));
    }

    return {
      x,
      y,
      trackWidth,
      sharpTurnAhead,
      rampAhead,
      rampApproach,
      rampCenterX,
      movingObstacleBlocking,
    };
  }
}

export class SmartAutoPilot {
  constructor() {
    this.enabled = false;
    this.wobbleTimer = 0;
    this.respawnTimer = null;
    this.stuckTimer = 0;
    this.stuckAnchorZ = null;
  }

  resetStuckTracker(currentZ = null) {
    this.stuckTimer = 0;
    this.stuckAnchorZ = currentZ;
  }

  checkStuck(ballPos, ballVel, dt) {
    if (!this.enabled) {
      this.resetStuckTracker(null);
      return false;
    }
    if (this.stuckAnchorZ === null) {
      this.stuckAnchorZ = ballPos.z;
    }
    const speed = Math.hypot(ballVel.x, ballVel.z);
    const zProgress = Math.abs(ballPos.z - this.stuckAnchorZ);
    if (speed >= 0.6 && zProgress >= 0.25) {
      this.stuckTimer = 0;
      this.stuckAnchorZ = ballPos.z;
      return false;
    }
    this.stuckTimer += dt;
    if (this.stuckTimer >= 1.0) {
      this.stuckTimer = 0;
      this.stuckAnchorZ = null;
      return true;
    }
    return false;
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    this.resetStuckTracker(null);
    if (!this.enabled && this.respawnTimer) {
      clearTimeout(this.respawnTimer);
      this.respawnTimer = null;
    }
  }

  /**
   * Computes steering (-1..1) and forward throttle (-0.3..1.0) based on upcoming track waypoints,
   * obstacles, narrow bridges, and coins. Deliberately adds slight human-like micro-corrections
   * so gameplay feels thrilling and realistic instead of robotic or trivially easy.
   */
  computeInput(ballPos, ballVel, trackScanner, dt, elapsed = 0) {
    if (!this.enabled) return { steerX: 0, throttle: 0 };

    this.wobbleTimer += dt;
    const speed = Math.hypot(ballVel.x, ballVel.z);
    const lookAheadDist = Math.max(12, Math.min(24, speed * 0.95));
    const target = trackScanner.getSafeTargetPoint(ballPos.z + lookAheadDist, ballPos, ballVel, elapsed);

    // Subtle human-like micro drift (strictly disabled on jump ramp approach!)
    const isNarrow = target.trackWidth < 2.5;
    const rampLock = Boolean(target.rampApproach);
    const humanNoise = rampLock
      ? 0
      : isNarrow
        ? Math.sin(this.wobbleTimer * 3.1) * 0.03
        : Math.sin(this.wobbleTimer * 2.2) * 0.11;

    const desiredX = rampLock ? target.rampCenterX : target.x + humanNoise;
    const errX = desiredX - ballPos.x;

    // PD controller for crisp, responsive steering (strict centerline lock on jump ramps)
    const kp = rampLock ? 2.1 : isNarrow ? 1.75 : target.sharpTurnAhead ? 1.25 : 0.85;
    const kd = rampLock ? 0.58 : isNarrow ? 0.42 : target.sharpTurnAhead ? 0.28 : 0.20;
    const steerX = Math.max(-1, Math.min(1, errX * kp - ballVel.x * kd));

    // Speed modulation: push hard on ramps, ease on tight curves/narrow bridges, brake/time moving hazards
    let throttle = 0.94;
    if (rampLock) {
      throttle = 1.0;
    } else if (target.movingObstacleBlocking) {
      throttle = ballVel.z > 14 ? -0.2 : 0.28;
    } else if (target.rampAhead) {
      throttle = 1.0;
    } else if (target.sharpTurnAhead) {
      throttle = ballVel.z > 14.5 ? 0.25 : 0.66;
    } else if (isNarrow) {
      throttle = ballVel.z > 15.5 ? 0.35 : 0.74;
    }

    return { steerX, throttle, rampLock };
  }

  /**
   * Called when ball falls below track Y threshold.
   * In Auto-Pilot mode: NO Game Over popup — play fall sound and silently respawn at checkpoint in ~450ms.
   */
  handleFallOut(onSilentRespawn, onManualGameOver, audioEngine) {
    audioEngine.playOneShot('game_over_fall', 0.8);
    if (this.enabled) {
      if (this.respawnTimer) clearTimeout(this.respawnTimer);
      this.respawnTimer = setTimeout(() => {
        this.respawnTimer = null;
        onSilentRespawn();
      }, 450);
    } else {
      onManualGameOver();
    }
  }
}

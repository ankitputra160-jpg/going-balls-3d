// gameWorld.js — Three.js + Cannon-es 3D Rolling Ball Simulation & Camera
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { AssetLibrary } from './assets.js';
import { BIOMES } from './biomes.js';
import { TrackBuilder } from './trackBuilder.js';
import { TrackScanner } from './autoPilotController.js';
import { InfiniteTrackManager } from '../levels/infiniteTrackGenerator.js';
import { getLevelDefinition } from '../levels/levelDefinitions.js';

const BALL_RADIUS = 0.65;
const PARTICLE_GEO = new THREE.BoxGeometry(0.22, 0.22, 0.22);

export class GameWorld {
  constructor({ container, audioEngine, autoPilot, onStateEvent }) {
    this.container = container;
    this.audioEngine = audioEngine;
    this.autoPilot = autoPilot;
    this.onStateEvent = onStateEvent; // callbacks: onCoin, onDistance, onBiome, onLevelComplete, onManualGameOver

    this.assets = new AssetLibrary();
    this.mode = 'levels'; // 'levels' | 'infinite'
    this.currentLevel = 1;
    this.selectedSkin = 'skin1';

    this.activeSegments = [];
    this.infiniteManager = null;
    this.trackScanner = new TrackScanner(() => this.activeSegments);

    this.manualInput = { x: 0, y: 0 };
    this.paused = false;
    this.isFallen = false;
    this.isFinished = false;
    this.runCoins = 0;
    this.startZ = 0;
    this.maxDistance = 0;
    this.lastCheckpoint = { x: 0, y: 1.3, z: 2.2 };

    this.baseFov = 50;
    this.currentFov = 50;
    this.elapsed = 0;
    this.lastSmashTime = 0;
    this.lastBoostTime = 0;

    this.activeBiome = BIOMES[0];
    this.targetBiome = BIOMES[0];
    this.biomeLerp = 1.0;

    this.particles = [];

    this._initScene();
    this._initPhysics();
    this._initPlayerBall();
    this._initBackgroundMotes();
  }

  _initScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(this.activeBiome.sky);
    this.scene.fog = new THREE.FogExp2(this.activeBiome.fog, 0.0082);

    this.camera = new THREE.PerspectiveCamera(
      50,
      window.innerWidth / window.innerHeight,
      0.1,
      260
    );
    this.camera.position.set(0, 5.8, -9.5);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.container.appendChild(this.renderer.domElement);

    this.assets.setMaxAnisotropy(this.renderer.capabilities.getMaxAnisotropy());

    this.ambientFill = new THREE.AmbientLight('#fffcf5', 0.36);
    this.scene.add(this.ambientFill);

    this.hemiLight = new THREE.HemisphereLight(
      this.activeBiome.hemiSky,
      this.activeBiome.hemiGround,
      1.28
    );
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(this.activeBiome.sunColor, 1.68);
    this.sunLight.position.set(16, 28, -12);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 95;
    const d = 24;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.camLookTarget = new THREE.Vector3(0, 0.8, 6);
    this.speedLinesEl = typeof document !== 'undefined' ? document.getElementById('speed-lines') : null;
  }

  _initPhysics() {
    this.world = new CANNON.World();
    this.world.gravity.set(0, -24, 0);
    this.world.broadphase = new CANNON.NaiveBroadphase();
    this.world.allowSleep = true;

    this.physMaterials = {
      playerMat: new CANNON.Material('player'),
      trackMat: new CANNON.Material('track'),
      railMat: new CANNON.Material('rail'),
      boxMat: new CANNON.Material('box'),
      rivalMat: new CANNON.Material('rival'),
      hazardMat: new CANNON.Material('hazard'),
    };

    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.physMaterials.playerMat, this.physMaterials.trackMat, {
        friction: 0.62,
        restitution: 0.14,
      })
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.physMaterials.playerMat, this.physMaterials.railMat, {
        friction: 0.08,
        restitution: 0.35,
      })
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.physMaterials.playerMat, this.physMaterials.hazardMat, {
        friction: 0.12,
        restitution: 0.26,
      })
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.physMaterials.playerMat, this.physMaterials.boxMat, {
        friction: 0.04,
        restitution: 0.38,
      })
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.physMaterials.playerMat, this.physMaterials.rivalMat, {
        friction: 0.25,
        restitution: 0.65,
      })
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.physMaterials.rivalMat, this.physMaterials.trackMat, {
        friction: 0.15,
        restitution: 0.25,
      })
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.physMaterials.boxMat, this.physMaterials.trackMat, {
        friction: 0.55,
        restitution: 0.1,
      })
    );

    this.trackBuilder = new TrackBuilder({
      scene: this.scene,
      world: this.world,
      assets: this.assets,
      materials: this.physMaterials,
      onSmashBox: (pos) => {
        const now = performance.now();
        if (now - this.lastSmashTime > 140) {
          this.lastSmashTime = now;
          this.audioEngine.playOneShot('box_smash_crunch', 1.0);
          this._spawnParticles(pos.x, pos.y, pos.z, '#c084fc', 10, 6);
        }
      },
    });
  }

  _initPlayerBall() {
    const geo = new THREE.SphereGeometry(BALL_RADIUS, 36, 36);
    this.ballMat = new THREE.MeshPhysicalMaterial({
      map: this.assets.getSkinTexture(this.selectedSkin),
      roughness: 0.22,
      metalness: 0.12,
      clearcoat: 0.72,
      clearcoatRoughness: 0.14,
    });
    this.ballMesh = new THREE.Mesh(geo, this.ballMat);
    this.ballMesh.castShadow = true;
    this.ballMesh.receiveShadow = true;
    this.scene.add(this.ballMesh);

    const shadowGeo = new THREE.CircleGeometry(BALL_RADIUS * 1.25, 28);
    shadowGeo.rotateX(-Math.PI / 2);
    this.dropShadowMat = new THREE.MeshBasicMaterial({
      map: this.assets.getBallShadowTexture(),
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.dropShadowMesh = new THREE.Mesh(shadowGeo, this.dropShadowMat);
    this.dropShadowMesh.renderOrder = 2;
    this.scene.add(this.dropShadowMesh);
    this._shadowRay = new CANNON.Ray();
    this._shadowResult = new CANNON.RaycastResult();
    this._camYSmoothed = 1.35;

    this.playerBody = new CANNON.Body({
      mass: 2.2,
      material: this.physMaterials.playerMat,
      shape: new CANNON.Sphere(BALL_RADIUS),
      linearDamping: 0.08,
      angularDamping: 0.14,
      allowSleep: false,
    });
    this.playerBody.userData = { kind: 'player' };
    this.world.addBody(this.playerBody);

    this.playerBody.addEventListener('collide', (ev) => {
      const otherKind = ev.body?.userData?.kind;
      if (otherKind === 'rail' || otherKind === 'rival' || otherKind === 'pendulum') {
        const impact = Math.abs(ev.contact.getImpactVelocityAlongNormal());
        if (impact > 1.7) {
          this.audioEngine.playBump(Math.min(1, impact / 12));
        }
      }
    });
  }

  _initBackgroundMotes() {
    const count = 140;
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 80;
      positions[i * 3 + 1] = (Math.random() - 0.3) * 36;
      positions[i * 3 + 2] = Math.random() * 140 - 20;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: '#ffffff',
      size: 0.42,
      transparent: true,
      opacity: 0.55,
    });
    this.motes = new THREE.Points(geo, mat);
    this.scene.add(this.motes);
  }

  setSkin(skinId) {
    this.selectedSkin = skinId;
    this.ballMat.map = this.assets.getSkinTexture(skinId);
    this.ballMat.needsUpdate = true;
  }

  setManualInput(x, y) {
    this.manualInput.x = Math.max(-1, Math.min(1, x));
    this.manualInput.y = Math.max(-1, Math.min(1, y));
  }

  setBaseFov(fov) {
    this.baseFov = fov;
    this.currentFov = fov;
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
  }

  _clearTrack() {
    for (const seg of this.activeSegments) {
      seg.dispose();
    }
    this.activeSegments = [];
    this.infiniteManager = null;
  }

  _applyBiomeImmediate(biome) {
    this.activeBiome = biome;
    this.targetBiome = biome;
    this.biomeLerp = 1.0;
    this.scene.background.set(biome.sky);
    this.scene.fog.color.set(biome.fog);
    this.hemiLight.color.set(biome.hemiSky);
    this.hemiLight.groundColor.set(biome.hemiGround);
    this.sunLight.color.set(biome.sunColor);
    if (this.onStateEvent) {
      this.onStateEvent({ type: 'biome', biome });
    }
  }

  _transitionBiome(biome) {
    if (!biome || biome.id === this.targetBiome.id) return;
    this.activeBiome = {
      ...this.targetBiome,
      sky: `#${this.scene.background.getHexString()}`,
      fog: `#${this.scene.fog.color.getHexString()}`,
      hemiSky: `#${this.hemiLight.color.getHexString()}`,
      hemiGround: `#${this.hemiLight.groundColor.getHexString()}`,
      sunColor: `#${this.sunLight.color.getHexString()}`,
    };
    this.targetBiome = biome;
    this.biomeLerp = 0.0;
    if (this.onStateEvent) {
      this.onStateEvent({ type: 'biome', biome });
    }
  }

  startLevel(levelNumber) {
    this.mode = 'levels';
    this.currentLevel = levelNumber;
    this._clearTrack();

    const def = getLevelDefinition(levelNumber);
    this._applyBiomeImmediate(def.startBiome);

    let cx = 0;
    let cy = 0;
    let cz = 0;
    const segCount = def.segments.length;
    const portalIdx = def.portalBiome ? Math.max(1, Math.floor(segCount / 2) - 1) : -1;

    def.segments.forEach((segType, i) => {
      const useBiome = portalIdx >= 0 && i > portalIdx ? def.portalBiome : def.startBiome;
      const chunk = this.trackBuilder.buildSegment({
        index: i,
        type: segType,
        biome: useBiome,
        hasPortal: i === portalIdx,
        hasCheckpoint: i > 0 && i % 2 === 0,
        isFinish: i === segCount - 1,
        difficulty: def.difficulty,
        startX: cx,
        startY: cy,
        startZ: cz,
        variantSeed: levelNumber * 17 + i,
      });
      this.activeSegments.push(chunk);
      cx = chunk.endX;
      cy = chunk.endY;
      cz = chunk.endZ;
    });

    this._resetBallToStart();
    if (this.onStateEvent) {
      this.onStateEvent({ type: 'level_started', level: def.level, name: def.name, biome: def.startBiome });
    }
  }

  startInfiniteMode() {
    this.mode = 'infinite';
    this._clearTrack();
    this._applyBiomeImmediate(BIOMES[0]);

    this.infiniteManager = new InfiniteTrackManager(
      (spec) => {
        const chunk = this.trackBuilder.buildSegment(spec);
        this.activeSegments.push(chunk);
        return chunk;
      },
      (oldChunk) => {
        oldChunk.dispose();
        const idx = this.activeSegments.indexOf(oldChunk);
        if (idx >= 0) this.activeSegments.splice(idx, 1);
      }
    );
    this.infiniteManager.reset();
    this._resetBallToStart();

    if (this.onStateEvent) {
      this.onStateEvent({ type: 'infinite_started', biome: BIOMES[0] });
    }
  }

  _resetBallToStart() {
    this.isFallen = false;
    this.isFinished = false;
    this.paused = false;
    this.runCoins = 0;
    this.maxDistance = 0;
    this.lastCheckpoint = { x: 0, y: 1.35, z: 2.2 };
    this._placeBallAt(this.lastCheckpoint);
    this.camera.position.set(0, 6.0, -7.5);
    this.camLookTarget.set(0, 0.8, 8);
    this._camYSmoothed = this.lastCheckpoint.y;
  }

  _placeBallAt(pt) {
    this.playerBody.position.set(pt.x, pt.y, pt.z);
    this.playerBody.velocity.set(0, 0, 0);
    this.playerBody.angularVelocity.set(0, 0, 0);
    this.playerBody.quaternion.set(0, 0, 0, 1);
    this.ballMesh.position.set(pt.x, pt.y, pt.z);
    this.ballMesh.quaternion.set(0, 0, 0, 1);
    this.audioEngine.resetFlightState();
    this.autoPilot.resetStuckTracker(pt.z);
  }

  silentRespawnAtCheckpoint() {
    this.isFallen = false;
    for (const seg of this.activeSegments) {
      for (const jz of seg.jumpZones) {
        if (this.lastCheckpoint.z < jz.zMin) jz.triggered = false;
      }
    }
    this._placeBallAt(this.lastCheckpoint);
    // Give a gentle initial forward nudge when Auto-Pilot respawns so stream keeps flowing
    if (this.autoPilot.enabled) {
      this.playerBody.velocity.set(0, 0, 4.2);
    }
  }

  _spawnParticles(x, y, z, colorHex, count = 10, spread = 5) {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    const matRef = { mat, remaining: count };
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(PARTICLE_GEO, mat);
      mesh.position.set(x, y, z);
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        matRef,
        vx: (Math.random() - 0.5) * spread,
        vy: Math.random() * spread * 0.9 + 1.5,
        vz: (Math.random() - 0.5) * spread,
        life: 0.55 + Math.random() * 0.25,
        maxLife: 0.75,
      });
    }
  }

  _isBallGrounded() {
    let grounded = false;
    let impactVy = 0;
    for (const c of this.world.contacts) {
      let ny = 0;
      if (c.bi === this.playerBody) {
        ny = -c.ni.y; // ni points from bi to bj
      } else if (c.bj === this.playerBody) {
        ny = c.ni.y;
      } else {
        continue;
      }
      if (ny > 0.42) {
        grounded = true;
        impactVy = Math.max(impactVy, Math.abs(this.playerBody.velocity.y));
      }
    }
    return { grounded, impactVy };
  }

  _referenceTrackYAtZ(z) {
    for (const seg of this.activeSegments) {
      if (z >= seg.startZ - 4 && z <= seg.endZ + 4) {
        return Math.min(seg.startY, seg.endY);
      }
    }
    return this.lastCheckpoint.y - 2;
  }

  update(rawDt) {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    if (this.paused) {
      this.audioEngine.updateRollingState(0, false, dt, 0);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    this.elapsed += dt;

    // 1. Apply player or Auto-Pilot forces before physics step
    if (!this.isFallen && !this.isFinished) {
      const pos = this.playerBody.position;
      const vel = this.playerBody.velocity;

      let worldSteerX = 0;
      let throttle = 0;
      let rampLock = false;

      if (this.autoPilot.enabled) {
        const ai = this.autoPilot.computeInput(pos, vel, this.trackScanner, dt, this.elapsed);
        worldSteerX = ai.steerX;
        throttle = ai.throttle;
        rampLock = Boolean(ai.rampLock);
      } else {
        // Right key / right drag (+manualInput.x) moves screen-right (-X in +Z view)
        worldSteerX = -this.manualInput.x;
        throttle = this.manualInput.y;
      }

      const { grounded } = this._isBallGrounded();
      const airFactor = grounded ? 1.0 : 0.38;

      const maxForwardSpeed = 20.5;
      const forwardSpeed = vel.z;
      let fwdForce = throttle * 42 * airFactor;
      if (throttle > 0 && forwardSpeed > maxForwardSpeed) {
        fwdForce *= 0.12;
      }
      if (throttle < 0 && forwardSpeed < -8) {
        fwdForce = 0;
      }

      // Reduced lateral force for smooth manual control; dedicated damping prevents lateral skating
      const latGain = this.autoPilot.enabled ? (rampLock ? 32 : 28) : 21;
      const latForce = worldSteerX * latGain * airFactor;
      let latDamp = 0;
      if (rampLock && grounded) {
        latDamp = -vel.x * 8.0;
      } else if (!this.autoPilot.enabled && grounded) {
        latDamp = -vel.x * (Math.abs(worldSteerX) < 0.08 ? 4.8 : 2.2);
      }
      this.playerBody.applyForce(new CANNON.Vec3(latForce + latDamp, 0, fwdForce));

      // Subtle rolling torque for crisp responsiveness
      const latTorqueGain = this.autoPilot.enabled ? 9 : 6.5;
      this.playerBody.applyTorque(
        new CANNON.Vec3(throttle * 14 * airFactor, 0, -worldSteerX * latTorqueGain * airFactor)
      );
    }

    // 2. Step physics (capture pre-step vertical velocity for accurate landing impact SFX)
    const preStepVy = this.playerBody.velocity.y;
    this.world.step(1 / 120, dt, 6);

    // 3. Sync ball mesh & animated segments
    const bPos = this.playerBody.position;
    const bVel = this.playerBody.velocity;
    this.ballMesh.position.copy(bPos);
    this.ballMesh.quaternion.copy(this.playerBody.quaternion);
    this._updateDropShadow(bPos);

    for (const seg of this.activeSegments) {
      seg.update(dt, this.elapsed);
    }

    // 4. Infinite track spawn/dispose
    if (this.mode === 'infinite' && this.infiniteManager) {
      this.infiniteManager.update(bPos.z);
    }

    // 5. Audio rolling/air/landing update
    const { grounded, impactVy } = this._isBallGrounded();
    const effectiveImpactVy = Math.max(impactVy, Math.abs(preStepVy));
    const speed = Math.hypot(bVel.x, bVel.z);
    this.audioEngine.updateRollingState(this.isFallen ? 0 : speed, grounded && !this.isFallen, dt, effectiveImpactVy);

    // 6. Check triggers (coins, boosts, ramps, checkpoints, portals, finish, fall)
    if (!this.isFallen && !this.isFinished) {
      this._processTriggers(bPos, bVel);

      const dist = Math.max(0, Math.floor(bPos.z));
      if (dist > this.maxDistance) {
        this.maxDistance = dist;
        if (this.onStateEvent) {
          this.onStateEvent({ type: 'distance', distance: this.maxDistance, speed: Math.round(speed * 3.6) });
        }
      }

      if (this.autoPilot.enabled && this.autoPilot.checkStuck(bPos, bVel, dt)) {
        this.silentRespawnAtCheckpoint();
      }

      const refY = this._referenceTrackYAtZ(bPos.z);
      if (bPos.y < refY - 9.0) {
        this.isFallen = true;
        this.autoPilot.handleFallOut(
          () => this.silentRespawnAtCheckpoint(),
          () => {
            if (this.onStateEvent) this.onStateEvent({ type: 'manual_game_over' });
          },
          this.audioEngine
        );
      }
    }

    // 7. Smooth biome transition
    if (this.biomeLerp < 1.0) {
      this.biomeLerp = Math.min(1.0, this.biomeLerp + dt * 0.85);
      const t = this.biomeLerp;
      this.scene.background.lerpColors(
        new THREE.Color(this.activeBiome.sky),
        new THREE.Color(this.targetBiome.sky),
        t
      );
      this.scene.fog.color.lerpColors(
        new THREE.Color(this.activeBiome.fog),
        new THREE.Color(this.targetBiome.fog),
        t
      );
      this.hemiLight.color.lerpColors(
        new THREE.Color(this.activeBiome.hemiSky),
        new THREE.Color(this.targetBiome.hemiSky),
        t
      );
      this.hemiLight.groundColor.lerpColors(
        new THREE.Color(this.activeBiome.hemiGround),
        new THREE.Color(this.targetBiome.hemiGround),
        t
      );
      this.sunLight.color.lerpColors(
        new THREE.Color(this.activeBiome.sunColor),
        new THREE.Color(this.targetBiome.sunColor),
        t
      );
    }

    // 8. Update particles & sky motes
    this._updateParticles(dt);
    this._updateMotes(bPos);

    // 9. Update dynamic follow camera + sun shadow frustum
    this._updateCamera(bPos, speed, dt);
    this.sunLight.position.set(bPos.x + 16, bPos.y + 28, bPos.z - 12);
    this.sunLight.target.position.set(bPos.x, bPos.y, bPos.z + 6);
    this.sunLight.target.updateMatrixWorld();

    this.renderer.render(this.scene, this.camera);
  }

  _processTriggers(bPos, bVel) {
    const now = performance.now();
    for (const seg of this.activeSegments) {
      if (bPos.z < seg.startZ - 6 || bPos.z > seg.endZ + 6) continue;

      // Update safe checkpoint when solidly on segment start
      if (
        Math.abs(bPos.z - seg.safeCheckpoint.z) < 2.2 &&
        Math.abs(bPos.y - seg.safeCheckpoint.y) < 1.8 &&
        seg.safeCheckpoint.z > this.lastCheckpoint.z
      ) {
        this.lastCheckpoint = { ...seg.safeCheckpoint };
      }

      for (const cp of seg.checkpoints) {
        if (!cp.triggered && bPos.z >= cp.z - 1.2 && Math.abs(bPos.x - cp.x) < 3.0) {
          cp.triggered = true;
          this.lastCheckpoint = { x: cp.x, y: cp.y + 0.25, z: cp.z };
          this.audioEngine.playOneShot('checkpoint_win', 0.96, 1.15);
          this._spawnParticles(cp.x, cp.y + 1.2, cp.z, '#22d3ee', 8, 4);
        }
      }

      for (const coin of seg.coins) {
        if (coin.collected) continue;
        const dx = bPos.x - coin.x;
        const dy = bPos.y - coin.y;
        const dz = bPos.z - coin.z;
        if (dx * dx + dy * dy + dz * dz < 1.35 * 1.35) {
          coin.collected = true;
          coin.mesh.visible = false;
          this.runCoins++;
          this.audioEngine.playCoin();
          this._spawnParticles(coin.x, coin.y, coin.z, '#fde047', 6, 4);
          if (this.onStateEvent) {
            this.onStateEvent({ type: 'coin', delta: 1 });
          }
        }
      }

      for (const pad of seg.boostPads) {
        if (
          bPos.x >= pad.xMin &&
          bPos.x <= pad.xMax &&
          bPos.z >= pad.zMin &&
          bPos.z <= pad.zMax &&
          Math.abs(bPos.y - pad.y) < 1.6 &&
          now - this.lastBoostTime > 550
        ) {
          this.lastBoostTime = now;
          bVel.z = Math.max(bVel.z, pad.boostSpeed);
          this.audioEngine.playOneShot('speed_boost', 1.0);
          this._spawnParticles(bPos.x, bPos.y, bPos.z, '#38bdf8', 10, 6);
        }
      }

      for (const jz of seg.jumpZones) {
        if (!jz.triggered && bPos.z >= jz.zMin && bPos.z <= jz.zMax && Math.abs(bPos.y - jz.y) < 2.2) {
          jz.triggered = true;
          this.audioEngine.playOneShot('ball_jump', 0.98);
        }
      }

      for (const pt of seg.portals) {
        if (!pt.triggered && bPos.z >= pt.z - 0.9 && Math.abs(bPos.x - pt.x) < 3.4) {
          pt.triggered = true;
          this.audioEngine.playOneShot('portal_chime', 1.0);
          this._transitionBiome(pt.biome);
          this._spawnParticles(pt.x, pt.y, pt.z, pt.biome.accent || '#38bdf8', 16, 8);
        }
      }

      for (const fz of seg.finishZones) {
        if (!fz.triggered && this.mode === 'levels' && bPos.z >= fz.z) {
          fz.triggered = true;
          this.isFinished = true;
          this.audioEngine.playOneShot('checkpoint_win', 1.0);
          this._spawnParticles(bPos.x, bPos.y + 1.2, bPos.z, '#facc15', 22, 9);
          if (this.onStateEvent) {
            this.onStateEvent({ type: 'level_complete', level: this.currentLevel, runCoins: this.runCoins });
          }
        }
      }
    }
  }

  _updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        p.matRef.remaining -= 1;
        if (p.matRef.remaining <= 0) {
          p.matRef.mat.dispose();
        }
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= 18 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const s = Math.max(0.05, p.life / p.maxLife);
      p.mesh.scale.setScalar(s);
    }
  }

  _updateMotes(bPos) {
    const posAttr = this.motes.geometry.getAttribute('position');
    const arr = posAttr.array;
    let dirty = false;
    for (let i = 0; i < arr.length; i += 3) {
      if (arr[i + 2] < bPos.z - 25) {
        arr[i] = bPos.x + (Math.random() - 0.5) * 80;
        arr[i + 1] = bPos.y + (Math.random() - 0.3) * 32;
        arr[i + 2] = bPos.z + 90 + Math.random() * 60;
        dirty = true;
      }
    }
    if (dirty) posAttr.needsUpdate = true;
  }

  _updateDropShadow(bPos) {
    if (!this.dropShadowMesh || this.isFallen) {
      if (this.dropShadowMesh) this.dropShadowMesh.visible = false;
      return;
    }
    this._shadowResult.reset();
    this._shadowRay.from.set(bPos.x, bPos.y - 0.1, bPos.z);
    this._shadowRay.to.set(bPos.x, bPos.y - 12.0, bPos.z);
    this._shadowRay.skipBackfaces = true;
    this._shadowRay.intersectBodies(this.world.bodies.filter((b) => b.userData?.kind === 'deck'), this._shadowResult);

    if (this._shadowResult.hasHit) {
      const hitPt = this._shadowResult.hitPointWorld;
      const hitN = this._shadowResult.hitNormalWorld;
      const heightAbove = Math.max(0, bPos.y - BALL_RADIUS - hitPt.y);
      if (heightAbove > 7.5) {
        this.dropShadowMesh.visible = false;
        return;
      }
      this.dropShadowMesh.visible = true;
      this.dropShadowMesh.position.set(
        hitPt.x + hitN.x * 0.025,
        hitPt.y + hitN.y * 0.025,
        hitPt.z + hitN.z * 0.025
      );
      const up = new THREE.Vector3(0, 1, 0);
      const normal = new THREE.Vector3(hitN.x, hitN.y, hitN.z).normalize();
      this.dropShadowMesh.quaternion.setFromUnitVectors(up, normal);

      const scale = Math.max(0.32, 1.0 - heightAbove * 0.11);
      this.dropShadowMesh.scale.setScalar(scale);
      this.dropShadowMat.opacity = Math.max(0.08, 0.68 - heightAbove * 0.10);
    } else {
      this.dropShadowMesh.visible = false;
    }
  }

  _updateCamera(bPos, speed, dt) {
    const isVertical = window.innerHeight > window.innerWidth;
    const camBack = isVertical ? 9.4 : 8.4;
    const camHeight = isVertical ? 6.2 : 5.1;

    // Separate vertical smoothing absorbs plank seam micro-bounces while tracking real drops/ramps cleanly
    const yRate = Math.abs(bPos.y - this._camYSmoothed) > 1.2 ? 9.5 : 5.8;
    this._camYSmoothed += (bPos.y - this._camYSmoothed) * (1 - Math.exp(-dt * yRate));

    const desiredX = bPos.x * 0.74;
    const desiredY = Math.max(this._camYSmoothed + camHeight, this.lastCheckpoint.y - 2.0);
    const desiredZ = bPos.z - camBack;

    const smoothX = 1 - Math.exp(-dt * 6.5);
    const smoothY = 1 - Math.exp(-dt * 7.2);
    const smoothZ = 1 - Math.exp(-dt * 11.5);
    this.camera.position.x += (desiredX - this.camera.position.x) * smoothX;
    this.camera.position.y += (desiredY - this.camera.position.y) * smoothY;
    this.camera.position.z += (desiredZ - this.camera.position.z) * smoothZ;

    const desiredLook = new THREE.Vector3(
      bPos.x * 0.88,
      this._camYSmoothed + 0.55,
      bPos.z + 7.2
    );
    this.camLookTarget.lerp(desiredLook, 1 - Math.exp(-dt * 10.5));
    this.camera.lookAt(this.camLookTarget);

    if (this.speedLinesEl) {
      const lineAlpha = speed > 15.0 && !this.isFallen ? Math.min(0.55, ((speed - 15.0) / 10.0) * 0.55) : 0;
      this.speedLinesEl.style.opacity = lineAlpha.toFixed(2);
    }

    // Subtle speed-based FOV kick layered on top of dual-layout FOV (64° vertical / 50° horizontal)
    const speedKick = Math.min(7.5, (speed / 24) * 7.5);
    const targetFov = this.baseFov + speedKick;
    this.currentFov += (targetFov - this.currentFov) * (1 - Math.exp(-dt * 5.5));
    if (Math.abs(this.camera.fov - this.currentFov) > 0.05) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }
}

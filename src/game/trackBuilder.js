// trackBuilder.js — Modular 3D Track Segment & Chunk Builder (Three.js + Cannon-es)
import * as THREE from 'three';
import * as CANNON from 'cannon-es';

const COIN_GEO = new THREE.CylinderGeometry(0.42, 0.42, 0.12, 18);
COIN_GEO.rotateX(Math.PI / 2);
COIN_GEO.rotateY(Math.PI / 2);

const BOX_GEO = new THREE.BoxGeometry(0.92, 0.92, 0.92);
const PORTAL_RING_GEO = new THREE.TorusGeometry(2.55, 0.22, 14, 36);
const PORTAL_INNER_GEO = new THREE.CircleGeometry(2.35, 32);
const RIVAL_SPHERE_GEO = new THREE.SphereGeometry(0.65, 24, 24);
const PENDULUM_HEAD_GEO = new THREE.CylinderGeometry(0.65, 0.65, 1.35, 16);
PENDULUM_HEAD_GEO.rotateZ(Math.PI / 2);

function applyBoxUVWrapping(geo, w, h, l, tileU = 4.0, tileV = 4.0) {
  const uv = geo.attributes.uv;
  if (!uv) return;
  // Three.js BoxGeometry 6 faces (4 vertices each):
  // 0: +X (l x h), 1: -X (l x h), 2: +Y (w x l), 3: -Y (w x l), 4: +Z (w x h), 5: -Z (w x h)
  for (let f = 0; f < 6; f++) {
    const base = f * 4;
    for (let k = 0; k < 4; k++) {
      const idx = base + k;
      const u = uv.getX(idx);
      const v = uv.getY(idx);
      if (f === 0 || f === 1) {
        // Side faces: map grain/stripes along Z (l) into V, thickness (h) into U
        uv.setXY(idx, v * (h / tileU), u * (l / tileV));
      } else if (f === 2 || f === 3) {
        // Top & bottom faces: width (w) into U, length (l) into V
        uv.setXY(idx, u * (w / tileU), v * (l / tileV));
      } else {
        // Front & back faces: width (w) into U, height (h) into V
        uv.setXY(idx, u * (w / tileU), v * (h / tileU));
      }
    }
  }
  uv.needsUpdate = true;
}


function buildRibbonGeometry(points, width, height, tileU = 4.2, tileV = 4.2) {
  const n = points.length;
  const hw = width / 2;
  const hh = height / 2;

  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  const rings = [];
  let arcLen = 0;

  for (let i = 0; i < n; i++) {
    const p = points[i];
    if (i > 0) arcLen += p.distanceTo(points[i - 1]);
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(n - 1, i + 1)];
    const tangent = new THREE.Vector3().subVectors(next, prev).normalize();
    // Keep cross-section horizontally level left-to-right
    const right = new THREE.Vector3(tangent.z, 0, -tangent.x);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    else right.normalize();
    const up = new THREE.Vector3().crossVectors(tangent, right).normalize();

    const tl = p.clone().addScaledVector(right, -hw).addScaledVector(up, hh);
    const tr = p.clone().addScaledVector(right, hw).addScaledVector(up, hh);
    const br = p.clone().addScaledVector(right, hw).addScaledVector(up, -hh);
    const bl = p.clone().addScaledVector(right, -hw).addScaledVector(up, -hh);
    rings.push({ tl, tr, br, bl, right, up, arcLen });
  }

  // Add 4 separate side strips (top, bottom, right, left) for crisp flat normals & distortion-free UVs
  const addStrip = (getA, getB, getNormal, stripWidth, swapUV = false) => {
    const baseVertex = positions.length / 3;
    for (let i = 0; i < n; i++) {
      const r = rings[i];
      const a = getA(r);
      const b = getB(r);
      const nrm = getNormal(r);
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
      normals.push(nrm.x, nrm.y, nrm.z, nrm.x, nrm.y, nrm.z);
      const vAlong = r.arcLen / tileV;
      const uAcross = stripWidth / tileU;
      if (swapUV) {
        uvs.push(0, vAlong, uAcross, vAlong);
      } else {
        uvs.push(0, vAlong, uAcross, vAlong);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      const i0 = baseVertex + i * 2;
      const i1 = i0 + 1;
      const i2 = i0 + 2;
      const i3 = i0 + 3;
      indices.push(i0, i2, i1, i1, i2, i3);
    }
  };

  // Top (+up)
  addStrip((r) => r.tl, (r) => r.tr, (r) => r.up, width);
  // Bottom (-up)
  addStrip((r) => r.br, (r) => r.bl, (r) => r.up.clone().negate(), width);
  // Right (+right)
  addStrip((r) => r.tr, (r) => r.br, (r) => r.right, height);
  // Left (-right)
  addStrip((r) => r.bl, (r) => r.tl, (r) => r.right.clone().negate(), height);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

export class TrackBuilder {
  constructor({ scene, world, assets, materials, onSmashBox }) {
    this.scene = scene;
    this.world = world;
    this.assets = assets;
    this.materials = materials; // { trackMat, railMat, boxMat, rivalMat }
    this.onSmashBox = onSmashBox;
  }

  buildSegment(spec) {
    const {
      index = 0,
      type = 'straight_coins',
      biome,
      hasPortal = false,
      hasCheckpoint = false,
      isFinish = false,
      difficulty = 0.2,
      startX = 0,
      startY = 0,
      startZ = 0,
      variantSeed = index,
    } = spec;

    const group = new THREE.Group();
    this.scene.add(group);

    const bodies = [];
    const coins = [];
    const breakableBoxes = [];
    const pendulums = [];
    const barriers = [];
    const rivalBalls = [];
    const boostPads = [];
    const jumpZones = [];
    const portals = [];
    const checkpoints = [];
    const finishZones = [];
    const waypoints = [];
    const disposableGeos = [];
    const disposableMats = [];

    const addBoxDeck = ({
      cx,
      cy,
      cz,
      w,
      h,
      l,
      rotX = 0,
      rotY = 0,
      rotZ = 0,
      mat,
      physMat = this.materials.trackMat,
      isRail = false,
      tileU = isRail ? 1.4 : 4.2,
      tileV = isRail ? 1.4 : 4.2,
      seamOverlap = !isRail ? 0.08 : 0,
    }) => {
      const geo = new THREE.BoxGeometry(w, h, l);
      applyBoxUVWrapping(geo, w, h, l, tileU, tileV);
      disposableGeos.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(cx, cy, cz);
      mesh.rotation.set(rotX, rotY, rotZ, 'YXZ');
      mesh.receiveShadow = !isRail;
      mesh.castShadow = true;
      group.add(mesh);

      if (!isRail && w >= 1.4) {
        const woodTrimGeo = new THREE.BoxGeometry(0.16, 0.09, l);
        const cyanTrimGeo = new THREE.BoxGeometry(0.14, h * 0.82, l);
        applyBoxUVWrapping(woodTrimGeo, 0.16, 0.09, l, 1.5, 4.0);
        disposableGeos.push(woodTrimGeo, cyanTrimGeo);
        const woodTrimMat = this.assets.getWoodTrimMaterial();
        const cyanTrimMat = this.assets.getCyanTrimMaterial();

        [-1, 1].forEach((side) => {
          const wt = new THREE.Mesh(woodTrimGeo, woodTrimMat);
          wt.position.set(side * (w / 2 - 0.08), h / 2 + 0.015, 0);
          mesh.add(wt);

          const ct = new THREE.Mesh(cyanTrimGeo, cyanTrimMat);
          ct.position.set(side * (w / 2 + 0.06), -0.02, 0);
          mesh.add(ct);
        });
      }

      // Slightly overlap consecutive deck physics colliders (+0.08m longitudinal) with flush Y-top to prevent seam snagging
      const physL = l + seamOverlap;
      const body = new CANNON.Body({
        mass: 0,
        material: physMat,
        shape: new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, physL / 2)),
      });
      body.position.set(cx, cy, cz);
      body.quaternion.setFromEuler(rotX, rotY, rotZ, 'YXZ');
      body.userData = { kind: isRail ? 'rail' : 'deck' };
      this.world.addBody(body);
      bodies.push(body);
      return { mesh, body };
    };

    const addRailsForDeck = ({
      cx,
      cy,
      cz,
      w,
      l,
      rotX = 0,
      rotY = 0,
      height = 1.25,
      railW = 0.42,
      mat,
      addJointPosts = false,
    }) => {
      const safeW = Math.max(0.40, railW);
      const safeH = Math.max(1.20, height);
      const offsetX = w / 2 + safeW / 2 - 0.04;
      const railEuler = new THREE.Euler(rotX, rotY, 0, 'YXZ');
      const railMatToUse = mat || this.assets.getStripeRailMaterial(l);
      // Place rail so bottom overlaps deck surface (cy + 0.3) and top reaches cy + 0.3 + safeH - 0.1
      const localUp = 0.3 + safeH / 2 - 0.12;

      [-1, 1].forEach((side) => {
        const lx = side * offsetX;
        const railOffset = new THREE.Vector3(lx, localUp, 0).applyEuler(railEuler);
        const wx = cx + railOffset.x;
        const railY = cy + railOffset.y;
        const wz = cz + railOffset.z;
        addBoxDeck({
          cx: wx,
          cy: railY,
          cz: wz,
          w: safeW,
          h: safeH,
          l,
          rotX,
          rotY,
          mat: railMatToUse,
          physMat: this.materials.railMat,
          isRail: true,
        });

        // Seal angled outer/inner corners on S-curves & spirals so zero gap exists
        if (addJointPosts) {
          const halfL = l / 2;
          [-1, 1].forEach((endSign) => {
            const postOffset = new THREE.Vector3(lx, localUp, endSign * halfL).applyEuler(railEuler);
            addBoxDeck({
              cx: cx + postOffset.x,
              cy: cy + postOffset.y,
              cz: cz + postOffset.z,
              w: safeW + 0.08,
              h: safeH + 0.06,
              l: safeW + 0.08,
              rotX: 0,
              rotY,
              mat: railMatToUse,
              physMat: this.materials.railMat,
              isRail: true,
            });
          });
        }
      });
    };

    const addCurvedRibbon = ({
      curve,
      visualSegments = 48,
      physicsSteps = 16,
      width = 4.2,
      height = 0.6,
      mat,
      railHeight = 1.35,
      railW = 0.44,
    }) => {
      const visPts = curve.getPoints(visualSegments);
      const deckGeo = buildRibbonGeometry(visPts, width, height, 4.2, 4.2);
      disposableGeos.push(deckGeo);
      const deckMesh = new THREE.Mesh(deckGeo, mat);
      deckMesh.receiveShadow = true;
      deckMesh.castShadow = true;
      group.add(deckMesh);

      // Warm-wood bevel border strips + cyan-blue layered outer fascia along smooth curve
      const woodTrimMat = this.assets.getWoodTrimMaterial();
      const cyanTrimMat = this.assets.getCyanTrimMaterial();
      const stripeRailMat = this.assets.getStripeRailMaterial(12);

      [-1, 1].forEach((side) => {
        const bevelPts = [];
        const cyanPts = [];
        const railPts = [];
        for (let i = 0; i < visPts.length; i++) {
          const p = visPts[i];
          const prev = visPts[Math.max(0, i - 1)];
          const next = visPts[Math.min(visPts.length - 1, i + 1)];
          const t = new THREE.Vector3().subVectors(next, prev).normalize();
          const right = new THREE.Vector3(t.z, 0, -t.x).normalize();
          const up = new THREE.Vector3().crossVectors(t, right).normalize();

          bevelPts.push(p.clone().addScaledVector(right, side * (width / 2 - 0.08)).addScaledVector(up, height / 2 + 0.015));
          cyanPts.push(p.clone().addScaledVector(right, side * (width / 2 + 0.06)).addScaledVector(up, -0.02));
          railPts.push(p.clone().addScaledVector(right, side * (width / 2 + railW / 2 - 0.04)).addScaledVector(up, 0.3 + railHeight / 2 - 0.12));
        }

        const bevelGeo = buildRibbonGeometry(bevelPts, 0.16, 0.09, 1.5, 4.0);
        const cyanGeo = buildRibbonGeometry(cyanPts, 0.14, height * 0.82, 1.5, 4.0);
        const railGeo = buildRibbonGeometry(railPts, railW, railHeight, 1.4, 1.4);
        disposableGeos.push(bevelGeo, cyanGeo, railGeo);

        const bevelMesh = new THREE.Mesh(bevelGeo, woodTrimMat);
        const cyanMesh = new THREE.Mesh(cyanGeo, cyanTrimMat);
        const railMesh = new THREE.Mesh(railGeo, stripeRailMat);
        railMesh.castShadow = true;
        group.add(bevelMesh, cyanMesh, railMesh);
      });

      // Tight overlapping CANNON.Box physics colliders (deck + solid rails) aligned to curve segments
      const physPts = curve.getPoints(physicsSteps);
      const localUp = 0.3 + railHeight / 2 - 0.12;
      const railOffsetX = width / 2 + railW / 2 - 0.04;

      for (let i = 0; i < physicsSteps; i++) {
        const a = physPts[i];
        const b = physPts[i + 1];
        const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
        const delta = new THREE.Vector3().subVectors(b, a);
        const segHoriz = Math.hypot(delta.x, delta.z);
        const yaw = Math.atan2(delta.x, delta.z);
        const pitch = Math.atan2(-delta.y, Math.max(0.001, segHoriz));
        const segLen = delta.length() + 0.28;

        const deckBody = new CANNON.Body({
          mass: 0,
          material: this.materials.trackMat,
          shape: new CANNON.Box(new CANNON.Vec3(width / 2, height / 2, segLen / 2)),
        });
        deckBody.position.set(mid.x, mid.y, mid.z);
        deckBody.quaternion.setFromEuler(pitch, yaw, 0, 'YXZ');
        deckBody.userData = { kind: 'deck' };
        this.world.addBody(deckBody);
        bodies.push(deckBody);

        const railEuler = new THREE.Euler(pitch, yaw, 0, 'YXZ');
        [-1, 1].forEach((side) => {
          const rOff = new THREE.Vector3(side * railOffsetX, localUp, 0).applyEuler(railEuler);
          const railBody = new CANNON.Body({
            mass: 0,
            material: this.materials.railMat,
            shape: new CANNON.Box(new CANNON.Vec3(railW / 2, railHeight / 2, segLen / 2)),
          });
          railBody.position.set(mid.x + rOff.x, mid.y + rOff.y, mid.z + rOff.z);
          railBody.quaternion.setFromEuler(pitch, yaw, 0, 'YXZ');
          railBody.userData = { kind: 'rail' };
          this.world.addBody(railBody);
          bodies.push(railBody);
        });
      }
    };

    const spawnCoinLine = (points) => {
      const coinMat = this.assets.getCoinMaterial();
      for (const pt of points) {
        const mesh = new THREE.Mesh(COIN_GEO, coinMat);
        mesh.position.set(pt.x, pt.y + 0.95, pt.z);
        mesh.castShadow = true;
        group.add(mesh);
        coins.push({
          mesh,
          x: pt.x,
          y: pt.y + 0.95,
          z: pt.z,
          collected: false,
          phase: Math.random() * Math.PI * 2,
        });
      }
    };

    const spawnPurpleWall = (cx, cy, cz, cols = 3, rows = 2) => {
      const boxMat = this.assets.getPurpleBoxMaterial();
      const spacing = 0.96;
      const startRowX = cx - ((cols - 1) * spacing) / 2;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const bx = startRowX + c * spacing;
          const by = cy + 0.3 + 0.48 + r * spacing;
          const bz = cz;

          const mesh = new THREE.Mesh(BOX_GEO, boxMat);
          mesh.position.set(bx, by, bz);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          group.add(mesh);

          const body = new CANNON.Body({
            mass: 0.06,
            material: this.materials.boxMat,
            shape: new CANNON.Box(new CANNON.Vec3(0.45, 0.45, 0.45)),
            linearDamping: 0.08,
            angularDamping: 0.12,
          });
          body.position.set(bx, by, bz);
          body.allowSleep = true;
          body.sleepSpeedLimit = 0.25;
          body.userData = { kind: 'purple_box', smashed: false };
          body.addEventListener('collide', (ev) => {
            if (body.userData.smashed) return;
            if (ev.body && ev.body.userData && ev.body.userData.kind === 'player') {
              body.userData.smashed = true;
              // Crisp explosive outward scatter matching reference video
              const spreadX = (body.position.x - ev.body.position.x) * 6 + (Math.random() - 0.5) * 7;
              body.velocity.set(spreadX, 4.5 + Math.random() * 4.5, 9 + Math.random() * 6);
              body.angularVelocity.set((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10);
              if (this.onSmashBox) {
                this.onSmashBox(body.position);
              }
            }
          });
          this.world.addBody(body);
          bodies.push(body);
          breakableBoxes.push({ mesh, body });
        }
      }
    };

    const spawnPendulum = (cx, cy, cz, span = 4.0, speed = 2.0, phase = 0) => {
      const frameMat = this.assets.getRailMaterial(4);
      const headMat = this.assets.getStripeBridgeMaterial(2);

      // Overhead gantry posts
      const postGeo = new THREE.BoxGeometry(0.35, 5.2, 0.35);
      const beamGeo = new THREE.BoxGeometry(span + 1.4, 0.35, 0.4);
      const armGeo = new THREE.CylinderGeometry(0.1, 0.1, 3.6, 10);
      disposableGeos.push(postGeo, beamGeo, armGeo);

      [-1, 1].forEach((side) => {
        const post = new THREE.Mesh(postGeo, frameMat);
        post.position.set(cx + side * (span / 2 + 0.55), cy + 2.6, cz);
        group.add(post);
      });
      const beam = new THREE.Mesh(beamGeo, frameMat);
      beam.position.set(cx, cy + 5.1, cz);
      group.add(beam);

      const pivot = new THREE.Group();
      pivot.position.set(cx, cy + 5.0, cz);
      group.add(pivot);

      const arm = new THREE.Mesh(armGeo, frameMat);
      arm.position.set(0, -1.8, 0);
      pivot.add(arm);

      const head = new THREE.Mesh(PENDULUM_HEAD_GEO, headMat);
      head.position.set(0, -3.75, 0);
      head.castShadow = true;
      pivot.add(head);

      const body = new CANNON.Body({
        mass: 0,
        type: CANNON.Body.KINEMATIC,
        material: this.materials.hazardMat || this.materials.railMat,
        shape: new CANNON.Box(new CANNON.Vec3(0.7, 0.7, 0.7)),
      });
      body.position.set(cx, cy + 1.25, cz);
      body.userData = { kind: 'pendulum' };
      this.world.addBody(body);
      bodies.push(body);

      pendulums.push({
        pivot,
        body,
        cx,
        cy: cy + 5.0,
        cz,
        armLen: 3.75,
        maxAngle: 0.78,
        speed,
        phase,
        z: cz,
        halfWidth: 0.85,
      });
    };

    const spawnMovingBarrier = (cx, cy, cz, span = 3.2, speed = 2.1, phase = 0) => {
      const barW = 1.65;
      const barH = 1.05;
      const barL = 0.65;
      const geo = new THREE.BoxGeometry(barW, barH, barL);
      disposableGeos.push(geo);
      const mat = this.assets.getStripeBridgeMaterial(2);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(cx, cy + 0.3 + barH / 2, cz);
      mesh.castShadow = true;
      group.add(mesh);

      const body = new CANNON.Body({
        mass: 0,
        type: CANNON.Body.KINEMATIC,
        material: this.materials.hazardMat || this.materials.railMat,
        shape: new CANNON.Box(new CANNON.Vec3(barW / 2, barH / 2, barL / 2)),
      });
      body.position.set(cx, cy + 0.3 + barH / 2, cz);
      body.userData = { kind: 'pendulum' };
      this.world.addBody(body);
      bodies.push(body);

      barriers.push({
        mesh,
        body,
        cx,
        cy: cy + 0.3 + barH / 2,
        cz,
        amp: span / 2 - barW / 2,
        speed,
        phase,
        z: cz,
        currentX: cx,
      });
    };

    const spawnRivalBall = (cx, cy, cz, speedZ = -4.5, skinIdx = 2) => {
      const skinId = `skin${((skinIdx - 1) % 8) + 1}`;
      const mat = new THREE.MeshStandardMaterial({
        map: this.assets.getSkinTexture(skinId),
        roughness: 0.35,
        metalness: 0.15,
      });
      disposableMats.push(mat);
      const mesh = new THREE.Mesh(RIVAL_SPHERE_GEO, mat);
      mesh.position.set(cx, cy + 0.95, cz);
      mesh.castShadow = true;
      group.add(mesh);

      const body = new CANNON.Body({
        mass: 1.9,
        material: this.materials.rivalMat,
        shape: new CANNON.Sphere(0.65),
        linearDamping: 0.06,
      });
      body.position.set(cx, cy + 0.95, cz);
      body.velocity.set(0, 0, speedZ);
      body.userData = { kind: 'rival' };
      this.world.addBody(body);
      bodies.push(body);
      rivalBalls.push({ mesh, body, baseSpeedZ: speedZ, startX: cx, startY: cy + 0.95, startZ: cz });
    };

    const spawnPortalAt = (cx, cy, cz, targetBiome) => {
      const ringMat = new THREE.MeshStandardMaterial({
        color: targetBiome.accent,
        emissive: targetBiome.accent,
        emissiveIntensity: 1.1,
        roughness: 0.2,
        metalness: 0.6,
      });
      const innerMat = new THREE.MeshBasicMaterial({
        color: targetBiome.wall,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
      });
      disposableMats.push(ringMat, innerMat);

      const ring = new THREE.Mesh(PORTAL_RING_GEO, ringMat);
      ring.position.set(cx, cy + 2.45, cz);
      group.add(ring);

      const inner = new THREE.Mesh(PORTAL_INNER_GEO, innerMat);
      inner.position.set(cx, cy + 2.45, cz);
      group.add(inner);

      const lightProp = this.assets.cloneProp('construction_light');
      if (lightProp) {
        lightProp.position.set(cx + 3.2, cy + 0.3, cz);
        group.add(lightProp);
      }
      portals.push({
        ring,
        inner,
        x: cx,
        y: cy + 2.45,
        z: cz,
        biome: targetBiome,
        triggered: false,
      });
    };

    const spawnCheckpointArch = (cx, cy, cz) => {
      const archMat = new THREE.MeshStandardMaterial({
        color: '#22d3ee',
        emissive: '#0891b2',
        emissiveIntensity: 0.6,
        roughness: 0.3,
      });
      disposableMats.push(archMat);
      const pillarGeo = new THREE.BoxGeometry(0.32, 3.2, 0.32);
      const barGeo = new THREE.BoxGeometry(5.2, 0.34, 0.34);
      disposableGeos.push(pillarGeo, barGeo);

      [-2.4, 2.4].forEach((ox) => {
        const p = new THREE.Mesh(pillarGeo, archMat);
        p.position.set(cx + ox, cy + 1.8, cz);
        group.add(p);
      });
      const bar = new THREE.Mesh(barGeo, archMat);
      bar.position.set(cx, cy + 3.4, cz);
      group.add(bar);

      checkpoints.push({ x: cx, y: cy + 1.2, z: cz, triggered: false });
    };

    // Always record a safe respawn point at segment entry
    const safeCheckpoint = { x: startX, y: startY + 1.25, z: startZ + 2.2 };

    let endX = startX;
    let endY = startY;
    let endZ = startZ;
    let rampLaunch = null;

    const woodMat24 = this.assets.getWoodMaterial(24, index % 2 === 0 ? 'walnut' : 'plywood');
    const railMat = this.assets.getStripeRailMaterial(24);

    if (hasCheckpoint) {
      spawnCheckpointArch(startX, startY, startZ + 2.5);
    }

    switch (type) {
      case 'narrow_striped_bridge': {
        const entryLen = 6;
        const bridgeLen = 18 + Math.round(difficulty * 8);
        const exitLen = 6;
        const bridgeWidth = Math.max(1.45, 2.05 - difficulty * 0.45);
        const bridgeMat = this.assets.getStripeBridgeMaterial(bridgeLen);

        // Entry deck
        addBoxDeck({ cx: startX, cy: startY, cz: startZ + entryLen / 2, w: 4.8, h: 0.6, l: entryLen, mat: woodMat24 });
        addRailsForDeck({ cx: startX, cy: startY, cz: startZ + entryLen / 2, w: 4.8, l: entryLen, mat: railMat });

        // Narrow yellow-black striped bridge (slight lateral offset for challenge)
        const offsetX = ((variantSeed % 3) - 1) * 0.7;
        const bridgeStartZ = startZ + entryLen;
        addBoxDeck({
          cx: startX + offsetX,
          cy: startY,
          cz: bridgeStartZ + bridgeLen / 2,
          w: bridgeWidth,
          h: 0.55,
          l: bridgeLen,
          mat: bridgeMat,
          tileU: Math.max(1.4, bridgeWidth),
          tileV: 2.2,
        });

        // Exit deck
        const exitStartZ = bridgeStartZ + bridgeLen;
        addBoxDeck({ cx: startX + offsetX, cy: startY, cz: exitStartZ + exitLen / 2, w: 4.8, h: 0.6, l: exitLen, mat: woodMat24 });
        addRailsForDeck({ cx: startX + offsetX, cy: startY, cz: exitStartZ + exitLen / 2, w: 4.8, l: exitLen, mat: railMat });

        const coinPts = [];
        for (let z = bridgeStartZ + 2; z < exitStartZ - 1; z += 3.0) {
          coinPts.push({ x: startX + offsetX, y: startY + 0.3, z });
        }
        spawnCoinLine(coinPts);

        waypoints.push(
          { x: startX, y: startY, z: startZ + 1, width: 4.8 },
          { x: startX + offsetX, y: startY, z: bridgeStartZ + 1, width: bridgeWidth },
          { x: startX + offsetX, y: startY, z: exitStartZ - 1, width: bridgeWidth },
          { x: startX + offsetX, y: startY, z: exitStartZ + exitLen, width: 4.8 }
        );

        endX = startX + offsetX;
        endY = startY;
        endZ = exitStartZ + exitLen;
        break;
      }

      case 'purple_box_wall': {
        const len = 26;
        addBoxDeck({ cx: startX, cy: startY, cz: startZ + len / 2, w: 5.2, h: 0.6, l: len, mat: woodMat24 });
        addRailsForDeck({ cx: startX, cy: startY, cz: startZ + len / 2, w: 5.2, l: len, mat: railMat });

        // Two breakable purple star-box walls
        spawnPurpleWall(startX, startY, startZ + 10, 4, 3);
        if (difficulty > 0.35) {
          spawnPurpleWall(startX, startY, startZ + 19, 4, 2);
        }

        // Speed pad ahead of first wall so smashing feels awesome
        const padMat = this.assets.getSpeedPadMaterial();
        const padGeo = new THREE.BoxGeometry(2.2, 0.08, 4.2);
        disposableGeos.push(padGeo);
        const padMesh = new THREE.Mesh(padGeo, padMat);
        padMesh.position.set(startX, startY + 0.34, startZ + 4.5);
        group.add(padMesh);
        boostPads.push({
          xMin: startX - 1.2,
          xMax: startX + 1.2,
          zMin: startZ + 2.4,
          zMax: startZ + 6.6,
          y: startY + 0.3,
          boostSpeed: 21,
          cooldown: 0,
        });

        spawnCoinLine([
          { x: startX, y: startY + 0.3, z: startZ + 13.5 },
          { x: startX, y: startY + 0.3, z: startZ + 15.5 },
          { x: startX, y: startY + 0.3, z: startZ + 22.5 },
        ]);

        waypoints.push(
          { x: startX, y: startY, z: startZ + 2, width: 5.0 },
          { x: startX, y: startY, z: startZ + len, width: 5.0 }
        );
        endX = startX;
        endY = startY;
        endZ = startZ + len;
        break;
      }

      case 'ramp_gap_jump': {
        const approachLen = 9;
        const rampLen = 7.8;
        const rampAngle = 0.26; // ~14.9 deg smooth launch slope
        const rampRise = Math.sin(rampAngle) * rampLen;
        const rampHoriz = Math.cos(rampAngle) * rampLen;
        const gapLen = 5.2 + difficulty * 1.4;
        const landLen = 16;
        const landDrop = 1.3;

        // Approach deck + boost pad so jump always feels thrilling
        addBoxDeck({ cx: startX, cy: startY, cz: startZ + approachLen / 2, w: 4.8, h: 0.6, l: approachLen, mat: woodMat24 });
        addRailsForDeck({ cx: startX, cy: startY, cz: startZ + approachLen / 2, w: 4.8, l: approachLen, mat: railMat });

        const padMat = this.assets.getSpeedPadMaterial();
        const padGeo = new THREE.BoxGeometry(2.4, 0.08, 4.2);
        disposableGeos.push(padGeo);
        const padMesh = new THREE.Mesh(padGeo, padMat);
        padMesh.position.set(startX, startY + 0.34, startZ + 5.2);
        group.add(padMesh);
        boostPads.push({
          xMin: startX - 1.3,
          xMax: startX + 1.3,
          zMin: startZ + 3.0,
          zMax: startZ + 7.4,
          y: startY + 0.3,
          boostSpeed: 21.5,
          cooldown: 0,
        });

        // Upward Ramp with matching side guard rails
        const rampStartZ = startZ + approachLen;
        const rampCenterZ = rampStartZ + rampHoriz / 2;
        const rampCenterY = startY + rampRise / 2;
        addBoxDeck({
          cx: startX,
          cy: rampCenterY,
          cz: rampCenterZ,
          w: 4.4,
          h: 0.62,
          l: rampLen,
          rotX: -rampAngle,
          mat: this.assets.getStripeBridgeMaterial(rampLen),
          tileU: 4.4,
          tileV: 2.2,
          seamOverlap: 0.04,
        });
        addRailsForDeck({
          cx: startX,
          cy: rampCenterY,
          cz: rampCenterZ,
          w: 4.4,
          l: rampLen,
          rotX: -rampAngle,
          height: 1.2,
          railW: 0.40,
          mat: railMat,
        });

        const lipZ = rampStartZ + rampHoriz;
        const lipY = startY + rampRise;
        rampLaunch = { rampStartZ: startZ, rampSlopeZ: rampStartZ, lipZ, centerX: startX, width: 4.4 };
        jumpZones.push({ zMin: lipZ - 1.2, zMax: lipZ + 0.6, y: lipY, triggered: false });

        // Mid-air coin arc over the gap
        const arcCoins = [];
        for (let i = 1; i <= 4; i++) {
          const frac = i / 5;
          const cz = lipZ + gapLen * frac;
          const cy = lipY + Math.sin(frac * Math.PI) * 2.1 - frac * 0.6;
          arcCoins.push({ x: startX, y: cy, z: cz });
        }
        spawnCoinLine(arcCoins);

        // Landing deck
        const landStartZ = lipZ + gapLen;
        const landY = startY - landDrop;
        addBoxDeck({
          cx: startX,
          cy: landY,
          cz: landStartZ + landLen / 2,
          w: 5.4,
          h: 0.65,
          l: landLen,
          mat: woodMat24,
        });
        addRailsForDeck({ cx: startX, cy: landY, cz: landStartZ + landLen / 2, w: 5.4, l: landLen, mat: railMat });

        waypoints.push(
          { x: startX, y: startY, z: startZ + 2, width: 4.4 },
          { x: startX, y: lipY, z: lipZ, width: 4.4, rampAhead: true },
          { x: startX, y: landY, z: landStartZ + 1, width: 5.4 },
          { x: startX, y: landY, z: landStartZ + landLen, width: 5.4 }
        );

        endX = startX;
        endY = landY;
        endZ = landStartZ + landLen;
        break;
      }

      case 's_curve_rails': {
        const totalLen = 38;
        const curveAmp = 2.6 + difficulty * 1.4;
        const dirSign = variantSeed % 2 === 0 ? 1 : -1;
        const ctrlPts = [
          new THREE.Vector3(startX, startY, startZ),
          new THREE.Vector3(startX, startY, startZ + 1.5),
          new THREE.Vector3(startX + dirSign * curveAmp, startY, startZ + totalLen * 0.27),
          new THREE.Vector3(startX, startY, startZ + totalLen * 0.5),
          new THREE.Vector3(startX - dirSign * curveAmp, startY, startZ + totalLen * 0.73),
          new THREE.Vector3(startX, startY, startZ + totalLen - 1.5),
          new THREE.Vector3(startX, startY, startZ + totalLen),
        ];
        const curve = new THREE.CatmullRomCurve3(ctrlPts, false, 'catmullrom', 0.5);

        addCurvedRibbon({
          curve,
          visualSegments: 48,
          physicsSteps: 16,
          width: 4.2,
          height: 0.6,
          mat: this.assets.getRoadMaterial(totalLen),
          railHeight: 1.35,
          railW: 0.44,
        });

        const coinPts = [];
        for (let i = 1; i <= 8; i++) {
          const pt = curve.getPoint(i / 9);
          coinPts.push({ x: pt.x, y: pt.y + 0.3, z: pt.z });
        }
        spawnCoinLine(coinPts);

        for (let i = 0; i <= 12; i++) {
          const pt = curve.getPoint(i / 12);
          waypoints.push({
            x: pt.x,
            y: pt.y,
            z: pt.z,
            width: i === 0 || i === 12 ? 4.2 : 3.8,
            sharpTurnAhead: i > 0 && i < 12,
          });
        }

        endX = startX;
        endY = startY;
        endZ = startZ + totalLen;
        break;
      }

      case 'spiral_drop_tube': {
        const totalZ = 43.2;
        const totalDrop = 6.9;
        const swingX = 2.4;
        const ctrlPts = [new THREE.Vector3(startX, startY, startZ)];
        for (let i = 1; i <= 7; i++) {
          const frac = i / 8;
          const easeDrop = frac * frac * (3 - 2 * frac);
          const xOff = Math.sin(frac * Math.PI * 2) * swingX;
          ctrlPts.push(new THREE.Vector3(startX + xOff, startY - easeDrop * totalDrop, startZ + frac * totalZ));
        }
        ctrlPts.push(new THREE.Vector3(startX, startY - totalDrop, startZ + totalZ));
        const curve = new THREE.CatmullRomCurve3(ctrlPts, false, 'catmullrom', 0.5);

        addCurvedRibbon({
          curve,
          visualSegments: 64,
          physicsSteps: 18,
          width: 4.1,
          height: 0.58,
          mat: this.assets.getWoodMaterial(totalZ, 'plank'),
          railHeight: 1.45,
          railW: 0.44,
        });

        const coinPts = [];
        for (let i = 1; i <= 7; i++) {
          const pt = curve.getPoint(i / 8);
          coinPts.push({ x: pt.x, y: pt.y + 0.3, z: pt.z });
        }
        spawnCoinLine(coinPts);

        for (let i = 0; i <= 12; i++) {
          const pt = curve.getPoint(i / 12);
          waypoints.push({
            x: pt.x,
            y: pt.y,
            z: pt.z,
            width: i === 0 || i === 12 ? 4.2 : 3.8,
            sharpTurnAhead: i > 0 && i < 12,
          });
        }

        const exitY = startY - totalDrop;
        const exitZ = startZ + totalZ;
        addBoxDeck({ cx: startX, cy: exitY, cz: exitZ + 3, w: 6.6, h: 0.65, l: 6.6, mat: woodMat24 });
        addRailsForDeck({ cx: startX, cy: exitY, cz: exitZ + 3, w: 6.6, l: 6.6, mat: railMat, addJointPosts: true });
        waypoints.push({ x: startX, y: exitY, z: exitZ + 1.5, width: 5.0 });
        waypoints.push({ x: startX, y: exitY, z: exitZ + 6, width: 6.2 });
        endX = startX;
        endY = exitY;
        endZ = exitZ + 6;
        break;
      }

      case 'moving_pendulum_bridge': {
        const len = 30;
        addBoxDeck({ cx: startX, cy: startY, cz: startZ + len / 2, w: 4.6, h: 0.6, l: len, mat: woodMat24 });
        addRailsForDeck({ cx: startX, cy: startY, cz: startZ + len / 2, w: 4.6, l: len, mat: railMat });

        const pSpeed = 1.9 + difficulty * 1.1;
        spawnPendulum(startX, startY, startZ + 10, 4.2, pSpeed, 0.2);
        spawnMovingBarrier(startX, startY, startZ + 16.5, 4.2, pSpeed * 1.05, 1.1);
        spawnPendulum(startX, startY, startZ + 23, 4.2, pSpeed * 1.15, Math.PI * 0.85);

        spawnCoinLine([
          { x: startX, y: startY + 0.3, z: startZ + 6 },
          { x: startX, y: startY + 0.3, z: startZ + 16.5 },
          { x: startX, y: startY + 0.3, z: startZ + 27 },
        ]);

        waypoints.push(
          { x: startX, y: startY, z: startZ + 2, width: 4.4 },
          { x: startX, y: startY, z: startZ + len, width: 4.4 }
        );
        endX = startX;
        endY = startY;
        endZ = startZ + len;
        break;
      }

      case 'speed_boost_runway': {
        const len = 32;
        addBoxDeck({ cx: startX, cy: startY, cz: startZ + len / 2, w: 5.4, h: 0.6, l: len, mat: this.assets.getRoadMaterial(len) });
        addRailsForDeck({ cx: startX, cy: startY, cz: startZ + len / 2, w: 5.4, l: len, mat: railMat });

        const padMat = this.assets.getSpeedPadMaterial();
        const padGeo = new THREE.BoxGeometry(2.4, 0.08, 4.5);
        disposableGeos.push(padGeo);

        [startZ + 6, startZ + 18].forEach((pz, i) => {
          const px = startX + (i === 0 ? -1.0 : 1.0);
          const pad = new THREE.Mesh(padGeo, padMat);
          pad.position.set(px, startY + 0.34, pz);
          group.add(pad);
          boostPads.push({
            xMin: px - 1.3,
            xMax: px + 1.3,
            zMin: pz - 2.3,
            zMax: pz + 2.3,
            y: startY + 0.3,
            boostSpeed: 24,
            cooldown: 0,
          });
        });

        spawnCoinLine([
          { x: startX - 1.0, y: startY + 0.3, z: startZ + 9 },
          { x: startX, y: startY + 0.3, z: startZ + 13 },
          { x: startX + 1.0, y: startY + 0.3, z: startZ + 21 },
          { x: startX, y: startY + 0.3, z: startZ + 26 },
        ]);

        waypoints.push(
          { x: startX, y: startY, z: startZ + 2, width: 5.2 },
          { x: startX - 0.8, y: startY, z: startZ + 7, width: 5.2 },
          { x: startX + 0.8, y: startY, z: startZ + 19, width: 5.2 },
          { x: startX, y: startY, z: startZ + len, width: 5.2 }
        );
        endX = startX;
        endY = startY;
        endZ = startZ + len;
        break;
      }

      case 'rival_balls_lane': {
        const len = 30;
        addBoxDeck({ cx: startX, cy: startY, cz: startZ + len / 2, w: 5.6, h: 0.6, l: len, mat: woodMat24 });
        addRailsForDeck({ cx: startX, cy: startY, cz: startZ + len / 2, w: 5.6, l: len, mat: railMat });

        const count = difficulty > 0.5 ? 3 : 2;
        for (let i = 0; i < count; i++) {
          const rx = startX + (i % 2 === 0 ? -1.4 : 1.4);
          const rz = startZ + 12 + i * 6.5;
          spawnRivalBall(rx, startY, rz, -(4.2 + difficulty * 2.5), index + i + 2);
        }

        spawnCoinLine([
          { x: startX, y: startY + 0.3, z: startZ + 6 },
          { x: startX, y: startY + 0.3, z: startZ + 15 },
          { x: startX, y: startY + 0.3, z: startZ + 24 },
        ]);

        waypoints.push(
          { x: startX, y: startY, z: startZ + 2, width: 5.4 },
          { x: startX, y: startY, z: startZ + len, width: 5.4 }
        );
        endX = startX;
        endY = startY;
        endZ = startZ + len;
        break;
      }

      case 'straight_coins':
      default: {
        const len = 24;
        addBoxDeck({ cx: startX, cy: startY, cz: startZ + len / 2, w: 5.0, h: 0.6, l: len, mat: woodMat24 });
        addRailsForDeck({ cx: startX, cy: startY, cz: startZ + len / 2, w: 5.0, l: len, mat: railMat });

        const coinPts = [];
        for (let z = startZ + 5; z <= startZ + len - 4; z += 3.2) {
          const sway = Math.sin((z - startZ) * 0.25) * 1.1;
          coinPts.push({ x: startX + sway, y: startY + 0.3, z });
        }
        spawnCoinLine(coinPts);

        waypoints.push(
          { x: startX, y: startY, z: startZ + 2, width: 4.8 },
          { x: startX, y: startY, z: startZ + len, width: 4.8 }
        );
        endX = startX;
        endY = startY;
        endZ = startZ + len;
        break;
      }
    }

    if (hasPortal && biome) {
      spawnPortalAt(endX, endY, Math.max(startZ + 4, endZ - 2.5), biome);
    }

    if (isFinish) {
      const finLen = 12;
      addBoxDeck({
        cx: endX,
        cy: endY,
        cz: endZ + finLen / 2,
        w: 6.4,
        h: 0.7,
        l: finLen,
        mat: this.assets.getCheckerFinishMaterial(),
      });
      addRailsForDeck({ cx: endX, cy: endY, cz: endZ + finLen / 2, w: 6.4, l: finLen, mat: railMat });
      spawnPortalAt(endX, endY, endZ + finLen - 3, biome || { accent: '#facc15', wall: '#fde047' });

      finishZones.push({
        x: endX,
        y: endY,
        z: endZ + finLen - 3.2,
        triggered: false,
      });
      waypoints.push({ x: endX, y: endY, z: endZ + finLen, width: 6.2 });
      endZ += finLen;
    }

    // Add scenic floating biome pillars around the segment for rich 3D depth
    const pillarGeo = new THREE.BoxGeometry(2.6, 12, 2.6);
    const pillarMat = new THREE.MeshStandardMaterial({
      color: biome ? biome.pillarColor : '#e2e8f0',
      roughness: 0.75,
      metalness: 0.08,
    });
    const capGeo = new THREE.BoxGeometry(3.0, 0.7, 3.0);
    const capMat = new THREE.MeshStandardMaterial({
      color: biome ? biome.pillarTop : '#38bdf8',
      roughness: 0.5,
      metalness: 0.15,
    });
    disposableGeos.push(pillarGeo, capGeo);
    disposableMats.push(pillarMat, capMat);

    [-1, 1].forEach((side, idx) => {
      const px = (startX + endX) / 2 + side * (11 + ((index + idx) % 4) * 3.5);
      const py = (startY + endY) / 2 - 4 - ((index + idx) % 3) * 2.2;
      const pz = (startZ + endZ) / 2 + (idx === 0 ? -4 : 5);
      const p = new THREE.Mesh(pillarGeo, pillarMat);
      p.position.set(px, py, pz);
      group.add(p);
      const c = new THREE.Mesh(capGeo, capMat);
      c.position.set(px, py + 6.1, pz);
      group.add(c);
    });

    const chunk = {
      index,
      type,
      biome,
      startX,
      startY,
      startZ,
      endX,
      endY,
      endZ,
      safeCheckpoint,
      waypoints,
      coins,
      breakableBoxes,
      pendulums,
      barriers,
      rivalBalls,
      boostPads,
      jumpZones,
      portals,
      checkpoints,
      rampLaunch,
      finishZones,
      update: (dt, elapsed) => {
        for (const coin of coins) {
          if (!coin.collected) {
            coin.mesh.rotation.y += dt * 3.2;
            coin.mesh.position.y = coin.y + Math.sin(elapsed * 3.4 + coin.phase) * 0.14;
          }
        }
        for (const box of breakableBoxes) {
          box.mesh.position.copy(box.body.position);
          box.mesh.quaternion.copy(box.body.quaternion);
        }
        for (const b of barriers) {
          const bx = b.cx + Math.sin(elapsed * b.speed + b.phase) * b.amp;
          const vx = Math.cos(elapsed * b.speed + b.phase) * b.amp * b.speed;
          b.mesh.position.x = bx;
          b.body.position.set(bx, b.cy, b.cz);
          b.body.velocity.set(vx, 0, 0);
          b.currentX = bx;
        }
        for (const p of pendulums) {
          const angle = Math.sin(elapsed * p.speed + p.phase) * p.maxAngle;
          p.pivot.rotation.z = angle;
          const hx = p.cx + Math.sin(angle) * p.armLen;
          const hy = p.cy - Math.cos(angle) * p.armLen;
          const vx = Math.cos(angle) * p.armLen * p.speed * p.maxAngle * Math.cos(elapsed * p.speed + p.phase);
          p.body.position.set(hx, hy, p.cz);
          p.body.velocity.set(vx, 0, 0);
          p.currentX = hx;
        }
        for (const rb of rivalBalls) {
          if (Math.abs(rb.body.velocity.z) < Math.abs(rb.baseSpeedZ) * 0.75) {
            rb.body.applyForce(new CANNON.Vec3(0, 0, rb.baseSpeedZ * 4.2));
          }
          rb.mesh.position.copy(rb.body.position);
          rb.mesh.quaternion.copy(rb.body.quaternion);
          if (rb.body.position.y < startY - 12 || rb.body.position.z < startZ - 4) {
            rb.body.position.set(rb.startX, rb.startY, rb.startZ);
            rb.body.velocity.set(0, 0, rb.baseSpeedZ);
            rb.body.angularVelocity.set(0, 0, 0);
          }
        }
        for (const pt of portals) {
          pt.ring.rotation.z += dt * 1.4;
        }
      },
      dispose: () => {
        this.scene.remove(group);
        for (const b of bodies) {
          this.world.removeBody(b);
        }
        for (const g of disposableGeos) g.dispose();
        for (const m of disposableMats) m.dispose();
      },
    };

    return chunk;
  }
}
